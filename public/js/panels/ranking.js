import { forecastValue } from '../forecastDate.js?v=2.4.146'
import { displayPmReading, pmReadingLabel } from '../pm25Reading.js?v=2.4.146'
// Left rail: live province ranking — worst air first.
// Sort mode: Worst air (default, by PM2.5) | Effective Harm (Watch × Social Load).
import { on, store } from '../state.js?v=2.4.146'
import { tr, BAND, pm25Level, LEVEL_NAME } from '../i18n.js?v=2.4.146'
import { fmtNum, el } from '../fmt.js?v=2.4.146'
import { flyToProvince } from '../map.js?v=2.4.146'
import { showProvinceDetail } from './detail.js?v=2.4.146'
import { causeChip, causesByProvince, causeEvidenceBlock } from './patterns-ui.js?v=2.4.146'

const TREND_THRESHOLD = 3
const VICON = { safe: '✓', watch: '!', prepare: '!!', danger: '!!!' }
const MODE_KEY = 'airdash.rankMode'
/** @type {'worst' | 'harm'} */
let rankMode = 'worst'

/** Map live PM2.5 → the same band classes the watch score uses, so row chrome stays consistent. */
function pmBand(ug) {
  if (ug === null || ug === undefined || !Number.isFinite(ug)) return 'normal'
  if (ug >= 75) return 'high'
  if (ug >= 37.5) return 'elevated'
  if (ug >= 25) return 'watch'
  return 'normal'
}

function readMode() {
  try {
    const v = sessionStorage.getItem(MODE_KEY)
    // Legacy 'watch' key → worst-air (the new default triage order).
    if (v === 'harm') return 'harm'
    if (v === 'worst' || v === 'watch') return 'worst'
  } catch { /* private mode */ }
  return 'worst'
}

function setMode(mode) {
  rankMode = mode === 'harm' ? 'harm' : 'worst'
  try { sessionStorage.setItem(MODE_KEY, rankMode) } catch { /* ignore */ }
  paintChromeForMode()
  render(store.snapshot)
}

function paintChromeForMode() {
  // Own this node: update data-i18n so a later i18n.paintChrome() cannot
  // clobber Harm-mode copy back to the static strings in ops.html.
  //
  // It used to write TWO things here: the eyebrow (now a LIVE tag that does
  // not change with the mode) and #risk-method-note. It must NOT write
  // #risk-method-note: that element carries the MANDATED score disclaimer,
  // published by the server and owned by header.js. Two writers, one
  // element, and the ranking's ran last — so a language switch dropped the
  // mandated sentence from the screen for up to five minutes. The mode
  // note now lives in its own element beside the switch (modeToggle).
  const title = document.querySelector('#rail-left .panel-head .sign .th')
  if (title) {
    const pair = rankMode === 'harm'
      ? 'จัดอันดับภาระจริงรายจังหวัด|Province effective-harm ranking'
      : 'จัดอันดับจังหวัดอากาศแย่สุด|Worst air quality by province'
    title.setAttribute('data-i18n', pair)
    title.textContent = tr(...pair.split('|'))
  }
}

export function initRanking() {
  rankMode = readMode()
  paintChromeForMode()
  on('snapshot', render)
  on('evidence-age', render)
  on('lang', () => {
    paintChromeForMode()
    render(store.snapshot)
  })
}

function trendArrow(delta) {
  if (typeof delta !== 'number' || Math.abs(delta) < TREND_THRESHOLD) return ''
  const up = delta > 0
  return el('span', {
    class: up ? 'hot' : '',
    style: `margin-left:4px;font-size:10px;${up ? '' : 'color:var(--ink-low)'}`,
  }, `${up ? '▲' : '▼'}${Math.abs(delta)}`)
}

