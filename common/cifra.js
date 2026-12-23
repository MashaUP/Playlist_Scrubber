// Da SECRET si ricava una chiave diversa per ogni uso: sessioni, token dell'API, permessi salvati.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { config } from './config.js';

const VERSIONE = 'v1';

export const chiavePer = (uso) => Buffer.from(hkdfSync('sha256', config.segreto, 'playlist-scrubber', uso, 32));

/** I permessi di Spotify e Google sono cifrati prima di finire nel database (AES-256-GCM). */
export function cifra(testo) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chiavePer('permessi'), iv);
  const dati = Buffer.concat([c.update(String(testo), 'utf8'), c.final()]);
  return [VERSIONE, ...[iv, c.getAuthTag(), dati].map((p) => p.toString('base64url'))].join('.');
}

/** Restituisce null se il testo è stato alterato o se SECRET è cambiato: in quel caso bisogna ricollegare il servizio. */
export function decifra(cifrato) {
  try {
    const [versione, ...parti] = String(cifrato).split('.');
    if (versione !== VERSIONE) return null;
    const [iv, firma, dati] = parti.map((p) => Buffer.from(p, 'base64url'));
    const d = createDecipheriv('aes-256-gcm', chiavePer('permessi'), iv, { authTagLength: 16 });
    d.setAuthTag(firma);
    return Buffer.concat([d.update(dati), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
