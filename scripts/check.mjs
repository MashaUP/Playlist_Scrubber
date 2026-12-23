// Controlli sul repository: versioni, documenti, link e segreti. Elenca tutto quello che non va, poi si ferma.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const radice = fileURLToPath(new URL('..', import.meta.url));
process.chdir(radice);
const problemi = [];
const pretendi = (condizione, messaggio) => { if (!condizione) problemi.push(messaggio); };

/** I file che finiscono su GitHub. Senza git si guarda la cartella, tolto quello che .gitignore esclude. */
function elenca() {
  try {
    if (!existsSync('.git')) throw new Error('niente git');
    return execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch {
    const fuori = new Set(['node_modules', 'dist', '.git', '__pycache__', '.env']);
    const giro = (cartella) => readdirSync(cartella, { withFileTypes: true }).flatMap((v) => {
      if (fuori.has(v.name)) return [];
      const p = path.posix.join(cartella, v.name);
      return v.isDirectory() ? giro(p) : [p];
    });
    return giro('.');
  }
}
const file = elenca();
const testi = file.filter((f) => !/\.(png|svg)$/.test(f)).map((f) => [f, readFileSync(f, 'utf8')]);
const contenuto = Object.fromEntries(testi);
const json = (nome) => {
  try {
    return JSON.parse(contenuto[nome]);
  } catch {
    problemi.push(`${nome}: manca o non è JSON valido`);
    return {};
  }
};

// Versioni: la fonte è version.json, le altre sono copie.
const { version, date, notes } = json('version.json');
pretendi(/^\d+\.\d+\.\d+$/.test(version), 'version.json: la versione non è x.y.z');
pretendi(/^\d{4}-\d{2}-\d{2}$/.test(date), 'version.json: data non valida');
pretendi(Array.isArray(notes) && notes.length <= 12 && notes.every((n) => n.length <= 300), 'version.json: notes è un elenco di al massimo 12 voci da 300 caratteri');
for (const nome of ['package.json', 'package-lock.json']) pretendi(json(nome).version === version, `${nome}: la versione non è ${version}`);
pretendi(contenuto['CHANGELOG.md']?.includes(`## ${version} `), `CHANGELOG.md: manca la sezione ${version}`);

// connect-mongo e mongoose devono usare lo stesso driver, altrimenti le sessioni non si aprono.
const driver = Object.keys(json('package-lock.json').packages ?? {}).filter((k) => k.endsWith('node_modules/mongodb'));
pretendi(driver.length === 1, 'package-lock.json: due versioni di «mongodb», allinea quella in package.json a quella di mongoose');

// links.json
const ospiti = { github: 'github.com', discord: 'discord.gg', kofi: 'ko-fi.com' };
for (const [chiave, voce] of Object.entries(json('links.json').links ?? {})) {
  pretendi(ospiti[chiave], `links.json: «${chiave}» non è previsto`);
  pretendi(voce.url?.startsWith(`https://${ospiti[chiave]}/`), `links.json: indirizzo non valido per «${chiave}»`);
}

// Documenti: presenti, corti, senza collegamenti rotti a file del repository.
for (const nome of ['README.md', 'CHANGELOG.md', 'SECURITY.md', '.env.example', 'docs/ARCHITECTURE.md', 'docs/TEST_PLAN.md', 'docs/RELEASE.md']) pretendi(contenuto[nome], `manca ${nome}`);
pretendi((contenuto['README.md'] ?? '').split('\n').length <= 200, 'README.md: più di 200 righe');
for (const [nome, testo] of testi.filter(([f]) => f.endsWith('.md'))) {
  for (const [, dove] of testo.matchAll(/\]\((?!https?:|#|mailto:|\.\.\/\.\.\/)([^)#\s]+)/g)) pretendi(existsSync(path.join(path.dirname(nome), dove)), `${nome}: collegamento rotto a ${dove}`);
}

// Segreti e dati personali: né per nome di file, né per contenuto.
const vietati = /(^|\/)(\.env(\.(?!example$).*)?|.*\.(key|crt|pem|p12|pfx)|id_rsa.*)$/;
for (const f of file) pretendi(!vietati.test(f), `${f}: questo file non deve stare nel repository`);
const spie = {
  'una chiave privata': /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  'una chiave di Google': /GOCSPX-[\w-]{20,}|AIza[\w-]{30,}|\d{9,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com/,
  'un webhook di Discord': /discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+/,
  'un token di GitHub': /\bgh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}/,
  'un indirizzo email': /\b[\w.+-]+@(?!example\.)[\w-]+\.(?:com|it|org|net|eu|io)\b/,
};
for (const [f, testo] of testi) {
  for (const [cosa, forma] of Object.entries(spie)) pretendi(!forma.test(testo), `${f}: sembra esserci ${cosa}`);
}
for (const riga of (contenuto['.env.example'] ?? '').split('\n')) pretendi(!/^(SECRET|.*_ID|.*_CLIENT_SECRET)=.+/.test(riga), '.env.example: i valori segreti devono restare vuoti');

if (problemi.length) {
  console.error(`Da sistemare:\n- ${problemi.join('\n- ')}`);
  process.exit(1);
}
console.log(`Controlli superati: versione ${version}, ${file.length} file, nessun segreto`);
