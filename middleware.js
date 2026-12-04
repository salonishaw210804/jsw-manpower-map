import { NextResponse } from 'next/server';
import { COOKIE, sitePassword, tokenFor, sameText } from './lib/auth';

// Every page and API needs the password cookie, except the sign-in page itself.
export async function middleware(req) {
  const have = req.cookies.get(COOKIE)?.value || '';
  if (sameText(have, await tokenFor(sitePassword()))) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith('/api/')) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const url = req.nextUrl.clone(); url.pathname = '/login'; url.search = '';
  return NextResponse.redirect(url);
}

export const config = { matcher: ['/((?!login|api/login|_next/static|_next/image|favicon.ico).*)'] };
