// Gli ultimi errori del nodo, per il report. Solo rotta e tipo: il messaggio potrebbe contenere dati di qualcuno.
const QUANTI = 50;
const errori = [];

export function annota(req, errore) {
  errori.push({
    quando: new Date().toISOString(),
    dove: `${req.method} ${req.route?.path ?? '(nessuna rotta)'}`,
    tipo: [errore.name, errore.code].filter(Boolean).join(' '),
  });
  if (errori.length > QUANTI) errori.shift();
}

export const ultimiErrori = () => [...errori];
