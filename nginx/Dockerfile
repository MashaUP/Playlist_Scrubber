FROM nginx:stable-alpine
RUN apk add --no-cache openssl
# L'immagine ufficiale esegue gli script di questa cartella e sostituisce ${BASE_URL} nel modello.
COPY --chmod=755 certificato.sh /docker-entrypoint.d/05-certificato.sh
COPY web.conf.template /etc/nginx/templates/default.conf.template
