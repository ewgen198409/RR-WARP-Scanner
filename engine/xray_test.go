package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"
)

func renderJSONProxies(t *testing.T, o options, endpoint string, run protoRun) []map[string]any {
	t.Helper()
	conf, err := renderConfFor(o, endpoint, run)
	if err != nil {
		t.Fatal(err)
	}
	var proxies []map[string]any
	if err := json.Unmarshal(conf, &proxies); err != nil {
		t.Fatalf("%v:\n%s", err, conf)
	}
	return proxies
}

func field(m map[string]any, path ...string) any {
	var v any = m
	for _, k := range path {
		v = v.(map[string]any)[k]
	}
	return v
}

func TestRenderXrayWG(t *testing.T) {
	p := renderJSONProxies(t, options{confType: confTypeXray}, "188.114.98.5:2408", protoRun{kindWG, protoWG})[0]
	if p["protocol"] != "wireguard" || p["tag"] != "WG WARP" {
		t.Errorf("outbound head wrong: %v", p)
	}
	s := p["settings"].(map[string]any)
	if s["secretKey"] != warpPrivateKey || s["mtu"] != float64(tunnelMTU) {
		t.Errorf("settings wrong: %v", s)
	}
	if fmt.Sprint(s["address"]) != "["+warpAddress+"/32]" || fmt.Sprint(s["remoteDNS"]) != "[1.1.1.1 1.0.0.1]" {
		t.Errorf("address or remoteDNS wrong: %v", s)
	}
	peer := s["peers"].([]any)[0].(map[string]any)
	if peer["endpoint"] != "188.114.98.5:2408" || peer["publicKey"] != warpPublicKey || peer["keepAlive"] != float64(keepalive) {
		t.Errorf("peer wrong: %v", peer)
	}
}

// 3x-ui's form defaults would break WARP, so every one of these must be explicit.
func TestRenderXrayAWG(t *testing.T) {
	awgI1Orig, randomOrig := awgI1, awgRandomTrailers
	awg31Orig := make([]string, len(awg31Ranges))
	for i, r := range awg31Ranges {
		awg31Orig[i] = r.value
	}
	defer func() {
		awgI1, awgRandomTrailers = awgI1Orig, randomOrig
		for i, r := range awg31Ranges {
			r.value = awg31Orig[i]
		}
	}()
	awgI1 = "<b 0xdead>"
	awgRandomTrailers = true

	s := renderJSONProxies(t, options{confType: confTypeXray}, "188.114.98.5:2408", protoRun{kindAWG, protoAWG})[0]["settings"].(map[string]any)
	for k, want := range map[string]any{
		"s1": float64(0), "s2": float64(0), "s3": float64(0), "s4": float64(0),
		"h1": "1", "h2": "2", "h3": "3", "h4": "4",
		"jc": float64(awgJc), "i1": "<b 0xdead>",
		"disableCookies": false, "randomTrailers": false,
	} {
		if s[k] != want {
			t.Errorf("%s = %#v, want %#v", k, s[k], want)
		}
	}
	if _, ok := s["contentPaddingAddition"]; ok {
		t.Error("plain awg must not carry 3.1 fields")
	}

	s = renderJSONProxies(t, options{confType: confTypeXray}, "188.114.98.5:2408", protoRun{kindAWG31, protoAWG31})[0]["settings"].(map[string]any)
	if s["contentPaddingAddition"] != awg31DefaultPadding || s["randomTrailers"] != true {
		t.Errorf("awg31 fields wrong: %v", s)
	}
	// All engine defaults are explicit in the export, so the Xray/3x-ui config
	// matches the parameters the tunnel was actually scanned with.
	for _, r := range awg31Ranges {
		key := strings.ToLower(r.conf[:1]) + r.conf[1:]
		if s[key] != r.value {
			t.Errorf("awg31 default %s = %#v, want %q", key, s[key], r.value)
		}
	}
	awg31Ranges[5].value = "5"
	s = renderJSONProxies(t, options{confType: confTypeXray}, "188.114.98.5:2408", protoRun{kindAWG31, protoAWG31})[0]["settings"].(map[string]any)
	if s["maxHandshakeAttempts"] != "5" {
		t.Errorf("maxHandshakeAttempts = %#v, want 5", s["maxHandshakeAttempts"])
	}
}

func TestRenderXrayMasque(t *testing.T) {
	saved := masqueAcct
	defer func() { masqueAcct = saved }()
	masqueAcct = &masqueAccount{PrivateKey: "cHJpdg==", PeerPublicKey: "-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----\n", IPv4: "172.16.0.2", IPv6: "2606:4700:110:1::2"}

	for _, tc := range []struct {
		run  protoRun
		alpn string
	}{{protoRun{kindMASQUE, protoMASQUE}, "[h3]"}, {protoRun{kindMASQUEH2, protoMASQUEH2}, "[h2]"}} {
		p := renderJSONProxies(t, options{confType: confTypeXray}, "162.159.198.2:443", tc.run)[0]
		if p["protocol"] != "masque" || field(p, "settings", "address") != "162.159.198.2" || field(p, "settings", "port") != float64(443) {
			t.Errorf("%s: outbound wrong: %v", tc.run.name, p)
		}
		if field(p, "streamSettings", "method") != "masque" || field(p, "streamSettings", "tlsSettings", "serverName") != masqueSNI {
			t.Errorf("%s: stream wrong: %v", tc.run.name, p["streamSettings"])
		}
		if got := fmt.Sprint(field(p, "streamSettings", "tlsSettings", "alpn")); got != tc.alpn {
			t.Errorf("%s: alpn = %s, want %s", tc.run.name, got, tc.alpn)
		}
		warp := field(p, "streamSettings", "masqueSettings", "warp").(map[string]any)
		if warp["privateKey"] != masqueAcct.PrivateKey || warp["publicKey"] != masqueAcct.PeerPublicKey || fmt.Sprint(warp["address"]) != "[172.16.0.2]" {
			t.Errorf("%s: warp wrong: %v", tc.run.name, warp)
		}
	}

	p := renderJSONProxies(t, options{confType: confTypeXray, ipv6: true}, "[2606:4700:102::2]:443", protoRun{kindMASQUE, protoMASQUE})[0]
	if field(p, "settings", "address") != "2606:4700:102::2" || fmt.Sprint(field(p, "streamSettings", "masqueSettings", "warp", "address")) != "[2606:4700:110:1::2]" {
		t.Errorf("-6 masque wrong: %v", p)
	}
}

