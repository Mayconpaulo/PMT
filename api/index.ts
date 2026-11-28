import express from 'express';
import dotenv from 'dotenv';
import { apiRouter } from '../src/server/routes.ts';

dotenv.config();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Strict explicit CORS allowlist
const allowedOrigins = new Set<string>(['https://pmt1bimeces.vercel.app']);
const normalizeOrigin = (value: string) => {
  try {
    return new URL(value.trim()).origin;
  } catch {
    return '';
  }
};
if (process.env.APP_URL) {
  const origin = normalizeOrigin(process.env.APP_URL);
  if (origin) allowedOrigins.add(origin);
}
if (process.env.ALLOWED_ORIGINS) {
  for (const entry of process.env.ALLOWED_ORIGINS.split(',')) {
    const origin = normalizeOrigin(entry);
    if (origin) allowedOrigins.add(origin);
  }
}

app.use('/api', (req, res, next) => {
  const requestOrigin = req.headers.origin;
  if (requestOrigin && allowedOrigins.has(requestOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

app.use('/api', apiRouter);

export default app;
