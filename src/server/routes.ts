import express, { Response } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { z } from 'zod';
import { and, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import {
  auditLogs,
  changeRequests,
  fuelLogs,
  maintenanceLogs,
  maintenancePlans,
  notifications,
  odometerLogs,
  pushSubscriptions,
  statusHistory,
  users,
  vehicleCategories,
  vehicleDocuments,
  vehicleStatuses,
  vehicles,
} from '../db/schema.ts';
import {
  AuthRequest,
  canAccessCategory,
  hashPassword,
  hasPermission,
  requireAuth,
  requirePermission,
  sanitizeUser,
  signSessionToken,
  verifyAnyBearerToken,
  verifyPassword,
} from '../middleware/auth.ts';
import {
  DEFAULT_NOTIFICATION_PREFS,
  DEFAULT_PERMISSIONS_BY_ROLE,
  UserRole,
} from '../types/fleet.ts';
import {
  calculateNextDueDate,
  calculateNextDueKm,
  clearDemoFleet,
  computeMaintenancePlanState,
  ensureSystemDefaults,
  evaluateFuelEntry,
  formatActorLabel,
  getApproverUserIds,
  getVapidPublicKey,
  hasAnyDemoData,
  isPushConfigured,
  notifyUsers,
  seedDemoFleet,
  syncMaintenanceAlerts,
  writeAuditLog,
} from './domain.ts';

export const apiRouter = express.Router();

// Secure file uploads storage with strict path confinement (serverless-safe fallback to tmpdir)
const preferredUploadsRoot = process.env.VERCEL
  ? path.join(os.tmpdir(), 'siga-pmt-uploads')
  : path.resolve(process.cwd(), 'uploads');
let uploadsRoot = preferredUploadsRoot;
try {
  fs.mkdirSync(uploadsRoot, { recursive: true });
} catch {
  uploadsRoot = path.join(os.tmpdir(), 'siga-pmt-uploads');
  fs.mkdirSync(uploadsRoot, { recursive: true });
}

// Only allow app-hosted relative asset/file paths (prevents javascript: or SSRF/open URL injection)
const safeAssetPathSchema = z
  .string()
  .max(400)
  .refine(
    (val) =>
      val.startsWith('/api/files/') ||
      val.startsWith('/images/') ||
      val.startsWith('/models/'),
    { message: 'Caminho de arquivo inválido.' }
  );

const ALLOWED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.pdf',
  '.glb',
  '.gltf',
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsRoot),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin';
      cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error('Tipo de arquivo não permitido. Utilize JPG, PNG, WEBP, PDF, GLB ou GLTF.'));
      return;
    }
    cb(null, true);
  },
});

// Public health & VAPID key routes (no sensitive data)
apiRouter.get('/health', (_req, res) => {
  res.json({ ok: true, pushConfigured: isPushConfigured });
});

apiRouter.get('/push/vapid-key', (_req, res) => {
  res.json({
    configured: isPushConfigured,
    publicKey: getVapidPublicKey(),
  });
});

// Clear diagnostic when deployed externally (e.g. Vercel) without PostgreSQL env vars configured
apiRouter.use((req, res, next) => {
  if (!isDatabaseConfigured && !req.path.startsWith('/files/')) {
    return res.status(503).json({
      error:
        'Banco de dados PostgreSQL não configurado neste domínio. Configure DATABASE_URL na Vercel ou acesse o sistema pela publicação do Cloud Run.',
    });
  }
  next();
});

// Protected file download with token verification (supports Authorization header or ?token= for <img>/<gltf>)
apiRouter.get('/files/:filename', async (req, res) => {
  try {
    const filename = path.basename(req.params.filename);
    const ext = path.extname(filename).toLowerCase();
    const resolved = path.resolve(uploadsRoot, filename);

    if (!resolved.startsWith(uploadsRoot + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'Arquivo não encontrado.' });
    }

    // 3D models (.glb/.gltf) are non-sensitive generic category silhouettes,
    // while vehicle photos/receipts/PDFs require authenticated token verification
    if (ext !== '.glb' && ext !== '.gltf') {
      const authHeader = req.headers.authorization;
      const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
      const token = authHeader?.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : queryToken;

      if (!token) {
        return res.status(401).json({ error: 'Autenticação necessária para acessar o arquivo.' });
      }
      const valid = await verifyAnyBearerToken(token);
      if (!valid) {
        return res.status(401).json({ error: 'Token inválido.' });
      }
    }

    return res.sendFile(resolved);
  } catch (err) {
    console.error('File serve error:', err);
    return res.status(500).json({ error: 'Erro ao carregar arquivo.' });
  }
});

// ==================== NATIVE LOGIN & FIRST-ACCESS PASSWORD SETUP ====================
const normalizeUsername = (raw: string) =>
  raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.');

apiRouter.post('/auth/check-user', async (req, res) => {
  try {
    const schema = z.object({
      identifier: z.string().trim().min(1, 'Informe seu nome de usuário.').max(120),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Informe seu nome de usuário.' });
    }

    await ensureSystemDefaults();

    const rawId = parsed.data.identifier.trim().toLowerCase();
    const candidates = await db
      .select()
      .from(users)
      .where(or(eq(users.username, rawId), eq(users.email, rawId)))
      .limit(1);

    const user = candidates[0];
    if (user && user.isActive && !user.passwordHash) {
      return res.json({
        nextStep: 'set_password' as const,
        username: user.username || user.email,
        displayName: user.fullName,
      });
    }

    // Uniform response when user already has a password or does not exist
    return res.json({
      nextStep: 'password' as const,
    });
  } catch (err) {
    console.error('POST /api/auth/check-user error:', err);
    return res.status(500).json({ error: 'Falha ao verificar usuário.' });
  }
});

apiRouter.post('/auth/set-initial-password', async (req, res) => {
  try {
    const schema = z.object({
      identifier: z.string().trim().min(1).max(120),
      password: z
        .string()
        .min(6, 'A senha deve conter no mínimo 6 caracteres.')
        .max(128, 'A senha é muito longa.'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message || 'A senha deve conter no mínimo 6 caracteres.';
      return res.status(400).json({ error: msg });
    }

    await ensureSystemDefaults();

    const rawId = parsed.data.identifier.trim().toLowerCase();
    const candidates = await db
      .select()
      .from(users)
      .where(or(eq(users.username, rawId), eq(users.email, rawId)))
      .limit(1);

    const user = candidates[0];
    if (!user || !user.isActive) {
      return res.status(404).json({ error: 'Usuário não encontrado ou desativado.' });
    }

    if (user.passwordHash) {
      return res.status(403).json({
        error: 'Este usuário já possui senha definida. Informe sua senha para entrar.',
      });
    }

    const passwordHash = hashPassword(parsed.data.password);
    const [updated] = await db
      .update(users)
      .set({
        passwordHash,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning();

    await writeAuditLog({
      entityType: 'user',
      entityId: updated.id,
      action: 'set_initial_password',
      actor: updated,
      newData: { username: updated.username, role: updated.role },
    });

    const token = signSessionToken(updated.id);
    return res.json({
      token,
      user: sanitizeUser(updated),
    });
  } catch (err) {
    console.error('POST /api/auth/set-initial-password error:', err);
    return res.status(500).json({ error: 'Erro ao definir senha inicial.' });
  }
});

apiRouter.post('/auth/login', async (req, res) => {
  try {
    const schema = z.object({
      identifier: z.string().trim().min(1).max(120),
      password: z.string().max(128).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Informe seu usuário e senha.' });
    }

    await ensureSystemDefaults();

    const rawId = parsed.data.identifier.trim().toLowerCase();
    const candidates = await db
      .select()
      .from(users)
      .where(or(eq(users.username, rawId), eq(users.email, rawId)))
      .limit(1);

    const user = candidates[0];
    if (user && user.isActive && !user.passwordHash) {
      return res.json({
        needsPasswordSetup: true,
        username: user.username || user.email,
        displayName: user.fullName,
      });
    }

    if (!user || !parsed.data.password || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return res.status(401).json({ error: 'Usuário ou senha inválidos.' });
    }
    if (!user.isActive) {
      return res.status(403).json({
        error: 'Sua conta está desativada. Contate o Chefe da Garagem.',
      });
    }

    const token = signSessionToken(user.id);
    return res.json({
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    console.error('POST /api/auth/login error:', err);
    return res.status(500).json({ error: 'Erro ao realizar login.' });
  }
});

// All remaining /api routes require a valid native Bearer session token
apiRouter.use(requireAuth);

// Ensure base categories & statuses exist on first authenticated request
apiRouter.use(async (_req, res, next) => {
  try {
    await ensureSystemDefaults();
    next();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro interno do servidor.';
    res.status(500).json({ error: message });
  }
});

// ==================== CURRENT USER ====================
apiRouter.get('/me', async (req: AuthRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    const [{ unread }] = await db
      .select({ unread: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, user.id), eq(notifications.isRead, false)));

    res.json({
      user: sanitizeUser(user),
      unreadNotifications: unread,
      pushConfigured: isPushConfigured,
    });
  } catch (err) {
    console.error('GET /api/me error:', err);
    res.status(500).json({ error: 'Falha ao carregar perfil do usuário.' });
  }
});

apiRouter.post('/auth/change-password', async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      currentPassword: z.string().optional(),
      newPassword: z.string().min(6).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'A nova senha deve ter pelo menos 6 caracteres.' });
    }

    const user = req.currentUser!;
    if (user.passwordHash) {
      if (!parsed.data.currentPassword || !verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
        return res.status(400).json({ error: 'Senha atual incorreta.' });
      }
    }

    const newHash = hashPassword(parsed.data.newPassword);
    await db
      .update(users)
      .set({ passwordHash: newHash, updatedAt: new Date() })
      .where(eq(users.id, user.id));

    await writeAuditLog({
      entityType: 'user',
      entityId: user.id,
      action: 'change_own_password',
      actor: user,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('POST /api/auth/change-password error:', err);
    res.status(500).json({ error: 'Falha ao atualizar senha.' });
  }
});

apiRouter.patch('/me/preferences', async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      requests: z.boolean().optional(),
      maintenance: z.boolean().optional(),
      statusChanges: z.boolean().optional(),
      fuelAnomalies: z.boolean().optional(),
      pushEnabled: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Preferências inválidas.' });
    }
    const merged = {
      ...DEFAULT_NOTIFICATION_PREFS,
      ...req.currentUser!.notificationPrefs,
      ...parsed.data,
    };
    const [updated] = await db
      .update(users)
      .set({ notificationPrefs: merged, updatedAt: new Date() })
      .where(eq(users.id, req.currentUser!.id))
      .returning();
    res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    console.error('PATCH /api/me/preferences error:', err);
    res.status(500).json({ error: 'Falha ao salvar preferências.' });
  }
});

// ==================== FILE UPLOADS ====================
apiRouter.post('/uploads', (req: AuthRequest, res: Response) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Falha no envio do arquivo.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Nenhum arquivo recebido.' });
    }
    const ext = path.extname(req.file.filename).toLowerCase();
    if ((ext === '.glb' || ext === '.gltf') && !hasPermission(req.currentUser, 'manageSettings')) {
      fs.unlinkSync(req.file.path);
      return res.status(403).json({ error: 'Apenas administradores podem enviar modelos 3D.' });
    }
    res.json({
      fileUrl: `/api/files/${req.file.filename}`,
      fileName: req.file.originalname,
      size: req.file.size,
    });
  });
});

