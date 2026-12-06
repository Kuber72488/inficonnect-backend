import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'http';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { errorHandler } from '../../../shared/middlewares/errorHandler.js';
import { initSocketServer } from '../../../shared/utils/socketServer.js';

const app = express();
const PORT = process.env.GATEWAY_PORT || 3000;

const allowedOrigins = [
    'http://localhost:5173',
    'http://localhost:3000',
    'http://localhost:5174',
    "http://localhost:5175",
    "https://icadmindev.fixlabs.ai/",
    "https://icconsole.fixlabs.ai",
    "https://icmicrosite.fixlabs.ai/",
    process.env.ADMIN_FRONTEND_URL,
    process.env.CUSTOMER_URL,
    process.env.CLOUDFLARED_TUNNEL_URL,
].filter(Boolean);

const corsOptions = {
    origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            console.warn(`[CORS] Blocked origin: ${origin}`);
            callback(new Error(`CORS policy: ${origin} not allowed`));
        }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    exposedHeaders: ['Authorization'],
    optionsSuccessStatus: 200,
};

app.options('/{*path}', cors(corsOptions));
app.use(cors(corsOptions));

app.use((req, _res, next) => {
    console.log(`[Gateway] ${req.method} ${req.url}`);
    next();
});

// ── PUBLIC ROUTE — seedha fetch, no proxy ────────────────────────────────
// Local: http://localhost:3006
// Deployed: http://manager-service-service
const MANAGER_URL = process.env.MANAGER_SERVICE_URL
    || (process.env.NODE_ENV === 'production'
        ? 'http://manager-service-service'
        : `http://localhost:${process.env.MANAGER_SERVICE_PORT || 3006}`);

app.get('/api/manager/catalogues/view', async (req, res) => {
    try {
        const token = req.query.token;
        const url = `${MANAGER_URL}/api/manager/catalogues/view?token=${token}`;
        console.log(`[Public] → ${url}`);
        const response = await fetch(url);
        const data = await response.json();
        return res.status(response.status).json(data);
    } catch (e) {
        console.error('[Public Route Error]', e.message);
        return res.status(502).json({ error: 'Service unavailable' });
    }
});

// ── Proxy config ──────────────────────────────────────────────────────────
const proxyConfig = (target, servicePrefix) => ({
    target,
    changeOrigin: true,
    pathRewrite: (path) => `${servicePrefix}${path}`,
    on: {
        proxyReq: (_proxyReq, req) => {
            console.log(`[Proxy →] ${target}${req.url}`);
        },
        proxyRes: (proxyRes, req) => {
            const origin = req.headers.origin;
            if (!origin || allowedOrigins.includes(origin)) {
                proxyRes.headers['access-control-allow-origin'] = origin || '*';
                proxyRes.headers['access-control-allow-credentials'] = 'true';
            }
        },
        error: (err, req, res) => {
            console.error(`[Proxy Error]`, err.message);
            res.status(502).json({ error: 'Service unavailable' });
        },
    },
});

// Local:    http://localhost:PORT
// Deployed: http://xxx-service-service (kubernetes internal)
app.use('/api/auth',
    createProxyMiddleware(proxyConfig(
        process.env.AUTH_SERVICE_URL || (process.env.NODE_ENV === 'production' ? 'http://auth-service-service' : `http://localhost:${process.env.AUTH_SERVICE_PORT || 3001}`),
        '/api/auth'
    ))
);
app.use('/api/rbac',
    createProxyMiddleware(proxyConfig(
        process.env.RBAC_SERVICE_URL || (process.env.NODE_ENV === 'production' ? 'http://rbac-service-service' : `http://localhost:${process.env.RBAC_SERVICE_PORT || 3002}`),
        '/api/rbac'
    ))
);
app.use('/api/users',
    createProxyMiddleware(proxyConfig(
        process.env.USER_SERVICE_URL || (process.env.NODE_ENV === 'production' ? 'http://user-service-service' : `http://localhost:${process.env.USER_SERVICE_PORT || 3003}`),
        '/api/users'
    ))
);
app.use('/api/catalogue',
    createProxyMiddleware(proxyConfig(
        process.env.CATALOGUE_SERVICE_URL || (process.env.NODE_ENV === 'production' ? 'http://catalogue-service-service' : `http://localhost:${process.env.CATALOGUE_SERVICE_PORT || 3004}`),
        '/api/catalogue'
    ))
);
app.use('/api/master',
    createProxyMiddleware(proxyConfig(
        process.env.MASTER_SERVICE_URL || (process.env.NODE_ENV === 'production' ? 'http://master-service-service' : `http://localhost:${process.env.MASTER_SERVICE_PORT || 3005}`),
        '/api/master'
    ))
);
app.use('/api/manager',
    createProxyMiddleware(proxyConfig(
        process.env.MANAGER_SERVICE_URL || (process.env.NODE_ENV === 'production' ? 'http://manager-service-service' : `http://localhost:${process.env.MANAGER_SERVICE_PORT || 3006}`),
        '/api/manager'
    ))
);
app.use('/api/integrations',
    createProxyMiddleware(proxyConfig(
        process.env.INTEGRATION_SERVICE_URL || (process.env.NODE_ENV === 'production' ? 'http://integration-service-service' : `http://localhost:${process.env.INTEGRATION_SERVICE_PORT || 4006}`),
        '/api/integrations'
    ))
);

app.use('/api/customer',
    createProxyMiddleware(proxyConfig(
        process.env.CUSTOMER_SERVICE_URL || (process.env.NODE_ENV === 'production' ? 'http://customer-service-service' : `http://localhost:${process.env.CUSTOMER_SERVICE_PORT || 3007}`),
        '/api/customer'
    ))
);
app.get('/health', (_req, res) => res.json({
    status: 'ok',
    service: 'server is working',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
}));
app.get('/', (_req, res) => res.json({ status: 'ok', service: 'APIs is running' }));
app.use(errorHandler);

// ── SOCKET.IO — real-time notifications ke liye ek hi jagah ────────────────
// Har service Redis pe publish karta hai (autoNotify middleware ke through),
// yeh gateway subscribe karke connected frontend clients tak forward karta hai.
const httpServer = http.createServer(app);
initSocketServer(httpServer, { allowedOrigins });

httpServer.listen(PORT, () => console.log(`[API Gateway] Running on port ${PORT}`));
