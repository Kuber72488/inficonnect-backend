FROM node:20-alpine
WORKDIR /app

COPY services/rbac-service/package*.json ./
RUN npm install

COPY shared/ ./shared/
COPY services/rbac-service/ ./services/rbac-service/

WORKDIR /app/services/rbac-service
EXPOSE 3000
CMD ["npm", "start"]
