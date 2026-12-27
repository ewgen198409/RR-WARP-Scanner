package main

import (
	"encoding/json"
	"io"
	"time"
)

// Machine-readable output for the OpenWrt front end. The terminal tables in
// report.go are for humans; the LuCI page needs stable field names instead of
// fixed-width columns it would have to parse with a regex.

type luciJSONEndpoint struct {
	Endpoint  string `json:"endpoint"`
	IP        string `json:"ip"`
	Node      string `json:"node"`
	Country   string `json:"country"`
	City      string `json:"city"`
	PingMs    int64  `json:"ping_ms"`
	TunPingMs int64  `json:"tun_ping_ms"`
	LossPct   int    `json:"loss_pct"`
	// Download throughput measured inside the tunnel, in Mbit/s. Only filled
	// when the run asked for -speed; 0 means "not measured" rather than "zero
	// throughput", which is why speed_measured carries the distinction.
	SpeedMbps     float64 `json:"speed_mbps"`
	SpeedMeasured bool    `json:"speed_measured"`
	Probed        bool    `json:"probed"`
	Torn          bool    `json:"torn"`
	TGSeen        bool    `json:"tg_seen"`
	TGOK          bool    `json:"tg_ok"`
	TGRTTMs       int64   `json:"tg_rtt_ms"`
	TGDCs         int     `json:"tg_dcs"`
	TGTotal       int     `json:"tg_total"`
	Measured      bool    `json:"measured"`
}

type luciJSONConf struct {
	Proto string `json:"proto"`
	// MASQUE has no .conf: the exported file is usque's config.json, and the
	// SNI is what let the tunnel through. Record it so an export reproduces the
	// tested run instead of falling back to the client's default.
	MASQUESNI    string `json:"masque_sni,omitempty"`
	JC           int    `json:"jc"`
	JMin         int    `json:"jmin"`
	JMax         int    `json:"jmax"`
	I1           string `json:"i1"`
	AWG31Padding string `json:"awg31_padding,omitempty"`
	AWG31Rekey   string `json:"awg31_rekey_after,omitempty"`
	AWG31RekeyTO string `json:"awg31_rekey_timeout,omitempty"`
	AWG31Reject  string `json:"awg31_reject_after,omitempty"`
	AWG31KeepTO  string `json:"awg31_keepalive_timeout,omitempty"`
	AWG31MaxHS   string `json:"awg31_max_handshakes,omitempty"`
	// No omitempty: a recorded false is a result ("the scan ran with cookies
	// enabled"), not the absence of one. With omitempty conf_base in LuCI
	// mistook it for "not recorded" and overwrote it with the form value.
	DisableCookies bool `json:"disable_cookies"`
	RandomTrailers bool `json:"random_trailers"`
	// The rest of the interface, so LuCI can export exactly what the run used
	// instead of guessing from the current form. IPv6 in particular changes
	// Address and AllowedIPs.
	Address string `json:"address,omitempty"`
	DNS     string `json:"dns,omitempty"`
	// 0 means "engine default, do not write MTU"; it must survive the JSON
	// round-trip, otherwise the exported config gains a wrong MTU line.
	MTU        int    `json:"mtu"`
	Keepalive  int    `json:"keepalive,omitempty"`
	AllowedIPs string `json:"allowed_ips,omitempty"`
}

type luciJSONReport struct {
	Working   int                `json:"working"`
	Probed    int                `json:"probed"`
	TGOK      int                `json:"tg_working"`
	TGTotal   int                `json:"tg_total"`
	Error     string             `json:"error,omitempty"`
	Conf      *luciJSONConf      `json:"conf,omitempty"`
	Endpoints []luciJSONEndpoint `json:"endpoints"`
}