// The ranking mode switch and the note that explains it.
//
// WHY THE NOTE LIVES HERE AND NOT IN THE PANEL HEAD
// #risk-method-note (the panel head) carries the MANDATED score disclaimer —
// the sentence the corpus bible requires to ship with the score everywhere.
// It used to ALSO carry this mode note, and the two fought over the one
// element: header.js writes the disclaimer on every snapshot, this file
// wrote the mode note on every language switch, and initHeader() registers
// its listener first — so a language switch left the mode note on screen and
// the mandated sentence gone for up to five minutes. Measured live, not
// assumed: scripts/ops/check-method-note.mjs reproduced it.
//
// So the mode note gets its OWN element, beside the control it explains.
// It costs no extra height: the block is a flex row, so a one-line note
// rides next to the switch.
function modeToggle() {
  const block = el('div', { class: 'rank-mode-block' })
  const wrap = el('div', { class: 'rank-mode-toggle', role: 'group', 'aria-label': tr('โหมดจัดอันดับ', 'Ranking mode') })
  const mk = (id, th, en) => {
    const btn = el('button', {
      type: 'button',
      class: `rmt-btn${rankMode === id ? ' active' : ''}`,
      'aria-pressed': rankMode === id ? 'true' : 'false',
      onclick: () => { if (rankMode !== id) setMode(id) },
    }, tr(th, en))
    return btn
  }
  wrap.append(
    mk('worst', 'อากาศแย่สุด', 'Worst air'),
    mk('harm', 'ภาระจริง', 'Effective Harm'),
  )
  const note = el('p', { class: 'rank-mode-note' }, rankMode === 'harm'
    ? tr('ภาระจริง = ดัชนีเฝ้าระวัง × ภาระทางสังคม', 'Effective harm = watch × social load')
    : tr('เรียงจาก PM2.5 สูงสุดก่อน', 'Sorted by highest PM2.5 first'))
  block.append(wrap, note)
  return block
}

// National action card — the "so what" panel + concrete next steps.
function nationalActionCard(nv) {
  if (!nv) return null
  const card = el('div', { class: `rank-national-card pv-${nv.level}` })
  const head = el('div', { class: 'rnc-head' },
    el('span', { class: 'rnc-icon' }, VICON[nv.level] ?? '·'),
    el('span', { class: 'rnc-head-text' }, tr(nv.th, nv.en)),
    el('button', {
      class: 'rnc-toggle', type: 'button',
      'aria-expanded': 'false',
      title: tr('ดูขั้นตอนปฏิบัติ', 'see what to do'),
    }, tr('ทำอะไรดี?', 'What to do?')),
  )
  const win = nv.window
  const windowRow = win
    ? el('div', { class: `rnc-window${win.hours === 0 ? ' rnc-window-now' : ''}` },
        `⏱ ${win.hours === 0
          ? tr(win.th, win.en)
          : `${tr('เวลาเตรียมตัว', 'Time to prepare')}: ${tr(win.th, win.en)}`}`)
    : null
  const action = nv.action_th || nv.action_en
    ? el('div', { class: 'rnc-action' },
        `▶ ${tr(nv.action_th ?? '', nv.action_en ?? '')}`)
    : null
  const detail = el('div', { class: 'rnc-detail', hidden: true })
  if (nv.checklist?.length) {
    const list = el('ol', { class: 'rnc-checklist' })
    for (const item of nv.checklist) {
      list.append(el('li', {}, tr(item.th, item.en)))
    }
    detail.append(list)
  }
  if (nv.disclaimer_th) {
    detail.append(el('div', { class: 'rnc-disclaimer' }, tr(nv.disclaimer_th, nv.disclaimer_en)))
  }
  const toggleBtn = head.querySelector('.rnc-toggle')
  toggleBtn.addEventListener('click', () => {
    const open = !detail.hidden
    detail.hidden = open
    toggleBtn.setAttribute('aria-expanded', open ? 'false' : 'true')
    toggleBtn.textContent = open ? tr('ทำอะไรดี?', 'What to do?') : tr('ซ่อน', 'Hide')
  })
  card.append(head)
  if (windowRow) card.append(windowRow)
  if (action) card.append(action)
  card.append(detail)
  return card
}

