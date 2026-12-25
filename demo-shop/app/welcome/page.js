import { visitor } from '@/lib/session';
import ParentButton from './parent';

export default async function Welcome() {
  const { user } = await visitor();
  return (
    <>
      <h1>Your account is ready</h1>
      {user?.child && !user.parent_ok ? <><p>Because you are under 18, a parent must agree before we use your data for anything else.</p><ParentButton /></> : <p><a className="button" href="/">Look at the shelf</a></p>}
    </>
  );
}
