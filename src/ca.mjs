import forge from 'node-forge';
import { createSecureContext } from 'node:tls';
import { generateKeyPairSync, randomBytes } from 'node:crypto';

/** A throwaway certificate authority. It lives in memory and one PEM file in the run folder, and is never installed in the system. */
export function makeCa() {
  const pair = () => { const k = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }); return { pub: forge.pki.publicKeyFromPem(k.publicKey), priv: forge.pki.privateKeyFromPem(k.privateKey), pem: k.privateKey }; };
  const ca = pair(), leaf = pair();
  const caKeyId = forge.pki.getPublicKeyFingerprint(ca.pub, { type: 'RSAPublicKey' }).getBytes();
  const name = [{ name: 'commonName', value: 'ConsentProof throwaway test CA' }];
  const cert = (/** @type {any} */ pub, /** @type {any[]} */ subject, /** @type {any[]} */ ext) => {
    const c = forge.pki.createCertificate();
    c.publicKey = pub; c.serialNumber = `01${randomBytes(8).toString('hex')}`;
    c.validity.notBefore = new Date(Date.now() - 864e5); c.validity.notAfter = new Date(Date.now() + 7 * 864e5);
    c.setSubject(subject); c.setIssuer(name); c.setExtensions(ext); c.sign(ca.priv, forge.md.sha256.create());
    return forge.pki.certificateToPem(c);
  };
  const caPem = cert(ca.pub, name, [{ name: 'basicConstraints', cA: true, critical: true }, { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true }, { name: 'subjectKeyIdentifier' }]);
  /** @type {Map<string, import('node:tls').SecureContext>} */
  const cache = new Map();
  return {
    caPem,
    /** @param {string} host */
    context(host) {
      let ctx = cache.get(host);
      if (!ctx) {
        const ip = /^[\d.]+$|:/.test(host);
        const pem = cert(leaf.pub, [{ name: 'commonName', value: host.slice(0, 63) }], [{ name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, critical: true }, { name: 'extKeyUsage', serverAuth: true }, { name: 'subjectAltName', altNames: [ip ? { type: 7, ip: host } : { type: 2, value: host }] }, { name: 'authorityKeyIdentifier', keyIdentifier: caKeyId }]);
        ctx = createSecureContext({ key: leaf.pem, cert: pem + caPem });
        cache.set(host, ctx);
      }
      return ctx;
    },
  };
}
