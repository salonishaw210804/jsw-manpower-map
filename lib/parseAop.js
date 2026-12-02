// Reads the "Construct Potential Map – AOP base file" (CSV or Excel) into plain JSON.
// It finds sections by their header text, not by fixed row numbers, so adding/removing
// states, adding a new FY column or moving blocks up/down keeps working.
import * as XLSX from 'xlsx';

export const clean = v => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const isBlank = v => { const s = clean(v); return !s || s === '-' || s === '–'; };
export const toNum = v => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = clean(v).replace(/,/g, '');
  if (!s || s === '-' || s === '–') return 0;
  const neg = /^\(.*\)$/.test(s);
  const n = Number(s.replace(/[()]/g, ''));
  return Number.isFinite(n) ? (neg ? -n : n) : 0;
};
const fyKey = s => {
  const m = clean(s).match(/FY\s*'?(\d{2,4})\s*[-–/]\s*'?(\d{2,4})/i);
  return m ? `FY ${m[1].slice(-2)}-${m[2].slice(-2)}` : null;
};
export const fyStart = fy => Number(fy.slice(3, 5));
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// "Apr-25", "April 2025", or an Excel date serial → { label: 'Apr-25', m: 3, y: 2025 }
export function monthOf(v) {
  let m, y;
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000); m = d.getUTCMonth(); y = d.getUTCFullYear();  // Excel serial
  } else if (v instanceof Date) { m = v.getMonth(); y = v.getFullYear(); }
  else {
    const t = clean(v).match(/^([A-Za-z]{3})[a-z]*[\s\-'’/]*(\d{2}|\d{4})$/);
    if (!t) return null;
    m = MON.indexOf(t[1].toLowerCase()); if (m < 0) return null;
    y = t[2].length === 2 ? 2000 + Number(t[2]) : Number(t[2]);
  }
  const yy = String(y).slice(-2);
  return { label: `${MON[m][0].toUpperCase()}${MON[m].slice(1)}-${yy}`, m, y };
}
export const fyOfMonth = ({ m, y }) => { const s = m >= 3 ? y : y - 1; return `FY ${String(s).slice(-2)}-${String(s + 1).slice(-2)}`; };

export function findRow(rows, from, test) { for (let i = from; i < rows.length; i++) if (test(rows[i].map(c => clean(c).toLowerCase()))) return i; return -1; }
export const isHeader = low => low.includes('region') && low.includes('state name');

function readRows(buf) {
  const zip = buf[0] === 0x50 && buf[1] === 0x4b, ole = buf[0] === 0xd0 && buf[1] === 0xcf;
  let wb;
  if (zip || ole) wb = XLSX.read(buf, { type: 'buffer' });
  else {
    let text = buf.toString('utf8');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    if (/^\s*<(!doctype|html)/i.test(text)) throw new Error('the link returned a web page (probably a sign-in page), not a CSV/Excel file');
    wb = XLSX.read(text, { type: 'string', raw: true });
  }
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: true });
    if (findRow(rows, 0, isHeader) >= 0) return rows;
  }
  throw new Error('could not find the header row with "Region", "State" and "State name"');
}

export function parseAop(buf) { return parseAopRows(readRows(buf)); }

