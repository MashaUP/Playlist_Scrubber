# Sicurezza e privacy

**Che cosa salva.** Nome utente, password cifrata (bcrypt), permessi di Spotify e Google cifrati (AES-256-GCM), richieste degli ultimi 30 giorni con i titoli delle voci sparite. Tutto resta nel MongoDB dei tuoi contenitori.

**Che cosa esce.** Solo le chiamate a Spotify, a Google e, per versione e link, a GitHub. Nessuna statistica.

**Che cosa non fa mai.** Non vede le password di Spotify e Google. Non tocca playlist diverse da quella chiesta. Non scrive token, chiavi o titoli nei log e nel report.

**Le chiavi.** Stanno solo in `.env`, che non va pubblicato. Se succede, cancellare il file non basta, perché resta nella storia: annulla le chiavi nei pannelli di Spotify e Google e cambia `SECRET`. Chi conosce `SECRET` e ha il database può leggere i permessi.

**Fuori dal tuo computer.** Così com'è, il sito risponde solo a chi lo apre dal computer che lo ospita. Per metterlo in rete servono almeno:
- un certificato vero al posto di quello di prova (`tls.crt` e `tls.key` nel volume `certificati`);
- `BASE_URL` con l'indirizzo pubblico, registrato anche nei due pannelli;
- un utente e una password per MongoDB e RabbitMQ, che ora si fidano della rete interna di Docker;
- copie di riserva del volume `dati`.

Il limite ai tentativi di accesso vale per ogni nodo web, non in totale.

**Segnalazioni.** Dalla scheda *Security* del repository, con *Report a vulnerability*, oppure su [Discord](https://discord.gg/EPsbQCuAkx) senza dettagli in pubblico.
