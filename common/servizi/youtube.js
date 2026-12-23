// YouTube Data API v3: https://developers.google.com/youtube/v3/docs
import { config } from '../config.js';
import { chiama, ErroreServizio } from './http.js';

const PER_PAGINA = 50;
const PERMESSI = 'https://www.googleapis.com/auth/youtube';

export const nome = 'YouTube';
export const ritorno = () => `${config.indirizzo}/oauth/google/login`;

export function indirizzoAccesso(stato) {
  const parametri = new URLSearchParams({
    client_id: config.youtube.id,
    response_type: 'code',
    redirect_uri: ritorno(),
    scope: PERMESSI,
    state: stato,
    // Senza questi due Google non consegna il token di rinnovo e dopo un'ora bisognerebbe ricollegarsi.
    access_type: 'offline',
    prompt: 'consent',
  });
  return `${config.youtube.accesso}?${parametri}`;
}

const chiediToken = (modulo) =>
  chiama(`${config.youtube.oauth}/token`, { metodo: 'POST', modulo: { client_id: config.youtube.id, client_secret: config.youtube.chiave, ...modulo } });

export const scambiaCodice = (codice) => chiediToken({ grant_type: 'authorization_code', code: codice, redirect_uri: ritorno() });
export const rinnova = (token) => chiediToken({ grant_type: 'refresh_token', refresh_token: token });
export const revoca = (token) => chiama(`${config.youtube.oauth}/revoke`, { metodo: 'POST', modulo: { token } });

/** Accetta un link di YouTube o YouTube Music con «list=» oppure il codice da solo. */
export function leggiPlaylist(testo) {
  const t = String(testo ?? '').trim();
  let codice = t;
  if (/^https?:\/\//.test(t)) {
    let link;
    try {
      link = new URL(t);
    } catch {
      return null;
    }
    if (!/(^|\.)youtube\.com$|^youtu\.be$/.test(link.hostname)) return null;
    codice = link.searchParams.get('list') ?? '';
  }
  return /^[A-Za-z0-9_-]{12,64}$/.test(codice) ? codice : null;
}

/** Google risponde 403 per ragioni diverse: la quota finita non è un permesso mancante. */
function spiega(errore) {
  if (errore instanceof ErroreServizio && ['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded'].includes(errore.motivo)) {
    return new ErroreServizio('ha finito le richieste di oggi per questa applicazione: riprova domani', { stato: 403, motivo: 'quota' });
  }
  return errore;
}

const interroga = (percorso, opzioni) => chiama(`${config.youtube.api}/${percorso}`, opzioni).catch((e) => { throw spiega(e); });

/**
 * Un video è sparito quando l'elenco dei video non lo restituisce più: cancellato, oppure privato di qualcun altro.
 * Guardare solo «privato» nella playlist toglierebbe anche i video privati dell'utente, che lui può vedere.
 */
export async function esamina(token, playlist) {
  const spariti = [];
  let controllati = 0;
  let pagina = '';
  do {
    const parametri = new URLSearchParams({ part: 'snippet,contentDetails', playlistId: playlist, maxResults: PER_PAGINA });
    if (pagina) parametri.set('pageToken', pagina);
    const dati = await interroga(`playlistItems?${parametri}`, { token: await token() });
    const voci = (dati?.items ?? []).filter((v) => v.contentDetails?.videoId);
    controllati += voci.length;
    if (voci.length) {
      const codici = [...new Set(voci.map((v) => v.contentDetails.videoId))];
      const video = await interroga(`videos?${new URLSearchParams({ part: 'id', id: codici.join(','), maxResults: PER_PAGINA })}`, { token: await token() });
      const esistono = new Set((video?.items ?? []).map((v) => v.id));
      for (const v of voci) {
        if (!esistono.has(v.contentDetails.videoId)) spariti.push({ codice: v.id, titolo: `${v.snippet?.title || 'Senza titolo'} (${v.contentDetails.videoId})` });
      }
    }
    pagina = dati?.nextPageToken ?? '';
  } while (pagina);
  return { controllati, bloccati: 0, spariti };
}

/** YouTube toglie una voce per volta. Una voce già sparita (404) vale come tolta. */
export async function togli(token, playlist, spariti, dopo) {
  for (const voce of spariti) {
    try {
      await interroga(`playlistItems?${new URLSearchParams({ id: voce.codice })}`, { metodo: 'DELETE', token: await token() });
    } catch (errore) {
      if (errore.stato !== 404) throw errore;
    }
    await dopo([voce]);
  }
}
