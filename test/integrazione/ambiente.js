// Prepara una copia vera dell'app: MongoDB e RabbitMQ veri, Spotify e Google finti.
// Usa TEST_MONGO_URI e TEST_RABBITMQ_URL, oppure i due servizi su questo computer.
import { once } from 'node:events';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { apriFinti } from '../finti/servizi.js';

const MONGO = process.env.TEST_MONGO_URI ?? 'mongodb://127.0.0.1:27017';
const RABBIT = process.env.TEST_RABBITMQ_URL ?? 'amqp://127.0.0.1:5672';

async function portaLibera() {
  const s = createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const { port } = s.address();
  await new Promise((ok) => s.close(ok));
  return port;
}

/** Un browser ridotto all'osso: tiene i cookie e segue i reindirizzamenti. */
export class Visitatore {
  biscotti = new Map();

  constructor(base) {
    this.base = base;
  }

  async apri(percorso, { metodo = 'GET', modulo, segui = true } = {}) {
    let indirizzo = new URL(percorso, this.base);
    let corpo = modulo && new URLSearchParams(modulo);
    for (let salti = 0; salti < 10; salti++) {
      const nostra = indirizzo.origin === this.base;
      const risposta = await fetch(indirizzo, {
        method: metodo,
        body: corpo,
        redirect: 'manual',
        headers: nostra && this.biscotti.size ? { cookie: [...this.biscotti].map(([k, v]) => `${k}=${v}`).join('; ') } : {},
      });
      for (const riga of nostra ? risposta.headers.getSetCookie() : []) {
        const [nome, ...valore] = riga.split(';')[0].split('=');
        if (/expires=thu, 01 jan 1970/i.test(riga)) this.biscotti.delete(nome);
        else this.biscotti.set(nome, valore.join('='));
      }
      const dove = risposta.headers.get('location');
      if (!dove || !segui) return { stato: risposta.status, testo: await risposta.text(), dove, intestazioni: risposta.headers, indirizzo: indirizzo.href };
      await risposta.arrayBuffer();
      indirizzo = new URL(dove, indirizzo);
      metodo = 'GET';
      corpo = undefined;
    }
    throw new Error('troppi reindirizzamenti');
  }
}

export async function apriAmbiente(altro = {}) {
  const finti = await apriFinti();
  const porta = await portaLibera();
  const base = `http://127.0.0.1:${porta}`;
  Object.assign(process.env, finti.ambiente, {
    BASE_URL: base,
    PORT: String(porta),
    INSTANCE: 'prova',
    SECRET: 'segreto-usato-solo-nelle-prove-0123456789',
    MONGO_URI: `${MONGO.replace(/\/$/, '')}/prove-${randomUUID()}`,
    RABBITMQ_URL: RABBIT,
    ...altro,
  });
  // I moduli leggono l'ambiente quando vengono caricati: per questo si importano solo adesso.
  const modelli = await import('../../common/modelli.js');
  const { apriInvio, ascolta, CODA } = await import('../../common/coda.js');
  const { pulisci } = await import('../../worker/pulizia.js');
  const { creaApp } = await import('../../server/app.js');
  const { default: amqp } = await import('amqplib');

  const connessione = await modelli.collegaDatabase(undefined, 1);
  const attrezzi = await amqp.connect(RABBIT);
  const canale = await attrezzi.createChannel();
  await canale.assertQueue(CODA, { durable: true });
  await canale.purgeQueue(CODA);

  const coda = await apriInvio();
  while (!coda.pronto()) await new Promise((r) => setTimeout(r, 20));
  const server = creaApp({ coda }).listen(porta, '127.0.0.1');
  await once(server, 'listening');
  let ascolto = null;

  const amb = {
    finti,
    base,
    modelli,
    canale,
    coda,
    CODA,
    visitatore: () => new Visitatore(base),
    async accendiLavoratore() {
      // Le attese tra un tentativo e l'altro durano millesimi invece di secondi.
      ascolto = await ascolta((id, segnale) => pulisci(id, { segnale, secondo: 1 }));
      return ascolto;
    },
    async spegniLavoratore() {
      await ascolto?.chiudi();
      ascolto = null;
    },
    /** Un utente nuovo, già entrato, con i servizi indicati già collegati passando dalle pagine vere. */
    async utente(nome, servizi = []) {
      const v = new Visitatore(base);
      await v.apri('/oauth/signup', { metodo: 'POST', modulo: { uname: nome, pword: 'password-di-prova' } });
      for (const s of servizi) await v.apri(s === 'spotify' ? '/oauth/spotify/login' : '/googlelogin/init');
      return v;
    },
    async api(percorso, { metodo = 'GET', corpo, token } = {}) {
      const risposta = await fetch(base + percorso, {
        method: metodo,
        headers: { 'Content-Type': 'application/json', ...(token && { 'x-access-token': token }) },
        body: corpo && JSON.stringify(corpo),
      });
      return { stato: risposta.status, dati: await risposta.json() };
    },
    async token(nome) {
      return (await amb.api('/oauth/login/api', { metodo: 'POST', corpo: { uname: nome, pword: 'password-di-prova' } })).dati.accessToken;
    },
    /** Aspetta che una pulizia finisca, bene o male. */
    async conclusa(id, limite = 10000) {
      const fine = Date.now() + limite;
      while (Date.now() < fine) {
        const p = await modelli.Pulizia.findById(id);
        if (p && ['finita', 'fallita'].includes(p.stato)) return p;
        await new Promise((r) => setTimeout(r, 30));
      }
      throw new Error('la pulizia non è finita in tempo');
    },
    async chiudi() {
      await amb.spegniLavoratore();
      await new Promise((ok) => {
        server.close(ok);
        server.closeAllConnections();
      });
      await coda.chiudi();
      await canale.purgeQueue(CODA).catch(() => {});
      await attrezzi.close();
      await connessione.dropDatabase();
      await modelli.scollegaDatabase();
      await finti.chiudi();
    },
  };
  return amb;
}
