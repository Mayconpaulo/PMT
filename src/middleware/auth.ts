import { NextFunction, Request, Response } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import { count, eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import {
  DEFAULT_NOTIFICATION_PREFS,
  DEFAULT_PERMISSIONS_BY_ROLE,
  UserPermissions,
  UserRole,
} from '../types/fleet.ts';

export type DbUser = typeof users.$inferSelect;

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  currentUser?: DbUser;
}

const INITIAL_OWNER_EMAIL = (
  process.env.CHEFE_INITIAL_EMAIL || 'mayconpaulo6000@gmail.com'
).toLowerCase();

async function resolveOrProvisionUser(decoded: DecodedIdToken): Promise<DbUser> {
  const email = (decoded.email || `${decoded.uid}@pmt.local`).toLowerCase();
  const displayName = decoded.name || email.split('@')[0];

  // 1. Lookup by Firebase UID
  const byUid = await db
    .select()
    .from(users)
    .where(eq(users.uid, decoded.uid))
    .limit(1);

  if (byUid.length > 0) {
    return byUid[0];
  }

  // 2. Lookup pre-registered user by email (created in advance by Chefe da Garagem)
  const byEmail = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (byEmail.length > 0) {
    const [linked] = await db
      .update(users)
      .set({
        uid: decoded.uid,
        updatedAt: new Date(),
      })
      .where(eq(users.id, byEmail[0].id))
      .returning();
    return linked;
  }

  // 3. First user ever or initial owner email becomes Chefe da Garagem
  const [{ total }] = await db.select({ total: count() }).from(users);
  const isInitialChefe = total === 0 || email === INITIAL_OWNER_EMAIL;
  const role: UserRole = isInitialChefe ? 'chefe' : 'padrinho';

  const [created] = await db
    .insert(users)
    .values({
      uid: decoded.uid,
      email,
      fullName: displayName,
      warName: displayName.split(' ')[0],
      rank: isInitialChefe ? 'Chefe PMT' : null,
      role,
      isActive: true,
      permissions: DEFAULT_PERMISSIONS_BY_ROLE[role],
      notificationPrefs: DEFAULT_NOTIFICATION_PREFS,
    })
    .onConflictDoUpdate({
      target: users.email,
      set: {
        uid: decoded.uid,
        updatedAt: new Date(),
      },
    })
    .returning();

  return created;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Autenticação necessária.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Token de autenticação ausente.' });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    const dbUser = await resolveOrProvisionUser(decoded);

    if (!dbUser.isActive) {
      return res.status(403).json({
        error: 'Sua conta está desativada. Contate o Chefe da Garagem.',
      });
    }

    req.currentUser = dbUser;
    next();
  } catch (err) {
    console.error('Auth verification failed:', err);
    return res.status(401).json({ error: 'Sessão inválida ou expirada.' });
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

export function canAccessCategory(
  user: DbUser | undefined,
  categoryId: number
): boolean {
  if (!user || !user.isActive) return false;
  if (user.role === 'chefe') return true;
  const allowed = user.permissions?.allowedCategoryIds;
  if (allowed === null || allowed === undefined) return true;
  return allowed.includes(categoryId);
}

export const requirePermission = (
  perm: keyof Omit<UserPermissions, 'allowedCategoryIds'>
) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!hasPermission(req.currentUser, perm)) {
      return res.status(403).json({
        error: 'Permissão insuficiente para executar esta operação.',
      });
    }
    next();
  };
};