// ==================== FLEET OVERVIEW (HOME) ====================
apiRouter.get('/overview', async (req: AuthRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    if (!hasPermission(user, 'viewVehicles')) {
      return res.status(403).json({ error: 'Sem permissão para visualizar a frota.' });
    }

    // Trigger deduplicated maintenance deadline check in background-safe manner
    await syncMaintenanceAlerts();

    const [allCategories, allStatuses, allVehicles, activePlans, pendingReqRows] =
      await Promise.all([
        db.select().from(vehicleCategories).orderBy(vehicleCategories.displayOrder, vehicleCategories.id),
        db.select().from(vehicleStatuses).orderBy(vehicleStatuses.displayOrder),
        db.select().from(vehicles),
        db.select().from(maintenancePlans).where(eq(maintenancePlans.isActive, true)),
        db
          .select({ id: changeRequests.id, vehicleId: changeRequests.vehicleId })
          .from(changeRequests)
          .where(eq(changeRequests.status, 'pendente')),
      ]);

    const statusGroupMap = new Map(allStatuses.map((s) => [s.slug, s.groupType]));
    const visibleCategories = allCategories.filter((c) => canAccessCategory(user, c.id));
    const visibleCatIds = new Set(visibleCategories.map((c) => c.id));
    const visibleVehicles = allVehicles.filter((v) => visibleCatIds.has(v.categoryId));
    const vehicleById = new Map(visibleVehicles.map((v) => [v.id, v]));

    let availableVehicles = 0;
    let maintenanceVehicles = 0;
    let unavailableVehicles = 0;

    const statsByCat = new Map<
      number,
      { total: number; available: number; maintenance: number; unavailable: number }
    >();

    for (const c of visibleCategories) {
      statsByCat.set(c.id, { total: 0, available: 0, maintenance: 0, unavailable: 0 });
    }

    for (const v of visibleVehicles) {
      const grp = statusGroupMap.get(v.statusSlug) || 'available';
      const cStat = statsByCat.get(v.categoryId);
      if (cStat) cStat.total += 1;
      if (grp === 'available') {
        availableVehicles += 1;
        if (cStat) cStat.available += 1;
      } else if (grp === 'maintenance') {
        maintenanceVehicles += 1;
        if (cStat) cStat.maintenance += 1;
      } else {
        unavailableVehicles += 1;
        if (cStat) cStat.unavailable += 1;
      }
    }

    let dueSoonMaintenances = 0;
    let overdueMaintenances = 0;

    for (const plan of activePlans) {
      if (plan.vehicleId && !vehicleById.has(plan.vehicleId)) continue;
      if (plan.categoryId && !visibleCatIds.has(plan.categoryId)) continue;
      const veh = plan.vehicleId ? vehicleById.get(plan.vehicleId) : null;
      const state = computeMaintenancePlanState(plan, veh ? veh.currentKm : null);
      if (state.computedStatus === 'proxima_vencimento') dueSoonMaintenances += 1;
      if (state.computedStatus === 'vencida') overdueMaintenances += 1;
    }

    const visiblePendingRequests = pendingReqRows.filter((r) =>
      vehicleById.has(r.vehicleId)
    ).length;

    const demoExists = await hasAnyDemoData();

    res.json({
      totalVehicles: visibleVehicles.length,
      availableVehicles,
      maintenanceVehicles,
      unavailableVehicles,
      dueSoonMaintenances,
      overdueMaintenances,
      pendingRequests: visiblePendingRequests,
      hasDemoData: demoExists,
      categories: visibleCategories.map((c) => ({
        ...c,
        stats: statsByCat.get(c.id) || {
          total: 0,
          available: 0,
          maintenance: 0,
          unavailable: 0,
        },
      })),
    });
  } catch (err) {
    console.error('GET /api/overview error:', err);
    res.status(500).json({ error: 'Falha ao carregar visão geral da frota.' });
  }
});

// ==================== CATEGORIES ====================
apiRouter.get('/categories', async (req: AuthRequest, res: Response) => {
  try {
    const cats = await db
      .select()
      .from(vehicleCategories)
      .orderBy(vehicleCategories.displayOrder, vehicleCategories.id);
    res.json(cats.filter((c) => canAccessCategory(req.currentUser, c.id)));
  } catch (err) {
    console.error('GET /api/categories error:', err);
    res.status(500).json({ error: 'Erro ao listar categorias.' });
  }
});

apiRouter.post(
  '/categories',
  requirePermission('manageSettings'),
  async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        name: z.string().min(2).max(80),
        description: z.string().max(300).optional().nullable(),
        imageUrl: z.string().max(300).optional().nullable(),
        model3dUrl: z.string().max(300).optional().nullable(),
        model3dPreset: z.string().max(40).optional().nullable(),
        fieldConfig: z
          .object({
            requirePlate: z.boolean().default(false),
            requireAssetNumber: z.boolean().default(false),
            showPlate: z.boolean().default(true),
            showAssetNumber: z.boolean().default(true),
            defaultFuelType: z.string().default('Diesel S10'),
          })
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados da categoria inválidos.' });
      }
      const slug = parsed.data.name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');

      const [created] = await db
        .insert(vehicleCategories)
        .values({
          slug: `${slug}-${Date.now().toString(36).slice(-3)}`,
          name: parsed.data.name.trim(),
          description: parsed.data.description || null,
          imageUrl: parsed.data.imageUrl || '/images/cat-apoio.png',
          model3dUrl: parsed.data.model3dUrl || null,
          model3dPreset: parsed.data.model3dPreset || 'apoio',
          fieldConfig: parsed.data.fieldConfig || {
            requirePlate: false,
            requireAssetNumber: false,
            showPlate: true,
            showAssetNumber: true,
            defaultFuelType: 'Diesel S10',
          },
          displayOrder: 50,
          isSystem: false,
        })
        .returning();

      await writeAuditLog({
        entityType: 'category',
        entityId: created.id,
        action: 'create_category',
        actor: req.currentUser!,
        newData: created,
      });

      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/categories error:', err);
      res.status(500).json({ error: 'Erro ao criar categoria.' });
    }
  }
);

apiRouter.patch(
  '/categories/:id',
  requirePermission('manageSettings'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

      const [existing] = await db
        .select()
        .from(vehicleCategories)
        .where(eq(vehicleCategories.id, id));
      if (!existing) return res.status(404).json({ error: 'Categoria não encontrada.' });

      const schema = z.object({
        name: z.string().min(2).max(80).optional(),
        description: z.string().max(300).optional().nullable(),
        imageUrl: z.string().max(300).optional().nullable(),
        model3dUrl: z.string().max(300).optional().nullable(),
        fieldConfig: z
          .object({
            requirePlate: z.boolean(),
            requireAssetNumber: z.boolean(),
            showPlate: z.boolean(),
            showAssetNumber: z.boolean(),
            defaultFuelType: z.string(),
          })
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos.' });

      const [updated] = await db
        .update(vehicleCategories)
        .set({
          name: parsed.data.name ?? existing.name,
          description:
            parsed.data.description !== undefined
              ? parsed.data.description
              : existing.description,
          imageUrl:
            parsed.data.imageUrl !== undefined ? parsed.data.imageUrl : existing.imageUrl,
          model3dUrl:
            parsed.data.model3dUrl !== undefined
              ? parsed.data.model3dUrl
              : existing.model3dUrl,
          fieldConfig: parsed.data.fieldConfig ?? existing.fieldConfig,
        })
        .where(eq(vehicleCategories.id, id))
        .returning();

      await writeAuditLog({
        entityType: 'category',
        entityId: id,
        action: 'update_category',
        actor: req.currentUser!,
        previousData: existing,
        newData: updated,
      });

      res.json(updated);
    } catch (err) {
      console.error('PATCH /api/categories/:id error:', err);
      res.status(500).json({ error: 'Erro ao atualizar categoria.' });
    }
  }
);

// ==================== STATUSES ====================
apiRouter.get('/statuses', async (_req: AuthRequest, res: Response) => {
  try {
    const list = await db
      .select()
      .from(vehicleStatuses)
      .orderBy(vehicleStatuses.displayOrder, vehicleStatuses.id);
    res.json(list);
  } catch (err) {
    console.error('GET /api/statuses error:', err);
    res.status(500).json({ error: 'Erro ao listar situações.' });
  }
});

apiRouter.post(
  '/statuses',
  requirePermission('manageSettings'),
  async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        label: z.string().min(2).max(60),
        groupType: z.enum(['available', 'maintenance', 'unavailable']),
        colorToken: z.enum(['emerald', 'amber', 'red', 'sky', 'slate']).default('slate'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos.' });

      const slug = parsed.data.label
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/(^_|_$)/g, '');

      const [created] = await db
        .insert(vehicleStatuses)
        .values({
          slug: `${slug}_${Date.now().toString(36).slice(-2)}`,
          label: parsed.data.label.trim(),
          groupType: parsed.data.groupType,
          colorToken: parsed.data.colorToken,
          displayOrder: 20,
          isActive: true,
        })
        .returning();

      await writeAuditLog({
        entityType: 'status',
        entityId: created.id,
        action: 'create_status',
        actor: req.currentUser!,
        newData: created,
      });

      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/statuses error:', err);
      res.status(500).json({ error: 'Erro ao criar situação.' });
    }
  }
);

// ==================== VEHICLES ====================
apiRouter.get('/vehicles', async (req: AuthRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    if (!hasPermission(user, 'viewVehicles')) {
      return res.status(403).json({ error: 'Sem permissão para visualizar viaturas.' });
    }

    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const status = typeof req.query.status === 'string' ? req.query.status : null;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const conditions = [];
    if (categoryId && Number.isInteger(categoryId)) {
      if (!canAccessCategory(user, categoryId)) {
        return res.status(403).json({ error: 'Categoria não autorizada para seu perfil.' });
      }
      conditions.push(eq(vehicles.categoryId, categoryId));
    } else if (user.role !== 'chefe' && user.permissions?.allowedCategoryIds) {
      if (user.permissions.allowedCategoryIds.length === 0) {
        return res.json([]);
      }
      conditions.push(inArray(vehicles.categoryId, user.permissions.allowedCategoryIds));
    }

    if (status) conditions.push(eq(vehicles.statusSlug, status));
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          ilike(vehicles.prefix, pattern),
          ilike(vehicles.brand, pattern),
          ilike(vehicles.model, pattern),
          ilike(vehicles.plate, pattern),
          ilike(vehicles.assetNumber, pattern)
        )
      );
    }

    const [rows, cats, statuses, allUsers] = await Promise.all([
      conditions.length > 0
        ? db
            .select()
            .from(vehicles)
            .where(and(...conditions))
            .orderBy(vehicles.prefix)
        : db.select().from(vehicles).orderBy(vehicles.prefix),
      db.select().from(vehicleCategories),
      db.select().from(vehicleStatuses),
      db.select().from(users),
    ]);

    const catMap = new Map(cats.map((c) => [c.id, c]));
    const stMap = new Map(statuses.map((s) => [s.slug, s]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const enriched = rows.map((v) => {
      const cat = catMap.get(v.categoryId);
      const st = stMap.get(v.statusSlug);
      const sponsor = v.sponsorUserId ? userMap.get(v.sponsorUserId) : null;
      return {
        ...v,
        categoryName: cat?.name || 'Categoria',
        categorySlug: cat?.slug || '',
        categoryImageUrl: cat?.imageUrl || null,
        categoryModel3dUrl: cat?.model3dUrl || null,
        categoryModel3dPreset: cat?.model3dPreset || null,
        statusLabel: st?.label || v.statusSlug,
        statusGroup: st?.groupType || 'available',
        statusColor: st?.colorToken || 'slate',
        sponsorName: sponsor ? formatActorLabel(sponsor) : null,
        sponsorRank: sponsor?.rank || null,
      };
    });

    res.json(enriched);
  } catch (err) {
    console.error('GET /api/vehicles error:', err);
    res.status(500).json({ error: 'Erro ao consultar viaturas.' });
  }
});

