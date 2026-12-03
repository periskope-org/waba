# waba.cloud/docs. Build from the repo root: docker build -f apps/docs/Dockerfile .
FROM node:24-slim AS build
WORKDIR /repo
RUN corepack enable
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN yarn workspaces focus docs && yarn workspace docs build

# The standalone output carries its own traced node_modules; only static files need copying.
FROM node:24-slim
WORKDIR /repo
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /repo/apps/docs/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/docs/.next/static apps/docs/.next/static
COPY --from=build --chown=node:node /repo/apps/docs/public apps/docs/public
USER node
EXPOSE 8080
CMD ["node", "apps/docs/server.js"]
