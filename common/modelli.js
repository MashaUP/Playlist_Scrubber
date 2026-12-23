// Le due raccolte di MongoDB: gli utenti e le pulizie richieste.
import mongoose from 'mongoose';
import { config } from './config.js';

const { Schema } = mongoose;

// Un filtro costruito con dati dell'utente non può contenere operatori ($ne, $gt…).
mongoose.set('sanitizeFilter', true);
mongoose.set('strictQuery', true);

const Collegamento = new Schema({ accesso: String, rinnovo: String, scade: Date }, { _id: false });

const schemaUtente = new Schema(
  {
    uname: { type: String, required: true, unique: true },
    pword: { type: String, required: true },
    spotify: { type: Collegamento, default: undefined },
    youtube: { type: Collegamento, default: undefined },
  },
  { timestamps: { createdAt: 'creato', updatedAt: 'aggiornato' } },
);

export const STATI = { attesa: 'in coda', corso: 'in corso', finita: 'finita', fallita: 'fallita' };
const GIORNI_STORICO = 30;

// `codice` distingue due voci con lo stesso titolo.
const Voce = new Schema({ codice: String, titolo: String }, { _id: false });

const schemaPulizia = new Schema({
  utente: { type: Schema.Types.ObjectId, ref: 'Utente', required: true, index: true },
  servizio: { type: String, enum: ['spotify', 'youtube'], required: true },
  playlist: { type: String, required: true },
  // Un'anteprima dice cosa toglierebbe e non tocca la playlist.
  anteprima: { type: Boolean, default: false },
  stato: { type: String, enum: Object.values(STATI), default: STATI.attesa },
  tentativi: { type: Number, default: 0 },
  controllati: { type: Number, default: 0 },
  trovati: { type: [Voce], default: [] },
  rimossi: { type: [Voce], default: [] },
  // Voci che il servizio segnala come sparite ma non permette di togliere (per esempio brani senza codice).
  bloccati: { type: Number, default: 0 },
  errore: String,
  aperta: { type: Boolean, default: true },
  creata: { type: Date, default: Date.now, expires: GIORNI_STORICO * 24 * 60 * 60 },
  conclusa: Date,
});
// Due richieste aperte sulla stessa playlist non possono esistere, nemmeno premendo due volte di fila.
schemaPulizia.index({ utente: 1, servizio: 1, playlist: 1 }, { unique: true, partialFilterExpression: { aperta: true } });

export const Utente = mongoose.model('Utente', schemaUtente, 'utenti');
export const Pulizia = mongoose.model('Pulizia', schemaPulizia, 'pulizie');

/** Collega MongoDB. All'avvio dei contenitori il database può non essere ancora pronto: riprova per un minuto. */
export async function collegaDatabase(indirizzo = config.mongo, tentativi = 12) {
  for (let i = 1; ; i++) {
    try {
      await mongoose.connect(indirizzo, { serverSelectionTimeoutMS: 5000 });
      await Promise.all([Utente.init(), Pulizia.init()]);
      return mongoose.connection;
    } catch (errore) {
      if (i >= tentativi) throw errore;
      console.warn(`MongoDB non risponde (${errore.message}). Riprovo tra 5 secondi.`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

export const scollegaDatabase = () => mongoose.disconnect();
