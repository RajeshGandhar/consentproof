'use client';
export default function ParentButton() {
  return <button data-testid="parent-ok" onClick={async () => { await fetch('/api/parent', { method: 'POST' }); document.documentElement.dataset.parent = 'ok'; }}>I am the parent and I agree (demo)</button>;
}
