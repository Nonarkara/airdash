import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { REGION_COUNTRIES, ASMC, ADINET } from '../public/js/regional-places.js'
import { escapeHtml } from '../public/js/fmt.js'

const file=new URL('../public/region.html',import.meta.url)
const original=readFileSync(file,'utf8')
const begin='<!-- BEGIN REGIONAL SOURCE FALLBACK -->'
const end='<!-- END REGIONAL SOURCE FALLBACK -->'
assert.ok(original.includes(begin)&&original.includes(end))
const links=Object.values(REGION_COUNTRIES).map(country=>`<li>${escapeHtml(country.en)} · ${escapeHtml(country.th)} · <a href="${escapeHtml(country.url)}">${escapeHtml(country.agency)}</a>${country.extra?` · <a href="${escapeHtml(country.extra[1])}">${escapeHtml(country.extra[0])}</a>`:''}</li>`)
const fallback=[
  begin,
  '<section class="region-static" aria-labelledby="region-static-heading">',
  '<h2 id="region-static-heading">Official sources · แหล่งข้อมูลทางการ</h2>',
  '<p>JavaScript is unavailable. Open a country source directly. · เปิดแหล่งข้อมูลของประเทศโดยตรงเมื่อไม่สามารถใช้ JavaScript ได้</p>',
  '<ul>',...links,'</ul>',
  `<p><a href="${ASMC}">ASMC regional haze</a> · <a href="${ADINET}">ASEAN disaster reports</a></p>`,
  '</section>',end,
].join('\n')
const updated=original.slice(0,original.indexOf(begin))+fallback+original.slice(original.indexOf(end)+end.length)
if(process.argv.includes('--check'))assert.equal(updated,original,'Run node scripts/sync-regional-fallback.mjs')
else writeFileSync(file,updated)
