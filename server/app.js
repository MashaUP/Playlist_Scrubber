// L'applicazione Express, senza avviarla: così le prove usano la stessa app di produzione.
import path from 'node:path';
import express from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
import { MongoStore } from 'connect-mongo';
import { chiavePer } from '../common/cifra.js';
import { config } from '../common/config.js';
import { Utente } from '../common/modelli.js';
import { aggiornaLink, link, nomeApp, versione } from '../common/progetto.js';
import { annota } from './registro.js';
import { rispondiErrore, vuoleJson } from './risposte.js';
import { rotteAccount } from './rotte/account.js';
import { rotteCollegamenti } from './rotte/collegamenti.js';
import { rottePulizie } from './rotte/pulizie.js';
import { rotteStato } from './rotte/stato.js';

const qui = import.meta.dirname;
const UN_GIORNO = 24 * 60 * 60 * 1000;

export function creaApp({ coda }) {
  const app = express();
  const sicuro = config.indirizzo.startsWith('https:');
  const ospite = new URL(config.indirizzo).host;

  app.disable('x-powered-by');
  // Davanti c'è solo nginx: ci si fida di un passaggio, non di quello che scrive il visitatore.
  app.set('trust proxy', 1);
  app.set('view engine', 'ejs');
  app.set('views', path.join(qui, 'views'));
  Object.assign(app.locals, {
    nomeApp,
    versione,
    conta: (n, una, tante) => `${n} ${n === 1 ? una : tante}`,
    ora: (data) => data.toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Rome' }),
  });

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Nodo': config.nodo,
    });
    next();
  });

  // Controllo di salute per Docker: niente sessione, niente reindirizzamenti.
  app.get('/salute', (req, res) => {
    const database = mongoose.connection.readyState === 1;
    const messaggi = coda.pronto();
    res.status(database && messaggi ? 200 : 503).json({ nodo: config.nodo, versione, database: database ? 'ok' : 'scollegato', coda: messaggi ? 'ok' : 'scollegata' });
  });

  // Spotify non accetta «localhost»: chi arriva da lì passa a BASE_URL, altrimenti al ritorno la sessione non si trova.
  app.use((req, res, next) => {
    if (['GET', 'HEAD'].includes(req.method) && !vuoleJson(req) && req.get('host') !== ospite) return res.redirect(302, config.indirizzo + req.originalUrl);
    next();
  });

  app.use(express.static(path.join(qui, 'public'), { maxAge: '1d' }));
  app.use(express.json({ limit: '20kb' }));
  app.use(express.urlencoded({ extended: false, limit: '20kb' }));
  app.use(
    session({
      name: 'sessione',
      secret: chiavePer('sessioni').toString('hex'),
      resave: false,
      saveUninitialized: false,
      // SameSite=Lax: un altro sito non può inviare i moduli al posto dell'utente.
      cookie: { secure: sicuro, httpOnly: true, sameSite: 'lax', maxAge: UN_GIORNO },
      store: MongoStore.create({ client: mongoose.connection.getClient(), collectionName: 'sessioni', autoRemove: 'interval', autoRemoveInterval: 10 }),
    }),
  );

  // L'utente si rilegge a ogni pagina: un account cancellato altrove smette subito di valere.
  app.use(async (req, res, next) => {
    if (req.session.utente) {
      req.utente = await Utente.findById(req.session.utente);
      if (!req.utente) delete req.session.utente;
    }
    aggiornaLink();
    res.locals.collegato = Boolean(req.utente);
    res.locals.link = link();
    // Un messaggio si mostra una volta sola, alla pagina successiva (/jobs è solo un pezzo di pagina).
    res.locals.avviso = null;
    if (req.session.avviso && req.method === 'GET' && req.path !== '/jobs') {
      res.locals.avviso = req.session.avviso;
      delete req.session.avviso;
    }
    next();
  });

  rotteAccount(app);
  rotteCollegamenti(app);
  rottePulizie(app, coda);
  rotteStato(app, coda);

  app.use((req, res) => rispondiErrore(req, res, 404, 'Questa pagina non esiste.'));
  app.use((errore, req, res, next) => {
    if (res.headersSent) return next(errore);
    const stato = errore.status ?? errore.statusCode ?? 500;
    if (stato >= 500) {
      annota(req, errore);
      console.error(`${req.method} ${req.path}:`, errore);
    }
    res.locals.collegato ??= false;
    res.locals.link ??= link();
    res.locals.avviso ??= null;
    rispondiErrore(req, res, stato, stato >= 500 ? 'Qualcosa non ha funzionato. Riprova tra poco.' : 'La richiesta non è scritta bene.');
  });
  return app;
}
