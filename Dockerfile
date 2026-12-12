# FirmAuth: imagen de producción. Se construye en dos etapas para que la imagen final no lleve herramientas de desarrollo.
FROM node:22-alpine AS dependencias
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production PORT=4000 ALMACEN_DIR=/datos/almacen EMISOR_CLAVE_DIR=/datos/claves
WORKDIR /app
RUN addgroup -S firmauth && adduser -S firmauth -G firmauth && mkdir -p /datos/almacen /datos/claves && chown -R firmauth:firmauth /datos
COPY --from=dependencias /app/node_modules ./node_modules
COPY package.json ./
COPY app ./app
COPY src ./src
COPY scripts ./scripts
COPY sql ./sql
COPY public ./public
USER firmauth
VOLUME ["/datos"]
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s CMD wget -qO- http://localhost:4000/salud || exit 1
CMD ["node", "app/servidor.js"]
