// Il lavoro vero: legge la playlist, trova le voci sparite, le toglie e racconta com'è andata.
import { setTimeout as attendi } from 'node:timers/promises';
import { Pulizia, STATI, Utente } from '../common/modelli.js';
import { servizi, tokenValido } from '../common/collegamenti.js';

const TENTATIVI = 3;
const ATTESA_MASSIMA_S = 60;

/** Traduce l'errore in una frase per l'utente. */
function racconta(errore, nome) {
  if (errore.name !== 'ErroreServizio') return 'Errore interno: riprova.';
  if (errore.stato === 404) return `${nome} non trova la playlist: controlla il link e che sia tua o pubblica.`;
  if (errore.stato === 401 && errore.motivo !== 'ricollega') return `${nome} non accetta più il collegamento: ricollega l'account.`;
  if (errore.stato === 403 && !['quota', 'lettura'].includes(errore.motivo)) return `${nome} non permette di modificare questa playlist: puoi pulire solo le tue.`;
  if (errore.stato === 429) return `${nome} chiede di aspettare: riprova più tardi.`;
  return `${nome} ${errore.message}.`;
}

/**
 * Restituisce 'fatto' (anche se è andata male: il motivo è scritto nella richiesta) oppure 'riprova'.
 *
 * RabbitMQ può consegnare lo stesso messaggio due volte, per esempio se si riavvia mentre un lavoratore è all'opera.
 * Per questo ogni scrittura è una sola operazione di MongoDB, vale solo se la richiesta è ancora aperta e, ripetuta,
 * dà lo stesso risultato.
 */
export async function pulisci(id, { segnale, secondo = 1000 } = {}) {
  const aggiorna = (cambi) => Pulizia.updateOne({ _id: id, aperta: true }, cambi);
  const concludi = (errore) => aggiorna({ $set: { stato: errore ? STATI.fallita : STATI.finita, aperta: false, conclusa: new Date(), ...(errore && { errore }) } });

  const pulizia = await Pulizia.findOneAndUpdate({ _id: id, aperta: true }, { $set: { stato: STATI.corso }, $inc: { tentativi: 1 } }, { returnDocument: 'after' })
    .catch((errore) => { if (errore.name === 'CastError') return null; throw errore; });
  if (!pulizia) return 'fatto';
  // L'utente può aver cancellato l'account mentre la richiesta era in coda.
  if (!(await Utente.exists({ _id: pulizia.utente }))) {
    await pulizia.deleteOne();
    return 'fatto';
  }
  // Il messaggio è tornato in coda da solo: un lavoratore si è spento a metà, più volte.
  if (pulizia.tentativi > TENTATIVI) {
    await concludi('Il lavoro si è interrotto più volte: riprova.');
    return 'fatto';
  }

  const servizio = servizi[pulizia.servizio];
  const token = () => tokenValido(pulizia.utente, pulizia.servizio);
  try {
    const { controllati, bloccati, spariti } = await servizio.esamina(token, pulizia.playlist);
    const tolte = pulizia.rimossi.map(({ codice, titolo }) => ({ codice, titolo }));
    if (!pulizia.anteprima) {
      // Al tentativo di prima c'erano e ora no: erano stati tolti, mancava solo la risposta.
      const note = new Set([...tolte, ...spariti].map((v) => v.codice));
      tolte.push(...pulizia.trovati.filter((v) => !note.has(v.codice)).map(({ codice, titolo }) => ({ codice, titolo })));
    }
    await aggiorna({ $set: { controllati: Math.max(controllati, pulizia.controllati), bloccati, trovati: [...tolte, ...spariti] }, $addToSet: { rimossi: { $each: tolte } } });
    if (!pulizia.anteprima) await servizio.togli(token, pulizia.playlist, spariti, (gruppo) => aggiorna({ $addToSet: { rimossi: { $each: gruppo } } }));
    await concludi();
    console.log(`Richiesta ${id}: ${controllati} voci, ${spariti.length} sparite${pulizia.anteprima ? ' (anteprima)' : ' e tolte'}`);
    return 'fatto';
  } catch (errore) {
    const attesa = errore.attesa || 2 ** pulizia.tentativi;
    if (errore.riprovabile && pulizia.tentativi < TENTATIVI && attesa <= ATTESA_MASSIMA_S) {
      console.warn(`Richiesta ${id}: ${servizio.nome} ${errore.message}, riprovo tra ${attesa} s`);
      await aggiorna({ $set: { stato: STATI.attesa } });
      // Se nel frattempo il lavoratore deve fermarsi, l'attesa finisce subito.
      await attendi(attesa * secondo, undefined, { signal: segnale }).catch(() => {});
      return 'riprova';
    }
    if (errore.name !== 'ErroreServizio') console.error(`Richiesta ${id}:`, errore);
    await concludi(racconta(errore, servizio.nome));
    return 'fatto';
  }
}
