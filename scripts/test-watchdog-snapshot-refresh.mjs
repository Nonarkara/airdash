import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../ops/health-watchdog.sh', import.meta.url), 'utf8')
const start = source.indexOf('mirror_json=')
const end = source.indexOf('# Keep the outage net fresh', start)
assert.ok(start > 0 && end > start, 'extract the actual mirror diagnostic block')

const mockShell = String.raw`
function log { print -r -- "$*" }
function curl {
  case "$argv[-1]" in
    (*/api/__edge/mirror) print -r -- "$FIXTURE_MIRROR" ;;
    (https://air.nonarkara.org/api/snapshot)
      print -ru3 -- "snapshot GET $*"
      case "$FIXTURE_OUTCOME" in
        (timeout) return 28 ;;
        (failure) return 22 ;;
        (stale) print -r -- 'X-AirDash-Mirror: 1' ;;
        (live) print -r -- 'X-AirDash-Data-Mode: live' ;;
      esac ;;
    (*) return 90 ;;
  esac
}
exec 3>&1
`

for (const [age, queryCount, outcome, expected] of [
  [null, 1, 'live', /NO \/api\/snapshot/],
  [0, 0, 'live', /0s-old snapshot/],
  [3599, 0, 'live', /3599s-old snapshot/],
  [3600, 0, 'live', /3600s-old snapshot/],
  [3601, 1, 'live', /3601s old/],
  [3601, 1, 'timeout', /refresh request failed/],
  [3601, 1, 'failure', /refresh request failed/],
  [3601, 1, 'stale', /refresh served a stale mirror/],
  [-1, 0, 'live', /could not read edge mirror age/],
  ['bad', 0, 'live', /could not read edge mirror age/],
  [undefined, 0, 'live', /could not read edge mirror age/],
]) {
  const report = age === undefined ? 'broken json' :
    JSON.stringify({ entries: { '/api/snapshot': age === null ? null : { age_s: age } } })
  const out = execFileSync('zsh', ['-c', mockShell + source.slice(start, end)], {
    encoding: 'utf8', env: { ...process.env, FIXTURE_MIRROR: report, FIXTURE_OUTCOME: outcome },
  })
  assert.equal((out.match(/^snapshot GET /gm) ?? []).length, queryCount)
  if (queryCount) assert.match(out, /^snapshot GET .* --max-time 32 https:\/\/air\.nonarkara\.org\/api\/snapshot$/m)
  assert.match(out, expected)
}
console.log('PASS 11 watchdog snapshot scenarios with no network calls')
