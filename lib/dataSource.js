// Where the datasheet comes from (first one that works):
//   0. The file last uploaded on the website (Vercel Blob; env BLOB_READ_WRITE_TOKEN)
//   1. OneDrive folder via Microsoft Graph (picks the NEWEST .csv/.xlsx in the folder)
//      env: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, ONEDRIVE_USER, ONEDRIVE_FOLDER
//   2. OneDrive file share link ("Anyone with the link can view")
//      env: ONEDRIVE_FILE_URL
//   3. Fallback: data/aop_data.xlsx (slim, anonymised copy) or data/aop_data.csv committed in GitHub
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { get } from '@vercel/blob';

// Read on the server at request time (never NEXT_PUBLIC_, never at build): Vercel adds
// BLOB_READ_WRITE_TOKEN when a Blob store is connected to the project.
export const blobToken = () => (process.env.BLOB_READ_WRITE_TOKEN || '').trim();
export const blobEnabled = () => !!blobToken();
// Must match the store's access type: "private" (default) or "public".
export const blobAccess = () => (process.env.BLOB_ACCESS || '').trim().toLowerCase() === 'public' ? 'public' : 'private';
export const POINTER = 'datasheets/current.json';

async function streamToBuffer(stream) {
  const chunks = []; let size = 0;
  for await (const c of stream) { size += c.length; if (size > MAX_BYTES) throw new Error('the file is larger than 40 MB'); chunks.push(Buffer.from(c)); }
  return Buffer.concat(chunks);
}
export async function readBlob(pathname) {
  const r = await get(pathname, { access: blobAccess(), token: blobToken(), useCache: false });
  if (!r || r.statusCode !== 200) return null;
  return { buf: await streamToBuffer(r.stream), uploadedAt: r.blob.uploadedAt };
}
// The website upload: a small pointer file names the current datasheet.
export async function loadUploaded() {
  if (!blobEnabled()) return null;
  const ptr = await readBlob(POINTER);
  if (!ptr) return null;
  const info = JSON.parse(ptr.buf.toString('utf8'));
  const f = await readBlob(info.pathname);
  if (!f) throw new Error('the uploaded datasheet is missing from storage');
  return { buf: f.buf, name: info.name, modified: info.uploadedAt, from: 'upload' };
}

const MAX_BYTES = 40 * 1024 * 1024;
const TIMEOUT_MS = 15000;
const SHEET_RE = /\.(csv|xlsx|xlsm|xls)$/i;
const ALLOWED_HOSTS = [/\.sharepoint\.com$/i, /^1drv\.ms$/i, /^onedrive\.live\.com$/i];

export function remoteMode() {
  const e = process.env;
  if (e.MS_TENANT_ID && e.MS_CLIENT_ID && e.MS_CLIENT_SECRET && e.ONEDRIVE_USER && e.ONEDRIVE_FOLDER) return 'graph';
  if (e.ONEDRIVE_FILE_URL) return 'link';
  return null;
}

async function readBody(res) {
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error('the file is larger than 40 MB');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error('the file is larger than 40 MB');
  if (!buf.length) throw new Error('the file is empty');
  return buf;
}

function fileNameFrom(res, fallback) {
  const cd = res.headers.get('content-disposition') || '';
  const star = cd.match(/filename\*=UTF-8''([^;]+)/i);
  if (star) { try { return decodeURIComponent(star[1]); } catch { /* ignore */ } }
  const plain = cd.match(/filename="?([^";]+)"?/i);
  return plain ? plain[1] : fallback;
}

