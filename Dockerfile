# Bản thử kiosk trên web (máy chủ và máy rửa giả lập). Không cần cài gói nào.
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY web-preview ./web-preview
COPY android/app/src/main/assets/ui ./android/app/src/main/assets/ui
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER node
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:${PORT}/healthz || exit 1
CMD ["node", "web-preview/server.js"]
