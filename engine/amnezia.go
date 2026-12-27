package main

import (
	"bytes"
	"compress/zlib"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net"
	"strconv"
	"strings"
)

// The AmneziaVPN key format: a zlib-compressed JSON document behind a vpn://
// prefix. Ported from the Android exporter so both front ends hand the app the
// same key, including the AWG 3.1 fields.
const confTypeAmneziaVPN = "amneziavpn"

var amneziaAWGFields = []string{
	"Jc", "Jmin", "Jmax", "S1", "S2", "S3", "S4", "H1", "H2", "H3", "H4",
	"I1", "I2", "I3", "I4", "I5", "HeaderProtectionKey", "ContentPaddingAddition",
	"RekeyAfterTime", "RekeyTimeout", "RejectAfterTime", "KeepaliveTimeout",
	"MaxHandshakeAttempts", "RandomTrailers", "DisableCookies",
}

var amneziaAWGFieldSet = func() map[string]bool {
	m := make(map[string]bool, len(amneziaAWGFields))
	for _, f := range amneziaAWGFields {
		m[f] = true
	}
	return m
}()

func encodeAmneziaVPN(native string, isAWG bool) ([]byte, error) {
	sections, err := readTunnelSections(native)
	if err != nil {
		return nil, err
	}
	local, peer := sections["Interface"], sections["Peer"]
	if local == nil || peer == nil {
		return nil, fmt.Errorf("amneziavpn: config has no Interface/Peer sections")
	}
	interfaceFields := map[string]bool{"PrivateKey": true, "Address": true, "DNS": true, "MTU": true}
	for key := range local {
		if !interfaceFields[key] && !(isAWG && amneziaAWGFieldSet[key]) {
			return nil, fmt.Errorf("amneziavpn: unsupported interface field %q", key)
		}
	}
	peerFields := map[string]bool{"PublicKey": true, "PresharedKey": true, "Endpoint": true, "AllowedIPs": true, "PersistentKeepalive": true}
	for key := range peer {
		if !peerFields[key] {
			return nil, fmt.Errorf("amneziavpn: unsupported peer field %q", key)
		}
	}

	endpoint, ok := peer["Endpoint"]
	if !ok {
		return nil, fmt.Errorf("amneziavpn: config has no Endpoint")
	}
	host, port, err := amneziaEndpoint(endpoint)
	if err != nil {
		return nil, err
	}
	dns := splitCSV(local["DNS"])
	if !supportedAmneziaDNS(dns) {
		return nil, fmt.Errorf("amneziavpn: DNS must be one or two IPv4 resolvers")
	}
	privateKey, ok := local["PrivateKey"]
	if !ok || !isKey32(privateKey) {
		return nil, fmt.Errorf("amneziavpn: invalid PrivateKey")
	}
	publicKey, ok := peer["PublicKey"]
	if !ok || !isKey32(publicKey) {
		return nil, fmt.Errorf("amneziavpn: invalid PublicKey")
	}

	protocol := "wireguard"
	if isAWG {
		protocol = "awg"
	}
	client := map[string]any{
		"config":          native,
		"hostName":        host,
		"port":            port,
		"client_ip":       local["Address"],
		"client_priv_key": privateKey,
		"server_pub_key":  publicKey,
		"allowed_ips":     splitCSV(peer["AllowedIPs"]),
		"mtu":             defaultString(local["MTU"], "1280"),
	}
	if v, ok := peer["PersistentKeepalive"]; ok {
		client["persistent_keep_alive"] = v
	}
	if v, ok := peer["PresharedKey"]; ok {
		if !isKey32(v) {
			return nil, fmt.Errorf("amneziavpn: invalid PresharedKey")
		}
		client["psk_key"] = v
	}
	if isAWG {
		if local["Jc"] == "" || local["Jmin"] == "" || local["Jmax"] == "" {
			return nil, fmt.Errorf("amneziavpn: Jc/Jmin/Jmax are required")
		}
		// Amnezia validates S1/S2 and H1-H4 even when the native config relies
		// on the WireGuard defaults.
		client["S1"], client["S2"] = "0", "0"
		for i := 1; i <= 4; i++ {
			client[fmt.Sprintf("H%d", i)] = strconv.Itoa(i)
		}
		for _, key := range amneziaAWGFields {
			if v, ok := local[key]; ok {
				client[key] = v
			}
		}
	}

	container := "amnezia-" + protocol
	protocolConfig := map[string]any{
		"last_config":        mustJSON(client),
		"isThirdPartyConfig": true,
		"port":               strconv.Itoa(port),
		"transport_proto":    "udp",
	}
	server := map[string]any{
		"description":      "WarpScout",
		"hostName":         host,
		"dns1":             dns[0],
		"dns2":             dns[len(dns)-1],
		"defaultContainer": container,
		"containers": []any{map[string]any{
			"container": container,
			protocol:    protocolConfig,
		}},
	}

	body, err := json.Marshal(server)
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	buf.Write([]byte{byte(len(body) >> 24), byte(len(body) >> 16), byte(len(body) >> 8), byte(len(body))})
	zw, err := zlib.NewWriterLevel(&buf, 8)
	if err != nil {
		return nil, err
	}
	if _, err := zw.Write(body); err != nil {
		return nil, err
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return []byte("vpn://" + base64.URLEncoding.WithPadding(base64.NoPadding).EncodeToString(buf.Bytes())), nil
}

func mustJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

func defaultString(v, dflt string) string {
	if strings.TrimSpace(v) == "" {
		return dflt
	}
	return v
}

func splitCSV(v string) []string {
	var out []string
	for _, part := range strings.Split(v, ",") {
		if p := strings.TrimSpace(part); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func isKey32(v string) bool {
	raw, err := base64.StdEncoding.DecodeString(v)
	return err == nil && len(raw) == 32
}

func isIPv4(v string) bool {
	ip := net.ParseIP(v)
	return ip != nil && ip.To4() != nil && !strings.Contains(v, ":")
}

func supportedAmneziaDNS(dns []string) bool {
	if len(dns) < 1 || len(dns) > 2 {
		return false
	}
	for _, d := range dns {
		if !isIPv4(d) {
			return false
		}
	}
	return true
}

// AmneziaVPN needs a literal IPv4 endpoint (or a bracketed IPv6 one); a domain
// would have to be resolved by the client, which its import format does not do.
func amneziaEndpoint(endpoint string) (string, int, error) {
	host, portStr, err := net.SplitHostPort(endpoint)
	if err != nil {
		return "", 0, fmt.Errorf("amneziavpn: bad endpoint %q: %v", endpoint, err)
	}
	port, err := strconv.Atoi(portStr)
	if err != nil || port < 1 || port > 65535 {
		return "", 0, fmt.Errorf("amneziavpn: bad endpoint port %q", portStr)
	}
	if strings.Contains(host, ":") {
		if !strings.HasPrefix(endpoint, "[") || !strings.Contains(endpoint, "]:") {
			return "", 0, fmt.Errorf("amneziavpn: IPv6 endpoint must be bracketed")
		}
		if net.ParseIP(host) == nil {
			return "", 0, fmt.Errorf("amneziavpn: bad IPv6 endpoint %q", host)
		}
	} else if !isIPv4(host) {
		return "", 0, fmt.Errorf("amneziavpn: AmneziaVPN needs an IPv4 endpoint, got %q", host)
	}
	return host, port, nil
}

func readTunnelSections(text string) (map[string]map[string]string, error) {
	sections := map[string]map[string]string{}
	var current map[string]string
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if strings.HasPrefix(line, "[") && strings.HasSuffix(line, "]") {
			name := line[1 : len(line)-1]
			if name != "Interface" && name != "Peer" {
				return nil, fmt.Errorf("amneziavpn: unexpected section %q", name)
			}
			if _, dup := sections[name]; dup {
				return nil, fmt.Errorf("amneziavpn: duplicate section %q", name)
			}
			current = map[string]string{}
			sections[name] = current
			continue
		}
		eq := strings.IndexByte(line, '=')
		if eq <= 0 || current == nil {
			return nil, fmt.Errorf("amneziavpn: malformed line %q", line)
		}
		key, value := strings.TrimSpace(line[:eq]), strings.TrimSpace(line[eq+1:])
		if value == "" {
			return nil, fmt.Errorf("amneziavpn: empty %s", key)
		}
		if _, dup := current[key]; dup {
			return nil, fmt.Errorf("amneziavpn: duplicate %s", key)
		}
		current[key] = value
	}
	if len(sections) != 2 {
		return nil, fmt.Errorf("amneziavpn: config must contain exactly Interface and Peer")
	}
	return sections, nil
}
