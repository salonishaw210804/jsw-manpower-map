import { loadRemote, loadLocal, remoteMode } from '@/lib/dataSource';
import { parseBook } from '@/lib/parseBook';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60; // the full workbook takes a few seconds to read

// Vercel's CDN keeps the answer for this many seconds, so OneDrive is read at most
// once per window. New uploads show up on the site within this time.
const CACHE_SECONDS = Math.max(0, Number(process.env.DATA_CACHE_SECONDS ?? 300) || 0);

export async function GET() {
  let warning = null;
  if (remoteMode()) {
    try {
      const f = await loadRemote();
      const parsed = parseBook(f.buf);
      return ok(parsed, f);
    } catch (e) {
      console.error('OneDrive load failed:', e.message);
      warning = `Couldn't read the OneDrive sheet (${e.message}). Showing the copy saved in GitHub instead.`;
    }
  }
  try {
    const f = await loadLocal();
    const parsed = parseBook(f.buf);
    if (!remoteMode()) warning = 'OneDrive is not connected yet, so this is the copy saved in GitHub.';
    return ok(parsed, f, warning, warning && remoteMode() ? 60 : CACHE_SECONDS);
  } catch (e) {
    console.error('data load failed:', e.message);
    return Response.json({ error: `Could not read the data sheet: ${e.message}.` }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}

function ok(parsed, f, warning = null, maxAge = CACHE_SECONDS) {
  return Response.json(
    { ...parsed, source: { from: f.from, name: f.name, modified: f.modified, loadedAt: new Date().toISOString(), warning } },
    { headers: { 'Cache-Control': maxAge ? `public, s-maxage=${maxAge}, stale-while-revalidate=86400` : 'no-store' } }
  );
}
