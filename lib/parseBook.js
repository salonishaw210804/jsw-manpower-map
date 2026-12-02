// Reads the full "Construct Potential Map" workbook (or just the AOP CSV) and returns
// the small set of numbers the website needs. Tabs and columns are found by their
// header text, so moved columns / extra rows keep working.
//
// Used tabs:  AOP Base file · JSW One sheet · Project today dump · Project Gaps · Master bucket
// Ignored:    BE all accounts (except via Project Gaps), Market potential (same as AOP),
//             Alpha Beta Explained, TMT Lifecycle, Region MoM Summary, Unique line items.
// Never sent to the browser: BE owners, promoter contact persons/phones/emails.
import * as XLSX from 'xlsx';
import { clean, toNum, monthOf, fyOfMonth, fyStart, findRow, isHeader, parseAopRows } from './parseAop.js';

const WANTED = /aop|jsw\s*one\s*sheet|project.*(today|dump)|project\s*gaps|master\s*bucket/i;
const low = row => row.map(c => clean(c).toLowerCase());
const col = (hdr, ...names) => { for (const n of names) { const i = hdr.indexOf(n); if (i >= 0) return i; } return -1; };
const monthKey = m => m.y * 12 + m.m;
const keyLabel = k => { const y = Math.floor(k / 12), m = k % 12; return monthOf(`${'JanFebMarAprMayJunJulAugSepOctNovDec'.slice(m * 3, m * 3 + 3)}-${String(y).slice(-2)}`).label; };
// Placeholder company names in Projects Today ("Undisclosed", "Inhouse") are not real prospects.
const realName = n => (/^(undisclosed|in-?house|not available|n\.?a\.?|tbd|to be decided|others?|-+)$/i.test(n) ? '' : n);
const keyOfLabel = l => { const m = monthOf(l); return m ? monthKey(m) : null; };

function readBook(buf) {
  const zip = buf[0] === 0x50 && buf[1] === 0x4b, ole = buf[0] === 0xd0 && buf[1] === 0xcf;
  if (!zip && !ole) {
    let text = buf.toString('utf8');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    if (/^\s*<(!doctype|html)/i.test(text)) throw new Error('the link returned a web page (probably a sign-in page), not a CSV/Excel file');
    const wb = XLSX.read(text, { type: 'string', raw: true });
    return wb.SheetNames.map(n => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }) }));
  }
  // Only parse the tabs we use: the full workbook is large.
  const names = XLSX.read(buf, { type: 'buffer', bookSheets: true }).SheetNames;
  const pick = names.filter(n => WANTED.test(n));
  const opts = { type: 'buffer', dense: true, cellHTML: false, cellFormula: false, cellStyles: false };
  let wb = XLSX.read(buf, pick.length ? { ...opts, sheets: pick } : opts);
  let out = (pick.length ? pick : names).map(n => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }) }));
  if (!out.some(s => findRow(s.rows.slice(0, 15), 0, isHeader) >= 0) && pick.length) {
    wb = XLSX.read(buf, opts);
    out = names.map(n => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }) }));
  }
  return out;
}

// Find the tab + header row where every test header is present (searches the first 80 rows).
function findTable(sheets, needed) {
  for (const s of sheets) {
    for (let r = 0; r < Math.min(80, s.rows.length); r++) {
      const h = low(s.rows[r]);
      if (needed.every(n => h.includes(n))) return { rows: s.rows, h: r, hdr: h, name: s.name };
    }
  }
  return null;
}

