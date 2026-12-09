# ANIE-HMI web server (Node 22 LTS). Database: MariaDB 11.4 (see docker-compose.yml)
FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app

# Production dependencies only (ffmpeg-static downloads its Linux binary here)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Only what server.js serves or needs at runtime
COPY server.js app.js index.html cms.html style.css seed-data.json ./
# Legacy logo files only (new logos/videos are stored in MariaDB); server.js creates it at start
RUN mkdir -p uploads && chown node:node uploads

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/logo').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
