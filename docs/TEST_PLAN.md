# Prove

## Comandi

| Comando | Che cosa prova | Che cosa serve |
|:--|:--|:--|
| `npm test` | Versioni, documenti, segreti, lint, funzioni singole | Node.js |
| `npm run test:integrazione` | Sito, API, coda e lavoratore insieme, con guasti simulati | MongoDB e RabbitMQ su questo computer, oppure `TEST_MONGO_URI` e `TEST_RABBITMQ_URL` |
| `npm run test:e2e` | Il giro completo in un browser vero, con clic veri | Come sopra, più Playwright per Python |

Per avere al volo i due servizi:

```bash
docker run -d --rm -p 27017:27017 --name prova-mongo mongo:8
docker run -d --rm -p 5672:5672 --name prova-coda rabbitmq:4-alpine
```

A ogni push GitHub esegue tutto, poi accende gli otto contenitori e controlla che rispondano entrambi i nodi.

## Servizi finti

`test/finti/servizi.js` prende il posto di Spotify, Google e GitHub. Le risposte sono scritte seguendo la documentazione ufficiale del 23 dicembre 2026, **non copiate da risposte vere**: se la documentazione sbaglia, sbagliano anche le prove.

## Non coperto

- Account veri di Spotify e Google.
- Playlist di migliaia di voci e quota giornaliera di YouTube con numeri veri.
- Safari e Firefox.

## Prova a mano con account veri

Usa playlist di prova: le voci tolte non si recuperano con un clic.

1. Compila `.env`, avvia, crea un account.
2. Collega Spotify. Deve tornare al sito con «Spotify collegato».
3. Prepara una playlist con un brano non più disponibile, un file locale e qualche brano normale. Chiedi l'anteprima: deve elencare solo il primo.
4. Premi «Togli questa voce» e controlla nell'app di Spotify.
5. Ripeti con YouTube: un video cancellato, un tuo video privato, uno normale. Deve sparire solo il primo.
6. Aspetta più di un'ora e chiedi un'altra anteprima: deve funzionare senza ricollegarsi.
7. Durante una pulizia lunga spegni un lavoratore con `docker kill playlist-scrubber-worker-1`: la richiesta deve arrivare in fondo.
8. In «Account» scollega i due servizi ed elimina l'account.
