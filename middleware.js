import { NextResponse } from 'next/server';
import { COOKIE, ONCE, sitePassword, tokenFor, sameText } from './lib/auth';

// Every page and API needs the password cookie, except the sign-in page itself.
// Opening or refreshing a page also needs the one-time pass from sign-in, and uses it up:
// so every refresh asks for the password again (data and file requests from the open page still work).
export async function middleware(req) {
  const ok = sameText(req.cookies.get(COOKIE)?.value || '', await tokenFor(sitePassword()));
  const isPage = req.headers.get('sec-fetch-dest') === 'document' || (!req.headers.get('sec-fetch-dest') && (req.headers.get('accept') || '').includes('text/html'));
  if (ok && !isPage) return NextResponse.next();
  if (ok && isPage && req.cookies.get(ONCE)?.value) {
    const res = NextResponse.next();
    res.headers.append('Set-Cookie', `${ONCE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
    return res;
  }
  if (req.nextUrl.pathname.startsWith('/api/')) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const url = req.nextUrl.clone(); url.pathname = '/login'; url.search = '';
  const res = NextResponse.redirect(url);
  res.headers.append('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);   // signed out
  return res;
}

export const config = { matcher: ['/((?!login|api/login|_next/static|_next/image|favicon.ico).*)'] };