apiRouter.get('/vehicles/:id', async (req: AuthRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    if (!hasPermission(user, 'viewDossiers')) {
      return res.status(403).json({ error: 'Sem permissão para consultar prontuários.' });
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [vehicle] = await db.select().from(vehicles).where(eq(vehicles.id, id));
    if (!vehicle) return res.status(404).json({ error: 'Viatura não encontrada.' });

    if (!canAccessCategory(user, vehicle.categoryId)) {
      return res.status(403).json({ error: 'Categoria não autorizada para seu perfil.' });
    }

    const [
      catRows,
      stRows,
      allUsers,
      docs,
      odom,
      fuels,
      plans,
      mLogs,
      stHist,
      reqs,
      audits,
    ] = await Promise.all([
      db.select().from(vehicleCategories).where(eq(vehicleCategories.id, vehicle.categoryId)),
      db.select().from(vehicleStatuses),
      db.select().from(users),
      db
        .select()
        .from(vehicleDocuments)
        .where(eq(vehicleDocuments.vehicleId, id))
        .orderBy(desc(vehicleDocuments.createdAt)),
      db
        .select()
        .from(odometerLogs)
        .where(eq(odometerLogs.vehicleId, id))
        .orderBy(desc(odometerLogs.recordedAt)),
      db
        .select()
        .from(fuelLogs)
        .where(eq(fuelLogs.vehicleId, id))
        .orderBy(desc(fuelLogs.fueledAt)),
      db
        .select()
        .from(maintenancePlans)
        .where(
          and(
            eq(maintenancePlans.isActive, true),
            or(
              eq(maintenancePlans.vehicleId, id),
              eq(maintenancePlans.categoryId, vehicle.categoryId)
            )
          )
        ),
      db
        .select()
        .from(maintenanceLogs)
        .where(eq(maintenanceLogs.vehicleId, id))
        .orderBy(desc(maintenanceLogs.serviceDate), desc(maintenanceLogs.id)),
      db
        .select()
        .from(statusHistory)
        .where(eq(statusHistory.vehicleId, id))
        .orderBy(desc(statusHistory.createdAt)),
      db
        .select()
        .from(changeRequests)
        .where(eq(changeRequests.vehicleId, id))
        .orderBy(desc(changeRequests.requestedAt)),
      db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.entityType, 'vehicle'), eq(auditLogs.entityId, String(id))))
        .orderBy(desc(auditLogs.createdAt))
        .limit(50),
    ]);

    const cat = catRows[0];
    const stMap = new Map(stRows.map((s) => [s.slug, s]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const st = stMap.get(vehicle.statusSlug);
    const sponsor = vehicle.sponsorUserId ? userMap.get(vehicle.sponsorUserId) : null;

    const validConsumptions = fuels
      .map((f) => (f.calculatedKmPerL ? Number(f.calculatedKmPerL) : null))
      .filter((n): n is number => n !== null && n > 0);
    const avgKmPerL =
      validConsumptions.length > 0
        ? Number(
            (
              validConsumptions.reduce((a, b) => a + b, 0) / validConsumptions.length
            ).toFixed(2)
          )
        : null;
    const totalFuelLiters = Number(
      fuels.reduce((acc, f) => acc + Number(f.liters), 0).toFixed(2)
    );
    const totalFuelCost = Number(
      fuels.reduce((acc, f) => acc + Number(f.totalValue), 0).toFixed(2)
    );

    res.json({
      vehicle: {
        ...vehicle,
        categoryName: cat?.name || '',
        categorySlug: cat?.slug || '',
        categoryImageUrl: cat?.imageUrl || null,
        categoryModel3dUrl: cat?.model3dUrl || null,
        categoryModel3dPreset: cat?.model3dPreset || null,
        statusLabel: st?.label || vehicle.statusSlug,
        statusGroup: st?.groupType || 'available',
        statusColor: st?.colorToken || 'slate',
        sponsorName: sponsor ? formatActorLabel(sponsor) : null,
        sponsorRank: sponsor?.rank || null,
      },
      fuelSummary: {
        avgKmPerL,
        totalFuelLiters,
        totalFuelCost,
        entriesCount: fuels.length,
      },
      documents: docs.map((d) => ({
        ...d,
        uploadedByName:
          d.uploadedByUserId && userMap.get(d.uploadedByUserId)
            ? formatActorLabel(userMap.get(d.uploadedByUserId)!)
            : null,
      })),
      odometerLogs: odom.map((o) => ({
        ...o,
        recordedByName: userMap.get(o.recordedByUserId)
          ? formatActorLabel(userMap.get(o.recordedByUserId)!)
          : 'Usuário',
        approvedByName:
          o.approvedByUserId && userMap.get(o.approvedByUserId)
            ? formatActorLabel(userMap.get(o.approvedByUserId)!)
            : null,
      })),
      fuelLogs: fuels.map((f) => ({
        ...f,
        recordedByName: userMap.get(f.recordedByUserId)
          ? formatActorLabel(userMap.get(f.recordedByUserId)!)
          : 'Usuário',
      })),
      maintenancePlans: plans.map((p) => {
        const state = computeMaintenancePlanState(p, vehicle.currentKm);
        const resp = p.responsibleUserId ? userMap.get(p.responsibleUserId) : null;
        return {
          ...p,
          vehiclePrefix: vehicle.prefix,
          vehicleCurrentKm: vehicle.currentKm,
          categoryName: cat?.name || null,
          responsibleName: resp ? formatActorLabel(resp) : null,
          ...state,
        };
      }),
      maintenanceLogs: mLogs.map((m) => ({
        ...m,
        performedByName: userMap.get(m.performedByUserId)
          ? formatActorLabel(userMap.get(m.performedByUserId)!)
          : 'Usuário',
        approvedByName:
          m.approvedByUserId && userMap.get(m.approvedByUserId)
            ? formatActorLabel(userMap.get(m.approvedByUserId)!)
            : null,
      })),
      statusHistory: stHist.map((s) => ({
        ...s,
        previousLabel: stMap.get(s.previousStatus)?.label || s.previousStatus,
        newLabel: stMap.get(s.newStatus)?.label || s.newStatus,
        changedByName: userMap.get(s.changedByUserId)
          ? formatActorLabel(userMap.get(s.changedByUserId)!)
          : 'Usuário',
      })),
      changeRequests: reqs.map((r) => ({
        ...r,
        requestedByName: userMap.get(r.requestedByUserId)
          ? formatActorLabel(userMap.get(r.requestedByUserId)!)
          : 'Usuário',
        reviewedByName:
          r.reviewedByUserId && userMap.get(r.reviewedByUserId)
            ? formatActorLabel(userMap.get(r.reviewedByUserId)!)
            : null,
      })),
      auditLogs: audits,
    });
  } catch (err) {
    console.error('GET /api/vehicles/:id error:', err);
    res.status(500).json({ error: 'Erro ao carregar prontuário da viatura.' });
  }
});

const createVehicleSchema = z.object({
  prefix: z.string().min(2).max(40),
  categoryId: z.number().int().positive(),
  brand: z.string().min(1).max(80),
  model: z.string().min(1).max(100),
  year: z.number().int().min(1950).max(2040).optional().nullable(),
  plate: z.string().max(20).optional().nullable(),
  assetNumber: z.string().max(40).optional().nullable(),
  fuelType: z.string().max(40).optional().nullable(),
  currentKm: z.number().int().min(0).default(0),
  statusSlug: z.string().min(1).max(50).default('disponivel'),
  sponsorUserId: z.number().int().positive().optional().nullable(),
  photos: z.array(z.string()).optional(),
  notes: z.string().max(2000).optional().nullable(),
});

apiRouter.post(
  '/vehicles',
  requirePermission('manageVehicles'),
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = createVehicleSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Verifique os campos obrigatórios do cadastro da viatura.',
        });
      }

      const data = parsed.data;
      if (!canAccessCategory(req.currentUser, data.categoryId)) {
        return res.status(403).json({ error: 'Sem acesso à categoria selecionada.' });
      }
      const prefixUpper = data.prefix.trim().toUpperCase();

      const dup = await db
        .select({ id: vehicles.id })
        .from(vehicles)
        .where(eq(vehicles.prefix, prefixUpper))
        .limit(1);
      if (dup.length > 0) {
        return res.status(409).json({
          error: `Já existe uma viatura cadastrada com o prefixo ${prefixUpper}.`,
        });
      }

      const [created] = await db
        .insert(vehicles)
        .values({
          prefix: prefixUpper,
          categoryId: data.categoryId,
          brand: data.brand.trim(),
          model: data.model.trim(),
          year: data.year ?? null,
          plate: data.plate?.trim() || null,
          assetNumber: data.assetNumber?.trim() || null,
          fuelType: data.fuelType?.trim() || 'Diesel S10',
          currentKm: data.currentKm,
          statusSlug: data.statusSlug,
          sponsorUserId: data.sponsorUserId ?? null,
          photos: data.photos || [],
          notes: data.notes?.trim() || null,
          isDemo: false,
          createdByUserId: req.currentUser!.id,
        })
        .returning();

      await db.insert(odometerLogs).values({
        vehicleId: created.id,
        previousKm: 0,
        newKm: created.currentKm,
        recordedByUserId: req.currentUser!.id,
        approvedByUserId: req.currentUser!.id,
        notes: 'Quilometragem inicial no cadastro da viatura.',
      });

      await db.insert(statusHistory).values({
        vehicleId: created.id,
        previousStatus: created.statusSlug,
        newStatus: created.statusSlug,
        changedByUserId: req.currentUser!.id,
        justification: 'Cadastro inicial da viatura na frota do PMT.',
      });

      await writeAuditLog({
        entityType: 'vehicle',
        entityId: created.id,
        action: 'create_vehicle',
        actor: req.currentUser!,
        newData: created,
        justification: 'Cadastro oficial de nova viatura.',
      });

      if (created.sponsorUserId) {
        await notifyUsers({
          userIds: [created.sponsorUserId],
          type: 'sponsor_changed',
          title: `Você foi designado padrinho — Vtr ${created.prefix}`,
          message: `A viatura ${created.prefix} (${created.brand} ${created.model}) foi vinculada sob sua responsabilidade.`,
          linkPath: `/viaturas/${created.id}`,
        });
      }

      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/vehicles error:', err);
      res.status(500).json({ error: 'Erro ao cadastrar viatura.' });
    }
  }
);

