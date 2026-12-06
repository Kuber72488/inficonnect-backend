FROM node:20-alpine
WORKDIR /app

COPY services/auth-service/package*.json ./
RUN npm install

COPY shared/ ./shared/
COPY services/auth-service/ ./services/auth-service/

WORKDIR /app/services/auth-service
EXPOSE 3000
CMD ["npm", "start"]
