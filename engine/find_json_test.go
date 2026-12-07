package main

import (
	"bytes"
	"encoding/json"
	"testing"
)

func TestFindJunkJSONContract(t *testing.T) {
	var buf bytes.Buffer
	got := foundJunk{
		Complete: true,
		Junk: junkProfile{
			JC: 6, JMin: 10, JMax: 50, I1: i1OptionValue(i1Default),
			Working: 9, Total: 10, Label: "default iCloud I1",
		},
	}
	if err := emitJSONTo(&buf, got); err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal(buf.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if out["complete"] != true {
		t.Fatalf("complete flag missing: %v", out)
	}
	junk, ok := out["junk"].(map[string]any)
	if !ok {
		t.Fatalf("junk object missing: %v", out)
	}
	for _, key := range []string{"jc", "jmin", "jmax", "i1", "working", "total"} {
		if _, ok := junk[key]; !ok {
			t.Errorf("junk.%s missing: %v", key, junk)
		}
	}
}

func TestFindSNIJSONContract(t *testing.T) {
	var buf bytes.Buffer
	if err := emitJSONTo(&buf, foundSNI{
		Complete: false,
		SNI:      sniProfile{Protocol: protoMASQUEH2},
	}); err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal(buf.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if out["complete"] != false {
		t.Fatalf("partial verdict must be reported: %v", out)
	}
	sni, ok := out["sni"].(map[string]any)
	if !ok || sni["protocol"] != protoMASQUEH2 {
		t.Fatalf("sni verdict missing protocol: %v", out)
	}
}

func TestJSONReportsScannedMASQUESNI(t *testing.T) {
	old := masqueSNI
	defer func() { masqueSNI = old }()
	masqueSNI = "cdn.example.test"
	c := confFromRun(protoRun{kindMASQUE, protoMASQUE}, options{})
	if c.MASQUESNI != "cdn.example.test" {
		t.Fatalf("MASQUE SNI was not recorded: %+v", c)
	}
	if c.Proto != protoMASQUE {
		t.Fatalf("MASQUE conf must not inherit AWG defaults: %+v", c)
	}
}
