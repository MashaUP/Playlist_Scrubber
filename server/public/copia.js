// Copia il report, aggiungendo il browser: il server non lo sa con certezza.
const report = document.querySelector('#report');
const bottone = document.querySelector('#copia');
const esito = document.querySelector('#copiato');

report.value += `\nBrowser: ${navigator.userAgent}`;
bottone.hidden = false;
bottone.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(report.value);
    esito.textContent = 'Copiato.';
  } catch {
    report.select();
    esito.textContent = 'Il browser non permette di copiare: premi Ctrl+C.';
  }
});
