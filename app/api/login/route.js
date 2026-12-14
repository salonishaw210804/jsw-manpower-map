import { COOKIE, ONCE, sitePassword, tokenFor, sameText } from '@/lib/auth';

export const runtime = 'nodejs';

export async function POST(req) {
  let body; try { body = await req.json(); } catch { return Response.json({ error: 'Invalid request.' }, { status: 400 }); }
  const pw = typeof body?.password === 'string' ? body.password : '';
  if (!pw || pw.length > 200 || !sameText(await tokenFor(pw), await tokenFor(sitePassword()))) {
    await new Promise(r => setTimeout(r, 600));          // slow down guessing
    return Response.json({ error: 'Wrong password. Try again.' }, { status: 401 });
  }
  const res = Response.json({ ok: true });
  // session cookie (no Max-Age: gone when the browser closes) + one-time pass to open the page once
  res.headers.append('Set-Cookie', `${COOKIE}=${await tokenFor(pw)}; Path=/; HttpOnly; Secure; SameSite=Lax`);
  res.headers.append('Set-Cookie', `${ONCE}=1; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=120`);
  return res;
}
