// Spotify, Google e GitHub finti, per provare tutto senza account veri.
// Le forme delle risposte vengono dalla documentazione ufficiale (23 dicembre 2026), non da risposte viste dal vivo.
import { createServer } from 'node:http';

const brano = (n, altro = {}) => ({
  uri: `spotify:track:${String(n).padStart(22, '0')}`,
  name: `Brano ${n}`,
  type: 'track',
  artists: [{ name: `Artista ${n % 7}` }],
  is_local: false,
  is_playable: true,
  ...altro,
});
const voce = (item, altro = {}) => ({ added_at: '2026-01-01T00:00:00Z', is_local: false, item, ...altro });

/** 120 voci su tre pagine: due sparite (una ripetuta), una vuota, un file locale, un blocco per contenuto esplicito. */
function playlistSpotify() {
  const voci = Array.from({ length: 120 }, (_, i) => voce(brano(i)));
  voci[3] = voce(brano(3, { name: 'Sparito in prima pagina', is_playable: false, restrictions: { reason: 'market' } }));
  voci[70] = voce(brano(3, { name: 'Sparito in prima pagina', is_playable: false, restrictions: { reason: 'market' } }));
  voci[118] = voce(brano(118, { name: 'Sparito <b>in fondo</b>', is_playable: false }));
  voci[10] = voce(null);
  voci[20] = voce({ uri: 'spotify:local:::Demo:200', name: 'Demo di casa', type: 'track', artists: [], is_local: true, is_playable: false }, { is_local: true });
  voci[30] = voce(brano(30, { name: 'Con parolacce', is_playable: false, restrictions: { reason: 'explicit' } }));
  return voci;
}

/** 60 voci su due pagine: un video cancellato, uno privato di un altro, uno privato dell'utente (che resta). */
function playlistYoutube() {
  const voci = Array.from({ length: 60 }, (_, i) => ({ id: `voce-${i}`, videoId: `video-${String(i).padStart(5, '0')}`, titolo: `Video ${i}` }));
  voci[5].titolo = 'Deleted video';
  voci[40].titolo = 'Private video';
  voci[55].titolo = 'Le mie vacanze (privato)';
  return { voci, visibili: new Set(voci.filter((v) => !['voce-5', 'voce-40'].includes(v.id)).map((v) => v.videoId)) };
}

/** Titoli inventati, per le immagini del README. */
function playlistDaMostrare() {
  const titoli = ['Domenica lenta', 'Il treno delle 7 e 40', 'Notte in tangenziale', 'Vetri appannati', 'Radio spenta', 'Ultimo giro', 'Caffè freddo', 'Seconda stella', 'Binario tre'];
  return Array.from({ length: 84 }, (_, i) => {
    const nome = i < titoli.length ? titoli[i] : `Brano ${i}`;
    return voce(brano(500 + i, { name: nome, artists: [{ name: ['Le Sedie', 'Marea', 'Quarto Piano'][i % 3] }], ...([2, 4, 8].includes(i) && { is_playable: false }) }));
  });
}

export const SPOTIFY = '37i9dQZF1DXcBWIGoYBM5M';
export const SPOTIFY_DA_MOSTRARE = '4uLU6hMCjMI75M1A2tKUQC';
export const SPOTIFY_SANA = '1111111111111111111111';
export const SPOTIFY_ALTRUI = '2222222222222222222222';
export const YOUTUBE = 'PLprova0000000000000000000000000001';

