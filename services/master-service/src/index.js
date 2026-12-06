import 'dotenv/config';
import express from 'express';
import routes from './routes/master.routes.js';
import settingsRoutes from "./routes/settings.routes.js";
import planRoutes from './routes/plan.routes.js';
import paymentRoutes from './routes/payment.routes.js';
import planUsageRoutes from './routes/planUsage.routes.js';
import billingTransactionRoutes from './routes/billingTransaction.route.js';
import contactFormRoutes from './routes/form.routes.js';
import { errorHandler } from '../../../shared/middlewares/errorHandler.js';
import { connectDB, syncDB } from '../../../shared/models/index.js';
import { getRedisClient } from '../../../shared/utils/redisClient.js';
import userTypeRoutes from './routes/userType.routes.js';
import ensMailSettingRoutes from './routes/ensMailSetting.routes.js';
import emailRoutes from './routes/email.routes.js';
import ensPdfRoutes from './routes/ensPdf.routes.js';
import ensCustomerSettingRoutes from './routes/ensCustomerSetting.routes.js';
import subscriptionLogRoutes from './routes/subscriptionLog.routes.js';
import notificationRoutes from './routes/notification.routes.js';

const app = express();
const PORT = process.env.MASTER_SERVICE_PORT || 3005;

app.use(express.json());
app.use('/api/master', routes);
app.use('/api/master', settingsRoutes);
app.use('/api/master', planRoutes);
app.use('/api/master', paymentRoutes);
app.use('/api/master', planUsageRoutes);
app.use('/api/master', billingTransactionRoutes);
app.use('/api/master', userTypeRoutes);
app.use('/api/master', emailRoutes);
app.use('/api/master/form', contactFormRoutes);
app.use('/api/master', ensMailSettingRoutes);
app.use('/api/master', ensPdfRoutes);
app.use('/api/master', ensCustomerSettingRoutes);
app.use('/api/master', subscriptionLogRoutes);
app.use('/api/master', notificationRoutes);
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'master-service' }));
app.get('/api/master/health', (_req, res) => res.json({ status: 'ok', service: 'master-service' }));
app.use(errorHandler);

const start = async () => {
  await connectDB();
  await syncDB();
  await getRedisClient(); // ✅ connect ho jaayega
  app.listen(PORT, () => console.log('[master-service] Running on port ' + PORT));
};

start();