'use client';
import { useState } from 'react';
import { saveChoice } from '../consent';

const FAILED = 'That did not work, and nothing has changed. Please try again.';

export default function Controls({ signedIn }) {
  const [said, setSaid] = useState('');
  return (
    <>
      <div className="row">
        <button data-testid="withdraw" onClick={() => saveChoice({ ads: false, analytics: false, marketing: false }, 'withdraw').then(() => setSaid('Withdrawn. We have stopped.'), () => setSaid(FAILED))}>Withdraw my consent</button>
        {signedIn && <button data-testid="erase" onClick={async () => { const r = await fetch('/api/erase', { method: 'POST' }); if (!r.ok) { setSaid(FAILED); return; } localStorage.setItem('choice', '{}'); setSaid('Erased.'); }}>Erase my data</button>}
      </div>
      <p role="status" data-testid="said">{said}</p>
    </>
  );
}
