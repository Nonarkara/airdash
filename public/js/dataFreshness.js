import { on, store } from './state.js?v=2.4.146'
import { tr } from './i18n.js?v=2.4.146'
import { pmCoverage, staleFeed } from './feedAge.js?v=2.4.146'

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
let initialized = false

function setText(node, value) {
  if (node && node.textContent !== value) node.textContent = value
}

export function paintDataFreshness() {
  const now = Date.now()
  const snap = store.snapshot
  const current = pmCoverage(snap, now)
  const transport = store.snapshotMode
  const status = !snap ? (transport === 'unavailable' ? 'unknown' : 'waiting')
    : !current.count ? 'unknown'
    : transport === 'mirror' || transport === 'retained' ? 'retained' : 'current'
  const label = {
    waiting: tr('รอข้อมูล', 'WAITING'),
    unknown: tr('ไม่มี PM2.5 ปัจจุบัน', 'NO CURRENT PM2.5'),
    retained: tr('ข้อมูลสำรอง', 'LAST KNOWN'),
    current: tr('มีรายงาน PM2.5 ล่าสุด', 'RECENT PM2.5'),
  }[status]
  const band = { waiting: 'unknown', unknown: 'stale', current: 'ok', retained: 'warn' }[status]
  const pill = document.getElementById('data-freshness')
  if (pill) {
    pill.className = `data-freshness data-freshness--${band}`
    const time = current.newest ? formatter.format(current.newest) + ' ICT' : null
    setText(pill, time ? `${label} · ${time}` : label)
    const delayed = staleFeed(snap, now, { secondaryOnly: true })
    const feeds = {
      rain: tr('ฝน', 'rain'),
      weather: tr('สภาพอากาศ', 'weather'),
      aqForecast: tr('แบบจำลอง PM2.5', 'PM2.5 forecast'),
    }
    pill.title = [
      time && tr(`ค่าฝุ่นล่าสุด ${time}`, `Newest PM2.5 observation ${time}`),
      delayed && tr(`ข้อมูลล่าช้า · ${feeds[delayed.feed]}`, `Delayed feed · ${feeds[delayed.feed]}`),
      transport === 'mirror' && tr('ข้อมูลสำรองจากเครือข่าย', 'Edge fallback copy'),
      transport === 'retained' && tr('แสดงข้อมูลที่ได้รับครั้งก่อน', 'Retained last successful response'),
    ].filter(Boolean).join(' · ')
  }
  for (const node of document.querySelectorAll('#ticker .live, #left-eyebrow')) {
    node.dataset.band = band
    let text = node.querySelector('.freshness-label')
    if (!text) {
      const pip = node.querySelector('.pip') ?? document.createElement('span')
      pip.className = 'pip'
      pip.setAttribute('aria-hidden', 'true')
      text = document.createElement('span')
      text.className = 'freshness-label'
      node.replaceChildren(pip, ' ', text)
    }
    const compact = node.id === 'left-eyebrow'
    const short = {
      current: tr('ค่าล่าสุด', 'RECENT'),
      retained: tr('ข้อมูลเดิม', 'RETAINED'),
      unknown: tr('ไม่มีค่าปัจจุบัน', 'NO CURRENT'),
      waiting: label,
    }[status]
    node.title = label
    setText(text, compact ? short : label)
  }
}

export function initDataFreshness() {
  if (initialized) return
  initialized = true
  on('snapshot', paintDataFreshness)
  on('snapshot-status', paintDataFreshness)
  on('lang', paintDataFreshness)
  setInterval(() => { if (!document.hidden) paintDataFreshness() }, 15_000)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) paintDataFreshness() })
  paintDataFreshness()
}
