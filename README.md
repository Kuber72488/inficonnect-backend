# InfiConnect Backend — Microservices

## Stack
- Node.js + Express (ES6 via Babel)
- PostgreSQL + **Sequelize ORM**
- Redis (session blacklist + caching)
- Docker + Docker Compose

## Services

| Service           | Port | Description                          |
|-------------------|------|--------------------------------------|
| api-gateway       | 3000 | Entry point, proxy to all services   |
| auth-service      | 3001 | Register, Login, JWT, Refresh token  |
| rbac-service      | 3002 | Roles, Permissions, User-Role assign |
| user-service      | 3003 | User profiles, search, pagination    |
| catalogue-service | 3004 | Items CRUD, search, Redis cache      |
| notification-svc  | 3005 | Email/push (stub)                    |
| payment-service   | 3006 | Payments (stub)                      |
| media-service     | 3007 | File uploads (stub)                  |

## Sequelize Methods Used (aapke UOM jaisa)
```js
Model.findOne({ where })
Model.findAndCountAll({ where, order, limit, offset })
Model.create({})
Model.update({}, { where })
Model.destroy({ where })
Model.findOrCreate({ where, defaults })
```

## Quick Start
```bash
cp .env.example .env
# Fill JWT_SECRET, DB passwords in .env

docker-compose up --build
```

## Dev (without Docker)
```bash
cd services/auth-service
npm install
npm run dev
```

## Add New Service
1. Copy any existing service folder
2. Create your Model in `shared/models/`
3. Export it from `shared/models/index.js`
4. Write controller/service in your style
5. Add to `docker-compose.yml`
# inficonnect-backend
