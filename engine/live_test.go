package main

import (
	"bufio"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// The live feed must carry the same fields as the final --json result, and
// must not leak torn or failed tunnels into the results view.
func TestLiveFeedOnlyStableWorking(t *testing.T) {
	path := filepath.Join(t.TempDir(), "live.jsonl")
	live := newLiveWriter(path)
	pe := newProgressEmitter(newProgressWriter(filepath.Join(t.TempDir(), "progress")), live)
	pe.emit(foundMsg{result: endpointResult{
		endpoint: "188.114.98.5:2408", ok: true, durable: true,
		epPing: 30 * time.Millisecond, measured: true,
		tunPing: 150 * time.Millisecond, tgOK: true, tgSeen: true, tg: 460 * time.Millisecond,
		exit: metaResult{loc: "RU", colo: "HEL", coloCity: "Helsinki"},
	}})
	pe.emit(foundMsg{result: endpointResult{endpoint: "8.6.112.1:2408", ok: true, durable: false}})
	pe.emit(foundMsg{result: endpointResult{endpoint: "8.6.112.2:2408", ok: false}})
	live.close()

	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var rows []luciJSONEndpoint
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		var e luciJSONEndpoint
		if err := json.Unmarshal(sc.Bytes(), &e); err != nil {
			t.Fatalf("bad live line %q: %v", sc.Text(), err)
		}
		rows = append(rows, e)
	}
	if len(rows) != 1 {
		t.Fatalf("got %d live rows, want 1", len(rows))
	}
	e := rows[0]
	if e.Endpoint != "188.114.98.5:2408" || e.Node != "HEL" || e.Country != "RU" ||
		e.PingMs != 30 || e.TunPingMs != 150 || !e.TGOK || e.TGRTTMs != 460 || !e.Probed || e.Torn {
		t.Errorf("live row does not match the result schema: %+v", e)
	}
}
