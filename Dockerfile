FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY src ./src
COPY public ./public
COPY data ./data
ENV HOST=0.0.0.0 PORT=8080 DB_PATH=/data/twiggy.sqlite
RUN mkdir -p /data && chown node:node /data
EXPOSE 8080
CMD ["node","src/server.js"]
