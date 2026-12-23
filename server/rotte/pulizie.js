// Chiedere una pulizia e seguirla. La pagina risponde subito: il lavoro lungo lo fanno i lavoratori.
import mongoose from 'mongoose';
import { configurato } from '../../common/config.js';
import { Pulizia, STATI } from '../../common/modelli.js';
import { servizi } from '../../common/collegamenti.js';
import { conSessione, conToken, rispondiErrore, tornaCon } from '../risposte.js';
import { disponibili, riassunto } from './account.js';

const QUANTE = 10;
const SEI_ORE = 6 * 60 * 60 * 1000;

const titoli = (voci) => voci.map((v) => v.titolo);

const perApi = (p) => ({
  id: String(p._id),
  servizio: p.servizio,
  playlist: p.playlist,
  anteprima: p.anteprima,
  stato: p.stato,
  controllati: p.controllati,
  trovati: titoli(p.trovati),
  rimossi: titoli(p.rimossi),
  bloccati: p.bloccati,
  errore: p.errore ?? null,
  creata: p.creata,
  conclusa: p.conclusa ?? null,
});

async function ultime(utente) {
  await chiudiPerse(utente);
  return Pulizia.find({ utente }).sort({ creata: -1 }).limit(QUANTE);
}

/** Da un'anteprima si può proseguire solo se dopo non è successo altro sulla stessa playlist. */
function daConfermare(pulizie) {
  const viste = new Set();
  return pulizie.filter((p) => {
    const nuova = !viste.has(p.playlist);
    viste.add(p.playlist);
    return nuova && p.anteprima && p.stato === STATI.finita && p.trovati.length;
  });
}

const perPagina = (pulizie) => ({ pulizie, aperte: pulizie.some((p) => p.aperta), confermabili: daConfermare(pulizie), servizi });

/** Una richiesta ferma da 6 ore si è persa (per esempio la coda è stata svuotata): va chiusa, o bloccherebbe le successive. */
const chiudiPerse = (utente) =>
  Pulizia.updateMany(
    // `trusted`: questo operatore l'abbiamo scritto noi, non arriva da fuori.
    { utente, aperta: true, creata: mongoose.trusted({ $lt: new Date(Date.now() - SEI_ORE) }) },
    { stato: STATI.fallita, aperta: false, conclusa: new Date(), errore: 'La richiesta si è persa: inviala di nuovo.' },
  );

async function chiedi(coda, utente, servizio, testo, anteprima) {
  const { nome, leggiPlaylist } = servizi[servizio];
  if (!configurato(servizio)) return { stato: 503, errore: `${nome} è spento: mancano le chiavi dell'applicazione.` };
  if (!utente[servizio]?.accesso) return { stato: 403, errore: `Prima collega ${nome}.` };
  const playlist = leggiPlaylist(testo);
  if (!playlist) return { stato: 400, errore: `Questo non sembra il link di una playlist di ${nome}.` };
  await chiudiPerse(utente._id);

  let pulizia;
  try {
    pulizia = await Pulizia.create({ utente: utente._id, servizio, playlist, anteprima });
  } catch (errore) {
    if (errore.code === 11000) return { stato: 409, errore: 'Questa playlist è già in lavorazione.' };
    throw errore;
  }
  try {
    await coda.invia(pulizia._id);
  } catch (errore) {
    console.error('Invio alla coda non riuscito:', errore.message);
    await pulizia.deleteOne();
    return { stato: 503, errore: 'La coda non risponde: riprova tra poco.' };
  }
  return { pulizia };
}

const vero = (v) => v === true || ['1', 'true', 'on', 'si', 'sì'].includes(String(v ?? '').toLowerCase());

export function rottePulizie(app, coda) {
  app.get('/', async (req, res) => {
    if (!req.utente) return res.render('benvenuto', { titolo: null });
    res.render('home', { titolo: null, utente: riassunto(req.utente), disponibili: disponibili(), ...perPagina(await ultime(req.utente._id)) });
  });

  // Il pezzo di pagina con le pulizie: lo ricarica public/aggiorna.js finché ce n'è una aperta.
  app.get('/jobs', conSessione, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.render('parti/pulizie', perPagina(await ultime(req.utente._id)));
  });

  app.get('/jobs/api', conToken, async (req, res) => res.json((await ultime(req.utente._id)).map(perApi)));
  app.get('/jobs/:id/api', conToken, async (req, res) => {
    const pulizia = /^[a-f0-9]{24}$/.test(req.params.id) && (await Pulizia.findOne({ _id: req.params.id, utente: req.utente._id }));
    if (!pulizia) return rispondiErrore(req, res, 404, 'Pulizia non trovata.');
    res.json(perApi(pulizia));
  });

  for (const servizio of Object.keys(servizi)) {
    app.post(`/${servizio}/scrub_playlist`, conSessione, async (req, res) => {
      const { errore } = await chiedi(coda, req.utente, servizio, req.body?.playlist_id, vero(req.body?.anteprima));
      if (errore) return tornaCon(req, res, '/', 'male', errore);
      tornaCon(req, res, '/#pulizie', 'bene', 'Richiesta ricevuta: qui sotto vedi a che punto è.');
    });

    app.post(`/${servizio}/scrub_playlist/api`, conToken, async (req, res) => {
      const { pulizia, stato, errore } = await chiedi(coda, req.utente, servizio, req.body?.playlist_id, vero(req.body?.anteprima));
      if (errore) return rispondiErrore(req, res, stato, errore);
      res.status(202).json({ message: 'richiesta accettata', id: String(pulizia._id), segui: `/jobs/${pulizia._id}/api` });
    });
  }
}
