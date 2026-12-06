FROM node:20-alpine
WORKDIR /app

COPY services/user-service/package*.json ./
RUN npm install

COPY shared/ ./shared/
COPY services/user-service/ ./services/user-service/

WORKDIR /app/services/user-service
EXPOSE 3000
CMD ["npm", "start"]
