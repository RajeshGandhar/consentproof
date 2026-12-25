import Controls from './controls';
import { visitor } from '@/lib/session';

export default async function Privacy() {
  const v = await visitor();
  const on = Object.entries(v.grants).filter(([, x]) => x).map(([k]) => ({ ads: 'ads', analytics: 'statistics', marketing: 'offers' })[k]);
  return (
    <>
      <h1>Your data</h1>
      <p>{on.length ? `You have agreed to: ${on.join(', ')}.` : 'We use your data only for your orders.'}</p>
      <Controls signedIn={!!v.user && !v.user.erased} />
    </>
  );
}