/** Worst-PM2.5 first; provinces with no reading sink to the bottom. */
function sortWorstAir(list) {
  return [...list].sort((a, b) => {
    const left = displayPmReading(a), right = displayPmReading(b)
    const freshness = Number(!!right?.current) - Number(!!left?.current)
    if (freshness) return freshness
    const pa = left?.current ? left.value : null, pb = right?.current ? right.value : null
    const aNull = pa === null || pa === undefined
    const bNull = pb === null || pb === undefined
    if (aNull !== bNull) return aNull ? 1 : -1
    if (!aNull && pb !== pa) return pb - pa
    return (b.score ?? 0) - (a.score ?? 0)
      || (b.stations_very_unhealthy ?? 0) - (a.stations_very_unhealthy ?? 0)
  })
}

function render(snap) {
  if (!snap?.risk) return
  const box = document.getElementById('ranking')

  const nv = snap.risk.national_verdict
  const card = nationalActionCard(nv)

  let provinces = [...(snap.risk.provinces ?? [])]
  if (rankMode === 'harm') {
    provinces.sort((a, b) => {
      const ha = a.harm?.score ?? -1
      const hb = b.harm?.score ?? -1
      if (hb !== ha) return hb - ha
      return (b.harm?.social_load ?? 0) - (a.harm?.social_load ?? 0)
    })
  } else {
    provinces = sortWorstAir(provinces)
  }

  const focus = document.activeElement
  const focusedRow = focus?.closest('.rank-row')?.dataset.province
  const focusedDetail = focus?.classList.contains('rx-detail-btn')
  const openRows = new Set(Array.from(box.querySelectorAll('.rank-row-open'), row => row.dataset.province))
  const rows = provinces
  const rowEls = rows.map((p, i) => {
    const harm = p.harm
    const useHarm = rankMode === 'harm' && harm
    const useWorst = !useHarm

    const measurement = displayPmReading(p)
    const measurementLabel = pmReadingLabel(measurement)
    const displayedPm = measurement?.value
    const primary = rankMode === 'harm' ? harm?.score : measurement?.current ? displayedPm : null
    const badgeBand = !Number.isFinite(primary) ? 'unknown' : (useHarm ? harm.band : measurement?.current ? pmBand(displayedPm) : 'unknown')

    const stats = measurement ? [el('div', { class: 'line' },
      `PM2.5 ${fmtNum(displayedPm, 1)} µg/m³ · ${measurementLabel}`)] : []
    if (Number.isFinite(p.delta) && Math.abs(p.delta) >= TREND_THRESHOLD) {
      const minutes = Math.floor((Date.parse(snap.risk.updated) - Date.parse(p.delta_reference_at)) / 60_000)
      const interval = minutes > 0 ? tr(` · เทียบกับ ${minutes} นาทีที่แล้ว`, ` · vs ${minutes} min earlier`) : ''
      stats.push(el('div', { class: 'line' }, tr('คะแนนเฝ้าระวังเปลี่ยน ', 'Watch-score change '), trendArrow(p.delta), interval))
    }
    if (useWorst && typeof p.score === 'number') {
      stats.push(el('div', { class: 'line' },
        tr('เฝ้าระวัง ', 'Watch '),
        el('b', {}, String(p.score))))
    }
    if (useHarm && measurement) {
      stats.push(el('div', { class: 'line' },
        tr('ฝุ่น ', 'PM2.5 '),
        el('b', { class: displayedPm >= 75 ? 'hot' : '' }, fmtNum(displayedPm, 1)), ' µg/m³',
        // No ground sensor reporting: the value is GISTDA's satellite estimate.
        /gistda/.test(measurement.source ?? '')
          ? el('span', { class: 'src', title: tr('ค่าประมาณจากดาวเทียม GISTDA — ไม่มีสถานีภาคพื้นรายงาน', 'GISTDA satellite estimate — no ground station reporting') }, ' 🛰')
          : ''))
    }
    if (useHarm && typeof p.score === 'number') {
      stats.push(el('div', { class: 'line' },
        tr('เฝ้าระวัง ', 'Watch '),
        el('b', {}, String(p.score))))
    }
    if (p.stations_very_unhealthy > 0 || p.stations_unhealthy > 0) {
      stats.push(el('div', { class: 'line' },
        p.stations_very_unhealthy > 0 ? el('span', { class: 'hot' }, `${tr('อันตราย', 'v.unhealthy')} ${p.stations_very_unhealthy} `) : '',
        p.stations_unhealthy > 0 ? `${tr('เกินเกณฑ์', 'unhealthy')} ${p.stations_unhealthy}` : ''))
    }
    const tomorrow = forecastValue(p, 'pm25_fc_48h')
    if (tomorrow >= 37.5) {
      stats.push(el('div', { class: 'line' }, tr('แบบจำลองพรุ่งนี้ ', 'Tomorrow’s model mean '), el('b', {}, fmtNum(tomorrow, 1)), ' µg/m³'))
    }
    if (p.washout_helps && p.washout_relief_pct) {
      stats.push(el('div', { class: 'line' },
        el('span', { title: tr('ฝนช่วยล้างฝุ่นได้', 'rain washout expected') },
          `🌧 −${fmtNum(p.washout_relief_pct, 0)}%`)))
    }
    const causeEl = causeChip(p.cause)
    if (causeEl) stats.push(el('div', { class: 'line' }, causeEl))
    const cardExpand = p.pm25_current && !measurement?.current ? {} : (p.card ?? {})
    const expand = el('div', { class: 'rank-expand', hidden: true, id: `rank-details-${p.province_code}` })
    if (cardExpand) {
      if (useHarm && (harm.action_th || harm.action_en)) {
        expand.append(el('div', { class: 'rx-action' },
          `▶ ${tr(harm.action_th ?? '', harm.action_en ?? '')}`))
      }
      if (cardExpand.reasons?.length) {
        const reasons = el('div', { class: 'rx-reasons' })
        for (const r of cardExpand.reasons) {
          reasons.append(el('div', { class: 'rx-reason' }, `· ${tr(r.th, r.en)}`))
        }
        expand.append(reasons)
      }
      if (cardExpand.action_th || cardExpand.action_en) {
        expand.append(el('div', { class: 'rx-action' }, `▶ ${tr(cardExpand.action_th ?? '', cardExpand.action_en ?? '')}`))
      }
      if (cardExpand.checklist?.length) {
        const list = el('ol', { class: 'rx-checklist' })
        for (const item of cardExpand.checklist) {
          list.append(el('li', {}, tr(item.th, item.en)))
        }
        expand.append(list)
      }
      if (cardExpand.disclaimer_th) {
        expand.append(el('div', { class: 'rx-disclaimer' }, tr(cardExpand.disclaimer_th, cardExpand.disclaimer_en)))
      }
      expand.append(el('button', {
        class: 'rx-detail-btn', type: 'button',
        onclick: (e) => { e.stopPropagation(); flyToProvince(p); showProvinceDetail(p) },
      }, tr('ดูสถานี/กราฟ →', 'See stations/chart →')))
    }

    const lvl = pm25Level(displayedPm)
    const bandLabel = !Number.isFinite(primary) ? tr('ไม่มีข้อมูลปัจจุบัน', 'No current data') : (useWorst && lvl
      ? (LEVEL_NAME[lvl]?.[store.lang] ?? badgeBand)
      : (BAND[badgeBand]?.[store.lang] ?? badgeBand))


    const number = value => Number.isFinite(value) ? fmtNum(value, 0) : '–'
    const primaryText = useWorst && Number.isFinite(primary) ? fmtNum(primary, 1) : number(primary)
    const name = tr(p.province_th, p.province_en) || '—'
    const row = el('div', { class: `rank-row b-${badgeBand}`, 'data-province': p.province_code })
    const summary = el('button', {
      class: 'rank-summary', type: 'button',
      'aria-expanded': 'false', 'aria-controls': expand.id,
      'aria-label': `${i + 1}. ${name} · ${bandLabel} · ${rankMode === 'harm' ? tr('ภาระจริง', 'Effective harm') : 'PM2.5'} ${primaryText}${useWorst ? ' · ' + measurementLabel : ''} · ${tr('เฝ้าระวัง', 'Watch')} ${number(p.score)} · ${tr('สังคม', 'Social')} ${number(harm?.social_load)} · ${tr('ดัชนีวิจัย ไม่ใช่ดัชนีคลินิก', 'Research index, not clinical')} ${number(p.danger?.score)}`,
      onclick: () => {
        flyToProvince(p)
        const open = expand.hidden
        expand.hidden = !open
        summary.setAttribute('aria-expanded', String(open))
        row.classList.toggle('rank-row-open', open)
        if (open && !expand.dataset.causeLoaded) {
          expand.dataset.causeLoaded = '1'
          causesByProvince().then(map => {
            const block = causeEvidenceBlock(map.get(p.province_code))
            if (block) expand.prepend(block)
          }).catch(() => {})
        }
      },
    },
      el('span', { class: 'rank-place', title: `${name} · ${bandLabel}` },
        el('span', { class: 'rank-name' }, name)),
      el('span', { class: 'rank-value rank-primary', title: useWorst ? measurementLabel : undefined }, primaryText),
      el('span', { class: 'rank-value' }, number(p.score)),
      el('span', { class: 'rank-value' }, number(harm?.social_load)),
      el('span', { class: 'rank-value', title: tr('ดัชนีวิจัย ไม่ใช่ดัชนีคลินิก', 'Research screening index, not clinical') }, number(p.danger?.score)),
    )
    expand.prepend(el('div', { class: 'rank-metrics-note' }, ...stats))
    if (openRows.has(p.province_code)) {
      row.classList.add('rank-row-open')
      expand.hidden = false
      summary.setAttribute('aria-expanded', 'true')
      causesByProvince().then(map => {
        if (!expand.isConnected || expand.dataset.causeLoaded) return
        expand.dataset.causeLoaded = '1'
        const block = causeEvidenceBlock(map.get(p.province_code))
        if (block) expand.prepend(block)
      }).catch(() => {})
    }
    row.append(summary, expand)
    return row
  })
  // The unit belongs to the column it measures, not in a caption above the
  // table: "relationships determine distance". So PM2.5 carries µg/m³ in its
  // own header cell, and the caption line is left with the one thing the
  // column header cannot say — that these are research scores, not clinical
  // indices (a phone shows that caveat on the danger chip instead, so the
  // caption is hidden there; see layout.css).
  const second = rankMode === 'harm'
    ? el('span', {}, tr('ภาระ', 'Harm'))
    : el('span', {}, 'PM2.5', el('small', { class: 'unit' }, ' µg/m³'))
  const headings = el('div', { class: 'rank-columns', 'aria-hidden': 'true' },
    el('span', {}, tr('จังหวัด', 'Province')),
    second,
    el('span', {}, tr('เฝ้าระวัง', 'Watch')),
    el('span', {}, tr('สังคม', 'Social')),
    el('span', {}, tr('ดัชนี', 'Index')))
  // What each number means, in words, beside the numbers (2026-11-18). Four
  // columns with one-word headings were unreadable without this; the
  // headings cannot grow (the rail budget, test-rail-width.mjs), so the
  // meaning lives in one line under them, on every width.
  const note = el('p', { class: 'rank-method' }, tr(
    'เฝ้าระวัง: 0–100 จากฝุ่น แนวโน้ม พยากรณ์ อากาศนิ่ง · สังคม: ความเปราะบางของประชากร (ค่าคงที่) · ดัชนี: คะแนนอันตรายเชิงวิจัย — ไม่มีค่าใดเป็นดัชนีคลินิก',
    'Watch: 0–100 from PM2.5, trend, forecast and still air · Social: how vulnerable the population is (fixed) · Index: research danger score. None is a clinical index.'))
  box.replaceChildren(...[modeToggle(), card, note, headings, ...rowEls].filter(Boolean))
  if (focusedRow) {
    rowEls.find(row => row.dataset.province === focusedRow)
      ?.querySelector(focusedDetail ? '.rx-detail-btn' : '.rank-summary')?.focus({ preventScroll: true })
  }
}
