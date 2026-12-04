'use client';
import { useEffect, useState } from 'react';
import * as d3 from 'd3';
import * as topojson from 'topojson-client';
import { upload } from '@vercel/blob/client';
import { mountMap } from '@/lib/mapEngine';

export default function MapApp({ askEnabled }) {
  const [error, setError] = useState('');
  useEffect(() => {
    let cleanup = null, cancelled = false;
    (async () => {
      try {
        const [topoRes, dataRes] = await Promise.all([fetch('/geo/india.json'), fetch('/api/data', { cache: 'no-store' })]);
        if (dataRes.status === 401) { window.location.href = '/login'; return; }
        if (!topoRes.ok) throw new Error('Map boundaries didn’t load.');
        const topo = await topoRes.json();
        const data = await dataRes.json().catch(() => ({}));
        if (!dataRes.ok) throw new Error(data.error || 'The datasheet didn’t load.');
        if (cancelled) return;
        cleanup = mountMap({ d3, topojson, topo, data, askEnabled, upload });
      } catch (e) { setError('Could not load the website data. ' + e.message); }
    })();
    return () => { cancelled = true; cleanup && cleanup(); };
  }, [askEnabled]);

  return (
    <>
      <div className={'banner' + (error ? ' bad' : '')} id="banner">{error || 'Loading data…'}</div>
      <div className="filters" id="filters"></div>
      <div className="grid">
        <div className="card map-card" id="mapcard">
          <div className="map-head"><div className="crumbs" id="crumbs"></div><div className="layers" id="layers"></div></div>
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
