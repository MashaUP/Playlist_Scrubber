# Architettura

## Contenitori

| Servizio | Quanti | Compito | Parla con |
|:--|:-:|:--|:--|
| `nginx` | 1 | TLS, distribuzione delle richieste, reindirizzamento da HTTP | nodi web |
| `node1`, `node2` | 2 | Pagine, API, OAuth, messa in coda | MongoDB, RabbitMQ, Spotify, Google |
| `worker` | 3 | Una pulizia alla volta | MongoDB, RabbitMQ, Spotify, Google |
| `mongo` | 1 | Utenti, sessioni, richieste | – |
| `rabbitmq` | 1 | Coda «pulizie» | – |

Due reti: `fronte` (nginx e nodi web) e `retro` (nodi web, lavoratori, database, coda). nginx non può raggiungere il database.

## Una pulizia, passo per passo

1. Il nodo web controlla il link, crea la richiesta in MongoDB e mette in coda il suo numero. Aspetta la conferma di RabbitMQ: se non arriva, cancella la richiesta e lo dice.
2. Un lavoratore libero prende il messaggio e legge **tutta** la playlist. Togliendo mentre si sfoglia, le pagine scorrerebbero e qualche voce verrebbe saltata.
3. Se è un'anteprima si ferma qui. Altrimenti toglie le voci (Spotify a gruppi di 100, YouTube una alla volta) e annota ogni gruppo tolto.
4. Scrive l'esito e solo allora conferma il messaggio.

Se il servizio risponde 429 o 5xx, o non risponde, il lavoratore aspetta quanto chiesto e rimette il messaggio in coda: 3 tentativi, attese fino a 60 secondi. Se il lavoratore si spegne, RabbitMQ consegna il messaggio a un altro. Ripetere è sicuro: una voce già tolta non si trova più.

Due richieste aperte sulla stessa playlist non possono esistere: lo impedisce un indice unico di MongoDB, non un controllo nel codice.

## Moduli

| File | Contenuto |
|:--|:--|
| `common/config.js` | Variabili d'ambiente e controlli all'avvio |
| `common/cifra.js` | Cifratura dei token, con chiave ricavata da `SECRET` |
| `common/modelli.js` | Raccolte `utenti` e `pulizie` |
| `common/coda.js` | RabbitMQ: invio con conferma, ascolto uno alla volta, ripresa automatica |
| `common/collegamenti.js` | Permessi: salvarli, rinnovarli, cancellarli |
| `common/servizi/` | `spotify.js` e `youtube.js` hanno le stesse funzioni: per aggiungere un servizio se ne scrive un terzo |
| `common/progetto.js` | Versione, link, ricerca di aggiornamenti |
| `server/rotte/` | Account, collegamenti, pulizie, stato |
| `worker/pulizia.js` | I quattro passi qui sopra |

## Dati

| Raccolta | Campi principali | Durata |
|:--|:--|:--|
| `utenti` | `uname`, `pword` (bcrypt), `spotify` e `youtube` (permesso, rinnovo, scadenza) | Fino all'eliminazione |
| `pulizie` | `utente`, `servizio`, `playlist`, `anteprima`, `stato`, `trovati`, `rimossi`, `errore` | 30 giorni |
| `sessioni` | Gestite da `connect-mongo` | 1 giorno |

## Limiti noti

- Durante un'attesa il lavoratore resta occupato. Con tre lavoratori e attese di un minuto al massimo va bene; con molti utenti servirebbe una coda per i rinvii.
- Il limite ai tentativi di accesso è in memoria, quindi vale per nodo.
- MongoDB e RabbitMQ hanno una sola copia: se si fermano, il sito aspetta che tornino.
- `mongodb` in `package.json` deve restare alla versione usata da `mongoose`: lo controlla `npm run check`.
