import 'dotenv/config';
import express from 'express';
import routes from './routes/user.routes.js';
import { errorHandler } from '../../../shared/middlewares/errorHandler.js';
import { connectDB, syncDB } from '../../../shared/models/index.js';
import { getRedisClient } from '../../../shared/utils/redisClient.js';

const app  = express();
const PORT = process.env.USER_SERVICE_PORT || 3000;

app.use(express.json());
app.use('/api/users', routes);
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'user-service' }));
app.get('/api/users/health', (_req, res) => res.json({ status: 'ok', service: 'user-service' }));
app.use(errorHandler);

const start = async () => {
  await connectDB();
  await syncDB();
  await getRedisClient(); 
  app.listen(PORT, () => console.log('[user-service] Running on port ' + PORT));
};

start();
