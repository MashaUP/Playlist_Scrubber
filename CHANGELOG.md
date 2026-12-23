# Novità

## 2.0.0 – 23 dicembre 2026

Riscrittura della versione consegnata all'esame. È una versione maggiore perché il database va ricreato: password, sessioni e token sono salvati in un altro modo. Restano l'idea, l'architettura (nginx, due nodi web, coda, tre lavoratori) e gli indirizzi dell'API.

### Nuovo
- **Anteprima**: mostra che cosa è sparito prima di toglierlo. Dal sito è la scelta predefinita; dall'API si chiede con `anteprima`.
- **Le tue richieste**: stato, risultato e titoli tolti, per 30 giorni. La pagina si aggiorna da sola. Nell'API: `/jobs/api` e `/jobs/:id/api`.
- Si può incollare il link della playlist, non solo il codice.
- «Stato e aggiornamenti»: nodo che ha risposto, coda, lavoratori, nuove versioni e report da copiare.
- Pagine nuove, leggibili anche dal telefono.
- Certificato di prova creato all'avvio: non serve più prepararlo a mano.

### Sicurezza
- Si poteva entrare al posto di un altro scrivendo il suo numero nel cookie `user_id`. Ora vale solo la sessione, che cambia a ogni accesso.
- Il segreto delle sessioni era scritto nel codice, e all'avvio nasceva un utente di prova con password nota. Tolti entrambi.
- I token di Spotify e Google passavano dalla coda e dai log, e l'API li restituiva insieme alla password cifrata. Ora sono cifrati nel database e non escono da lì.
- Il collegamento con Google non controllava da dove arrivava la risposta. Ora sì, come quello con Spotify.
- La cartella con il codice dei modelli e alcune pagine di prova erano aperte a tutti. Tolte.
- Limite ai tentativi di accesso, password di almeno 8 caratteri, conferma con la password per eliminare l'account.

### Corretto
- **Da YouTube non veniva tolto niente.** Nella richiesta di cancellazione mancava uno spazio prima del permesso, e YouTube la rifiutava.
- **Dopo un'ora bisognava ricollegarsi.** Il rinnovo del permesso non funzionava: per Spotify lo fermava un nome sbagliato nel codice, per Google il token di rinnovo non veniva nemmeno salvato.
- **Le playlist lunghe restavano sporche.** Si leggeva solo la prima pagina. Ora si legge tutto, poi si toglie.
- **Una richiesta poteva andare persa.** Il messaggio veniva confermato dopo un secondo, comunque andasse. Ora si conferma alla fine; se il servizio non risponde si riprova fino a 3 volte.
- **I video cancellati non venivano riconosciuti, quelli privati dell'utente sì.** Si guardava solo la scritta «privato». Ora si chiede a YouTube quali video esistono ancora.
- **I lavoratori aspettavano un minuto fisso e non si ricollegavano.** Ora partono quando la coda è pronta e tornano da soli dopo un'interruzione.
- **Eliminare l'account dal sito non faceva niente.** La cancellazione non veniva mai eseguita.
- **Un link con i due punti bloccava la richiesta**, perché i due punti separavano i campi del messaggio. Ora il messaggio contiene solo un numero.

### Cambiato
- Spotify: nuovi indirizzi per le voci delle playlist (`/items`), obbligatori dal 2026, e ritorno su `127.0.0.1` perché `localhost` non è più accettato. **Nel pannello di Spotify e di Google va registrato l'indirizzo nuovo.**
- Node.js 24, MongoDB 8 e RabbitMQ 4 al posto di versioni non più aggiornate.
- Il file `.env` sta nella cartella principale ed è uno solo.
- Prove riscritte senza account di servizio: prima ne serviva uno vero.

### Tolto
- Sezioni segnaposto della pagina iniziale (contatti, squadra, social), W3.CSS e Font Awesome.
- Rotte di prova `/amqptest`, `/spotify/rmqtest`, `/spotify/ttest`.

## 1.0.0 – 2023

Versione consegnata per l'esame di Reti di calcolatori.
