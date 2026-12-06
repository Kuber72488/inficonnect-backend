import Razorpay from 'razorpay';
import crypto from 'crypto';
import { Plan, PlanOrder, BrandSetting } from '../../../../shared/models/index.js';
import { SubscriptionLogService } from './subscriptionLog.service.js';

// PAYMENT FLOW:
//   1. Brand (super_admin) clicks "Buy Plan"
//   2. createOrder() — fetch ENS Razorpay creds from brand_settings, create Razorpay order,
//      save plan_orders record (status: created), return orderId + key to frontend
//   3. Frontend opens Razorpay checkout, user pays
//   4. verifyPayment() — verify HMAC signature, update plan_orders (status: paid), set subscription dates

export class PaymentService {

    // ── Step 1: Create Razorpay Order ─────────────────────────────────
    static async createOrder({ planId, brandId, parentId, userId }) {

        // Step 1a: Fetch plan
        const plan = await Plan.findOne({ where: { id: planId } });
        if (!plan) return { error: 'Plan not found', status: 404 };

        // Custom (private) plan is only for the brand it was created for
        if (plan.visibility === 'private' && Number(plan.targetBrandId) !== Number(brandId)) {
            return { error: 'This is a custom plan created for another brand and cannot be purchased for this brand', status: 403 };
        }

        // Step 1b: Fetch ENS Razorpay credentials (parentId = ENS userId)
        const ensBrandId = parentId;
        const ensSettings = await BrandSetting.findOne({ where: { brandId: ensBrandId } });
        if (!ensSettings) return { error: 'ENS settings not configured', status: 500 };
        if (!ensSettings.razorpayKeyId || !ensSettings.razorpayKeySecret) {
            return { error: 'Razorpay credentials not set in ENS settings', status: 500 };
        }

        // Step 1c: Create Razorpay instance with ENS credentials
        const razorpay = new Razorpay({
            key_id: ensSettings.razorpayKeyId,
            key_secret: ensSettings.razorpayKeySecret,
        });

        // Step 1d: Convert amount to paise (Razorpay uses paise: 1 INR = 100 paise)
        const amountInPaise = Math.round(parseFloat(plan.price) * 100);

        // Step 1e: Create order on Razorpay
        const rzpOrder = await razorpay.orders.create({
            amount: amountInPaise,
            currency: plan.currency || 'INR',
            receipt: `receipt_plan_${planId}_brand_${brandId}_${Date.now()}`,
            notes: {
                planId: planId,
                planName: plan.name,
                brandId: brandId,
            },
        });

        // Step 1f: Save order in database
        const order = await PlanOrder.create({
            brandId,
            parentId,
            planId,
            planName: plan.name,
            planSlug: plan.slug,
            razorpayOrderId: rzpOrder.id,
            amount: plan.price,
            currency: plan.currency || 'INR',
            billingCycle: plan.billingCycle,
            status: 'created',
            createdBy: userId,
            updatedBy: userId,
        });

        // Step 1g: Return data needed by frontend to open Razorpay checkout
        return {
            data: {
                orderId: rzpOrder.id,         // Razorpay order ID
                razorpayKeyId: ensSettings.razorpayKeyId,  // Public key for frontend
                amount: amountInPaise,
                currency: plan.currency || 'INR',
                planName: plan.name,
                dbOrderId: order.id,            // Our database order ID
            }
        };
    }

