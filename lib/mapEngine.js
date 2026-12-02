// India map for the Construct Potential workbook.
// One shape per AOP state (APTS = Andhra Pradesh + Telangana merged).
// Colours: darker = better (more potential / volume / share / customers / demand / BE coverage).
export function mountMap({ d3, topojson, topo, data, askEnabled }) {
  const MN = 1e6;                              // AOP market potential is in million tonnes
  const fys = data.fys || [];
  const ytd = data.ytd || null;
  const sales = data.sales || null;            // invoice facts: [customer, associate, unit, month, MT]
  const projects = data.projects || null;      // { months, units:{code:[monthly]}, list:[...] }
  const has = data.has || {};
  const windowLbl = data.labels?.window || 'upcoming';
  const source = data.source || {};
  const warnings = [...(data.warnings || [])];

  // ---------- match sheet states to map shapes ----------
  const norm = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z]/g, '');
  const ALIAS = { nctofdelhi: 'delhi', orissa: 'odisha', pondicherry: 'puducherry', uttaranchal: 'uttarakhand', andamanandnicobar: 'andamanandnicobarislands', dadraandnagarhaveli: 'dadraandnagarhavelianddamananddiu', damananddiu: 'dadraandnagarhavelianddamananddiu' };
  const geoms = topo.objects.states.geometries;
  const geomByNorm = new Map(geoms.map(g => [norm(g.properties.st_nm), g]));
  const findGeom = name => {
    let n = norm(name); n = ALIAS[n] || n;
    if (geomByNorm.has(n)) return geomByNorm.get(n);
    if (n.length >= 5) for (const [k, g] of geomByNorm) if (k.startsWith(n)) return g;
    return null;
  };
  const used = new Set();
  const units = (data.units || []).map((u, idx) => {
    const gs = [];
    (u.states.length ? u.states : [u.name]).forEach(s => {
      const g = findGeom(s);
      if (!g) warnings.push(`"${s}" (${u.code}) is not on the map – check the spelling in the sheet.`);
      else if (!used.has(g)) { used.add(g); gs.push(g); }
    });
    const unit = { ...u, idx, mapStates: gs.map(g => g.properties.st_nm) };
    unit.feature = gs.length ? { type: 'Feature', properties: { key: 'u:' + u.code, unit }, geometry: topojson.merge(topo, gs) } : null;
    return unit;
  });
  const byCode = new Map(units.map(u => [u.code, u]));
  const others = geoms.filter(g => !used.has(g)).map(g => { const f = topojson.feature(topo, g); f.properties = { key: 's:' + g.properties.st_nm, name: g.properties.st_nm, unit: null }; return f; });
  const regions = data.regions?.length ? data.regions : [...new Set(units.map(u => u.region))];

  // ---------- state ----------
  const S = { region: 'All', fy: fys[fys.length - 1], metric: 'potential', sel: null, tab: 'perf', assoc: -1 };
  const monthsIn = fy => (ytd && ytd.fy === fy ? ytd.months : 12);
  const fyLabel = fy => (ytd && ytd.fy === fy ? `${fy} (YTD to ${ytd.through})` : fy);
  const fyShort = fy => (ytd && ytd.fy === fy ? `${fy} YTD` : fy);
  const inScope = u => S.region === 'All' || u.region === S.region;
  const scoped = () => units.filter(inScope);
  const listNow = () => (S.sel ? [S.sel] : scoped());
  const assocName = () => (sales && S.assoc >= 0 ? sales.assocs[S.assoc] : null);
  const scopeName = () => (S.sel ? S.sel.name : S.region === 'All' ? 'All India' : S.region + ' region');

  // ---------- sales for the chosen associate (rebuilt when the associate changes) ----------
  let SA = null;
  const firstFy = sales ? sales.fyOf[0] : null;
  function buildSales() {
    if (!sales) return;
    const M = sales.months.length;
    SA = { vol: units.map(() => ({})), monthly: units.map(() => new Array(M).fill(0)), cust: units.map(() => ({})) };
    for (const [ci, ai, ui, mi, q] of sales.facts) {
      if (S.assoc >= 0 && ai !== S.assoc) continue;
      const fy = sales.fyOf[mi];
      SA.vol[ui][fy] = (SA.vol[ui][fy] || 0) + q;
      SA.monthly[ui][mi] += q;
      (SA.cust[ui][fy] ||= new Set()).add(ci);
    }
  }
  buildSales();
  const jswOf = (u, fy) => (SA ? SA.vol[u.idx][fy] || 0 : u.jsw[fy] || 0);
  const custSet = (list, fy) => { const s = new Set(); list.forEach(u => SA?.cust[u.idx][fy]?.forEach(c => s.add(c))); return s; };
  const isNew = (ci, fy) => fy !== firstFy && sales.fyOf[sales.customers[ci].first] === fy;

  function totals(list, fy = S.fy) {
    let potential = 0, jsw = 0, pipe = 0, covered = 0, count = 0;
    list.forEach(u => {
      potential += u.potential[fy] || 0; jsw += jswOf(u, fy);
      pipe += u.pipe ? u.pipe.vol : (u.projects?.volume || 0) * MN; covered += u.pipe?.covered || 0; count += u.pipe ? u.pipe.count : (u.projects?.count || 0);
    });
    const potT = potential * MN * monthsIn(fy) / 12;          // potential for the months covered
    const cs = sales ? custSet(list, fy) : null;
    return {
      potential, jsw, share: potT > 0 ? jsw / potT * 100 : 0, pipe, covered, count,
      coveredPct: has.coverage && pipe > 0 ? covered / pipe * 100 : null,
      customers: cs ? cs.size : null, newCustomers: cs && fy !== firstFy ? [...cs].filter(c => isNew(c, fy)).length : null
    };
  }
  const vals = u => totals([u]);

  // ---------- formatting ----------
  const nf = new Intl.NumberFormat('en-IN');
  const num = v => nf.format(Math.round(v));
  const mn = v => (v === 0 ? '0' : v < 0.01 ? '<0.01' : v.toFixed(v < 1 ? 3 : 2));
  const tons = t => (t >= 1e6 ? (t / 1e6).toFixed(2) + ' Mn MT' : t >= 1e4 ? num(t / 1e3) + 'k MT' : num(t) + ' MT');
  const pct = (v, d = 2) => (v == null ? '—' : (v > 0 && v < 0.01 ? '<0.01' : v.toFixed(d)) + '%');

  const METRICS = {
    potential: { label: 'Market potential (Mn MT)', fy: true, sales: false, get: d => d.potential, fmt: mn },
    jsw: { label: 'JSW One volume (MT)', fy: true, sales: true, get: d => d.jsw, fmt: num },
    share: { label: 'JSW One market share', fy: true, sales: true, get: d => d.share, fmt: v => pct(v) },
    ...(sales ? { customers: { label: 'Active customers', fy: true, sales: true, get: d => d.customers, fmt: num } } : {}),
    ...(has.projects ? { count: { label: 'Upcoming projects (count)', fy: false, get: d => d.count, fmt: num } } : {}),
    pipe: { label: 'Project TMT demand', fy: false, get: d => d.pipe, fmt: tons },
    ...(has.coverage ? { coverage: { label: 'Project demand with BE accounts (%)', fy: false, get: d => d.coveredPct, fmt: v => pct(v, 0) } } : {})
  };

  // ---------- banner + notes ----------
  const bannerEl = document.getElementById('banner');
  const when = source.modified ? new Date(source.modified).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : null;
  const srcTxt = source.from === 'onedrive' ? `OneDrive · ${source.name}` : `GitHub copy · ${source.name}`;
  bannerEl.textContent = [`Data: ${srcTxt}${when ? ' · last changed ' + when : ''}.`, source.warning, ...warnings].filter(Boolean).join('  ');
  bannerEl.className = 'banner ' + (source.warning || warnings.length ? 'warn' : 'info');
  document.getElementById('notes').replaceChildren(...[
    'Market potential: AOP construction bars & rods demand (Mn MT). JSW One volume: TMT invoices (MT).',
    `Share = JSW One volume ÷ market potential${ytd ? ` (for ${ytd.fy}, potential is pro-rated to ${ytd.months} of 12 months)` : ''}.`,
    sales ? 'Active customers = distinct GSTs with a TMT invoice in the year; new = first-ever TMT invoice in that year. The Associate filter applies to JSW One volume, share and customers.' : null,
    has.projects ? `Project demand = Projects Today TMT expected ${windowLbl}.` + (has.coverage ? ' "With BE accounts" = the promoter or contractor is already a BE account (Project Gaps match).' : '') : null,
    ...(data.notes || [])
  ].filter(Boolean).map(t => { const p = document.createElement('p'); p.textContent = t; return p; }));

  // ---------- controls ----------
  const zonesEl = document.getElementById('zones');
  ['All', ...regions].forEach(z => {
    const b = document.createElement('button'); b.className = 'ds-chip'; b.textContent = z === 'All' ? 'All India' : z; b.dataset.z = z;
    b.onclick = () => { S.sel = null; S.region = z; render(); }; zonesEl.appendChild(b);
  });
  const stateEl = document.getElementById('state');
  stateEl.onchange = () => { const u = byCode.get(stateEl.value); S.sel = u || null; if (u && !inScope(u)) S.region = 'All'; render(); };
  const assocEl = document.getElementById('assoc');
  if (sales && has.assocs) {
    const opts = [['-1', 'All associates'], ...sales.assocs.map((a, i) => [String(i), a]).sort((x, y) => x[1].localeCompare(y[1]))];
    opts.forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; assocEl.appendChild(o); });
    assocEl.onchange = () => { S.assoc = Number(assocEl.value); buildSales(); render(); };
  } else document.getElementById('assoc-ctl').style.display = 'none';
  const fyEl = document.getElementById('fy');
  fys.forEach(f => { const o = document.createElement('option'); o.value = f; o.textContent = fyLabel(f); fyEl.appendChild(o); });
  fyEl.value = S.fy; fyEl.onchange = () => { S.fy = fyEl.value; render(); };
  const metricEl = document.getElementById('metric');
  Object.entries(METRICS).forEach(([k, m]) => { const o = document.createElement('option'); o.value = k; o.textContent = m.label; metricEl.appendChild(o); });
  metricEl.value = S.metric; metricEl.onchange = () => { S.metric = metricEl.value; render(); };
  function syncControls() {
    zonesEl.querySelectorAll('.ds-chip').forEach(b => b.classList.toggle('active', b.dataset.z === S.region));
    stateEl.replaceChildren();
    const all = document.createElement('option'); all.value = ''; all.textContent = S.region === 'All' ? 'All states' : `All ${S.region} states`; stateEl.appendChild(all);
    scoped().slice().sort((a, b) => a.name.localeCompare(b.name)).forEach(u => { const o = document.createElement('option'); o.value = u.code; o.textContent = u.name; stateEl.appendChild(o); });
    stateEl.value = S.sel ? S.sel.code : '';
  }
  const select = u => { if (!inScope(u)) S.region = 'All'; S.sel = u; render(); };

  // ---------- map ----------
  const W = 800, H = 860;
  const svg = d3.select('#map').attr('viewBox', `0 0 ${W} ${H}`);
  const g = svg.append('g');
  const tip = document.getElementById('tip'), card = document.getElementById('mapcard');
  const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  function render() {
    syncControls();
    const sc = scoped();
    const fit = sc.filter(u => u.feature).map(u => u.feature);
    const proj = d3.geoMercator().fitExtent([[12, 12], [W - 12, H - 12]], { type: 'FeatureCollection', features: fit.length ? fit : units.filter(u => u.feature).map(u => u.feature) });
    const path = d3.geoPath(proj);
    const m = METRICS[S.metric];
    const nz = sc.map(u => m.get(vals(u))).filter(v => v != null && v !== 0 && Number.isFinite(v));
    const bins = Math.min(5, new Set(nz).size);
    const interp = d3.interpolateRgb(cssVar('--ramp-lo'), cssVar('--ramp-hi'));   // light = low (bad) → dark = high (good)
    const scale = d3.scaleQuantile().domain(nz.length ? nz : [1]).range(bins >= 2 ? d3.quantize(interp, bins) : [cssVar('--ramp-hi')]);
    const colour = u => { const v = m.get(vals(u)); return v == null || v === 0 ? cssVar('--map-zero') : scale(v); };

    const feats = [...others, ...units.filter(u => u.feature).map(u => u.feature)];
    g.selectAll('path').data(feats, f => f.properties.key).join('path')
      .attr('d', path)
      .attr('fill', f => (f.properties.unit ? colour(f.properties.unit) : cssVar('--map-dim')))
      .attr('class', f => { const u = f.properties.unit; if (!u) return 'nodata'; return (inScope(u) ? '' : 'dim') + (S.sel === u ? ' sel' : ''); })
      .on('mousemove', (e, f) => showTip(e, f))
      .on('mouseleave', hideTip)
      .on('click', (e, f) => { const u = f.properties.unit; if (!u || !inScope(u)) return; S.sel = S.sel === u ? null : u; hideTip(); render(); });
    g.selectAll('path.sel').raise();
    drawLegend(scale, m, sc.some(u => { const v = m.get(vals(u)); return v == null || v === 0; }), nz.length > 0);
    drawCrumbs(); drawPanel();
  }

  function showTip(e, f) {
    const u = f.properties.unit, r = card.getBoundingClientRect();
    tip.replaceChildren();
    if (u && !inScope(u)) return hideTip();
    const h = document.createElement('h4'); h.textContent = u ? u.name : f.properties.name; tip.appendChild(h);
    const z = document.createElement('div'); z.className = 'tz';
    z.textContent = u ? `${u.region} region · ${fyShort(S.fy)}` + (assocName() ? ` · ${assocName()}` : '') : 'Not in the data sheet';
    tip.appendChild(z);
    if (u) {
      const d = vals(u);
      const rows = [['Market potential', mn(d.potential) + ' Mn MT'], ['JSW One volume', num(d.jsw) + ' MT'], ['Market share', pct(d.share)]];
      if (sales) rows.push(['Active customers', num(d.customers || 0)]);
      if (has.projects) rows.push(['Upcoming projects', num(d.count)]);
      rows.push(['Project TMT demand', tons(d.pipe)]);
      if (d.coveredPct != null) rows.push(['…with BE accounts', pct(d.coveredPct, 0)]);
      rows.forEach(([k, v]) => { const row = document.createElement('div'); row.className = 'row'; const a = document.createElement('span'); a.textContent = k; const b = document.createElement('span'); b.textContent = v; row.append(a, b); tip.appendChild(row); });
    }
    let x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
    const tw = tip.offsetWidth || 230, th = tip.offsetHeight || 190;
    if (x + tw > r.width - 6) x = e.clientX - r.left - tw - 14; if (x < 6) x = 6;
    if (y + th > r.height - 6) y = r.height - th - 6; if (y < 6) y = 6;
    tip.style.left = x + 'px'; tip.style.top = y + 'px'; tip.style.opacity = 1;
  }
  function hideTip() { tip.style.opacity = 0; }

  function drawLegend(scale, m, hasZero, hasValues) {
    const el = document.getElementById('legend'); el.replaceChildren();
    const lab = document.createElement('span'); lab.textContent = m.label + (m.fy ? ' · ' + fyShort(S.fy) : '') + (m.sales && assocName() ? ' · ' + assocName() : '') + ':'; lab.style.fontWeight = '700'; el.appendChild(lab);
    const sw = (c, t) => { const s = document.createElement('span'); s.className = 'sw'; const i = document.createElement('i'); i.style.background = c; const x = document.createElement('span'); x.textContent = t; s.append(i, x); el.appendChild(s); };
    if (hasZero) sw(cssVar('--map-zero'), 'None');
    const q = scale.quantiles(), r = scale.range();
    if (!hasValues) { /* nothing coloured */ }
    else if (r.length === 1) sw(r[0], 'Has value');
    else r.forEach((c, i) => sw(c, i === 0 ? '< ' + m.fmt(q[0]) : i === r.length - 1 ? '≥ ' + m.fmt(q[i - 1]) : m.fmt(q[i - 1]) + ' – ' + m.fmt(q[i])));
    if (S.region === 'All' && others.length) sw(cssVar('--map-dim'), 'Not in sheet');
    const hint = document.createElement('span'); hint.className = 'hint'; hint.textContent = 'Darker = better'; el.appendChild(hint);
  }

  function drawCrumbs() {
    const el = document.getElementById('crumbs'); el.replaceChildren();
    const add = (txt, fn) => {
      if (el.children.length) { const s = document.createElement('span'); s.className = 'sep'; s.textContent = '›'; el.appendChild(s); }
      if (fn) { const b = document.createElement('button'); b.textContent = txt; b.onclick = fn; el.appendChild(b); }
      else { const s = document.createElement('span'); s.className = 'cur'; s.textContent = txt; el.appendChild(s); }
    };
    const region = S.sel ? S.sel.region : S.region;
    add('All India', S.region === 'All' && !S.sel ? null : () => { S.sel = null; S.region = 'All'; render(); });
    if (region !== 'All') add(region + ' region', S.sel ? () => { S.sel = null; S.region = region; render(); } : null);
    if (S.sel) add(S.sel.name);
    const h = document.createElement('span'); h.className = 'hint'; h.textContent = S.sel ? 'Click the state again to clear' : 'Click a state for details'; el.appendChild(h);
  }

  // ---------- DOM helpers ----------
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const table = (heads, rows, cls) => {
    const wrap = el('div', 'tbl-wrap'), t = el('table', cls), thead = el('thead'), hr = el('tr');
    heads.forEach(([x, c]) => hr.appendChild(el('th', c, x))); thead.appendChild(hr); t.appendChild(thead);
    const tb = el('tbody'); rows.forEach(r => tb.appendChild(r)); t.appendChild(tb); wrap.appendChild(t); return wrap;
  };
  const moreBtn = (txt, fn) => { const b = el('button', 'ds-btn ds-btn-ghost more', txt); b.onclick = fn; return b; };

  // ---------- side panel ----------
  function drawPanel() {
    const P = document.getElementById('panel'); P.replaceChildren();
    const u = S.sel, list = listNow(), d = totals(list);
    const head = el('div');
    head.appendChild(el('h2', null, scopeName()));
    head.appendChild(el('div', 'sub', (u ? `${u.region} region · ` : 'Total for current view · ') + fyLabel(S.fy) + (assocName() ? ` · Associate: ${assocName()}` : '') + (u && u.mapStates.length > 1 ? ` · covers ${u.mapStates.join(' + ')}` : '')));
    P.appendChild(head);

    const k = el('div', 'kpis');
    const kp = (lab, val, sub, onClick) => {
      const b = el(onClick ? 'button' : 'div', 'kpi' + (onClick ? ' clickable' : ''));
      b.append(el('div', 'k', lab), el('div', 'v', val)); if (sub) b.appendChild(el('div', 's', sub));
      if (onClick) { b.onclick = onClick; b.appendChild(el('div', 'go', 'View list ›')); }
      k.appendChild(b);
    };
    const m = monthsIn(S.fy);
    kp('Market potential', mn(d.potential) + ' Mn MT', S.fy);
    kp('JSW One volume', num(d.jsw) + ' MT', m < 12 ? `YTD, ${m} months` : S.fy);
    kp('Market share', pct(d.share), 'Volume ÷ potential');
    if (sales) kp('Active customers', num(d.customers || 0), d.newCustomers != null ? `${num(d.newCustomers)} new this year` : 'TMT buyers', () => openCustomers());
    if (has.projects) kp('Upcoming projects', num(d.count), windowLbl, () => openProjects());
    kp('Project TMT demand', tons(d.pipe), d.coveredPct != null ? `${pct(d.coveredPct, 0)} with BE accounts` : windowLbl, has.projects ? () => openProjects() : null);
    P.appendChild(k);

    const tabs = [['perf', 'Performance'], ...(sales ? [['cust', 'Customers']] : []), ...(has.projects ? [['proj', 'Projects']] : []), ...(has.coverage ? [['pros', 'Prospects']] : [])];
    if (!tabs.some(t => t[0] === S.tab)) S.tab = 'perf';
    const bar = el('div', 'tabs'); bar.setAttribute('role', 'tablist');
    tabs.forEach(([id, name]) => { const b = el('button', 'tab' + (S.tab === id ? ' active' : ''), name); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', S.tab === id); b.onclick = () => { S.tab = id; drawPanel(); }; bar.appendChild(b); });
    if (tabs.length > 1) P.appendChild(bar);
    const body = el('div', 'tabbody');
    if (S.tab === 'perf') { const c = salesChart(list); if (c) body.appendChild(c); body.appendChild(u ? fyTable(u) : rankTable()); }
    else if (S.tab === 'cust') body.appendChild(customerTop(list));
    else if (S.tab === 'proj') { const c = pipeChart(list); if (c) body.appendChild(c); body.appendChild(typeMix(list)); body.appendChild(projectTop(list)); }
    else body.appendChild(prospectTable(list, d));
    P.appendChild(body);
    P.appendChild(askBox(scopeName()));
  }

  function rankTable() {
    const mt = METRICS[S.metric];
    const sec = el('div'); sec.appendChild(el('div', 'sec', `States ranked by ${mt.label.charAt(0).toLowerCase() + mt.label.slice(1)}`));
    const extra = !['potential', 'jsw', 'share', 'customers'].includes(S.metric);
    const heads = [['State', ''], ['Potential', 'num'], ['JSW One', 'num'], ['Share', 'num']];
    if (sales) heads.push(['Cust.', 'num']);
    if (extra) heads.push([{ count: 'Projects', pipe: 'Demand', coverage: 'With BE' }[S.metric], 'num']);
    const rows = scoped().map(u => ({ u, d: vals(u) })).sort((a, b) => (mt.get(b.d) ?? -Infinity) - (mt.get(a.d) ?? -Infinity)).slice(0, 12).map(({ u, d }) => {
      const tr = el('tr', 'click');
      tr.append(el('td', null, u.name), el('td', 'num', mn(d.potential)), el('td', 'num', num(d.jsw)), el('td', 'num', pct(d.share)));
      if (sales) tr.appendChild(el('td', 'num', num(d.customers || 0)));
      if (extra) tr.appendChild(el('td', 'num', mt.get(d) == null ? '—' : mt.fmt(mt.get(d))));
      tr.onclick = () => select(u); return tr;
    });
    sec.appendChild(table(heads, rows));
    sec.appendChild(el('div', 'foot', 'Potential in Mn MT · JSW One in MT · click a row to open the state'));
    return sec;
  }

  function fyTable(u) {
    const sec = el('div'); sec.appendChild(el('div', 'sec', 'Year by year'));
    const heads = [['Year', ''], ['Potential', 'num'], ['JSW One (MT)', 'num'], ['Share', 'num']];
    if (sales) heads.push(['Customers', 'num']);
    const rows = fys.map(f => {
      const d = totals([u], f); const tr = el('tr', f === S.fy ? 'cur' : null);
      tr.append(el('td', null, fyShort(f)), el('td', 'num', mn(d.potential)), el('td', 'num', num(d.jsw)), el('td', 'num', pct(d.share)));
      if (sales) tr.appendChild(el('td', 'num', num(d.customers || 0)));
      return tr;
    });
    sec.appendChild(table(heads, rows));
    return sec;
  }

  function bars(title, pts, aria, foot, labelEvery) {
    if (!pts.length || !pts.some(p => p.v)) return null;
    const box = el('div'); box.appendChild(el('div', 'sec', title));
    const CW = 380, CH = 150, ml = 36, mr = 4, mt = 8, mb = 20;
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    node.setAttribute('viewBox', `0 0 ${CW} ${CH}`); node.setAttribute('class', 'spark'); node.setAttribute('role', 'img'); node.setAttribute('aria-label', aria);
    const s = d3.select(node);
    const x = d3.scaleBand().domain(pts.map(p => p.label)).range([ml, CW - mr]).padding(0.18);
    const y = d3.scaleLinear().domain([0, d3.max(pts, p => p.v || 0) || 1]).nice().range([CH - mb, mt]);
    s.append('g').attr('class', 'ax').attr('transform', `translate(${ml},0)`).call(d3.axisLeft(y).ticks(4).tickSize(-(CW - ml - mr)).tickFormat(d3.format('~s')));
    s.append('g').selectAll('rect').data(pts).join('rect')
      .attr('x', p => x(p.label)).attr('width', x.bandwidth()).attr('y', p => y(p.v || 0)).attr('height', p => y(0) - y(p.v || 0)).attr('rx', 1.5)
      .attr('class', p => (p.hi ? 'cur' : 'old'))
      .append('title').text(p => `${p.label}: ${num(p.v || 0)} MT`);
    pts.forEach((p, i) => { if (labelEvery(p, i)) s.append('text').attr('class', 'axl').attr('x', x(p.label)).attr('y', CH - 5).text(p.label); });
    box.appendChild(node);
    if (foot) box.appendChild(el('div', 'foot', foot));
    return box;
  }

  function salesChart(list) {
    let series, months, fyOf, note = '';
    if (SA) { months = sales.months; fyOf = sales.fyOf; series = new Array(months.length).fill(0); list.forEach(u => SA.monthly[u.idx].forEach((v, i) => (series[i] += v))); }
    else if (data.monthly) {
      months = data.monthly.months; fyOf = data.monthly.fyOf;
      series = S.sel ? data.monthly.rows?.[S.sel.region] : S.region === 'All' ? data.monthly.total : data.monthly.rows?.[S.region];
      note = S.sel ? 'Monthly figures are by region in this sheet. ' : '';
    }
    if (!series) return null;
    let last = series.length - 1; while (last >= 0 && !series[last]) last--;
    const pts = months.slice(0, last + 1).map((mo, i) => ({ label: mo, v: series[i], hi: fyOf[i] === S.fy }));
    return bars(`JSW One TMT sold per month (MT)${assocName() ? ' · ' + assocName() : ''}`, pts, 'Monthly JSW One volume', note + `Dark bars = ${S.fy}. Hover a bar for its value.`, p => /^Apr/.test(p.label));
  }

  function pipeChart(list) {
    if (!projects) return null;
    const series = new Array(projects.months.length).fill(0);
    list.forEach(u => (projects.units[u.code] || []).forEach((v, i) => (series[i] += v)));
    return bars(`Project TMT demand per month (MT) · ${windowLbl}`, projects.months.map((mo, i) => ({ label: mo, v: series[i], hi: true })), 'Monthly project TMT demand', 'From Projects Today; demand spread by construction phase.', (p, i) => i % 3 === 0);
  }

  function typeMix(list) {
    const sec = el('div'); sec.appendChild(el('div', 'sec', 'What is being built'));
    const total = list.reduce((a, x) => a + (x.pipe?.vol || 0), 0);
    const by = {}; list.forEach(x => (x.pipe?.byBucket || []).forEach(([b, v]) => (by[b] = (by[b] || 0) + v)));
    const rows = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (!rows.length || !total) { sec.appendChild(el('div', 'note', 'No project demand in this area.')); return sec; }
    rows.forEach(([b, v]) => {
      const r = el('div', 'mix'); const lab = el('div', 'mix-l'); lab.append(el('span', null, b), el('span', 'mix-v', `${pct(v / total * 100, 0)} · ${tons(v)}`));
      const track = el('div', 'mix-t'); const fill = el('div', 'mix-f'); fill.style.width = Math.max(2, v / total * 100) + '%'; track.appendChild(fill);
      r.append(lab, track); sec.appendChild(r);
    });
    return sec;
  }

  // ---------- customers ----------
  function customerRows(list, fy = S.fy) {
    if (!sales) return [];
    const ids = new Set(list.map(u => u.idx));
    const agg = new Map();
    for (const [ci, ai, ui, mi, q] of sales.facts) {
      if (!ids.has(ui) || sales.fyOf[mi] !== fy || (S.assoc >= 0 && ai !== S.assoc)) continue;
      const r = agg.get(ci) || { ci, vol: 0, last: -1, assocs: new Set(), states: new Set() };
      r.vol += q; r.last = Math.max(r.last, mi); r.assocs.add(sales.assocs[ai]); r.states.add(units[ui].name);
      agg.set(ci, r);
    }
    return [...agg.values()].sort((a, b) => b.vol - a.vol).map(r => {
      const c = sales.customers[r.ci];
      return { name: c.n, gst: c.g, state: [...r.states].join(', '), district: c.dist, segment: c.seg, associate: [...r.assocs].join(', '), vol: r.vol, last: sales.months[r.last], isNew: isNew(r.ci, fy) };
    });
  }
  function customerTop(list) {
    const rows = customerRows(list);
    const sec = el('div'); sec.appendChild(el('div', 'sec', `Top customers · ${fyShort(S.fy)}`));
    if (!rows.length) { sec.appendChild(el('div', 'note', 'No TMT sales here for this year' + (assocName() ? ' and associate.' : '.'))); return sec; }
    sec.appendChild(table([['Customer', ''], ['TMT (MT)', 'num']], rows.slice(0, 10).map(r => {
      const tr = el('tr'); const td = el('td'); const nm = el('div', 'p-name', r.name); if (r.isNew) nm.appendChild(el('span', 'tag green mini', 'New')); td.appendChild(nm);
      td.appendChild(el('div', 'p-sub', [r.state, r.district, r.segment, r.associate].filter(Boolean).join(' · ')));
      tr.append(td, el('td', 'num', num(r.vol))); return tr;
    }), 'list'));
    sec.appendChild(moreBtn(`View all ${rows.length} customers ›`, () => openCustomers()));
    return sec;
  }
  function openCustomers() {
    const rows = customerRows(listNow());
    openList({
      title: `Customers · ${scopeName()} · ${fyShort(S.fy)}` + (assocName() ? ` · ${assocName()}` : ''),
      rows, file: `customers_${scopeName()}_${S.fy}`,
      cols: [
        { h: 'Customer', get: r => r.name, main: true, badge: r => (r.isNew ? 'New' : '') },
        { h: 'GST', get: r => r.gst },
        { h: 'State', get: r => r.state },
        { h: 'District', get: r => r.district },
        { h: 'Segment', get: r => r.segment },
        { h: 'Associate', get: r => r.associate },
        { h: 'TMT (MT)', get: r => Math.round(r.vol), num: true, fmt: num },
        { h: 'Last invoice', get: r => r.last }
      ]
    });
  }

  // ---------- projects ----------
  const projectsIn = list => { if (!projects) return []; const codes = new Set(list.map(u => u.code)); return projects.list.filter(p => codes.has(p.code)); };
  const covered = p => p.pm || p.cm;
  function projectTop(list) {
    const rows = projectsIn(list);
    const sec = el('div'); sec.appendChild(el('div', 'sec', 'Biggest upcoming projects'));
    if (!rows.length) { sec.appendChild(el('div', 'note', 'No projects with TMT demand in this window.')); return sec; }
    sec.appendChild(table([['Project', ''], ['TMT', 'num'], ['BE', 'num']], rows.slice(0, 8).map(p => {
      const tr = el('tr'); const td = el('td'); td.appendChild(el('div', 'p-name', p.name));
      td.appendChild(el('div', 'p-sub', [p.promoter, p.contractor && `contractor ${p.contractor}`].filter(Boolean).join(' · ')));
      td.appendChild(el('div', 'p-sub', [S.sel ? p.district : byCode.get(p.code)?.name, p.industry, p.stage, p.ends && `ends ${p.ends}`].filter(Boolean).join(' · ')));
      const be = el('td', 'num'); be.appendChild(el('span', 'tag ' + (covered(p) ? 'green' : 'amber'), covered(p) ? 'Yes' : 'No'));
      tr.append(td, el('td', 'num', tons(p.vol)), be); return tr;
    }), 'list'));
    sec.appendChild(moreBtn(`View all ${rows.length} projects ›`, () => openProjects()));
    return sec;
  }
  function openProjects(company) {
    let rows = projectsIn(listNow());
    if (company) rows = rows.filter(p => p.promoter === company || p.contractor === company);
    openList({
      title: (company ? `Projects of ${company} · ` : 'Projects · ') + scopeName() + ` · TMT ${windowLbl}`,
      rows, file: `projects_${company || scopeName()}`,
      cols: [
        { h: 'Project', get: r => r.name, main: true, badge: r => r.priority || '' },
        { h: 'State', get: r => byCode.get(r.code)?.name || r.code },
        { h: 'District', get: r => r.district },
        { h: 'Promoter', get: r => r.promoter },
        { h: 'Ownership', get: r => r.own },
        { h: 'Contractor', get: r => r.contractor },
        { h: 'Industry', get: r => r.industry },
        { h: 'Stage', get: r => r.stage },
        { h: 'Ends', get: r => r.ends },
        { h: 'Cost (Rs Cr)', get: r => r.cost, num: true, fmt: num },
        { h: 'TMT (MT)', get: r => r.vol, num: true, fmt: num },
        ...(has.coverage ? [{ h: 'In BE', get: r => (covered(r) ? 'Yes' : 'No') }] : [])
      ]
    });
  }
  function prospectTable(list, d) {
    const sec = el('div');
    sec.appendChild(el('div', 'sec', 'Companies not yet in BE'));
    if (d.pipe > 0) {
      const r = el('div', 'mix'); const lab = el('div', 'mix-l'); lab.append(el('span', null, 'Project demand with BE accounts'), el('span', 'mix-v', `${pct(d.coveredPct, 0)} · ${tons(d.covered)} of ${tons(d.pipe)}`));
      const track = el('div', 'mix-t'); const fill = el('div', 'mix-f'); fill.style.width = Math.max(1, d.coveredPct || 0) + '%'; track.appendChild(fill); r.append(lab, track); sec.appendChild(r);
    }
    const co = new Map();
    projectsIn(list).filter(p => !covered(p)).forEach(p => {
      [['Promoter', p.promoter, p.pm], ['Contractor', p.contractor, p.cm]].forEach(([role, name, m]) => {
        if (!name || m) return;
        const e = co.get(name) || { name, vol: 0, n: 0, roles: new Set(), own: role === 'Promoter' ? p.own : '' };
        e.vol += p.vol; e.n++; e.roles.add(role); co.set(name, e);
      });
    });
    const rows = [...co.values()].sort((a, b) => b.vol - a.vol);
    if (!rows.length) { sec.appendChild(el('div', 'note', 'No uncovered project demand here.')); return sec; }
    sec.appendChild(table([['Company', ''], ['Projects', 'num'], ['TMT', 'num']], rows.slice(0, 12).map(p => {
      const tr = el('tr', 'click'); const td = el('td'); td.appendChild(el('div', 'p-name', p.name)); td.appendChild(el('div', 'p-sub', [[...p.roles].join(' & '), p.own].filter(Boolean).join(' · ')));
      tr.append(td, el('td', 'num', num(p.n)), el('td', 'num', tons(p.vol))); tr.onclick = () => openProjects(p.name); return tr;
    }), 'list'));
    sec.appendChild(el('div', 'foot', `${rows.length} companies · TMT demand ${windowLbl} on projects where neither promoter nor contractor is in BE. Click a company to see its projects.`));
    return sec;
  }

  // ---------- list pop-up (search + download) ----------
  let modal = null;
  function closeList() { if (modal) { modal.remove(); modal = null; document.removeEventListener('keydown', onKey); } }
  function onKey(e) { if (e.key === 'Escape') closeList(); }
  function openList({ title, rows, cols, file }) {
    closeList();
    modal = el('div', 'modal-back'); modal.onclick = e => { if (e.target === modal) closeList(); };
    const box = el('div', 'modal'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', title);
    const head = el('div', 'modal-h');
    const h = el('h3', null, title); const count = el('div', 'sub');
    const search = el('input'); search.type = 'search'; search.placeholder = 'Search names, GST, district…'; search.setAttribute('aria-label', 'Search list');
    const dl = el('button', 'ds-btn ds-btn-ghost', 'Download CSV'); const x = el('button', 'ds-btn ds-btn-ghost', 'Close');
    const tools = el('div', 'modal-tools'); tools.append(search, dl, x);
    const titleBox = el('div'); titleBox.append(h, count);
    head.append(titleBox, tools);
    const body = el('div', 'modal-b');
    box.append(head, body); modal.appendChild(box); document.body.appendChild(modal);
    const LIMIT = 300;
    let shown = rows;
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      shown = q ? rows.filter(r => cols.some(c => String(c.get(r) ?? '').toLowerCase().includes(q))) : rows;
      count.textContent = `${num(shown.length)} of ${num(rows.length)}` + (shown.length > LIMIT ? ` · showing first ${LIMIT}, search to narrow down` : '');
      const trs = shown.slice(0, LIMIT).map(r => {
        const tr = el('tr');
        cols.forEach(c => { const v = c.get(r); const td = el('td', (c.num ? 'num' : '') + (c.main ? ' main' : ''), v == null || v === '' ? '—' : c.fmt ? c.fmt(v) : String(v)); const b = c.badge?.(r); if (b) td.appendChild(el('span', 'tag mini ' + (b === 'New' ? 'green' : 'blue'), b)); tr.appendChild(td); });
        return tr;
      });
      body.replaceChildren(table(cols.map(c => [c.h, c.num ? 'num' : '']), trs, 'full'));
    };
    search.oninput = draw; x.onclick = closeList;
    dl.onclick = () => {
      const esc = v => { let s = v == null ? '' : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
      const csv = [cols.map(c => esc(c.h)).join(','), ...shown.map(r => cols.map(c => esc(c.get(r))).join(','))].join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
      a.download = file.replace(/[^\w-]+/g, '_') + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    document.addEventListener('keydown', onKey);
    draw(); search.focus();
  }

  // ---------- Ask Claude ----------
  let ctl = null;
  function contextText() {
    const L = [];
    const list = listNow();
    L.push(`Current view: ${scopeName()}. Year: ${fyLabel(S.fy)}.` + (assocName() ? ` Associate filter: ${assocName()} (JSW One volume, share and customers are only this associate's).` : ''));
    L.push('Units: market potential in million tonnes (Mn MT); JSW One volume and project demand in tonnes (MT). Share % = JSW One MT ÷ (potential × 1,000,000' + (ytd ? `, pro-rated to ${ytd.months}/12 for ${ytd.fy}` : '') + ').');
    L.push(`Project demand = Projects Today TMT expected ${windowLbl}; with BE = promoter or contractor already a BE account.`);
    L.push('Columns: state,region,' + fys.map(f => `potential_${f}`).join(',') + ',' + fys.map(f => `jsw_mt_${f}`).join(',') + (sales ? ',' + fys.map(f => `customers_${f}`).join(',') : '') + ',projects,project_demand_mt,project_demand_with_be_mt');
    units.filter(u => (S.sel ? u.region === S.sel.region : inScope(u))).forEach(u => L.push([u.name, u.region, ...fys.map(f => u.potential[f] ?? 0), ...fys.map(f => Math.round(jswOf(u, f))), ...(sales ? fys.map(f => totals([u], f).customers || 0) : []), u.pipe?.count ?? 0, Math.round(u.pipe?.vol || 0), Math.round(u.pipe?.covered || 0)].join(',')));
    const cr = customerRows(list).slice(0, 25);
    if (cr.length) L.push('Top customers this year (name, state, associate, MT): ' + cr.map(r => `${r.name} (${r.state}, ${r.associate}, ${Math.round(r.vol)})`).join('; '));
    const pr = projectsIn(list).slice(0, 25);
    if (pr.length) L.push('Biggest projects (name, state, promoter, contractor, industry, TMT MT, in BE): ' + pr.map(p => `${p.name} (${p.code}, ${p.promoter}, ${p.contractor || '-'}, ${p.industry}, ${p.vol}, ${covered(p) ? 'yes' : 'no'})`).join('; '));
    return L.join('\n').slice(0, 19000);
  }
  function askBox(name) {
    const box = el('div', 'ask'); box.appendChild(el('div', 'sec', 'Ask Claude about ' + name));
    if (!askEnabled) { box.appendChild(el('div', 'note', 'Ask Claude will appear here once an Anthropic API key is added in Vercel settings.')); return box; }
    const ta = el('textarea'); ta.placeholder = 'Ask anything about this view'; ta.setAttribute('aria-label', 'Your question for Claude');
    const row = el('div', 'ask-row'); const ask = el('button', 'ds-btn ds-btn-primary', 'Ask Claude'); const stop = el('button', 'ds-btn ds-btn-ghost', 'Stop'); stop.disabled = true;
    const err = el('div', 'err'); const out = el('div', 'answer');
    row.append(ask, stop); box.append(ta, row, err, out);
    async function go() {
      err.textContent = ''; const q = ta.value.trim(); if (!q) { err.textContent = 'Type a question first'; return; }
      ctl?.abort(); ctl = new AbortController(); ask.disabled = true; stop.disabled = false; out.style.display = 'block'; out.textContent = 'Thinking…';
      try {
        const r = await fetch('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q, context: contextText() }), signal: ctl.signal });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { out.style.display = 'none'; err.textContent = r.status === 429 ? 'Too many questions at once. Try again in a minute.' : (j.error || 'Claude couldn’t answer right now.'); }
        else out.textContent = j.answer || 'No answer received.';
      } catch (e) { if (e.name !== 'AbortError') { out.style.display = 'none'; err.textContent = 'Claude couldn’t answer right now.'; } }
      finally { ask.disabled = false; stop.disabled = true; }
    }
    ask.onclick = go; stop.onclick = () => ctl?.abort(); ta.addEventListener('input', () => (err.textContent = ''));
    return box;
  }

  const mq = window.matchMedia('(prefers-color-scheme: dark)'); mq.addEventListener('change', render);
  render();
  return () => { mq.removeEventListener('change', render); closeList(); svg.selectAll('*').remove(); zonesEl.replaceChildren(); stateEl.replaceChildren(); assocEl.replaceChildren(); fyEl.replaceChildren(); metricEl.replaceChildren(); ctl?.abort(); };
}
