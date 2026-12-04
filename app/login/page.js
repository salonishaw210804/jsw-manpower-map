'use client';
import { useState } from 'react';

export default function Login() {
  const [pw, setPw] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); if (!pw) { setErr('Enter the password'); return; }
    setBusy(true); setErr('');
    try {
      const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) window.location.href = '/'; else { setErr(j.error || 'Could not sign in.'); setBusy(false); }
    } catch { setErr('Could not reach the server. Check your connection.'); setBusy(false); }
  }
  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={submit}>
        <div className="brand"><div className="logo">JSW</div><div><h1>India TMT Potential</h1><div className="sub">Central team access</div></div></div>
        <label htmlFor="pw" className="ctl-label">Password</label>
        <input id="pw" type="password" autoFocus autoComplete="current-password" value={pw} onChange={e => { setPw(e.target.value); setErr(''); }} />
        {err && <div className="err" role="alert">{err}</div>}
        <button className="ds-btn ds-btn-primary" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Open website'}</button>
      </form>
    </div>
  );
}