// ---------- JSW One invoices (TMT only) → compact fact table ----------
// facts: [customer, associate, unit, month, MT] aggregated; the browser filters by
// associate / state / year and lists customers from it.
function parseSales(t, units) {
  const { rows, h, hdr } = t;
  const cProd = col(hdr, 'product'), cState = col(hdr, 'aop state'), cGst = col(hdr, 'cust gst', 'gst', 'customer gst');
  const cMonth = col(hdr, 'invoice month'), cDate = col(hdr, 'invoice_date', 'invoice date');
  const cAssoc = col(hdr, 'dp_owner_name', 'associate', 'associate name', 'owner');
  const cName = col(hdr, 'buyer_name', 'buyer name', 'customer name');
  const cSeg = col(hdr, 'segment'), cDist = col(hdr, 'delivery district', 'district');
  let cQty = col(hdr, 'qty', 'quantity', 'volume', 'volume (mt)', 'qty (mt)', 'mt');
  if (cQty < 0 && hdr[15] === '') cQty = 15;            // column P has no header in the source file
  if (cQty < 0) throw new Error('JSW One sheet: no quantity column');
  const unitIdx = new Map(units.map((u, i) => [u.code, i]));
  const custIdx = new Map(), customers = [], assocIdx = new Map(), assocs = [];
  const agg = new Map(); let minK = Infinity, maxK = -Infinity;
  const tally = (obj, v) => { if (v) obj[v] = (obj[v] || 0) + 1; };
  const recs = [];
  for (let r = h + 1; r < rows.length; r++) {
    const row = rows[r];
    if (cProd >= 0 && clean(row[cProd]).toLowerCase() !== 'tmt') continue;
    const q = toNum(row[cQty]); if (!q) continue;
    const m = monthOf(row[cMonth]) || monthOf(row[cDate]); if (!m) continue;
    const ui = unitIdx.get(clean(row[cState])); if (ui == null) continue;
    const k = monthKey(m); minK = Math.min(minK, k); maxK = Math.max(maxK, k);
    const gst = clean(row[cGst]) || clean(row[cName]) || 'Unknown';
    let ci = custIdx.get(gst);
    if (ci == null) { ci = customers.length; custIdx.set(gst, ci); customers.push({ g: gst, names: {}, segs: {}, dists: {}, first: k }); }
    const c = customers[ci]; c.first = Math.min(c.first, k);
    tally(c.names, clean(row[cName])); tally(c.segs, cSeg >= 0 ? clean(row[cSeg]) : ''); tally(c.dists, cDist >= 0 ? clean(row[cDist]) : '');
    const a = (cAssoc >= 0 ? clean(row[cAssoc]) : '') || 'Unassigned';
    let ai = assocIdx.get(a); if (ai == null) { ai = assocs.length; assocIdx.set(a, ai); assocs.push(a); }
    recs.push([ci, ai, ui, k, q]);
  }
  if (!Number.isFinite(minK)) throw new Error('JSW One sheet: no TMT rows found');
  for (const [ci, ai, ui, k, q] of recs) { const key = `${ci}|${ai}|${ui}|${k - minK}`; agg.set(key, (agg.get(key) || 0) + q); }
  const facts = [...agg].map(([key, q]) => [...key.split('|').map(Number), Math.round(q * 1000) / 1000]);
  const top = o => Object.entries(o).sort((x, y) => y[1] - x[1])[0]?.[0] || '';
  const keys = []; for (let k = minK; k <= maxK; k++) keys.push(k);
  return {
    months: keys.map(keyLabel), fyOf: keys.map(k => fyOfMonth({ m: k % 12, y: Math.floor(k / 12) })),
    customers: customers.map(c => ({ g: c.g, n: top(c.names) || c.g, seg: top(c.segs), dist: top(c.dists), first: c.first - minK })),
    assocs, facts
  };
}

// ---------- Master bucket: industry -> project type + priority ----------
function parseBuckets(t) {
  const { rows, h, hdr } = t;
  const cInd = hdr.indexOf('industry'), cB = hdr.indexOf('master bucket'), cP = hdr.indexOf('priority');
  const map = new Map();
  for (let r = h + 1; r < rows.length; r++) {
    const ind = clean(rows[r][cInd]); if (!ind) continue;
    map.set(ind.toLowerCase(), { bucket: clean(rows[r][cB]) || 'Other', priority: cP >= 0 ? clean(rows[r][cP]) : '' });
  }
  return map;
}

