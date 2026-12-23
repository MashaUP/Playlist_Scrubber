// Stato del sistema, «Cerca aggiornamento» e report da copiare in una segnalazione.
import mongoose from 'mongoose';
import { config, configurato } from '../../common/config.js';
import { Pulizia, STATI } from '../../common/modelli.js';
import { cercaAggiornamento, nomeApp, versione } from '../../common/progetto.js';
import { ultimiErrori } from '../registro.js';
import { conSessione } from '../risposte.js';

async function raccogli(utente, coda) {
  const [messaggi, conteggi] = await Promise.all([
    coda.stato(),
    Promise.all(Object.values(STATI).map(async (stato) => [stato, await Pulizia.countDocuments({ utente: utente._id, stato })])),
  ]);
  return {
    nodo: config.nodo,
    database: mongoose.connection.readyState === 1,
    coda: messaggi,
    servizi: ['spotify', 'youtube'].map((s) => ({ nome: s === 'spotify' ? 'Spotify' : 'YouTube', acceso: configurato(s), collegato: Boolean(utente[s]?.accesso) })),
    pulizie: Object.fromEntries(conteggi),
    errori: ultimiErrori(),
  };
}

/** Solo conteggi e stati: mai nomi, token, chiavi, link o titoli delle playlist. */
export function componiReport(s) {
  return [
    `${nomeApp} ${versione}`,
    `Nodo: ${s.nodo}, Node.js ${process.version}`,
    `Database: ${s.database ? 'ok' : 'scollegato'}`,
    `Coda: ${s.coda ? `ok, in attesa ${s.coda.attesa}, lavoratori ${s.coda.lavoratori}` : 'scollegata'}`,
    ...s.servizi.map((v) => `${v.nome}: ${v.acceso ? 'chiavi presenti' : 'chiavi mancanti'}, ${v.collegato ? 'collegato' : 'non collegato'}`),
    `Pulizie: ${Object.entries(s.pulizie).map(([stato, n]) => `${stato} ${n}`).join(', ')}`,
    `Ultimi errori del nodo: ${s.errori.length ? '' : 'nessuno'}`,
    ...s.errori.map((e) => `  ${e.quando} ${e.dove} ${e.tipo}`),
  ].join('\n');
}

export function rotteStato(app, coda) {
  const mostra = async (req, res, aggiornamento) => {
    const stato = await raccogli(req.utente, coda);
    res.render('stato', { titolo: 'Stato', stato, report: componiReport(stato), aggiornamento });
  };
  app.get('/stato', conSessione, (req, res) => mostra(req, res, null));
  // Niente reindirizzamento: la pagina dopo potrebbe arrivare dall'altro nodo, che non conosce l'esito.
  app.post('/stato', conSessione, async (req, res) => mostra(req, res, await cercaAggiornamento()));
  app.get('/api-docs', (req, res) => res.render('api', { titolo: 'API', indirizzo: config.indirizzo }));
}
