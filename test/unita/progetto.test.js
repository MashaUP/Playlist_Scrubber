import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SECRET = 'un-segreto-di-prova-lungo-abbastanza-1234';
const { config, problemi } = await import('../../common/config.js');
const { cifra, decifra } = await import('../../common/cifra.js');
const { confronta, linkValidi, versione } = await import('../../common/progetto.js');
const { componiReport } = await import('../../server/rotte/stato.js');

test('i token cifrati tornano uguali e non si leggono', () => {
  const token = 'BQDtoken-segreto_è';
  const a = cifra(token);
  assert.equal(decifra(a), token);
  assert.ok(!a.includes('segreto'));
  assert.notEqual(a, cifra(token), 'ogni volta il risultato cambia');
});

test('un token alterato o cifrato con un altro segreto non si apre', () => {
  const a = cifra('token');
  assert.equal(decifra(a.slice(0, -2) + (a.endsWith('AA') ? 'BB' : 'AA')), null);
  assert.equal(decifra('spazzatura'), null);
  assert.equal(decifra(undefined), null);
  const prima = config.segreto;
  config.segreto = 'un-altro-segreto-di-prova-lungo-abbastanza';
  assert.equal(decifra(a), null);
  config.segreto = prima;
});

test('la configurazione sbagliata si spiega prima di partire', () => {
  assert.deepEqual(problemi(), []);
  const prima = { ...config };
  config.segreto = '';
  assert.match(problemi().join(), /manca SECRET/);
  config.segreto = 'corto';
  assert.match(problemi().join(), /troppo corto/);
  Object.assign(config, prima, { indirizzo: 'https://127.0.0.1:8443/percorso' });
  assert.match(problemi().join(), /BASE_URL/);
  Object.assign(config, prima);
});

test('versioni: confronto numerico, non alfabetico', () => {
  assert.match(versione, /^\d+\.\d+\.\d+$/);
  assert.equal(confronta('2.0.0', '2.0.0'), 0);
  assert.equal(confronta('2.9.0', '2.10.0'), -1);
  assert.equal(confronta('3.0.0', '2.99.99'), 1);
});

test('links.json: una voce sbagliata non fa cadere le altre', () => {
  const riserva = linkValidi({ links: { discord: { url: 'https://discord.gg/vecchio' }, kofi: { url: 'https://ko-fi.com/vecchio' } } });
  const nuovi = linkValidi({ links: { discord: { url: 'https://discord.gg/nuovo', label: 'Server' }, kofi: { url: 'javascript:alert(1)' }, github: { url: 'https://github.com.example/x' } } }, riserva);
  assert.equal(nuovi.discord.url, 'https://discord.gg/nuovo');
  assert.equal(nuovi.discord.label, 'Server');
  assert.equal(nuovi.kofi.url, 'https://ko-fi.com/vecchio');
  assert.equal(nuovi.github, undefined);
  assert.equal(linkValidi({ links: { kofi: { url: 'https://ko-fi.com/x', enabled: false } } }).kofi.enabled, false);
  assert.deepEqual(linkValidi(null, riserva), riserva);
});

test('il report contiene solo stati e conteggi', () => {
  const testo = componiReport({
    nodo: 'node1',
    database: true,
    coda: { attesa: 2, lavoratori: 3 },
    servizi: [{ nome: 'Spotify', acceso: true, collegato: true }, { nome: 'YouTube', acceso: false, collegato: false }],
    pulizie: { 'in coda': 1, finita: 4 },
    errori: [{ quando: '2026-12-23T10:00:00.000Z', dove: 'GET /', tipo: 'TypeError' }],
  });
  assert.match(testo, /in attesa 2, lavoratori 3/);
  assert.match(testo, /YouTube: chiavi mancanti, non collegato/);
  assert.match(testo, /TypeError/);
  assert.ok(!testo.includes(config.segreto));
  assert.match(componiReport({ nodo: 'n', database: false, coda: null, servizi: [], pulizie: {}, errori: [] }), /Coda: scollegata/);
});
