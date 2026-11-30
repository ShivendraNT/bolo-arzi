# Build the web app
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# Run: a tiny Node server (no npm dependencies) plus edge-tts for natural voices (free, no key)
FROM node:22-alpine
RUN apk add --no-cache python3 py3-pip && pip install --no-cache-dir --break-system-packages edge-tts==7.3.1
WORKDIR /app
# Letters and phone calls are dated in India's time zone, whatever the host's clock zone is.
ENV NODE_ENV=production PORT=3000 TZ=Asia/Kolkata
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server
COPY server.mjs ai.mjs voices.mjs telephony.mjs ./
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:3000/api/health || exit 1
CMD ["node", "server.mjs"]
