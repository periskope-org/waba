# Build from the repo root: docker build -f apps/server/Dockerfile .
FROM node:24-slim AS build
WORKDIR /repo
RUN corepack enable
COPY . .
RUN yarn workspaces focus server && yarn workspace server build

FROM node:24-slim
WORKDIR /repo
RUN corepack enable
ENV NODE_ENV=production
COPY package.json yarn.lock .yarnrc.yml ./
COPY apps/server/package.json apps/server/
RUN yarn workspaces focus server --production && yarn cache clean --all
COPY apps/server/drizzle apps/server/drizzle
COPY apps/server/public apps/server/public
# The blog and changelog (read at startup, served as markdown, feeds and JSON). Checked by the build above.
COPY apps/web/content apps/web/content
COPY --from=build /repo/apps/server/dist apps/server/dist
WORKDIR /repo/apps/server
USER node
EXPOSE 8080
CMD ["node", "--enable-source-maps", "dist/index.js"]
