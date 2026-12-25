'use client';
import { useEffect, useState } from 'react';

export async function saveChoice(grants, action) {
  const r = await fetch('/api/consent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ grants, action }) });
  if (!r.ok) throw new Error('not saved'); // never tell a person their choice is stored when it is not
  localStorage.setItem('choice', JSON.stringify(grants));
  document.documentElement.dataset.choice = action;
  window.dispatchEvent(new Event('choice'));
}
const all = (v) => ({ ads: v, analytics: v, marketing: v });

export default function Consent() {
  const [open, setOpen] = useState(false), [analytics, setAnalytics] = useState(false), [ads, setAds] = useState(false), [marketing, setMarketing] = useState(false), [failed, setFailed] = useState(false);
  useEffect(() => { fetch('/api/me', { cache: 'no-store' }).then((r) => r.json()).then((m) => setOpen(!m.chosen)); }, []);
  if (!open) return null;
  const choose = (g, a) => saveChoice(g, a).then(() => setOpen(false), () => setFailed(true));
  return (
    <section className="banner" role="dialog" aria-label="Your choice about your data">
      <h2>May we use your data for more than your order?</h2>
      <p>Your order works either way. You can change this at any time under <a href="/privacy">Your data</a>.</p>
      <fieldset>
        <label><input type="checkbox" checked={analytics} onChange={(e) => setAnalytics(e.target.checked)} data-testid="opt-analytics" /> <span><b>Statistics</b> Google Analytics and Mixpanel: email and phone as a hash, a customer id</span></label>
        <label><input type="checkbox" checked={ads} onChange={(e) => setAds(e.target.checked)} /> <span><b>Ads</b> Meta: email and phone as a hash</span></label>
        <label><input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} /> <span><b>Offers</b> CleverTap and WhatsApp: name, email, phone</span></label>
      </fieldset>
      {failed && <p role="alert">We could not save your choice. Please try again.</p>}
      <div className="row">
        <button onClick={() => choose(all(true), 'accept')} data-testid="accept">Accept all</button>
        <button onClick={() => choose(all(false), 'reject')} data-testid="reject">Reject all</button>
        <button className="quiet" onClick={() => choose({ analytics, ads, marketing }, 'partial')} data-testid="save">Save my selection</button>
      </div>
    </section>
  );
}
