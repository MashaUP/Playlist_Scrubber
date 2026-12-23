// Accende tutto quello che serve alla prova dal browser: servizi finti, un nodo web e un lavoratore, ognuno nel suo processo.
// MongoDB e RabbitMQ devono già girare (TEST_MONGO_URI e TEST_RABBITMQ_URL, altrimenti questo computer).
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { apriFinti } from '../finti/servizi.js';

const radice = path.resolve(import.meta.dirname, '../..');
const porta = Number(process.env.E2E_PORT ?? 3210);
const finti = await apriFinti({ porta: porta + 1 });
const ambiente = {
  ...process.env,
  ...finti.ambiente,
  BASE_URL: `http://127.0.0.1:${porta}`,
  PORT: String(porta),
  SECRET: randomBytes(32).toString('hex'),
  MONGO_URI: `${(process.env.TEST_MONGO_URI ?? 'mongodb://127.0.0.1:27017').replace(/\/$/, '')}/e2e-${randomUUID()}`,
  RABBITMQ_URL: process.env.TEST_RABBITMQ_URL ?? 'amqp://127.0.0.1:5672',
};
const figli = [['web', 'server/index.js'], ['lavoratore', 'worker/index.js']].map(([nome, file]) =>
  spawn(process.execPath, [file], { cwd: radice, env: { ...ambiente, INSTANCE: nome }, stdio: ['ignore', 'inherit', 'inherit'] }),
);
for (const f of figli) f.once('exit', (codice) => { if (codice) process.exit(codice); });

for (let i = 0; ; i++) {
  const r = await fetch(`${ambiente.BASE_URL}/salute`).catch(() => null);
  if (r?.ok) break;
  if (i > 100) throw new Error('il nodo web non parte');
  await new Promise((ok) => setTimeout(ok, 200));
}
console.log(`PRONTO ${ambiente.BASE_URL} ${finti.indirizzo}`);

async function chiudi() {
  await Promise.all(figli.map((f) => new Promise((ok) => {
    f.once('exit', ok);
    f.kill('SIGTERM');
  })));
  await finti.chiudi();
  const { default: mongoose } = await import('mongoose');
  await mongoose.connect(ambiente.MONGO_URI);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  process.exit(0);
}
process.once('SIGTERM', chiudi);
process.once('SIGINT', chiudi);
