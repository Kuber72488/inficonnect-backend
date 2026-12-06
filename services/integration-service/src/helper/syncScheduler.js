import cron from 'node-cron';
import { Integration } from '../../../../shared/models/index.js';
import { IntegrationService } from '../services/integration.service.js';

export const startSyncScheduler = () => {
  // Cron running every 5 minutes only between 12:00 AM midnight and 5:59 AM: '*/5 0-5 * * *'
  cron.schedule('*/5 0-5 * * *', async () => {
    console.log('[Sync Scheduler] Checking for integrations due for synchronization...');
    try {
      const activeIntegrations = await Integration.findAll({
        where: { autoSyncEnabled: true, status: 'active' }
      });

      const now = new Date();

      for (const integration of activeIntegrations) {
        try {
          let isDue = false;
          const { syncInterval, lastSyncedAt } = integration;

          if (!lastSyncedAt) {
            isDue = true;
          } else {
            const timeDiffMs = now.getTime() - new Date(lastSyncedAt).getTime();
            const timeDiffHours = timeDiffMs / (1000 * 60 * 60);

            if (syncInterval === 'daily' && timeDiffHours >= 24) {
              isDue = true;
            } else if (syncInterval === 'weekly' && timeDiffHours >= (24 * 7)) {
              isDue = true;
            } else if (syncInterval === 'monthly' && timeDiffHours >= (24 * 30)) {
              isDue = true;
            }
          }

          if (isDue) {
            console.log(`[Sync Scheduler] Triggering automatic sync for brandId ${integration.brandId} (Interval: ${syncInterval})...`);
            
            // Trigger background Shopify to DB sync
            await IntegrationService.syncProductsFromShopify(
              { domainName: integration.domainName, token: integration.token },
              { brandId: integration.brandId }
            );

            // Update lastSyncedAt
            await Integration.update(
              { lastSyncedAt: now },
              { where: { id: integration.id } }
            );

            console.log(`[Sync Scheduler] Sync queued successfully for brandId ${integration.brandId}.`);
          }
        } catch (itemError) {
          console.error(`[Sync Scheduler] Error syncing integration ID ${integration.id}:`, itemError.message);
        }
      }
    } catch (error) {
      console.error('[Sync Scheduler] Critical error in sync scheduler cron job:', error.message);
    }
  });
  console.log('[Sync Scheduler] Background product synchronization cron job registered successfully (running every 5 minutes between 12:00 AM and 6:00 AM).');
};
