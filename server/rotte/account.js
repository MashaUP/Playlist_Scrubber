// Iscrizione, accesso, pagina dell'account, cancellazione.
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { configurato } from '../../common/config.js';
import { Pulizia, Utente } from '../../common/modelli.js';
import { scollega } from '../../common/collegamenti.js';
import { conSessione, conToken, creaToken, rispondiErrore, tornaCon } from '../risposte.js';

const COSTO = 12;
// Si confronta anche quando il nome non esiste: il tempo di risposta non deve rivelarlo.
const IMPRONTA_FINTA = bcrypt.hashSync('nessuno', COSTO);

const freno = (limite, opzioni) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: limite,
    standardHeaders: true,
    legacyHeaders: false,
    ...opzioni,
    handler: (req, res) => rispondiErrore(req, res, 429, 'Troppi tentativi. Aspetta un quarto d\'ora.'),
  });

/** Legge nome e password. Restituisce { uname, pword } oppure { errore }. */
function leggiCredenziali(corpo, { nuova = false } = {}) {
  const { uname, pword } = corpo ?? {};
  if (typeof uname !== 'string' || typeof pword !== 'string') return { errore: 'Servono nome utente e password.' };
  const nome = uname.trim().normalize('NFC');
  if (!nome || !pword) return { errore: 'Servono nome utente e password.' };
  if (nuova && !/^[\p{L}\p{N}._-]{3,40}$/u.test(nome)) return { errore: 'Il nome utente ha da 3 a 40 lettere, numeri, punti o trattini.' };
  if (nuova && pword.length < 8) return { errore: 'La password deve avere almeno 8 caratteri.' };
  // bcrypt guarda solo i primi 72 byte: meglio dirlo che ignorarlo.
  if (Buffer.byteLength(pword) > 72) return { errore: 'La password è troppo lunga: al massimo 72 caratteri.' };
  return { uname: nome, pword };
}

async function iscrivi(corpo) {
  const dati = leggiCredenziali(corpo, { nuova: true });
  if (dati.errore) return { stato: 400, errore: dati.errore };
  try {
    const utente = await Utente.create({ uname: dati.uname, pword: await bcrypt.hash(dati.pword, COSTO) });
    return { utente };
  } catch (errore) {
    if (errore.code === 11000) return { stato: 409, errore: 'Questo nome utente è già preso.' };
    throw errore;
  }
}

async function riconosci(corpo) {
  const dati = leggiCredenziali(corpo);
  if (dati.errore) return { stato: 400, errore: dati.errore };
  const utente = await Utente.findOne({ uname: dati.uname });
  const giusta = await bcrypt.compare(dati.pword, utente?.pword ?? IMPRONTA_FINTA);
  if (!utente || !giusta) return { stato: 401, errore: 'Nome utente o password sbagliati.' };
  return { utente };
}

export const disponibili = () => ({ spotify: configurato('spotify'), youtube: configurato('youtube') });

export const riassunto = (utente) => ({
  uname: utente.uname,
  spotify_has_permission: Boolean(utente.spotify?.accesso),
  youtube_has_permission: Boolean(utente.youtube?.accesso),
});

async function elimina(utente) {
  await Promise.all(['spotify', 'youtube'].filter((s) => utente[s]?.accesso).map((s) => scollega(utente._id, s)));
  await Pulizia.deleteMany({ utente: utente._id });
  await Utente.deleteOne({ _id: utente._id });
}

/** Una sessione nuova a ogni accesso: quella di prima non vale più. */
const apriSessione = (req, utente) =>
  new Promise((ok, ko) =>
    req.session.regenerate((errore) => {
      if (errore) return ko(errore);
      req.session.utente = String(utente._id);
      req.session.save((e) => (e ? ko(e) : ok()));
    }),
  );

export function rotteAccount(app) {
  // Per l'accesso contano solo le password sbagliate; per l'iscrizione ogni richiesta.
  const frenoAccesso = freno(10, { skipSuccessfulRequests: true });
  const frenoIscrizione = freno(40);
  const soloOspiti = (req, res, next) => (req.utente ? res.redirect(303, '/') : next());

  // Pagine
  app.get('/oauth', soloOspiti, (req, res) => res.render('accesso', { titolo: 'Accedi', nome: '', errore: null }));
  app.get('/oauth/signup', soloOspiti, (req, res) => res.render('iscrizione', { titolo: 'Crea un account', nome: '', errore: null }));

  app.post('/oauth/signup', frenoIscrizione, soloOspiti, async (req, res) => {
    const { utente, stato, errore } = await iscrivi(req.body);
    if (errore) return res.status(stato).render('iscrizione', { titolo: 'Crea un account', nome: String(req.body?.uname ?? ''), errore });
    await apriSessione(req, utente);
    tornaCon(req, res, '/', 'bene', 'Account creato. Collega Spotify o YouTube per cominciare.');
  });

  app.post('/oauth/login', frenoAccesso, soloOspiti, async (req, res) => {
    const { utente, stato, errore } = await riconosci(req.body);
    if (errore) return res.status(stato).render('accesso', { titolo: 'Accedi', nome: String(req.body?.uname ?? ''), errore });
    await apriSessione(req, utente);
    res.redirect(303, '/');
  });

  app.post('/oauth/logout', (req, res) =>
    req.session.destroy(() => {
      res.clearCookie('sessione');
      res.redirect(303, '/');
    }),
  );

  app.get('/user/data', conSessione, (req, res) =>
    res.render('account', { titolo: 'Il tuo account', utente: riassunto(req.utente), disponibili: disponibili() }),
  );

  app.post('/oauth/delete', frenoAccesso, conSessione, async (req, res) => {
    const pword = req.body?.pword;
    if (typeof pword !== 'string' || !(await bcrypt.compare(pword, req.utente.pword))) return tornaCon(req, res, '/user/data', 'male', 'Password sbagliata: l\'account è ancora qui.');
    await elimina(req.utente);
    req.session.destroy(() => {
      res.clearCookie('sessione');
      res.redirect(303, '/');
    });
  });

  // API
  app.post('/oauth/signup/api', frenoIscrizione, async (req, res) => {
    const { utente, stato, errore } = await iscrivi(req.body);
    if (errore) return rispondiErrore(req, res, stato, errore);
    res.json({ message: 'iscrizione riuscita', uname: utente.uname });
  });

  app.post('/oauth/login/api', frenoAccesso, async (req, res) => {
    const { utente, stato, errore } = await riconosci(req.body);
    if (errore) return rispondiErrore(req, res, stato, errore);
    res.json({ accessToken: creaToken(utente) });
  });

  app.delete('/oauth/delete/api', frenoAccesso, async (req, res) => {
    const { utente, stato, errore } = await riconosci(req.body);
    if (errore) return rispondiErrore(req, res, stato, errore);
    await elimina(utente);
    res.json({ message: 'account eliminato' });
  });

  app.get('/user/data/api', conToken, (req, res) => res.json(riassunto(req.utente)));
  app.get('/api/test', conToken, (req, res) => res.json({ message: 'token valido', uname: req.utente.uname }));
}
