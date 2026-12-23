// Piccoli aiuti comuni alle rotte: chi chiama vuole JSON o una pagina? E chi è?
import jwt from 'jsonwebtoken';
import { chiavePer } from '../common/cifra.js';
import { Utente } from '../common/modelli.js';

/** Le rotte dell'API finiscono con /api; il resto è per il browser. */
export const vuoleJson = (req) => /\/api$|^\/api\/|^\/salute$/.test(req.path);

export function rispondiErrore(req, res, stato, messaggio) {
  if (vuoleJson(req)) return res.status(stato).json({ message: messaggio });
  return res.status(stato).render('errore', { titolo: 'Errore', stato, messaggio });
}

/** Porta a una pagina che mostra un messaggio. tipo: 'bene' o 'male'. */
export function tornaCon(req, res, dove, tipo, testo) {
  req.session.avviso = { tipo, testo };
  req.session.save(() => res.redirect(303, dove));
}

/** Pagine: serve una sessione aperta. */
export function conSessione(req, res, next) {
  if (req.utente) return next();
  if (req.method === 'GET') return res.redirect(303, '/oauth');
  tornaCon(req, res, '/oauth', 'male', 'Entra per continuare.');
}

export const creaToken = (utente) => jwt.sign({ id: String(utente._id) }, chiavePer('api'), { expiresIn: 3600, algorithm: 'HS256' });

/** API: serve il token di /oauth/login/api nell'intestazione x-access-token. */
export async function conToken(req, res, next) {
  const token = req.get('x-access-token');
  if (!token) return rispondiErrore(req, res, 401, 'Token non fornito.');
  let id;
  try {
    ({ id } = jwt.verify(token, chiavePer('api'), { algorithms: ['HS256'] }));
  } catch {
    return rispondiErrore(req, res, 401, 'Token non valido o scaduto.');
  }
  req.utente = await Utente.findById(id);
  if (!req.utente) return rispondiErrore(req, res, 401, 'Account non trovato.');
  next();
}
