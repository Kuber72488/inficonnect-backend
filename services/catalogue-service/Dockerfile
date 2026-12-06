FROM node:20-alpine
WORKDIR /app

COPY services/catalogue-service/package*.json ./
RUN npm install

COPY shared/ ./shared/
COPY services/catalogue-service/ ./services/catalogue-service/

WORKDIR /app/services/catalogue-service
EXPOSE 3000
CMD ["npm", "start"]