export function parseAopRows(rows) {
  const warnings = [];
  const h = findRow(rows, 0, isHeader);
  const low = rows[h].map(c => clean(c).toLowerCase());
  const cRegion = low.indexOf('region'), cName = low.indexOf('state name');
  const cCode = low.findIndex((s, i) => (s === 'state' || s === 'aop state' || s === 'state code') && i !== cName);

  // Column groups ("Market Potential", "Project today …", "JSW One") sit in the row(s) above the header.
  // (Skip a "Total" row above the header and any numbers – only text labels count.)
  const groupRows = rows.slice(Math.max(0, h - 3), h).filter(r => !r.some(c => /^(grand\s*)?total$/i.test(clean(c))));
  const isLabel = v => v && !Number.isFinite(Number(v.replace(/,/g, '')));
  const groupAt = c => { for (let r = groupRows.length - 1; r >= 0; r--) { const v = clean(groupRows[r][c]); if (isLabel(v)) return v; } return ''; };
  const cols = []; let cur = '', projLabel = '';
  for (let c = Math.max(cName, cRegion, cCode) + 1; c < rows[h].length; c++) {
    const g = groupAt(c); if (g) cur = g;
    const sub = clean(rows[h][c]); if (!sub) continue;
    const gl = cur.toLowerCase();
    const kind = /jsw/.test(gl) ? 'jsw' : /project/.test(gl) ? 'projects' : /(market|potential)/.test(gl) ? 'potential' : null;
    if (!kind) continue;
    if (kind === 'projects') {
      const field = /count|^no\.?$|number/i.test(sub) ? 'count' : /vol|m\.?\s*t/i.test(sub) ? 'volume' : null;
      if (field) { cols.push({ c, kind, field }); projLabel = cur; }
    } else { const fy = fyKey(sub); if (fy) cols.push({ c, kind, fy }); }
  }
  if (!cols.some(x => x.kind === 'potential')) throw new Error('could not find the FY columns under "Market Potential"');
  if (!cols.some(x => x.kind === 'jsw')) throw new Error('could not find the FY columns under "JSW One"');

  // State rows: until the Total row or a blank row.
  const units = [];
  for (let r = h + 1; r < rows.length; r++) {
    const row = rows[r];
    const reg = clean(row[cRegion]), name = clean(row[cName]), code = cCode >= 0 ? clean(row[cCode]) : '';
    if (/^(grand\s*)?total$/i.test(reg) || /^(grand\s*)?total$/i.test(name)) break;
    if (!reg && !name && !code) { if (units.length) break; continue; }
    if (!name && !code) continue;
    const u = { code: code || name, name: name || code, region: reg || 'Other', potential: {}, jsw: {}, projects: { volume: 0, count: 0 }, states: [] };
    for (const col of cols) {
      const v = toNum(row[col.c]);
      if (col.kind === 'projects') u.projects[col.field] = v; else u[col.kind][col.fy] = v;
    }
    units.push(u);
  }
  if (!units.length) throw new Error('no state rows found under the header row');
  const byCode = new Map(units.map(u => [u.code.toLowerCase(), u]));

  // "State mapping" block: State name → AOP state (e.g. Andhra Pradesh and Telangana → APTS).
  const mh = findRow(rows, 0, low => low.includes('state name') && low.includes('aop state'));
  if (mh >= 0) {
    const ml = rows[mh].map(c => clean(c).toLowerCase());
    const cN = ml.indexOf('state name'), cA = ml.indexOf('aop state');
    for (let r = mh + 1; r < rows.length; r++) {
      const n = clean(rows[r][cN]), a = clean(rows[r][cA]);
      if (!n && !a) break;
      const u = byCode.get(a.toLowerCase());
      if (u) u.states.push(n); else if (n) warnings.push(`State mapping: "${n}" points to AOP state "${a}", which has no data row.`);
    }
  }

  // Monthly "JSW One Inv" block: Region × month.
  let monthly = null;
  let monthHdr = -1;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (r === h) continue;
    const hasRegion = row.some(c => clean(c).toLowerCase() === 'region');
    if (hasRegion && row.filter(c => monthOf(c)).length >= 3) { monthHdr = r; break; }
  }
  if (monthHdr >= 0) {
    const hr = rows[monthHdr];
    const cLab = hr.findIndex(c => clean(c).toLowerCase() === 'region');
    const mcols = []; hr.forEach((c, i) => { const m = monthOf(c); if (m) mcols.push({ i, ...m }); });
    const out = { months: mcols.map(m => m.label), fyOf: mcols.map(fyOfMonth), rows: {}, total: null };
    for (let r = monthHdr + 1; r < rows.length; r++) {
      const lab = clean(rows[r][cLab]);
      if (!lab) break;
      const vals = mcols.map(m => (isBlank(rows[r][m.i]) ? null : toNum(rows[r][m.i])));
      if (/^total$/i.test(lab)) { out.total = vals; break; }
      out.rows[lab] = vals;
    }
    if (!out.total) out.total = out.months.map((_, i) => { const xs = Object.values(out.rows).map(v => v[i]).filter(v => v != null); return xs.length ? xs.reduce((a, b) => a + b, 0) : null; });
    if (Object.keys(out.rows).length) monthly = out;
  }

  const fys = [...new Set(cols.filter(c => c.fy).map(c => c.fy))].sort((a, b) => fyStart(a) - fyStart(b));
  const jswFys = fys.filter(f => cols.some(c => c.kind === 'jsw' && c.fy === f));
  // If the latest JSW One FY is only partly filled in the monthly block, treat it as year-to-date.
  let ytd = null;
  const lastFy = jswFys[jswFys.length - 1];
  if (monthly && lastFy) {
    const idx = monthly.fyOf.map((f, i) => (f === lastFy ? i : -1)).filter(i => i >= 0);
    const filled = idx.filter(i => monthly.total[i] != null && monthly.total[i] !== 0);
    if (idx.length === 12 && filled.length > 0 && filled.length < 12) ytd = { fy: lastFy, months: filled.length, through: monthly.months[filled[filled.length - 1]] };
  }

  const regions = [...new Set(units.map(u => u.region))];
  const labels = { projects: clean(projLabel.replace(/\(.*?\)/g, '')) || 'Upcoming projects' };
  return { units, fys, jswFys, ytd, monthly, regions, labels, warnings };
}
