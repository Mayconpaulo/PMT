import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import type { UserPermissions } from '../types/fleet.ts';

export type DbUser = typeof users.$inferSelect;
export type SafeUser = Omit<DbUser, 'passwordHash'> & { hasPassword: boolean };

export interface AuthRequest extends Request {
  currentUser?: DbUser;
}

// Server-side HMAC signing key for native login/password Bearer tokens
// Uses process.env.SESSION_SECRET when configured, with an ephemeral 256-bit in-memory fallback
const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const NATIVE_TOKEN_PREFIX = 'pmt1.';

export function sanitizeUser(user: DbUser): SafeUser {
  const { passwordHash, ...rest } = user;
  return {
    ...rest,
    hasPassword: Boolean(passwordHash),
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(keyHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signSessionToken(userId: number): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      iat: Date.now(),
      exp: Date.now() + SESSION_TTL_MS,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payload)
    .digest('base64url');
  return `${NATIVE_TOKEN_PREFIX}${payload}.${sig}`;
}

export function verifySessionToken(token: string): { userId: number } | null {
  if (!token.startsWith(NATIVE_TOKEN_PREFIX)) return null;
  const body = token.slice(NATIVE_TOKEN_PREFIX.length);
  const dotIdx = body.indexOf('.');
  if (dotIdx <= 0) return null;

  const payloadB64 = body.slice(0, dotIdx);
  const sigB64 = body.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sub?: unknown;
      exp?: unknown;
    };
    if (
      typeof parsed.sub !== 'number' ||
      !Number.isInteger(parsed.sub) ||
      typeof parsed.exp !== 'number' ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    return { userId: parsed.sub };
  } catch {
    return null;
  }
}

export async function verifyAnyBearerToken(token: string): Promise<boolean> {
  const native = verifySessionToken(token);
  if (!native) return false;
  const [u] = await db
    .select({ isActive: users.isActive })
    .from(users)
    .where(eq(users.id, native.userId))
    .limit(1);
  return Boolean(u?.isActive);
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Autenticação necessária.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Token de autenticação ausente.' });
  }

  const nativeSession = verifySessionToken(token);
  if (!nativeSession) {
    return res.status(401).json({ error: 'Sessão inválida ou expirada.' });
  }

  try {
    const [dbUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, nativeSession.userId))
      .limit(1);
    if (!dbUser) {
      return res.status(401).json({ error: 'Sessão inválida ou usuário removido.' });
    }
    if (!dbUser.isActive) {
      return res.status(403).json({
        error: 'Sua conta está desativada. Contate o Chefe da Garagem.',
      });
    }
    req.currentUser = dbUser;
    return next();
  } catch (err) {
    console.error('Native session lookup failed:', err);
    return res.status(500).json({ error: 'Erro ao validar sessão.' });
  }
};

export function hasPermission(
  user: DbUser | undefined,
  perm: keyof Omit<UserPermissions, 'allowedCategoryIds'>
): boolean {
  if (!user || !user.isActive) return false;
  if (user.role === 'chefe') return true;
  return Boolean(user.permissions?.[perm]);
}

export function canAccessCategory(user: DbUser | undefined, categoryId: number): boolean {
  if (!user || !user.isActive) return false;
  if (user.role === 'chefe') return true;
  const allowed = user.permissions?.allowedCategoryIds;
  if (allowed === null || allowed === undefined) return true;
  return allowed.includes(categoryId);
}

export const requirePermission = (perm: keyof Omit<UserPermissions, 'allowedCategoryIds'>) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!hasPermission(req.currentUser, perm)) {
      return res.status(403).json({
        error: 'Permissão insuficiente para executar esta operação.',
      });
    }
    next();
  };
};
