// Una sola strada per parlare con Spotify e Google: limite di tempo, errori leggibili, nessun token nei log.

const LIMITE_MS = 15000;

/** Il messaggio completa la frase «Spotify …». `riprovabile`: ha senso riprovare. `attesa`: secondi chiesti dal servizio. `motivo`: la sigla dell'errore, se c'è. */
export class ErroreServizio extends Error {
  constructor(messaggio, { stato = 0, riprovabile = false, attesa = 0, motivo = '' } = {}) {
    super(messaggio);
    this.name = 'ErroreServizio';
    Object.assign(this, { stato, riprovabile, attesa, motivo });
  }
}

export async function chiama(indirizzo, { metodo = 'GET', token, modulo, json, basic } = {}) {
  const intestazioni = { Accept: 'application/json' };
  let corpo;
  if (token) intestazioni.Authorization = `Bearer ${token}`;
  if (basic) intestazioni.Authorization = `Basic ${Buffer.from(basic).toString('base64')}`;
  if (modulo) corpo = new URLSearchParams(modulo);
  if (json) {
    corpo = JSON.stringify(json);
    intestazioni['Content-Type'] = 'application/json';
  }

  let risposta;
  try {
    risposta = await fetch(indirizzo, { method: metodo, headers: intestazioni, body: corpo, signal: AbortSignal.timeout(LIMITE_MS) });
  } catch (errore) {
    throw new ErroreServizio(errore.name === 'TimeoutError' ? 'non risponde in tempo' : 'non è raggiungibile', { riprovabile: true });
  }

  // La cancellazione risponde senza corpo; un errore di rete può arrivare come pagina HTML.
  const dati = await risposta.json().catch(() => null);
  if (risposta.ok) return dati;

  // Google: { error: { errors: [{ reason }] } } oppure { error: 'invalid_grant' }. Spotify: { error: { message } }.
  const motivo = dati?.error?.errors?.[0]?.reason ?? (typeof dati?.error === 'string' ? dati.error : '');
  throw new ErroreServizio(`ha risposto con un errore (${risposta.status})`, {
    stato: risposta.status,
    riprovabile: risposta.status === 429 || risposta.status >= 500,
    attesa: Number(risposta.headers.get('retry-after')) || 0,
    motivo,
  });
}
