FROM node:24-bookworm-slim
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY --chown=node:node backend/ ./
COPY --chown=node:node frontend/ /app/frontend/
ENV NODE_ENV=production NODE_USE_ENV_PROXY=1
USER node
CMD ["node", "server.js"]
