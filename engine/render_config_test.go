package main

import (
	"encoding/json"
	"strings"
	"testing"
)

// The AWG 3.1 defaults must be visible in both the scan's --json conf (used by
// LuCI's config export) and the generated .conf / mihomo files.
func TestAWG31DefaultsAreExplicit(t *testing.T) {
	run := protoRun{kindAWG31, protoAWG31}
	c := confFromRun(run, options{})
	for _, r := range awg31Ranges {
		if r.value == "" {
			t.Fatalf("AWG 3.1 parameter %s has no explicit default", r.conf)
		}
		native, err := renderConfFor(options{confType: confTypeNative}, "188.114.98.5:2408", run)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(native), r.conf+" = "+r.value+"\n") {
			t.Errorf("native .conf misses %s = %s:\n%s", r.conf, r.value, native)
		}
		y, err := renderConfFor(options{confType: confTypeMihomo}, "188.114.98.5:2408", run)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(y), r.mihomo+": "+r.value) {
			t.Errorf("mihomo YAML misses %s: %s", r.mihomo, y)
		}
	}
	got, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range awg31Ranges {
		if !strings.Contains(string(got), `"`+r.value+`"`) {
			t.Errorf("--json conf misses AWG 3.1 default %q: %s", r.value, got)
		}
	}
}

func TestRenderConfigRejectsAmneziaVPNForMASQUE(t *testing.T) {
	_, err := renderConfFor(options{confType: confTypeAmneziaVPN}, "162.159.198.2:2408",
		protoRun{kindMASQUE, protoMASQUE})
	if err == nil {
		t.Fatal("AmneziaVPN cannot express a MASQUE tunnel")
	}
}

func TestRenderConfigMASQUEIsUsqueJSON(t *testing.T) {
	oldMasque := masqueAcct
	defer func() { masqueAcct = oldMasque }()
	masqueAcct = &masqueAccount{
		PrivateKey:    "4OnO86dDLpqJ2U10ODwX3tarx6xlRGLfkmbSBtMgaHg=",
		PeerPublicKey: "bmXOC+F1FxEMF9dyiK2H5/1SUtzH0JuVo51h2wPfgyo=",
		ID:            "dev-1",
		Token:         "token-1",
		IPv4:          "172.16.0.2",
	}
	data, err := renderConfFor(options{confType: confTypeNative}, "162.159.198.2:2408",
		protoRun{kindMASQUE, protoMASQUE})
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatalf("a native MASQUE config must be usque JSON: %v\n%s", err, data)
	}
	if out["private_key"] != masqueAcct.PrivateKey {
		t.Fatalf("usque config.json misses the MASQUE device: %v", out)
	}
}
