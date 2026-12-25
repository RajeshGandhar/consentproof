'use client';
import { useState } from 'react';

/** A small form that posts JSON and then goes to the next page. */
export default function Form({ to, next, button, children, extra, addEmail }) {
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    const data = { ...Object.fromEntries(new FormData(e.currentTarget)), ...extra };
    const r = await fetch(to, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    const out = await r.json();
    if (!r.ok) { setError('That did not work. Check your details, or sign up first.'); return; }
    location.href = next.replace(':id', out.id ?? '') + (addEmail ? `?email=${encodeURIComponent(addEmail)}` : '');
  }
  return <form onSubmit={submit}>{children}{error && <p role="alert">{error}</p>}<button type="submit" data-testid="submit">{button}</button></form>;
}
