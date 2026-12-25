import './globals.css';
import Consent from './consent';
import Tags from './tags';
import { fault } from '@/lib/shop.mjs';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Kettle and Leaf (demo shop)', description: 'A fictional tea shop used to test ConsentProof.' };

export default function Layout({ children }) {
  return (
    <html lang="en">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces&display=swap" />
      </head>
      <body>
        <header>
          <a className="mark" href="/">Kettle and Leaf</a>
          <nav><a href="/signup">Sign up</a><a href="/privacy">Your data</a></nav>
        </header>
        <main>{children}</main>
        <footer>A fictional shop with invented products. Nothing is sold or sent.</footer>
        <Tags faults={{ beforeChoice: fault('F05'), backAfterReload: fault('F06'), trustDevice: fault('F07'), childAds: fault('F09') }} />
        <Consent />
      </body>
    </html>
  );
}
