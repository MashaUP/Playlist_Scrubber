# Una sola immagine per i nodi web e per i lavoratori: cambia solo il comando (vedi docker-compose.yml).
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY version.json links.json ./
COPY common common
COPY server server
COPY worker worker
USER node
EXPOSE 3000
CMD ["node", "server/index.js"]
