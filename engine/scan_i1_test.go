package main

import (
	"context"
	"strings"
	"testing"
)

func TestFindJunkI1Candidates(t *testing.T) {
	if got := findJunkI1Candidates(i1Keyword); len(got) != 1 || got[0].chain != "" {
		t.Fatalf("none must yield one empty I1, got %+v", got)
	}
	if got := findJunkI1Candidates("<b 0xaa>"); len(got) != 1 || got[0].chain != "<b 0xaa>" {
		t.Fatalf("explicit I1 must be used as-is, got %+v", got)
	}
	got := findJunkI1Candidates("")
	if len(got) != 5 {
		t.Fatalf("auto-I1 must walk the built-in profiles, got %d", len(got))
	}
	if got[0].chain != i1Default {
		t.Fatalf("the default profile must be tried first, got %q", got[0].chain)
	}
}

func TestAutoI1RejectsNestedScan(t *testing.T) {
	// WARP-in-WARP is deliberately out of scope: fail before touching the
	// network or mutating any of the tunnel globals.
	origI1 := awgI1
	defer func() { awgI1 = origI1 }()
	_, err := runScanAutoI1(context.Background(), func() {}, options{through: "1.2.3.4:2408"},
		protoRun{kindAWG, protoAWG}, nil, 0, nil)
	if err == nil || !strings.Contains(err.Error(), "-through") {
		t.Fatalf("want -through rejection, got %v", err)
	}
	if awgI1 != origI1 {
		t.Fatal("failed auto-I1 must not leave a different I1 behind")
	}
}

func TestAutoI1KeepsGeneratedProfileFirst(t *testing.T) {
	// The generated I1 is a real profile and must not be silently replaced by
	// the built-in list when -gen-i1 is combined with -auto-i1.
	opts := options{genI1: "quic"}
	origI1, origLabel := awgI1, genI1Label
	defer func() { awgI1, genI1Label = origI1, origLabel }()
	awgI1, genI1Label = "<b 0xaa>", "quic(example.com)"

	candidates := autoI1Candidates(opts)
	if len(candidates) != 6 || candidates[0].chain != "<b 0xaa>" || candidates[0].label != "quic(example.com)" {
		t.Fatalf("generated I1 must lead the candidate list, got %+v", candidates)
	}
}
