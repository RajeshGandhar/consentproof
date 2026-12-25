import { json, visitor } from '@/lib/session';

export async function GET() {
  const v = await visitor();
  return json({ signedIn: !!v.user && !v.user.erased, child: !!v.user?.child, chosen: v.chosen, grants: v.grants });
}
