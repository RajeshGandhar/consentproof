import { json, visitor } from '@/lib/session';
import { fault, vendors } from '@/lib/shop.mjs';

// First-party page statistics. They stay in this shop, unless fault F14 forwards them.
export async function POST(req) {
  const { page } = await req.json(), v = await visitor();
  if (fault('F14') && v.user && !v.grants.analytics) await vendors.ga4Relay(Buffer.from(JSON.stringify({ page, contact: v.user.phone })).toString('base64'));
  return json({ ok: true });
}