func TestRenderXrayChained(t *testing.T) {
	outerAcct = &account{PrivateKey: "outerPriv=", PeerPublicKey: "outerPub=", IPv4: "172.16.0.9"}
	outer = &nest{run: protoRun{kindAWG, protoAWG}, endpoint: "188.114.97.177:2408", label: "188.114.97.177:2408 (awg)"}
	defer func() { outer, outerAcct = nil, nil }()

	proxies := renderJSONProxies(t, options{confType: confTypeXray}, "8.47.69.130:2408", protoRun{kindWG, protoWG})
	if len(proxies) != 2 {
		t.Fatalf("got %d outbounds, want 2", len(proxies))
	}
	if proxies[0]["protocol"] != "amneziawg" || field(proxies[0], "settings", "secretKey") != "outerPriv=" {
		t.Errorf("outer wrong: %v", proxies[0])
	}
	if field(proxies[1], "streamSettings", "sockopt", "dialerProxy") != "AWG WARP OUTER" {
		t.Errorf("the inner outbound must dial through the outer one: %v", proxies[1])
	}
	if field(proxies[1], "settings", "mtu") != float64(tunnelMTU-nestedOverhead) {
		t.Errorf("inner mtu wrong: %v", proxies[1]["settings"])
	}
}

func TestRenderSingBox(t *testing.T) {
	p := renderJSONProxies(t, options{confType: confTypeSingBox, ipv6: true}, "[2606:4700:d0::1]:2408", protoRun{kindWG, protoWG})[0]
	if p["type"] != "wireguard" || p["private_key"] != warpPrivateKey || fmt.Sprint(p["address"]) != "["+warpAddressV6+"/128]" {
		t.Errorf("endpoint wrong: %v", p)
	}
	peer := p["peers"].([]any)[0].(map[string]any)
	if peer["address"] != "2606:4700:d0::1" || peer["port"] != float64(2408) || fmt.Sprint(peer["allowed_ips"]) != "[::/0]" {
		t.Errorf("peer wrong: %v", peer)
	}

	outerAcct = &account{PrivateKey: "outerPriv=", PeerPublicKey: "outerPub=", IPv4: "172.16.0.9"}
	outer = &nest{run: protoRun{kindWG, protoWG}, endpoint: "188.114.97.177:2408", label: "188.114.97.177:2408 (wg)"}
	defer func() { outer, outerAcct = nil, nil }()
	proxies := renderJSONProxies(t, options{confType: confTypeSingBox}, "8.47.69.130:2408", protoRun{kindWG, protoWG})
	if len(proxies) != 2 || proxies[1]["detour"] != "WG WARP OUTER" {
		t.Errorf("the inner endpoint must detour through the outer one: %v", proxies)
	}
}

// mihomo calls MaxHandshakeAttempts "max-handshake-attempts"; our flag name is
// shorter, but the exported key must follow mihomo's AmneziaWGOption schema.
func TestMihomoAWG31MaxHandshakeAttempts(t *testing.T) {
	orig := awg31Ranges[5].value
	defer func() { awg31Ranges[5].value = orig }()
	awg31Ranges[5].value = "5"
	conf, err := renderConfFor(options{confType: confTypeMihomo}, "188.114.98.5:2408", protoRun{kindAWG31, protoAWG31})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(conf), "max-handshake-attempts: 5") {
		t.Errorf("mihomo export must use max-handshake-attempts:\n%s", conf)
	}
	if strings.Contains(string(conf), "max-handshakes:") {
		t.Errorf("mihomo export must not use the short flag name:\n%s", conf)
	}
}

// The pick must agree with the displayed RTT precision, and equal shown pings
// are broken by the endpoint ping (upstream e4f5a40).
func TestLessByLossRTTPrecisionTieBreak(t *testing.T) {
	a := endpointResult{endpoint: "b", tunPing: 1700 * time.Microsecond, epPing: 800 * time.Microsecond, measured: true}
	b := endpointResult{endpoint: "a", tunPing: 1200 * time.Microsecond, epPing: 4 * time.Millisecond, measured: true}
	if !lessByLossRTT(a, b) {
		t.Error("equal shown tunnel pings must fall back to the endpoint ping")
	}
	if shownLatency(1234*time.Microsecond) != time.Millisecond ||
		shownLatency(700*time.Microsecond) != 700*time.Microsecond {
		t.Error("shownLatency rounding is wrong")
	}
}
