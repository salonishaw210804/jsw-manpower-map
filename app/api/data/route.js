import { loadUploaded, loadRemote, loadLocal, remoteMode } from '@/lib/dataSource';
import { parseTemplate } from '@/lib/parseTemplate';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

// Vercel's CDN keeps the answer this many seconds. After an upload the page asks
// with a new ?v= value, so the new file shows at once.
const CACHE_SECONDS = Math.max(0, Number(process.env.DATA_CACHE_SECONDS ?? 300) || 0);

export async function GET() {
  const problems = [];
  for (const [label, load] of [['uploaded datasheet', loadUploaded], ['OneDrive sheet', remoteMode() ? loadRemote : null]]) {
    if (!load) continue;
    try {
      const f = await load();
      if (f) return ok(parseTemplate(f.buf), f, problems.join(' '));
    } catch (e) {
      console.error(label, 'failed:', e.message);
      problems.push(`Couldn't read the ${label} (${e.message}).`);
    }
  }
  try {
    const f = await loadLocal();
    return ok(parseTemplate(f.buf), f, [...problems, 'Showing the copy saved in GitHub.'].join(' '), problems.length ? 60 : CACHE_SECONDS);
  } catch (e) {
    console.error('data load failed:', e.message);
    return Response.json({ error: `Could not read the datasheet: ${e.message}.` }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}

function ok(parsed, f, warning, maxAge = CACHE_SECONDS) {
  return Response.json(
    { ...parsed, source: { from: f.from, name: f.name, modified: f.modified, loadedAt: new Date().toISOString(), warning: warning || null } },
    // private: the data is only for signed-in users, so shared caches must not keep it
    { headers: { 'Cache-Control': maxAge ? `private, max-age=${maxAge}` : 'no-store' } }
  );
}
