import { createClient } from 'redis';
import dotenv from 'dotenv';
import { resolve } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenv.config({ path: resolve(__dirname, '../../.env') });

let instance = null;

const createRedisClient = () => {
  if (instance) return instance;

  // ✅ Debug log — sirf isse confirm karo ki .env sahi load hua hai.
  // Agar HOST/USERNAME galat/empty dikhe, matlab .env load hi nahi ho raha
  // (galat path, ya process kisi aur folder se start ho raha hai).
  console.log(
    `[Redis] Connecting → host=${process.env.REDIS_HOST} port=${process.env.REDIS_PORT} username=${process.env.REDIS_USERNAME || '(none)'} password=${process.env.REDIS_PASSWORD ? `set (${process.env.REDIS_PASSWORD.length} chars)` : '(none)'}`
  );

  instance = createClient({
    socket: {
      host: process.env.REDIS_HOST || '148.113.35.125',
      port: parseInt(process.env.REDIS_PORT) || 6379,
      reconnectStrategy: (retries) => {
        // ❗ WRONGPASS/NOAUTH jaisi auth errors kabhi apne aap theek nahi hoti —
        // retry karte rehna sirf logs spam karta hai. 5 attempts ke baad ruk jao.
        if (retries > 5) {
          console.error('[Redis] Giving up after 5 failed attempts — check REDIS_HOST/USERNAME/PASSWORD in .env');
          return new Error('Redis: too many failed connection attempts');
        }
        return Math.min(retries * 200, 2000);
      },
    },
    username: process.env.REDIS_USERNAME || 'inficonnect',
    password: process.env.REDIS_PASSWORD || 'Y12neh438hd',
  });

  instance.on('error', (err) => console.error('[Redis] Error:', err.message));
  instance.on('connect', () => console.log('[Redis] Connected'));

  return instance;
};

// ✅ Auto-connect wala helper
export const getRedisClient = async () => {
  const client = createRedisClient();
  if (!client.isOpen) {
    await client.connect();
  }
  return client;
};

export default createRedisClient;