export async function apriFinti({ porta = 0 } = {}) {
  const dati = {};
  const guasti = [];
  const chiamate = [];
  const codici = new Map();
  const token = new Map();
  let contatore = 0;

  function azzera() {
    Object.assign(dati, {
      spotify: { [SPOTIFY]: playlistSpotify(), [SPOTIFY_DA_MOSTRARE]: playlistDaMostrare(), [SPOTIFY_SANA]: [voce(brano(1)), voce(brano(2))], [SPOTIFY_ALTRUI]: [voce(brano(9, { is_playable: false }))] },
      youtube: { [YOUTUBE]: playlistYoutube() },
      negaPermesso: false,
      durata: 3600,
      ritardo: 0,
      version: { version: '9.9.9', notes: ['Una novità'] },
      links: { links: { github: { url: 'https://github.com/MashaUP/Playlist_Scrubber' }, discord: { url: 'https://discord.gg/nuovo' }, kofi: { url: 'https://sito-sbagliato.example/x' } } },
    });
    guasti.length = chiamate.length = 0;
    codici.clear();
    token.clear();
  }
  azzera();

  const nuovoToken = (servizio, tipo) => {
    const valore = `${tipo}-${servizio}-${++contatore}`;
    token.set(valore, { servizio, tipo, scade: Date.now() + dati.durata * 1000 });
    return valore;
  };
  const valido = (req, servizio) => {
    const t = token.get((req.headers.authorization ?? '').replace(/^Bearer /, ''));
    return t?.servizio === servizio && t.tipo === 'accesso' && t.scade > Date.now();
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://finti');
    let testo = '';
    for await (const pezzo of req) testo += pezzo;
    const rotta = `${req.method} ${url.pathname}`;
    let perdiRisposta = false;
    const rispondi = (stato, corpo, intestazioni = {}) => {
      if (perdiRisposta) return req.socket.destroy();
      res.writeHead(stato, { 'Content-Type': 'application/json', ...intestazioni });
      res.end(corpo === undefined ? undefined : JSON.stringify(corpo));
    };
    chiamate.push({ rotta, query: Object.fromEntries(url.searchParams), corpo: testo });
    if (dati.ritardo && !rotta.startsWith('GET /raw')) await new Promise((r) => setTimeout(r, dati.ritardo));
    const guasto = guasti.findIndex((g) => rotta.includes(g.rotta));
    if (guasto >= 0) {
      const [g] = guasti.splice(guasto, 1);
      if (g.dopo) perdiRisposta = true; // il lavoro viene fatto, la risposta no
      else if (g.cade) return req.socket.destroy();
      else return rispondi(g.stato, g.corpo ?? { error: { status: g.stato, message: 'guasto di prova' } }, g.intestazioni);
    }

    // La pagina del consenso: qui dice subito di sì (o di no).
    if (rotta === 'GET /spotify/authorize' || rotta === 'GET /google/auth') {
      const servizio = rotta.includes('spotify') ? 'spotify' : 'youtube';
      const ritorno = new URL(url.searchParams.get('redirect_uri'));
      if (url.searchParams.get('state')) ritorno.searchParams.set('state', url.searchParams.get('state'));
      if (dati.negaPermesso) ritorno.searchParams.set('error', 'access_denied');
      else {
        const codice = `codice-${++contatore}`;
        codici.set(codice, { servizio, ritorno: url.searchParams.get('redirect_uri'), rinnovo: servizio === 'spotify' || url.searchParams.get('access_type') === 'offline' });
        ritorno.searchParams.set('code', codice);
      }
      res.writeHead(302, { Location: ritorno.href });
      return res.end();
    }

    if (rotta === 'POST /spotify/api/token' || rotta === 'POST /google/token') {
      const servizio = rotta.includes('spotify') ? 'spotify' : 'youtube';
      const m = Object.fromEntries(new URLSearchParams(testo));
      const chi = servizio === 'spotify' ? Buffer.from((req.headers.authorization ?? '').replace('Basic ', ''), 'base64').toString() : `${m.client_id}:${m.client_secret}`;
      if (chi !== 'cliente-finto:chiave-finta') return rispondi(401, { error: 'invalid_client' });
      if (m.grant_type === 'authorization_code') {
        const c = codici.get(m.code);
        codici.delete(m.code);
        if (c?.servizio !== servizio || c.ritorno !== m.redirect_uri) return rispondi(400, { error: 'invalid_grant' });
        return rispondi(200, { access_token: nuovoToken(servizio, 'accesso'), token_type: 'Bearer', expires_in: dati.durata, ...(c.rinnovo && { refresh_token: nuovoToken(servizio, 'rinnovo') }) });
      }
      if (token.get(m.refresh_token)?.tipo !== 'rinnovo') return rispondi(400, { error: 'invalid_grant' });
      // Come fanno spesso i due servizi, al rinnovo il token di rinnovo non torna.
      return rispondi(200, { access_token: nuovoToken(servizio, 'accesso'), token_type: 'Bearer', expires_in: 3600 });
    }
    if (rotta === 'POST /google/revoke') {
      token.delete(new URLSearchParams(testo).get('token'));
      return rispondi(200, {});
    }

    const playlist = url.pathname.match(/^\/spotify\/v1\/playlists\/([^/]+)\/items$/)?.[1];
    if (playlist) {
      if (!valido(req, 'spotify')) return rispondi(401, { error: { status: 401, message: 'The access token expired' } });
      const voci = dati.spotify[playlist];
      if (!voci) return rispondi(404, { error: { status: 404, message: 'Resource not found' } });
      if (req.method === 'GET') {
        const da = Number(url.searchParams.get('offset'));
        const quante = Number(url.searchParams.get('limit'));
        if (quante > 50) return rispondi(400, { error: { status: 400, message: 'Invalid limit' } });
        return rispondi(200, { items: voci.slice(da, da + quante), limit: quante, offset: da, total: voci.length, next: da + quante < voci.length ? 'altra pagina' : null });
      }
      if (req.method === 'DELETE') {
        if (playlist === SPOTIFY_ALTRUI) return rispondi(403, { error: { status: 403, message: 'You cannot remove items' } });
        const via = new Set(JSON.parse(testo).items.map((v) => v.uri));
        if (!via.size || via.size > 100) return rispondi(400, { error: { status: 400, message: 'Invalid items' } });
        dati.spotify[playlist] = voci.filter((v) => !via.has(v.item?.uri));
        return rispondi(200, { snapshot_id: 'nuovo' });
      }
    }

    if (url.pathname.startsWith('/youtube/v3/')) {
      if (!valido(req, 'youtube')) return rispondi(401, { error: { code: 401, errors: [{ reason: 'authError' }] } });
      if (rotta === 'GET /youtube/v3/playlistItems') {
        const p = dati.youtube[url.searchParams.get('playlistId')];
        if (!p) return rispondi(404, { error: { code: 404, errors: [{ reason: 'playlistNotFound' }] } });
        const da = Number(url.searchParams.get('pageToken') ?? 0);
        const items = p.voci.slice(da, da + 50).map((v) => ({ id: v.id, snippet: { title: v.titolo }, contentDetails: { videoId: v.videoId } }));
        return rispondi(200, { items, ...(da + 50 < p.voci.length && { nextPageToken: String(da + 50) }) });
      }
      if (rotta === 'GET /youtube/v3/videos') {
        const chiesti = url.searchParams.get('id').split(',');
        if (chiesti.length > 50) return rispondi(400, { error: { code: 400, errors: [{ reason: 'invalidFilters' }] } });
        const visibili = Object.values(dati.youtube).flatMap((p) => [...p.visibili]);
        return rispondi(200, { items: chiesti.filter((id) => visibili.includes(id)).map((id) => ({ id })) });
      }
      if (rotta === 'DELETE /youtube/v3/playlistItems') {
        for (const p of Object.values(dati.youtube)) {
          const i = p.voci.findIndex((v) => v.id === url.searchParams.get('id'));
          if (i >= 0) {
            p.voci.splice(i, 1);
            return rispondi(204);
          }
        }
        return rispondi(404, { error: { code: 404, errors: [{ reason: 'playlistItemNotFound' }] } });
      }
    }

    const pubblico = url.pathname.match(/^\/raw\/[^/]+\/[^/]+\/main\/(version|links)\.json$/)?.[1];
    if (pubblico) return rispondi(200, dati[pubblico]);
    // Comandi per la prova dal browser, che gira in un altro processo.
    if (rotta === 'POST /comandi') {
      const { azzera: daCapo, guasti: nuovi = [], ...resto } = JSON.parse(testo || '{}');
      if (daCapo) azzera();
      Object.assign(dati, resto);
      guasti.push(...nuovi);
      return rispondi(200, { chiamate: chiamate.length });
    }
    return rispondi(404, { error: { status: 404, message: `rotta finta sconosciuta: ${rotta}` } });
  });

  await new Promise((ok) => server.listen(porta, '127.0.0.1', ok));
  const indirizzo = `http://127.0.0.1:${server.address().port}`;
  return {
    indirizzo,
    dati,
    guasti,
    chiamate,
    token,
    azzera,
    /** Le variabili d'ambiente che mandano l'app verso i servizi finti. */
    ambiente: {
      SPOTIFY_CLIENT_ID: 'cliente-finto',
      SPOTIFY_CLIENT_SECRET: 'chiave-finta',
      SPOTIFY_ACCOUNTS_URL: `${indirizzo}/spotify`,
      SPOTIFY_API_URL: `${indirizzo}/spotify/v1`,
      GOOGLE_CLIENT_ID: 'cliente-finto',
      GOOGLE_CLIENT_SECRET: 'chiave-finta',
      GOOGLE_AUTH_URL: `${indirizzo}/google/auth`,
      GOOGLE_OAUTH_URL: `${indirizzo}/google`,
      YOUTUBE_API_URL: `${indirizzo}/youtube/v3`,
      UPDATE_URL: `${indirizzo}/raw`,
    },
    chiudi: () => new Promise((ok) => {
      server.close(ok);
      server.closeAllConnections();
    }),
  };
}
