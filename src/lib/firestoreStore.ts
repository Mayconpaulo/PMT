import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
  setFirestoreOperatorContext,
} from './firebase';
import {
  AppUser,
  DEFAULT_NOTIFICATION_PREFS,
  DEFAULT_PERMISSIONS_BY_ROLE,
  MaintenancePlanView,
  UserPermissions,
  UserRole,
  VehicleCategory,
  VehicleRecord,
  VehicleStatusConfig,
} from '../types/fleet';

// ==================== INTERNAL RECORD TYPES ====================
interface AuthCredentialDoc {
  username: string;
  userId: number;
  passwordHash: string | null;
  isActive: boolean;
  updatedAt: string;
}

interface VehicleDocRow {
  id: number;
  vehicleId: number;
  title: string;
  docType: string;
  fileUrl: string;
  fileName: string;
  uploadedById: number | null;
  uploadedByName: string | null;
  notes: string | null;
  createdAt: string;
}

interface OdometerLogRow {
  id: number;
  vehicleId: number;
  previousKm: number;
  newKm: number;
  isCorrection: boolean;
  isInconsistent: boolean;
  recordedById: number | null;
  recordedByName: string;
  approvedById: number | null;
  approvedByName: string | null;
  notes: string | null;
  attachmentUrl: string | null;
  recordedAt: string;
  isDemo: boolean;
}

interface FuelLogRow {
  id: number;
  vehicleId: number;
  fueledAt: string;
  odometerKm: number;
  liters: string;
  totalValue: string;
  station: string;
  recordedById: number | null;
  recordedByName: string;
  calculatedKmPerL: string | null;
  anomalyNote: string | null;
  notes: string | null;
  attachmentUrl: string | null;
  isDemo: boolean;
  createdAt: string;
}

interface MaintenancePlanRow {
  id: number;
  name: string;
  description: string | null;
  vehicleId: number | null;
  categoryId: number | null;
  intervalMonths: number | null;
  intervalDays: number | null;
  intervalKm: number | null;
  alertLeadDays: number;
  alertLeadKm: number;
  lastExecutionDate: string | null;
  lastExecutionKm: number | null;
  nextDueDate: string | null;
  nextDueKm: number | null;
  responsibleUserId: number | null;
  statusOverride: string | null;
  isActive: boolean;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

interface MaintenanceLogRow {
  id: number;
  planId: number | null;
  vehicleId: number;
  serviceName: string;
  serviceDate: string;
  serviceKm: number;
  cost: string | null;
  performedById: number | null;
  performedByName: string;
  approvedById: number | null;
  approvedByName: string | null;
  notes: string | null;
  attachmentUrl: string | null;
  isDemo: boolean;
  createdAt: string;
}

interface StatusHistoryRow {
  id: number;
  vehicleId: number;
  previousSlug: string;
  newSlug: string;
  previousLabel: string;
  newLabel: string;
  changedById: number | null;
  changedByName: string;
  justification: string;
  createdAt: string;
  isDemo: boolean;
}

interface ChangeRequestRow {
  id: number;
  vehicleId: number;
  requestType: 'odometer' | 'status' | 'oil_change' | 'maintenance' | 'vehicle_data' | 'fuel';
  fieldName: string | null;
  currentValue: Record<string, unknown> | null;
  proposedValue: Record<string, unknown>;
  justification: string;
  attachmentUrl: string | null;
  status: 'pendente' | 'aprovada' | 'rejeitada' | 'correcao_solicitada';
  requestedById: number | null;
  requestedByName: string;
  reviewedById: number | null;
  reviewedByName: string | null;
  decisionJustification: string | null;
  offlineClientId: string | null;
  requestedAt: string;
  reviewedAt: string | null;
  isDemo: boolean;
}

interface AuditLogRow {
  id: number;
  entityType: string;
  entityId: string | null;
  action: string;
  actorId: number | null;
  actorLabel: string;
  justification: string | null;
  previousData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  createdAt: string;
  isDemo: boolean;
}

interface NotificationRow {
  id: number;
  userId: number;
  type: string;
  title: string;
  message: string;
  linkPath: string | null;
  dedupeKey: string | null;
  isRead: boolean;
  createdAt: string;
}

// ==================== SESSION (IN-MEMORY ONLY) ====================
let activeSessionUserId: number | null = null;
let defaultsReadyPromise: Promise<void> | null = null;

export function getActiveSessionUserId(): number | null {
  return activeSessionUserId;
}

export function clearFirestoreSession() {
  activeSessionUserId = null;
  setFirestoreOperatorContext(null);
}

// ==================== WEB CRYPTO PBKDF2-SHA256 ====================
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function hashPasswordBrowser(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  const derivedHex = bytesToHex(new Uint8Array(derivedBits));
  return `pbkdf2$${bytesToHex(salt)}$${derivedHex}`;
}

async function verifyPasswordBrowser(
  password: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  if (!storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2') return false;
  const [, saltHex, expectedHex] = parts;
  if (!saltHex || !expectedHex || saltHex.length % 2 !== 0 || expectedHex.length % 2 !== 0) {
    return false;
  }
  try {
    const salt = hexToBytes(saltHex);
    const expected = hexToBytes(expectedHex);
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: salt as BufferSource,
        iterations: 100000,
        hash: 'SHA-256',
      },
      keyMaterial,
      expected.length * 8
    );
    const actual = new Uint8Array(derivedBits);
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i++) {
      diff |= actual[i] ^ expected[i];
    }
    return diff === 0;
  } catch {
    return false;
  }
}

// ==================== HELPERS ====================
function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '');
}

function generateNumericId(): number {
  const ts = Date.now() % 1_000_000_000;
  const rnd = Math.floor(Math.random() * 900) + 100;
  return ts * 1000 + rnd;
}

function nowIso(): string {
  return new Date().toISOString();
}

function formatActorLabel(user: AppUser): string {
  const prefix = user.rank ? `${user.rank} ` : '';
  return `${prefix}${user.warName || user.fullName}`.trim();
}

function hasPermission(
  user: AppUser | null | undefined,
  perm: keyof Omit<UserPermissions, 'allowedCategoryIds'>
): boolean {
  if (!user || !user.isActive) return false;
  if (user.role === 'chefe') return true;
  return Boolean(user.permissions?.[perm]);
}

function canAccessCategory(user: AppUser | null | undefined, categoryId: number): boolean {
  if (!user || !user.isActive) return false;
  if (user.role === 'chefe') return true;
  const allowed = user.permissions?.allowedCategoryIds;
  if (allowed === null || allowed === undefined) return true;
  return allowed.includes(categoryId);
}

function calculateNextDueDate(
  baseDateStr: string | null | undefined,
  intervalMonths: number | null | undefined,
  intervalDays: number | null | undefined
): string | null {
  if (!baseDateStr) return null;
  if (!intervalMonths && !intervalDays) return null;
  const d = new Date(`${baseDateStr.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  if (intervalMonths) d.setUTCMonth(d.getUTCMonth() + intervalMonths);
  if (intervalDays) d.setUTCDate(d.getUTCDate() + intervalDays);
  return d.toISOString().slice(0, 10);
}

function calculateNextDueKm(
  baseKm: number | null | undefined,
  intervalKm: number | null | undefined
): number | null {
  if (baseKm === null || baseKm === undefined || !intervalKm) return null;
  return baseKm + intervalKm;
}

function computeMaintenancePlanState(
  plan: MaintenancePlanRow,
  vehicleCurrentKm: number | null
): {
  computedStatus: MaintenancePlanView['computedStatus'];
  daysRemaining: number | null;
  kmRemaining: number | null;
} {
  let daysRemaining: number | null = null;
  let kmRemaining: number | null = null;

  if (plan.nextDueDate) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const due = new Date(`${plan.nextDueDate.slice(0, 10)}T00:00:00Z`);
    if (!Number.isNaN(due.getTime())) {
      daysRemaining = Math.ceil((due.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
    }
  }
  if (plan.nextDueKm !== null && vehicleCurrentKm !== null) {
    kmRemaining = plan.nextDueKm - vehicleCurrentKm;
  }

  if (plan.statusOverride === 'aguardando_aprovacao' || plan.statusOverride === 'aguardando_execucao') {
    return {
      computedStatus: plan.statusOverride,
      daysRemaining,
      kmRemaining,
    };
  }

  const overdueByDate = daysRemaining !== null && daysRemaining < 0;
  const overdueByKm = kmRemaining !== null && kmRemaining <= 0;
  if (overdueByDate || overdueByKm) {
    return { computedStatus: 'vencida', daysRemaining, kmRemaining };
  }

  const dueSoonByDate = daysRemaining !== null && daysRemaining <= (plan.alertLeadDays ?? 15);
  const dueSoonByKm = kmRemaining !== null && kmRemaining <= (plan.alertLeadKm ?? 500);
  if (dueSoonByDate || dueSoonByKm) {
    return { computedStatus: 'proxima_vencimento', daysRemaining, kmRemaining };
  }

  return { computedStatus: 'em_dia', daysRemaining, kmRemaining };
}

// ==================== FIRESTORE WRAPPERS ====================
async function listCollection<T>(colName: string): Promise<T[]> {
  try {
    const snap = await getDocs(query(collection(db, colName), limit(500)));
    return snap.docs.map((d) => d.data() as T);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
  }
}

async function getDocById<T>(colName: string, docId: string): Promise<T | null> {
  try {
    const snap = await getDoc(doc(db, colName, docId));
    return snap.exists() ? (snap.data() as T) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${colName}/${docId}`);
  }
}

async function createDocById<T extends object>(colName: string, docId: string, data: T): Promise<void> {
  try {
    await setDoc(doc(db, colName, docId), data);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `${colName}/${docId}`);
  }
}

