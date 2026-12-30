# Same image as /Dockerfile.redirect-controller — context must be **repo root**.
FROM node:20-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    python3 python3-requests openssh-client ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV OCT_FRONT=/app
ENV REDIRECT_DATA_DIR=/data
WORKDIR /app

COPY automation/scripts automation/scripts
COPY automation/config automation/config
COPY automation/schedule.json automation/schedule.json
COPY automation/web automation/web
COPY automation/redirect-controller/package.json automation/redirect-controller/package-lock.json \
  automation/redirect-controller/
WORKDIR /app/automation/redirect-controller
RUN npm ci --omit=dev --prefer-offline

COPY automation/redirect-controller/server.js automation/redirect-controller/server.js
COPY automation/redirect-controller/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && mkdir -p /data

ENV NODE_ENV=production
EXPOSE 10000
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server.js"]