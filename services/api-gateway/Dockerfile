FROM node:20-alpine
WORKDIR /app

# Install at root so /app/node_modules is accessible from shared/
COPY services/api-gateway/package*.json ./
RUN npm install

COPY shared/ ./shared/
COPY services/api-gateway/ ./services/api-gateway/

WORKDIR /app/services/api-gateway
EXPOSE 3000
CMD ["npm", "start"]
