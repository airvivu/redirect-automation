FROM node:20-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-pip openssh-client ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV OCT_FRONT=/app
ENV REDIRECT_DATA_DIR=/data
WORKDIR /app

COPY automation/scripts/requirements.txt automation/scripts/requirements.txt
RUN pip3 install --break-system-packages --no-cache-dir -r automation/scripts/requirements.txt

COPY automation/scripts automation/scripts
COPY automation/config automation/config
COPY automation/schedule.json automation/schedule.json
COPY automation/web automation/web
COPY automation/redirect-controller automation/redirect-controller

WORKDIR /app/automation/redirect-controller
RUN npm ci --omit=dev

RUN mkdir -p /data

EXPOSE 10000
CMD ["node", "server.js"]