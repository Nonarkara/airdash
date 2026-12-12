import { readFileSync as readTickerSource } from 'node:fs'
import { runInNewContext } from 'node:vm'
// The top-bar headline speaks the measured PM2.5 in Thai AQI words.
//
// WHY THIS GUARD EXISTS
// On 18 Nov 2026 the chip read "49 · Dangerous · Highest: Nakhon Pathom" — a
// research composite — while Nakhon Pathom measured 35 µg/m³ (under the 37.5
// standard) and the panel next to it said no station was above the health
// line. This pins the replacement: the number is the measured PM2.5, the word
// is its Thai AQI 2023 level, and the province is the ranking's first row.
import { headlineReading, LEVEL_BAND } from '../public/js/headline.js'
import { currentPmReading, displayPmReading, pmReadingLabel } from '../public/js/pm25Reading.js'
import { readFileSync } from 'node:fs'

let pass = 0, fail = 0
const check = (name, cond, why = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ` — ${why}`}`) }

const rows = [
  { province_code: '73', province_en: 'Nakhon Pathom', pm25: 35, pm25_source: 'air4thai', danger: { score: 49 } },
  { province_code: '10', province_en: 'Bangkok', pm25: 31, pm25_source: 'air4thai', danger: { score: 37 } },
  { province_code: '50', province_en: 'Chiang Mai', pm25: 12, pm25_source: 'gistda_satellite', danger: { score: 60 } },
  { province_code: '99', province_en: 'No data', pm25: null, danger: { score: 90 } },
]
const h = headlineReading(rows)
check('the worst MEASURED province leads, not the highest composite', h.province.province_code === '73', h?.province?.province_code)
check('the number is the PM2.5, not the composite', h.pm25 === 35)
check('35 µg/m³ is "moderate" in Thai AQI 2023 words', h.name?.en === 'moderate', h.name?.en)
check('35 µg/m³ is coloured as watch, never as elevated', h.band === 'watch', h.band)
check('35 µg/m³ is below the dashboard watch line', h.aboveWatchLine === false)
check('a focused province is shown even when it is cleaner', headlineReading(rows, '50').province.province_code === '50')
check('a GISTDA value is flagged as an estimate', headlineReading(rows, '50').estimated === true)
check('a missing PM2.5 is never the headline', headlineReading([rows[3]]) === null)
check('ties go to the higher composite', headlineReading([{ province_code: 'a', pm25: 40, danger: { score: 50 } }, { province_code: 'b', pm25: 40, danger: { score: 70 } }]).province.province_code === 'b')
check('an hourly estimate can cross the watch line and retains its provenance', (() => {
  const x = headlineReading([{ province_code: 'a', pm25: 41, pm25_source: 'gistda_satellite' }])
  return x.aboveWatchLine && x.band === 'elevated' && x.estimated
})())
check('every Thai AQI level maps to a band the chip can colour', [1, 2, 3, 4, 5].every((l) => ['normal', 'watch', 'elevated', 'high'].includes(LEVEL_BAND[l])))

// wiring: the header uses it and no longer picks the province by the composite
const header = readFileSync(new URL('../public/js/panels/header.js', import.meta.url), 'utf8')
check('header.js paints the chip from headlineReading', /headlineReading\(snap\.risk\.provinces/.test(header))
check('header.js no longer ranks provinces by danger.score for the headline', !/d\.score > worstP\.danger\.score/.test(header))
const ops = readFileSync(new URL('../public/ops.html', import.meta.url), 'utf8')
check('the chip label says PM2.5, not DANGER', /id="danger-kind">PM2\.5</.test(ops) && !/data-i18n="ดัชนีอันตราย\|DANGER"/.test(ops))

// The story page's banner speaks about the air now, measured — not about any alert in 24 h.
const story = readFileSync(new URL('../public/js/story.js', import.meta.url), 'utf8')
const strip = story.slice(story.indexOf('async function renderAlertStrip'), story.indexOf('// ── 2 · PERSONA'))
check('the story banner no longer turns red on any 24-h alert', !/\/api\/alerts/.test(strip), 'it said "Hazardous" on a calm evening')
check('the story screen still flags elevated and high PM2.5', /p\.pm25 > 37\.5/.test(strip) && /p\.pm25 > 75/.test(strip))
check('Thai and English header and story wording describe a watch line', [header, strip].every((s) =>
  s.includes('เส้นเฝ้าระวัง') && s.includes('watch line') && !/เกินมาตรฐาน|above the Thai.*standard/.test(s)))

const mainSource = readTickerSource(new URL('../public/js/main.js', import.meta.url), 'utf8')
const tickerBody = mainSource.slice(mainSource.indexOf('function renderTicker('), mainSource.indexOf('// About overlay'))
const current = Date.parse('2026-12-12T17:02:00Z')
const fresh = { pm25: 81, pm25_observed_at: '2026-12-12T05:00:00Z',
  pm25_current: { value: 27, observed_at: '2026-12-12T16:40:00Z', source: 'gistda', averaging_hours: 1 } }
check('current selection pairs its value with its own time and provenance',
  displayPmReading(fresh, current)?.value === 27 && displayPmReading(fresh, current)?.source === 'gistda')
check('an expired cache loses current status and retains a last reported value',
  !currentPmReading(fresh, current + 90 * 60_000) && displayPmReading(fresh, current + 90 * 60_000)?.value === 81)
check('old API responses show a value with unknown age', displayPmReading({ pm25: 40 }, current)?.current === false)
for (const lang of ['th', 'en']) {
  const shown = []
  const event = (rule, age, key, severity = 2) => ({
    rule, severity, ts: new Date(current - age).toISOString(), message_th: key + '-th', message_en: key + '-en',
  })
  const snap = { alerts: [
    ...Array.from({ length: 7 }, (_, i) => event('pm25_spike_suppressed', 5_000, 'suppressed' + i, 0)),
    event('pm25_forecast', 4 * 60_000, 'yesterday'),
    event('pm25_all_clear', 60_000, 'legacy-clear'),
    event('pm25_level', 25 * 3600_000, 'old'),
    event('pm25_level', -10 * 60_000, 'future'),
    event('pm25_forecast', 60_000, 'new'),
    event('washout_rain', 60_000, 'rain', 1),
  ] }
  runInNewContext(tickerBody + '\nrenderTicker(snap)', {
    snap, store: { lang }, Date: class extends Date { static now() { return current } },
    currentPmReading, pmReadingLabel, document: {
      getElementById: () => ({ replaceChildren: (...nodes) => shown.push(...nodes.map(n => n.textContent)) }),
      createElement: () => ({}),
    },
  })
  check(`ticker ${lang} keeps the recent warning and leaves old, future and improvement events in the ledger`,
    shown.length === 2 && shown[0].includes(`new-${lang}`) && shown[1].includes(`rain-${lang}`) && snap.alerts.length === 13)
}

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
