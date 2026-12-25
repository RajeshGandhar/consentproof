import { products } from '@/lib/catalog';

export default function Home() {
  return (
    <>
      <h1>Loose-leaf tea for people who still boil the kettle</h1>
      <ul className="shelf">
        {products.map((p) => (
          <li key={p.id}><a href={`/product/${p.id}`}><span className="swatch" style={{ background: p.tone }} /><b>{p.name}</b><span>{p.line}</span><span className="price">₹{p.price}</span></a></li>
        ))}
      </ul>
    </>
  );
}
