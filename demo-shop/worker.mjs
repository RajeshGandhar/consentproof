// The queue worker: a separate process that no browser ever talks to.
import { allowed, db, enqueue, fault, opaqueId, userById, vendors } from './lib/shop.mjs';

const jobs = {
  // Every job asks for the consent as it is now, not as it was when the job was queued.
  async ga4_purchase(u, p) { if (!allowed(u).analytics && !fault('F02')) return 'dropped'; return vendors.ga4('purchase', u, { currency: 'INR', value: p.amount }); },
  async meta_retry(u, p) { if (!allowed(u).ads && !fault('F03')) return 'dropped'; return vendors.metaEvent('Purchase', u, p); },
  async campaign(u) { if (!allowed(u).offers && !fault('F08')) return 'dropped'; return vendors.whatsapp(u); },
  async crm_sync(u, p) {
    if (allowed(u).marketing) return vendors.clevertapProfile(u);
    if (fault('F12') && u.erased && p.snapshot) return vendors.clevertapProfile(p.snapshot);
    return 'dropped';
  },
  async audience(u) { if (!allowed(u).ads && !fault('F19')) return 'dropped'; return vendors.metaAudience([u]); },
  async daily_active(u) { if (!allowed(u).analytics && !fault('F20')) return 'dropped'; return vendors.mixpanel('Daily Active', { distinct_id: opaqueId(u.id) }); },
};

const claim = db().prepare("UPDATE jobs SET state='running' WHERE id=(SELECT id FROM jobs WHERE state='waiting' AND run_at<=? ORDER BY run_at LIMIT 1) RETURNING *");
const finish = db().prepare('UPDATE jobs SET state=? WHERE id=?');
console.log('worker ready');
for (;;) {
  const [j] = claim.all(Date.now()); // .get() would leave the statement open and hold the write lock
  if (!j) { await new Promise((r) => setTimeout(r, 60)); continue; }
  const u = userById(j.user_id), p = JSON.parse(j.payload);
  let result;
  // An erased row keeps no contact details, so a job for it can only use a snapshot taken earlier.
  try { result = u ? await jobs[j.kind](u.erased && p.snapshot ? { ...u, ...p.snapshot, erased: 1 } : u, p) : 'dropped'; } catch (e) { console.error(j.kind, e?.cause?.code ?? e); result = false; }
  if (result === false && j.attempts < 3) { enqueue(j.kind, j.user_id, p, 1500 * (j.attempts + 1)); db().prepare('UPDATE jobs SET attempts=? WHERE id=last_insert_rowid()').run(j.attempts + 1); }
  finish.run(result === 'dropped' ? 'dropped' : result ? 'done' : 'failed', j.id);
}