// ---------- Project Gaps: which Projects Today companies are already BE accounts ----------
function parseGaps(t) {
  const { rows, h, hdr } = t;
  const cRole = hdr.indexOf('role'), cCo = col(hdr, 'company (as in projects today)', 'company'), cB = hdr.indexOf('bucket');
  const map = new Map();
  for (let r = h + 1; r < rows.length; r++) {
    const co = clean(rows[r][cCo]); if (!co) continue;
    map.set(clean(rows[r][cRole]).toLowerCase() + '|' + co.toLowerCase(), /^match/i.test(clean(rows[r][cB])));
  }
  return map;
}

// ---------- Projects Today: every project with demand in the AOP window ----------
function parseProjects(t, units, gaps, buckets) {
  const { rows, h, hdr } = t;
  const c = n => hdr.indexOf(n);
  const cId = c('project id'), cState = c('aop state'), cName = c('project name'), cProm = c('promoter name'), cCon = c('contractor name');
  const cInd = c('industry'), cOwn = c('ownership'), cDist = c('district'), cCost = c('cost (rs. crore)');
  const cStage = col(hdr, 'milestone', 'stage', 'implementation stage'), cEnd = c('expected completion date');
  const cWin = hdr.findIndex(x => /^volume\b.*\(mt\)/.test(x));
  const cPend = c('mts pending'), cStageCol = c('stage');
  const mcols = [];
  for (let i = (cPend >= 0 ? cPend + 1 : 0); i < rows[h].length; i++) {
    if (cStageCol >= 0 && i >= cStageCol) break;
    const m = monthOf(rows[h][i]); if (m) mcols.push({ i, k: monthKey(m) }); else if (mcols.length) break;
  }
  let win = mcols;
  const label = cWin >= 0 ? clean(rows[h][cWin]) : '';
  const rng = label.match(/([A-Za-z]{3}[-\s']?\d{2})\s*(?:to|-|–)\s*([A-Za-z]{3}[-\s']?\d{2})/);
  if (rng) { const a = keyOfLabel(rng[1]), b = keyOfLabel(rng[2]); if (a != null && b != null) win = mcols.filter(x => x.k >= a && x.k <= b); }
  if (cState < 0 || (cWin < 0 && !win.length)) throw new Error('Project today dump: missing "AOP state" or volume columns');

  const known = new Set(units.map(u => u.code));
  const agg = {}, list = [];
  const matched = (role, name) => (gaps && name ? gaps.get(role + '|' + name.toLowerCase()) === true : false);
  const seen = new Set(); let dupRows = 0, dupVol = 0;
  for (let r = h + 1; r < rows.length; r++) {
    const row = rows[r];
    const code = clean(row[cState]); if (!known.has(code)) continue;
    const id = cId >= 0 ? clean(row[cId]) : '';
    if (id && seen.has(id)) { dupRows++; dupVol += cWin >= 0 ? toNum(row[cWin]) : 0; continue; }
    if (id) seen.add(id);
    const monthly = win.map(x => toNum(row[x.i]));
    const vol = cWin >= 0 ? toNum(row[cWin]) : monthly.reduce((a, b) => a + b, 0);
    if (vol <= 0) continue;
    const prom = realName(clean(row[cProm])), con = cCon >= 0 ? realName(clean(row[cCon])) : '';
    const pm = matched('promoter', prom), cm = matched('contractor', con);
    const ind = clean(row[cInd]); const b = buckets?.get(ind.toLowerCase()) || { bucket: ind || 'Other', priority: '' };
    const a = (agg[code] ||= { vol: 0, count: 0, covered: 0, months: win.map(() => 0), byBucket: {} });
    a.vol += vol; a.count++; if (pm || cm) a.covered += vol;
    monthly.forEach((v, i) => (a.months[i] += v));
    a.byBucket[b.bucket] = (a.byBucket[b.bucket] || 0) + vol;
    const end = monthOf(row[cEnd]);
    list.push({ id, code, name: clean(row[cName]), promoter: prom, contractor: con, own: cOwn >= 0 ? clean(row[cOwn]) : '', industry: ind, type: b.bucket, priority: b.priority,
      stage: clean(row[cStage]), district: clean(row[cDist]), ends: end ? end.label : '', cost: toNum(row[cCost]), vol: Math.round(vol), pm, cm });
  }
  list.sort((x, y) => y.vol - x.vol);
  for (const a of Object.values(agg)) a.byBucket = Object.entries(a.byBucket).sort((x, y) => y[1] - x[1]);
  return { dupRows, dupVol, window: rng ? `${monthOf(rng[1]).label} to ${monthOf(rng[2]).label}` : '', months: win.map(x => keyLabel(x.k)), agg, list, hasCoverage: !!gaps };
}

