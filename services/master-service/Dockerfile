FROM node:20-alpine
WORKDIR /app

COPY services/master-service/package*.json ./
RUN npm install

COPY shared/ ./shared/
COPY services/master-service/ ./services/master-service/

WORKDIR /app/services/master-service
EXPOSE 3000
CMD ["npm", "start"]
