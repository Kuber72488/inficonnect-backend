import 'dotenv/config';
import express from 'express';
import routes from './routes/integration.route.js';
import rolesRoutes from './routes/roles.route.js';
import adminUsersRoutes from './routes/superadminusers.route.js';
import storeRoutes from './routes/store.route.js';
import { errorHandler } from '../../../shared/middlewares/errorHandler.js';
import { connectDB, syncDB } from '../../../shared/models/index.js';
import { getRedisClient } from '../../../shared/utils/redisClient.js';
import { autoNotify } from '../../../shared/middlewares/notify.js';
import { connectQueue, consumeQueue, QUEUES } from './helper/rabbitmq.js';
import { IntegrationService } from './services/integration.service.js';
import brandSettingRoutes from './routes/brandSetting.route.js';
import appearanceThemeRoutes from './routes/appearanceTheme.route.js';
import uploadRoutes from './routes/upload.route.js';
import analyticsRoutes from './routes/analytics.route.js';
import attributeRoutes from './routes/attribute.route.js';
import micrositeConfigRoutes from './routes/micrositeConfig.route.js';
import { startSyncScheduler } from './helper/syncScheduler.js';

const app = express();
const PORT = process.env.INTEGRATION_SERVICE_PORT || 4006;

app.use(express.json());
app.use(autoNotify); // ✅ real-time notifications — 1 line, koi controller nahi chheda
app.use('/upload', uploadRoutes);
app.use('/api/integrations/upload', uploadRoutes);
app.use('/api/integrations/roles', rolesRoutes);
app.use('/api/integrations/admin-users', adminUsersRoutes);
app.use('/api/integrations/stores', storeRoutes);
app.use('/api/integrations/brand-settings', brandSettingRoutes);
app.use('/api/integrations/appearance', appearanceThemeRoutes);
app.use('/api/integrations/analytics', analyticsRoutes);
app.use('/api/integrations/attributes', attributeRoutes);
app.use('/api/integrations/microsite-config', micrositeConfigRoutes);
app.use('/api/integrations', routes);
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'integration-service' }));
app.get('/api/integrations/health', (_req, res) => res.json({ status: 'ok', service: 'integration-service' }));
app.use(errorHandler);

const start = async () => {
  await connectDB();
  await syncDB();
  await getRedisClient();
  await connectQueue();
  consumeQueue(QUEUES.PRODUCT, IntegrationService.saveProductToDb);
  consumeQueue(QUEUES.CUSTOMER, IntegrationService.saveCustomerToDb);
  consumeQueue(QUEUES.ORDER, IntegrationService.saveOrderToDb);
  startSyncScheduler();
  app.listen(PORT, () => console.log('[integration-service] Running on port ' + PORT));
};

start();