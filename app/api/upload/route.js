// Step 1 of an upload: gives the browser a short-lived token to send the file straight
// to Vercel Blob storage (no size limit from our server). Only signed-in users reach this
// (see middleware.js).
import { handleUpload } from '@vercel/blob/client';
import { blobEnabled } from '@/lib/dataSource';

export const runtime = 'nodejs';

export async function POST(request) {
  if (!blobEnabled()) return Response.json({ error: 'Upload is not set up yet: connect a Vercel Blob store to this project.' }, { status: 503 });
  try {
    const body = await request.json();
    const json = await handleUpload({
      body, request,
      onBeforeGenerateToken: async pathname => {
        if (!/^datasheets\/[\w .()-]+\.xlsx$/i.test(pathname)) throw new Error('Only .xlsx datasheets can be uploaded.');
        return {
          allowedContentTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream'],
          maximumSizeInBytes: 40 * 1024 * 1024, addRandomSuffix: true, allowOverwrite: false
        };
      },
      onUploadCompleted: async () => {}
    });
    return Response.json(json);
  } catch (e) {
    return Response.json({ error: e.message || 'Upload failed.' }, { status: 400 });
  }
}
