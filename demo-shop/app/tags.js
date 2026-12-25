'use client';
import { useEffect } from 'react';

const script = (src) => { const s = document.createElement('script'); s.async = true; s.src = src; document.head.append(s); };
function pixel() {
  if (window.fbq) return;
  const f = (window.fbq = function (...a) { f.callMethod ? f.callMethod(...a) : f.queue.push(a); });
  f.queue = [];
  script('https://connect.facebook.net/en_US/fbevents.js');
  f('init', '1234567890'); f('track', 'PageView');
}
function gtag() {
  if (window.gtag) return;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  script('https://www.googletagmanager.com/gtag/js?id=G-DEMO123');
  window.gtag('js', new Date()); window.gtag('config', 'G-DEMO123');
}

/** Loads marketing tags only when the current choice allows them. */
export default function Tags({ faults }) {
  useEffect(() => {
    let last = '';
    async function apply() {
      const me = await (await fetch('/api/me', { cache: 'no-store' })).json();
      let grants = me.grants;
      if (faults.trustDevice && !me.child) { const saved = localStorage.getItem('choice'); if (saved) grants = JSON.parse(saved); }
      if (grants.ads || (faults.beforeChoice && !me.chosen)) pixel();
      if (grants.analytics || (faults.backAfterReload && me.chosen && !me.child && performance.now() > 0 && !window.justChose)) gtag();
      const product = document.querySelector('[data-product]')?.dataset.product;
      if (grants.ads && product && last !== product) { last = product; window.fbq('track', 'ViewContent', { content_ids: [product] }); }
      if (faults.childAds && me.child && me.signedIn && location.pathname === '/welcome') { pixel(); window.fbq('track', 'CompleteRegistration'); }
      document.documentElement.dataset.tags = 'ready';
    }
    apply();
    const onChoice = () => { window.justChose = true; apply(); };
    window.addEventListener('choice', onChoice);
    fetch('/api/track', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ page: location.pathname }) });
    return () => window.removeEventListener('choice', onChoice);
  }, [faults]);
  return null;
}
