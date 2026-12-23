// Un lavoratore: prende le pulizie dalla coda, una alla volta. In Docker ne girano tre.
import { config, pretendiConfigurazione } from '../common/config.js';
import { collegaDatabase, scollegaDatabase } from '../common/modelli.js';
import { ascolta } from '../common/coda.js';
import { pulisci } from './pulizia.js';

pretendiConfigurazione();
await collegaDatabase();
const ascolto = await ascolta((id, segnale) => pulisci(id, { segnale }));
console.log(`Lavoratore «${config.nodo}» avviato`);

async function fermati(segnale) {
  console.log(`${segnale}: finisco la pulizia in corso e mi fermo`);
  await ascolto.chiudi();
  await scollegaDatabase();
  process.exit(0);
}
process.once('SIGTERM', () => fermati('SIGTERM'));
process.once('SIGINT', () => fermati('SIGINT'));
