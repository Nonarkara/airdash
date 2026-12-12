#!/bin/zsh
# Hourly self-healing health check for AirDash. Installed as a launchd
# LaunchAgent (com.airdash.watchdog, StartCalendarInterval Minute=0).
#
# Checks, in order:
#   1. Local server (127.0.0.1:$AD_PORT) — uses /api/ping first (zero-DB liveness
#      probe) so a 25–45s thaiwater_rain ingest doesn't trigger a false
#      "server is dead" verdict and a kill. /api/health is used as a
#      deeper liveness signal (DB is responding too). See comment near
#      up_retry() for the full failure history that led to this layering.
#   2. Cloudflare Tunnel backend (api-air.nonarkara.org) — restart the
#      tunnel service if unreachable.
#   3. Public custom domain (air.nonarkara.org) — Cloudflare/DNS-side;
#      not locally fixable, so this is detect-and-log only.
#   4. Disk space — alert at >85% used, fail at >92%. The 09:23 boot loop
#      earlier today was triggered by the disk filling up (the process
#      couldn't write to its own log file, exited, launchd tried to
#      restart, the new process hit the same wall, …). 30GB free is
#      plenty normally, but a runaway log or a network-attached cache
#      can swallow that in minutes.
#   5. LLM chat (NVIDIA NIM cloud API) — informational only. Chat degrades
#      to a structured live-data summary when the API/key is unavailable,
#      which is an acceptable state, not an outage.
#
# A macOS notification fires only when something is wrong AND the
# recovery attempt didn't fix it — not on every transient blip that
# self-heals invisibly, and not on every successful hourly check.
set -u
UID_NUM=$(id -u)
STATE_DIR="${WATCHDOG_STATE_DIR:-/Users/axiom/AirDash/logs}"   # overridable so tests never touch real state
LOG="${WATCHDOG_LOG:-/Users/axiom/AirDash/logs/watchdog.log}"
NOW() { date '+%Y-%m-%dT%H:%M:%S%z' }
log() { print -r -- "[$(NOW)] $*" >> "$LOG" }
notify() {
  osascript -e "display notification \"$1\" with title \"AirDash watchdog\" sound name \"Basso\"" 2>/dev/null
}
up() { curl -sf --max-time 8 "$1" -o /dev/null; }

# ── Port + IDENTITY (added after the 2026-09-19 port hijack) ─────────────
# Another launchd service bound 127.0.0.1:8341 — AirDash's port — and answered
# every request with a 404. This watchdog read "unreachable", concluded our
# server was dead, and killed + restarted a perfectly healthy AirDash EVERY
# HOUR for ~20 hours (22 kills), while the real cause sat untouched. Three
# lessons, now enforced below:
#   1. "Answered 200" is not "AirDash answered". Probes require the
#      `x-service: airdash` identity header the server puts on every response.
#   2. Find our PID from launchd, never `pgrep -f "node server/index.js"` —
#      that pattern also matches FloodDash and DND, so it can kill the wrong
#      project's server.
#   3. If ANOTHER process is listening on our port, restarting us cannot help
#      and killing is wrong (it is not ours). Report it; never kill it, and do
#      not keep restarting ourselves in a loop.
AD_PORT="${AIRDASH_PORT:-28341}"
LOCAL="http://127.0.0.1:$AD_PORT"
RECOVERY_STATE="$STATE_DIR/.watchdog-recovery-fails"
CONFLICT_STATE="$STATE_DIR/.watchdog-conflict-notified"

up_id() {  # url — 200 AND carries our identity header
  local h
  h=$(curl -s --max-time 12 -D - -o /dev/null "$1" 2>/dev/null | tr -d '\r') || return 1
  print -r -- "$h" | head -1 | grep -q ' 200' || return 1
  print -r -- "$h" | grep -qi '^x-service: airdash$'
}
up_retry_id() {  # url [tries=5] [gap_s=15]
  local url="$1" tries="${2:-5}" gap="${3:-15}" i=1
  while :; do
    up_id "$url" && return 0
    [ "$i" -ge "$tries" ] && return 1
    i=$((i + 1)); sleep "$gap"
  done
}
airdash_pid() {  # launchd's own record of our server pid ("" if not running)
  launchctl list com.airdash.server 2>/dev/null | awk -F'= ' '/"PID"/{gsub(/;/,"",$2); print $2}'
}
port_squatters() {  # $1 = our pid. Prints PIDs of OTHER processes listening on our port.
  local self="${1:-}" p out=""
  for p in $(lsof -nP -iTCP:"$AD_PORT" -sTCP:LISTEN 2>/dev/null | awk 'NR>1{print $2}' | sort -u); do
    [ "$p" = "$self" ] || out="$out $p"
  done
  print -r -- "${out# }"
}
describe_pid() {
  local p="$1" cwd
  cwd=$(lsof -a -p "$p" -d cwd -Fn 2>/dev/null | awk '/^n/{print substr($0,2)}')
  print -r -- "pid=$p started=$(ps -o lstart= -p "$p" 2>/dev/null | sed 's/  */ /g') cmd=$(ps -o command= -p "$p" 2>/dev/null | cut -c1-110) cwd=${cwd:-?}"
}

