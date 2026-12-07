package main

import (
	"encoding/json"
	"testing"
)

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
