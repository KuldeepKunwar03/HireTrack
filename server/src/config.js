import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// Load server/.env with Node's built-in loader (no dotenv needed). Tests configure themselves.
const envPath = fileURLToPath(new URL('../.env', import.meta.url));
if (process.env.NODE_ENV !== 'test' && fs.existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

const env = process.env.NODE_ENV || 'development';
if (env === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}

export const config = {
  env,
  port: Number(process.env.PORT) || 4000,
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/hiretrack',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-do-not-use-in-production',
  jwtExpiresIn: '8h',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
  },
  // Policy passages scoring below this cosine similarity are treated as "not relevant".
  docMinScore: Number(process.env.DOC_MIN_SCORE ?? 0.3),
  // How long an AI-proposed change waits for the user's approval before it expires.
  actionTtlMinutes: 15,
};
