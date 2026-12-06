import 'dotenv/config';
import express from 'express';
import routes from './routes/rbac.routes.js';
import { errorHandler } from '../../../shared/middlewares/errorHandler.js';
import { connectDB, syncDB } from '../../../shared/models/index.js';
import { getRedisClient } from '../../../shared/utils/redisClient.js';
import { autoNotify } from '../../../shared/middlewares/notify.js';

const app = express();
const PORT = process.env.RBAC_SERVICE_PORT || 3002;

app.use(express.json());
app.use(autoNotify); // ✅ real-time notifications — 1 line, koi controller nahi chheda
app.use('/api/rbac', routes);
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'rbac-service' }));
app.get('/api/rbac/health', (_req, res) => res.json({ status: 'ok', service: 'rbac-service' }));
app.use(errorHandler);

const start = async () => {
  await connectDB();
  await syncDB();
  await getRedisClient(); // ✅ connect ho jaayega
  app.listen(PORT, () => console.log('[rbac-service] Running on port ' + PORT));
};

start();