async function fromLink() {
  let url;
  try { url = new URL(process.env.ONEDRIVE_FILE_URL.trim()); } catch { throw new Error('ONEDRIVE_FILE_URL is not a valid link'); }
  if (url.protocol !== 'https:' || !ALLOWED_HOSTS.some(re => re.test(url.hostname))) throw new Error('ONEDRIVE_FILE_URL must be a OneDrive/SharePoint https link');
  if (/\/:f:\//.test(url.pathname)) throw new Error('ONEDRIVE_FILE_URL is a folder link; share the file itself (or set up the Microsoft Graph option)');
  url.searchParams.set('download', '1');
  const res = await fetch(url, { redirect: 'follow', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`OneDrive answered ${res.status}`);
  if (/text\/html/i.test(res.headers.get('content-type') || '')) throw new Error('OneDrive returned a sign-in page; the file link must be set to "Anyone with the link can view"');
  const buf = await readBody(res);
  return { buf, name: fileNameFrom(res, 'OneDrive file'), modified: res.headers.get('last-modified') || null };
}

async function graphToken() {
  const e = process.env;
  const body = new URLSearchParams({ client_id: e.MS_CLIENT_ID, client_secret: e.MS_CLIENT_SECRET, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' });
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(e.MS_TENANT_ID)}/oauth2/v2.0/token`, { method: 'POST', body, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Microsoft sign-in failed (${res.status}); check MS_TENANT_ID / MS_CLIENT_ID / MS_CLIENT_SECRET`);
  const j = await res.json();
  if (!j.access_token) throw new Error('Microsoft sign-in returned no token');
  return j.access_token;
}

async function fromGraph() {
  const token = await graphToken();
  const auth = { Authorization: `Bearer ${token}` };
  const user = encodeURIComponent(process.env.ONEDRIVE_USER.trim());
  const folder = process.env.ONEDRIVE_FOLDER.trim().replace(/^\/+|\/+$/g, '').split('/').map(encodeURIComponent).join('/');
  const listUrl = `https://graph.microsoft.com/v1.0/users/${user}/drive/root:/${folder}:/children?$select=id,name,file,size,lastModifiedDateTime&$top=500`;
  const res = await fetch(listUrl, { headers: auth, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 404) throw new Error(`folder "${process.env.ONEDRIVE_FOLDER}" not found in ${process.env.ONEDRIVE_USER}'s OneDrive`);
  if (res.status === 401 || res.status === 403) throw new Error('the Azure app has no permission to read this OneDrive (needs Files.Read.All with admin consent)');
  if (!res.ok) throw new Error(`Microsoft Graph answered ${res.status}`);
  const items = ((await res.json()).value || [])
    .filter(it => it.file && SHEET_RE.test(it.name) && !it.name.startsWith('~$'))
    .sort((a, b) => new Date(b.lastModifiedDateTime) - new Date(a.lastModifiedDateTime));
  if (!items.length) throw new Error('no .csv or .xlsx file found in the OneDrive folder');
  const item = items[0];
  if (item.size > MAX_BYTES) throw new Error(`${item.name} is larger than 40 MB`);
  // /content redirects to a pre-signed download URL; follow it without sending our token.
  const c = await fetch(`https://graph.microsoft.com/v1.0/users/${user}/drive/items/${encodeURIComponent(item.id)}/content`, { headers: auth, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  let dl = c;
  if (c.status >= 300 && c.status < 400 && c.headers.get('location')) dl = await fetch(c.headers.get('location'), { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!dl.ok) throw new Error(`could not download ${item.name} (${dl.status})`);
  return { buf: await readBody(dl), name: item.name, modified: item.lastModifiedDateTime };
}

export async function loadRemote() {
  const mode = remoteMode();
  if (!mode) return null;
  const f = mode === 'graph' ? await fromGraph() : await fromLink();
  return { ...f, from: 'onedrive' };
}

export async function loadLocal() {
  for (const name of ['aop_data.xlsx']) {
    try {
      const buf = await readFile(path.join(process.cwd(), 'data', name));
      return { buf, name: `data/${name}`, modified: null, from: 'github' };
    } catch { /* try next */ }
  }
  throw new Error('no data/aop_data.xlsx in the repo');
}
