import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

// Line breaks and the exact dash or quote glyph differ between PDF readers; letters, digits and other punctuation must match.
export const squash = (/** @type {string} */ s) => s.normalize('NFKC').replace(/[“”"]/g, '"').replace(/[‘’']/g, "'").replace(/[‐-―−]+/g, '-').replace(/-+/g, '-').replace(/\s+/g, '');

/** The text of every page of a PDF, without spaces. @param {Uint8Array} bytes @returns {Promise<string[]>} */
export async function pageTexts(bytes) {
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise, out = [];
  for (let i = 1; i <= doc.numPages; i++) out.push(squash((await (await doc.getPage(i)).getTextContent()).items.map((/** @type {any} */ x) => x.str ?? '').join(' ')));
  return out;
}
/** @param {string[]} pages @param {number} page @param {string} quote */
export const quoted = (pages, page, quote) => squash(quote).length > 20 && (pages[page - 1] ?? '').includes(squash(quote));

const unescape = (/** @type {string} */ s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
/** Every law reference printed in a report: the text shown, its link and its page. @param {string} html */
export const reportQuotes = (html) => [...html.matchAll(/<blockquote cite="([^"]*)"><p>(.*?)<\/p><footer><a href="([^"]*)">(.*?), page (\d+)<\/a>/gs)]
  .map((m) => ({ url: unescape(m[3]), quote: unescape(m[2]), label: unescape(m[4]), page: Number(m[5]), sameLink: m[1] === m[3] }));
