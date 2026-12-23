// Spotify Web API: https://developer.spotify.com/documentation/web-api
// Dal 2026 le voci di una playlist stanno in /playlists/{id}/items, non più in /tracks.
import { config } from '../config.js';
import { chiama, ErroreServizio } from './http.js';

const PER_PAGINA = 50;
const PER_CANCELLAZIONE = 100;
const PERMESSI = 'playlist-read-private playlist-modify-private playlist-modify-public';

export const nome = 'Spotify';
export const ritorno = () => `${config.indirizzo}/oauth/spotify/callback`;

export function indirizzoAccesso(stato) {
  const parametri = new URLSearchParams({
    client_id: config.spotify.id,
    response_type: 'code',
    redirect_uri: ritorno(),
    scope: PERMESSI,
    state: stato,
  });
  return `${config.spotify.accesso}/authorize?${parametri}`;
}

const chiediToken = (modulo) =>
  chiama(`${config.spotify.accesso}/api/token`, { metodo: 'POST', modulo, basic: `${config.spotify.id}:${config.spotify.chiave}` });

export const scambiaCodice = (codice) => chiediToken({ grant_type: 'authorization_code', code: codice, redirect_uri: ritorno() });
export const rinnova = (token) => chiediToken({ grant_type: 'refresh_token', refresh_token: token });
// Spotify non ha un indirizzo per revocare: l'utente lo fa da spotify.com/account/apps.
export const revoca = async () => {};

/** Accetta il link (anche con /intl-it/), l'URI spotify:playlist:… o il codice da solo. */
export function leggiPlaylist(testo) {
  const t = String(testo ?? '').trim();
  const trovato =
    t.match(/^https?:\/\/open\.spotify\.com\/(?:intl-[a-z]{2,}\/)?playlist\/([A-Za-z0-9]{22})(?:[/?#]|$)/) ??
    t.match(/^spotify:playlist:([A-Za-z0-9]{22})$/) ??
    t.match(/^([A-Za-z0-9]{22})$/);
  return trovato?.[1] ?? null;
}

/**
 * Un brano è sparito quando Spotify dice che non si può ascoltare nel mercato dell'utente.
 * Restano fuori i file locali e i blocchi che dipendono dall'account (contenuti espliciti, piano gratuito).
 */
export function giudica(voce) {
  const brano = voce.item ?? voce.track ?? null;
  if (voce.is_local || brano?.is_local) return 'presente';
  if (brano === null) return 'vuota';
  if (brano.is_playable !== false) return 'presente';
  const motivo = brano.restrictions?.reason;
  return motivo && motivo !== 'market' ? 'presente' : 'sparita';
}

function titolo(brano) {
  const artisti = (brano.artists ?? []).map((a) => a.name).filter(Boolean).join(', ');
  return [brano.name || 'Senza titolo', artisti].filter(Boolean).join(' · ');
}

/** Il contenuto si vede solo delle proprie playlist. Lo stesso 403 arriva se l'applicazione non è in regola con Spotify. */
function spiega(errore) {
  if (errore.stato !== 403) return errore;
  return new ErroreServizio(
    'non lascia leggere questa playlist. Deve essere tua; se lo è, controlla nel pannello di Spotify che il tuo account sia tra gli utenti dell\'applicazione e che chi l\'ha creata abbia Premium',
    { stato: 403, motivo: 'lettura' },
  );
}

/** Legge tutta la playlist prima di toccarla: togliendo mentre si sfoglia, le pagine scorrono e si salta qualcosa. */
export async function esamina(token, playlist) {
  const spariti = new Map();
  let controllati = 0;
  let bloccati = 0;
  for (let da = 0; ; da += PER_PAGINA) {
    const parametri = new URLSearchParams({ limit: PER_PAGINA, offset: da, market: config.mercato, additional_types: 'track,episode' });
    const pagina = await chiama(`${config.spotify.api}/playlists/${playlist}/items?${parametri}`, { token: await token() }).catch((e) => { throw spiega(e); });
    const voci = pagina?.items;
    if (!Array.isArray(voci)) throw spiega({ stato: 403 });
    for (const voce of voci) {
      controllati++;
      const esito = giudica(voce);
      if (esito === 'vuota') bloccati++;
      if (esito === 'sparita') {
        const brano = voce.item ?? voce.track;
        // Se Spotify ha sostituito il brano con uno equivalente, nella playlist c'è quello di partenza.
        const uri = brano.linked_from?.uri ?? brano.uri;
        if (!uri) bloccati++;
        else spariti.set(uri, { titolo: titolo(brano), volte: (spariti.get(uri)?.volte ?? 0) + 1 });
      }
    }
    if (!voci.length || !pagina.next) break;
  }
  // Spotify toglie un brano per codice, cioè tutte le sue copie insieme.
  return { controllati, bloccati, spariti: [...spariti].map(([codice, b]) => ({ codice, titolo: b.volte > 1 ? `${b.titolo} (${b.volte} volte)` : b.titolo })) };
}

/** Toglie i brani a gruppi di 100. `dopo` riceve quelli tolti, così il progresso resta anche se ci si ferma a metà. */
export async function togli(token, playlist, spariti, dopo) {
  for (let i = 0; i < spariti.length; i += PER_CANCELLAZIONE) {
    const gruppo = spariti.slice(i, i + PER_CANCELLAZIONE);
    await chiama(`${config.spotify.api}/playlists/${playlist}/items`, {
      metodo: 'DELETE',
      token: await token(),
      json: { items: gruppo.map((b) => ({ uri: b.codice })) },
    });
    await dopo(gruppo);
  }
}
