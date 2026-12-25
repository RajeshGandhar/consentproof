import { randomUUID } from 'node:crypto';
import { json, visitor } from '@/lib/session';
import { allowed, db, enqueue, fault, opaqueId, QUEUE_DELAY, sha, userById, vendors } from '@/lib/shop.mjs';

export async function POST(req) {
  const { item, amount } = await req.json();
  const v = await visitor(true);
  if (!v.user || v.user.erased) return json({ ok: false }, 401);
  const u = userById(v.user.id), order = { id: `o-${randomUUID().slice(0, 8)}`, item, amount };
  db().prepare('INSERT INTO orders VALUES(?,?,?,?)').run(order.id, u.id, item, amount);
  await vendors.orderEmail(u, order);
  await vendors.sentry(u, 'Stock service was slow');
  const ok = allowed(u);
  if (ok.ads || fault('F01')) { if (!(await vendors.metaEvent('Purchase', u, order))) enqueue('meta_retry', u.id, order, QUEUE_DELAY); }
  if (ok.analytics) await vendors.mixpanel('Order Placed', { distinct_id: opaqueId(u.id), email_sha256: sha(u.email.toLowerCase()), amount });
  else if (fault('F04')) await vendors.mixpanel('Order Placed', { distinct_id: sha(u.email.toLowerCase()), amount });
  if (ok.analytics) { enqueue('ga4_purchase', u.id, order, QUEUE_DELAY); enqueue('daily_active', u.id, {}, QUEUE_DELAY); }
  if (ok.marketing) { enqueue('campaign', u.id, {}, QUEUE_DELAY); enqueue('crm_sync', u.id, { snapshot: { name: u.name, email: u.email, phone: u.phone } }, QUEUE_DELAY); }
  if (ok.ads) enqueue('audience', u.id, {}, QUEUE_DELAY);
  return json({ ok: true, id: order.id });
}