apiRouter.patch(
  '/vehicles/:id',
  requirePermission('manageVehicles'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

      const [existing] = await db.select().from(vehicles).where(eq(vehicles.id, id));
      if (!existing) return res.status(404).json({ error: 'Viatura não encontrada.' });
      if (!canAccessCategory(req.currentUser, existing.categoryId)) {
        return res.status(403).json({ error: 'Categoria não autorizada para seu perfil.' });
      }

      const updateSchema = createVehicleSchema.partial().extend({
        justification: z.string().max(1000).optional(),
      });
      const parsed = updateSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos.' });

      const d = parsed.data;
      const justification = d.justification?.trim() || 'Atualização administrativa autorizada.';

      // Require explicit justification if km is reduced or status is changed
      if (d.currentKm !== undefined && d.currentKm < existing.currentKm && !d.justification?.trim()) {
        return res.status(400).json({
          error: 'Redução de quilometragem exige justificativa obrigatória para rastreabilidade.',
        });
      }
      if (d.statusSlug && d.statusSlug !== existing.statusSlug && !d.justification?.trim()) {
        return res.status(400).json({
          error: 'Alteração de situação da viatura exige justificativa obrigatória.',
        });
      }

      const [updated] = await db
        .update(vehicles)
        .set({
          prefix: d.prefix ? d.prefix.trim().toUpperCase() : existing.prefix,
          categoryId: d.categoryId ?? existing.categoryId,
          brand: d.brand !== undefined ? d.brand.trim() : existing.brand,
          model: d.model !== undefined ? d.model.trim() : existing.model,
          year: d.year !== undefined ? d.year : existing.year,
          plate: d.plate !== undefined ? d.plate?.trim() || null : existing.plate,
          assetNumber:
            d.assetNumber !== undefined ? d.assetNumber?.trim() || null : existing.assetNumber,
          fuelType: d.fuelType !== undefined ? d.fuelType : existing.fuelType,
          currentKm: d.currentKm !== undefined ? d.currentKm : existing.currentKm,
          statusSlug: d.statusSlug ?? existing.statusSlug,
          sponsorUserId:
            d.sponsorUserId !== undefined ? d.sponsorUserId : existing.sponsorUserId,
          photos: d.photos ?? existing.photos,
          notes: d.notes !== undefined ? d.notes : existing.notes,
          updatedAt: new Date(),
        })
        .where(eq(vehicles.id, id))
        .returning();

      if (d.currentKm !== undefined && d.currentKm !== existing.currentKm) {
        await db.insert(odometerLogs).values({
          vehicleId: id,
          previousKm: existing.currentKm,
          newKm: d.currentKm,
          isCorrection: d.currentKm < existing.currentKm,
          isInconsistent: d.currentKm < existing.currentKm,
          recordedByUserId: req.currentUser!.id,
          approvedByUserId: req.currentUser!.id,
          notes: justification,
        });
      }

      if (d.statusSlug && d.statusSlug !== existing.statusSlug) {
        await db.insert(statusHistory).values({
          vehicleId: id,
          previousStatus: existing.statusSlug,
          newStatus: d.statusSlug,
          changedByUserId: req.currentUser!.id,
          justification,
        });
      }

      await writeAuditLog({
        entityType: 'vehicle',
        entityId: id,
        action: 'update_vehicle',
        actor: req.currentUser!,
        previousData: existing,
        newData: updated,
        justification,
      });

      if (updated.sponsorUserId && updated.sponsorUserId !== existing.sponsorUserId) {
        await notifyUsers({
          userIds: [updated.sponsorUserId],
          type: 'sponsor_changed',
          title: `Designação de padrinho — Vtr ${updated.prefix}`,
          message: `Você foi definido como padrinho responsável pela viatura ${updated.prefix}.`,
          linkPath: `/viaturas/${updated.id}`,
        });
      } else if (updated.sponsorUserId) {
        await notifyUsers({
          userIds: [updated.sponsorUserId],
          type: 'vehicle_updated',
          title: `Prontuário atualizado — Vtr ${updated.prefix}`,
          message: `${formatActorLabel(req.currentUser!)} atualizou os dados oficiais da viatura (${justification}).`,
          linkPath: `/viaturas/${updated.id}`,
        });
      }

      res.json(updated);
    } catch (err) {
      console.error('PATCH /api/vehicles/:id error:', err);
      res.status(500).json({ error: 'Erro ao atualizar viatura.' });
    }
  }
);

apiRouter.post('/vehicles/:id/documents', async (req: AuthRequest, res: Response) => {
  try {
    if (
      !hasPermission(req.currentUser, 'manageVehicles') &&
      !hasPermission(req.currentUser, 'requestChanges')
    ) {
      return res.status(403).json({ error: 'Permissão insuficiente.' });
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [veh] = await db.select().from(vehicles).where(eq(vehicles.id, id));
    if (!veh) return res.status(404).json({ error: 'Viatura não encontrada.' });
    if (!canAccessCategory(req.currentUser, veh.categoryId)) {
      return res.status(403).json({ error: 'Categoria não autorizada para seu perfil.' });
    }

    const schema = z.object({
      title: z.string().min(2).max(120),
      docType: z.enum(['foto', 'documento', 'comprovante', 'laudo']).default('documento'),
      fileUrl: safeAssetPathSchema,
      fileName: z.string().min(1).max(200),
      notes: z.string().max(500).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Dados do documento inválidos.' });

    const [created] = await db
      .insert(vehicleDocuments)
      .values({
        vehicleId: id,
        title: parsed.data.title.trim(),
        docType: parsed.data.docType,
        fileUrl: parsed.data.fileUrl,
        fileName: parsed.data.fileName,
        uploadedByUserId: req.currentUser!.id,
        notes: parsed.data.notes || null,
      })
      .returning();

    if (parsed.data.docType === 'foto') {
      await db
        .update(vehicles)
        .set({ photos: [...(veh.photos || []), parsed.data.fileUrl], updatedAt: new Date() })
        .where(eq(vehicles.id, id));
    }

    await writeAuditLog({
      entityType: 'vehicle',
      entityId: id,
      action: 'attach_document',
      actor: req.currentUser!,
      newData: created,
    });

    res.status(201).json(created);
  } catch (err) {
    console.error('POST /api/vehicles/:id/documents error:', err);
    res.status(500).json({ error: 'Erro ao anexar documento.' });
  }
});

// ==================== REQUESTS & APPROVALS ====================
apiRouter.get('/requests', async (req: AuthRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : null;
    const canApprove = hasPermission(user, 'approveRequests');

    const conditions = [];
    if (!canApprove) {
      conditions.push(eq(changeRequests.requestedByUserId, user.id));
    }
    if (statusFilter) {
      conditions.push(eq(changeRequests.status, statusFilter));
    }

    const [reqs, allVehicles, allUsers] = await Promise.all([
      conditions.length > 0
        ? db
            .select()
            .from(changeRequests)
            .where(and(...conditions))
            .orderBy(desc(changeRequests.requestedAt))
        : db.select().from(changeRequests).orderBy(desc(changeRequests.requestedAt)),
      db.select().from(vehicles),
      db.select().from(users),
    ]);

    const vehMap = new Map(allVehicles.map((v) => [v.id, v]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const enriched = reqs
      .filter((r) => {
        const v = vehMap.get(r.vehicleId);
        return v ? canAccessCategory(user, v.categoryId) : true;
      })
      .map((r) => {
        const v = vehMap.get(r.vehicleId);
        const requester = userMap.get(r.requestedByUserId);
        const reviewer = r.reviewedByUserId ? userMap.get(r.reviewedByUserId) : null;
        return {
          ...r,
          vehiclePrefix: v?.prefix || `#${r.vehicleId}`,
          vehicleModel: v ? `${v.brand} ${v.model}` : '',
          requestedByName: requester ? formatActorLabel(requester) : 'Usuário',
          reviewedByName: reviewer ? formatActorLabel(reviewer) : null,
        };
      });

    res.json(enriched);
  } catch (err) {
    console.error('GET /api/requests error:', err);
    res.status(500).json({ error: 'Erro ao listar solicitações.' });
  }
});

apiRouter.post(
  '/requests',
  requirePermission('requestChanges'),
  async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        vehicleId: z.number().int().positive(),
        requestType: z.enum([
          'odometer',
          'maintenance',
          'oil_change',
          'status',
          'vehicle_data',
          'fuel',
        ]),
        fieldName: z.string().max(80).optional().nullable(),
        proposedValue: z.record(z.string(), z.any()),
        justification: z.string().min(5).max(1500),
        attachmentUrl: z.string().max(400).optional().nullable(),
        offlineClientId: z.string().max(120).optional().nullable(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Preencha todos os campos e informe uma justificativa detalhada (mín. 5 caracteres).',
        });
      }

      const d = parsed.data;

      // Offline sync idempotency check
      if (d.offlineClientId) {
        const existingSync = await db
          .select()
          .from(changeRequests)
          .where(eq(changeRequests.offlineClientId, d.offlineClientId))
          .limit(1);
        if (existingSync.length > 0) {
          return res.json(existingSync[0]);
        }
      }

      const [veh] = await db.select().from(vehicles).where(eq(vehicles.id, d.vehicleId));
      if (!veh) return res.status(404).json({ error: 'Viatura não encontrada.' });
      if (!canAccessCategory(req.currentUser, veh.categoryId)) {
        return res.status(403).json({ error: 'Sem acesso à categoria desta viatura.' });
      }

      let currentValue: Record<string, unknown> = {};
      if (d.requestType === 'odometer') currentValue = { currentKm: veh.currentKm };
      else if (d.requestType === 'status') currentValue = { statusSlug: veh.statusSlug };
      else if (d.requestType === 'vehicle_data') {
        currentValue = {
          brand: veh.brand,
          model: veh.model,
          year: veh.year,
          plate: veh.plate,
          assetNumber: veh.assetNumber,
          notes: veh.notes,
        };
      }

      const [created] = await db
        .insert(changeRequests)
        .values({
          vehicleId: d.vehicleId,
          requestType: d.requestType,
          fieldName: d.fieldName || d.requestType,
          currentValue,
          proposedValue: d.proposedValue,
          justification: d.justification.trim(),
          attachmentUrl: d.attachmentUrl || null,
          requestedByUserId: req.currentUser!.id,
          status: 'pendente',
          offlineClientId: d.offlineClientId || null,
          isDemo: veh.isDemo,
        })
        .returning();

      // If linked to a maintenance plan, mark plan as awaiting approval
      const planId = Number(d.proposedValue?.planId);
      if (
        (d.requestType === 'maintenance' || d.requestType === 'oil_change') &&
        Number.isInteger(planId) &&
        planId > 0
      ) {
        await db
          .update(maintenancePlans)
          .set({ statusOverride: 'aguardando_aprovacao', updatedAt: new Date() })
          .where(eq(maintenancePlans.id, planId));
      }

      await writeAuditLog({
        entityType: 'request',
        entityId: created.id,
        action: 'create_request',
        actor: req.currentUser!,
        previousData: currentValue,
        newData: d.proposedValue,
        justification: d.justification,
      });

      const approverIds = await getApproverUserIds();
      await notifyUsers({
        userIds: approverIds,
        type: 'new_request',
        title: `Nova solicitação — Vtr ${veh.prefix}`,
        message: `${formatActorLabel(req.currentUser!)} enviou uma solicitação (${d.requestType}) para análise.`,
        linkPath: '/solicitacoes',
      });

      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/requests error:', err);
      res.status(500).json({ error: 'Erro ao enviar solicitação.' });
    }
  }
);

