import MapApp from './components/MapApp';

export const dynamic = 'force-dynamic';

export default function Home() {
  return (
    <div className="app">
      <div className="top">
        <div className="brand">
          <div className="logo">JSW</div>
          <div>
            <h1>India TMT Potential</h1>
            <div className="sub">Market potential, opportunity, projects and JSW One sales – by state, cluster and district</div>
          </div>
        </div>
        <div className="top-actions" id="top-actions"></div>
      </div>
      <MapApp askEnabled={!!process.env.ANTHROPIC_API_KEY} />
    </div>
  );
}
