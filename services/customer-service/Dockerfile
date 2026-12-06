FROM node:20-alpine
WORKDIR /app

COPY services/customer-service/package*.json ./
RUN npm install

COPY shared/ ./shared/
COPY services/customer-service/ ./services/customer-service/

WORKDIR /app/services/customer-service
EXPOSE 3007
CMD ["npm", "start"]
