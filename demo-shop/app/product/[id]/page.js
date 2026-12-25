import { notFound } from 'next/navigation';
import { products } from '@/lib/catalog';

export default async function Product({ params }) {
  const { id } = await params, p = products.find((x) => x.id === id);
  if (!p) notFound();
  return (
    <article className="product" data-product={p.id}>
      <span className="swatch big" style={{ background: p.tone }} />
      <div><h1>{p.name}</h1><p>{p.line}</p><p className="price">₹{p.price}</p><a className="button" href={`/checkout?item=${p.id}`}>Buy</a></div>
    </article>
  );
}
