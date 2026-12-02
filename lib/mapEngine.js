// India map for the AOP sheet: one shape per AOP state (APTS = Andhra Pradesh + Telangana merged).
export function mountMap({ d3, topojson, topo, data, askEnabled }) {
  // "Market Potential (M.T)" and project volume in the sheet are in million tonnes;
  // JSW One volume is in tonnes. Change this if the sheet's units change.
  const POTENTIAL_TONNES = 1e6;

  const fys = data.fys || [];
  const ytd = data.ytd || null;
  const monthly = data.monthly || null;
  const projLabel = data.labels?.projects || 'Upcoming projects';
  const source = data.source || {};
  const warnings = [...(data.warnings || [])];

  // ---- match sheet state names to map boundaries ----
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
  const units = (data.units || []).map(u => {
    const gs = [];
    (u.states.length ? u.states : [u.name]).forEach(s => {
      const g = findGeom(s);
      if (!g) warnings.push(`"${s}" (${u.code}) is not on the map – check the spelling in the sheet.`);
      else if (!used.has(g)) { used.add(g); gs.push(g); }
    });
    const unit = { ...u, mapStates: gs.map(g => g.properties.st_nm) };
    unit.feature = gs.length ? { type: 'Feature', properties: { key: 'u:' + u.code, unit }, geometry: topojson.merge(topo, gs) } : null;
    return unit;
  });
  const others = geoms.filter(g => !used.has(g)).map(g => { const f = topojson.feature(topo, g); f.properties = { key: 's:' + g.properties.st_nm, name: g.properties.st_nm, unit: null }; return f; });
  const regions = data.regions?.length ? data.regions : [...new Set(units.map(u => u.region))];

  // ---- numbers ----
  const S = { region: 'All', fy: fys[fys.length - 1], metric: 'potential', sel: null };
  const monthsIn = fy => (ytd && ytd.fy === fy ? ytd.months : 12);
  const fyLabel = fy => (ytd && ytd.fy === fy ? `${fy} (YTD to ${ytd.through})` : fy);
  function totals(list, fy = S.fy) {
    const i = fys.indexOf(fy), prevFy = i > 0 ? fys[i - 1] : null;
    let potential = 0, jsw = 0, prev = 0, projVol = 0, projCount = 0;
    list.forEach(u => { potential += u.potential[fy] || 0; jsw += u.jsw[fy] || 0; if (prevFy) prev += u.jsw[prevFy] || 0; projVol += u.projects.volume; projCount += u.projects.count; });
    const m = monthsIn(fy);
    const potT = potential * POTENTIAL_TONNES * m / 12;          // potential for the months covered
    const share = potT > 0 ? jsw / potT * 100 : 0;
    const growth = prevFy && prev > 0 ? ((jsw * 12 / m) / prev - 1) * 100 : null;  // run-rate vs last FY
    return { potential, jsw, share, growth, projVol, projCount, prevFy };
  }
  const vals = u => totals([u]);

  const nf = new Intl.NumberFormat('en-IN');
  const num = v => nf.format(Math.round(v));
  const mn = v => (v === 0 ? '0' : v < 0.01 ? '<0.01' : v.toFixed(v < 1 ? 3 : 2));
  const pct = (v, d = 2) => (v == null ? '—' : (v > 0 && v < 0.01 ? '<0.01' : v.toFixed(d)) + '%');
  const sgn = v => (v == null ? '—' : (v > 0 ? '+' : '') + v.toFixed(0) + '%');
  const METRICS = {
    potential: { label: 'Market potential (Mn MT)', fy: true, get: d => d.potential, fmt: mn },
    jsw: { label: 'JSW One volume (MT)', fy: true, get: d => d.jsw, fmt: num },
    share: { label: 'JSW One share of market', fy: true, get: d => d.share, fmt: v => pct(v) },
    growth: { label: 'JSW One growth vs previous FY', fy: true, get: d => d.growth, fmt: sgn },
    projVol: { label: 'Upcoming projects (Mn MT)', fy: false, get: d => d.projVol, fmt: mn },
    projCount: { label: 'Upcoming projects (count)', fy: false, get: d => d.projCount, fmt: num }
  };

  // ---- banner ----
  const bannerEl = document.getElementById('banner');
  const when = source.modified ? new Date(source.modified).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : null;
  const srcTxt = source.from === 'onedrive' ? `OneDrive · ${source.name}` : `GitHub copy · ${source.name}`;
  bannerEl.textContent = [`Data: ${srcTxt}${when ? ' · last changed ' + when : ''}.`, source.warning, ...warnings].filter(Boolean).join('  ');
  bannerEl.className = 'banner ' + (source.warning || warnings.length ? 'warn' : 'info');

  // ---- controls ----
  const zonesEl = document.getElementById('zones');
  ['All', ...regions].forEach(z => {
    const b = document.createElement('button'); b.className = 'ds-chip'; b.textContent = z === 'All' ? 'All India' : z; b.dataset.z = z;
    b.onclick = () => setRegion(z); zonesEl.appendChild(b);
  });
  const fyEl = document.getElementById('fy');
  fys.forEach(f => { const o = document.createElement('option'); o.value = f; o.textContent = fyLabel(f); fyEl.appendChild(o); });
  fyEl.value = S.fy; fyEl.onchange = () => { S.fy = fyEl.value; render(); };
  const metricEl = document.getElementById('metric');
  Object.entries(METRICS).forEach(([k, m]) => { const o = document.createElement('option'); o.value = k; o.textContent = m.label; metricEl.appendChild(o); });
  metricEl.value = S.metric; metricEl.onchange = () => { S.metric = metricEl.value; render(); };
  function setRegion(z) { S.region = z; if (S.sel && !inScope(S.sel)) S.sel = null; syncChips(); render(); }
  function syncChips() { zonesEl.querySelectorAll('.ds-chip').forEach(b => b.classList.toggle('active', b.dataset.z === S.region)); }
  syncChips();

  // ---- map ----
  const W = 800, H = 860;
  const svg = d3.select('#map').attr('viewBox', `0 0 ${W} ${H}`);
  const g = svg.append('g');
  const tip = document.getElementById('tip'), card = document.getElementById('mapcard');
  const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const inScope = u => S.region === 'All' || u.region === S.region;
  const scoped = () => units.filter(inScope);
  const scopeName = () => (S.region === 'All' ? 'All India' : S.region + ' region');

  function render() {
    const sc = scoped();
    const fit = sc.filter(u => u.feature).map(u => u.feature);
    const proj = d3.geoMercator().fitExtent([[12, 12], [W - 12, H - 12]], { type: 'FeatureCollection', features: fit.length ? fit : units.filter(u => u.feature).map(u => u.feature) });
    const path = d3.geoPath(proj);
    const m = METRICS[S.metric];
    const nz = sc.map(u => m.get(vals(u))).filter(v => v != null && v !== 0 && Number.isFinite(v));
    const bins = Math.min(6, new Set(nz).size);
    const interp = d3.interpolateRgb(cssVar('--ramp-lo'), cssVar('--ramp-hi'));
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
    z.textContent = u ? `${u.region} region · ${fyLabel(S.fy)}` + (u.mapStates.length > 1 ? ` · ${u.mapStates.join(' + ')}` : '') : 'Not in the data sheet';
    tip.appendChild(z);
    if (u) {
      const d = vals(u);
      [['Market potential', mn(d.potential) + ' Mn MT'], ['JSW One volume', num(d.jsw) + ' MT'], ['JSW One share', pct(d.share)],
        ['Growth vs ' + (d.prevFy || 'prev. FY'), sgn(d.growth)], ['Upcoming projects', num(d.projCount)], ['Project volume', mn(d.projVol) + ' Mn MT']]
        .forEach(([k, v]) => { const row = document.createElement('div'); row.className = 'row'; const a = document.createElement('span'); a.textContent = k; const b = document.createElement('span'); b.textContent = v; row.append(a, b); tip.appendChild(row); });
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
    const lab = document.createElement('span'); lab.textContent = m.label + (m.fy ? ' · ' + fyLabel(S.fy) : '') + ':'; lab.style.fontWeight = '700'; el.appendChild(lab);
    const sw = (c, t) => { const s = document.createElement('span'); s.className = 'sw'; const i = document.createElement('i'); i.style.background = c; const x = document.createElement('span'); x.textContent = t; s.append(i, x); el.appendChild(s); };
    if (hasZero) sw(cssVar('--map-zero'), S.metric === 'growth' ? 'None / n.a.' : 'None');
    const q = scale.quantiles(), r = scale.range();
    if (!hasValues) { /* nothing coloured */ }
    else if (r.length === 1) sw(r[0], 'Has value');
    else r.forEach((c, i) => sw(c, i === 0 ? '< ' + m.fmt(q[0]) : i === r.length - 1 ? '≥ ' + m.fmt(q[i - 1]) : m.fmt(q[i - 1]) + ' – ' + m.fmt(q[i])));
    if (S.region === 'All' && others.length) sw(cssVar('--map-dim'), 'Not in sheet');
  }

  function drawCrumbs() {
    const el = document.getElementById('crumbs'); el.replaceChildren();
    const add = (txt, fn) => {
      if (el.children.length) { const s = document.createElement('span'); s.className = 'sep'; s.textContent = '›'; el.appendChild(s); }
      if (fn) { const b = document.createElement('button'); b.textContent = txt; b.onclick = fn; el.appendChild(b); }
      else { const s = document.createElement('span'); s.className = 'cur'; s.textContent = txt; el.appendChild(s); }
    };
    const region = S.sel ? S.sel.region : S.region;
    add('All India', S.region === 'All' && !S.sel ? null : () => { S.sel = null; setRegion('All'); });
    if (region !== 'All') add(region + ' region', S.sel ? () => { S.sel = null; setRegion(region); } : null);
    if (S.sel) add(S.sel.name);
    const h = document.createElement('span'); h.className = 'hint'; h.textContent = S.sel ? 'Click the state again to clear' : 'Click a state for details'; el.appendChild(h);
  }

  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  function statusTag(d) {
    const avg = totals(units).share;
    const t = el('span', 'tag');
    if (d.jsw === 0 && d.potential > 0) { t.classList.add('red'); t.textContent = 'No JSW One volume yet'; }
    else if (d.share < avg * 0.5) { t.classList.add('amber'); t.textContent = 'Share well below India average'; }
    else if (d.share < avg) { t.classList.add('amber'); t.textContent = 'Share below India average'; }
    else { t.classList.add('green'); t.textContent = 'Share above India average'; }
    return t;
  }

  function drawPanel() {
    const P = document.getElementById('panel'); P.replaceChildren();
    const u = S.sel, d = u ? vals(u) : totals(scoped());
    const head = el('div');
    head.appendChild(el('h2', null, u ? u.name : scopeName()));
    head.appendChild(el('div', 'sub', u ? `${u.region} region · ${fyLabel(S.fy)}` + (u.mapStates.length > 1 ? ` · covers ${u.mapStates.join(' + ')}` : '') : `Total for current view · ${fyLabel(S.fy)}`));
    if (u || S.region !== 'All') { const tg = statusTag(d); tg.style.marginTop = '6px'; head.appendChild(tg); }
    P.appendChild(head);

    const k = el('div', 'kpis');
    const kp = (lab, val, sub) => { const b = el('div', 'kpi'); b.append(el('div', 'k', lab), el('div', 'v', val)); if (sub) b.appendChild(el('div', 's', sub)); k.appendChild(b); };
    const m = monthsIn(S.fy);
    kp('Market potential', mn(d.potential) + ' Mn MT', S.fy);
    kp('JSW One volume', num(d.jsw) + ' MT', m < 12 ? `YTD, ${m} months` : S.fy);
    kp('JSW One share', pct(d.share), m < 12 ? `vs ${m}/12 of potential` : 'Volume ÷ potential');
    kp('Growth', sgn(d.growth), d.prevFy ? (m < 12 ? `Run-rate vs ${d.prevFy}` : `vs ${d.prevFy}`) : 'No earlier FY');
    kp('Upcoming projects', num(d.projCount), projLabel);
    kp('Project volume', mn(d.projVol) + ' Mn MT', projLabel);
    P.appendChild(k);

    if (u) P.appendChild(fyTable(u));
    else P.appendChild(rankTable());
    const chart = monthlyChart(u ? u.region : S.region === 'All' ? null : S.region, !!u);
    if (chart) P.appendChild(chart);
    P.appendChild(askBox(u ? u.name : scopeName()));
  }

  function rankTable() {
    const mt = METRICS[S.metric];
    const sec = el('div'); sec.appendChild(el('div', 'sec', `States ranked by ${mt.label.charAt(0).toLowerCase() + mt.label.slice(1)}`));
    const wrap = el('div', 'tbl-wrap'), t = el('table'), thead = el('thead'), hr = el('tr');
    const extra = ['growth', 'projVol', 'projCount'].includes(S.metric);
    const heads = [['State', ''], ['Potential', 'num'], ['JSW One', 'num'], ['Share', 'num']];
    if (extra) heads.push([S.metric === 'growth' ? 'Growth' : S.metric === 'projVol' ? 'Proj. Mn MT' : 'Projects', 'num']);
    heads.forEach(([x, c]) => hr.appendChild(el('th', c, x))); thead.appendChild(hr); t.appendChild(thead);
    const tb = el('tbody');
    scoped().map(u => ({ u, d: vals(u) })).sort((a, b) => (mt.get(b.d) ?? -Infinity) - (mt.get(a.d) ?? -Infinity)).slice(0, 10).forEach(({ u, d }) => {
      const tr = el('tr', 'click');
      tr.append(el('td', null, u.name), el('td', 'num', mn(d.potential)), el('td', 'num', num(d.jsw)), el('td', 'num', pct(d.share)));
      if (extra) tr.appendChild(el('td', 'num', mt.fmt(mt.get(d))));
      tr.onclick = () => { S.sel = u; render(); }; tb.appendChild(tr);
    });
    t.appendChild(tb); wrap.appendChild(t); sec.appendChild(wrap);
    sec.appendChild(el('div', 'foot', 'Potential in Mn MT · JSW One in MT'));
    return sec;
  }

  function fyTable(u) {
    const sec = el('div'); sec.appendChild(el('div', 'sec', 'Year by year'));
    const wrap = el('div', 'tbl-wrap'), t = el('table'), thead = el('thead'), hr = el('tr');
    [['FY', ''], ['Potential (Mn MT)', 'num'], ['JSW One (MT)', 'num'], ['Share', 'num']].forEach(([x, c]) => hr.appendChild(el('th', c, x)));
    thead.appendChild(hr); t.appendChild(thead);
    const tb = el('tbody');
    fys.forEach(f => { const d = totals([u], f); const tr = el('tr', f === S.fy ? 'cur' : null); tr.append(el('td', null, ytd && ytd.fy === f ? f + ' YTD' : f), el('td', 'num', mn(d.potential)), el('td', 'num', num(d.jsw)), el('td', 'num', pct(d.share))); tb.appendChild(tr); });
    t.appendChild(tb); wrap.appendChild(t); sec.appendChild(wrap);
    return sec;
  }

  function monthlyChart(region, isState) {
    if (!monthly) return null;
    const series = region ? monthly.rows[region] : monthly.total;
    if (!series) return null;
    let last = series.length - 1; while (last >= 0 && series[last] == null) last--;
    if (last < 0) return null;
    const pts = monthly.months.slice(0, last + 1).map((m, i) => ({ m, fy: monthly.fyOf[i], v: series[i] }));
    const box = el('div');
    box.appendChild(el('div', 'sec', `JSW One monthly volume (MT) · ${region ? region + ' region' : 'All India'}`));
    const CW = 360, CH = 150, ml = 36, mr = 4, mt = 8, mb = 20;
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    node.setAttribute('viewBox', `0 0 ${CW} ${CH}`); node.setAttribute('class', 'spark'); node.setAttribute('role', 'img');
    node.setAttribute('aria-label', `Monthly JSW One volume for ${region || 'All India'}`);
    const s = d3.select(node);
    const x = d3.scaleBand().domain(pts.map(p => p.m)).range([ml, CW - mr]).padding(0.18);
    const y = d3.scaleLinear().domain([0, d3.max(pts, p => p.v || 0) || 1]).nice().range([CH - mb, mt]);
    s.append('g').attr('class', 'ax').attr('transform', `translate(${ml},0)`).call(d3.axisLeft(y).ticks(4).tickSize(-(CW - ml - mr)).tickFormat(d3.format('~s')));
    s.append('g').selectAll('rect').data(pts).join('rect')
      .attr('x', p => x(p.m)).attr('width', x.bandwidth()).attr('y', p => y(p.v || 0)).attr('height', p => y(0) - y(p.v || 0)).attr('rx', 1.5)
      .attr('class', p => (p.fy === S.fy ? 'cur' : 'old'))
      .append('title').text(p => `${p.m}: ${p.v == null ? 'no data' : num(p.v) + ' MT'}`);
    pts.forEach(p => { if (/^apr/i.test(p.m)) s.append('text').attr('class', 'axl').attr('x', x(p.m)).attr('y', CH - 5).text(p.m); });
    box.appendChild(node);
    box.appendChild(el('div', 'foot', (isState ? 'The sheet has monthly figures by region, not by state. ' : '') + `Dark bars = ${S.fy}. Hover a bar for its value.`));
    return box;
  }

  // ---- Ask Claude ----
  let ctl = null;
  function contextText() {
    const lines = [];
    lines.push(`Current view: ${S.sel ? S.sel.name : scopeName()}. Selected FY: ${fyLabel(S.fy)}.`);
    lines.push('Units: market potential and project volume are in million tonnes (Mn MT); JSW One volume is in tonnes (MT). Share % = JSW One MT ÷ (potential × 1,000,000' + (ytd ? `, pro-rated to ${ytd.months}/12 for the YTD year` : '') + ').');
    if (ytd) lines.push(`${ytd.fy} JSW One figures are year-to-date (${ytd.months} months, through ${ytd.through}).`);
    lines.push(`Upcoming projects source: ${projLabel}.`);
    lines.push('Columns: state,region,' + fys.map(f => `potential_${f}`).join(',') + ',' + fys.map(f => `jsw_one_mt_${f}`).join(',') + ',project_volume_mn_mt,project_count');
    units.filter(u => S.sel ? u === S.sel || u.region === S.sel.region : inScope(u)).forEach(u => lines.push([u.name, u.region, ...fys.map(f => u.potential[f] ?? 0), ...fys.map(f => u.jsw[f] ?? 0), u.projects.volume, u.projects.count].join(',')));
    if (monthly) {
      lines.push('Monthly JSW One volume (MT) by region:');
      Object.entries(monthly.rows).forEach(([r, v]) => lines.push(r + ': ' + monthly.months.map((m, i) => `${m}=${v[i] == null ? '-' : v[i]}`).join(' ')));
    }
    return lines.join('\n');
  }
  function askBox(name) {
    const box = el('div', 'ask'); box.appendChild(el('div', 'sec', 'Ask Claude about ' + name));
    if (!askEnabled) { box.appendChild(el('div', 'note', 'Ask Claude will appear here once an Anthropic API key is added in Vercel settings.')); return box; }
    const ta = el('textarea'); ta.placeholder = 'E.g. Which states have big potential but a low JSW One share?'; ta.setAttribute('aria-label', 'Your question for Claude');
    const sug = el('div', 'suggest');
    ['Where is our share lowest vs potential?', 'Which states have big upcoming projects but little JSW One volume?', 'How is the monthly trend going this year?']
      .forEach(s => { const b = el('button', 'ds-chip', s); b.onclick = () => { ta.value = s; go(); }; sug.appendChild(b); });
    const row = el('div', 'ask-row'); const ask = el('button', 'ds-btn ds-btn-primary', 'Ask Claude'); const stop = el('button', 'ds-btn ds-btn-ghost', 'Stop'); stop.disabled = true;
    const err = el('div', 'err'); const out = el('div', 'answer');
    row.append(ask, stop); box.append(ta, sug, row, err, out);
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
  return () => { mq.removeEventListener('change', render); svg.selectAll('*').remove(); zonesEl.replaceChildren(); fyEl.replaceChildren(); metricEl.replaceChildren(); ctl?.abort(); };
}
