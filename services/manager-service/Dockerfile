FROM node:20-alpine
WORKDIR /app

COPY services/manager-service/package*.json ./
RUN npm install

COPY shared/ ./shared/
COPY services/manager-service/ ./services/manager-service/

WORKDIR /app/services/manager-service
EXPOSE 3006
CMD ["npm", "start"]
