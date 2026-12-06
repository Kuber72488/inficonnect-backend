import 'dotenv/config';
import express from 'express';
import authRoutes from './routes/auth.routes.js';
import { errorHandler } from '../../../shared/middlewares/errorHandler.js';
import { connectDB } from '../../../shared/config/database.js';
import { syncDB } from '../../../shared/models/index.js';
import { getRedisClient } from '../../../shared/utils/redisClient.js';

const app = express();
const PORT = process.env.AUTH_SERVICE_PORT || 3001;

app.use(express.json());
app.use('/api/auth', authRoutes);
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'auth-service' }));
app.get('/api/auth/health', (_req, res) => res.json({ status: 'ok', service: 'auth-service' }));
app.use(errorHandler);

const start = async () => {
  await connectDB();
  await syncDB();
  await getRedisClient(); // ✅ connect ho jaayega
  app.listen(PORT, () => console.log(`[Auth Service] Running on port ${PORT}`));
};

start();