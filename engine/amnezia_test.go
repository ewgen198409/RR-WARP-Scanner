package main

import (
	"bytes"
	"compress/zlib"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"io"
	"strings"
	"testing"
)

func TestEncodeAmneziaVPN(t *testing.T) {
	origPriv, origPub := warpPrivateKey, warpPublicKey
	defer func() { warpPrivateKey, warpPublicKey = origPriv, origPub }()
	warpPrivateKey = "4OnO86dDLpqJ2U10ODwX3tarx6xlRGLfkmbSBtMgaHg="
	warpPublicKey = "bmXOC+F1FxEMF9dyiK2H5/1SUtzH0JuVo51h2wPfgyo="
	conf := renderConf(options{dns: "1.1.1.1, 1.0.0.1"}, "188.114.98.5:2408", protoRun{kindAWG31, protoAWG31})
	encoded, err := encodeAmneziaVPN(conf, true)
	if err != nil {
		t.Fatal(err)
	}
	key := strings.TrimPrefix(string(encoded), "vpn://")
	compressed, err := base64.RawURLEncoding.DecodeString(key)
	if err != nil {
		t.Fatal(err)
	}
	wantSize := binary.BigEndian.Uint32(compressed[:4])
	zr, err := zlib.NewReader(bytes.NewReader(compressed[4:]))
	if err != nil {
		t.Fatal(err)
	}
	defer zr.Close()
	body, err := io.ReadAll(zr)
	if err != nil {
		t.Fatal(err)
	}
	if uint32(len(body)) != wantSize {
		t.Fatalf("uncompressed size = %d, header says %d", len(body), wantSize)
	}
	var server map[string]any
	if err := json.Unmarshal(body, &server); err != nil {
		t.Fatal(err)
	}
	if wantSize == 0 || server["defaultContainer"] != "amnezia-awg" {
		t.Fatalf("unexpected vpn payload: %v", server)
	}
	containers := server["containers"].([]any)
	client := containers[0].(map[string]any)["awg"].(map[string]any)["last_config"].(string)
	var config map[string]any
	if err := json.Unmarshal([]byte(client), &config); err != nil {
		t.Fatal(err)
	}
	if config["ContentPaddingAddition"] != awg31DefaultPadding || config["RandomTrailers"] != "on" {
		t.Fatalf("AWG 3.1 fields missing from AmneziaVPN config: %v", config)
	}
}
