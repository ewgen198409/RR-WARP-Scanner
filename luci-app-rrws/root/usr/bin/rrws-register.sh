#!/bin/sh
# OpenWRT WARP SCANNER registration ladder: standard attempt, then zeroblock
# as a last resort.
# Launched detached by luci.rrws; stdout and stderr land in the registration
# log, so every line here is visible on the page.

BIN=/usr/bin/rrws
ACCOUNT=/etc/rrws-account.json
MARK=/tmp/rrws-state/registering
ZB=127.0.0.2:19999
EXTRA="$1"

trap 'rm -f "$MARK"' EXIT

stamp() { date '+%Y-%m-%d %H:%M:%S'; }
log() { echo "$(stamp) ladder  $*"; }

listening() { netstat -tln 2>/dev/null | grep -q "$1"; }

# The engine bounds itself; this only guards against a hang.
run_engine() {
	"$BIN" register "$@" &
	epid=$!
	i=0
	while [ "$i" -lt 300 ] && kill -0 "$epid" 2>/dev/null; do
		sleep 1
		i=$((i + 1))
	done
	if kill -0 "$epid" 2>/dev/null; then
		log "engine still running after ${i}s, killing"
		kill "$epid" 2>/dev/null
	fi
	wait "$epid" 2>/dev/null
}

ok() { [ "$1" -eq 0 ] && [ -s "$ACCOUNT" ]; }

log "stage 1: standard registration"
run_engine $EXTRA -a "$ACCOUNT"
rc=$?
if ok "$rc"; then
	log "account registered (standard path)"
	exit 0
fi
log "stage 1 failed (engine rc=$rc)"

if listening "$ZB"; then
	log "stage 2: registering through zeroblock ($ZB)"
	run_engine $EXTRA -x "http://$ZB" -a "$ACCOUNT"
	rc=$?
	if ok "$rc"; then
		log "account registered (zeroblock)"
		exit 0
	fi
	log "stage 2 failed (engine rc=$rc)"
else
	log "stage 2: zeroblock not detected on $ZB, skipping"
fi

log "registration failed: all paths exhausted"
exit 1