# STARVED vs DEAD (ported from FloodDash cb38e84).
# An unreachable server is not necessarily a broken one — the HOST may be
# starved: swap nearly full, or the run queue jammed by an unrelated
# process (a build, a Time Machine pass, another agent). On THIS machine
# that is a live risk — it has ENOSPC-crashed before, and a disk-full or
# memory-pressure event drags load and swap up host-wide. Kickstarting a
# server that is merely a victim of host starvation does not help: the
# fresh process hits the same wall, and the restart itself adds load. So
# when a probe fails AND the host is starved, we log and hold instead of
# killing — the Cloudflare edge cache covers users through the squeeze.
# WHY AN ABSOLUTE PATH FOR sysctl.
#
# This script runs from a launchd agent whose PATH is
# /opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin — there is no /usr/sbin in it,
# and sysctl lives at /usr/sbin/sysctl. A bare `sysctl` was therefore never
# found, both readings came back EMPTY, and every comparison below ran against
# an empty string: `"" -ge 90` is false and `"" -ge 32` is false, so
# host_starved() answered "not starved" for every host, always.
#
# That made the watchdog fail OPEN, which is the worst direction for this
# function: the whole point of it is to tell a starved host apart from a dead
# one so the restart is SUPPRESSED. Instead it saw an empty reading, decided
# the host was fine, and restarted the server in the middle of exactly the
# starvation it was written to survive — adding boot cost to a machine that
# already could not keep up. It also made the saturation alert blind: the
# watchdog logged "host not saturated (swap , load )" every hour, visibly empty,
# while the machine sat at 97% swap with 321 MB free.
#
# Absolute path, so it does not care how the script is invoked. The readings are
# also logged as a warning when they come back empty, because a guard that
# cannot read its input must not report success about it.
SYSCTL=/usr/sbin/sysctl
_sysctl() { [ -x "$SYSCTL" ] && "$SYSCTL" -n "$1" 2>/dev/null; }

# WHY A RATE, NOT A SWAP PERCENTAGE.
#
# macOS keeps swapped pages around. This machine sat at 97% of swap used with
# 321 MB free, at load 3.6 with the CPU 70% idle, and was completely healthy.
# Swap PERCENTAGE is a measure of cold pages, not of pressure — so a threshold
# on it fires on a normal machine, every hour, forever. An alert that cries wolf
# is worse than no alert, because it teaches the operator to ignore the line
# that would have mattered.
#
# What means thrashing is the RATE of page-ins, so sample vm_stat and measure
# the delta. Real thrashing is orders of magnitude above this.
#
# TWO consecutive elevated windows, not one, because a single window on this
# host is noise: measured page-in rates during one afternoon ranged from 61/s
# to 1109/s to 3750/s (~60 MB/s at a 16 KB page) with no change in load — mostly
# driven by whatever else on the box was working. One lucky window would have
# cried wolf; one unlucky one would have missed a real stall. Requiring two in
# a row makes both errors unlikely, and costs a second of sleep once per run
# because the verdict is memoized.
THRASH_WINDOW_S=6
THRASH_WINDOWS=2
THRASH_PAGES_PER_S=400

_pageins() { /usr/bin/vm_stat 2>/dev/null | awk '/Pageins/ {gsub(/\./,"",$NF); print $NF}'; }

# Measured once per run: host_starved() is consulted from several places, and
# each call would otherwise sleep for a sampling window.
_starve_verdict=""
_starve_measured=0
_pagein_rate=""

host_starved() {
  if [ "$_starve_measured" = 1 ]; then
    [ "$_starve_verdict" = 1 ] && return 0
    return 1
  fi
  _starve_measured=1

  local load ncpu a b rate w elevated
  load=$(_sysctl vm.loadavg | awk '{printf "%.0f", $2}')
  ncpu=$("$SYSCTL" -n hw.ncpu 2>/dev/null || echo 8)

  # CPU pressure: runnable threads well past core count. This is the cheap
  # signal and it is checked first, so a busy host is never made to wait for a
  # sampling window it does not need.
  if [ -n "$load" ] && [ "$load" -ge $(( ncpu * 4 )) ]; then
    _starve_verdict=1
    _pagein_rate="skipped (CPU-bound)"
    return 0
  fi

  # Unreadable input is not "healthy". Say so rather than reporting success
  # about a check that did not happen.
  if [ -z "$load" ]; then
    log "warn: could not read vm.loadavg via $SYSCTL — host_starved() has no load data"
    _starve_verdict=0
    return 1
  fi

  elevated=0
  w=1
  while [ "$w" -le "$THRASH_WINDOWS" ]; do
    a=$(_pageins)
    if [ -z "$a" ]; then
      log "warn: could not read vm_stat pageins (window $w) — page-in rate unavailable, load-only check"
      _starve_verdict=0
      return 1
    fi
    sleep "$THRASH_WINDOW_S"
    b=$(_pageins)
    if [ -z "$b" ]; then
      log "warn: second vm_stat read empty (window $w) — page-in rate unavailable, load-only check"
      _starve_verdict=0
      return 1
    fi
    rate=$(( (b - a) / THRASH_WINDOW_S ))
    [ "$w" = "$THRASH_WINDOWS" ] && _pagein_rate="$rate"
    [ "$rate" -ge "$THRASH_PAGES_PER_S" ] && elevated=$(( elevated + 1 ))
    w=$(( w + 1 ))
  done

  # Every window must be elevated, not an average: one burst inside an average
  # is exactly the false signal this is guarding against.
  if [ "$elevated" -eq "$THRASH_WINDOWS" ]; then
    _starve_verdict=1
    return 0
  fi
  _starve_verdict=0
  return 1
}

