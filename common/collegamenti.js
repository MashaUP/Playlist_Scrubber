// I collegamenti di un utente con Spotify e YouTube: salvarli, tenerli validi, cancellarli.
import { cifra, decifra } from './cifra.js';
import { Utente } from './modelli.js';
import { ErroreServizio } from './servizi/http.js';
import * as spotify from './servizi/spotify.js';
import * as youtube from './servizi/youtube.js';

export const servizi = { spotify, youtube };

const MARGINE_MS = 60_000;

export async function salvaCollegamento(utente, servizio, dati) {
  if (!dati?.access_token) throw new ErroreServizio('non ha dato il permesso');
  const campi = {
    [`${servizio}.accesso`]: cifra(dati.access_token),
    [`${servizio}.scade`]: new Date(Date.now() + (Number(dati.expires_in) || 3600) * 1000),
  };
  // Al rinnovo il token di rinnovo spesso non torna: si tiene quello di prima.
  if (dati.refresh_token) campi[`${servizio}.rinnovo`] = cifra(dati.refresh_token);
  await Utente.updateOne({ _id: utente }, { $set: campi });
}

const ricollega = () => new ErroreServizio('non ha più il tuo permesso: ricollega l\'account', { stato: 401, motivo: 'ricollega' });

/** Restituisce un token valido, rinnovandolo se scade entro un minuto. */
export async function tokenValido(idUtente, servizio) {
  const utente = await Utente.findById(idUtente);
  const c = utente?.[servizio];
  if (!c?.accesso) throw ricollega();
  if (c.scade > Date.now() + MARGINE_MS) {
    const token = decifra(c.accesso);
    if (token) return token;
  }
  const rinnovo = c.rinnovo && decifra(c.rinnovo);
  if (!rinnovo) throw ricollega();
  let dati;
  try {
    dati = await servizi[servizio].rinnova(rinnovo);
  } catch (errore) {
    // invalid_grant: l'utente ha tolto il permesso dal suo account.
    if (errore.stato === 400 || errore.stato === 401) {
      await dimentica(idUtente, servizio);
      throw ricollega();
    }
    throw errore;
  }
  await salvaCollegamento(idUtente, servizio, dati);
  return dati.access_token;
}

const dimentica = (idUtente, servizio) => Utente.updateOne({ _id: idUtente }, { $unset: { [servizio]: '' } });

/** Cancella i token dal database e, dove si può, li revoca anche dal servizio. */
export async function scollega(idUtente, servizio) {
  const utente = await Utente.findById(idUtente);
  const cifrato = utente?.[servizio]?.rinnovo ?? utente?.[servizio]?.accesso;
  const token = cifrato && decifra(cifrato);
  await dimentica(idUtente, servizio);
  if (token) await servizi[servizio].revoca(token).catch(() => {});
}
