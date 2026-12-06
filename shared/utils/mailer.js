import axios from 'axios';
import nodemailer from 'nodemailer';
import { BrandSetting,EnsMailSetting } from '../models/index.js';

// Brand ki DB settings se WhatsApp config nikalo
async function _getWhatsappConfig(brandId) {
    const setting = brandId
        ? await BrandSetting.findOne({ where: { brandId } })
        : null;

    return {
        phoneNumberId: setting?.whatsappPhoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID,
        accessToken: setting?.whatsappAccessToken || process.env.WHATSAPP_ACCESS_TOKEN,
        apiVersion: process.env.WHATSAPP_API_VERSION || 'v20.0',
        templateName: setting?.whatsappReminderTemplate || process.env.WHATSAPP_REMINDER_TEMPLATE || 'catalogue_reminder',
        templateLang: setting?.whatsappTemplateLang || process.env.WHATSAPP_TEMPLATE_LANG || 'en',
    };
}

export async function sendReminderWhatsapp({ toPhone, customerName, catalogueName, shareUrl, staffName, brandId }) {
    const { phoneNumberId, accessToken, apiVersion, templateName, templateLang } = await _getWhatsappConfig(brandId);

    if (!phoneNumberId || !accessToken) {
        throw new Error('WhatsApp config missing for this brand');
    }

    // Number ko E.164 format me normalize karo (bina + ke, jaisa Meta expect karta hai)
    const normalizedPhone = toPhone.replace(/\D/g, '');

    const payload = {
        messaging_product: 'whatsapp',
        to: normalizedPhone,
        type: 'template',
        template: {
            name: templateName,
            language: { code: templateLang },
            components: [
                {
                    type: 'body',
                    parameters: [
                        { type: 'text', text: customerName || 'there' },
                        { type: 'text', text: staffName || 'Our Team' },
                        { type: 'text', text: catalogueName },
                        { type: 'text', text: shareUrl },
                    ],
                },
            ],
        },
    };

    const url = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`;

    const { data } = await axios.post(url, payload, {
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
        },
    });

    return data;
}

// getMicrositeUrl same rahega
export async function getMicrositeUrl(brandId) {
    const setting = brandId ? await BrandSetting.findOne({ where: { brandId } }) : null;
    return setting?.micrositeBaseUrl || process.env.MICROSITE_BASE_URL || 'https://yoursite.com';
}

// ─────────────────────────────────────────────────────────────────────────
// ACTUAL EMAIL (SMTP) SENDING — brand ki apni BrandSetting se smtpHost,
// smtpPort, smtpUser, smtpPass, smtpFromName, smtpFromEmail utha ke bhejta hai.
// ─────────────────────────────────────────────────────────────────────────
async function _getSmtpConfig(brandId) {
    const setting = brandId ? await BrandSetting.findOne({ where: { brandId } }) : null;

    return {
        host: setting?.smtpHost || process.env.SMTP_HOST,
        port: setting?.smtpPort || Number(process.env.SMTP_PORT) || 587,
        secure: setting?.smtpSecure ?? (process.env.SMTP_SECURE === 'true'),
        user: setting?.smtpUser || process.env.SMTP_USER,
        pass: setting?.smtpPass || process.env.SMTP_PASS,
        fromName: setting?.smtpFromName || setting?.brandName || process.env.SMTP_FROM_NAME || 'InfiConnect',
        fromEmail: setting?.smtpFromEmail || setting?.smtpUser || process.env.SMTP_FROM_EMAIL,
    };
}

// {{name}}, {{otp}} jaisi placeholders ko variables object se replace karta hai.
// Jo placeholder ka value nahi milta, wo waisa hi (untouched) reh jaata hai.
export function renderTemplate(text, variables = {}) {
    if (!text) return text;
    return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key) => {
        const value = variables[key];
        return value !== undefined && value !== null ? String(value) : match;
    });
}

export async function sendBrandEmail({ to, subject, html, brandId }) {
    const config = await _getSmtpConfig(brandId);

    if (!config.host || !config.user || !config.pass) {
        throw new Error('SMTP is not configured for this brand. Please set it up in Brand Settings first.');
    }

    const transporter = nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: !!config.secure,       // true = 465 (SSL), false = 587 (STARTTLS)
        auth: { user: config.user, pass: config.pass },
    });

    return transporter.sendMail({
        from: `"${config.fromName}" <${config.fromEmail}>`,
        to,
        subject,
        html,
    });
}

// ─────────────────────────────────────────────────────────────────────────
// PLATFORM-LEVEL EMAIL — ENS khud sender hai (brand kabhi khud kuch nahi
// bhejta), isliye brand ki SMTP dhoondhne ki zaroorat nahi. Ye function
// sirf ".env" wali platform SMTP use karta hai — koi BrandSetting lookup
// nahi. "to" me jo bhi recipient email do (brand ka, customer ka, koi bhi),
// wahi jaata hai — bas bheja hamesha ENS/platform ke apne SMTP account se.
// ─────────────────────────────────────────────────────────────────────────
export async function sendPlatformEmail({ to, subject, html }) {
    // SMTP config (including the password) always comes from .env only.
    // ens_mail_settings in the DB is intentionally NOT read here.
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT);
    const secure = process.env.SMTP_SECURE === 'true';
    const user = process.env.SMTP_USER;
    // Gmail App Password "abcd efgh ijkl mnop" format me copy hota hai —
    // spaces hata do, warna login fail ho sakta hai.
    const pass = (process.env.SMTP_PASS || '').replace(/\s/g, '');
    const fromName = process.env.SMTP_FROM_NAME || 'InfiConnect';
    const fromEmail = process.env.SMTP_FROM_EMAIL || user;

    if (!host || !user || !pass) {
        throw new Error('Platform SMTP is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS in environment variables.');
    }

    const transporter = nodemailer.createTransport({
        host, port, secure,
        auth: { user, pass },
    });

    return transporter.sendMail({
        from: `"${fromName}" <${fromEmail}>`,
        to,
        subject,
        html,
    });
}

// ─────────────────────────────────────────────────────────────────────────
// PASSWORD RESET OTP EMAIL — user ko 6-digit OTP bhejta hai (Self-contained)
// ─────────────────────────────────────────────────────────────────────────
export async function sendPasswordResetEmail({ to, otp, brandId, userName }) {
    const subject = 'Your Password Reset OTP - InfiConnect';
    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Password Reset Request</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f1f5f9; padding: 40px 15px;">
    <tr>
      <td align="center">
        <!-- Main Card -->
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 540px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05), 0 2px 4px -2px rgba(0, 0, 0, 0.05); border: 1px solid #e2e8f0;">
          
          <!-- Header Bar -->
          <tr>
            <td style="background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%); padding: 32px 30px; text-align: center;">
              <h1 style="margin: 0; font-size: 22px; font-weight: 700; color: #ffffff; letter-spacing: 0.5px;">InfiConnect</h1>
              <p style="margin: 6px 0 0 0; font-size: 13px; color: #94a3b8; letter-spacing: 0.3px;">Security &amp; Account Verification</p>
            </td>
          </tr>

          <!-- Body Content -->
          <tr>
            <td style="padding: 36px 32px 28px 32px;">
              <h2 style="margin: 0 0 16px 0; font-size: 18px; font-weight: 600; color: #1e293b;">Password Reset Request</h2>
              <p style="margin: 0 0 12px 0; font-size: 14px; line-height: 1.6; color: #475569;">
                Hello <strong>${userName || 'User'}</strong>,
              </p>
              <p style="margin: 0 0 24px 0; font-size: 14px; line-height: 1.6; color: #475569;">
                We received a request to reset the password associated with your account. Use the 6-digit verification code below to proceed:
              </p>

              <!-- OTP Box -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 20px 0 24px 0;">
                <tr>
                  <td align="center" style="background-color: #f8fafc; border: 2px dashed #cbd5e1; border-radius: 10px; padding: 22px 20px;">
                    <span style="font-family: 'Courier New', Courier, monospace; font-size: 34px; font-weight: 700; letter-spacing: 10px; color: #0f172a; display: inline-block; padding-left: 10px;">${otp}</span>
                    <p style="margin: 10px 0 0 0; font-size: 12px; font-weight: 500; color: #64748b;">
                      ⏱ This code is valid for <strong>10 minutes</strong>
                    </p>
                  </td>
                </tr>
              </table>

              <!-- Security Notice Box -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #fef2f2; border-left: 4px solid #ef4444; border-radius: 6px; margin: 24px 0 20px 0;">
                <tr>
                  <td style="padding: 14px 16px;">
                    <p style="margin: 0 0 4px 0; font-size: 13px; font-weight: 600; color: #991b1b;">
                      Didn't request this password reset?
                    </p>
                    <p style="margin: 0; font-size: 12px; line-height: 1.5; color: #7f1d1d;">
                      If you did not make this request, please safely ignore this email. Your current password will remain unchanged and your account is secure.
                    </p>
                  </td>
                </tr>
              </table>

              <p style="margin: 20px 0 0 0; font-size: 12px; line-height: 1.5; color: #64748b;">
                ⚠️ <em>Never share this verification code with anyone. InfiConnect team members will never ask for your OTP.</em>
              </p>
            </td>
          </tr>

          <!-- Divider -->
          <tr>
            <td style="padding: 0 32px;">
              <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 0;">
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 24px 32px 32px 32px; text-align: center;">
              <p style="margin: 0 0 6px 0; font-size: 12px; font-weight: 500; color: #64748b;">
                InfiConnect Security Team
              </p>
              <p style="margin: 0; font-size: 11px; color: #94a3b8;">
                This is an automated security notification. Please do not reply directly to this email.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    // 1. Try Brand-specific SMTP if configured for this brand
    try {
        if (brandId) {
            await sendBrandEmail({ to, subject, html, brandId });
            return true;
        }
    } catch (e) {
        console.warn('[Mailer] Brand SMTP failed or not configured, using platform .env SMTP:', e.message);
    }

    // 2. Direct .env Platform SMTP (clean, robust, no DB collision)
    try {
        const user = process.env.SMTP_USER;
        const pass = process.env.SMTP_PASS;
        const host = process.env.SMTP_HOST || 'smtp.gmail.com';
        const port = Number(process.env.SMTP_PORT) || 587;
        const fromName = process.env.SMTP_FROM_NAME || 'InfiConnect';
        const fromEmail = process.env.SMTP_FROM_EMAIL || user;

        if (!user || !pass) {
            throw new Error('Platform SMTP credentials missing in .env');
        }

        const transporter = nodemailer.createTransport({
            service: host.includes('gmail') ? 'gmail' : undefined,
            host: !host.includes('gmail') ? host : undefined,
            port: !host.includes('gmail') ? port : undefined,
            auth: { user, pass },
        });

        await transporter.sendMail({
            from: `"${fromName}" <${fromEmail}>`,
            to,
            subject,
            html,
        });
        return true;
    } catch (err) {
        console.warn('[Mailer] Platform mail delivery failed:', err.message);
        return false;
    }
}