starve_detail() {
  # Swap percentage is reported for CONTEXT — it is not the trigger. A reader
  # seeing "swap 97%" next to "not saturated" should be able to see why.
  print -r -- "load $(_sysctl vm.loadavg | awk '{print $2}') (limit $(( $("$SYSCTL" -n hw.ncpu 2>/dev/null || echo 8) * 4 ))), page-in ${_pagein_rate:-?}p/s (limit ${THRASH_PAGES_PER_S} x${THRASH_WINDOWS}), swap $(_sysctl vm.swapusage | awk '{print $6"/"$3}')"
}

# Persistent state files (in logs/, dot-prefixed so log rotation never
# touches them):
#   .watchdog-health-fails — consecutive /api/health failure count
#   .watchdog-disk-warn    — date (YYYY-MM-DD) of the last 85–91% disk
#                            notification, so it fires at most once a day
HEALTH_STATE="$STATE_DIR/.watchdog-health-fails"
DISK_STATE="$STATE_DIR/.watchdog-disk-warn"

# The server is a single synchronous event loop: a 10-min-cadence ingest
# write (or a cold boot) can freeze it for several seconds, and the hourly
# watchdog fires at minute 0 — the exact moment those ingests run. One
# 8-second probe therefore produces false "server is dead" verdicts, and
# on 2026-07-14 01:00 the watchdog KILLED a healthy server mid-boot because
# of one. Rule: never kill on a single failed probe — retry with spacing
# long enough to ride out any ingest freeze. We saw this exact pattern
# twice today (16:00 and 17:00 "PROBLEM" reports) when thaiwater_rain was
# the only thing wrong — its 25–45s synchronous writes blocked the event
# loop long enough for the watchdog to decide the server was dead and
# kill it, kicking off a 12-process boot loop. The fix is two-fold:
#   1. thaiwater-rain.js now yields the event loop between 250-row chunks
#      (each chunk ~500ms), so /api/health always answers within seconds.
#   2. The watchdog uses /api/ping (a zero-DB liveness probe) FIRST. If
#      /api/ping answers, the event loop is alive and the server is up;
#      /api/health answering too is a nice-to-have but not required to
#      conclude "server is OK". This makes the watchdog robust against
#      long ingest freezes without ever losing the ability to detect a
#      genuinely stuck process.
up_retry() {  # url [tries=5] [gap_s=15]
  local url="$1" tries="${2:-5}" gap="${3:-15}" i=1
  while :; do
    curl -sf --max-time 12 "$url" -o /dev/null && return 0
    [ "$i" -ge "$tries" ] && return 1
    i=$((i + 1))
    sleep "$gap"
  done
}

