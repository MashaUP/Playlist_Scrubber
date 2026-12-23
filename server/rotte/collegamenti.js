// Collegare e scollegare Spotify e YouTube con OAuth 2.0.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { configurato } from '../../common/config.js';
import { salvaCollegamento, scollega, servizi } from '../../common/collegamenti.js';
import { conSessione, conToken, tornaCon } from '../risposte.js';

const ROTTE = {
  spotify: { parti: '/oauth/spotify/login', torna: '/oauth/spotify/callback' },
  youtube: { parti: '/googlelogin/init', torna: '/oauth/google/login' },
};

const uguali = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function rotteCollegamenti(app) {
  for (const [servizio, { parti, torna }] of Object.entries(ROTTE)) {
    const { nome } = servizi[servizio];

    app.get(parti, conSessione, (req, res) => {
      if (!configurato(servizio)) return tornaCon(req, res, '/', 'male', `${nome} è spento: chi gestisce l'app non ha inserito le chiavi.`);
      // `state` torna indietro uguale: se manca o cambia, la risposta non viene da una nostra richiesta.
      const stato = randomBytes(24).toString('base64url');
      req.session.stati = { ...req.session.stati, [servizio]: stato };
      req.session.save(() => res.redirect(servizi[servizio].indirizzoAccesso(stato)));
    });

    app.get(torna, conSessione, async (req, res) => {
      const atteso = req.session.stati?.[servizio];
      delete req.session.stati?.[servizio];
      if (!uguali(req.query.state, atteso)) return tornaCon(req, res, '/', 'male', `Collegamento con ${nome} non riuscito: riprova da qui.`);
      if (typeof req.query.code !== 'string') return tornaCon(req, res, '/', 'male', `Non hai dato il permesso a ${nome}: niente è cambiato.`);
      try {
        await salvaCollegamento(req.utente._id, servizio, await servizi[servizio].scambiaCodice(req.query.code));
      } catch (errore) {
        console.warn(`${nome}: ${errore.message} ${errore.motivo ?? ''}`);
        return tornaCon(req, res, '/', 'male', `${nome} non ha completato il collegamento: riprova.`);
      }
      tornaCon(req, res, '/', 'bene', `${nome} collegato.`);
    });

    app.post(`/${servizio}/delete_access_data`, conSessione, async (req, res) => {
      await scollega(req.utente._id, servizio);
      tornaCon(req, res, '/user/data', 'bene', `${nome} scollegato: i permessi salvati sono stati cancellati.`);
    });

    app.delete(`/${servizio}/delete_access_data/api`, conToken, async (req, res) => {
      await scollega(req.utente._id, servizio);
      res.json({ message: `dati di ${nome} cancellati` });
    });
  }
}
