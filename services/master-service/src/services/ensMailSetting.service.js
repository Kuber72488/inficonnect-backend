import nodemailer from 'nodemailer';
import { EnsMailSetting } from '../../../../shared/models/index.js';
import { getRedisClient } from '../../../../shared/utils/redisClient.js';

const CACHE_TTL = 300;
const cacheKey = (ensId) => `ensMailSettings:${ensId}`;

const MAX_HOST_LENGTH = 253;
// Fields that decide whether the SMTP login works. If any of these change,
// the new config is verified against the real server before saving.
const CONNECTION_FIELDS = ['host', 'port', 'secure', 'username', 'password'];
// Max time for the whole verify step, so a dead host cannot hang the request.
const VERIFY_TIMEOUT_MS = 15000;

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ipv4Regex = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
// Domain name: labels of letters/digits/hyphens (no leading/trailing hyphen),
// at least one dot, and a letters-only TLD (e.g. smtp.gmail.com).
const domainRegex = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

// ── Format checks (no network) ───────────────────────────────────────────
function getHostFormatError(host) {
    if (typeof host !== 'string' || !host.trim()) return 'SMTP Host is required.';
    const value = host.trim().toLowerCase();
    if (value.length > MAX_HOST_LENGTH) return `SMTP Host cannot exceed ${MAX_HOST_LENGTH} characters.`;
    if (value === 'localhost' || ipv4Regex.test(value) || domainRegex.test(value)) return null;
    return 'Invalid SMTP Host. Enter a valid domain (e.g. smtp.gmail.com), IP address, or localhost.';
}

function getPortFormatError(port) {
    if (port === undefined || port === null || port === '') return 'SMTP Port is required.';
    const num = Number(port);
    if (!Number.isInteger(num) || num < 1 || num > 65535) {
        return 'SMTP Port must be a whole number from 1 to 65535.';
    }
    return null;
}

function getConfigFormatError(config) {
    const hostError = getHostFormatError(config.host);
    if (hostError) return hostError;

    const portError = getPortFormatError(config.port);
    if (portError) return portError;

    if (typeof config.username !== 'string' || !config.username.trim()) return 'SMTP Username is required.';
    if (typeof config.password !== 'string' || !config.password.trim()) return 'SMTP Password is required.';

    if (config.fromEmail !== undefined && config.fromEmail !== null) {
        if (typeof config.fromEmail === 'string' && config.fromEmail.trim() && !emailRegex.test(config.fromEmail.trim())) {
            return 'Please provide a valid from email address.';
        }
    }
    return null;
}

// ── Live check: connect + log in to the SMTP server ─────────────────────
// Uses the same transport options as sendPlatformEmail (shared/utils/mailer.js)
// so "verified" here means real emails will be able to go out.
function toVerifyErrorMessage(err, config) {
    const code = err?.code;
    const text = `${err?.message || ''} ${err?.reason || ''}`.toLowerCase();

    if (code === 'EDNS' || /enotfound|eai_again|getaddrinfo/.test(text)) {
        return `SMTP Host "${config.host}" could not be found. Please check the host name.`;
    }
    if (code === 'EAUTH' || code === 'ENOAUTH') {
        return 'SMTP login failed. Please check the username and password (for Gmail use an App Password).';
    }
    if (code === 'ETLS' || /wrong version number|ssl|tls|certificate/.test(text)) {
        return `Secure connection failed on port ${config.port}. Turn Secure ON for port 465 and OFF for ports 587 / 25.`;
    }
    if (code === 'ETIMEDOUT' || /timed? ?out/.test(text)) {
        return `Could not reach SMTP server ${config.host} on port ${config.port} (connection timed out). Please check the host and port.`;
    }
    if (code === 'ECONNECTION' || code === 'ESOCKET' || /econnrefused|econnreset/.test(text)) {
        return `Could not connect to SMTP server ${config.host} on port ${config.port}. Please check the host and port.`;
    }
    return `SMTP verification failed: ${err?.message || 'unknown error'}.`;
}

