import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import { errorHandler } from '../../../shared/middlewares/errorHandler.js';
import { connectDB, syncDB } from '../../../shared/models/index.js';
import { getRedisClient } from '../../../shared/utils/redisClient.js';
import { autoNotify } from '../../../shared/middlewares/notify.js';
import staffRoutes from './routes/managerUsers.route.js';
import rolesRoutes from './routes/managerRoles.route.js';
import customerRoutes from './routes/customer.route.js';
import catalogueRoutes from './routes/catalogue.route.js';
import catalogueNoteRoutes from './routes/catalogueNote.route.js';
import superAdminCatalogueRoutes from './routes/superAdminCatalogue.route.js';
import staffAppointmentRoutes from './routes/staffAppointment.route.js';
import reminderRoutes from './routes/reminderSetting.route.js';
import campaignRoutes from './routes/campaign.route.js';
import { runReminderJob } from './services/reminderJob.service.js';
import { CampaignService } from './services/campaign.service.js';
// import { sequelize } from '../../../shared/models/index.js';

const app = express();
const PORT = process.env.MANAGER_SERVICE_PORT || 3006;

app.use(express.json());
app.use(autoNotify); // ✅ real-time notifications — 1 line, koi controller nahi chheda

// ── Static file serving — uploaded PDFs ke liye ────────────────────────────
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));
app.use('/api/manager/staff', staffRoutes);
app.use('/api/manager/roles', rolesRoutes);
app.use('/api/manager/customers', customerRoutes);
app.use('/api/manager/catalogues', catalogueRoutes);
app.use('/api/manager/super-admin/catalogues', superAdminCatalogueRoutes);
app.use('/api/manager/catalogue-notes', catalogueNoteRoutes);
app.use('/api/manager/staff-appointments', staffAppointmentRoutes);
app.use('/api/manager/reminders', reminderRoutes);
app.use('/api/manager/campaigns', campaignRoutes);

app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'manager-service' }));
app.get('/api/manager/health', (_req, res) => res.json({ status: 'ok', service: 'manager-service' }));
app.use(errorHandler);

// // Ensure storeId columns exist in database (auto-migration fallback)
// async function ensureStoreIdColumns() {
//   try {
//     // Add storeId to Appointments if not exists
//     await sequelize.query(`
//       ALTER TABLE Appointments
//       ADD COLUMN storeId INT NOT NULL DEFAULT 0;
//     `).catch(() => {
//       console.log('[DB] storeId already exists in Appointments');
//     });

//     // Add storeId to StaffAvailabilities if not exists
//     await sequelize.query(`
//       ALTER TABLE StaffAvailabilities
//       ADD COLUMN storeId INT NOT NULL DEFAULT 0;
//     `).catch(() => {
//       console.log('[DB] storeId already exists in StaffAvailabilities');
//     });

//     // Create indexes
//     await sequelize.query(`
//       CREATE INDEX IF NOT EXISTS idx_appointments_store_id ON Appointments(storeId);
//     `).catch(() => {});

//     await sequelize.query(`
//       CREATE INDEX IF NOT EXISTS idx_staff_availabilities_store_id ON StaffAvailabilities(storeId);
//     `).catch(() => {});

//     await sequelize.query(`
//       CREATE INDEX IF NOT EXISTS idx_staff_availabilities_store_date ON StaffAvailabilities(storeId, specificDate);
//     `).catch(() => {});

//     // Populate storeId values from Catalogues
//     await sequelize.query(`
//       UPDATE Appointments a
//       SET storeId = (
//         SELECT c.storeId FROM Catalogues c
//         WHERE c.id = a.catalogueId
//         LIMIT 1
//       )
//       WHERE storeId = 0 OR storeId IS NULL;
//     `).catch(err => console.log('[DB] Appointments populate error:', err.message));

//     await sequelize.query(`
//       UPDATE StaffAvailabilities sa
//       SET storeId = (
//         SELECT DISTINCT c.storeId FROM Catalogues c
//         WHERE c.staffId = sa.staffId
//         LIMIT 1
//       )
//       WHERE storeId = 0 OR storeId IS NULL;
//     `).catch(err => console.log('[DB] StaffAvailabilities populate error:', err.message));

//     console.log('✅ [DB] storeId columns ensured in both tables');
//   } catch (error) {
//     console.error('❌ [DB] Error ensuring storeId columns:', error.message);
//   }
// }

const start = async () => {
  await connectDB();
  await syncDB();
  // await ensureStoreIdColumns();
  await getRedisClient();

    // Reminder job start karo
    runReminderJob(); // server start pe ek baar
    setInterval(runReminderJob, 60 * 1000); // phir har 1 minute

    // Campaign automation cron job start karo
    CampaignService.initCampaignCron();

    app.listen(PORT, () => console.log('[manager-service] Running on port ' + PORT));
  };
  // app.listen(PORT, () => console.log('[manager-service] Running on port ' + PORT));


start();