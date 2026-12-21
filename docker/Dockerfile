FROM node:22-bookworm@sha256:9e8b1147e80ab337b0f2f41bfac690fea276ca07260da6131096cee403152d63

WORKDIR /opt/nightshield
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-fund --no-audit && node_modules/.bin/vitest --version
COPY --chmod=0555 nightshield-check.cjs /usr/local/bin/nightshield-check
ENV npm_config_offline=true npm_config_update_notifier=false
USER node
WORKDIR /workspace
