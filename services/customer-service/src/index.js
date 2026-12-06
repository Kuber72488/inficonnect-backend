import 'dotenv/config';
import express from 'express';
import { errorHandler } from '../../../shared/middlewares/errorHandler.js';
import { connectDB, syncDB } from '../../../shared/models/index.js';
import { getRedisClient } from '../../../shared/utils/redisClient.js';
import { autoNotify } from '../../../shared/middlewares/notify.js';
import appointmentRoutes from './routes/appointment.route.js';
import cartRoutes from "./routes/cart.route.js"
import wishlistRoutes from "./routes/wishlist.route.js";
import checkoutRoutes from './routes/checkout.route.js';
import orderRoutes from './routes/order.route.js';
import couponRoutes from './routes/coupon.route.js';
import cartQuoteRoutes from './routes/cartQuote.route.js';

const app = express();
const PORT = process.env.CUSTOMER_SERVICE_PORT || 3007;

app.use(express.json());
app.use(autoNotify);

app.use('/api/customer/appointments', appointmentRoutes);
app.use('/api/customer/cart', cartRoutes);
app.use('/api/customer/wishlist', wishlistRoutes);
app.use('/api/customer/checkout', checkoutRoutes);
app.use('/api/customer/orders', orderRoutes);
app.use('/api/customer/coupons', couponRoutes);
app.use('/api/customer/microsite/cart', cartQuoteRoutes);
app.use('/microsite/cart', cartQuoteRoutes);

app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'customer-service' }));
app.get('/api/customer/health', (_req, res) => res.json({ status: 'ok', service: 'customer-service' }));
app.use(errorHandler);

const start = async () => {
  await connectDB();
  await syncDB();
  await getRedisClient();
  app.listen(PORT, () => console.log('[customer-service] Running on port ' + PORT));
};

start();