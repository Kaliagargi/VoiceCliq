FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json tsconfig.json ./
RUN npm ci
COPY src ./src
RUN npm run build

FROM node:22-alpine AS runner
RUN apk add --no-cache ffmpeg ca-certificates && addgroup -S worker && adduser -S worker -G worker
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
RUN mkdir -p /tmp/drishtiai-worker && chown -R worker:worker /app /tmp/drishtiai-worker
USER worker
CMD ["node", "dist/index.js"]
