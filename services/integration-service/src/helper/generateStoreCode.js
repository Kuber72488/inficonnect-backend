import { randomUUID } from 'crypto';

export const generateStoreCode = () => {
    return `STORE-${randomUUID().split('-')[0].toUpperCase()}`;
};