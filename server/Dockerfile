FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app/server

COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY shared /app/shared
COPY server/src ./src
COPY server/scripts ./scripts

RUN mkdir -p /app/server/uploads

EXPOSE 4000

CMD ["node", "src/index.js"]
