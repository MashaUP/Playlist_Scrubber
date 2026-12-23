// La coda di RabbitMQ. Nei messaggi viaggia solo il numero della pulizia: niente token, niente password.
import { setTimeout as attendi } from 'node:timers/promises';
import amqp from 'amqplib';
import { config } from './config.js';

export const CODA = 'pulizie';
const RIPRESA = { initialDelay: 1000, maxDelay: 15000, factor: 2, jitter: 0.2, maxRetries: Infinity };

function annuncia(connessione, chi) {
  connessione.on('error', (e) => console.warn(`[${chi}] RabbitMQ: ${e.message}`));
  connessione.on('disconnect', () => console.warn(`[${chi}] RabbitMQ scollegato, riprovo da solo`));
}

/** Lato web: mette in coda e aspetta la conferma del broker. Se non arriva, l'invio è fallito. */
export async function apriInvio(indirizzo = config.rabbit) {
  let canale = null;
  const connessione = await amqp.connect(indirizzo, {
    recovery: {
      ...RIPRESA,
      waitForConnect: false,
      async setup(c) {
        const nuovo = await c.createConfirmChannel();
        nuovo.on('error', (e) => console.warn(`[invio] canale: ${e.message}`));
        nuovo.on('close', () => { if (canale === nuovo) canale = null; });
        await nuovo.assertQueue(CODA, { durable: true });
        canale = nuovo;
      },
    },
  });
  annuncia(connessione, 'invio');

  return {
    pronto: () => canale !== null,
    /** Quanti messaggi aspettano e quanti lavoratori ascoltano. null se il broker non risponde. */
    async stato() {
      if (!canale) return null;
      try {
        const { messageCount, consumerCount } = await canale.checkQueue(CODA);
        return { attesa: messageCount, lavoratori: consumerCount };
      } catch {
        return null;
      }
    },
    async invia(id) {
      if (!canale) throw new Error('coda non disponibile');
      const c = canale;
      await new Promise((ok, ko) => {
        const scadenza = setTimeout(() => ko(new Error('la coda non ha confermato')), 5000);
        c.sendToQueue(CODA, Buffer.from(JSON.stringify({ pulizia: String(id) })), { persistent: true, contentType: 'application/json' }, (errore) => {
          clearTimeout(scadenza);
          if (errore) ko(errore);
          else ok();
        });
      });
    },
    chiudi: () => connessione.close().catch(() => {}),
  };
}

/**
 * Lato lavoratore: un messaggio alla volta. `gestisci(id, segnale)` restituisce 'fatto' quando il lavoro è chiuso
 * (bene o male) oppure 'riprova' se il servizio non rispondeva: allora il messaggio torna in coda.
 */
export async function ascolta(gestisci, indirizzo = config.rabbit) {
  let etichetta = null;
  let canale = null;
  let inCorso = Promise.resolve();
  const chiusura = new AbortController();

  const connessione = await amqp.connect(indirizzo, {
    recovery: {
      ...RIPRESA,
      waitForConnect: false,
      async setup(c) {
        const nuovo = await c.createChannel();
        nuovo.on('error', (e) => console.warn(`[lavoratore] canale: ${e.message}`));
        await nuovo.assertQueue(CODA, { durable: true });
        await nuovo.prefetch(1);
        ({ consumerTag: etichetta } = await nuovo.consume(CODA, (messaggio) => {
          if (messaggio) inCorso = lavora(nuovo, messaggio);
        }));
        canale = nuovo;
        console.log(`In ascolto sulla coda «${CODA}»`);
      },
    },
  });
  annuncia(connessione, 'lavoratore');

  async function lavora(c, messaggio) {
    let esito = 'fatto';
    let pulizia;
    try {
      ({ pulizia } = JSON.parse(messaggio.content.toString()));
    } catch {
      // Un messaggio illeggibile non deve bloccare la coda: si scarta e si annota.
      console.error('Messaggio illeggibile, scartato');
    }
    try {
      if (pulizia) esito = await gestisci(pulizia, chiusura.signal);
    } catch (errore) {
      // Di solito è il database che non risponde: il messaggio torna in coda tra poco.
      console.error('Richiesta rimandata:', errore.message);
      await attendi(5000, undefined, { signal: chiusura.signal }).catch(() => {});
      esito = 'riprova';
    }
    try {
      if (esito === 'riprova') c.nack(messaggio, false, true);
      else c.ack(messaggio);
    } catch {
      // Canale caduto nel frattempo: il broker ridà il messaggio a un altro lavoratore.
    }
  }

  return {
    pronto: () => canale !== null,
    /** Finisce il lavoro in corso, poi si scollega. */
    async chiudi() {
      if (chiusura.signal.aborted) return;
      chiusura.abort();
      if (canale && etichetta) await canale.cancel(etichetta).catch(() => {});
      await inCorso;
      await connessione.close().catch(() => {});
    },
  };
}
