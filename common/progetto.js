// Versione, link e «Cerca aggiornamento». Le due fonti sono version.json e links.json, nella radice del repository.
import { readFileSync } from 'node:fs';
import { config } from './config.js';

const leggi = (nome) => JSON.parse(readFileSync(new URL(`../${nome}`, import.meta.url), 'utf8'));
const OSPITI = { github: ['github.com'], discord: ['discord.gg', 'discord.com'], kofi: ['ko-fi.com'] };
const DODICI_ORE = 12 * 60 * 60 * 1000;
const UN_MINUTO = 60 * 1000;

export const nomeApp = 'PlaylistScrubber';
export const { version: versione } = leggi('version.json');

/** Ogni voce si controlla da sola: una sbagliata resta al valore di riserva, le altre passano. */
export function linkValidi(dati, riserva = {}) {
  const buoni = { ...riserva };
  for (const [chiave, ospiti] of Object.entries(OSPITI)) {
    const voce = dati?.links?.[chiave];
    if (!voce || typeof voce.url !== 'string') continue;
    let indirizzo;
    try {
      indirizzo = new URL(voce.url);
    } catch {
      continue;
    }
    if (indirizzo.protocol !== 'https:' || !ospiti.includes(indirizzo.hostname)) continue;
    buoni[chiave] = { url: indirizzo.href.replace(/\/$/, ''), enabled: voce.enabled !== false, label: String(voce.label ?? buoni[chiave]?.label ?? chiave).slice(0, 40) };
  }
  return buoni;
}

const diSerie = linkValidi(leggi('links.json'));
let correnti = diSerie;
let lettiAlle = 0;
let ultimoControllo = 0;
let ultimoEsito = null;

export const link = () => correnti;

const deposito = () => new URL(diSerie.github.url).pathname.slice(1);

async function prendi(nome) {
  const risposta = await fetch(`${config.depositi}/${deposito()}/main/${nome}`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!risposta.ok) throw Object.assign(new Error(`risposta ${risposta.status}`), { stato: risposta.status });
  return risposta.json();
}

/** I link si rileggono al massimo ogni 12 ore. Se GitHub non risponde restano quelli di prima. */
export async function aggiornaLink(forza = false) {
  if (!forza && Date.now() - lettiAlle < DODICI_ORE) return;
  lettiAlle = Date.now();
  try {
    correnti = linkValidi(await prendi('links.json'), diSerie);
  } catch {
    // Senza rete valgono i link già noti.
  }
}

/** -1, 0 o 1 come in un ordinamento; le versioni sono x.y.z. */
export function confronta(a, b) {
  const [x, y] = [a, b].map((v) => String(v).split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1;
  return 0;
}

function spiega(errore) {
  if (errore.stato === 404) return 'version.json non si trova: il repository è privato oppure ha un altro nome (si cambia in links.json).';
  if (errore.stato === 403 || errore.stato === 429) return 'GitHub chiede di aspettare: riprova tra qualche minuto.';
  if (errore.stato) return `GitHub ha risposto con un errore (${errore.stato}).`;
  return 'GitHub non è raggiungibile da qui.';
}

/** Un controllo al minuto: premendo di nuovo prima, si rivede l'ultimo esito. */
export async function cercaAggiornamento() {
  if (ultimoEsito && Date.now() - ultimoControllo < UN_MINUTO) return ultimoEsito;
  ultimoControllo = Date.now();
  await aggiornaLink(true);
  try {
    const nuova = await prendi('version.json');
    if (!/^\d+\.\d+\.\d+$/.test(nuova?.version)) throw new Error('versione illeggibile');
    const note = (Array.isArray(nuova.notes) ? nuova.notes : []).slice(0, 12).map((n) => String(n).slice(0, 300));
    ultimoEsito = { stato: confronta(versione, nuova.version) < 0 ? 'nuova' : 'attuale', versione: nuova.version, note };
  } catch (errore) {
    ultimoEsito = { stato: 'errore', messaggio: spiega(errore) };
  }
  return ultimoEsito;
}

/** Solo per le prove. */
export function azzera() {
  correnti = diSerie;
  lettiAlle = ultimoControllo = 0;
  ultimoEsito = null;
}
