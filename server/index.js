// Un nodo web. In Docker ne girano due uguali dietro nginx: le sessioni stanno in MongoDB, quindi risponde chiunque.
import { config, configurato, pretendiConfigurazione } from '../common/config.js';
import { collegaDatabase, scollegaDatabase } from '../common/modelli.js';
import { apriInvio } from '../common/coda.js';
import { creaApp } from './app.js';

pretendiConfigurazione();
await collegaDatabase();
const coda = await apriInvio();
const server = creaApp({ coda }).listen(config.porta, () => {
  console.log(`Nodo «${config.nodo}» in ascolto sulla porta ${config.porta}, indirizzo pubblico ${config.indirizzo}`);
  for (const s of ['spotify', 'youtube']) if (!configurato(s)) console.warn(`${s}: mancano le chiavi in .env, il servizio resta spento`);
});

async function fermati() {
  server.close();
  server.closeIdleConnections();
  await coda.chiudi();
  await scollegaDatabase();
  process.exit(0);
}
process.once('SIGTERM', fermati);
process.once('SIGINT', fermati);
