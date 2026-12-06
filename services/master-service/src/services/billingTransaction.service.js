import { Op, fn, col, literal } from 'sequelize';
import PDFDocument from 'pdfkit';
import { BillingTransaction, User } from '../../../../shared/models/index.js';

// Category → display label + donut colour (frontend ke DONUT_SPEND se match)
const CATEGORY_META = {
    plan_subscription: { label: 'Subscription', color: 'var(--sidebar)' },
    plan_cancellation: { label: 'Subscription', color: 'var(--sidebar)' },
    whatsapp_topup: { label: 'WhatsApp', color: 'var(--gold)' },
    rcs_usage: { label: 'RCS', color: 'var(--green)' },
    email_usage: { label: 'Email', color: '#1A5FA8' },
    shopify_sync: { label: 'Integrations', color: '#7A5AF8' },
    refund: { label: 'Refunds', color: 'var(--green)' },
    manual: { label: 'Other', color: 'var(--text3)' },
};

function displayId(id) {
    return `TXN-${String(8000 + Number(id))}`;
}

export class BillingTransactionService {

    // ── Create a transaction row (used internally by planUsage.service.js
    // for auto-logging, and exposed via a manual-entry endpoint for ENS to
    // record WhatsApp/RCS/Email/NEFT/UPI bills until those channels get
    // their own metering/webhook integration) ─────────────────────────
    static async createTransaction({
        brandId, category, direction, description, amount = 0,
        currency = 'INR', status = 'success', method = null,
        planOrderId = null, meta = null, userId = null,
    }) {
        if (!brandId || !category || !direction || !description) {
            return { error: 'brandId, category, direction and description are required', status: 400 };
        }

        const txn = await BillingTransaction.create({
            brandId, category, direction, description, amount, currency,
            status, method, planOrderId, meta,
            createdBy: userId, updatedBy: userId,
        });

        return { data: txn };
    }

    // ── Paginated transaction list for a brand ─────────────────────────
    static async listTransactions(brandId, { status, category, search, page = 1, limit = 20 } = {}) {
        const where = { brandId };
        if (status && status !== 'All' && status !== 'all') where.status = status.toLowerCase();
        if (category) where.category = category;
        if (search) {
            where[Op.or] = [
                { description: { [Op.iLike]: `%${search}%` } },
                { method: { [Op.iLike]: `%${search}%` } },
            ];
        }

        const offset = (Math.max(1, page) - 1) * limit;
        const { rows, count } = await BillingTransaction.findAndCountAll({
            where,
            order: [['createdAt', 'DESC']],
            limit,
            offset,
        });

        return {
            data: rows.map((t) => ({
                id: t.id,
                displayId: displayId(t.id),
                category: t.category,
                categoryLabel: CATEGORY_META[t.category]?.label || t.category,
                direction: t.direction,
                description: t.description,
                amount: Number(t.amount),
                currency: t.currency,
                status: t.status,
                method: t.method,
                createdAt: t.createdAt,
            })),
            pagination: { page: Number(page), limit: Number(limit), total: count, totalPages: Math.ceil(count / limit) },
        };
    }

    // ── Summary stat cards (Total Billed, Spent This Quarter, Success
    // Rate, Pending Settlement) — matches the 4 cards on Payment & Billing ─
    static async getStats(brandId) {
        const now = new Date();
        const yearStart = new Date(now.getFullYear(), 0, 1);
        const quarterStartMonth = Math.floor(now.getMonth() / 3) * 3;
        const quarterStart = new Date(now.getFullYear(), quarterStartMonth, 1);

        const [totalBilledRow] = await BillingTransaction.findAll({
            where: { brandId, status: 'success', createdAt: { [Op.gte]: yearStart } },
            attributes: [[fn('COALESCE', fn('SUM', col('amount')), 0), 'total']],
            raw: true,
        });

        const [spentThisQuarterRow] = await BillingTransaction.findAll({
            where: {
                brandId, status: 'success',
                createdAt: { [Op.gte]: quarterStart },
            },
            attributes: [[fn('COALESCE', fn('SUM', col('amount')), 0), 'total']],
            raw: true,
        });

        const [pendingRow] = await BillingTransaction.findAll({
            where: { brandId, status: 'pending' },
            attributes: [
                [fn('COALESCE', fn('SUM', col('amount')), 0), 'total'],
                [fn('COUNT', col('id')), 'count'],
            ],
            raw: true,
        });

        const totalCount = await BillingTransaction.count({ where: { brandId } });
        const successCount = await BillingTransaction.count({ where: { brandId, status: 'success' } });
        const failedThisMonth = await BillingTransaction.count({
            where: {
                brandId, status: 'failed',
                createdAt: { [Op.gte]: new Date(now.getFullYear(), now.getMonth(), 1) },
            },
        });

        return {
            data: {
                totalBilled: Number(totalBilledRow?.total || 0),
                spentThisQuarter: Number(spentThisQuarterRow?.total || 0),
                successRate: totalCount > 0 ? Number(((successCount / totalCount) * 100).toFixed(1)) : 100,
                failedThisMonth,
                pendingSettlement: Number(pendingRow?.total || 0),
                pendingCount: Number(pendingRow?.count || 0),
            },
        };
    }

