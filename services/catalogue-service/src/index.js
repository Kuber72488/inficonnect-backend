import 'dotenv/config';
import express from 'express';
import routes from './routes/catalogue.routes.js';
import { errorHandler } from '../../../shared/middlewares/errorHandler.js';
import { connectDB, syncDB } from '../../../shared/models/index.js';
import  connectRedis  from '../../../shared/utils/redisClient.js';

const app  = express();
const PORT = process.env.CATALOGUE_SERVICE_PORT || 3000;

app.use(express.json());
app.use('/api/catalogue', routes);
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'catalogue-service' }));
app.get('/api/catalogue/health', (_req, res) => res.json({ status: 'ok', service: 'catalogue-service' }));
app.use(errorHandler);

const start = async () => {
  await connectDB();
  await syncDB();
  await connectRedis();
  app.listen(PORT, () => console.log('[catalogue-service] Running on port ' + PORT));
};

start();