async function verifySmtpConnection(config) {
    const transporter = nodemailer.createTransport({
        host: config.host.trim().toLowerCase(),
        port: Number(config.port),
        secure: !!config.secure,
        auth: {
            user: config.username.trim(),
            // Same as sendPlatformEmail: App Passwords are often copied with spaces.
            pass: config.password.replace(/\s/g, ''),
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 10000,
    });

    let timer;
    try {
        await Promise.race([
            transporter.verify(),
            new Promise((_, reject) => {
                timer = setTimeout(
                    () => reject(Object.assign(new Error('Verification timed out'), { code: 'ETIMEDOUT' })),
                    VERIFY_TIMEOUT_MS,
                );
            }),
        ]);
        return null;
    } catch (err) {
        return toVerifyErrorMessage(err, config);
    } finally {
        clearTimeout(timer);
        transporter.close();
    }
}

// Format check first (cheap), then the real login. Returns an error message or null.
async function validateSmtpConfig(config) {
    const formatError = getConfigFormatError(config);
    if (formatError) return formatError;
    return verifySmtpConnection(config);
}

export class EnsMailSettingService {

    static async get(ensId) {
        const redisClient = await getRedisClient();
        const cached = await redisClient.get(cacheKey(ensId));
        if (cached) return JSON.parse(cached);

        const setting = await EnsMailSetting.findOne({ where: { ensId } });
        if (setting) await redisClient.setEx(cacheKey(ensId), CACHE_TTL, JSON.stringify(setting));
        return setting;
    }

    static async create(ensId, body, userId) {
        const existing = await EnsMailSetting.findOne({ where: { ensId } });
        if (existing) return { error: 'Mail settings already exist for this ENS', status: 409 };

        const config = {
            host: body.host,
            port: body.port,
            secure: body.secure !== undefined ? body.secure : false,
            username: body.username,
            password: body.password,
            fromEmail: body.fromEmail,
        };

        // Nothing is saved unless the server accepts this host/port/login.
        const configError = await validateSmtpConfig(config);
        if (configError) return { error: configError, status: 400 };

        const setting = await EnsMailSetting.create({
            ensId,
            host: config.host.trim().toLowerCase(),
            port: Number(config.port),
            username: config.username.trim(),
            password: config.password.trim(),
            fromEmail: typeof body.fromEmail === 'string' ? body.fromEmail.trim() : body.fromEmail,
            fromName: body.fromName,
            secure: config.secure,
            service: body.service || 'gmail',
            enabled: body.enabled !== undefined ? body.enabled : true,
            autoSend: body.autoSend !== undefined ? body.autoSend : true,
            createdBy: userId,
            updatedBy: userId,
        });

        return { data: setting };
    }

    static async update(ensId, body, userId) {
        const setting = await EnsMailSetting.findOne({ where: { ensId } });
        if (!setting) return { error: 'Mail settings not found', status: 404 };

        const fields = [
            'host', 'port', 'username', 'password', 'fromEmail', 'fromName',
            'secure', 'service', 'enabled', 'autoSend',
        ];

        const updates = { updatedBy: userId };
        fields.forEach(f => {
            if (body[f] !== undefined) {
                updates[f] = typeof body[f] === 'string' ? body[f].trim() : body[f];
            }
        });
        if (typeof updates.host === 'string') updates.host = updates.host.toLowerCase();
        if (updates.port !== undefined && updates.port !== null && updates.port !== '') {
            updates.port = Number(updates.port);
        }

        // Final config = saved values + this request's changes.
        const current = setting.toJSON();
        const merged = { ...current, ...updates };

        const connectionChanged = CONNECTION_FIELDS.some(
            (f) => updates[f] !== undefined && String(updates[f]) !== String(current[f]),
        );

        if (connectionChanged) {
            // New host/port/login: must pass format checks and a real login.
            const configError = await validateSmtpConfig(merged);
            if (configError) return { error: configError, status: 400 };
        } else if (updates.fromEmail !== undefined) {
            // Only non-connection fields changed: no network call needed.
            const fromEmail = updates.fromEmail;
            if (typeof fromEmail === 'string' && fromEmail && !emailRegex.test(fromEmail)) {
                return { error: 'Please provide a valid from email address.', status: 400 };
            }
        }

        await EnsMailSetting.update(updates, { where: { ensId } });

        const redisClient = await getRedisClient();
        await redisClient.del(cacheKey(ensId));

        const updated = await EnsMailSetting.findOne({ where: { ensId } });
        return { data: updated };
    }

    static async remove(ensId) {
        const setting = await EnsMailSetting.findOne({ where: { ensId } });
        if (!setting) return { error: 'Mail settings not found', status: 404 };

        await EnsMailSetting.destroy({ where: { ensId } });

        const redisClient = await getRedisClient();
        await redisClient.del(cacheKey(ensId));

        return { data: true };
    }
}

// Exported for tests.
export { getHostFormatError, getPortFormatError, verifySmtpConnection };
