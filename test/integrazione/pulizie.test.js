import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { apriAmbiente } from './ambiente.js';
import { SPOTIFY, SPOTIFY_ALTRUI, SPOTIFY_SANA, YOUTUBE } from '../finti/servizi.js';

let amb;
before(async () => { amb = await apriAmbiente(); });
beforeEach(() => amb.finti.azzera());
after(() => amb.chiudi());

const link = (codice) => `https://open.spotify.com/playlist/${codice}?si=prova`;
let quanti = 0;
/** Un utente con i collegamenti indicati e il suo token per l'API. */
async function utente(...servizi) {
  const nome = `utente-${++quanti}`;
  const v = await amb.utente(nome, servizi);
  return { v, nome, token: await amb.token(nome) };
}
const chiedi = (token, servizio, playlist_id, anteprima = false) => amb.api(`/${servizio}/scrub_playlist/api`, { metodo: 'POST', token, corpo: { playlist_id, anteprima } });

test('collegamento: i token finiscono cifrati nel database', async () => {
  const { v, nome } = await utente('spotify', 'youtube');
  const u = await amb.modelli.Utente.findOne({ uname: nome });
  for (const s of ['spotify', 'youtube']) for (const campo of ['accesso', 'rinnovo']) assert.match(u[s][campo], /^v1\./, `${s}.${campo}`);
  assert.match((await v.apri('/user/data')).testo, /Scollega Spotify[\s\S]*Scollega YouTube/);
});

test('collegamento: senza lo stato giusto la risposta non vale', async () => {
  const { v, nome } = await utente();
  for (const dove of ['/oauth/spotify/callback?code=x', '/oauth/spotify/callback?code=x&state=falso', '/oauth/google/login?code=x&state=falso'])
    assert.match((await v.apri(dove)).testo, /non riuscito/);
  assert.equal((await amb.modelli.Utente.findOne({ uname: nome })).spotify, undefined);
});

test('collegamento: chi dice di no lo vede scritto', async () => {
  const { v } = await utente();
  amb.finti.dati.negaPermesso = true;
  assert.match((await v.apri('/oauth/spotify/login')).testo, /Non hai dato il permesso a Spotify/);
});

test('richieste rifiutate: non collegato, link sbagliato, doppione', async () => {
  const { token } = await utente('spotify');
  assert.equal((await chiedi(token, 'youtube', YOUTUBE)).stato, 403);
  assert.equal((await chiedi(token, 'spotify', 'https://open.spotify.com/track/1')).stato, 400);
  assert.equal((await chiedi(token, 'spotify', link(SPOTIFY))).stato, 202);
  assert.equal((await chiedi(token, 'spotify', SPOTIFY)).stato, 409);
  assert.equal((await chiedi(undefined, 'spotify', SPOTIFY)).stato, 401);
  await amb.canale.purgeQueue(amb.CODA);
});

test('premendo due volte di fila parte una richiesta sola', async () => {
  const { token } = await utente('spotify');
  const stati = (await Promise.all([1, 2, 3, 4].map(() => chiedi(token, 'spotify', SPOTIFY)))).map((r) => r.stato);
  assert.deepEqual(stati.sort(), [202, 409, 409, 409]);
  await amb.canale.purgeQueue(amb.CODA);
});

test('una richiesta persa si chiude da sola e non blocca le successive', async () => {
  const { v, token } = await utente('spotify');
  const { dati } = await chiedi(token, 'spotify', SPOTIFY);
  await amb.canale.purgeQueue(amb.CODA);
  await amb.modelli.Pulizia.updateOne({ _id: dati.id }, { creata: new Date(Date.now() - 7 * 60 * 60 * 1000) });
  assert.match((await v.apri('/')).testo, /La richiesta si è persa/);
  assert.equal((await chiedi(token, 'spotify', SPOTIFY)).stato, 202);
  await amb.canale.purgeQueue(amb.CODA);
});

test('nella coda viaggia solo il numero della richiesta', async () => {
  const { token } = await utente('spotify');
  const { dati } = await chiedi(token, 'spotify', link(SPOTIFY));
  const messaggio = await amb.canale.get(amb.CODA, { noAck: true });
  assert.deepEqual(JSON.parse(messaggio.content), { pulizia: dati.id });
  assert.equal(messaggio.properties.deliveryMode, 2, 'il messaggio sopravvive a un riavvio del broker');
});

