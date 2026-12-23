import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as spotify from '../../common/servizi/spotify.js';
import * as youtube from '../../common/servizi/youtube.js';

const CODICE = '37i9dQZF1DXcBWIGoYBM5M';

test('Spotify: accetta link, link tradotti, URI e codice', () => {
  for (const testo of [
    CODICE,
    ` ${CODICE} `,
    `https://open.spotify.com/playlist/${CODICE}`,
    `https://open.spotify.com/playlist/${CODICE}?si=abc123`,
    `https://open.spotify.com/intl-it/playlist/${CODICE}`,
    `spotify:playlist:${CODICE}`,
  ]) assert.equal(spotify.leggiPlaylist(testo), CODICE, testo);
});

test('Spotify: rifiuta quello che non è una playlist', () => {
  for (const testo of ['', null, undefined, {}, 'ciao', `https://open.spotify.com/track/${CODICE}`, `https://spotify.example/playlist/${CODICE}`, `https://open.spotify.com/playlist/${CODICE}extra`, `${CODICE}/../../me`])
    assert.equal(spotify.leggiPlaylist(testo), null, String(testo));
});

test('YouTube: accetta i link con list= e il codice', () => {
  const codice = 'PLprova_0000-00000000000000000001';
  for (const testo of [codice, `https://www.youtube.com/playlist?list=${codice}`, `https://www.youtube.com/watch?v=abc&list=${codice}&index=2`, `https://music.youtube.com/playlist?list=${codice}`, `https://youtu.be/abc?list=${codice}`])
    assert.equal(youtube.leggiPlaylist(testo), codice, testo);
});

test('YouTube: rifiuta altri siti e link senza playlist', () => {
  for (const testo of ['', 'corto', 'https://www.youtube.com/watch?v=abc', 'https://youtube.com.example/playlist?list=PLprova00000000000', 'https://', 'PL prova con spazi 00000'])
    assert.equal(youtube.leggiPlaylist(testo), null, testo);
});

test('Spotify: è sparito solo ciò che manca dal catalogo', () => {
  const brano = (altro) => ({ is_local: false, item: { uri: 'x', is_playable: true, ...altro } });
  assert.equal(spotify.giudica(brano()), 'presente');
  assert.equal(spotify.giudica(brano({ is_playable: undefined })), 'presente', 'se Spotify non lo dice, non si tocca');
  assert.equal(spotify.giudica(brano({ is_playable: false })), 'sparita');
  assert.equal(spotify.giudica(brano({ is_playable: false, restrictions: { reason: 'market' } })), 'sparita');
  assert.equal(spotify.giudica(brano({ is_playable: false, restrictions: { reason: 'explicit' } })), 'presente', 'dipende dalle impostazioni dell\'account');
  assert.equal(spotify.giudica(brano({ is_playable: false, restrictions: { reason: 'product' } })), 'presente', 'dipende dal piano dell\'account');
  assert.equal(spotify.giudica({ is_local: true, item: { is_playable: false } }), 'presente', 'i file locali restano');
  assert.equal(spotify.giudica({ is_local: false, item: null }), 'vuota');
  assert.equal(spotify.giudica({ is_local: false, track: { uri: 'x', is_playable: false } }), 'sparita', 'vecchio nome del campo');
});