apiRouter.post(
  '/requests/:id/decision',
  requirePermission('approveRequests'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

      const schema = z.object({
        decision: z.enum(['aprovada', 'rejeitada', 'correcao_solicitada']),
        decisionJustification: z.string().min(3).max(1500),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Informe a decisão e uma justificativa (mín. 3 caracteres).',
        });
      }

      const [reqRow] = await db
        .select()
        .from(changeRequests)
        .where(eq(changeRequests.id, id));
      if (!reqRow) return res.status(404).json({ error: 'Solicitação não encontrada.' });
      if (reqRow.status === 'aprovada' || reqRow.status === 'rejeitada') {
        return res.status(400).json({ error: 'Esta solicitação já foi concluída.' });
      }

      const [veh] = await db
        .select()
        .from(vehicles)
        .where(eq(vehicles.id, reqRow.vehicleId));
      if (!veh) return res.status(404).json({ error: 'Viatura associada não encontrada.' });
      if (!canAccessCategory(req.currentUser, veh.categoryId)) {
        return res.status(403).json({ error: 'Categoria não autorizada para seu perfil.' });
      }

      const { decision, decisionJustification } = parsed.data;
      const proposed = (reqRow.proposedValue || {}) as Record<string, unknown>;

      // Incorporate official changes ONLY when approved
      if (decision === 'aprovada') {
        if (reqRow.requestType === 'odometer') {
          const newKm = Number(proposed.currentKm);
          if (!Number.isFinite(newKm) || newKm < 0) {
            return res.status(400).json({ error: 'Quilometragem proposta inválida.' });
          }
          const isReduction = newKm < veh.currentKm;
          await db
            .update(vehicles)
            .set({ currentKm: Math.round(newKm), updatedAt: new Date() })
            .where(eq(vehicles.id, veh.id));

          await db.insert(odometerLogs).values({
            vehicleId: veh.id,
            previousKm: veh.currentKm,
            newKm: Math.round(newKm),
            isCorrection: isReduction,
            isInconsistent: isReduction,
            recordedByUserId: reqRow.requestedByUserId,
            approvedByUserId: req.currentUser!.id,
            notes: `${reqRow.justification} | Aprovação: ${decisionJustification}`,
            attachmentUrl: reqRow.attachmentUrl,
          });
        } else if (reqRow.requestType === 'status') {
          const newStatus = String(proposed.statusSlug || '');
          if (!newStatus) {
            return res.status(400).json({ error: 'Situação proposta inválida.' });
          }
          await db
            .update(vehicles)
            .set({ statusSlug: newStatus, updatedAt: new Date() })
            .where(eq(vehicles.id, veh.id));

          await db.insert(statusHistory).values({
            vehicleId: veh.id,
            previousStatus: veh.statusSlug,
            newStatus,
            changedByUserId: req.currentUser!.id,
            justification: `${reqRow.justification} | Decisão: ${decisionJustification}`,
          });
        } else if (
          reqRow.requestType === 'maintenance' ||
          reqRow.requestType === 'oil_change'
        ) {
          const serviceName = String(
            proposed.serviceName ||
              (reqRow.requestType === 'oil_change' ? 'Troca de óleo' : 'Manutenção preventiva')
          );
          const serviceDate = String(
            proposed.serviceDate || new Date().toISOString().slice(0, 10)
          );
          const serviceKm = Number(proposed.serviceKm ?? veh.currentKm);
          const planId = proposed.planId ? Number(proposed.planId) : null;

          await db.insert(maintenanceLogs).values({
            planId: planId && Number.isInteger(planId) ? planId : null,
            vehicleId: veh.id,
            serviceName,
            serviceDate,
            serviceKm: Math.round(serviceKm),
            cost: proposed.cost ? String(Number(proposed.cost).toFixed(2)) : null,
            performedByUserId: reqRow.requestedByUserId,
            approvedByUserId: req.currentUser!.id,
            notes: `${reqRow.justification} | Aprovação: ${decisionJustification}`,
            attachmentUrl: reqRow.attachmentUrl,
            isDemo: veh.isDemo,
          });

          if (serviceKm > veh.currentKm) {
            await db
              .update(vehicles)
              .set({ currentKm: Math.round(serviceKm), updatedAt: new Date() })
              .where(eq(vehicles.id, veh.id));
            await db.insert(odometerLogs).values({
              vehicleId: veh.id,
              previousKm: veh.currentKm,
              newKm: Math.round(serviceKm),
              recordedByUserId: reqRow.requestedByUserId,
              approvedByUserId: req.currentUser!.id,
              notes: `Atualizado via aprovação de manutenção: ${serviceName}`,
            });
          }

          if (planId && Number.isInteger(planId)) {
            const [plan] = await db
              .select()
              .from(maintenancePlans)
              .where(eq(maintenancePlans.id, planId));
            if (plan) {
              const nextDueDate = calculateNextDueDate(
                serviceDate,
                plan.intervalMonths,
                plan.intervalDays
              );
              const nextDueKm = calculateNextDueKm(Math.round(serviceKm), plan.intervalKm);
              await db
                .update(maintenancePlans)
                .set({
                  lastExecutionDate: serviceDate,
                  lastExecutionKm: Math.round(serviceKm),
                  nextDueDate,
                  nextDueKm,
                  statusOverride: null,
                  updatedAt: new Date(),
                })
                .where(eq(maintenancePlans.id, planId));
            }
          }
        } else if (reqRow.requestType === 'vehicle_data') {
          await db
            .update(vehicles)
            .set({
              brand: typeof proposed.brand === 'string' && proposed.brand ? proposed.brand : veh.brand,
              model: typeof proposed.model === 'string' && proposed.model ? proposed.model : veh.model,
              year: typeof proposed.year === 'number' ? proposed.year : veh.year,
              plate:
                proposed.plate !== undefined ? String(proposed.plate || '') || null : veh.plate,
              assetNumber:
                proposed.assetNumber !== undefined
                  ? String(proposed.assetNumber || '') || null
                  : veh.assetNumber,
              notes:
                proposed.notes !== undefined ? String(proposed.notes || '') || null : veh.notes,
              updatedAt: new Date(),
            })
            .where(eq(vehicles.id, veh.id));
        }
      } else {
        // Clear pending approval status on maintenance plan if rejected/correction
        const planId = proposed.planId ? Number(proposed.planId) : null;
        if (planId && Number.isInteger(planId)) {
          await db
            .update(maintenancePlans)
            .set({ statusOverride: null, updatedAt: new Date() })
            .where(eq(maintenancePlans.id, planId));
        }
      }

      const [updatedReq] = await db
        .update(changeRequests)
        .set({
          status: decision,
          reviewedByUserId: req.currentUser!.id,
          decisionJustification: decisionJustification.trim(),
          reviewedAt: new Date(),
        })
        .where(eq(changeRequests.id, id))
        .returning();

      await writeAuditLog({
        entityType: 'vehicle',
        entityId: veh.id,
        action: `request_${decision}`,
        actor: req.currentUser!,
        previousData: reqRow.currentValue,
        newData: reqRow.proposedValue,
        justification: decisionJustification,
        approvalRequestId: id,
      });

      const decisionLabel =
        decision === 'aprovada'
          ? 'aprovada'
          : decision === 'rejeitada'
          ? 'rejeitada'
          : 'devolvida para correção';

      const targets = [reqRow.requestedByUserId];
      if (veh.sponsorUserId) targets.push(veh.sponsorUserId);
      await notifyUsers({
        userIds: targets,
        type: 'request_decision',
        title: `Solicitação ${decisionLabel} — Vtr ${veh.prefix}`,
        message: `${formatActorLabel(req.currentUser!)}: ${decisionJustification}`,
        linkPath: `/viaturas/${veh.id}`,
      });

      res.json(updatedReq);
    } catch (err) {
      console.error('POST /api/requests/:id/decision error:', err);
      res.status(500).json({ error: 'Erro ao processar análise da solicitação.' });
    }
  }
);

// ==================== FUEL CONTROL ====================
apiRouter.get('/fuel', async (req: AuthRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    if (!hasPermission(user, 'viewVehicles')) {
      return res.status(403).json({ error: 'Permissão insuficiente.' });
    }

    const vehicleId = req.query.vehicleId ? Number(req.query.vehicleId) : null;
    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const userId = req.query.userId ? Number(req.query.userId) : null;
    const from = typeof req.query.from === 'string' && req.query.from ? req.query.from : null;
    const to = typeof req.query.to === 'string' && req.query.to ? req.query.to : null;

    const conditions = [];
    if (vehicleId && Number.isInteger(vehicleId)) conditions.push(eq(fuelLogs.vehicleId, vehicleId));
    if (userId && Number.isInteger(userId)) conditions.push(eq(fuelLogs.recordedByUserId, userId));
    if (from) conditions.push(gte(fuelLogs.fueledAt, new Date(`${from}T00:00:00Z`)));
    if (to) conditions.push(lte(fuelLogs.fueledAt, new Date(`${to}T23:59:59Z`)));

    const [rows, allVehicles, allCats, allUsers] = await Promise.all([
      conditions.length > 0
        ? db
            .select()
            .from(fuelLogs)
            .where(and(...conditions))
            .orderBy(desc(fuelLogs.fueledAt))
        : db.select().from(fuelLogs).orderBy(desc(fuelLogs.fueledAt)),
      db.select().from(vehicles),
      db.select().from(vehicleCategories),
      db.select().from(users),
    ]);

    const vehMap = new Map(allVehicles.map((v) => [v.id, v]));
    const catMap = new Map(allCats.map((c) => [c.id, c]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const filtered = rows.filter((r) => {
      const v = vehMap.get(r.vehicleId);
      if (!v) return false;
      if (!canAccessCategory(user, v.categoryId)) return false;
      if (categoryId && Number.isInteger(categoryId) && v.categoryId !== categoryId) return false;
      return true;
    });

    const enriched = filtered.map((r) => {
      const v = vehMap.get(r.vehicleId)!;
      const cat = catMap.get(v.categoryId);
      const u = userMap.get(r.recordedByUserId);
      return {
        ...r,
        vehiclePrefix: v.prefix,
        vehicleModel: `${v.brand} ${v.model}`,
        categoryName: cat?.name || '',
        recordedByName: u ? formatActorLabel(u) : 'Usuário',
      };
    });

    const totalLiters = Number(
      enriched.reduce((sum, r) => sum + Number(r.liters), 0).toFixed(2)
    );
    const totalCost = Number(
      enriched.reduce((sum, r) => sum + Number(r.totalValue), 0).toFixed(2)
    );
    const validKmL = enriched
      .map((r) => (r.calculatedKmPerL ? Number(r.calculatedKmPerL) : null))
      .filter((n): n is number => n !== null && n > 0);
    const fleetAvgKmPerL =
      validKmL.length > 0
        ? Number((validKmL.reduce((a, b) => a + b, 0) / validKmL.length).toFixed(2))
        : null;
    const anomalyCount = enriched.filter((r) => Boolean(r.anomalyNote)).length;

    res.json({
      summary: {
        totalLiters,
        totalCost,
        fleetAvgKmPerL,
        entriesCount: enriched.length,
        anomalyCount,
      },
      records: enriched,
    });
  } catch (err) {
    console.error('GET /api/fuel error:', err);
    res.status(500).json({ error: 'Erro ao consultar abastecimentos.' });
  }
});

apiRouter.post(
  '/fuel',
  requirePermission('recordFuel'),
  async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        vehicleId: z.number().int().positive(),
        fueledAt: z.string().min(10),
        odometerKm: z.number().int().min(0),
        liters: z.number().positive(),
        totalValue: z.number().min(0),
        station: z.string().min(2).max(120),
        notes: z.string().max(1000).optional().nullable(),
        attachmentUrl: z.string().max(400).optional().nullable(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Preencha corretamente os dados do abastecimento.' });
      }

      const d = parsed.data;
      const [veh] = await db.select().from(vehicles).where(eq(vehicles.id, d.vehicleId));
      if (!veh) return res.status(404).json({ error: 'Viatura não encontrada.' });
      if (!canAccessCategory(req.currentUser, veh.categoryId)) {
        return res.status(403).json({ error: 'Sem acesso a esta categoria.' });
      }

      const { calculatedKmPerL, anomalyNote } = await evaluateFuelEntry(
        d.vehicleId,
        d.odometerKm,
        d.liters
      );

      const [created] = await db
        .insert(fuelLogs)
        .values({
          vehicleId: d.vehicleId,
          fueledAt: new Date(d.fueledAt),
          odometerKm: d.odometerKm,
          liters: d.liters.toFixed(2),
          totalValue: d.totalValue.toFixed(2),
          station: d.station.trim(),
          recordedByUserId: req.currentUser!.id,
          notes: d.notes?.trim() || null,
          attachmentUrl: d.attachmentUrl || null,
          calculatedKmPerL,
          anomalyNote,
          isDemo: veh.isDemo,
        })
        .returning();

      // Update vehicle odometer only if user has manageVehicles/approveRequests AND km increased
      if (
        d.odometerKm > veh.currentKm &&
        (hasPermission(req.currentUser, 'manageVehicles') ||
          hasPermission(req.currentUser, 'approveRequests'))
      ) {
        await db
          .update(vehicles)
          .set({ currentKm: d.odometerKm, updatedAt: new Date() })
          .where(eq(vehicles.id, veh.id));
        await db.insert(odometerLogs).values({
          vehicleId: veh.id,
          previousKm: veh.currentKm,
          newKm: d.odometerKm,
          recordedByUserId: req.currentUser!.id,
          approvedByUserId: req.currentUser!.id,
          notes: `Hodômetro atualizado via abastecimento (${d.station.trim()}).`,
          attachmentUrl: d.attachmentUrl || null,
        });
      }

      await writeAuditLog({
        entityType: 'fuel',
        entityId: created.id,
        action: 'record_fuel',
        actor: req.currentUser!,
        newData: created,
      });

      if (anomalyNote) {
        const approvers = await getApproverUserIds();
        await notifyUsers({
          userIds: approvers,
          type: 'fuel_anomaly',
          title: `Alerta de conferência em abastecimento — Vtr ${veh.prefix}`,
          message: anomalyNote,
          linkPath: `/abastecimentos`,
        });
      }

      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/fuel error:', err);
      res.status(500).json({ error: 'Erro ao registrar abastecimento.' });
    }
  }
);

