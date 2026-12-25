import Form from '../form';
import { products } from '@/lib/catalog';
import { visitor } from '@/lib/session';
import { fault } from '@/lib/shop.mjs';

export default async function Checkout({ searchParams }) {
  const { item } = await searchParams;
  const chosen = products.find((x) => x.id === item) ?? products[0], { user } = await visitor();
  if (!user) return <><h1>Sign up to order</h1><p><a className="button" href="/signup">Sign up</a></p></>;
  return (
    <>
      <h1>Order {chosen.name}</h1>
      <p>We will send the receipt to {user.email}. Pay ₹{chosen.price} on delivery.</p>
      <Form to="/api/order" next="/order/:id" button="Place order" extra={{ item: chosen.name, amount: chosen.price }} addEmail={fault('F13') ? user.email : ''} />
    </>
  );
}
