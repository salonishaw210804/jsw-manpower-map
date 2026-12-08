// Reads the "India TMT Potential – data template" workbook.
// Tabs are found by name, columns by header text (row 1), so column order may change
// and extra columns are ignored. Empty / missing optional tabs simply give no data.
import * as XLSX from 'xlsx';

const TABS = ['States', 'Districts', 'Market_Potential', 'Opportunity', 'Sales', 'Customers', 'Projects', 'Sellers', 'JSW_Plants'];
const REQUIRED = ['States', 'Sales'];
const MAX_ROWS = 300000;

const clean = v => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const num = v => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = clean(v).replace(/,/g, '');
  if (!s || s === '-' || s === '–') return 0;
  const n = Number(s); return Number.isFinite(n) ? n : 0;
};
const numOrNull = v => (clean(v) === '' ? null : num(v));
const yn = v => { const s = clean(v).toLowerCase(); return s === 'y' || s === 'yes' ? true : s === 'n' || s === 'no' ? false : null; };
// Excel serial / Date / "21-Aug-2026" / "2026-08-21" / "8/21/2026" → "YYYY-MM-DD"
function isoDate(v) {
  let d = null;
  if (typeof v === 'number' && v > 20000 && v < 80000) d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
  else if (v instanceof Date) d = new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()));
  else {
    const s = clean(v); if (!s) return null;
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) d = new Date(Date.UTC(+m[3], +m[1] - 1, +m[2]));
    else { const t = Date.parse(s); if (!Number.isNaN(t)) { const x = new Date(t); d = new Date(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())); } }
  }
  return d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null;
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthKeyOf = iso => (iso ? Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1 : null);
const monthLabel = k => `${MON[k % 12]}-${String(Math.floor(k / 12)).slice(-2)}`;
const fyOfKey = k => { const y = Math.floor(k / 12), m = k % 12, s = m >= 3 ? y : y - 1; return `FY ${String(s).slice(-2)}-${String(s + 1).slice(-2)}`; };
const fyNorm = v => { const m = clean(v).match(/(\d{2,4})\s*[-–/]\s*(\d{2,4})/); return m ? `FY ${m[1].slice(-2)}-${m[2].slice(-2)}` : null; };
const panOf = gst => (/^\d{2}[A-Z]{5}\d{4}[A-Z]/i.test(gst) ? gst.slice(2, 12).toUpperCase() : '');

function table(wb, name) {
  const ws = wb.Sheets[name] || wb.Sheets[Object.keys(wb.Sheets).find(n => n.toLowerCase() === name.toLowerCase())];
  if (!ws) return null;
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: false });
  if (!rows.length) return { rows: [], get: () => () => '' };
  const hdr = rows[0].map(h => clean(h).toLowerCase());
  const body = rows.slice(1, MAX_ROWS + 1).filter(r => r.some(c => clean(c) !== ''));
  const get = (...names) => { const i = names.map(n => hdr.indexOf(n.toLowerCase())).find(x => x >= 0); return i == null || i < 0 ? () => '' : r => r[i]; };
  return { rows: body, get, has: n => hdr.includes(n.toLowerCase()) };
}