// ==================== PREVENTIVE MAINTENANCE ====================
apiRouter.get('/maintenance/plans', async (req: AuthRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    if (!hasPermission(user, 'viewVehicles')) {
      return res.status(403).json({ error: 'Permissão insuficiente.' });
    }

    const [plans, allVehicles, allCats, allUsers] = await Promise.all([
      db.select().from(maintenancePlans).orderBy(desc(maintenancePlans.createdAt)),
      db.select().from(vehicles),
      db.select().from(vehicleCategories),
      db.select().from(users),
    ]);

    const vehMap = new Map(allVehicles.map((v) => [v.id, v]));
    const catMap = new Map(allCats.map((c) => [c.id, c]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const visible = plans
      .filter((p) => {
        if (p.vehicleId) {
          const v = vehMap.get(p.vehicleId);
          return v ? canAccessCategory(user, v.categoryId) : false;
        }
        if (p.categoryId) return canAccessCategory(user, p.categoryId);
        return true;
      })
      .map((p) => {
        const veh = p.vehicleId ? vehMap.get(p.vehicleId) : null;
        const cat = p.categoryId
          ? catMap.get(p.categoryId)
          : veh
          ? catMap.get(veh.categoryId)
          : null;
        const resp = p.responsibleUserId ? userMap.get(p.responsibleUserId) : null;
        const state = computeMaintenancePlanState(p, veh ? veh.currentKm : null);
        return {
          ...p,
          vehiclePrefix: veh?.prefix || null,
          vehicleCurrentKm: veh?.currentKm ?? null,
          categoryName: cat?.name || null,
          responsibleName: resp ? formatActorLabel(resp) : null,
          ...state,
        };
      });

    res.json(visible);
  } catch (err) {
    console.error('GET /api/maintenance/plans error:', err);
    res.status(500).json({ error: 'Erro ao listar planos de manutenção.' });
  }
});

apiRouter.post('/maintenance/plans', async (req: AuthRequest, res: Response) => {
  try {
    if (
      !hasPermission(req.currentUser, 'recordMaintenance') &&
      !hasPermission(req.currentUser, 'manageSettings')
    ) {
      return res.status(403).json({ error: 'Permissão insuficiente para configurar planos.' });
    }

    const schema = z.object({
      name: z.string().min(2).max(120),
      description: z.string().max(500).optional().nullable(),
      vehicleId: z.number().int().positive().optional().nullable(),
      categoryId: z.number().int().positive().optional().nullable(),
      intervalMonths: z.number().int().positive().optional().nullable(),
      intervalDays: z.number().int().positive().optional().nullable(),
      intervalKm: z.number().int().positive().optional().nullable(),
      alertLeadDays: z.number().int().min(1).max(180).default(15),
      alertLeadKm: z.number().int().min(50).max(10000).default(500),
      lastExecutionDate: z.string().optional().nullable(),
      lastExecutionKm: z.number().int().min(0).optional().nullable(),
      responsibleUserId: z.number().int().positive().optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Dados do plano de manutenção inválidos.' });
    }
    const d = parsed.data;
    if (!d.vehicleId && !d.categoryId) {
      return res.status(400).json({ error: 'Selecione uma viatura específica ou uma categoria.' });
    }
    if (!d.intervalMonths && !d.intervalDays && !d.intervalKm) {
      return res
        .status(400)
        .json({ error: 'Defina ao menos um intervalo de tempo (meses/dias) ou quilometragem.' });
    }

    const baseDate = d.lastExecutionDate || new Date().toISOString().slice(0, 10);
    const nextDueDate = calculateNextDueDate(baseDate, d.intervalMonths, d.intervalDays);
    const nextDueKm = calculateNextDueKm(d.lastExecutionKm, d.intervalKm);

    const [created] = await db
      .insert(maintenancePlans)
      .values({
        name: d.name.trim(),
        description: d.description?.trim() || null,
        vehicleId: d.vehicleId ?? null,
        categoryId: d.categoryId ?? null,
        intervalMonths: d.intervalMonths ?? null,
        intervalDays: d.intervalDays ?? null,
        intervalKm: d.intervalKm ?? null,
        alertLeadDays: d.alertLeadDays,
        alertLeadKm: d.alertLeadKm,
        lastExecutionDate: d.lastExecutionDate || null,
        lastExecutionKm: d.lastExecutionKm ?? null,
        nextDueDate,
        nextDueKm,
        responsibleUserId: d.responsibleUserId ?? null,
        isActive: true,
        isDemo: false,
      })
      .returning();

    await writeAuditLog({
      entityType: 'maintenance',
      entityId: created.id,
      action: 'create_maintenance_plan',
      actor: req.currentUser!,
      newData: created,
    });

    res.status(201).json(created);
  } catch (err) {
    console.error('POST /api/maintenance/plans error:', err);
    res.status(500).json({ error: 'Erro ao criar plano de manutenção.' });
  }
});

apiRouter.post('/maintenance/plans/:id/execute', async (req: AuthRequest, res: Response) => {
  try {
    const planId = Number(req.params.id);
    if (!Number.isInteger(planId)) return res.status(400).json({ error: 'ID inválido.' });

    const schema = z.object({
      vehicleId: z.number().int().positive(),
      serviceDate: z.string().min(10),
      serviceKm: z.number().int().min(0),
      cost: z.number().min(0).optional().nullable(),
      notes: z.string().min(3).max(1000),
      attachmentUrl: z.string().max(400).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Informe data, quilometragem e observações da execução.' });
    }

    const [plan] = await db
      .select()
      .from(maintenancePlans)
      .where(eq(maintenancePlans.id, planId));
    if (!plan) return res.status(404).json({ error: 'Plano de manutenção não encontrado.' });

    const d = parsed.data;
    const [veh] = await db.select().from(vehicles).where(eq(vehicles.id, d.vehicleId));
    if (!veh) return res.status(404).json({ error: 'Viatura não encontrada.' });
    if (!canAccessCategory(req.currentUser, veh.categoryId)) {
      return res.status(403).json({ error: 'Categoria não autorizada para seu perfil.' });
    }

    const canConfirmDirectly =
      hasPermission(req.currentUser, 'approveRequests') &&
      hasPermission(req.currentUser, 'recordMaintenance');

    // Next due date ONLY updates immediately if user has approval authorization;
    // otherwise submits an approval request automatically!
    if (!canConfirmDirectly) {
      if (!hasPermission(req.currentUser, 'requestChanges') && !hasPermission(req.currentUser, 'recordMaintenance')) {
        return res.status(403).json({ error: 'Permissão insuficiente para registrar execução.' });
      }

      const [pendingReq] = await db
        .insert(changeRequests)
        .values({
          vehicleId: veh.id,
          requestType: 'maintenance',
          fieldName: plan.name,
          currentValue: {
            lastExecutionDate: plan.lastExecutionDate,
            nextDueDate: plan.nextDueDate,
            nextDueKm: plan.nextDueKm,
          },
          proposedValue: {
            planId: plan.id,
            serviceName: plan.name,
            serviceDate: d.serviceDate,
            serviceKm: d.serviceKm,
            cost: d.cost ?? null,
          },
          justification: d.notes.trim(),
          attachmentUrl: d.attachmentUrl || null,
          requestedByUserId: req.currentUser!.id,
          status: 'pendente',
          isDemo: veh.isDemo,
        })
        .returning();

      await db
        .update(maintenancePlans)
        .set({ statusOverride: 'aguardando_aprovacao', updatedAt: new Date() })
        .where(eq(maintenancePlans.id, plan.id));

      const approvers = await getApproverUserIds();
      await notifyUsers({
        userIds: approvers,
        type: 'new_request',
        title: `Execução de manutenção aguardando confirmação — Vtr ${veh.prefix}`,
        message: `${formatActorLabel(req.currentUser!)} registrou "${plan.name}". Confirme para recalcular o próximo vencimento.`,
        linkPath: '/solicitacoes',
      });

      return res.status(202).json({
        mode: 'pending_approval',
        request: pendingReq,
        message: 'Execução enviada para confirmação autorizada. O próximo vencimento será atualizado após aprovação.',
      });
    }

    // Direct authorized confirmation by Chefe / Approver
    const [log] = await db
      .insert(maintenanceLogs)
      .values({
        planId: plan.id,
        vehicleId: veh.id,
        serviceName: plan.name,
        serviceDate: d.serviceDate,
        serviceKm: d.serviceKm,
        cost: d.cost !== undefined && d.cost !== null ? d.cost.toFixed(2) : null,
        performedByUserId: req.currentUser!.id,
        approvedByUserId: req.currentUser!.id,
        notes: d.notes.trim(),
        attachmentUrl: d.attachmentUrl || null,
        isDemo: veh.isDemo,
      })
      .returning();

    const nextDueDate = calculateNextDueDate(
      d.serviceDate,
      plan.intervalMonths,
      plan.intervalDays
    );
    const nextDueKm = calculateNextDueKm(d.serviceKm, plan.intervalKm);

    const [updatedPlan] = await db
      .update(maintenancePlans)
      .set({
        lastExecutionDate: d.serviceDate,
        lastExecutionKm: d.serviceKm,
        nextDueDate,
        nextDueKm,
        statusOverride: null,
        updatedAt: new Date(),
      })
      .where(eq(maintenancePlans.id, plan.id))
      .returning();

    if (d.serviceKm > veh.currentKm) {
      await db
        .update(vehicles)
        .set({ currentKm: d.serviceKm, updatedAt: new Date() })
        .where(eq(vehicles.id, veh.id));
      await db.insert(odometerLogs).values({
        vehicleId: veh.id,
        previousKm: veh.currentKm,
        newKm: d.serviceKm,
        recordedByUserId: req.currentUser!.id,
        approvedByUserId: req.currentUser!.id,
        notes: `Hodômetro atualizado na execução de manutenção: ${plan.name}`,
      });
    }

    await writeAuditLog({
      entityType: 'maintenance',
      entityId: plan.id,
      action: 'confirm_maintenance_execution',
      actor: req.currentUser!,
      previousData: plan,
      newData: updatedPlan,
      justification: d.notes,
    });

    res.status(201).json({
      mode: 'confirmed',
      log,
      plan: updatedPlan,
    });
  } catch (err) {
    console.error('POST /api/maintenance/plans/:id/execute error:', err);
    res.status(500).json({ error: 'Erro ao registrar execução de manutenção.' });
  }
});

apiRouter.get('/maintenance/logs', async (req: AuthRequest, res: Response) => {
  try {
    const [logs, allVehicles, allUsers] = await Promise.all([
      db
        .select()
        .from(maintenanceLogs)
        .orderBy(desc(maintenanceLogs.serviceDate), desc(maintenanceLogs.id))
        .limit(200),
      db.select().from(vehicles),
      db.select().from(users),
    ]);
    const vehMap = new Map(allVehicles.map((v) => [v.id, v]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const visible = logs
      .filter((l) => {
        const v = vehMap.get(l.vehicleId);
        return v ? canAccessCategory(req.currentUser, v.categoryId) : false;
      })
      .map((l) => {
        const v = vehMap.get(l.vehicleId)!;
        const p = userMap.get(l.performedByUserId);
        const a = l.approvedByUserId ? userMap.get(l.approvedByUserId) : null;
        return {
          ...l,
          vehiclePrefix: v.prefix,
          vehicleModel: `${v.brand} ${v.model}`,
          performedByName: p ? formatActorLabel(p) : 'Usuário',
          approvedByName: a ? formatActorLabel(a) : null,
        };
      });

    res.json(visible);
  } catch (err) {
    console.error('GET /api/maintenance/logs error:', err);
    res.status(500).json({ error: 'Erro ao listar histórico de manutenções.' });
  }
});

// ==================== USERS & RBAC ====================
apiRouter.get('/users', async (req: AuthRequest, res: Response) => {
  try {
    const list = await db.select().from(users).orderBy(users.fullName);
    if (hasPermission(req.currentUser, 'manageUsers')) {
      return res.json(list.map(sanitizeUser));
    }
    // Non-admins only receive safe roster identifiers for sponsor/responsible dropdowns
    res.json(
      list
        .filter((u) => u.isActive)
        .map((u) => ({
          id: u.id,
          fullName: u.fullName,
          warName: u.warName,
          rank: u.rank,
          role: u.role,
          isActive: u.isActive,
        }))
    );
  } catch (err) {
    console.error('GET /api/users error:', err);
    res.status(500).json({ error: 'Erro ao listar usuários.' });
  }
});

const permissionsSchema = z.object({
  viewVehicles: z.boolean(),
  viewDossiers: z.boolean(),
  requestChanges: z.boolean(),
  recordFuel: z.boolean(),
  recordMaintenance: z.boolean(),
  approveRequests: z.boolean(),
  manageUsers: z.boolean(),
  manageVehicles: z.boolean(),
  accessReports: z.boolean(),
  manageSettings: z.boolean(),
  allowedCategoryIds: z.array(z.number().int().positive()).nullable(),
});

apiRouter.post(
  '/users',
  requirePermission('manageUsers'),
  async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        username: z
          .string()
          .min(3)
          .max(40)
          .regex(/^[a-zA-Z0-9._-]+$/, 'Use apenas letras, números, ponto, traço ou sublinhado no usuário.')
          .optional()
          .nullable()
          .or(z.literal('')),
        email: z.string().email().optional().nullable().or(z.literal('')),
        password: z.string().min(6).max(128).optional().nullable().or(z.literal('')),
        fullName: z.string().min(2).max(120),
        warName: z.string().max(60).optional().nullable(),
        rank: z.string().max(40).optional().nullable(),
        role: z.enum(['chefe', 'adjunto', 'padrinho', 'usuario']),
        permissions: permissionsSchema.optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        const msg = parsed.error.issues[0]?.message || 'Verifique usuário/e-mail, nome completo e perfil.';
        return res.status(400).json({ error: msg });
      }
      const d = parsed.data;
      const username = d.username?.trim() ? normalizeUsername(d.username) : null;
      const rawEmail = d.email?.trim() ? d.email.trim().toLowerCase() : null;

      if (!username && !rawEmail) {
        return res.status(400).json({ error: 'Informe um nome de usuário ou um e-mail.' });
      }
      const email = rawEmail || `${username}@pmt.local`;

      if (username) {
        const dupUser = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.username, username))
          .limit(1);
        if (dupUser.length > 0) {
          return res.status(409).json({ error: 'Já existe um usuário cadastrado com este login.' });
        }
      }

      const dupEmail = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
      if (dupEmail.length > 0) {
        return res.status(409).json({ error: 'Já existe um usuário cadastrado com este e-mail.' });
      }

      const passwordHash = d.password?.trim() ? hashPassword(d.password) : null;

      const [created] = await db
        .insert(users)
        .values({
          username,
          email,
          passwordHash,
          fullName: d.fullName.trim(),
          warName: d.warName?.trim() || null,
          rank: d.rank?.trim() || null,
          role: d.role,
          isActive: true,
          permissions: d.permissions || DEFAULT_PERMISSIONS_BY_ROLE[d.role as UserRole],
          notificationPrefs: DEFAULT_NOTIFICATION_PREFS,
        })
        .returning();

      await writeAuditLog({
        entityType: 'user',
        entityId: created.id,
        action: 'create_user',
        actor: req.currentUser!,
        newData: {
          username: created.username,
          email: created.email,
          role: created.role,
          hasPassword: Boolean(passwordHash),
          permissions: created.permissions,
        },
      });

      res.status(201).json(sanitizeUser(created));
    } catch (err) {
      console.error('POST /api/users error:', err);
      res.status(500).json({ error: 'Erro ao cadastrar usuário.' });
    }
  }
);

