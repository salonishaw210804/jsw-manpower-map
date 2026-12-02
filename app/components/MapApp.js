'use client';
import { useEffect, useState } from 'react';
import * as d3 from 'd3';
import * as topojson from 'topojson-client';
import { mountMap } from '@/lib/mapEngine';

export default function MapApp({ askEnabled }) {
  const [error, setError] = useState('');
  useEffect(() => {
    let cleanup = null, cancelled = false;
    (async () => {
      try {
        const [topoRes, dataRes] = await Promise.all([fetch('/geo/india.json'), fetch('/api/data', { cache: 'no-store' })]);
        if (!topoRes.ok) throw new Error('Map boundaries didn’t load.');
        const topo = await topoRes.json();
        const data = await dataRes.json().catch(() => ({}));
        if (!dataRes.ok) throw new Error(data.error || 'The data sheet didn’t load.');
        if (cancelled) return;
        cleanup = mountMap({ d3, topojson, topo, data, askEnabled });
      } catch (e) { setError('Could not load the map. ' + e.message); }
    })();
    return () => { cancelled = true; cleanup && cleanup(); };
  }, [askEnabled]);

  return (
    <>
      <div className={'banner' + (error ? ' bad' : '')} id="banner">{error || 'Loading data…'}</div>
      <div className="controls">
        <div className="ctl"><span className="ctl-label">Region</span><div className="chips" id="zones"></div></div>
        <div className="ctl"><span className="ctl-label">State</span><select id="state" aria-label="State"></select></div>
        <div className="ctl" id="assoc-ctl"><span className="ctl-label">Associate</span><select id="assoc" aria-label="Associate"></select></div>
        <div className="ctl"><span className="ctl-label">Financial year</span><select id="fy" aria-label="Financial year"></select></div>
        <div className="ctl"><span className="ctl-label">Colour map by</span><select id="metric" aria-label="Colour map by"></select></div>
      </div>
      <div className="grid">
        <div className="card map-card" id="mapcard">
          <div className="crumbs" id="crumbs"></div>
          <svg id="map" role="img" aria-label="India map coloured by selected measure"></svg>
          <div className="legend" id="legend"></div>
          <div className="tip" id="tip"></div>
        </div>
        <div className="card panel" id="panel"></div>
      </div>
      <div className="notes" id="notes"></div>
    </>
  );
}
