import 'dotenv/config';
import { PlanUsage, Plan, BillingTransaction, connectDB } from '../../../shared/models/index.js';

async function backfill() {
    await connectDB();

    const activeUsages = await PlanUsage.findAll({
        where: { status: 'active' },
        include: [{ model: Plan, as: 'plan' }],
    });

    let created = 0;
    let skipped = 0;

    for (const usage of activeUsages) {
        const existing = await BillingTransaction.findOne({
            where: { brandId: usage.brandId, category: 'plan_subscription' },
        });
        if (existing) {
            skipped++;
            continue;
        }

        await BillingTransaction.create({
            brandId: usage.brandId,
            category: 'plan_subscription',
            direction: 'credit',
            description: `Subscription — ${usage.plan?.name || 'Plan'} (backfilled)`,
            amount: usage.plan?.price || 0,
            currency: usage.plan?.currency || 'INR',
            status: 'success',
            method: 'Manual',
            planOrderId: usage.planOrderId,
            meta: { planId: usage.planId, planName: usage.plan?.name, backfilled: true },
            createdAt: usage.startDate || usage.createdAt,
        });
        created++;
    }

    console.log(`Backfill done. Created: ${created}, Skipped (already had one): ${skipped}`);
    process.exit(0);
}

backfill().catch((err) => {
    console.error('Backfill failed:', err);
    process.exit(1);
});