export function parseTemplate(buf) {
  const head = buf.subarray(0, 4);
  if (!(head[0] === 0x50 && head[1] === 0x4b) && !(head[0] === 0xd0 && head[1] === 0xcf)) {
    if (/^\s*</.test(buf.subarray(0, 200).toString('utf8'))) throw new Error('the link returned a web page (probably a sign-in page), not an Excel file');
    throw new Error('the file is not an Excel (.xlsx) file');
  }
  const names = XLSX.read(buf, { type: 'buffer', bookSheets: true }).SheetNames;
  const lower = names.map(n => n.toLowerCase());
  const missing = REQUIRED.filter(t => !lower.includes(t.toLowerCase()));
  if (missing.length) throw new Error(`this is not the data template – missing tab(s): ${missing.join(', ')}`);
  const wb = XLSX.read(buf, { type: 'buffer', dense: true, cellHTML: false, cellFormula: false, cellStyles: false, sheets: names.filter(n => TABS.some(t => t.toLowerCase() === n.toLowerCase())) });
  const warnings = [];

  // ---- States → AOP units ----
  const st = table(wb, 'States');
  const sName = st.get('State Name'), sCode = st.get('AOP State Code'), sAop = st.get('AOP State Name'), sReg = st.get('Region');
  const unitMap = new Map();
  for (const r of st.rows) {
    const code = clean(sCode(r)); if (!code) continue;
    const u = unitMap.get(code) || { code, name: clean(sAop(r)) || clean(sName(r)) || code, region: clean(sReg(r)) || 'Other', states: [] };
    if (clean(sName(r))) u.states.push(clean(sName(r)));
    unitMap.set(code, u);
  }
  const units = [...unitMap.values()];
  if (!units.length) throw new Error('the States tab has no rows');
  const known = new Set(units.map(u => u.code));
  const unknownCodes = new Set();
  const codeOk = c => { if (known.has(c)) return true; if (c) unknownCodes.add(c); return false; };

  // ---- Districts ----
  const dt = table(wb, 'Districts');
  const districts = dt ? dt.rows.map(r => ({ code: clean(dt.get('AOP State Code')(r)), state: clean(dt.get('State Name')(r)), district: clean(dt.get('District')(r)), cluster: clean(dt.get('Cluster')(r)), map: clean(dt.get('Map District')(r)) })).filter(d => d.district) : [];

  // ---- Market potential / opportunity ----
  const fySet = new Set();
  const mp = table(wb, 'Market_Potential');
  const potential = mp ? mp.rows.map(r => ({ fy: fyNorm(mp.get('FY')(r)), code: clean(mp.get('AOP State Code')(r)), district: clean(mp.get('District')(r)), cluster: clean(mp.get('Cluster')(r)), mt: num(mp.get('Market Potential (MT)')(r)) })).filter(x => x.fy && codeOk(x.code) && x.mt) : [];
  potential.forEach(x => fySet.add(x.fy));
  const op = table(wb, 'Opportunity');
  const opportunity = op ? op.rows.map(r => ({ fy: fyNorm(op.get('FY')(r)), code: clean(op.get('AOP State Code')(r)), cluster: clean(op.get('Cluster')(r)), district: clean(op.get('District')(r)), supply: clean(op.get('Supply Type')(r)),
    assoc: clean(op.get('Associate')(r)), team: clean(op.get('Team')(r)), seg: clean(op.get('Segment')(r)), tmt: clean(op.get('TMT Type')(r)), brand: clean(op.get('Brand')(r)),
    status: clean(op.get('Status')(r)) || 'Open', reason: clean(op.get('Lost Reason')(r)), cust: clean(op.get('Customer GST')(r)), custName: clean(op.get('Customer Name')(r)),
    mt: num(op.get('Opportunity (MT)')(r)) })).filter(x => x.fy && codeOk(x.code) && x.mt) : [];
  opportunity.forEach(x => fySet.add(x.fy));

  // ---- Sales → compact fact table ----
  const sa = table(wb, 'Sales');
  const g = n => sa.get(n);
  const fDate = g('Invoice Date'), fFy = g('FY'), fCode = g('AOP State Code'), fDist = g('Delivery District'), fGst = g('Customer GST'), fName = g('Customer Name'),
    fAssoc = g('Associate'), fSeg = g('Segment'), fProd = g('Product'), fTmt = g('TMT Type'), fBrand = g('Brand'), fCredit = g('Credit Type'), fSupply = g('Supply Type'), fQty = g('Qty (MT)'), fTeam = g('Team'), fCity = g('Delivery City');
  const dims = { assoc: [], tmt: [], brand: [], seg: [], credit: [], supply: [], team: [], city: [], dist: [], cust: [] };
  const idx = {}; Object.keys(dims).forEach(k => (idx[k] = new Map()));
  const id = (k, v) => { let i = idx[k].get(v); if (i == null) { i = dims[k].length; idx[k].set(v, i); dims[k].push(v); } return i; };
  const unitIdx = new Map(units.map((u, i) => [u.code, i]));
  const recs = []; let minK = Infinity, maxK = -Infinity, skippedDate = 0;
  const custInfo = new Map();   // gst -> {names:{}, first}
  for (const r of sa.rows) {
    const prod = clean(fProd(r)); if (prod && prod.toUpperCase() !== 'TMT') continue;
    const q = num(fQty(r)); if (!q) continue;
    const code = clean(fCode(r)); if (!codeOk(code)) continue;
    const iso = isoDate(fDate(r)); const k = monthKeyOf(iso);
    if (k == null) { skippedDate++; continue; }
    minK = Math.min(minK, k); maxK = Math.max(maxK, k);
    const gst = clean(fGst(r)).toUpperCase() || clean(fName(r)) || 'UNKNOWN';
    const ci = custInfo.get(gst) || { names: {}, first: iso, last: iso }; ci.names[clean(fName(r))] = (ci.names[clean(fName(r))] || 0) + q;
    if (iso < ci.first) ci.first = iso; if (iso > ci.last) ci.last = iso; custInfo.set(gst, ci);
    recs.push([id('cust', gst), id('assoc', clean(fAssoc(r)) || 'Unassigned'), unitIdx.get(code), id('dist', code + '|' + clean(fDist(r))), k,
      id('tmt', clean(fTmt(r))), id('brand', clean(fBrand(r))), id('seg', clean(fSeg(r))), id('credit', clean(fCredit(r))), id('supply', clean(fSupply(r))), id('team', clean(fTeam(r))), id('city', clean(fCity(r))), q]);
    const fy = fyNorm(fFy(r)) || fyOfKey(k); fySet.add(fy);
  }
  if (skippedDate) warnings.push(`${skippedDate} Sales rows have no valid Invoice Date and were skipped.`);
  const agg = new Map();
  // fact = [cust, assoc, unit, dist, month, tmt, brand, seg, credit, supply, team, city, qty]
  for (const x of recs) { const key = x.slice(0, 12).map((v, i) => (i === 4 ? v - minK : v)).join(','); agg.set(key, (agg.get(key) || 0) + x[12]); }
  const facts = [...agg].map(([key, q]) => [...key.split(',').map(Number), Math.round(q * 1000) / 1000]);
  const months = []; if (Number.isFinite(minK)) for (let k = minK; k <= maxK; k++) months.push(k);

  // ---- Customers (master) merged with customers seen in Sales ----
  const ct = table(wb, 'Customers');
  const master = new Map();
  if (ct) for (const r of ct.rows) {
    const gst = clean(ct.get('Customer GST')(r)).toUpperCase(); if (!gst) continue;
    master.set(gst, { n: clean(ct.get('Customer Name')(r)), assoc: clean(ct.get('Associate')(r)), code: clean(ct.get('AOP State Code')(r)), dist: clean(ct.get('District')(r)),
      seg: clean(ct.get('Segment')(r)), first: isoDate(ct.get('First Invoice Date')(r)), sl: yn(ct.get('SL Account (Y/N)')(r)), asOn: isoDate(ct.get('As On Date')(r)),
      l6m: numOrNull(ct.get('L6M Qty (MT)')(r)), l3m: numOrNull(ct.get('L3M Qty (MT)')(r)), bucket: clean(ct.get('Activity Bucket')(r)).toUpperCase(), pan: clean(ct.get('Customer PAN')(r)).toUpperCase() });
  }
  for (const gst of master.keys()) id('cust', gst);   // customers with no sales still listed (e.g. D90 / SL accounts)
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const customers = dims.cust.map(gst => {
    const m = master.get(gst) || {}, s = custInfo.get(gst);
    return { g: gst, pan: m.pan || panOf(gst) || gst, n: m.n || (s ? top(s.names) : '') || gst, assoc: m.assoc || '', code: m.code || '', dist: m.dist || '', seg: m.seg || '',
      first: m.first || s?.first || null, sl: m.sl ?? null, asOn: m.asOn || null, l6m: m.l6m ?? null, l3m: m.l3m ?? null, bucket: m.bucket || '' };
  });

  // ---- Projects ----
  const pt = table(wb, 'Projects');
  const projects = pt ? pt.rows.map(r => {
    const p = n => pt.get(n)(r);
    return { id: clean(p('Project ID')), name: clean(p('Project Name')), code: clean(p('AOP State Code')), district: clean(p('District')), cluster: clean(p('Cluster')), loc: clean(p('Location')),
      pin: clean(p('Pincode')), lat: numOrNull(p('Latitude')), lng: numOrNull(p('Longitude')), promoter: clean(p('Promoter')), own: clean(p('Ownership')), contractor: clean(p('Contractor')),
      industry: clean(p('Industry')), type: clean(p('Project Type')), segment: clean(p('Segment')), stage: clean(p('Stage')), ends: isoDate(p('Expected Completion')), cost: num(p('Cost (Rs Cr)')),
      vol: Math.round(num(p('TMT Demand (MT)'))), window: clean(p('Demand Window')), inBE: yn(p('In BE (Y/N)')), invoiced: yn(p('Invoiced (Y/N)')),
      city: clean(p('City')), pBE: yn(p('Promoter in BE (Y/N)')), cBE: yn(p('Contractor in BE (Y/N)')) };
  }).filter(p => p.name && p.vol > 0 && codeOk(p.code)) : [];   // only projects with TMT demand in the window
  const seenId = new Set(); let dup = 0;
  const projectsU = projects.filter(p => { if (!p.id) return true; if (seenId.has(p.id)) { dup++; return false; } seenId.add(p.id); return true; });
  if (dup) warnings.push(`${dup} repeated Project IDs in the Projects tab were counted once.`);

  // ---- Sellers / plants ----
  const loc = (t, map) => (t ? t.rows.map(r => { const o = {}; for (const [k, h, f] of map) o[k] = (f || clean)(t.get(h)(r)); return o; }) : []);
  const sellers = loc(table(wb, 'Sellers'), [['id', 'Seller ID'], ['name', 'Seller Name'], ['type', 'Seller Type'], ['code', 'AOP State Code'], ['district', 'District'], ['cluster', 'Cluster'], ['address', 'Address'], ['pin', 'Pincode'], ['lat', 'Latitude', numOrNull], ['lng', 'Longitude', numOrNull], ['category', 'Seller Category']]).filter(x => x.name && codeOk(x.code));
  const plants = loc(table(wb, 'JSW_Plants'), [['name', 'Plant Name'], ['type', 'Plant Type'], ['code', 'AOP State Code'], ['district', 'District'], ['pin', 'Pincode'], ['lat', 'Latitude', numOrNull], ['lng', 'Longitude', numOrNull], ['capacity', 'Capacity (MT per year)', numOrNull]]).filter(x => x.name);

  if (unknownCodes.size) warnings.push(`Rows with AOP State Code not in the States tab were skipped: ${[...unknownCodes].slice(0, 8).join(', ')}.`);

  // Year-to-date: latest FY with fewer than 12 months of invoices.
  const fys = [...fySet].filter(Boolean).sort();
  let ytd = null;
  if (months.length) {
    const last = fyOfKey(months[months.length - 1]);
    const n = months.filter(k => fyOfKey(k) === last).length;
    if (n < 12) ytd = { fy: last, months: n, through: monthLabel(months[months.length - 1]) };
  }
  const windows = [...new Set(projectsU.map(p => p.window).filter(Boolean))];

  return {
    units, regions: [...new Set(units.map(u => u.region))], districts, potential, opportunity,
    sales: { dims, months: months.map(monthLabel), fyOf: months.map(fyOfKey), facts },
    customers, projects: projectsU, sellers, plants, fys, ytd, window: windows.join(', '), warnings
  };
}
