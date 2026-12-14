// Password gate. The password is SITE_PASSWORD in Vercel settings (default: teamcentral).
// Sign-in gives two cookies: a session cookie (hash of the password, for data/API calls) and a
// one-time pass for opening the page. Every page open or refresh uses up the pass, so the next
// refresh goes back to the sign-in page.
export const COOKIE = 'jsw_map_auth';
export const ONCE = 'jsw_map_once';
export const sitePassword = () => process.env.SITE_PASSWORD || 'teamcentral';

export async function tokenFor(pw) {
  const salt = process.env.SESSION_SECRET || 'jsw-india-tmt-potential';
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pw}`));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