    // ── Step 2: Verify Payment after frontend callback ─────────────────
    static async verifyPayment({ razorpayOrderId, razorpayPaymentId, razorpaySignature, brandId, parentId, userId }) {

        // Step 2a: Fetch order from database
        const order = await PlanOrder.findOne({ where: { razorpayOrderId, brandId } });
        if (!order) return { error: 'Order not found', status: 404 };
        if (order.status === 'paid') return { error: 'Payment already verified', status: 409 };

        // Step 2b: Fetch ENS secret for signature verification
        const ensSettings = await BrandSetting.findOne({ where: { brandId: parentId } });
        if (!ensSettings?.razorpayKeySecret) {
            return { error: 'ENS Razorpay secret not found', status: 500 };
        }

        // Step 2c: Verify HMAC-SHA256 signature (Razorpay format: razorpay_order_id + "|" + razorpay_payment_id)
        const generatedSignature = crypto
            .createHmac('sha256', ensSettings.razorpayKeySecret)
            .update(`${razorpayOrderId}|${razorpayPaymentId}`)
            .digest('hex');

        if (generatedSignature !== razorpaySignature) {
            // Signature mismatch — payment tampered or invalid
            await PlanOrder.update(
                { status: 'failed', updatedBy: userId },
                { where: { razorpayOrderId } }
            );

            // ── Activity Log: PAYMENT_FAILED ───────────────────────────────
            await SubscriptionLogService.log({
                brandId: order.brandId,
                planId: order.planId,
                planOrderId: order.id,
                action: 'PAYMENT_FAILED',
                status: 'failed',
                amount: order.amount,
                currency: order.currency,
                meta: { planName: order.planName, razorpayOrderId },
                idempotencyKey: `${razorpayOrderId}:PAYMENT_FAILED`,
                userId,
            });

            return { error: 'Payment verification failed — invalid signature', status: 400 };
        }

        // Step 2d: Calculate subscription dates
        const startDate = new Date();
        const endDate = PaymentService._calcEndDate(startDate, order.billingCycle);

        // Step 2e: Update order to paid status
        await PlanOrder.update({
            razorpayPaymentId,
            razorpaySignature,
            status: 'paid',
            startDate,
            endDate,
            updatedBy: userId,
        }, { where: { razorpayOrderId } });

        const updatedOrder = await PlanOrder.findOne({ where: { razorpayOrderId } });

        // ── Activity Logs: PAYMENT_SUCCESS + PLAN_PURCHASED ───────────────────
        await SubscriptionLogService.logMany([
            {
                brandId: order.brandId,
                planId: order.planId,
                planOrderId: updatedOrder.id,
                action: 'PAYMENT_SUCCESS',
                status: 'success',
                amount: order.amount,
                currency: order.currency,
                meta: { planName: order.planName, razorpayPaymentId, billingCycle: order.billingCycle },
                idempotencyKey: `${razorpayOrderId}:PAYMENT_SUCCESS`,
            },
            {
                brandId: order.brandId,
                planId: order.planId,
                planOrderId: updatedOrder.id,
                action: 'PLAN_PURCHASED',
                status: 'success',
                amount: order.amount,
                currency: order.currency,
                meta: { planName: order.planName, razorpayPaymentId, billingCycle: order.billingCycle },
                idempotencyKey: `${razorpayOrderId}:PLAN_PURCHASED`,
            },
        ], userId);

        return { data: updatedOrder };
    }

    // ── Get all orders for a brand ─────────────────────────────────────
    static async getOrders(brandId) {
        const orders = await PlanOrder.findAll({
            where: { brandId },
            order: [['createdAt', 'DESC']],
        });
        return { data: orders };
    }

    // ── Get single order ───────────────────────────────────────────────
    static async getOrderById(id, brandId) {
        const order = await PlanOrder.findOne({ where: { id, brandId } });
        if (!order) return { error: 'Order not found', status: 404 };
        return { data: order };
    }

    // Helper: Calculate end date from billing cycle
    static _calcEndDate(startDate, billingCycle) {
        const end = new Date(startDate);
        switch (billingCycle) {
            case 'monthly': end.setMonth(end.getMonth() + 1); break;
            case 'quarterly': end.setMonth(end.getMonth() + 3); break;
            case 'yearly': end.setFullYear(end.getFullYear() + 1); break;
            case 'one_time': end.setFullYear(end.getFullYear() + 99); break; // lifetime
            default: end.setMonth(end.getMonth() + 1);
        }
        return end;
    }
}