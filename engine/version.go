package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime/debug"
	"strconv"
	"strings"
	"time"
)

const (
	// Our package versions are not upstream warpscout versions (0.3.2-r1 vs
	// 0.19.0), so comparing against upstream produced a false "update" banner.
	ghLatestURL = "https://api.github.com/repos/ewgen198409/RR-WARP-Scanner/releases/latest"

	updateCheckTimeout = 2 * time.Second
	updateCacheTTL     = 6 * time.Hour
	updateCacheName    = "warpscout-latest-version"
)

// Set through -ldflags "-X main.version=" from the git tag; see VERSIONING.md.
var version = "dev"

func runVersionCmd(context.Context, options) error {
	fmt.Println(resolveVersion())
	return nil
}

func resolveVersion() string {
	if version != "dev" {
		return version
	}
	// "go install ...@latest" embeds the module version; a plain "go build" gives "(devel)".
	if bi, ok := debug.ReadBuildInfo(); ok && bi.Main.Version != "" && bi.Main.Version != "(devel)" {
		return strings.TrimPrefix(bi.Main.Version, "v")
	}
	return version
}

func noticeUpdate(ctx context.Context) {
	cur := resolveVersion()
	latest := latestVersion(ctx)
	if !newerVersion(latest, cur) {
		return
	}
	writeUpdateBanner(os.Stderr, newConStyles(consoleRenderer(os.Stderr)), cur, latest)
}

func writeUpdateBanner(w io.Writer, st conStyles, cur, latest string) {
	line := st.warn.Bold(true).Render("Update available") +
		st.dim.Render(": "+cur+" → ") + st.accent.Bold(true).Render(latest)
	fmt.Fprintln(w, st.box.Render(line))
	fmt.Fprintln(w)
}

// An empty answer means "unknown" - the caller stays quiet rather than failing a
// scan over a version check.
func latestVersion(ctx context.Context) string {
	path := updateCachePath()
	if v, ok := readVersionCache(path, updateCacheTTL); ok {
		return v
	}
	v := fetchLatestVersion(ctx)
	// Cached even when the fetch failed: on a network where GitHub is blocked
	// every run would otherwise pay the timeout.
	writeVersionCache(path, v)
	return v
}

// In the temp dir rather than os.UserCacheDir(): on OpenWrt that is /root/.cache
// on the flash overlay, and this file is disposable. The uid keeps a shared /tmp
// from letting the first user own it and every other one silently fail to write.
func updateCachePath() string {
	return filepath.Join(os.TempDir(), fmt.Sprintf("%s-%d", updateCacheName, os.Getuid()))
}

func readVersionCache(path string, ttl time.Duration) (string, bool) {
	if path == "" || ttl <= 0 {
		return "", false
	}
	fi, err := os.Stat(path)
	if err != nil || time.Since(fi.ModTime()) > ttl {
		return "", false
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return "", false
	}
	return strings.TrimSpace(string(data)), true
}

func writeVersionCache(path, version string) {
	if path == "" {
		return
	}
	os.WriteFile(path, []byte(version+"\n"), 0644)
}

func fetchLatestVersion(ctx context.Context) string {
	ctx, cancel := context.WithTimeout(ctx, updateCheckTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, ghLatestURL, nil)
	if err != nil {
		return ""
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return ""
	}
	var r struct {
		Tag string `json:"tag_name"`
	}
	if json.NewDecoder(resp.Body).Decode(&r) != nil {
		return ""
	}
	return strings.TrimPrefix(r.Tag, "v")
}

func newerVersion(latest, current string) bool {
	l, ok := parseVersion(latest)
	if !ok {
		return false
	}
	c, ok := parseVersion(current)
	if !ok {
		return false
	}
	for i := range l.base {
		if l.base[i] != c.base[i] {
			return l.base[i] > c.base[i]
		}
	}
	// Packages carry x.y.z-rN; after r99 the base version is bumped. Comparing
	// only the base made every new revision of the same release look "older".
	return l.rev > c.rev
}

type parsedVersion struct {
	base [3]int
	rev  int
}

func parseVersion(v string) (parsedVersion, bool) {
	var out parsedVersion
	s := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(v), "v"))
	if i := strings.LastIndex(s, "-r"); i >= 0 {
		rev, err := strconv.Atoi(s[i+2:])
		// x.y.z-rN uses N in 1..99 (build.sh rejects r0 and r100 too).
		if err != nil || rev < 1 {
			return out, false
		}
		out.rev = rev
		s = s[:i]
	}
	parts := strings.Split(s, ".")
	if len(parts) != len(out.base) {
		return out, false
	}
	for i, p := range parts {
		n, err := strconv.Atoi(p)
		if err != nil || n < 0 {
			return out, false
		}
		out.base[i] = n
	}
	return out, true
}
