# Use repo-root Dockerfile.redirect-controller on Render (context = repo root).
FROM node:20-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    python3 python3-requests openssh-client ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV OCT_FRONT=/app
ENV REDIRECT_DATA_DIR=/data
ENV NODE_ENV=production

WORKDIR /app
COPY automation/scripts automation/scripts
COPY automation/config automation/config
COPY automation/schedule.json automation/schedule.json
COPY automation/web automation/web

WORKDIR /app/automation/redirect-controller
COPY automation/redirect-controller/package.json automation/redirect-controller/package-lock.json ./
RUN npm ci --omit=dev \
  && test -f node_modules/express/package.json \
  && node -e "require('express'); console.log('express ok in build')"

COPY automation/redirect-controller/server.js ./server.js
COPY automation/redirect-controller/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 10000
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server.js"]