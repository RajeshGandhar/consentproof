import { fault } from '@/lib/shop.mjs';

export default async function Order({ params }) {
  const { id } = await params;
  return (
    <>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Courier+Prime" referrerPolicy={fault('F13') ? 'unsafe-url' : 'strict-origin-when-cross-origin'} />
      <h1>Order placed</h1>
      <p className="receipt" data-testid="order">{id}</p>
      <p>A receipt is on its way to your inbox.</p>
    </>
  );
}
