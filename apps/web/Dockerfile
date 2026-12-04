# Build from the repo root: docker build -f apps/web/Dockerfile .
FROM node:24-slim AS build
WORKDIR /repo
RUN corepack enable
COPY . .
# next.config.ts bakes its rewrites (login, console API, .md pages) into the build, so the API origin is a build arg.
ARG API_ORIGIN=https://mcp.waba.cloud
ARG NEXT_PUBLIC_SITE_URL=https://waba.cloud
ARG NEXT_PUBLIC_MCP_URL=https://mcp.waba.cloud/mcp
ARG NEXT_PUBLIC_DOCS_URL=https://waba.cloud/docs
ENV NEXT_TELEMETRY_DISABLED=1
RUN yarn workspaces focus web && yarn workspace web build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080 HOSTNAME=0.0.0.0
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 8080
CMD ["node", "apps/web/server.js"]
