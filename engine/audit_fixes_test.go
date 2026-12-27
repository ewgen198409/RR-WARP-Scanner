package main

import (
	"bytes"
	"flag"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseVersionRevision(t *testing.T) {
	cases := []struct {
		v    string
		base string
		rev  int
		ok   bool
	}{
		{"0.3.1-r99", "0.3.1", 99, true},
		{"v0.3.2-r1", "0.3.2", 1, true},
		{"1.2.3", "1.2.3", 0, true},
		{"0.3.1-r0", "", 0, false},
		{"0.3.1-rx", "", 0, false},
		{"dev", "", 0, false},
	}
	for _, c := range cases {
		got, ok := parseVersion(c.v)
		if ok != c.ok {
			t.Errorf("parseVersion(%q) ok = %v, want %v", c.v, ok, c.ok)
			continue
		}
		if !ok {
			continue
		}
		base := fmt.Sprintf("%d.%d.%d", got.base[0], got.base[1], got.base[2])
		if base != c.base {
			t.Errorf("parseVersion(%q) base = %q, want %q", c.v, base, c.base)
		}
		if got.rev != c.rev {
			t.Errorf("parseVersion(%q) rev = %d, want %d", c.v, got.rev, c.rev)
		}
	}
	if !newerVersion("0.3.1-r100", "0.3.1-r99") {
		t.Error("r100 must be newer than r99")
	}
	if newerVersion("0.3.1-r99", "0.3.2-r1") {
		t.Error("a newer base version must win over any revision")
	}
}

func TestJunkZeroIgnoredForNonAWG(t *testing.T) {
	jc, jmin, jmax := awgJc, awgJmin, awgJmax
	defer func() { awgJc, awgJmin, awgJmax = jc, jmin, jmax }()
	awgJc, awgJmin, awgJmax = 0, 0, 0
	// The LuCI exporter sends these zeros for wg/masque. They must not make
	// render-config exit with "invalid junk params".
	validateJunkParams(flag.NewFlagSet("render-config", flag.ContinueOnError), options{proto: protoWG})
}

func TestFetchMetaRejectsErrorPage(t *testing.T) {
	for _, tc := range []struct {
		name string
		code int
		body string
	}{
		{"forbidden html", http.StatusForbidden, "<html>blocked</html>"},
		{"ok but html", http.StatusOK, "<html>captive portal</html>"},
		{"ok but empty json", http.StatusOK, `{"clientIp":"1.2.3.4"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.code)
				_, _ = w.Write([]byte(tc.body))
			}))
			defer srv.Close()
			if body, ok := fetchMeta(t.Context(), srv.Client(), srv.URL); ok {
				t.Errorf("fetchMeta accepted %s: %q", tc.name, body)
			}
		})
	}
	if _, ok := parseMetaOK(`{"country":"RU","colo":{"iata":"ARN"}}`); !ok {
		t.Error("a complete meta answer must be accepted")
	}
}

func TestSocksHandshakeRejectsUnadvertisedNoAuth(t *testing.T) {
	// The client offers username/password (2) and a private method (3), but
	// not "no auth" (0). Replying 0 would leave its credentials unread.
	pipe := &socksPipe{Reader: bytes.NewReader([]byte{5, 2, 2, 3})}
	if _, _, err := socksHandshake(pipe); err == nil {
		t.Fatal("handshake must fail when no acceptable method is offered")
	}
	reply := pipe.out.Bytes()
	if len(reply) != 2 || reply[0] != socksVersion || reply[1] != socksNoAcceptable {
		t.Errorf("method reply = %v, want [5 255]", reply)
	}
}

func TestSpeedMeasuredSurvivesZero(t *testing.T) {
	ph := phaseResult{results: []endpointResult{
		{endpoint: "1.2.3.4:2408", speed: 0, speedMeasured: true},
		{endpoint: "5.6.7.8:2408", speed: 12.5},
	}}
	r := jsonFromPhase(ph)
	if len(r.Endpoints) != 2 {
		t.Fatalf("endpoints = %d, want 2", len(r.Endpoints))
	}
	if r.Endpoints[0].SpeedMeasured != true || r.Endpoints[0].SpeedMbps != 0 {
		t.Errorf("measured zero = %+v, want measured with 0 mbps", r.Endpoints[0])
	}
	if r.Endpoints[1].SpeedMeasured {
		t.Errorf("unmeasured endpoint reported as measured: %+v", r.Endpoints[1])
	}
}

func TestDNSAllowedForScanWithoutConf(t *testing.T) {
	old := os.Args
	defer func() { os.Args = old }()
	os.Args = []string{"/usr/bin/rrws", "scan"}
	o := options{dns: "1.1.1.1"}
	applyDNS(&o)
	if o.dns != "1.1.1.1" {
		t.Errorf("dns = %q, want 1.1.1.1", o.dns)
	}
}

func TestProgressLabelUsesPhaseName(t *testing.T) {
	path := filepath.Join(t.TempDir(), "progress")
	pe := newProgressEmitter(newProgressWriter(path), nil)
	cases := []struct {
		label string
		want  string
	}{
		{"Phase 1: probing reachable WARP ports", "phase1"},
		{"Phase 2: verifying tunnels (proto=awg)", "phase2"},
		// A second auto-I1 pass emits done then another Phase 2 bar. It is
		// still phase 2, not the speedtest.
		{"Phase 2: verifying tunnels (proto=awg)", "phase2"},
		{"Speedtest phase: measuring picked endpoints one at a time", "speed"},
	}
	for i, c := range cases {
		if i > 0 {
			pe.emit(doneMsg{})
		}
		pe.emit(barBeginMsg{label: c.label, total: 5})
		pe.emit(probedMsg{})
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		got := strings.TrimSpace(string(raw))
		if want := c.want + ":1:5"; got != want {
			t.Errorf("bar %d (%q): progress = %q, want %q", i, c.label, got, want)
		}
	}
}

func TestPlainOutGoesThroughTimestampWriter(t *testing.T) {
	tmp, err := os.CreateTemp(t.TempDir(), "stderr")
	if err != nil {
		t.Fatal(err)
	}
	defer tmp.Close()
	realErr, realPlain := os.Stderr, plainOut
	defer func() { os.Stderr, plainOut = realErr, realPlain }()
	os.Stderr = tmp

	flush := enableTimestamps()
	plainOut = os.Stderr // what main now does
	fmt.Fprintln(plainOut, "progress line")
	fmt.Fprintln(os.Stderr, "error line")
	flush()

	data, err := os.ReadFile(tmp.Name())
	if err != nil {
		t.Fatal(err)
	}
	out := string(data)
	for _, want := range []string{"progress line", "error line"} {
		if !strings.Contains(out, want) {
			t.Errorf("lost %q from timestamped log:\n%s", want, out)
		}
	}
	for _, line := range strings.Split(strings.TrimSpace(out), "\n") {
		if !strings.Contains(line, "  engine  ") {
			t.Errorf("line bypassed the timestamp writer: %q", line)
		}
	}
}