test('una richiesta è visibile solo a chi l\'ha fatta', async () => {
  const [a, b] = [await utente('spotify'), await utente('spotify')];
  const { dati } = await chiedi(a.token, 'spotify', SPOTIFY);
  assert.equal((await amb.api(`/jobs/${dati.id}/api`, { token: a.token })).stato, 200);
  assert.equal((await amb.api(`/jobs/${dati.id}/api`, { token: b.token })).stato, 404);
  assert.equal((await amb.api('/jobs/non-un-id/api', { token: a.token })).stato, 404);
  await amb.canale.purgeQueue(amb.CODA);
});

test('con il lavoratore acceso', async (t) => {
  await amb.accendiLavoratore();
  t.after(() => amb.spegniLavoratore());

  await t.test('Spotify: legge tutte le pagine e toglie solo ciò che è sparito', async () => {
    const { token } = await utente('spotify');
    const { dati } = await chiedi(token, 'spotify', link(SPOTIFY));
    const p = await amb.conclusa(dati.id);
    assert.equal(p.stato, 'finita');
    assert.equal(p.controllati, 120);
    assert.deepEqual(p.rimossi.map((v) => v.titolo), ['Sparito in prima pagina · Artista 3 (2 volte)', 'Sparito <b>in fondo</b> · Artista 6']);
    assert.equal(p.bloccati, 1);
    assert.equal(amb.finti.dati.spotify[SPOTIFY].length, 117);
    const prima = amb.finti.chiamate.findIndex((c) => c.rotta.startsWith('DELETE'));
    const letture = amb.finti.chiamate.filter((c, i) => i < prima && c.rotta.startsWith('GET /spotify/v1/playlists'));
    assert.equal(letture.length, 3, 'prima si legge tutto, poi si toglie');
  });

  await t.test('YouTube: toglie i video spariti e lascia i privati dell\'utente', async () => {
    const { token } = await utente('youtube');
    const { dati } = await chiedi(token, 'youtube', `https://www.youtube.com/playlist?list=${YOUTUBE}`);
    const p = await amb.conclusa(dati.id);
    assert.equal(p.controllati, 60);
    assert.deepEqual(p.rimossi.map((v) => v.titolo), ['Deleted video (video-00005)', 'Private video (video-00040)']);
    const restano = amb.finti.dati.youtube[YOUTUBE].voci.map((v) => v.id);
    assert.equal(restano.length, 58);
    assert.ok(restano.includes('voce-55'));
  });

  await t.test('l\'anteprima non tocca la playlist', async () => {
    const { v } = await utente('spotify');
    await v.apri('/spotify/scrub_playlist', { metodo: 'POST', modulo: { playlist_id: link(SPOTIFY), anteprima: '1' } });
    const p = await amb.conclusa((await amb.modelli.Pulizia.findOne().sort({ creata: -1 }))._id);
    assert.equal(p.trovati.length, 2);
    assert.equal(p.rimossi.length, 0);
    assert.equal(amb.finti.dati.spotify[SPOTIFY].length, 120);
    const pagina = await v.apri('/');
    assert.match(pagina.testo, /Togli 2 voci/);
    assert.ok(pagina.testo.includes('Sparito &lt;b&gt;in fondo&lt;/b&gt;'), 'i titoli non diventano codice');
  });

  await t.test('una playlist senza problemi lo dice', async () => {
    const { v, token } = await utente('spotify');
    const { dati } = await chiedi(token, 'spotify', SPOTIFY_SANA);
    await amb.conclusa(dati.id);
    assert.match((await v.apri('/')).testo, /2 voci controllate: sono tutte disponibili/);
  });

  await t.test('il permesso scaduto si rinnova da solo', async () => {
    amb.finti.dati.durata = 1;
    const { nome, token } = await utente('spotify', 'youtube');
    const prima = await amb.modelli.Utente.findOne({ uname: nome });
    for (const [servizio, playlist] of [['spotify', SPOTIFY], ['youtube', YOUTUBE]]) {
      const { dati } = await chiedi(token, servizio, playlist);
      assert.equal((await amb.conclusa(dati.id)).stato, 'finita', servizio);
    }
    const dopo = await amb.modelli.Utente.findOne({ uname: nome });
    assert.notEqual(dopo.spotify.accesso, prima.spotify.accesso);
    assert.equal(dopo.spotify.rinnovo, prima.spotify.rinnovo, 'se non ne arriva uno nuovo, si tiene il vecchio');
  });

  await t.test('permesso tolto dall\'utente: si spiega e l\'account risulta scollegato', async () => {
    amb.finti.dati.durata = 1;
    const { nome, token } = await utente('spotify');
    amb.finti.token.clear();
    const { dati } = await chiedi(token, 'spotify', SPOTIFY);
    const p = await amb.conclusa(dati.id);
    assert.equal(p.errore, 'Spotify non ha più il tuo permesso: ricollega l\'account.');
    assert.equal((await amb.modelli.Utente.findOne({ uname: nome })).spotify, undefined);
  });

  await t.test('un guasto passeggero si supera, anche a metà', async () => {
    const { token } = await utente('youtube');
    amb.finti.guasti.push({ rotta: 'GET /youtube/v3/playlistItems', stato: 503 }, { rotta: 'DELETE /youtube', cade: true });
    const { dati } = await chiedi(token, 'youtube', YOUTUBE);
    const p = await amb.conclusa(dati.id);
    assert.equal(p.stato, 'finita');
    assert.equal(p.tentativi, 3);
    assert.equal(p.rimossi.length, 2);
    assert.equal(amb.finti.dati.youtube[YOUTUBE].voci.length, 58);
  });

  await t.test('se si perde solo la risposta, la voce tolta resta nell\'elenco', async () => {
    const { token } = await utente('spotify');
    amb.finti.guasti.push({ rotta: 'DELETE /spotify', dopo: true });
    const { dati } = await chiedi(token, 'spotify', SPOTIFY);
    const p = await amb.conclusa(dati.id);
    assert.equal(p.rimossi.length, 2);
    assert.equal(p.controllati, 120);
    assert.equal(amb.finti.dati.spotify[SPOTIFY].length, 117);
  });

  await t.test('lo stesso messaggio consegnato due volte non raddoppia niente', async () => {
    const { token } = await utente('youtube');
    await amb.spegniLavoratore();
    const { dati } = await chiedi(token, 'youtube', YOUTUBE);
    amb.finti.dati.ritardo = 30;
    const [a, b] = [await amb.accendiLavoratore(), await amb.accendiLavoratore()];
    amb.canale.sendToQueue(amb.CODA, Buffer.from(JSON.stringify({ pulizia: dati.id })));
    const p = await amb.conclusa(dati.id);
    assert.equal(p.stato, 'finita');
    assert.deepEqual(p.rimossi.map((v) => v.codice).sort(), ['voce-40', 'voce-5']);
    await a.chiudi();
    await b.chiudi();
    await amb.accendiLavoratore();
  });

  await t.test('un lavoratore che si spegne a metà: riparte un altro, ma non all\'infinito', async () => {
    const { token } = await utente('spotify');
    await amb.spegniLavoratore();
    const { dati } = await chiedi(token, 'spotify', SPOTIFY);
    await amb.modelli.Pulizia.updateOne({ _id: dati.id }, { stato: 'in corso', tentativi: 3 });
    await amb.accendiLavoratore();
    const p = await amb.conclusa(dati.id);
    assert.match(p.errore, /si è interrotto più volte/);
    assert.equal(amb.finti.dati.spotify[SPOTIFY].length, 120);
  });

  await t.test('dopo 3 tentativi ci si ferma', async () => {
    const { token } = await utente('spotify');
    for (let i = 0; i < 3; i++) amb.finti.guasti.push({ rotta: 'GET /spotify/v1/playlists', stato: 502 });
    const { dati } = await chiedi(token, 'spotify', SPOTIFY);
    const p = await amb.conclusa(dati.id);
    assert.equal(p.stato, 'fallita');
    assert.equal(p.tentativi, 3);
    assert.equal(p.errore, 'Spotify ha risposto con un errore (502).');
  });

  await t.test('se Spotify chiede di aspettare troppo, non si insiste', async () => {
    const { token } = await utente('spotify');
    amb.finti.guasti.push({ rotta: 'GET /spotify/v1/playlists', stato: 429, intestazioni: { 'Retry-After': '7200' } });
    const { dati } = await chiedi(token, 'spotify', SPOTIFY);
    const p = await amb.conclusa(dati.id);
    assert.equal(p.errore, 'Spotify chiede di aspettare: riprova più tardi.');
    assert.equal(p.tentativi, 1);
  });

  await t.test('playlist assente, di un altro, quota finita: ognuno ha la sua spiegazione', async () => {
    const { token } = await utente('spotify', 'youtube');
    let r = await chiedi(token, 'spotify', '9999999999999999999999');
    assert.match((await amb.conclusa(r.dati.id)).errore, /non trova la playlist/);
    r = await chiedi(token, 'spotify', SPOTIFY_ALTRUI);
    assert.match((await amb.conclusa(r.dati.id)).errore, /puoi pulire solo le tue/);
    amb.finti.guasti.push({ rotta: 'GET /spotify/v1/playlists', stato: 403 });
    r = await chiedi(token, 'spotify', SPOTIFY);
    assert.match((await amb.conclusa(r.dati.id)).errore, /Deve essere tua; se lo è, controlla/);
    // Delle playlist di altri Spotify può dare solo i dati generali, senza le voci.
    amb.finti.guasti.push({ rotta: 'GET /spotify/v1/playlists', stato: 200, corpo: { name: 'Di un altro' } });
    r = await chiedi(token, 'spotify', SPOTIFY);
    assert.match((await amb.conclusa(r.dati.id)).errore, /non lascia leggere questa playlist/);
    amb.finti.guasti.push({ rotta: 'GET /youtube', stato: 403, corpo: { error: { code: 403, errors: [{ reason: 'quotaExceeded' }] } } });
    r = await chiedi(token, 'youtube', YOUTUBE);
    assert.match((await amb.conclusa(r.dati.id)).errore, /ha finito le richieste di oggi/);
  });

  await t.test('account cancellato con la richiesta in coda: nessuna chiamata a suo nome', async () => {
    const { nome, token } = await utente('spotify');
    await amb.spegniLavoratore();
    const { dati } = await chiedi(token, 'spotify', SPOTIFY);
    await amb.modelli.Utente.deleteOne({ uname: nome });
    amb.finti.chiamate.length = 0;
    await amb.accendiLavoratore();
    while (await amb.modelli.Pulizia.exists({ _id: dati.id })) await new Promise((r) => setTimeout(r, 30));
    assert.equal(amb.finti.chiamate.length, 0);
  });

  await t.test('un messaggio illeggibile non blocca la coda', async () => {
    const { token } = await utente('spotify');
    amb.canale.sendToQueue(amb.CODA, Buffer.from('questo non è JSON'));
    amb.canale.sendToQueue(amb.CODA, Buffer.from('{"pulizia":"numero-sbagliato"}'));
    const { dati } = await chiedi(token, 'spotify', SPOTIFY_SANA);
    assert.equal((await amb.conclusa(dati.id)).stato, 'finita');
  });
});

test('stato e aggiornamenti', async () => {
  const { v, nome } = await utente('spotify');
  let pagina = await v.apri('/stato');
  assert.match(pagina.testo, /Spotify: chiavi presenti, collegato/);
  assert.match(pagina.testo, /YouTube: chiavi presenti, non collegato/);
  const report = pagina.testo.match(/<textarea[^>]*>([\s\S]*?)<\/textarea>/)[1];
  for (const privato of [nome, 'cliente-finto', 'chiave-finta', 'accesso-spotify', SPOTIFY, process.env.SECRET]) assert.ok(!report.includes(privato), privato);
  pagina = await v.apri('/stato', { metodo: 'POST' });
  assert.match(pagina.testo, /È uscita la versione 9\.9\.9[\s\S]*Una novità/);
  assert.match(pagina.testo, /href="https:\/\/discord\.gg\/nuovo"/, 'i link si aggiornano senza una versione nuova');
  assert.ok(!pagina.testo.includes('sito-sbagliato'));
});