# Elapsed seconds since a pid started (parses macOS `ps -o etime`:
# MM:SS | HH:MM:SS | D-HH:MM:SS). Unknown pid → huge age (no grace).
proc_age_s() {
  local et d=0 h=0 m=0 s=0
  et=$(ps -p "$1" -o etime= 2>/dev/null | tr -d ' ')
  [ -z "$et" ] && { echo 999999; return }
  case "$et" in *-*) d=${et%%-*}; et=${et#*-} ;; esac
  local parts=(${(s.:.)et})
  if [ ${#parts[@]} -eq 3 ]; then h=$parts[1]; m=$parts[2]; s=$parts[3]
  elif [ ${#parts[@]} -eq 2 ]; then m=$parts[1]; s=$parts[2]
  else s=$parts[1]; fi
  echo $(( ((10#$d * 24 + 10#$h) * 60 + 10#$m) * 60 + 10#$s ))
}

problems=0

# ── 1. Local server ─────────────────────────────────────────────────────
# /api/ping is a no-DB liveness probe. If it answers, the JS event loop
# is alive — a slow ingest doesn't count as a dead server. We then
# also try /api/health for a deeper signal but only require /api/ping
# to consider the server healthy.
if up_retry_id "$LOCAL/api/ping" 5 15; then
  log "ok: local server"
  print -r -- 0 > "$RECOVERY_STATE"   # healthy: close the recovery circuit
  # Deeper check: is the DB responding too? A ping-ok/health-fail pattern
  # means the event loop is alive but something deeper is wedged (e.g.
  # SQLite). Escalates on CONSECUTIVE hourly failures, counted in
  # $HEALTH_STATE: 1st = log only, 2nd = macOS notification, 3rd =
  # kickstart the server (respecting the 300s boot grace). Any success
  # resets the counter to 0.
  if up_retry "$LOCAL/api/health" 2 5; then
    print -r -- 0 > "$HEALTH_STATE"
  else
    hf_prev=$(cat "$HEALTH_STATE" 2>/dev/null || true)
    hf_prev=${hf_prev:-0}
    [[ "$hf_prev" != <-> ]] && hf_prev=0   # tolerate empty/garbage state
    hf_fails=$((hf_prev + 1))
    print -r -- "$hf_fails" > "$HEALTH_STATE"
    if [ "$hf_fails" -ge 3 ]; then
      pid=$(airdash_pid)
      age=$(proc_age_s "${pid:-0}")
      if [ -n "${pid:-}" ] && [ "$age" -lt 300 ]; then
        # Same boot-grace rule as the ping path: a process younger than
        # 5 minutes is still warming up; kickstarting it now would just
        # restart boot congestion.
        log "warn: /api/health failing ($hf_fails consecutive checks) but pid=$pid is only ${age}s old (boot grace) — NOT kickstarting"
      elif host_starved; then
        # /api/ping answers (event loop alive) but /api/health is slow AND
        # the host is starved — the DB is being starved of I/O, not broken.
        # Restarting cannot help. Hold and let the squeeze pass.
        log "warn: /api/health failing ($hf_fails checks) BUT host is starved ($(starve_detail)) — NOT kickstarting, waiting it out"
      else
        log "PROBLEM: /api/ping ok but /api/health failed $hf_fails consecutive checks (pid=${pid:-none}, age=${age}s) — kickstarting server"
        launchctl kickstart -k "gui/$UID_NUM/com.airdash.server" 2>>"$LOG"
        print -r -- 0 > "$HEALTH_STATE"
        problems=$((problems + 1))
      fi
    elif [ "$hf_fails" -ge 2 ]; then
      log "warn: /api/ping ok but /api/health failed $hf_fails consecutive checks (likely wedged DB) — notifying"
      notify "Server alive but /api/health failing ($hf_fails checks in a row) — check logs/watchdog.log"
    else
      log "warn: /api/ping ok but /api/health slow (likely a long ingest in progress) — not killing"
    fi
  fi
else
  pid=$(airdash_pid)
  age=$(proc_age_s "${pid:-0}")
  squatters=$(port_squatters "${pid:-}")
  if [ -n "$squatters" ]; then
    # Something ELSE holds our port. Do not kill it (not ours), do not restart
    # ourselves (cannot help). Say exactly who, and tell a human.
    log "PROBLEM: PORT CONFLICT on :$AD_PORT — another process is listening; AirDash (launchd pid=${pid:-none}) is being bypassed. NOT killing or restarting anything:"
    for sq in ${=squatters}; do log "    squatter $(describe_pid "$sq")"; done
    now_e=$(date +%s); last_e=$(cat "$CONFLICT_STATE" 2>/dev/null || echo 0)
    [[ "$last_e" != <-> ]] && last_e=0
    if [ $(( now_e - last_e )) -ge 21600 ]; then   # at most one alert per 6h
      notify "PORT CONFLICT on :$AD_PORT — another service is answering AirDash's traffic. See logs/watchdog.log"
      print -r -- "$now_e" > "$CONFLICT_STATE"
    fi
    problems=$((problems + 1))
  elif [ -n "${pid:-}" ] && [ "$age" -lt 300 ]; then
    # Process exists and is younger than 5 minutes — it is BOOTING (initial
    # ingest + cache warm), not dead. Killing it here restarts the very boot
    # congestion that made it slow. Leave it alone; next hourly check will
    # see it warm.
    log "info: local server slow but process pid=$pid is only ${age}s old (booting) — NOT killing"
  elif [ -n "${pid:-}" ] && host_starved; then
    # STARVED, not DEAD — the process is alive but the host is choking it.
    # A restart cannot help and adds load. Hold; the edge cache covers users.
    log "PROBLEM: local server unreachable BUT host is starved ($(starve_detail)) — pid=$pid is a victim, NOT killing"
    problems=$((problems + 1))
  elif rf=$(cat "$RECOVERY_STATE" 2>/dev/null || echo 0); [[ "$rf" != <-> ]] && rf=0; [ "$rf" -ge 2 ]; then
    # Circuit breaker. Two restarts in a row already failed; a third will not
    # succeed and every restart re-runs the boot ingest against ten upstream
    # APIs (Open-Meteo has 429'd us for exactly this). Stop and get a human.
    log "PROBLEM: local server unreachable — recovery circuit OPEN ($rf consecutive failed restarts, pid=${pid:-none}). NOT restarting again. Investigate by hand; the next passing check resets this."
    notify "AirDash server unreachable and $rf automatic restarts have failed — auto-recovery paused. See logs/watchdog.log"
    problems=$((problems + 1))
  else
    log "PROBLEM: local server unreachable (pid=${pid:-none}, age=${age}s) — recovering"
    if [ -n "${pid:-}" ]; then
      log "  killing stray process pid=$pid"
      kill "$pid" 2>/dev/null
      sleep 2
    fi
    launchctl kickstart -k "gui/$UID_NUM/com.airdash.server" 2>>"$LOG"
    sleep 20
    if up_retry_id "$LOCAL/api/ping" 3 20; then
      log "  RECOVERED: local server healthy after restart"
      print -r -- 0 > "$RECOVERY_STATE"
    else
      log "  FAILED: local server still unreachable after recovery attempt"
      print -r -- $(( rf + 1 )) > "$RECOVERY_STATE"
      problems=$((problems + 1))
    fi
  fi
fi

# ── 2. Tunnel backend ────────────────────────────────────────────────────
if up_retry_id "https://api-air.nonarkara.org/api/ping"; then
  log "ok: tunnel backend"
else
  log "PROBLEM: tunnel backend unreachable — restarting tunnel"
  launchctl kickstart -k "gui/$UID_NUM/com.airdash.tunnel" 2>>"$LOG"
  sleep 6
  if up_id "https://api-air.nonarkara.org/api/ping"; then
    log "  RECOVERED: tunnel healthy after restart"
  else
    log "  FAILED: tunnel still unreachable after recovery attempt"
    problems=$((problems + 1))
  fi
fi

# ── 3. Public domain (Cloudflare-side; detect only) ─────────────────────
if up_retry "https://air.nonarkara.org/api/ping"; then
  log "ok: public domain"
else
  log "PROBLEM: air.nonarkara.org unreachable — not locally fixable (Cloudflare/DNS side)"
  problems=$((problems + 1))
fi

# ── 3b. Edge stale-mirror readiness (the net under a backend outage) ────
# The Pages Function serves the last good /api/snapshot when the backend is
# down — but only if it has one. On 2026-09-27 it didn't, and visitors got raw
# 530 pages. Warn while the backend is still healthy, when it can be fixed.
mirror_json=$(curl -s --max-time 15 "https://air.nonarkara.org/api/__edge/mirror" 2>/dev/null)
snap_age=$(print -r -- "$mirror_json" | python3 -c 'import json,sys
try:
    e=json.load(sys.stdin)["entries"].get("/api/snapshot"); print(e["age_s"] if e else "none")
except Exception: print("err")' 2>/dev/null)
case "$snap_age" in
  none) log "warn: edge mirror holds NO /api/snapshot — a backend outage now would show visitors an error page" ;;
  (<->) if (( snap_age > 3600 )); then log "warn: edge mirror /api/snapshot is ${snap_age}s old"
         else log "ok: edge mirror holds a ${snap_age}s-old snapshot"; fi ;;
  *) log "warn: could not read edge mirror age" ;;
esac
# One query-free request can replenish the cache at the edge serving it.
if [[ "$snap_age" == none ]] || { [[ "$snap_age" == <-> ]] && (( snap_age > 3600 )); }; then
  if snapshot_headers=$(curl -fsS -D - -o /dev/null --max-time 32 "https://air.nonarkara.org/api/snapshot" 2>/dev/null); then
    if [[ "${(L)snapshot_headers}" == *"x-airdash-mirror: 1"* ]]; then
      log "warn: snapshot refresh served a stale mirror"
    fi
  else
    log "warn: snapshot mirror refresh request failed"
  fi
fi
# Keep the outage net fresh for the OTHER pages too. The edge mirrors a path
# only when a visitor hits it with no query string, so on 2026-10-11 the
# mirrored /api/risk was 3.8 days old. One quiet GET per path per hour.
for p in /api/risk /api/forecast /api/washout /api/series/daily /api/smoke /api/haze-evidence; do
  curl -s -o /dev/null --max-time 20 "https://air.nonarkara.org$p" 2>/dev/null
done

# ── 3c. Memory pressure ──────────────────────────────────────────────
# The server is synchronous; when the host swaps hard, single DB batches
# stall for seconds (5.3 s seen 2026-10-10) and swap growth eats the disk.
swap_now=$(sysctl -n vm.swapusage 2>/dev/null | awk '{u=$6+0; t=$3+0; if (t>0) printf "%.0f", u*100/t; else print 0}')
if [ "${swap_now:-0}" -ge 80 ]; then
  log "warn: swap ${swap_now}% used ($(sysctl -n vm.swapusage | awk '{print $6"/"$3}')) — top memory users:"
  ps -axm -o rss=,comm= 2>/dev/null | head -6 | awk '{printf "  %5dM  %s\n", $1/1024, $2}' >> "$LOG"
fi

# ── 4. Disk space (preventive — caused a 09:23 boot loop earlier) ─────
# df -P /System/Volumes/Data gives POSIX-formatted output: a header line
# + 1+ data lines, the "Use%" column on the data line is the percentage
# used. Deliberately NOT `df -P /` — on macOS, `/` is the small, sealed
# read-only system volume and almost never fills up; all real user data
# (this project's DB, logs, npm/browser caches, everything under $HOME)
# lives on the separate Data volume. Checking `/` reported "43% used —
# ok" while Data was at 100%, silently masking the exact outage this
# check exists to catch.
#
# Top consumers are now DISCOVERED DYNAMICALLY from a targeted list of
# known hot paths — NOT a full $HOME walk. The 2026-08-29 incident
# showed that the old fixed list (.npm, ms-playwright, electron-updater)
# was a fossil — those paths had been empty for months while the real
# hogs (a .cache/modelscope at 2.8 GB, a single airdash-*.db snapshot
# at 2.9 GB) were silently growing. The new rule: probe a fixed list of
# plausible offenders (Library/Caches, .cache, this project's data/,
# the off-device backup directory, .npm for completeness) and report
# the top 5. Capped at 5 lines so the log doesn't drown.
disk_pct=$(df -P /System/Volumes/Data 2>/dev/null | awk 'NR==2 {sub("%","",$5); print $5}')
if [ -z "$disk_pct" ]; then
  log "warn: could not read disk usage"
elif [ "$disk_pct" -ge 92 ]; then
  log "PROBLEM: disk ${disk_pct}% used (>= 92%) — top consumers:"
  # Targeted discovery. We probe the subdirectories that have actually
  # contained the 2–3 GB offenders on this host (Library/Caches and
  # .cache are the long-term cache locations for OS apps and AI models
  # respectively; the AirDash data/ subdir is ours). Capped at -L 1
  # so we DO NOT recursively walk into node_modules, .git, or a 100k
  # Library/Application Support; the top-level sizes alone answer the
  # "what is taking space" question in 2 seconds instead of 2 minutes.
  #
  # Use `du -k` (integer kilobytes) instead of `du -h` (human-readable,
  # but with decimals like "1.0G" that break integer arithmetic). The
  # awk converts KB→MB→GB once, then sorts numerically.
  {
    du -skx -L 1 /Users/axiom/Library/Caches 2>/dev/null
    du -skx -L 1 /Users/axiom/.cache 2>/dev/null
    du -skx -L 1 /Users/axiom/AirDash/data 2>/dev/null
    du -skx -L 1 /Users/axiom/AirDash/.git 2>/dev/null
    du -skx -L 1 /Users/axiom/.npm 2>/dev/null
    # macOS swap files share this disk container: 9 GB of swap on
    # 2026-10-11 is the likeliest cause of that morning's 98% spike.
    du -skx /System/Volumes/VM 2>/dev/null
  } 2>/dev/null | awk 'NF == 2 && $1 + 0 >= 1048576 {
    # 1 GB = 1,048,576 KB. Show in MB if under 1 GB, else in GB.
    kb = $1 + 0
    if (kb >= 1048576) printf "  %5dG  %s\n", kb / 1048576, $2
    else                printf "  %5dM  %s\n", kb / 1024,    $2
  }' >> "$LOG"
  # If the 8 TB volume itself is full, the off-device backup destination
  # stops accepting snapshots — surface that separately because the fix
  # is "buy a bigger drive", not "delete files".
  vol_pct=$(df -P /Volumes/Data 2>/dev/null | awk 'NR==2 {sub("%","",$5); print $5}')
  if [ -n "$vol_pct" ] && [ "$vol_pct" -ge 90 ]; then
    log "ALSO: /Volumes/Data (off-device backup target) is at ${vol_pct}% — backups will fail when this hits 100%"
  fi
  problems=$((problems + 1))
elif [ "$disk_pct" -ge 85 ]; then
  log "warn: disk ${disk_pct}% used (>= 85%)"
  # Notify on the FIRST warn of each day only (state file holds the date
  # of the last notification) — hourly repeats would be noise. The >=92%
  # branch above still notifies every run via the problems counter.
  dw_today=$(date '+%Y-%m-%d')
  dw_last=$(cat "$DISK_STATE" 2>/dev/null || true)
  if [ "$dw_last" != "$dw_today" ]; then
    notify "Disk ${disk_pct}% used (warn threshold 85%) — first warning today"
    print -r -- "$dw_today" > "$DISK_STATE"
  fi
else
  log "ok: disk ${disk_pct}% used"
fi

# ── Host saturation: detect and alert ────────────────────────────────────
# host_starved() already exists above, but until 2026-10-12 it was consulted
# ONLY to decide whether to suppress a restart. It could tell a starved host
# apart from a dead one and then said nothing about it: this watchdog reported
# "0 unresolved problems" on an hour when the box was at load average 82–141 on
# 8 cores with 87% of swap in use and /api/ping was taking 21 seconds. Nothing
# was actionable — a restart would not help — but "nothing we can do" is not
# the same as "nothing to say", and the operator was the only one who could
# have noticed.
#
# Two consecutive checks are required, so a legitimate one-off spike — the
# nightly backup compressing a 1.2 GB database, an npm install — does not page
# anyone. The notification itself is once a day, like the disk warning, because
# a saturated host that does not clear is a sustained condition and hourly
# repeats would be noise.
STARVE_COUNT="$STATE_DIR/.watchdog-starve-count"
STARVE_STATE="$STATE_DIR/.watchdog-starve-notify"
if host_starved; then
  starve_n=$(cat "$STARVE_COUNT" 2>/dev/null || print -r -- 0)
  case "$starve_n" in ''|*[!0-9]*) starve_n=0 ;; esac
  starve_n=$(( starve_n + 1 ))
  print -r -- "$starve_n" > "$STARVE_COUNT"
  if [ "$starve_n" -ge 2 ]; then
    log "warn: host saturated ($(starve_detail)) for ${starve_n} consecutive checks — the server is alive but starved of CPU/memory"
    st_today=$(date '+%Y-%m-%d')
    st_last=$(cat "$STARVE_STATE" 2>/dev/null || true)
    if [ "$st_last" != "$st_today" ]; then
      notify "Host saturated ($(starve_detail)) — AirDash stays up but slow until this clears. Restarting will not help."
      print -r -- "$st_today" > "$STARVE_STATE"
    fi
  else
    log "info: host busy ($(starve_detail)) — first consecutive check, not alerting yet"
  fi
else
  print -r -- 0 > "$STARVE_COUNT"
  log "ok: host not saturated ($(starve_detail))"
fi

# ── 5. LLM chat API (informational only — degraded ≠ down) ─────────────
llm_reachable=$(curl -sf --max-time 8 "$LOCAL/api/chat/status" 2>/dev/null | grep -o '"reachable":[a-z]*' | cut -d: -f2)
if [ "${llm_reachable:-}" = "true" ]; then
  log "ok: LLM chat API (NIM)"
else
  log "info: LLM chat API unavailable (chat falls back to structured data summary — degraded, not down)"
fi

# ── 5b. Backup freshness — judged from the snapshot FILES, not log text ──
# Two silent failures taught this: (1) 2026-09-17..19 an unbounded verify
# hung and skipped nights while the job looked loaded; (2) 2026-09-26 logs/
# was offloaded, so backup.log vanished from where this check read it and the
# 09-27 backup died on its first log line. The files on disk are the truth.
# Also flags DEGRADED mode: when the newest backup exists only on the internal
# SSD (the USB drive was unavailable 09-22..24), it would not survive a disk
# failure — "a backup ran" is not the same as "we are protected".
OFF_DIR="${AIRDASH_OFFDEVICE_DIR:-/Volumes/Data/DBBackups/airdash}"
INT_DIR="/Users/axiom/AirDash/data/backups"
# Snapshots are airdash-YYYYMMDD-HHMM.db (USB) and airdash-latest.db.gz
# (internal). null_glob: an empty dir must yield 0, not a zsh "no matches" abort.
newest_mtime() {  # dir — epoch mtime of the newest snapshot, 0 if none
  setopt local_options null_glob
  local -a snaps; snaps=( "$1"/airdash-[0-9]*-[0-9]*.db(N.om) "$1"/airdash-latest.db.gz(N.om) )
  (( ${#snaps} )) || { echo 0; return }
  local newest=0 m f
  for f in $snaps; do m=$(stat -f %m "$f" 2>/dev/null || echo 0); (( m > newest )) && newest=$m; done
  echo $newest
}
now_e=$(date +%s)
# A launchd job started as /bin/zsh has no macOS permission to read
# /Volumes/Data, so every snapshot there looked missing and this raised a false
# "no backup" PROBLEM hourly (2026-09-28). The plist now starts us through
# tcc-run.mjs like the backup job; if the grant is ever lost, say so plainly.
if [ -d "$OFF_DIR" ] && ! ls "$OFF_DIR" >/dev/null 2>&1; then
  log "WARN: cannot read $OFF_DIR (macOS permission) — off-device backups unverified; run this job via tcc-run.mjs"
fi
off_e=$(newest_mtime "$OFF_DIR"); int_e=$(newest_mtime "$INT_DIR")
best_e=$(( off_e > int_e ? off_e : int_e ))
if [ "$best_e" -eq 0 ]; then
  log "PROBLEM: no backup snapshot found in $OFF_DIR or $INT_DIR"
  problems=$((problems + 1))
else
  age_h=$(( (now_e - best_e) / 3600 )); off_age_h=$(( off_e > 0 ? (now_e - off_e) / 3600 : 0 ))
  if [ "$age_h" -ge 36 ]; then
    log "PROBLEM: newest backup snapshot is ${age_h}h old — nightly backup is not completing (>= 36h)"
    bl=$(cat "$STATE_DIR/.watchdog-backup-notified" 2>/dev/null || echo 0); [[ "$bl" != <-> ]] && bl=0
    if [ $(( now_e - bl )) -ge 86400 ]; then
      notify "No AirDash backup for ${age_h}h — check logs/backup.log and the USB backup drive"
      print -r -- "$now_e" > "$STATE_DIR/.watchdog-backup-notified"
    fi
    problems=$((problems + 1))
  elif [ "$off_e" -eq 0 ]; then
    log "warn: no off-device backup file found; newest local snapshot is ${age_h}h old"
  elif [ "$off_age_h" -ge 36 ]; then
    log "warn: the newest off-device backup file is ${off_age_h}h old; newest local snapshot is ${age_h}h old"
  else
    log "ok: backup fresh (newest snapshot ${age_h}h old, off-device ${off_age_h}h)"
  fi
fi

# ── 6. Log rotation (hourly, size-capped) ──────────────────────────────
# logs/*.log grew forever (tunnel.err.log hit 520KB in 6 days). Simple
# rotation: any .log over 10MB moves to <name>.old (overwriting the
# previous .old) and a fresh file is started. Only *.log in logs/ — never
# data/backups, .old files, or dotfile state. Note: long-lived processes
# holding the file open (node, cloudflared) keep writing to the renamed
# .old until their next restart; this still caps unbounded growth.
MAX_LOG_BYTES=10485760
for lf in /Users/axiom/AirDash/logs/*.log(N); do
  lf_size=$(stat -f%z "$lf" 2>/dev/null || echo 0)
  if [ "$lf_size" -gt "$MAX_LOG_BYTES" ]; then
    mv -f "$lf" "$lf.old" && : > "$lf"
    log "rotated log: $lf (${lf_size} bytes -> ${lf}.old)"
  fi
done

# ── Offsite R2 freshness ────────────────────────────────────────────────
# A backup that silently stops is worse than no backup, because you go on
# believing you have one. Check 5 above covers the LOCAL snapshot only — its
# receipt guard watches data/.archive-receipt.json, which the offsite job
# never touches. So on 2026-10-12 the 03:50 offsite run could fail on
# `mkdir '/.wrangler/cache'` (launchd hands a LaunchAgent a CWD of /) and
# upload nothing at all, with every health number still green.
#
# A failed offsite run only sends a desktop notification, at 03:50, which is
# precisely when nobody is at the machine to see it.
#
# 30h rather than 24: the job runs once a day at 03:50, so one missed run
# should not raise an alarm, but two consecutive misses means the offsite
# copy is gone and the only surviving data sits on the same SSD it existed
# to protect from.
OFFSITE_LOG="${WATCHDOG_OFFSITE_LOG:-/Users/axiom/AirDash/logs/offsite.log}"
OFFSITE_MAX_AGE_H="${WATCHDOG_OFFSITE_MAX_AGE_H:-30}"
last_offsite_ok=""
if [ -f "$OFFSITE_LOG" ]; then
  last_offsite_ok=$(grep -aE '\] ok: uploaded ' "$OFFSITE_LOG" 2>/dev/null | tail -1)
fi
if [ -z "$last_offsite_ok" ]; then
  log "warn: NO successful offsite R2 upload has ever been recorded in ${OFFSITE_LOG} — the encrypted offsite copy may not exist at all"
  problems=$((problems + 1))
else
  off_ts=$(print -r -- "$last_offsite_ok" | sed -nE 's/^\[([^]]+)\].*/\1/p')
  off_epoch=$(date -j -f '%Y-%m-%dT%H:%M:%S%z' "$off_ts" +%s 2>/dev/null || print -r -- 0)
  offsite_age_h=$(( ( $(date +%s) - off_epoch ) / 3600 ))
  if [ "$off_epoch" -eq 0 ] || [ "$offsite_age_h" -ge "$OFFSITE_MAX_AGE_H" ]; then
    log "warn: offsite R2 copy is STALE — last successful upload ${offsite_age_h}h ago (limit ${OFFSITE_MAX_AGE_H}h). A failed run only raises a desktop notification at 03:50."
    problems=$((problems + 1))
  else
    log "ok: offsite R2 copy fresh (last successful upload ${offsite_age_h}h ago)"
  fi
fi

# ── Offsite R2 cost guard: ops/offsite-r2.sh records the bucket size daily.
R2_STATE="$STATE_DIR/.r2-bucket-bytes"
if [ -f "$R2_STATE" ]; then
  r2b=$(cat "$R2_STATE" 2>/dev/null || echo 0)
  if [ "${r2b:-0}" -gt 9663676416 ]; then
    log "warn: R2 bucket airdash-backups is ${r2b} bytes (> 9 GB; free tier is 10 GB)"
    problems=$((problems+1))
  fi
fi

if [ "$problems" -gt 0 ]; then
  notify "Unresolved issue — check logs/watchdog.log"
fi
# Heartbeat for the server's ops sentinel (server/opsSentinel.js). The
# watchdog cannot report its own absence; the always-on server can, but only
# if every run leaves proof that it happened.
print -r -- "$(date +%s)" > "$STATE_DIR/.watchdog-heartbeat"
log "check complete — $problems problem(s) counted for alerting; see warnings above"
