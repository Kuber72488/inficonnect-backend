import { Op } from 'sequelize';
import {
    Catalogue, CatalogueProduct, Customer,
    ReminderSetting, ReminderLog,
} from '../../../../shared/models/index.js';
import { sendReminderWhatsapp, getMicrositeUrl } from '../../../../shared/utils/mailer.js';

export async function runReminderJob() {
    console.log('[ReminderJob] Running at', new Date().toISOString());

    const catalogues = await Catalogue.findAll({
        where: {
            isActive: true,
            shareToken: { [Op.ne]: null },
            sharedAt: { [Op.ne]: null },
        },
        include: [
            { model: Customer, as: 'customer', attributes: ['id', 'name', 'phone'] }, // email hata ke phone
        ],
    });

    for (const catalogue of catalogues) {
        try {
            const customer = catalogue.customer;
            if (!customer?.phone) continue; // email ki jagah phone check

            const setting = await ReminderSetting.findOne({
                where: { staffId: catalogue.staffId, isActive: true, catalogueId: catalogue.id },
            }) || await ReminderSetting.findOne({
                where: { staffId: catalogue.staffId, isActive: true, catalogueId: null },
            });

            if (!setting) continue;

            const delayMs = setting.unit === 'days'
                ? setting.value * 24 * 60 * 60 * 1000
                : setting.value * 60 * 1000;

            const sendAfter = new Date(new Date(catalogue.sharedAt).getTime() + delayMs);
            const now = new Date();
            if (now < sendAfter) continue;

            const alreadySent = await ReminderLog.findOne({
                where: { catalogueId: catalogue.id, customerId: customer.id, status: 'sent' },
            });
            if (alreadySent) continue;

            const productCount = await CatalogueProduct.count({ where: { catalogueId: catalogue.id } });
            if (productCount === 0) continue;

            const baseUrl = await getMicrositeUrl(catalogue.brandId);
            const shareUrl = `${baseUrl}/catalogue?token=${catalogue.shareToken}`;

            await sendReminderWhatsapp({
                toPhone: customer.phone,
                customerName: customer.name,
                catalogueName: catalogue.name,
                shareUrl,
                staffName: 'Our Team',
                brandId: catalogue.brandId,
            });

            await ReminderLog.create({
                catalogueId: catalogue.id,
                customerId: customer.id,
                staffId: catalogue.staffId,
                sentAt: new Date(),
                status: 'sent',
                channel: 'whatsapp', // agar log me channel track karna ho
            });

            console.log(`[ReminderJob] WhatsApp sent → ${customer.phone} (catalogue: ${catalogue.id})`);

        } catch (err) {
            console.error(`[ReminderJob] Failed for catalogue ${catalogue.id}:`, err.message);
            await ReminderLog.create({
                catalogueId: catalogue.id,
                customerId: catalogue.customerId,
                staffId: catalogue.staffId,
                sentAt: new Date(),
                status: 'failed',
                error: err.message,
            }).catch(() => { });
        }
    }

    console.log('[ReminderJob] Done');
}