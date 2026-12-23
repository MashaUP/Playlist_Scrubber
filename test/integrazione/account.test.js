import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { apriAmbiente } from './ambiente.js';

let amb;
before(async () => { amb = await apriAmbiente(); });
after(() => amb.chiudi());

const PASSWORD = 'password-di-prova';

test('iscrizione, uscita e accesso dalle pagine', async () => {
  const v = await amb.utente('giro.completo');
  let pagina = await v.apri('/');
  assert.match(pagina.testo, /Pulisci una playlist/);
  pagina = await v.apri('/oauth/logout', { metodo: 'POST' });
  assert.match(pagina.testo, /Crea un account/);
  pagina = await v.apri('/oauth/login', { metodo: 'POST', modulo: { uname: 'giro.completo', pword: PASSWORD } });
  assert.match(pagina.testo, /Pulisci una playlist/);
});

test('la password è cifrata e la sessione cambia a ogni accesso', async () => {
  const v = await amb.utente('sessione');
  const prima = v.biscotti.get('sessione');
  await v.apri('/oauth/logout', { metodo: 'POST' });
  await v.apri('/oauth/login', { metodo: 'POST', modulo: { uname: 'sessione', pword: PASSWORD } });
  assert.notEqual(v.biscotti.get('sessione'), prima);
  const u = await amb.modelli.Utente.findOne({ uname: 'sessione' });
  assert.match(u.pword, /^\$2[aby]\$12\$/);
});

test('un cookie user_id non fa entrare al posto di un altro', async () => {
  // Era il difetto più grave della versione dell'esame: bastava scrivere l'id di qualcuno nel cookie.
  await amb.utente('vittima');
  const { _id } = await amb.modelli.Utente.findOne({ uname: 'vittima' });
  const ladro = amb.visitatore();
  ladro.biscotti.set('user_id', String(_id));
  assert.equal((await ladro.apri('/user/data', { segui: false })).dove, '/oauth');
});

test('nome già preso, dati mancanti e password corta hanno un messaggio chiaro', async () => {
  await amb.utente('doppione');
  const v = amb.visitatore();
  const prova = (modulo) => v.apri('/oauth/signup', { metodo: 'POST', modulo });
  let r = await prova({ uname: 'doppione', pword: PASSWORD });
  assert.equal(r.stato, 409);
  assert.match(r.testo, /già preso/);
  assert.match(r.testo, /value="doppione"/, 'il nome scritto resta nel campo');
  r = await prova({ uname: 'nuovo', pword: 'corta' });
  assert.equal(r.stato, 400);
  assert.match(r.testo, /almeno 8 caratteri/);
  r = await prova({ uname: '<script>', pword: PASSWORD });
  assert.equal(r.stato, 400);
  assert.ok(!r.testo.includes('<script>'), 'quello che scrive l\'utente non diventa codice');
  assert.equal((await prova({})).stato, 400);
});

test('un operatore di MongoDB al posto della password non fa entrare', async () => {
  await amb.utente('operatori');
  const r = await amb.api('/oauth/login/api', { metodo: 'POST', corpo: { uname: { $gt: '' }, pword: { $gt: '' } } });
  assert.equal(r.stato, 400);
});

test('API: token valido, mancante, falso', async () => {
  await amb.utente('api');
  const token = await amb.token('api');
  assert.equal((await amb.api('/api/test', { token })).stato, 200);
  assert.equal((await amb.api('/api/test')).stato, 401);
  assert.equal((await amb.api('/api/test', { token: token + 'x' })).stato, 401);
  const { dati } = await amb.api('/user/data/api', { token });
  assert.deepEqual(dati, { uname: 'api', spotify_has_permission: false, youtube_has_permission: false }, 'niente password né token nella risposta');
});

test('API: iscrizione, doppione ed eliminazione', async () => {
  const corpo = { uname: 'da.api', pword: PASSWORD };
  assert.equal((await amb.api('/oauth/signup/api', { metodo: 'POST', corpo })).stato, 200);
  assert.equal((await amb.api('/oauth/signup/api', { metodo: 'POST', corpo })).stato, 409);
  assert.equal((await amb.api('/oauth/delete/api', { metodo: 'DELETE', corpo: { ...corpo, pword: 'sbagliata' } })).stato, 401);
  assert.equal((await amb.api('/oauth/delete/api', { metodo: 'DELETE', corpo })).stato, 200);
  assert.equal(await amb.modelli.Utente.exists({ uname: 'da.api' }), null);
});

test('eliminare l\'account chiede la password, revoca Google e cancella tutto', async () => {
  const v = await amb.utente('addio', ['spotify', 'youtube']);
  const { _id } = await amb.modelli.Utente.findOne({ uname: 'addio' });
  await amb.modelli.Pulizia.create({ utente: _id, servizio: 'spotify', playlist: 'x' });
  let r = await v.apri('/oauth/delete', { metodo: 'POST', modulo: { pword: 'sbagliata' } });
  assert.match(r.testo, /Password sbagliata/);
  assert.ok(await amb.modelli.Utente.exists({ _id }));
  r = await v.apri('/oauth/delete', { metodo: 'POST', modulo: { pword: PASSWORD } });
  assert.match(r.testo, /Crea un account/);
  assert.equal(await amb.modelli.Utente.exists({ _id }), null);
  assert.equal(await amb.modelli.Pulizia.countDocuments({ utente: _id }), 0);
  assert.ok(amb.finti.chiamate.some((c) => c.rotta === 'POST /google/revoke'));
});

test('un account cancellato altrove non lascia la pagina a girare a vuoto', async () => {
  const v = await amb.utente('fantasma');
  await amb.modelli.Utente.deleteOne({ uname: 'fantasma' });
  assert.match((await v.apri('/user/data')).testo, /Nome utente/);
  assert.match((await v.apri('/')).testo, /Come funziona/);
});

test('dopo 10 password sbagliate l\'accesso si ferma', async () => {
  let r;
  for (let i = 0; i < 11; i++) r = await amb.api('/oauth/login/api', { metodo: 'POST', corpo: { uname: 'chiunque', pword: 'sbagliata' } });
  assert.equal(r.stato, 429);
  assert.match(r.dati.message, /Troppi tentativi/);
});

test('indirizzi: localhost porta a BASE_URL, le pagine assenti danno 404', async () => {
  const r = await fetch(amb.base.replace('127.0.0.1', 'localhost') + '/oauth?a=1', { redirect: 'manual' }).catch(() => null);
  if (r) assert.equal(r.headers.get('location'), `${amb.base}/oauth?a=1`);
  const v = amb.visitatore();
  assert.equal((await v.apri('/non-esiste')).stato, 404);
  for (const vecchia of ['/amqptest', '/spotify/rmqtest', '/models/User.js']) assert.equal((await v.apri(vecchia)).stato, 404, vecchia);
  assert.equal((await amb.api('/salute')).dati.coda, 'ok');
});

test('le intestazioni di sicurezza ci sono e la pagina non ha codice in linea', async () => {
  const r = await amb.visitatore().apri('/');
  assert.match(r.intestazioni.get('content-security-policy'), /default-src 'self'/);
  assert.equal(r.intestazioni.get('x-powered-by'), null);
  assert.ok(!/<script(?![^>]*src=)|\son\w+=|style="/.test(r.testo));
});