async function patchDocById(
  colName: string,
  docId: string,
  patch: Record<string, unknown>
): Promise<void> {
  try {
    await updateDoc(doc(db, colName, docId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${colName}/${docId}`);
  }
}

async function removeDocById(colName: string, docId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, colName, docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${colName}/${docId}`);
  }
}

async function writeAudit(params: {
  entityType: string;
  entityId?: string | number | null;
  action: string;
  actor: AppUser;
  justification?: string | null;
  previousData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
  isDemo?: boolean;
}) {
  const id = generateNumericId();
  const row: AuditLogRow = {
    id,
    entityType: params.entityType.slice(0, 60),
    entityId: params.entityId !== undefined && params.entityId !== null ? String(params.entityId).slice(0, 60) : null,
    action: params.action.slice(0, 80),
    actorId: params.actor.id,
    actorLabel: formatActorLabel(params.actor).slice(0, 160),
    justification: params.justification ? params.justification.slice(0, 1000) : null,
    previousData: params.previousData ?? null,
    newData: params.newData ?? null,
    createdAt: nowIso(),
    isDemo: Boolean(params.isDemo),
  };
  await createDocById('pmt_audit_logs', String(id), row);
}

async function notifyUsers(params: {
  userIds: number[];
  type: string;
  title: string;
  message: string;
  linkPath?: string | null;
  dedupeKey?: string | null;
}) {
  const uniqueIds = Array.from(new Set(params.userIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (uniqueIds.length === 0) return;

  let existingNotifs: NotificationRow[] = [];
  if (params.dedupeKey) {
    existingNotifs = await listCollection<NotificationRow>('pmt_notifications');
  }

  for (const uid of uniqueIds) {
    if (
      params.dedupeKey &&
      existingNotifs.some((n) => n.userId === uid && n.dedupeKey === params.dedupeKey)
    ) {
      continue;
    }
    const id = generateNumericId();
    const row: NotificationRow = {
      id,
      userId: uid,
      type: params.type.slice(0, 60),
      title: params.title.slice(0, 180),
      message: params.message.slice(0, 600),
      linkPath: params.linkPath ? params.linkPath.slice(0, 120) : null,
      dedupeKey: params.dedupeKey ? params.dedupeKey.slice(0, 140) : null,
      isRead: false,
      createdAt: nowIso(),
    };
    await createDocById('pmt_notifications', String(id), row);
  }
}

// ==================== SYSTEM DEFAULTS BOOTSTRAP ====================
export async function ensureFirestoreDefaults(): Promise<void> {
  if (defaultsReadyPromise) return defaultsReadyPromise;

  defaultsReadyPromise = (async () => {
    const now = nowIso();

    // 1. Default Chefe account (username: chefe, passwordHash: null -> set on first login)
    const chefeAuth = await getDocById<AuthCredentialDoc>('pmt_auth', 'chefe');
    if (!chefeAuth) {
      const existingChefeUser = await getDocById<AppUser>('pmt_users', '1');
      if (!existingChefeUser) {
        const chefeUser: AppUser = {
          id: 1,
          uid: null,
          username: 'chefe',
          email: 'chefe@pmt.local',
          hasPassword: false,
          fullName: 'Chefe do PMT',
          warName: 'Chefe',
          rank: 'Chefe PMT',
          role: 'chefe',
          isActive: true,
          permissions: { ...DEFAULT_PERMISSIONS_BY_ROLE.chefe },
          notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
          createdAt: now,
          updatedAt: now,
        };
        await createDocById('pmt_users', '1', chefeUser);
      }
      const authDoc: AuthCredentialDoc = {
        username: 'chefe',
        userId: 1,
        passwordHash: null,
        isActive: true,
        updatedAt: now,
      };
      await createDocById('pmt_auth', 'chefe', authDoc);
    }

    // 2. Default 5 Vehicle Categories (preserving transparent PNGs + Blindados)
    const existingCats = await listCollection<VehicleCategory>('pmt_categories');
    const blindadosCategory: VehicleCategory = {
      id: 5,
      slug: 'blindados',
      name: 'Blindados',
      description: 'Viaturas blindadas de transporte de pessoal e emprego tático (VBTP-MR).',
      imageUrl: '/images/cat-blindado.png',
      model3dUrl: null,
      model3dPreset: 'blindado',
      fieldConfig: {
        requirePlate: false,
        requireAssetNumber: true,
        showPlate: true,
        showAssetNumber: true,
        defaultFuelType: 'Diesel S10',
      },
      displayOrder: 5,
      isSystem: true,
    };

    if (existingCats.length === 0) {
      const defaultCats: VehicleCategory[] = [
        {
          id: 1,
          slug: '5-ton',
          name: '5 Ton.',
          description: 'Viaturas táticas de transporte pesado de 5 toneladas.',
          imageUrl: '/images/cat-5ton.png',
          model3dUrl: null,
          model3dPreset: '5ton',
          fieldConfig: {
            requirePlate: false,
            requireAssetNumber: true,
            showPlate: true,
            showAssetNumber: true,
            defaultFuelType: 'Diesel S10',
          },
          displayOrder: 1,
          isSystem: true,
        },
        {
          id: 2,
          slug: 'marrua',
          name: 'Marruá',
          description: 'Viaturas operacionais 4x4 leves de transporte tático.',
          imageUrl: '/images/cat-marrua.png',
          model3dUrl: null,
          model3dPreset: 'marrua',
          fieldConfig: {
            requirePlate: false,
            requireAssetNumber: true,
            showPlate: true,
            showAssetNumber: true,
            defaultFuelType: 'Diesel S10',
          },
          displayOrder: 2,
          isSystem: true,
        },
        {
          id: 3,
          slug: 'veiculos-civis',
          name: 'Veículos Civis',
          description: 'Viaturas administrativas e de apoio operacional.',
          imageUrl: '/images/cat-civil.png',
          model3dUrl: null,
          model3dPreset: 'civil',
          fieldConfig: {
            requirePlate: true,
            requireAssetNumber: false,
            showPlate: true,
            showAssetNumber: true,
            defaultFuelType: 'Flex / Gasolina',
          },
          displayOrder: 3,
          isSystem: true,
        },
        {
          id: 4,
          slug: 'apoio-manutencao',
          name: 'Apoio e Manutenção',
          description: 'Viaturas oficina, socorro e apoio logístico do PMT.',
          imageUrl: '/images/cat-apoio.png',
          model3dUrl: null,
          model3dPreset: 'apoio',
          fieldConfig: {
            requirePlate: false,
            requireAssetNumber: true,
            showPlate: true,
            showAssetNumber: true,
            defaultFuelType: 'Diesel S10',
          },
          displayOrder: 4,
          isSystem: true,
        },
        blindadosCategory,
      ];
      await Promise.all(defaultCats.map((c) => createDocById('pmt_categories', String(c.id), c)));
    } else if (!existingCats.some((c) => c.slug === 'blindados')) {
      const nextId = Math.max(5, ...existingCats.map((c) => c.id + 1));
      const nextOrder = Math.max(5, ...existingCats.map((c) => c.displayOrder + 1));
      await createDocById('pmt_categories', String(nextId), {
        ...blindadosCategory,
        id: nextId,
        displayOrder: nextOrder,
      });
    }

    // 3. Default 5 Operational Statuses
    const existingStatuses = await listCollection<VehicleStatusConfig>('pmt_statuses');
    if (existingStatuses.length === 0) {
      const defaultStatuses: VehicleStatusConfig[] = [
        {
          id: 1,
          slug: 'disponivel',
          label: 'Disponível',
          groupType: 'available',
          colorToken: 'emerald',
          displayOrder: 1,
          isActive: true,
        },
        {
          id: 2,
          slug: 'em_manutencao',
          label: 'Em manutenção',
          groupType: 'maintenance',
          colorToken: 'amber',
          displayOrder: 2,
          isActive: true,
        },
        {
          id: 3,
          slug: 'aguardando_pecas',
          label: 'Aguardando peças',
          groupType: 'maintenance',
          colorToken: 'amber',
          displayOrder: 3,
          isActive: true,
        },
        {
          id: 4,
          slug: 'em_avaliacao',
          label: 'Em avaliação',
          groupType: 'maintenance',
          colorToken: 'sky',
          displayOrder: 4,
          isActive: true,
        },
        {
          id: 5,
          slug: 'indisponivel',
          label: 'Indisponível',
          groupType: 'unavailable',
          colorToken: 'red',
          displayOrder: 5,
          isActive: true,
        },
      ];
      await Promise.all(defaultStatuses.map((s) => createDocById('pmt_statuses', String(s.id), s)));
    }
  })().catch((err) => {
    defaultsReadyPromise = null;
    throw err;
  });

  return defaultsReadyPromise;
}

// ==================== AUTH ACTIONS (2-STEP CHEFE + FIRST-LOGIN PASSWORD) ====================
async function resolveAuthDocByIdentifier(identifier: string): Promise<AuthCredentialDoc | null> {
  const norm = normalizeUsername(identifier);
  if (norm && norm.length >= 2) {
    const direct = await getDocById<AuthCredentialDoc>('pmt_auth', norm);
    if (direct) return direct;
  }
  // Optional fallback if user typed an email address
  if (identifier.includes('@')) {
    const allUsers = await listCollection<AppUser>('pmt_users');
    const matched = allUsers.find((u) => u.email.toLowerCase() === identifier.trim().toLowerCase());
    if (matched?.username) {
      return getDocById<AuthCredentialDoc>('pmt_auth', normalizeUsername(matched.username));
    }
  }
  return null;
}

export async function firestoreCheckUserAccess(identifier: string): Promise<{
  nextStep: 'set_password' | 'password';
  username?: string;
  displayName?: string;
}> {
  const trimmed = identifier.trim();
  if (!trimmed) throw new Error('Informe seu nome de usuário.');

  await ensureFirestoreDefaults();

  const authDoc = await resolveAuthDocByIdentifier(trimmed);
  if (authDoc && authDoc.isActive && !authDoc.passwordHash) {
    const profile = await getDocById<AppUser>('pmt_users', String(authDoc.userId));
    return {
      nextStep: 'set_password',
      username: authDoc.username,
      displayName: profile?.fullName || authDoc.username,
    };
  }

  return { nextStep: 'password' };
}

export async function firestoreSetInitialPassword(
  identifier: string,
  password: string
): Promise<AppUser> {
  if (!password || password.length < 6) {
    throw new Error('A senha deve conter no mínimo 6 caracteres.');
  }
  if (password.length > 128) {
    throw new Error('A senha é muito longa.');
  }

  await ensureFirestoreDefaults();

  const authDoc = await resolveAuthDocByIdentifier(identifier);
  if (!authDoc || !authDoc.isActive) {
    throw new Error('Usuário não encontrado ou desativado.');
  }
  if (authDoc.passwordHash) {
    throw new Error('Este usuário já possui senha definida. Informe sua senha para entrar.');
  }

  const hash = await hashPasswordBrowser(password);
  const now = nowIso();
  await patchDocById('pmt_auth', authDoc.username, {
    passwordHash: hash,
    updatedAt: now,
  });

  await patchDocById('pmt_users', String(authDoc.userId), {
    hasPassword: true,
    updatedAt: now,
  });

  const user = await getDocById<AppUser>('pmt_users', String(authDoc.userId));
  if (!user) throw new Error('Perfil de usuário não encontrado.');

  activeSessionUserId = user.id;
  setFirestoreOperatorContext({ id: user.id, username: user.username, email: user.email });

  await writeAudit({
    entityType: 'user',
    entityId: user.id,
    action: 'set_initial_password',
    actor: user,
    newData: { username: user.username, role: user.role },
  });

  return user;
}

export async function firestoreLoginWithPassword(
  identifier: string,
  password: string
): Promise<
  | { needsPasswordSetup: true; username: string; displayName: string }
  | { needsPasswordSetup?: false; user: AppUser }
> {
  const trimmed = identifier.trim();
  if (!trimmed) throw new Error('Informe seu usuário e senha.');

  await ensureFirestoreDefaults();

  const authDoc = await resolveAuthDocByIdentifier(trimmed);
  if (authDoc && authDoc.isActive && !authDoc.passwordHash) {
    const profile = await getDocById<AppUser>('pmt_users', String(authDoc.userId));
    return {
      needsPasswordSetup: true,
      username: authDoc.username,
      displayName: profile?.fullName || authDoc.username,
    };
  }

  if (!authDoc || !password) {
    throw new Error('Usuário ou senha inválidos.');
  }

  const ok = await verifyPasswordBrowser(password, authDoc.passwordHash);
  if (!ok) {
    throw new Error('Usuário ou senha inválidos.');
  }

  if (!authDoc.isActive) {
    throw new Error('Sua conta está desativada. Contate o Chefe da Garagem.');
  }

  const user = await getDocById<AppUser>('pmt_users', String(authDoc.userId));
  if (!user || !user.isActive) {
    throw new Error('Sua conta está desativada. Contate o Chefe da Garagem.');
  }

  activeSessionUserId = user.id;
  setFirestoreOperatorContext({ id: user.id, username: user.username, email: user.email });
  return { user };
}

async function requireCurrentUser(): Promise<AppUser> {
  if (!activeSessionUserId) {
    throw new Error('Autenticação necessária.');
  }
  const user = await getDocById<AppUser>('pmt_users', String(activeSessionUserId));
  if (!user || !user.isActive) {
    clearFirestoreSession();
    throw new Error('Sessão inválida ou conta desativada.');
  }
  return user;
}

function assertPerm(user: AppUser, perm: keyof Omit<UserPermissions, 'allowedCategoryIds'>) {
  if (!hasPermission(user, perm)) {
    throw new Error('Permissão insuficiente para executar esta operação.');
  }
}

function enrichVehicle(
  v: VehicleRecord,
  catMap: Map<number, VehicleCategory>,
  statusMap: Map<string, VehicleStatusConfig>,
  userMap: Map<number, AppUser>
): VehicleRecord {
  const cat = catMap.get(v.categoryId);
  const st = statusMap.get(v.statusSlug);
  const sponsor = v.sponsorUserId ? userMap.get(v.sponsorUserId) : null;
  return {
    ...v,
    categoryName: cat?.name || 'Categoria',
    categorySlug: cat?.slug || '',
    categoryImageUrl: cat?.imageUrl ?? null,
    categoryModel3dUrl: cat?.model3dUrl ?? null,
    categoryModel3dPreset: cat?.model3dPreset ?? null,
    statusLabel: st?.label || v.statusSlug,
    statusGroup: st?.groupType || 'available',
    statusColor: st?.colorToken || 'emerald',
    sponsorName: sponsor ? sponsor.warName || sponsor.fullName : null,
    sponsorRank: sponsor?.rank ?? null,
  };
}

// ==================== API DISPATCHER (COMPATIBLE WITH ALL 9 PAGES) ====================
export async function dispatchFirestoreApi<T>(
  rawPath: string,
  options: RequestInit = {}
): Promise<T> {
  await ensureFirestoreDefaults();

  const method = (options.method || 'GET').toUpperCase();
  const parsedUrl = new URL(rawPath, 'https://siga-pmt.local');
  const pathname = parsedUrl.pathname.replace(/^\/api/, '') || '/';
  const params = parsedUrl.searchParams;
  const body =
    typeof options.body === 'string' && options.body.trim().length > 0
      ? (JSON.parse(options.body) as Record<string, unknown>)
      : {};

  const user = await requireCurrentUser();

  // ---- /me & /me/preferences & /auth/change-password ----
  if (pathname === '/me' && method === 'GET') {
    const notifs = await listCollection<NotificationRow>('pmt_notifications');
    const unread = notifs.filter((n) => n.userId === user.id && !n.isRead).length;
    return {
      user,
      unreadNotifications: unread,
      pushConfigured: false,
    } as T;
  }

  if (pathname === '/me/preferences' && method === 'PATCH') {
    const merged = {
      ...DEFAULT_NOTIFICATION_PREFS,
      ...user.notificationPrefs,
      ...body,
    };
    const updatedAt = nowIso();
    await patchDocById('pmt_users', String(user.id), {
      notificationPrefs: merged,
      updatedAt,
    });
    return { user: { ...user, notificationPrefs: merged, updatedAt } } as T;
  }

  if (pathname === '/auth/change-password' && method === 'POST') {
    const newPassword = String(body.newPassword || '');
    const currentPassword = String(body.currentPassword || '');
    if (newPassword.length < 6 || newPassword.length > 128) {
      throw new Error('A nova senha deve ter pelo menos 6 caracteres.');
    }
    const uname = user.username ? normalizeUsername(user.username) : '';
    if (!uname) throw new Error('Usuário sem login configurado.');
    const authDoc = await getDocById<AuthCredentialDoc>('pmt_auth', uname);
    if (authDoc?.passwordHash) {
      const ok = await verifyPasswordBrowser(currentPassword, authDoc.passwordHash);
      if (!ok) throw new Error('Senha atual incorreta.');
    }
    const nextHash = await hashPasswordBrowser(newPassword);
    const now = nowIso();
    await patchDocById('pmt_auth', uname, { passwordHash: nextHash, updatedAt: now });
    await patchDocById('pmt_users', String(user.id), { hasPassword: true, updatedAt: now });
    await writeAudit({
      entityType: 'user',
      entityId: user.id,
      action: 'change_own_password',
      actor: user,
    });
    return { ok: true } as T;
  }

  // ---- /overview ----
  if (pathname === '/overview' && method === 'GET') {
    assertPerm(user, 'viewVehicles');
    const [allCats, allStatuses, allVehicles, allPlans, allRequests] = await Promise.all([
      listCollection<VehicleCategory>('pmt_categories'),
      listCollection<VehicleStatusConfig>('pmt_statuses'),
      listCollection<VehicleRecord>('pmt_vehicles'),
      listCollection<MaintenancePlanRow>('pmt_maintenance_plans'),
      listCollection<ChangeRequestRow>('pmt_change_requests'),
    ]);

    allCats.sort((a, b) => a.displayOrder - b.displayOrder || a.id - b.id);
    const statusGroupMap = new Map(allStatuses.map((s) => [s.slug, s.groupType]));
    const visibleCats = allCats.filter((c) => canAccessCategory(user, c.id));
    const visibleCatIds = new Set(visibleCats.map((c) => c.id));
    const visibleVehicles = allVehicles.filter((v) => visibleCatIds.has(v.categoryId));
    const vehicleById = new Map(visibleVehicles.map((v) => [v.id, v]));

    let availableVehicles = 0;
    let maintenanceVehicles = 0;
    let unavailableVehicles = 0;
    const statsByCat = new Map<
      number,
      { total: number; available: number; maintenance: number; unavailable: number }
    >();
    visibleCats.forEach((c) =>
      statsByCat.set(c.id, { total: 0, available: 0, maintenance: 0, unavailable: 0 })
    );

    for (const v of visibleVehicles) {
      const grp = statusGroupMap.get(v.statusSlug) || 'available';
      const st = statsByCat.get(v.categoryId);
      if (st) st.total += 1;
      if (grp === 'available') {
        availableVehicles += 1;
        if (st) st.available += 1;
      } else if (grp === 'maintenance') {
        maintenanceVehicles += 1;
        if (st) st.maintenance += 1;
      } else {
        unavailableVehicles += 1;
        if (st) st.unavailable += 1;
      }
    }

    let dueSoonMaintenances = 0;
    let overdueMaintenances = 0;
    for (const plan of allPlans) {
      if (!plan.isActive) continue;
      if (plan.vehicleId && !vehicleById.has(plan.vehicleId)) continue;
      if (plan.categoryId && !visibleCatIds.has(plan.categoryId)) continue;
      const veh = plan.vehicleId ? vehicleById.get(plan.vehicleId) : null;
      const state = computeMaintenancePlanState(plan, veh ? veh.currentKm : null);
      if (state.computedStatus === 'proxima_vencimento') dueSoonMaintenances += 1;
      if (state.computedStatus === 'vencida') overdueMaintenances += 1;
    }

    const pendingRequests = allRequests.filter(
      (r) => r.status === 'pendente' && vehicleById.has(r.vehicleId)
    ).length;

    return {
      totalVehicles: visibleVehicles.length,
      availableVehicles,
      maintenanceVehicles,
      unavailableVehicles,
      dueSoonMaintenances,
      overdueMaintenances,
      pendingRequests,
      hasDemoData: allVehicles.some((v) => v.isDemo),
      categories: visibleCats.map((c) => ({
        ...c,
        stats: statsByCat.get(c.id) || { total: 0, available: 0, maintenance: 0, unavailable: 0 },
      })),
    } as T;
  }

  // ---- /categories ----
  if (pathname === '/categories' && method === 'GET') {
    const cats = await listCollection<VehicleCategory>('pmt_categories');
    cats.sort((a, b) => a.displayOrder - b.displayOrder || a.id - b.id);
    return cats.filter((c) => canAccessCategory(user, c.id)) as T;
  }

  if (pathname === '/categories' && method === 'POST') {
    assertPerm(user, 'manageSettings');
    const name = String(body.name || '').trim();
    if (name.length < 2) throw new Error('Nome da categoria inválido.');
    const slugBase = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const id = generateNumericId();
    const fc = (body.fieldConfig as VehicleCategory['fieldConfig']) || {
      requirePlate: false,
      requireAssetNumber: false,
      showPlate: true,
      showAssetNumber: true,
      defaultFuelType: 'Diesel S10',
    };
    const created: VehicleCategory = {
      id,
      slug: `${slugBase || 'cat'}-${Date.now().toString(36).slice(-3)}`.slice(0, 80),
      name: name.slice(0, 80),
      description: body.description ? String(body.description).trim().slice(0, 300) : null,
      imageUrl: body.imageUrl ? String(body.imageUrl).slice(0, 400) : '/images/cat-apoio.png',
      model3dUrl: body.model3dUrl ? String(body.model3dUrl).slice(0, 400) : null,
      model3dPreset: body.model3dPreset ? String(body.model3dPreset).slice(0, 40) : 'apoio',
      fieldConfig: fc,
      displayOrder: 50,
      isSystem: false,
    };
    await createDocById('pmt_categories', String(id), created);
    await writeAudit({
      entityType: 'category',
      entityId: id,
      action: 'create_category',
      actor: user,
      newData: { name: created.name },
    });
    return created as T;
  }

  const catPatchMatch = pathname.match(/^\/categories\/(\d+)$/);
  if (catPatchMatch && method === 'PATCH') {
    assertPerm(user, 'manageSettings');
    const id = catPatchMatch[1];
    const existing = await getDocById<VehicleCategory>('pmt_categories', id);
    if (!existing) throw new Error('Categoria não encontrada.');
    const patch: Record<string, unknown> = {};
    if (body.name !== undefined) patch.name = String(body.name).trim().slice(0, 80);
    if (body.description !== undefined)
      patch.description = body.description ? String(body.description).trim().slice(0, 300) : null;
    if (body.imageUrl !== undefined)
      patch.imageUrl = body.imageUrl ? String(body.imageUrl).slice(0, 400) : null;
    if (body.model3dUrl !== undefined)
      patch.model3dUrl = body.model3dUrl ? String(body.model3dUrl).slice(0, 400) : null;
    if (body.model3dPreset !== undefined)
      patch.model3dPreset = body.model3dPreset ? String(body.model3dPreset).slice(0, 40) : null;
    if (body.fieldConfig !== undefined) patch.fieldConfig = body.fieldConfig;
    await patchDocById('pmt_categories', id, patch);
    return { ...existing, ...patch } as T;
  }

  // ---- /statuses ----
  if (pathname === '/statuses' && method === 'GET') {
    const list = await listCollection<VehicleStatusConfig>('pmt_statuses');
    list.sort((a, b) => a.displayOrder - b.displayOrder || a.id - b.id);
    return list as T;
  }

  if (pathname === '/statuses' && method === 'POST') {
    assertPerm(user, 'manageSettings');
    const label = String(body.label || '').trim();
    if (label.length < 2) throw new Error('Nome da situação inválido.');
    const groupType = (body.groupType as VehicleStatusConfig['groupType']) || 'maintenance';
    const slug = label
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/(^_|_$)/g, '');
    const id = generateNumericId();
    const created: VehicleStatusConfig = {
      id,
      slug: `${slug || 'status'}_${Date.now().toString(36).slice(-3)}`.slice(0, 80),
      label: label.slice(0, 80),
      groupType,
      colorToken: String(body.colorToken || 'amber').slice(0, 30),
      displayOrder: 50,
      isActive: true,
    };
    await createDocById('pmt_statuses', String(id), created);
    return created as T;
  }

  // ---- /users ----
  if (pathname === '/users' && method === 'GET') {
    const list = await listCollection<AppUser>('pmt_users');
    list.sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
    if (hasPermission(user, 'manageUsers')) {
      return list as T;
    }
    return list
      .filter((u) => u.isActive)
      .map((u) => ({
        id: u.id,
        fullName: u.fullName,
        warName: u.warName,
        rank: u.rank,
        role: u.role,
        isActive: u.isActive,
      })) as T;
  }

  if (pathname === '/users' && method === 'POST') {
    assertPerm(user, 'manageUsers');
    const fullName = String(body.fullName || '').trim();
    if (fullName.length < 2) throw new Error('Informe o nome completo do militar.');
    const rawUser = body.username ? normalizeUsername(String(body.username)) : '';
    const rawEmail = body.email ? String(body.email).trim().toLowerCase() : '';
    if (!rawUser && !rawEmail) {
      throw new Error('Informe um login de acesso (usuário) ou e-mail.');
    }
    const username = rawUser || normalizeUsername(rawEmail.split('@')[0]);
    if (username.length < 2 || username.length > 40) {
      throw new Error('O login de acesso deve ter entre 2 e 40 caracteres (letras, números, ponto ou traço).');
    }

    const existingAuth = await getDocById<AuthCredentialDoc>('pmt_auth', username);
    if (existingAuth) {
      throw new Error('Já existe um usuário cadastrado com este login.');
    }

    const email = (rawEmail || `${username}@pmt.local`).slice(0, 120);
    const allUsers = await listCollection<AppUser>('pmt_users');
    if (allUsers.some((u) => u.email.toLowerCase() === email)) {
      throw new Error('Já existe um usuário cadastrado com este e-mail.');
    }

    const rawPass = body.password ? String(body.password) : '';
    if (rawPass && rawPass.length < 6) {
      throw new Error('A senha inicial deve conter no mínimo 6 caracteres (ou deixe vazio para definir no 1º acesso).');
    }
    const passwordHash = rawPass ? await hashPasswordBrowser(rawPass) : null;
    const role = (body.role as UserRole) || 'padrinho';
    const id = generateNumericId();
    const now = nowIso();

    const createdUser: AppUser = {
      id,
      uid: null,
      username,
      email,
      hasPassword: Boolean(passwordHash),
      fullName: fullName.slice(0, 120),
      warName: body.warName ? String(body.warName).trim().slice(0, 60) : null,
      rank: body.rank ? String(body.rank).trim().slice(0, 40) : null,
      role,
      isActive: true,
      permissions:
        (body.permissions as UserPermissions) || { ...DEFAULT_PERMISSIONS_BY_ROLE[role] },
      notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
      createdAt: now,
      updatedAt: now,
    };

    const authDoc: AuthCredentialDoc = {
      username,
      userId: id,
      passwordHash,
      isActive: true,
      updatedAt: now,
    };

    await createDocById('pmt_users', String(id), createdUser);
    await createDocById('pmt_auth', username, authDoc);

    await writeAudit({
      entityType: 'user',
      entityId: id,
      action: 'create_user',
      actor: user,
      newData: { username, role, hasPassword: Boolean(passwordHash) },
    });

    return createdUser as T;
  }

  const userPatchMatch = pathname.match(/^\/users\/(\d+)$/);
  if (userPatchMatch && method === 'PATCH') {
    assertPerm(user, 'manageUsers');
    const idNum = Number(userPatchMatch[1]);
    const existing = await getDocById<AppUser>('pmt_users', String(idNum));
    if (!existing) throw new Error('Usuário não encontrado.');
    if (idNum === user.id && body.isActive === false) {
      throw new Error('Você não pode desativar sua própria conta.');
    }

    const now = nowIso();
    const oldUsername = existing.username ? normalizeUsername(existing.username) : '';
    let nextUsername = oldUsername;

    if (body.username !== undefined && body.username !== null && String(body.username).trim()) {
      const candidate = normalizeUsername(String(body.username));
      if (candidate.length < 2) throw new Error('Login inválido.');
      if (candidate !== oldUsername) {
        const dup = await getDocById<AuthCredentialDoc>('pmt_auth', candidate);
        if (dup) throw new Error('Já existe outro usuário com este login.');
        nextUsername = candidate;
      }
    }

    const rawPass = body.password ? String(body.password) : '';
    if (rawPass && rawPass.length < 6) {
      throw new Error('A nova senha deve conter no mínimo 6 caracteres.');
    }

    const oldAuth = oldUsername ? await getDocById<AuthCredentialDoc>('pmt_auth', oldUsername) : null;
    const nextPasswordHash = rawPass
      ? await hashPasswordBrowser(rawPass)
      : oldAuth?.passwordHash ?? null;
    const nextActive = body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive;

    if (nextUsername && nextUsername !== oldUsername) {
      await createDocById('pmt_auth', nextUsername, {
        username: nextUsername,
        userId: idNum,
        passwordHash: nextPasswordHash,
        isActive: nextActive,
        updatedAt: now,
      });
      if (oldUsername && oldUsername !== 'chefe') {
        await removeDocById('pmt_auth', oldUsername);
      }
    } else if (nextUsername) {
      if (oldAuth) {
        await patchDocById('pmt_auth', nextUsername, {
          passwordHash: nextPasswordHash,
          isActive: nextActive,
          updatedAt: now,
        });
      } else {
        await createDocById('pmt_auth', nextUsername, {
          username: nextUsername,
          userId: idNum,
          passwordHash: nextPasswordHash,
          isActive: nextActive,
          updatedAt: now,
        });
      }
    }

    const userPatch: Record<string, unknown> = {
      username: nextUsername || existing.username || null,
      hasPassword: Boolean(nextPasswordHash),
      isActive: nextActive,
      updatedAt: now,
    };
    if (body.fullName !== undefined) userPatch.fullName = String(body.fullName).trim().slice(0, 120);
    if (body.warName !== undefined)
      userPatch.warName = body.warName ? String(body.warName).trim().slice(0, 60) : null;
    if (body.rank !== undefined)
      userPatch.rank = body.rank ? String(body.rank).trim().slice(0, 40) : null;
    if (body.role !== undefined) userPatch.role = body.role;
    if (body.permissions !== undefined) userPatch.permissions = body.permissions;

    await patchDocById('pmt_users', String(idNum), userPatch);
    await writeAudit({
      entityType: 'user',
      entityId: idNum,
      action: 'update_user',
      actor: user,
      newData: { username: userPatch.username, role: userPatch.role ?? existing.role, isActive: nextActive },
    });

    return { ...existing, ...userPatch } as T;
  }

  // ---- /vehicles ----
  if (pathname === '/vehicles' && method === 'GET') {
    assertPerm(user, 'viewVehicles');
    const [allVehicles, allCats, allStatuses, allUsers] = await Promise.all([
      listCollection<VehicleRecord>('pmt_vehicles'),
      listCollection<VehicleCategory>('pmt_categories'),
      listCollection<VehicleStatusConfig>('pmt_statuses'),
      listCollection<AppUser>('pmt_users'),
    ]);
    const catMap = new Map(allCats.map((c) => [c.id, c]));
    const statusMap = new Map(allStatuses.map((s) => [s.slug, s]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const catFilter = params.get('categoryId') ? Number(params.get('categoryId')) : null;
    const statusFilter = params.get('statusSlug') || params.get('status') || '';
    const sponsorFilter = params.get('sponsorUserId') ? Number(params.get('sponsorUserId')) : null;
    const search = (params.get('search') || '').trim().toLowerCase();

    const filtered = allVehicles
      .filter((v) => canAccessCategory(user, v.categoryId))
      .filter((v) => (!catFilter ? true : v.categoryId === catFilter))
      .filter((v) => (!statusFilter ? true : v.statusSlug === statusFilter))
      .filter((v) => (!sponsorFilter ? true : v.sponsorUserId === sponsorFilter))
      .map((v) => enrichVehicle(v, catMap, statusMap, userMap))
      .filter((v) => {
        if (!search) return true;
        return (
          v.prefix.toLowerCase().includes(search) ||
          v.brand.toLowerCase().includes(search) ||
          v.model.toLowerCase().includes(search) ||
          (v.plate || '').toLowerCase().includes(search) ||
          (v.assetNumber || '').toLowerCase().includes(search) ||
          (v.sponsorName || '').toLowerCase().includes(search)
        );
      });

    filtered.sort((a, b) => a.prefix.localeCompare(b.prefix, 'pt-BR'));
    return filtered as T;
  }

  if (pathname === '/vehicles' && method === 'POST') {
    assertPerm(user, 'manageVehicles');
    const prefix = String(body.prefix || '').trim().toUpperCase();
    const categoryId = Number(body.categoryId);
    const brand = String(body.brand || '').trim();
    const model = String(body.model || '').trim();
    if (prefix.length < 2 || !categoryId || !brand || !model) {
      throw new Error('Preencha prefixo, categoria, marca e modelo.');
    }

    const existingVehicles = await listCollection<VehicleRecord>('pmt_vehicles');
    if (existingVehicles.some((v) => v.prefix.toUpperCase() === prefix)) {
      throw new Error(`Já existe uma viatura cadastrada com o prefixo ${prefix}.`);
    }

    const id = generateNumericId();
    const now = nowIso();
    const photos = Array.isArray(body.photos)
      ? (body.photos as unknown[]).map(String).slice(0, 8)
      : [];

    const created: VehicleRecord = {
      id,
      prefix: prefix.slice(0, 40),
      categoryId,
      brand: brand.slice(0, 80),
      model: model.slice(0, 100),
      year: body.year ? Number(body.year) : null,
      plate: body.plate ? String(body.plate).trim().toUpperCase().slice(0, 30) : null,
      assetNumber: body.assetNumber ? String(body.assetNumber).trim().slice(0, 60) : null,
      fuelType: body.fuelType ? String(body.fuelType).trim().slice(0, 40) : 'Diesel S10',
      currentKm: Math.max(0, Math.round(Number(body.currentKm) || 0)),
      statusSlug: String(body.statusSlug || 'disponivel').slice(0, 80),
      sponsorUserId: body.sponsorUserId ? Number(body.sponsorUserId) : null,
      photos,
      notes: body.notes ? String(body.notes).trim().slice(0, 2000) : null,
      isDemo: false,
      createdAt: now,
      updatedAt: now,
    };

    await createDocById('pmt_vehicles', String(id), created);
    await writeAudit({
      entityType: 'vehicle',
      entityId: id,
      action: 'create_vehicle',
      actor: user,
      newData: { prefix: created.prefix, brand: created.brand, model: created.model },
    });
    return created as T;
  }

  // ---- /vehicles/:id (Dossier GET & Official PATCH) ----
  const vehIdMatch = pathname.match(/^\/vehicles\/(\d+)$/);
  if (vehIdMatch && method === 'GET') {
    assertPerm(user, 'viewDossiers');
    const vid = Number(vehIdMatch[1]);
    const vehicle = await getDocById<VehicleRecord>('pmt_vehicles', String(vid));
    if (!vehicle) throw new Error('Viatura não encontrada.');
    if (!canAccessCategory(user, vehicle.categoryId)) {
      throw new Error('Sem permissão para acessar esta categoria de viatura.');
    }

    const [
      allCats,
      allStatuses,
      allUsers,
      allDocs,
      allOdom,
      allFuel,
      allPlans,
      allMLogs,
      allSHist,
      allReqs,
      allAudit,
    ] = await Promise.all([
      listCollection<VehicleCategory>('pmt_categories'),
      listCollection<VehicleStatusConfig>('pmt_statuses'),
      listCollection<AppUser>('pmt_users'),
      listCollection<VehicleDocRow>('pmt_vehicle_documents'),
      listCollection<OdometerLogRow>('pmt_odometer_logs'),
      listCollection<FuelLogRow>('pmt_fuel_logs'),
      listCollection<MaintenancePlanRow>('pmt_maintenance_plans'),
      listCollection<MaintenanceLogRow>('pmt_maintenance_logs'),
      listCollection<StatusHistoryRow>('pmt_status_history'),
      listCollection<ChangeRequestRow>('pmt_change_requests'),
      listCollection<AuditLogRow>('pmt_audit_logs'),
    ]);

    const catMap = new Map(allCats.map((c) => [c.id, c]));
    const statusMap = new Map(allStatuses.map((s) => [s.slug, s]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const enriched = enrichVehicle(vehicle, catMap, statusMap, userMap);

    const vFuel = allFuel
      .filter((f) => f.vehicleId === vid)
      .sort((a, b) => b.fueledAt.localeCompare(a.fueledAt));
    const totalFuelLiters = vFuel.reduce((acc, f) => acc + (Number(f.liters) || 0), 0);
    const totalFuelCost = vFuel.reduce((acc, f) => acc + (Number(f.totalValue) || 0), 0);
    const validKmL = vFuel
      .map((f) => (f.calculatedKmPerL ? Number(f.calculatedKmPerL) : null))
      .filter((n): n is number => n !== null && Number.isFinite(n) && n > 0);
    const avgKmPerL =
      validKmL.length > 0
        ? Number((validKmL.reduce((a, b) => a + b, 0) / validKmL.length).toFixed(2))
        : null;

    const vPlans: MaintenancePlanView[] = allPlans
      .filter(
        (p) =>
          p.isActive && (p.vehicleId === vid || (p.vehicleId === null && p.categoryId === vehicle.categoryId))
      )
      .map((p) => {
        const state = computeMaintenancePlanState(p, vehicle.currentKm);
        const resp = p.responsibleUserId ? userMap.get(p.responsibleUserId) : null;
        return {
          ...p,
          vehiclePrefix: vehicle.prefix,
          vehicleCurrentKm: vehicle.currentKm,
          categoryName: catMap.get(vehicle.categoryId)?.name || null,
          responsibleName: resp ? formatActorLabel(resp) : null,
          ...state,
        };
      });

    return {
      vehicle: enriched,
      fuelSummary: {
        avgKmPerL,
        totalFuelLiters: Number(totalFuelLiters.toFixed(2)),
        totalFuelCost: Number(totalFuelCost.toFixed(2)),
        entriesCount: vFuel.length,
      },
      documents: allDocs
        .filter((d) => d.vehicleId === vid)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      odometerLogs: allOdom
        .filter((o) => o.vehicleId === vid)
        .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
      fuelLogs: vFuel,
      maintenancePlans: vPlans,
      maintenanceLogs: allMLogs
        .filter((m) => m.vehicleId === vid)
        .sort((a, b) => b.serviceDate.localeCompare(a.serviceDate)),
      statusHistory: allSHist
        .filter((s) => s.vehicleId === vid)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      changeRequests: allReqs
        .filter((r) => r.vehicleId === vid)
        .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)),
      auditLogs: allAudit
        .filter((a) => a.entityType === 'vehicle' && a.entityId === String(vid))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    } as T;
  }

  if (vehIdMatch && method === 'PATCH') {
    assertPerm(user, 'manageVehicles');
    const vid = Number(vehIdMatch[1]);
    const existing = await getDocById<VehicleRecord>('pmt_vehicles', String(vid));
    if (!existing) throw new Error('Viatura não encontrada.');

    const now = nowIso();
    const justification = String(body.justification || 'Atualização administrativa oficial').trim();
    const patch: Record<string, unknown> = { updatedAt: now };

    if (body.brand !== undefined) patch.brand = String(body.brand).trim().slice(0, 80);
    if (body.model !== undefined) patch.model = String(body.model).trim().slice(0, 100);
    if (body.year !== undefined) patch.year = body.year ? Number(body.year) : null;
    if (body.plate !== undefined)
      patch.plate = body.plate ? String(body.plate).trim().toUpperCase().slice(0, 30) : null;
    if (body.assetNumber !== undefined)
      patch.assetNumber = body.assetNumber ? String(body.assetNumber).trim().slice(0, 60) : null;
    if (body.fuelType !== undefined)
      patch.fuelType = body.fuelType ? String(body.fuelType).trim().slice(0, 40) : null;
    if (body.sponsorUserId !== undefined)
      patch.sponsorUserId = body.sponsorUserId ? Number(body.sponsorUserId) : null;
    if (body.notes !== undefined)
      patch.notes = body.notes ? String(body.notes).trim().slice(0, 2000) : null;
    if (Array.isArray(body.photos)) {
      patch.photos = (body.photos as unknown[]).map(String).slice(0, 8);
    }

    if (body.currentKm !== undefined) {
      const nextKm = Math.max(0, Math.round(Number(body.currentKm) || 0));
      if (nextKm !== existing.currentKm) {
        patch.currentKm = nextKm;
        const logId = generateNumericId();
        await createDocById('pmt_odometer_logs', String(logId), {
          id: logId,
          vehicleId: vid,
          previousKm: existing.currentKm,
          newKm: nextKm,
          isCorrection: nextKm < existing.currentKm,
          isInconsistent: nextKm < existing.currentKm,
          recordedById: user.id,
          recordedByName: formatActorLabel(user),
          approvedById: user.id,
          approvedByName: formatActorLabel(user),
          notes: justification.slice(0, 1000),
          attachmentUrl: null,
          recordedAt: now,
          isDemo: existing.isDemo,
        } satisfies OdometerLogRow);
      }
    }

    if (body.statusSlug !== undefined && String(body.statusSlug) !== existing.statusSlug) {
      const nextSlug = String(body.statusSlug).slice(0, 80);
      patch.statusSlug = nextSlug;
      const allStatuses = await listCollection<VehicleStatusConfig>('pmt_statuses');
      const prevLabel = allStatuses.find((s) => s.slug === existing.statusSlug)?.label || existing.statusSlug;
      const newLabel = allStatuses.find((s) => s.slug === nextSlug)?.label || nextSlug;
      const histId = generateNumericId();
      await createDocById('pmt_status_history', String(histId), {
        id: histId,
        vehicleId: vid,
        previousSlug: existing.statusSlug,
        newSlug: nextSlug,
        previousLabel: prevLabel,
        newLabel,
        changedById: user.id,
        changedByName: formatActorLabel(user),
        justification: justification.slice(0, 1000),
        createdAt: now,
        isDemo: existing.isDemo,
      } satisfies StatusHistoryRow);
    }

    await patchDocById('pmt_vehicles', String(vid), patch);
    await writeAudit({
      entityType: 'vehicle',
      entityId: vid,
      action: 'update_vehicle',
      actor: user,
      justification,
      previousData: { currentKm: existing.currentKm, statusSlug: existing.statusSlug },
      newData: patch,
    });
    return { ...existing, ...patch } as T;
  }

  // ---- /vehicles/:id/documents ----
  const vehDocMatch = pathname.match(/^\/vehicles\/(\d+)\/documents$/);
  if (vehDocMatch && method === 'POST') {
    const vid = Number(vehDocMatch[1]);
    const title = String(body.title || '').trim();
    const fileUrl = String(body.fileUrl || '');
    const fileName = String(body.fileName || 'anexo');
    if (!title || !fileUrl) throw new Error('Informe o título e o arquivo do documento.');
    const id = generateNumericId();
    const docRow: VehicleDocRow = {
      id,
      vehicleId: vid,
      title: title.slice(0, 160),
      docType: String(body.docType || 'documento').slice(0, 40),
      fileUrl: fileUrl.slice(0, 260000),
      fileName: fileName.slice(0, 180),
      uploadedById: user.id,
      uploadedByName: formatActorLabel(user).slice(0, 120),
      notes: body.notes ? String(body.notes).trim().slice(0, 1000) : null,
      createdAt: nowIso(),
    };
    await createDocById('pmt_vehicle_documents', String(id), docRow);
    await writeAudit({
      entityType: 'vehicle',
      entityId: vid,
      action: 'attach_document',
      actor: user,
      newData: { title: docRow.title, docType: docRow.docType },
    });
    return docRow as T;
  }

  // ---- /import/vehicles ----
  if (pathname === '/import/vehicles' && method === 'POST') {
    assertPerm(user, 'manageVehicles');
    const rows = Array.isArray(body.rows) ? (body.rows as Record<string, unknown>[]) : [];
    const existingVehicles = await listCollection<VehicleRecord>('pmt_vehicles');
    const existingPrefixes = new Set(existingVehicles.map((v) => v.prefix.toUpperCase()));
    let importedCount = 0;
    let skippedCount = 0;
    const now = nowIso();

    for (const r of rows) {
      const prefix = String(r.prefix || '').trim().toUpperCase();
      const categoryId = Number(r.categoryId);
      const brand = String(r.brand || '').trim();
      const model = String(r.model || '').trim();
      if (!prefix || !categoryId || !brand || !model || existingPrefixes.has(prefix)) {
        skippedCount += 1;
        continue;
      }
      existingPrefixes.add(prefix);
      const id = generateNumericId();
      await createDocById('pmt_vehicles', String(id), {
        id,
        prefix: prefix.slice(0, 40),
        categoryId,
        brand: brand.slice(0, 80),
        model: model.slice(0, 100),
        year: r.year ? Number(r.year) : null,
        plate: r.plate ? String(r.plate).trim().toUpperCase().slice(0, 30) : null,
        assetNumber: r.assetNumber ? String(r.assetNumber).trim().slice(0, 60) : null,
        fuelType: 'Diesel S10',
        currentKm: Math.max(0, Math.round(Number(r.currentKm) || 0)),
        statusSlug: String(r.statusSlug || 'disponivel').slice(0, 80),
        sponsorUserId: null,
        photos: [],
        notes: r.notes ? String(r.notes).trim().slice(0, 2000) : null,
        isDemo: false,
        createdAt: now,
        updatedAt: now,
      } satisfies VehicleRecord);
      importedCount += 1;
    }

    await writeAudit({
      entityType: 'import',
      action: 'import_vehicles_spreadsheet',
      actor: user,
      newData: { importedCount, skippedCount },
    });

    return { importedCount, skippedCount } as T;
  }

  // ---- /requests ----
  if (pathname === '/requests' && method === 'GET') {
    const [allReqs, allVehicles] = await Promise.all([
      listCollection<ChangeRequestRow>('pmt_change_requests'),
      listCollection<VehicleRecord>('pmt_vehicles'),
    ]);
    const vehMap = new Map(allVehicles.map((v) => [v.id, v]));
    const statusFilter = params.get('status') || '';
    const isApprover = hasPermission(user, 'approveRequests');

    const result = allReqs
      .filter((r) => {
        const v = vehMap.get(r.vehicleId);
        if (!v || !canAccessCategory(user, v.categoryId)) return false;
        if (!isApprover && r.requestedById !== user.id) return false;
        if (statusFilter && r.status !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
      .map((r) => {
        const v = vehMap.get(r.vehicleId);
        return {
          ...r,
          vehiclePrefix: v?.prefix || `#${r.vehicleId}`,
          vehicleModel: v ? `${v.brand} ${v.model}` : '',
        };
      });

    return result as T;
  }

  if (pathname === '/requests' && method === 'POST') {
    assertPerm(user, 'requestChanges');
    const vehicleId = Number(body.vehicleId);
    const vehicle = await getDocById<VehicleRecord>('pmt_vehicles', String(vehicleId));
    if (!vehicle) throw new Error('Viatura não encontrada.');

    const justification = String(body.justification || '').trim();
    if (justification.length < 2) throw new Error('Informe a justificativa da solicitação.');

    const offlineClientId = body.offlineClientId ? String(body.offlineClientId).slice(0, 100) : null;
    if (offlineClientId) {
      const existingReqs = await listCollection<ChangeRequestRow>('pmt_change_requests');
      const dup = existingReqs.find((r) => r.offlineClientId === offlineClientId);
      if (dup) return dup as T;
    }

    const requestType = (body.requestType as ChangeRequestRow['requestType']) || 'vehicle_data';
    const currentValue: Record<string, unknown> =
      requestType === 'odometer'
        ? { currentKm: vehicle.currentKm }
        : requestType === 'status'
        ? { statusSlug: vehicle.statusSlug }
        : { plate: vehicle.plate, notes: vehicle.notes };

    const id = generateNumericId();
    const now = nowIso();
    const reqRow: ChangeRequestRow = {
      id,
      vehicleId,
      requestType,
      fieldName: body.fieldName ? String(body.fieldName).slice(0, 80) : null,
      currentValue,
      proposedValue: (body.proposedValue as Record<string, unknown>) || {},
      justification: justification.slice(0, 1500),
      attachmentUrl: body.attachmentUrl ? String(body.attachmentUrl).slice(0, 260000) : null,
      status: 'pendente',
      requestedById: user.id,
      requestedByName: formatActorLabel(user).slice(0, 120),
      reviewedById: null,
      reviewedByName: null,
      decisionJustification: null,
      offlineClientId,
      requestedAt: now,
      reviewedAt: null,
      isDemo: vehicle.isDemo,
    };

    await createDocById('pmt_change_requests', String(id), reqRow);

    const allUsers = await listCollection<AppUser>('pmt_users');
    const approverIds = allUsers
      .filter((u) => u.isActive && (u.role === 'chefe' || u.permissions?.approveRequests))
      .map((u) => u.id);

    await notifyUsers({
      userIds: approverIds,
      type: 'change_request_created',
      title: `Nova solicitação — Vtr ${vehicle.prefix}`,
      message: `${formatActorLabel(user)} solicitou alteração (${requestType}): ${justification.slice(0, 140)}`,
      linkPath: '/solicitacoes',
    });

    await writeAudit({
      entityType: 'vehicle',
      entityId: vehicleId,
      action: 'create_change_request',
      actor: user,
      justification,
      newData: { requestId: id, requestType, proposedValue: reqRow.proposedValue },
    });

    return reqRow as T;
  }

  const reqDecMatch = pathname.match(/^\/requests\/(\d+)\/decision$/);
  if (reqDecMatch && method === 'POST') {
    assertPerm(user, 'approveRequests');
    const reqId = Number(reqDecMatch[1]);
    const existing = await getDocById<ChangeRequestRow>('pmt_change_requests', String(reqId));
    if (!existing) throw new Error('Solicitação não encontrada.');
    if (existing.status === 'aprovada' || existing.status === 'rejeitada') {
      throw new Error('Esta solicitação já foi encerrada.');
    }

    const decision = String(body.decision || '') as ChangeRequestRow['status'];
    if (!['aprovada', 'rejeitada', 'correcao_solicitada'].includes(decision)) {
      throw new Error('Decisão inválida.');
    }
    const decisionJustification = String(body.decisionJustification || '').trim();
    if (!decisionJustification) {
      throw new Error('Informe o parecer/justificativa da decisão.');
    }

    const now = nowIso();
    await patchDocById('pmt_change_requests', String(reqId), {
      status: decision,
      reviewedById: user.id,
      reviewedByName: formatActorLabel(user).slice(0, 120),
      decisionJustification: decisionJustification.slice(0, 1500),
      reviewedAt: now,
    });

    const vehicle = await getDocById<VehicleRecord>('pmt_vehicles', String(existing.vehicleId));
    if (decision === 'aprovada' && vehicle) {
      const prop = existing.proposedValue || {};
      if (existing.requestType === 'odometer' && prop.currentKm !== undefined) {
        const nextKm = Math.max(0, Math.round(Number(prop.currentKm) || vehicle.currentKm));
        await patchDocById('pmt_vehicles', String(vehicle.id), { currentKm: nextKm, updatedAt: now });
        const oId = generateNumericId();
        await createDocById('pmt_odometer_logs', String(oId), {
          id: oId,
          vehicleId: vehicle.id,
          previousKm: vehicle.currentKm,
          newKm: nextKm,
          isCorrection: nextKm < vehicle.currentKm,
          isInconsistent: nextKm < vehicle.currentKm,
          recordedById: existing.requestedById,
          recordedByName: existing.requestedByName,
          approvedById: user.id,
          approvedByName: formatActorLabel(user),
          notes: existing.justification.slice(0, 1000),
          attachmentUrl: existing.attachmentUrl,
          recordedAt: now,
          isDemo: vehicle.isDemo,
        } satisfies OdometerLogRow);
      } else if (existing.requestType === 'status' && prop.statusSlug) {
        const nextSlug = String(prop.statusSlug).slice(0, 80);
        const allStatuses = await listCollection<VehicleStatusConfig>('pmt_statuses');
        const prevLabel = allStatuses.find((s) => s.slug === vehicle.statusSlug)?.label || vehicle.statusSlug;
        const newLabel = allStatuses.find((s) => s.slug === nextSlug)?.label || nextSlug;
        await patchDocById('pmt_vehicles', String(vehicle.id), { statusSlug: nextSlug, updatedAt: now });
        const shId = generateNumericId();
        await createDocById('pmt_status_history', String(shId), {
          id: shId,
          vehicleId: vehicle.id,
          previousSlug: vehicle.statusSlug,
          newSlug: nextSlug,
          previousLabel: prevLabel,
          newLabel,
          changedById: user.id,
          changedByName: formatActorLabel(user),
          justification: existing.justification.slice(0, 1000),
          createdAt: now,
          isDemo: vehicle.isDemo,
        } satisfies StatusHistoryRow);
      } else if (existing.requestType === 'oil_change' || existing.requestType === 'maintenance') {
        const serviceKm = Number(prop.serviceKm) || vehicle.currentKm;
        const serviceDate = String(prop.serviceDate || now.slice(0, 10));
        const serviceName = String(prop.serviceName || 'Manutenção registrada via solicitação');
        const planId = prop.planId ? Number(prop.planId) : null;
        const mlId = generateNumericId();
        await createDocById('pmt_maintenance_logs', String(mlId), {
          id: mlId,
          planId,
          vehicleId: vehicle.id,
          serviceName: serviceName.slice(0, 160),
          serviceDate: serviceDate.slice(0, 40),
          serviceKm: Math.max(0, Math.round(serviceKm)),
          cost: prop.cost !== undefined && prop.cost !== null ? String(prop.cost).slice(0, 30) : null,
          performedById: existing.requestedById,
          performedByName: existing.requestedByName,
          approvedById: user.id,
          approvedByName: formatActorLabel(user),
          notes: existing.justification.slice(0, 1000),
          attachmentUrl: existing.attachmentUrl,
          isDemo: vehicle.isDemo,
          createdAt: now,
        } satisfies MaintenanceLogRow);

        if (serviceKm > vehicle.currentKm) {
          await patchDocById('pmt_vehicles', String(vehicle.id), { currentKm: serviceKm, updatedAt: now });
        }
        if (planId) {
          const plan = await getDocById<MaintenancePlanRow>('pmt_maintenance_plans', String(planId));
          if (plan) {
            await patchDocById('pmt_maintenance_plans', String(planId), {
              lastExecutionDate: serviceDate,
              lastExecutionKm: serviceKm,
              nextDueDate: calculateNextDueDate(serviceDate, plan.intervalMonths, plan.intervalDays),
              nextDueKm: calculateNextDueKm(serviceKm, plan.intervalKm),
              statusOverride: null,
              updatedAt: now,
            });
          }
        }
      } else if (existing.requestType === 'vehicle_data') {
        const vehPatch: Record<string, unknown> = { updatedAt: now };
        if (prop.plate !== undefined)
          vehPatch.plate = prop.plate ? String(prop.plate).trim().toUpperCase().slice(0, 30) : null;
        if (prop.notes !== undefined)
          vehPatch.notes = prop.notes ? String(prop.notes).trim().slice(0, 2000) : null;
        await patchDocById('pmt_vehicles', String(vehicle.id), vehPatch);
      }
    }

    if (existing.requestedById) {
      await notifyUsers({
        userIds: [existing.requestedById],
        type: 'change_request_decided',
        title: `Solicitação ${decision} — Vtr ${vehicle?.prefix || existing.vehicleId}`,
        message: `${formatActorLabel(user)}: ${decisionJustification.slice(0, 160)}`,
        linkPath: '/solicitacoes',
      });
    }

    await writeAudit({
      entityType: 'vehicle',
      entityId: existing.vehicleId,
      action: `request_${decision}`,
      actor: user,
      justification: decisionJustification,
      newData: { requestId: reqId, decision },
    });

    return { ok: true, status: decision } as T;
  }

  // ---- /fuel ----
  if (pathname === '/fuel' && method === 'GET') {
    const [allFuel, allVehicles, allCats] = await Promise.all([
      listCollection<FuelLogRow>('pmt_fuel_logs'),
      listCollection<VehicleRecord>('pmt_vehicles'),
      listCollection<VehicleCategory>('pmt_categories'),
    ]);
    const vehMap = new Map(allVehicles.map((v) => [v.id, v]));
    const catMap = new Map(allCats.map((c) => [c.id, c]));

    const vFilter = params.get('vehicleId') ? Number(params.get('vehicleId')) : null;
    const cFilter = params.get('categoryId') ? Number(params.get('categoryId')) : null;
    const uFilter = params.get('userId') ? Number(params.get('userId')) : null;
    const fromFilter = params.get('from') || '';
    const toFilter = params.get('to') || '';

    const filtered = allFuel
      .filter((f) => {
        const v = vehMap.get(f.vehicleId);
        if (!v || !canAccessCategory(user, v.categoryId)) return false;
        if (vFilter && f.vehicleId !== vFilter) return false;
        if (cFilter && v.categoryId !== cFilter) return false;
        if (uFilter && f.recordedById !== uFilter) return false;
        if (fromFilter && f.fueledAt.slice(0, 10) < fromFilter) return false;
        if (toFilter && f.fueledAt.slice(0, 10) > toFilter) return false;
        return true;
      })
      .sort((a, b) => b.fueledAt.localeCompare(a.fueledAt));

    const totalLiters = filtered.reduce((acc, f) => acc + (Number(f.liters) || 0), 0);
    const totalCost = filtered.reduce((acc, f) => acc + (Number(f.totalValue) || 0), 0);
    const validKmL = filtered
      .map((f) => (f.calculatedKmPerL ? Number(f.calculatedKmPerL) : null))
      .filter((n): n is number => n !== null && Number.isFinite(n) && n > 0);
    const fleetAvgKmPerL =
      validKmL.length > 0
        ? Number((validKmL.reduce((a, b) => a + b, 0) / validKmL.length).toFixed(2))
        : null;

    return {
      summary: {
        totalLiters: Number(totalLiters.toFixed(2)),
        totalCost: Number(totalCost.toFixed(2)),
        fleetAvgKmPerL,
        entriesCount: filtered.length,
        anomalyCount: filtered.filter((f) => Boolean(f.anomalyNote)).length,
      },
      records: filtered.map((f) => {
        const v = vehMap.get(f.vehicleId);
        return {
          ...f,
          vehiclePrefix: v?.prefix || `#${f.vehicleId}`,
          vehicleModel: v ? `${v.brand} ${v.model}` : '',
          categoryName: v ? catMap.get(v.categoryId)?.name || '' : '',
        };
      }),
    } as T;
  }

  if (pathname === '/fuel' && method === 'POST') {
    assertPerm(user, 'recordFuel');
    const vehicleId = Number(body.vehicleId);
    const vehicle = await getDocById<VehicleRecord>('pmt_vehicles', String(vehicleId));
    if (!vehicle) throw new Error('Viatura não encontrada.');

    const odometerKm = Math.max(0, Math.round(Number(body.odometerKm) || 0));
    const liters = Number(body.liters) || 0;
    const totalValue = Number(body.totalValue) || 0;
    const station = String(body.station || '').trim();
    if (liters <= 0 || !station) throw new Error('Informe litros e posto/local de abastecimento.');

    const prevLogs = (await listCollection<FuelLogRow>('pmt_fuel_logs'))
      .filter((f) => f.vehicleId === vehicleId)
      .sort((a, b) => b.odometerKm - a.odometerKm);

    let calculatedKmPerL: string | null = null;
    let anomalyNote: string | null = null;
    const prev = prevLogs[0];
    if (prev) {
      const deltaKm = odometerKm - prev.odometerKm;
      if (deltaKm <= 0) {
        anomalyNote = 'Odômetro informado menor ou igual ao abastecimento anterior.';
      } else {
        const kmL = deltaKm / liters;
        calculatedKmPerL = kmL.toFixed(2);
        if (kmL < 1.5 || kmL > 28) {
          anomalyNote = `Consumo fora da faixa esperada (${kmL.toFixed(2)} km/L).`;
        }
      }
    }

    const id = generateNumericId();
    const now = nowIso();
    const row: FuelLogRow = {
      id,
      vehicleId,
      fueledAt: String(body.fueledAt || now).slice(0, 40),
      odometerKm,
      liters: liters.toFixed(2),
      totalValue: totalValue.toFixed(2),
      station: station.slice(0, 120),
      recordedById: user.id,
      recordedByName: formatActorLabel(user).slice(0, 120),
      calculatedKmPerL,
      anomalyNote,
      notes: body.notes ? String(body.notes).trim().slice(0, 1000) : null,
      attachmentUrl: body.attachmentUrl ? String(body.attachmentUrl).slice(0, 260000) : null,
      isDemo: vehicle.isDemo,
      createdAt: now,
    };

    await createDocById('pmt_fuel_logs', String(id), row);
    if (odometerKm > vehicle.currentKm) {
      await patchDocById('pmt_vehicles', String(vehicleId), { currentKm: odometerKm, updatedAt: now });
    }
    await writeAudit({
      entityType: 'vehicle',
      entityId: vehicleId,
      action: 'record_fuel',
      actor: user,
      newData: { liters: row.liters, odometerKm, station: row.station },
    });
    return row as T;
  }

  // ---- /maintenance/plans & /maintenance/logs ----
  if (pathname === '/maintenance/plans' && method === 'GET') {
    const [plans, allVehicles, allCats, allUsers] = await Promise.all([
      listCollection<MaintenancePlanRow>('pmt_maintenance_plans'),
      listCollection<VehicleRecord>('pmt_vehicles'),
      listCollection<VehicleCategory>('pmt_categories'),
      listCollection<AppUser>('pmt_users'),
    ]);
    const vehMap = new Map(allVehicles.map((v) => [v.id, v]));
    const catMap = new Map(allCats.map((c) => [c.id, c]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const views: MaintenancePlanView[] = plans
      .filter((p) => p.isActive)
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
          vehiclePrefix: veh?.prefix ?? null,
          vehicleCurrentKm: veh?.currentKm ?? null,
          categoryName: cat?.name ?? null,
          responsibleName: resp ? formatActorLabel(resp) : null,
          ...state,
        };
      });

    return views as T;
  }

  if (pathname === '/maintenance/plans' && method === 'POST') {
    assertPerm(user, 'recordMaintenance');
    const name = String(body.name || '').trim();
    if (name.length < 2) throw new Error('Informe o nome do plano preventivo.');
    const intervalMonths = body.intervalMonths ? Number(body.intervalMonths) : null;
    const intervalDays = body.intervalDays ? Number(body.intervalDays) : null;
    const intervalKm = body.intervalKm ? Number(body.intervalKm) : null;
    const lastExecutionDate = body.lastExecutionDate ? String(body.lastExecutionDate).slice(0, 40) : null;
    const lastExecutionKm =
      body.lastExecutionKm !== null && body.lastExecutionKm !== undefined && body.lastExecutionKm !== ''
        ? Math.max(0, Math.round(Number(body.lastExecutionKm)))
        : null;

    const id = generateNumericId();
    const now = nowIso();
    const row: MaintenancePlanRow = {
      id,
      name: name.slice(0, 140),
      description: body.description ? String(body.description).trim().slice(0, 600) : null,
      vehicleId: body.vehicleId ? Number(body.vehicleId) : null,
      categoryId: body.categoryId ? Number(body.categoryId) : null,
      intervalMonths,
      intervalDays,
      intervalKm,
      alertLeadDays: Math.max(0, Math.round(Number(body.alertLeadDays) || 15)),
      alertLeadKm: Math.max(0, Math.round(Number(body.alertLeadKm) || 500)),
      lastExecutionDate,
      lastExecutionKm,
      nextDueDate: calculateNextDueDate(lastExecutionDate, intervalMonths, intervalDays),
      nextDueKm: calculateNextDueKm(lastExecutionKm, intervalKm),
      responsibleUserId: body.responsibleUserId ? Number(body.responsibleUserId) : null,
      statusOverride: null,
      isActive: true,
      isDemo: false,
      createdAt: now,
      updatedAt: now,
    };
    await createDocById('pmt_maintenance_plans', String(id), row);
    await writeAudit({
      entityType: 'maintenance_plan',
      entityId: id,
      action: 'create_maintenance_plan',
      actor: user,
      newData: { name: row.name, vehicleId: row.vehicleId, categoryId: row.categoryId },
    });
    return row as T;
  }

  const execPlanMatch = pathname.match(/^\/maintenance\/plans\/(\d+)\/execute$/);
  if (execPlanMatch && method === 'POST') {
    const planId = Number(execPlanMatch[1]);
    const plan = await getDocById<MaintenancePlanRow>('pmt_maintenance_plans', String(planId));
    if (!plan) throw new Error('Plano preventivo não encontrado.');

    const vehicleId = Number(body.vehicleId || plan.vehicleId);
    const vehicle = await getDocById<VehicleRecord>('pmt_vehicles', String(vehicleId));
    if (!vehicle) throw new Error('Viatura não encontrada.');

    const serviceDate = String(body.serviceDate || nowIso().slice(0, 10)).slice(0, 40);
    const serviceKm = Math.max(0, Math.round(Number(body.serviceKm) || vehicle.currentKm));
    const notes = String(body.notes || '').trim();
    const cost =
      body.cost !== null && body.cost !== undefined && body.cost !== ''
        ? Number(body.cost).toFixed(2)
        : null;
    const attachmentUrl = body.attachmentUrl ? String(body.attachmentUrl).slice(0, 260000) : null;
    const now = nowIso();

    if (hasPermission(user, 'recordMaintenance') || hasPermission(user, 'approveRequests')) {
      const logId = generateNumericId();
      await createDocById('pmt_maintenance_logs', String(logId), {
        id: logId,
        planId,
        vehicleId,
        serviceName: plan.name.slice(0, 160),
        serviceDate,
        serviceKm,
        cost,
        performedById: user.id,
        performedByName: formatActorLabel(user).slice(0, 120),
        approvedById: user.id,
        approvedByName: formatActorLabel(user).slice(0, 120),
        notes: notes ? notes.slice(0, 1000) : null,
        attachmentUrl,
        isDemo: vehicle.isDemo,
        createdAt: now,
      } satisfies MaintenanceLogRow);

      await patchDocById('pmt_maintenance_plans', String(planId), {
        lastExecutionDate: serviceDate,
        lastExecutionKm: serviceKm,
        nextDueDate: calculateNextDueDate(serviceDate, plan.intervalMonths, plan.intervalDays),
        nextDueKm: calculateNextDueKm(serviceKm, plan.intervalKm),
        statusOverride: null,
        updatedAt: now,
      });

      if (serviceKm > vehicle.currentKm) {
        await patchDocById('pmt_vehicles', String(vehicleId), { currentKm: serviceKm, updatedAt: now });
      }

      await writeAudit({
        entityType: 'vehicle',
        entityId: vehicleId,
        action: 'execute_maintenance',
        actor: user,
        justification: notes || null,
        newData: { planId, serviceName: plan.name, serviceDate, serviceKm },
      });
      return { mode: 'executed' } as T;
    }

    // Without direct maintenance permission -> create change request for approval
    assertPerm(user, 'requestChanges');
    const reqId = generateNumericId();
    await createDocById('pmt_change_requests', String(reqId), {
      id: reqId,
      vehicleId,
      requestType: 'maintenance',
      fieldName: 'maintenance_plan',
      currentValue: { planId, lastExecutionDate: plan.lastExecutionDate, lastExecutionKm: plan.lastExecutionKm },
      proposedValue: { planId, serviceName: plan.name, serviceDate, serviceKm, cost },
      justification: (notes || `Execução do plano ${plan.name}`).slice(0, 1500),
      attachmentUrl,
      status: 'pendente',
      requestedById: user.id,
      requestedByName: formatActorLabel(user).slice(0, 120),
      reviewedById: null,
      reviewedByName: null,
      decisionJustification: null,
      offlineClientId: null,
      requestedAt: now,
      reviewedAt: null,
      isDemo: vehicle.isDemo,
    } satisfies ChangeRequestRow);

    await patchDocById('pmt_maintenance_plans', String(planId), {
      statusOverride: 'aguardando_aprovacao',
      updatedAt: now,
    });

    return {
      mode: 'pending_approval',
      message: 'Execução enviada para aprovação do Chefe/Adjunto antes de atualizar o vencimento.',
    } as T;
  }

  if (pathname === '/maintenance/logs' && method === 'GET') {
    const [logs, allVehicles] = await Promise.all([
      listCollection<MaintenanceLogRow>('pmt_maintenance_logs'),
      listCollection<VehicleRecord>('pmt_vehicles'),
    ]);
    const vehMap = new Map(allVehicles.map((v) => [v.id, v]));
    return logs
      .filter((l) => {
        const v = vehMap.get(l.vehicleId);
        return v ? canAccessCategory(user, v.categoryId) : false;
      })
      .sort((a, b) => b.serviceDate.localeCompare(a.serviceDate))
      .map((l) => {
        const v = vehMap.get(l.vehicleId);
        return {
          ...l,
          vehiclePrefix: v?.prefix || `#${l.vehicleId}`,
          vehicleModel: v ? `${v.brand} ${v.model}` : '',
        };
      }) as T;
  }

  // ---- /reports/data & /audit ----
  if (pathname === '/reports/data' && method === 'GET') {
    assertPerm(user, 'accessReports');
    const [allVehicles, allCats, allStatuses, allUsers, allFuel, allPlans, allMLogs] =
      await Promise.all([
        listCollection<VehicleRecord>('pmt_vehicles'),
        listCollection<VehicleCategory>('pmt_categories'),
        listCollection<VehicleStatusConfig>('pmt_statuses'),
        listCollection<AppUser>('pmt_users'),
        listCollection<FuelLogRow>('pmt_fuel_logs'),
        listCollection<MaintenancePlanRow>('pmt_maintenance_plans'),
        listCollection<MaintenanceLogRow>('pmt_maintenance_logs'),
      ]);

    const catMap = new Map(allCats.map((c) => [c.id, c]));
    const stMap = new Map(allStatuses.map((s) => [s.slug, s]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const cFilter = params.get('categoryId') ? Number(params.get('categoryId')) : null;
    const vFilter = params.get('vehicleId') ? Number(params.get('vehicleId')) : null;
    const stFilter = params.get('status') || '';
    const rFilter = params.get('responsibleId') ? Number(params.get('responsibleId')) : null;
    const from = params.get('from') || '';
    const to = params.get('to') || '';

    const filtVehicles = allVehicles
      .filter((v) => canAccessCategory(user, v.categoryId))
      .filter((v) => (!cFilter ? true : v.categoryId === cFilter))
      .filter((v) => (!vFilter ? true : v.id === vFilter))
      .filter((v) => (!stFilter ? true : v.statusSlug === stFilter))
      .filter((v) => (!rFilter ? true : v.sponsorUserId === rFilter));

    const vSet = new Set(filtVehicles.map((v) => v.id));
    const vMap = new Map(filtVehicles.map((v) => [v.id, v]));

    return {
      generatedAt: nowIso(),
      vehicles: filtVehicles.map((v) => ({
        id: v.id,
        prefix: v.prefix,
        category: catMap.get(v.categoryId)?.name || '',
        brandModel: `${v.brand} ${v.model}`,
        year: v.year,
        plate: v.plate || '—',
        assetNumber: v.assetNumber || '—',
        currentKm: v.currentKm,
        status: stMap.get(v.statusSlug)?.label || v.statusSlug,
        sponsor: v.sponsorUserId ? formatActorLabel(userMap.get(v.sponsorUserId)!) : '—',
        isDemo: v.isDemo,
      })),
      fuel: allFuel
        .filter((f) => vSet.has(f.vehicleId))
        .filter((f) => (!from || f.fueledAt.slice(0, 10) >= from) && (!to || f.fueledAt.slice(0, 10) <= to))
        .map((f) => ({
          id: f.id,
          date: f.fueledAt.slice(0, 10),
          vehiclePrefix: vMap.get(f.vehicleId)?.prefix || '',
          odometerKm: f.odometerKm,
          liters: Number(f.liters) || 0,
          totalValue: Number(f.totalValue) || 0,
          kmPerL: f.calculatedKmPerL ? Number(f.calculatedKmPerL) : null,
          station: f.station,
          recordedBy: f.recordedByName,
          anomalyNote: f.anomalyNote || '',
        })),
      maintenancePlans: allPlans
        .filter((p) => p.isActive && (!p.vehicleId || vSet.has(p.vehicleId)))
        .map((p) => {
          const veh = p.vehicleId ? vMap.get(p.vehicleId) : null;
          const st = computeMaintenancePlanState(p, veh ? veh.currentKm : null);
          const resp = p.responsibleUserId ? userMap.get(p.responsibleUserId) : null;
          return {
            id: p.id,
            name: p.name,
            vehiclePrefix: veh?.prefix || catMap.get(p.categoryId || 0)?.name || 'Categoria',
            nextDueDate: p.nextDueDate,
            nextDueKm: p.nextDueKm,
            computedStatus: st.computedStatus,
            responsibleName: resp ? formatActorLabel(resp) : '—',
          };
        }),
      maintenanceLogs: allMLogs
        .filter((m) => vSet.has(m.vehicleId))
        .filter((m) => (!from || m.serviceDate.slice(0, 10) >= from) && (!to || m.serviceDate.slice(0, 10) <= to))
        .map((m) => ({
          id: m.id,
          date: m.serviceDate.slice(0, 10),
          vehiclePrefix: vMap.get(m.vehicleId)?.prefix || '',
          serviceName: m.serviceName,
          serviceKm: m.serviceKm,
          cost: m.cost ? Number(m.cost) : 0,
          performedBy: m.performedByName,
          notes: m.notes || '',
        })),
    } as T;
  }

  if (pathname === '/audit' && method === 'GET') {
    assertPerm(user, 'accessReports');
    const logs = await listCollection<AuditLogRow>('pmt_audit_logs');
    logs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return logs.slice(0, 300) as T;
  }

  // ---- /notifications & /push/subscribe ----
  if (pathname === '/notifications' && method === 'GET') {
    const allNotifs = await listCollection<NotificationRow>('pmt_notifications');
    return allNotifs
      .filter((n) => n.userId === user.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 50) as T;
  }

  if (pathname === '/notifications/read-all' && method === 'POST') {
    const allNotifs = await listCollection<NotificationRow>('pmt_notifications');
    const unread = allNotifs.filter((n) => n.userId === user.id && !n.isRead);
    await Promise.all(
      unread.map((n) => patchDocById('pmt_notifications', String(n.id), { isRead: true }))
    );
    return { ok: true } as T;
  }

  if (pathname === '/push/subscribe' && method === 'POST') {
    return { ok: true } as T;
  }

  // ---- /backup/export ----
  if (pathname === '/backup/export' && method === 'GET') {
    assertPerm(user, 'manageSettings');
    const [
      vehicleCategories,
      vehicleStatuses,
      usersList,
      vehiclesList,
      vehicleDocuments,
      odometerLogs,
      fuelLogs,
      maintenancePlans,
      maintenanceLogs,
      statusHistory,
      changeRequests,
      auditLogs,
    ] = await Promise.all([
      listCollection('pmt_categories'),
      listCollection('pmt_statuses'),
      listCollection('pmt_users'),
      listCollection('pmt_vehicles'),
      listCollection('pmt_vehicle_documents'),
      listCollection('pmt_odometer_logs'),
      listCollection('pmt_fuel_logs'),
      listCollection('pmt_maintenance_plans'),
      listCollection('pmt_maintenance_logs'),
      listCollection('pmt_status_history'),
      listCollection('pmt_change_requests'),
      listCollection('pmt_audit_logs'),
    ]);

    await writeAudit({
      entityType: 'backup',
      action: 'export_full_backup',
      actor: user,
      newData: { vehicles: vehiclesList.length, users: usersList.length },
    });

    return {
      exportedAt: nowIso(),
      system: 'SIGA-PMT',
      storage: 'Firebase Firestore',
      tables: {
        vehicleCategories,
        vehicleStatuses,
        users: usersList,
        vehicles: vehiclesList,
        vehicleDocuments,
        odometerLogs,
        fuelLogs,
        maintenancePlans,
        maintenanceLogs,
        statusHistory,
        changeRequests,
        auditLogs,
      },
    } as T;
  }

  // ---- /demo/seed & /demo/clear ----
  if (pathname === '/demo/seed' && method === 'POST') {
    assertPerm(user, 'manageSettings');
    const existingVehicles = await listCollection<VehicleRecord>('pmt_vehicles');
    if (existingVehicles.some((v) => v.isDemo)) {
      return { ok: true, message: 'Dados demonstrativos já estão carregados.' } as T;
    }

    const now = nowIso();
    const demoVehicles: VehicleRecord[] = [
      {
        id: generateNumericId(),
        prefix: 'EB-5T-01',
        categoryId: 1,
        brand: 'Mercedes-Benz',
        model: 'Atego 1725 4x4',
        year: 2021,
        plate: 'QRT-5011',
        assetNumber: 'BMP-501142',
        fuelType: 'Diesel S10',
        currentKm: 48250,
        statusSlug: 'disponivel',
        sponsorUserId: user.id,
        photos: [],
        notes: 'Viatura 5 Ton. pronta para emprego operacional (registro demonstrativo).',
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: generateNumericId() + 1,
        prefix: 'EB-MR-04',
        categoryId: 2,
        brand: 'Agrale',
        model: 'Marruá AM21 4x4',
        year: 2022,
        plate: 'QRT-2104',
        assetNumber: 'BMP-210488',
        fuelType: 'Diesel S10',
        currentKm: 31400,
        statusSlug: 'em_manutencao',
        sponsorUserId: user.id,
        photos: [],
        notes: 'Revisão preventiva de suspensão em andamento (registro demonstrativo).',
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: generateNumericId() + 2,
        prefix: 'ADM-CV-02',
        categoryId: 3,
        brand: 'Toyota',
        model: 'Corolla GLi Administrativo',
        year: 2023,
        plate: 'RTA-8D22',
        assetNumber: 'BMP-330219',
        fuelType: 'Flex / Gasolina',
        currentKm: 19620,
        statusSlug: 'disponivel',
        sponsorUserId: user.id,
        photos: [],
        notes: 'Viatura administrativa do comando (registro demonstrativo).',
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: generateNumericId() + 3,
        prefix: 'PMT-AP-01',
        categoryId: 4,
        brand: 'Ford',
        model: 'Ranger XL 4x4 Oficina',
        year: 2020,
        plate: 'QRS-9A10',
        assetNumber: 'BMP-440105',
        fuelType: 'Diesel S10',
        currentKm: 62800,
        statusSlug: 'disponivel',
        sponsorUserId: user.id,
        photos: [],
        notes: 'Viatura de socorro e apoio mecânico do PMT (registro demonstrativo).',
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
    ];

    await Promise.all(demoVehicles.map((v) => createDocById('pmt_vehicles', String(v.id), v)));

    const planId = generateNumericId() + 5;
    await createDocById('pmt_maintenance_plans', String(planId), {
      id: planId,
      name: 'Troca de óleo do motor e filtros',
      description: 'Revisão periódica padrão PMT (registro demonstrativo).',
      vehicleId: demoVehicles[0].id,
      categoryId: null,
      intervalMonths: 6,
      intervalDays: null,
      intervalKm: 10000,
      alertLeadDays: 15,
      alertLeadKm: 500,
      lastExecutionDate: '2026-06-01',
      lastExecutionKm: 39000,
      nextDueDate: '2026-12-01',
      nextDueKm: 49000,
      responsibleUserId: user.id,
      statusOverride: null,
      isActive: true,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    } satisfies MaintenancePlanRow);

    await writeAudit({
      entityType: 'demo',
      action: 'seed_demo_fleet',
      actor: user,
      newData: { count: demoVehicles.length },
      isDemo: true,
    });

    return { ok: true, count: demoVehicles.length } as T;
  }

  if (pathname === '/demo/clear' && method === 'DELETE') {
    assertPerm(user, 'manageSettings');
    const demoCollections = [
      'pmt_vehicles',
      'pmt_odometer_logs',
      'pmt_fuel_logs',
      'pmt_maintenance_plans',
      'pmt_maintenance_logs',
      'pmt_status_history',
      'pmt_change_requests',
    ];
    for (const colName of demoCollections) {
      const snap = await getDocs(query(collection(db, colName), where('isDemo', '==', true), limit(500)));
      await Promise.all(snap.docs.map((d) => removeDocById(colName, d.id)));
    }
    await writeAudit({
      entityType: 'demo',
      action: 'clear_demo_fleet',
      actor: user,
    });
    return { ok: true } as T;
  }

  throw new Error(`Operação não suportada (${method} ${pathname}).`);
}