    // ── Spend by Channel donut — real category-wise breakdown for current year
    // 'debit' filter removed — subscription payments marked as 'credit' (display convention)
    // but for brand they're real spend, so included in category-wise totals
    static async getSpendByChannel(brandId) {
        const yearStart = new Date(new Date().getFullYear(), 0, 1);

        const rows = await BillingTransaction.findAll({
            where: { brandId, status: 'success', createdAt: { [Op.gte]: yearStart } },
            attributes: ['category', [fn('COALESCE', fn('SUM', col('amount')), 0), 'total']],
            group: ['category'],
            having: literal('SUM(amount) > 0'),
            raw: true,
        });

        return {
            data: rows.map((r) => ({
                category: r.category,
                label: CATEGORY_META[r.category]?.label || r.category,
                color: CATEGORY_META[r.category]?.color || 'var(--text3)',
                value: Number(r.total),
            })),
        };
    }

    // ── Invoice PDF for a single transaction ───────────────────────────
    // Returns a Buffer — controller streams it as a download.
    static async generateInvoicePdf(transactionId, brandId) {
        const txn = await BillingTransaction.findOne({ where: { id: transactionId, brandId } });
        if (!txn) return { error: 'Transaction not found', status: 404 };

        const brand = await User.findByPk(brandId, { attributes: ['id', 'name', 'email'] });

        const buffer = await new Promise((resolve, reject) => {
            const doc = new PDFDocument({ size: 'A4', margin: 50 });
            const chunks = [];
            doc.on('data', (chunk) => chunks.push(chunk));
            doc.on('end', () => resolve(Buffer.concat(chunks)));
            doc.on('error', reject);

            // ── Header ──
            doc.fontSize(20).fillColor('#6E1515').text('InfiConnect', { continued: false });
            doc.fontSize(10).fillColor('#888').text('Invoice / Payment Receipt');
            doc.moveDown(1.5);

            // ── Invoice meta ──
            doc.fontSize(10).fillColor('#000');
            doc.text(`Invoice No: ${displayId(txn.id)}`);
            doc.text(`Date: ${new Date(txn.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}`);
            doc.text(`Status: ${txn.status.toUpperCase()}`);
            doc.moveDown(1);

            // ── Billed to ──
            doc.fontSize(12).fillColor('#6E1515').text('Billed To');
            doc.fontSize(10).fillColor('#000');
            doc.text(brand?.name || `Brand #${brandId}`);
            if (brand?.email) doc.text(brand.email);
            doc.moveDown(1.5);

            // ── Line item table (simple) ──
            const tableTop = doc.y;
            doc.fontSize(10).fillColor('#6E1515');
            doc.text('Description', 50, tableTop, { width: 280 });
            doc.text('Method', 330, tableTop, { width: 80 });
            doc.text('Amount', 420, tableTop, { width: 100, align: 'right' });
            doc.moveTo(50, tableTop + 15).lineTo(520, tableTop + 15).strokeColor('#E8DED2').stroke();

            const rowY = tableTop + 25;
            doc.fillColor('#000');
            doc.text(txn.description, 50, rowY, { width: 280 });
            doc.text(txn.method || '—', 330, rowY, { width: 80 });
            const sign = txn.direction === 'credit' ? '+' : '-';
            doc.text(`${sign}${txn.currency === 'INR' ? 'Rs. ' : txn.currency + ' '}${Number(txn.amount).toLocaleString('en-IN')}`, 420, rowY, { width: 100, align: 'right' });

            doc.moveDown(3);
            doc.moveTo(50, doc.y).lineTo(520, doc.y).strokeColor('#E8DED2').stroke();
            doc.moveDown(1);

            // ── Total ──
            doc.fontSize(12).fillColor('#6E1515').text('Total', 330, doc.y, { width: 80 });
            doc.fontSize(12).fillColor('#000').text(
                `${sign}${txn.currency === 'INR' ? 'Rs. ' : txn.currency + ' '}${Number(txn.amount).toLocaleString('en-IN')}`,
                420, doc.y - 14, { width: 100, align: 'right' },
            );

            doc.moveDown(3);
            doc.fontSize(8).fillColor('#888').text(
                'This is a system-generated receipt and does not require a signature.',
                50, doc.y, { width: 470, align: 'center' },
            );

            doc.end();
        });

        return { data: buffer, filename: `invoice-${displayId(txn.id)}.pdf` };
    }
}