FROM node:20-alpine
WORKDIR /app

COPY services/integration-service/package*.json ./
RUN npm install

COPY shared/ ./shared/
COPY services/integration-service/ ./services/integration-service/

WORKDIR /app/services/integration-service
EXPOSE 3000
CMD ["npm", "start"]
