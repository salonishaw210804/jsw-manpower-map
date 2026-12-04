// Step 1 of an upload: gives the browser a short-lived token to send the file straight
// to Vercel Blob storage (no size limit from our server). Only signed-in users reach this
// (see middleware.js).
//   GET  -> is upload switched on? (checked on the server, at request time)
//   POST -> client-upload token for one .xlsx under datasheets/
import { handleUpload } from '@vercel/blob/client';
import { list } from '@vercel/blob';
import { blobEnabled, blobToken, blobAccess } from '@/lib/dataSource';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NOT_SET_UP = 'Upload is not switched on yet: no BLOB_READ_WRITE_TOKEN on the server. Connect a Vercel Blob store to the project and redeploy (see README).';

export async function GET() {
  const headers = { 'Cache-Control': 'no-store' };
  if (!blobEnabled()) return Response.json({ enabled: false, error: NOT_SET_UP }, { headers });
  try {
    await list({ limit: 1, prefix: 'datasheets/', token: blobToken() });
    return Response.json({ enabled: true, access: blobAccess() }, { headers });
  } catch (e) {
    console.error('blob check failed:', e.message);
    return Response.json({ enabled: true, access: blobAccess(), error: `The Blob store did not accept the token (${e.message}). Check the store is connected to this environment, then redeploy.` }, { headers });
  }
}

export async function POST(request) {
  if (!blobEnabled()) return Response.json({ error: NOT_SET_UP }, { status: 503 });
  try {
    const body = await request.json();
    const json = await handleUpload({
      body, request, token: blobToken(),
      onBeforeGenerateToken: async pathname => {
        if (!/^datasheets\/[\w .()-]+\.xlsx$/i.test(pathname)) throw new Error('Only .xlsx datasheets can be uploaded.');
        return {
          allowedContentTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream'],
          maximumSizeInBytes: 40 * 1024 * 1024, addRandomSuffix: true, allowOverwrite: false
        };
      }
      // No onUploadCompleted: /api/upload/commit does the check, and a Vercel callback
      // to this password-protected route would be refused anyway.
    });
    return Response.json(json);
  } catch (e) {
    console.error('upload token failed:', e.message);
    return Response.json({ error: e.message || 'Upload failed.' }, { status: 400 });
  }
}