apiRouter.patch(
  '/users/:id',
  requirePermission('manageUsers'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

      const [existing] = await db.select().from(users).where(eq(users.id, id));
      if (!existing) return res.status(404).json({ error: 'Usuário não encontrado.' });

      const schema = z.object({
        username: z
          .string()
          .min(3)
          .max(40)
          .regex(/^[a-zA-Z0-9._-]+$/, 'Use apenas letras, números, ponto, traço ou sublinhado no usuário.')
          .optional()
          .nullable()
          .or(z.literal('')),
        password: z.string().min(6).max(128).optional().nullable().or(z.literal('')),
        fullName: z.string().min(2).max(120).optional(),
        warName: z.string().max(60).optional().nullable(),
        rank: z.string().max(40).optional().nullable(),
        role: z.enum(['chefe', 'adjunto', 'padrinho', 'usuario']).optional(),
        isActive: z.boolean().optional(),
        permissions: permissionsSchema.optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        const msg = parsed.error.issues[0]?.message || 'Dados inválidos.';
        return res.status(400).json({ error: msg });
      }

      const d = parsed.data;
      if (id === req.currentUser!.id && d.isActive === false) {
        return res.status(400).json({ error: 'Você não pode desativar sua própria conta.' });
      }

      let nextUsername = existing.username;
      if (d.username !== undefined) {
        const normalized = d.username?.trim() ? normalizeUsername(d.username) : null;
        if (normalized && normalized !== existing.username) {
          const dupUser = await db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.username, normalized))
            .limit(1);
          if (dupUser.length > 0 && dupUser[0].id !== id) {
            return res.status(409).json({ error: 'Já existe outro usuário com este login.' });
          }
        }
        nextUsername = normalized;
      }

      const nextPasswordHash = d.password?.trim() ? hashPassword(d.password) : existing.passwordHash;

      const [updated] = await db
        .update(users)
        .set({
          username: nextUsername,
          passwordHash: nextPasswordHash,
          fullName: d.fullName?.trim() ?? existing.fullName,
          warName: d.warName !== undefined ? d.warName?.trim() || null : existing.warName,
          rank: d.rank !== undefined ? d.rank?.trim() || null : existing.rank,
          role: d.role ?? existing.role,
          isActive: d.isActive ?? existing.isActive,
          permissions: d.permissions ?? existing.permissions,
          updatedAt: new Date(),
        })
        .where(eq(users.id, id))
        .returning();

      await writeAuditLog({
        entityType: 'user',
        entityId: id,
        action: 'update_user',
        actor: req.currentUser!,
        previousData: {
          username: existing.username,
          role: existing.role,
          isActive: existing.isActive,
          permissions: existing.permissions,
        },
        newData: {
          username: updated.username,
          role: updated.role,
          isActive: updated.isActive,
          passwordUpdated: Boolean(d.password?.trim()),
          permissions: updated.permissions,
        },
      });

      res.json(sanitizeUser(updated));
    } catch (err) {
      console.error('PATCH /api/users/:id error:', err);
      res.status(500).json({ error: 'Erro ao atualizar usuário.' });
    }
  }
);

// ==================== NOTIFICATIONS & PUSH ====================
apiRouter.get('/notifications', async (req: AuthRequest, res: Response) => {
  try {
    const list = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.currentUser!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(80);
    res.json(list);
  } catch (err) {
    console.error('GET /api/notifications error:', err);
    res.status(500).json({ error: 'Erro ao listar notificações.' });
  }
});

apiRouter.post('/notifications/read-all', async (req: AuthRequest, res: Response) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, req.currentUser!.id));
    res.json({ ok: true });
  } catch (err) {
    console.error('POST /api/notifications/read-all error:', err);
    res.status(500).json({ error: 'Erro ao marcar notificações.' });
  }
});

apiRouter.patch('/notifications/:id/read', async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.currentUser!.id)));
    res.json({ ok: true });
  } catch (err) {
    console.error('PATCH /api/notifications/:id/read error:', err);
    res.status(500).json({ error: 'Erro ao marcar notificação.' });
  }
});

apiRouter.post('/push/subscribe', async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      endpoint: z.string().url(),
      keys: z.object({
        p256dh: z.string().min(10),
        auth: z.string().min(10),
      }),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Inscrição push inválida.' });

    const [sub] = await db
      .insert(pushSubscriptions)
      .values({
        userId: req.currentUser!.id,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        userAgent: req.headers['user-agent']?.slice(0, 240) || null,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: {
          userId: req.currentUser!.id,
          p256dh: parsed.data.keys.p256dh,
          auth: parsed.data.keys.auth,
          isActive: true,
        },
      })
      .returning();

    // Enable push preference automatically
    await db
      .update(users)
      .set({
        notificationPrefs: {
          ...DEFAULT_NOTIFICATION_PREFS,
          ...req.currentUser!.notificationPrefs,
          pushEnabled: true,
        },
      })
      .where(eq(users.id, req.currentUser!.id));

    res.status(201).json({ ok: true, id: sub.id });
  } catch (err) {
    console.error('POST /api/push/subscribe error:', err);
    res.status(500).json({ error: 'Erro ao salvar inscrição push.' });
  }
});

