// Step 2 of an upload: checks the uploaded file really is the data template, then makes it
// the current datasheet. A file that fails the check is deleted and the old one stays live.
import { put, del } from '@vercel/blob';
import { parseTemplate } from '@/lib/parseTemplate';
import { blobEnabled, blobToken, blobAccess, readBlob, POINTER } from '@/lib/dataSource';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request) {
  if (!blobEnabled()) return Response.json({ error: 'Upload is not set up yet.' }, { status: 503 });
  let body; try { body = await request.json(); } catch { return Response.json({ error: 'Invalid request.' }, { status: 400 }); }
  const pathname = typeof body?.pathname === 'string' ? body.pathname : '';
  const name = typeof body?.name === 'string' ? body.name.slice(0, 200) : 'datasheet.xlsx';
  if (!/^datasheets\/[\w .()-]+\.xlsx$/i.test(pathname)) return Response.json({ error: 'Invalid file.' }, { status: 400 });
  try {
    const f = await readBlob(pathname);
    if (!f) return Response.json({ error: 'Uploaded file not found.' }, { status: 404 });
    let p;
    try { p = parseTemplate(f.buf); }
    catch (e) { await del(pathname, { token: blobToken() }).catch(() => {}); return Response.json({ error: `File not accepted: ${e.message}.` }, { status: 422 }); }
    const uploadedAt = new Date().toISOString();
    await put(POINTER, JSON.stringify({ pathname, name, uploadedAt }), { access: blobAccess(), token: blobToken(), contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
    const tmt = p.sales.facts.reduce((a, x) => a + x[10], 0);
    return Response.json({ ok: true, uploadedAt, summary: { salesRows: p.sales.facts.length, tmt: Math.round(tmt), customers: p.customers.length, projects: p.projects.length, states: p.units.length, warnings: p.warnings } });
  } catch (e) {
    console.error('commit failed', e.message);
    return Response.json({ error: `Could not save the datasheet (${e.message}). The current data stays live.` }, { status: 500 });
  }
}
