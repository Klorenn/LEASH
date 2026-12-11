FROM node:24.24.0-bookworm-slim AS web-build
WORKDIR /app
COPY apps/web/package*.json ./
RUN npm ci
COPY apps/web/index.html apps/web/styles.css apps/web/app.js apps/web/server.mjs apps/web/stellar.mjs apps/web/wallet.js apps/web/landing.html apps/web/landing.css apps/web/landing.js ./
COPY apps/web/assets ./assets
RUN npm run build && npm prune --omit=dev

FROM node:24.24.0-bookworm-slim AS web
WORKDIR /app
COPY --from=web-build /app ./
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4173
USER node
CMD ["node", "server.mjs"]

FROM node:24.24.0-bookworm-slim AS seller
WORKDIR /app
COPY services/seller/package*.json ./
RUN npm ci
COPY services/seller/src ./src
COPY services/seller/tsconfig.json ./
ENV NODE_ENV=production SELLER_PORT=4021
USER node
CMD ["npm", "start"]