apiRouter.post('/push/unsubscribe', async (req: AuthRequest, res: Response) => {
  try {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
    if (endpoint) {
      await db
        .update(pushSubscriptions)
        .set({ isActive: false })
        .where(
          and(
            eq(pushSubscriptions.endpoint, endpoint),
            eq(pushSubscriptions.userId, req.currentUser!.id)
          )
        );
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('POST /api/push/unsubscribe error:', err);
    res.status(500).json({ error: 'Erro ao cancelar inscrição push.' });
  }
});

// ==================== REPORTS & AUDIT ====================
apiRouter.get(
  '/reports/data',
  requirePermission('accessReports'),
  async (req: AuthRequest, res: Response) => {
    try {
      const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
      const vehicleId = req.query.vehicleId ? Number(req.query.vehicleId) : null;
      const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : null;
      const responsibleId = req.query.responsibleId ? Number(req.query.responsibleId) : null;
      const from = typeof req.query.from === 'string' && req.query.from ? req.query.from : null;
      const to = typeof req.query.to === 'string' && req.query.to ? req.query.to : null;

      const [allVehicles, allCats, allStatuses, allUsers, allFuels, allPlans, allMLogs] =
        await Promise.all([
          db.select().from(vehicles).orderBy(vehicles.prefix),
          db.select().from(vehicleCategories),
          db.select().from(vehicleStatuses),
          db.select().from(users),
          db.select().from(fuelLogs).orderBy(desc(fuelLogs.fueledAt)),
          db.select().from(maintenancePlans),
          db.select().from(maintenanceLogs).orderBy(desc(maintenanceLogs.serviceDate)),
        ]);

      const catMap = new Map(allCats.map((c) => [c.id, c]));
      const stMap = new Map(allStatuses.map((s) => [s.slug, s]));
      const userMap = new Map(allUsers.map((u) => [u.id, u]));

      const filteredVehicles = allVehicles.filter((v) => {
        if (!canAccessCategory(req.currentUser, v.categoryId)) return false;
        if (categoryId && v.categoryId !== categoryId) return false;
        if (vehicleId && v.id !== vehicleId) return false;
        if (status && v.statusSlug !== status) return false;
        if (responsibleId && v.sponsorUserId !== responsibleId) return false;
        return true;
      });

      const vIds = new Set(filteredVehicles.map((v) => v.id));

      const filteredFuel = allFuels.filter((f) => {
        if (!vIds.has(f.vehicleId)) return false;
        const iso = new Date(f.fueledAt).toISOString().slice(0, 10);
        if (from && iso < from) return false;
        if (to && iso > to) return false;
        return true;
      });

      const filteredMaintenanceLogs = allMLogs.filter((m) => {
        if (!vIds.has(m.vehicleId)) return false;
        if (from && m.serviceDate < from) return false;
        if (to && m.serviceDate > to) return false;
        return true;
      });

      const vehMap = new Map(filteredVehicles.map((v) => [v.id, v]));

      const filteredPlans = allPlans
        .filter((p) => (p.vehicleId ? vIds.has(p.vehicleId) : true))
        .map((p) => {
          const v = p.vehicleId ? vehMap.get(p.vehicleId) : null;
          const state = computeMaintenancePlanState(p, v ? v.currentKm : null);
          return {
            id: p.id,
            name: p.name,
            vehiclePrefix: v?.prefix || (p.categoryId ? catMap.get(p.categoryId)?.name : 'Geral'),
            nextDueDate: p.nextDueDate,
            nextDueKm: p.nextDueKm,
            computedStatus: state.computedStatus,
            responsibleName: p.responsibleUserId && userMap.get(p.responsibleUserId)
              ? formatActorLabel(userMap.get(p.responsibleUserId)!)
              : '—',
          };
        });

      res.json({
        generatedAt: new Date().toISOString(),
        vehicles: filteredVehicles.map((v) => ({
          id: v.id,
          prefix: v.prefix,
          category: catMap.get(v.categoryId)?.name || '',
          brandModel: `${v.brand} ${v.model}`,
          year: v.year,
          plate: v.plate || '—',
          assetNumber: v.assetNumber || '—',
          currentKm: v.currentKm,
          status: stMap.get(v.statusSlug)?.label || v.statusSlug,
          sponsor:
            v.sponsorUserId && userMap.get(v.sponsorUserId)
              ? formatActorLabel(userMap.get(v.sponsorUserId)!)
              : 'Não atribuído',
          isDemo: v.isDemo,
        })),
        fuel: filteredFuel.map((f) => {
          const v = vehMap.get(f.vehicleId);
          const u = userMap.get(f.recordedByUserId);
          return {
            id: f.id,
            date: new Date(f.fueledAt).toISOString().slice(0, 10),
            vehiclePrefix: v?.prefix || '',
            odometerKm: f.odometerKm,
            liters: Number(f.liters),
            totalValue: Number(f.totalValue),
            kmPerL: f.calculatedKmPerL ? Number(f.calculatedKmPerL) : null,
            station: f.station,
            recordedBy: u ? formatActorLabel(u) : 'Usuário',
            anomalyNote: f.anomalyNote || '',
          };
        }),
        maintenancePlans: filteredPlans,
        maintenanceLogs: filteredMaintenanceLogs.map((m) => {
          const v = vehMap.get(m.vehicleId);
          const u = userMap.get(m.performedByUserId);
          return {
            id: m.id,
            date: m.serviceDate,
            vehiclePrefix: v?.prefix || '',
            serviceName: m.serviceName,
            serviceKm: m.serviceKm,
            cost: m.cost ? Number(m.cost) : 0,
            performedBy: u ? formatActorLabel(u) : 'Usuário',
            notes: m.notes || '',
          };
        }),
      });
    } catch (err) {
      console.error('GET /api/reports/data error:', err);
      res.status(500).json({ error: 'Erro ao consolidar relatório.' });
    }
  }
);

apiRouter.get('/audit', async (req: AuthRequest, res: Response) => {
  try {
    if (
      !hasPermission(req.currentUser, 'accessReports') &&
      !hasPermission(req.currentUser, 'manageSettings') &&
      !hasPermission(req.currentUser, 'manageUsers')
    ) {
      return res.status(403).json({ error: 'Sem permissão para consultar auditoria.' });
    }

    const list = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(200);
    res.json(list);
  } catch (err) {
    console.error('GET /api/audit error:', err);
    res.status(500).json({ error: 'Erro ao consultar registros de auditoria.' });
  }
});

// ==================== SPREADSHEET IMPORT ====================
apiRouter.post(
  '/import/vehicles',
  requirePermission('manageVehicles'),
  async (req: AuthRequest, res: Response) => {
    try {
      const rowSchema = z.object({
        prefix: z.string().min(2).max(40),
        categoryId: z.number().int().positive(),
        brand: z.string().min(1).max(80),
        model: z.string().min(1).max(100),
        year: z.number().int().min(1950).max(2040).optional().nullable(),
        plate: z.string().max(20).optional().nullable(),
        assetNumber: z.string().max(40).optional().nullable(),
        currentKm: z.number().int().min(0).default(0),
        statusSlug: z.string().default('disponivel'),
        notes: z.string().max(1000).optional().nullable(),
      });
      const schema = z.object({
        rows: z.array(rowSchema).min(1).max(500),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Existem registros com campos inválidos na prévia.' });
      }

      const existingPrefixes = new Set(
        (await db.select({ prefix: vehicles.prefix }).from(vehicles)).map((v) =>
          v.prefix.toUpperCase()
        )
      );

      const imported = [];
      const skipped: { prefix: string; reason: string }[] = [];

      for (const row of parsed.data.rows) {
        const pfx = row.prefix.trim().toUpperCase();
        if (existingPrefixes.has(pfx)) {
          skipped.push({ prefix: pfx, reason: 'Prefixo já cadastrado no sistema.' });
          continue;
        }
        existingPrefixes.add(pfx);

        const [created] = await db
          .insert(vehicles)
          .values({
            prefix: pfx,
            categoryId: row.categoryId,
            brand: row.brand.trim(),
            model: row.model.trim(),
            year: row.year ?? null,
            plate: row.plate?.trim() || null,
            assetNumber: row.assetNumber?.trim() || null,
            currentKm: row.currentKm,
            statusSlug: row.statusSlug || 'disponivel',
            notes: row.notes?.trim() || null,
            isDemo: false,
            createdByUserId: req.currentUser!.id,
          })
          .returning();

        await db.insert(odometerLogs).values({
          vehicleId: created.id,
          previousKm: 0,
          newKm: created.currentKm,
          recordedByUserId: req.currentUser!.id,
          approvedByUserId: req.currentUser!.id,
          notes: 'Importação em lote via planilha.',
        });

        await db.insert(statusHistory).values({
          vehicleId: created.id,
          previousStatus: created.statusSlug,
          newStatus: created.statusSlug,
          changedByUserId: req.currentUser!.id,
          justification: 'Cadastro inicial via importação de planilha.',
        });

        imported.push(created);
      }

      await writeAuditLog({
        entityType: 'import',
        action: 'import_vehicles_spreadsheet',
        actor: req.currentUser!,
        newData: { importedCount: imported.length, skippedCount: skipped.length },
      });

      res.status(201).json({
        importedCount: imported.length,
        skippedCount: skipped.length,
        skipped,
      });
    } catch (err) {
      console.error('POST /api/import/vehicles error:', err);
      res.status(500).json({ error: 'Erro ao importar viaturas.' });
    }
  }
);

// ==================== BACKUP & DEMO CONTROLS ====================
apiRouter.get(
  '/backup/export',
  requirePermission('manageSettings'),
  async (req: AuthRequest, res: Response) => {
    try {
      const [
        allCategories,
        allStatuses,
        allUsers,
        allVehicles,
        allDocs,
        allOdom,
        allFuel,
        allPlans,
        allMLogs,
        allStatusHist,
        allReqs,
        allAudit,
      ] = await Promise.all([
        db.select().from(vehicleCategories),
        db.select().from(vehicleStatuses),
        db.select().from(users),
        db.select().from(vehicles),
        db.select().from(vehicleDocuments),
        db.select().from(odometerLogs),
        db.select().from(fuelLogs),
        db.select().from(maintenancePlans),
        db.select().from(maintenanceLogs),
        db.select().from(statusHistory),
        db.select().from(changeRequests),
        db.select().from(auditLogs),
      ]);

      await writeAuditLog({
        entityType: 'backup',
        action: 'export_full_backup',
        actor: req.currentUser!,
        newData: { vehicles: allVehicles.length, users: allUsers.length },
      });

      res.json({
        exportedAt: new Date().toISOString(),
        system: 'SIGA-PMT',
        tables: {
          vehicleCategories: allCategories,
          vehicleStatuses: allStatuses,
          users: allUsers.map(sanitizeUser),
          vehicles: allVehicles,
          vehicleDocuments: allDocs,
          odometerLogs: allOdom,
          fuelLogs: allFuel,
          maintenancePlans: allPlans,
          maintenanceLogs: allMLogs,
          statusHistory: allStatusHist,
          changeRequests: allReqs,
          auditLogs: allAudit,
        },
      });
    } catch (err) {
      console.error('GET /api/backup/export error:', err);
      res.status(500).json({ error: 'Erro ao gerar backup do banco de dados.' });
    }
  }
);

apiRouter.post(
  '/demo/seed',
  requirePermission('manageSettings'),
  async (req: AuthRequest, res: Response) => {
    try {
      const result = await seedDemoFleet(req.currentUser!);
      res.json(result);
    } catch (err) {
      console.error('POST /api/demo/seed error:', err);
      res.status(500).json({ error: 'Erro ao carregar dados demonstrativos.' });
    }
  }
);

apiRouter.delete(
  '/demo/clear',
  requirePermission('manageSettings'),
  async (req: AuthRequest, res: Response) => {
    try {
      const result = await clearDemoFleet(req.currentUser!);
      res.json(result);
    } catch (err) {
      console.error('DELETE /api/demo/clear error:', err);
      res.status(500).json({ error: 'Erro ao remover dados demonstrativos.' });
    }
  }
);
