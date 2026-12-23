// Tutta la configurazione arriva dalle variabili d'ambiente (.env). Nel codice non ci sono chiavi.
import { hostname } from 'node:os';

function leggi(nome, predefinito = '') {
  return process.env[nome]?.trim() || predefinito;
}

export const config = {
  indirizzo: leggi('BASE_URL', 'https://127.0.0.1:8443').replace(/\/+$/, ''),
  porta: Number(leggi('PORT', '3000')),
  nodo: leggi('INSTANCE', hostname()),
  segreto: leggi('SECRET'),
  mongo: leggi('MONGO_URI', 'mongodb://mongo:27017/playlistscrubber'),
  rabbit: leggi('RABBITMQ_URL', 'amqp://rabbitmq:5672'),
  // Spotify usa il paese dell'account; il mercato serve solo se l'account non lo dichiara.
  mercato: leggi('SPOTIFY_MARKET', 'IT'),
  // Da qui si leggono version.json e links.json.
  depositi: leggi('UPDATE_URL', 'https://raw.githubusercontent.com'),

  spotify: {
    id: leggi('SPOTIFY_CLIENT_ID'),
    chiave: leggi('SPOTIFY_CLIENT_SECRET'),
    accesso: leggi('SPOTIFY_ACCOUNTS_URL', 'https://accounts.spotify.com'),
    api: leggi('SPOTIFY_API_URL', 'https://api.spotify.com/v1'),
  },
  youtube: {
    id: leggi('GOOGLE_CLIENT_ID'),
    chiave: leggi('GOOGLE_CLIENT_SECRET'),
    accesso: leggi('GOOGLE_AUTH_URL', 'https://accounts.google.com/o/oauth2/v2/auth'),
    oauth: leggi('GOOGLE_OAUTH_URL', 'https://oauth2.googleapis.com'),
    api: leggi('YOUTUBE_API_URL', 'https://www.googleapis.com/youtube/v3'),
  },
};

/** Un servizio senza chiavi resta spento: il resto dell'app funziona lo stesso. */
export function configurato(servizio) {
  return Boolean(config[servizio]?.id && config[servizio]?.chiave);
}

/** Elenco dei problemi che impediscono l'avvio, in parole comprensibili. Vuoto se va tutto bene. */
export function problemi() {
  const elenco = [];
  if (!config.segreto) elenco.push('manca SECRET: generalo con «openssl rand -hex 32» e mettilo in .env');
  else if (config.segreto.length < 32) elenco.push('SECRET è troppo corto: servono almeno 32 caratteri');
  if (!/^https?:\/\/[^/]+$/.test(config.indirizzo)) elenco.push('BASE_URL deve essere un indirizzo senza percorso, per esempio https://127.0.0.1:8443');
  if (!Number.isInteger(config.porta) || config.porta < 1) elenco.push('PORT non è un numero di porta');
  return elenco;
}

/** Ferma il processo con una spiegazione, invece di farlo cadere più tardi con un errore oscuro. */
export function pretendiConfigurazione() {
  const elenco = problemi();
  if (!elenco.length) return;
  console.error('Configurazione incompleta:\n- ' + elenco.join('\n- '));
  process.exit(1);
}
