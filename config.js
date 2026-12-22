const fs = require('fs');
const path = require('path');

/**
 * Loads key=value pairs from a local .env file into process.env if not already set.
 */
function loadEnvFile(filePath) {
    if (!fs.existsSync(filePath)) return;
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx).trim();
        let value = line.slice(eqIdx + 1).trim();
        if (
            (value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith("'") && value.endsWith("'"))
        ) {
            value = value.slice(1, -1);
        }
        if (process.env[key] === undefined) {
            process.env[key] = value;
        }
    }
}

loadEnvFile(path.join(__dirname, '.env'));

const nodeEnv = process.env.NODE_ENV || 'development';
const sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret && nodeEnv === 'production') {
    throw new Error('SESSION_SECRET must be set in production');
}

const corsOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

module.exports = {
    nodeEnv,
    port: Number(process.env.PORT) || 3000,
    sessionSecret: sessionSecret || 'dev_only_ceramic_secret_change_me',
    adminEmail: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
    corsOrigins,
    db: {
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT) || 3306,
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'ceramicstudio',
        ssl: String(process.env.DB_SSL || '').toLowerCase() === 'true'
    }
};
