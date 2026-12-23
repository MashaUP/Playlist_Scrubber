// Finché una richiesta è aperta, ricarica l'elenco ogni 2 secondi. Senza JavaScript basta ricaricare la pagina.
const riquadro = document.querySelector('#pulizie');
const aperta = () => riquadro.querySelector('[data-aperte="si"]') !== null;
let attesa = 2000;

async function aggiorna() {
  try {
    const risposta = await fetch('/jobs', { signal: AbortSignal.timeout(10000) });
    // La sessione è finita: il server ha portato alla pagina di accesso.
    if (risposta.redirected) return location.reload();
    if (!risposta.ok) throw new Error(risposta.status);
    const nuovo = new DOMParser().parseFromString(await risposta.text(), 'text/html');
    const elenchiAperti = [...riquadro.querySelectorAll('details[open]')].map((d) => d.dataset.id);
    for (const d of nuovo.querySelectorAll('details')) d.open = elenchiAperti.includes(d.dataset.id);
    // Si tocca la pagina solo se è cambiato qualcosa: chi usa un lettore di schermo non sente ripetere tutto.
    if (nuovo.body.innerHTML.trim() !== riquadro.innerHTML.trim()) riquadro.replaceChildren(...nuovo.body.childNodes);
    attesa = 2000;
  } catch {
    attesa = Math.min(attesa * 2, 30000);
  }
  if (aperta()) setTimeout(aggiorna, attesa);
}

if (aperta()) setTimeout(aggiorna, attesa);