export function parseBook(buf) {
  const sheets = readBook(buf);
  const aopSheet = sheets.find(s => findRow(s.rows, 0, isHeader) >= 0);
  if (!aopSheet) throw new Error('could not find the AOP table (header row with "Region", "State" and "State name")');
  const base = parseAopRows(aopSheet.rows);
  const warnings = [...base.warnings];
  const tryPart = (label, fn) => { try { return fn(); } catch (e) { warnings.push(`${label}: ${e.message}.`); return null; } };

  const salesT = findTable(sheets, ['aop state', 'product', 'cust gst']);
  const sales = salesT ? tryPart('JSW One sheet', () => parseSales(salesT, base.units)) : null;
  const bucketT = findTable(sheets, ['industry', 'master bucket']);
  const buckets = bucketT ? tryPart('Master bucket', () => parseBuckets(bucketT)) : null;
  const gapsT = findTable(sheets, ['role', 'company (as in projects today)', 'bucket']);
  const gaps = gapsT ? tryPart('Project Gaps', () => parseGaps(gapsT)) : null;
  const projT = findTable(sheets, ['project id', 'promoter name', 'aop state']);
  const proj = projT ? tryPart('Project today dump', () => parseProjects(projT, base.units, gaps, buckets)) : null;
  const notes = [];
  if (proj?.dupRows) notes.push(`${proj.dupRows} repeated rows in "Project today dump" (same Project ID) were counted once – ${(proj.dupVol / 1e6).toFixed(2)} Mn MT that the AOP Base file counts twice.`);

  const units = base.units.map(u => ({
    ...u,
    pipe: proj ? (proj.agg[u.code] ? { vol: proj.agg[u.code].vol, count: proj.agg[u.code].count, covered: proj.agg[u.code].covered, byBucket: proj.agg[u.code].byBucket.slice(0, 5) } : { vol: 0, count: 0, covered: 0, byBucket: [] }) : null
  }));

  // Year-to-date: latest FY with fewer than 12 months of invoices (or of the AOP monthly block).
  let ytd = base.ytd;
  if (sales) {
    ytd = null;
    const last = base.jswFys[base.jswFys.length - 1];
    const idx = sales.fyOf.map((f, i) => (f === last ? i : -1)).filter(i => i >= 0);
    if (idx.length && idx.length < 12) ytd = { fy: last, months: idx.length, through: sales.months[idx[idx.length - 1]] };
  }

  return {
    units, fys: base.fys, jswFys: base.jswFys, ytd, regions: base.regions,
    monthly: base.monthly,                                   // AOP region block (used only without the JSW One sheet)
    sales,
    projects: proj ? { months: proj.months, units: Object.fromEntries(Object.entries(proj.agg).map(([k, a]) => [k, a.months])), list: proj.list } : null,
    labels: { ...base.labels, window: proj?.window || '' },
    has: { sales: !!sales, projects: !!proj, coverage: !!proj?.hasCoverage, assocs: !!sales && !(sales.assocs.length === 1 && sales.assocs[0] === 'Unassigned') },
    warnings, notes
  };
}
