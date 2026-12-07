package main

import (
	"context"
	"fmt"
	"net/netip"
	"time"
)

// scanI1Threshold is the share of sampled endpoints that has to come up before
// an I1 profile is accepted. Ported from the Android build: the same value, so
// a profile that the app would keep is the one the router keeps too.
const scanI1Threshold = 50

// autoI1Candidates is the profile order an auto-I1 walk uses. A generated I1
// is a real profile and must not be thrown away before trying the built-ins.
func autoI1Candidates(opts options) []i1Candidate {
	candidates := findJunkI1Candidates(opts.i1)
	if opts.genI1 != "" && awgI1 != "" {
		candidates = append([]i1Candidate{{chain: awgI1, label: genI1Label}}, candidates...)
	}
	return candidates
}

// runScanAutoI1 walks the built-in I1 profiles until one brings up enough
// endpoints. Without -auto-i1 a blocked network fails outright even though a
// different init packet would have got through, and the user has no way to try
// the alternatives from the UI. WARP-in-WARP is intentionally not handled here.
func runScanAutoI1(ctx context.Context, cancel context.CancelFunc, opts options, run protoRun, ips []netip.Addr, timeout time.Duration, pe *progressEmitter) (phaseResult, error) {
	if opts.through != "" {
		return phaseResult{}, fmt.Errorf("-auto-i1 does not support -through (WARP-in-WARP)")
	}

	candidates := autoI1Candidates(opts)
	ports := append([]int(nil), warpPorts...)
	origI1, origLabel, origPorts := awgI1, genI1Label, append([]int(nil), warpPorts...)

	var (
		best        phaseResult
		bestI1      i1Candidate
		bestPorts   []int
		bestWorking int
		lastErr     error
		success     bool
	)
	// On a total failure leave no half-tried profile behind: the globals feed
	// the error path's conf block and a later command in the same process.
	defer func() {
		if !success {
			awgI1, genI1Label = origI1, origLabel
			warpPorts = origPorts
		}
	}()

	keepBest := func() {
		awgI1, genI1Label = bestI1.chain, bestI1.label
		warpPorts = append([]int(nil), bestPorts...)
	}

	for index, candidate := range candidates {
		if err := ctx.Err(); err != nil {
			if bestWorking > 0 {
				keepBest()
				success = true
				return best, nil
			}
			return phaseResult{}, err
		}
		if pe != nil {
			// The page shows this label verbatim while the phase runs.
			pe.phase(fmt.Sprintf("awg-i1 %d/%d", index+1, len(candidates)), index+1, len(candidates))
		}
		awgI1, genI1Label = candidate.chain, candidate.label
		warpPorts = append([]int(nil), ports...)

		runCtx, runCancel := context.WithCancel(ctx)
		ph, err := runScanUI(runCtx, runCancel, opts, run, ips, timeout, "", "", pe)
		runCancel()
		if ctx.Err() != nil {
			if bestWorking > 0 {
				keepBest()
				success = true
				return best, nil
			}
			return ph, ctx.Err()
		}
		if err != nil {
			lastErr = err
			continue
		}
		score := scoreJunk(ph)
		if score.meets(scanI1Threshold) {
			// The globals already describe this candidate; runScanUI may have
			// narrowed warpPorts to the open ones during phase 1.
			success = true
			return ph, nil
		}
		if score.working > bestWorking {
			best, bestI1 = ph, candidate
			bestWorking = score.working
			bestPorts = append([]int(nil), warpPorts...)
		}
		if score.total > 0 {
			lastErr = fmt.Errorf("%d/%d working tunnels", score.working, score.total)
		}
	}
	if bestWorking > 0 {
		keepBest()
		success = true
		return best, nil
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("every I1 profile was tried")
	}
	return phaseResult{}, fmt.Errorf("no working tunnels found with any of the %d I1 profiles: %w", len(candidates), lastErr)
}