// confFromRun reports the exact protocol and obfuscation the tunnel was built
// with. The engine randomises Jc/Jmin/Jmax and, with -gen-i1, I1 itself; an
// exported .conf has to carry those generated values, not the form defaults, or
// it describes a tunnel that was never tested. The protocol is always recorded,
// even for wg/masque, so LuCI never builds an AWG config for a plain run.
func confFromRun(run protoRun, o options) *luciJSONConf {
	c := &luciJSONConf{Proto: run.name}
	if o.ipv6 {
		c.Address = warpAddressV6 + "/128"
	} else {
		c.Address = warpAddress + "/32"
	}
	c.DNS = confDNS(o)
	c.MTU = o.mtu
	c.Keepalive = keepalive
	c.AllowedIPs = allowedIPs(o.ipv6)
	if run.isMASQUE() {
		c.MASQUESNI = masqueSNI
		return c
	}
	if !run.isAWG() {
		return c
	}
	c.JC = awgJc
	c.JMin = awgJmin
	c.JMax = awgJmax
	c.I1 = awgI1
	if run.isAWG31() {
		for _, p := range awg31Ranges {
			switch p.uapi {
			case "content_padding_addition":
				c.AWG31Padding = p.value
			case "rekey_after_time":
				c.AWG31Rekey = p.value
			case "rekey_timeout":
				c.AWG31RekeyTO = p.value
			case "reject_after_time":
				c.AWG31Reject = p.value
			case "keepalive_timeout":
				c.AWG31KeepTO = p.value
			case "max_handshake_attempts":
				c.AWG31MaxHS = p.value
			}
		}
		c.DisableCookies = awgDisableCookies
		c.RandomTrailers = awgRandomTrailers
	}
	return c
}

func jsonFromPhase(ph phaseResult) luciJSONReport {
	return jsonFromPhaseOpts(ph, options{})
}

// jsonFromPhaseOpts is the variant used by scan: it carries the run's actual
// interface options into the exported conf block.
func jsonFromPhaseOpts(ph phaseResult, o options) luciJSONReport {
	rep := luciJSONReport{
		Probed:    len(ph.results),
		Conf:      confFromRun(ph.run, o),
		Endpoints: make([]luciJSONEndpoint, 0, len(ph.results)),
	}
	if len(telegramDCs) > 0 {
		rep.TGTotal = len(telegramDCs)
	}
	for _, r := range ph.results {
		if r.ok {
			rep.Working++
		}
		e := luciEndpointFrom(r)
		if e.TGOK && e.TGSeen {
			rep.TGOK++
		}
		rep.Endpoints = append(rep.Endpoints, e)
	}
	return rep
}

// luciEndpointFrom is shared by the final --json report and the -live feed so
// the fields a tunnel shows while the scan runs match its final result row.
func luciEndpointFrom(r endpointResult) luciJSONEndpoint {
	return luciJSONEndpoint{
		Endpoint:  r.endpoint,
		IP:        r.ip.String(),
		Node:      r.exit.colo,
		Country:   r.exit.loc,
		City:      r.exit.coloCity,
		PingMs:    ms(r.epPing),
		TunPingMs: ms(r.tunPing),
		LossPct:   int(r.loss*100 + 0.5),
		// speed is only set by the -speed phase; leave it unmeasured
		// otherwise so the UI can tell "0 Mbit" from "not tested".
		SpeedMbps:     r.speed,
		SpeedMeasured: r.speedMeasured,
		Probed:        r.ok,
		Torn:          r.ok && !r.durable,
		TGSeen:        r.tgSeen,
		TGOK:          r.tgOK,
		TGRTTMs:       ms(r.tg),
		TGDCs:         popcount8(r.tgDCs),
		TGTotal:       len(telegramDCs),
		Measured:      r.measured,
	}
}

// ms renders a duration as whole milliseconds; an unmeasured value stays 0,
// which the UI reads as "not sampled" rather than "instant".
func ms(d time.Duration) int64 {
	if d <= 0 {
		return 0
	}
	return int64(d.Round(time.Millisecond) / time.Millisecond)
}

func popcount8(v uint8) int {
	n := 0
	for v != 0 {
		n += int(v & 1)
		v >>= 1
	}
	return n
}

func writeJSON(w io.Writer, rep luciJSONReport) error {
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	return enc.Encode(rep)
}

func writeJSONError(w io.Writer, msg string) error {
	return writeJSON(w, luciJSONReport{Error: msg, Endpoints: []luciJSONEndpoint{}})
}
