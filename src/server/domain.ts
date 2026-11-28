import * as webpush from 'web-push';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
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
  vehicleStatuses,
  vehicles,
} from '../db/schema.ts';
import type { DbUser } from '../middleware/auth.ts';
import {
  DEFAULT_NOTIFICATION_PREFS,
  DEFAULT_PERMISSIONS_BY_ROLE,
  type MaintenancePlanView,
} from '../types/fleet.ts';

// Configure Web Push only if VAPID keys are explicitly provided in environment
const vapidPublicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
const vapidSubject = process.env.VAPID_SUBJECT?.trim() || 'mailto:pmt@batalhao.local';

export const isPushConfigured = Boolean(vapidPublicKey && vapidPrivateKey);

if (isPushConfigured) {
  try {
    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
  } catch (err) {
    console.error('Failed to configure Web Push VAPID details:', err);
  }
}

export function getVapidPublicKey(): string | null {
  return isPushConfigured ? vapidPublicKey : null;
}

/**
 * Adds exact calendar months (e.g., 2026-11-27 + 3 months => 2027-02-27;
 * 2026-01-31 + 1 month => 2026-02-28).
 */
export function addCalendarMonths(isoDate: string, months: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const [year, month, day] = parts;
  const targetMonthIndex = month - 1 + months;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(
    Date.UTC(targetYear, normalizedMonth + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);
  const mm = String(normalizedMonth + 1).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

export function addCalendarDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function calculateNextDueDate(
  baseDate: string | null | undefined,
  intervalMonths: number | null | undefined,
  intervalDays: number | null | undefined
): string | null {
  if (!baseDate) return null;
  let result = baseDate;
  let changed = false;
  if (intervalMonths && intervalMonths > 0) {
    result = addCalendarMonths(result, intervalMonths);
    changed = true;
  }
  if (intervalDays && intervalDays > 0) {
    result = addCalendarDays(result, intervalDays);
    changed = true;
  }
  return changed ? result : null;
}

export function calculateNextDueKm(
  baseKm: number | null | undefined,
  intervalKm: number | null | undefined
): number | null {
  if (baseKm === null || baseKm === undefined || !intervalKm || intervalKm <= 0) {
    return null;
  }
  return baseKm + intervalKm;
}

export function diffDaysFromToday(targetIsoDate: string): number {
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const parts = targetIsoDate.split('-').map(Number);
  if (parts.length !== 3) return 0;
  const targetUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  return Math.round((targetUtc - todayUtc) / (1000 * 60 * 60 * 24));
}

export function computeMaintenancePlanState(
  plan: typeof maintenancePlans.$inferSelect,
  vehicleCurrentKm: number | null
): {
  computedStatus: MaintenancePlanView['computedStatus'];
  daysRemaining: number | null;
  kmRemaining: number | null;
} {
  const daysRemaining = plan.nextDueDate
    ? diffDaysFromToday(plan.nextDueDate)
    : null;
  const kmRemaining =
    plan.nextDueKm !== null && vehicleCurrentKm !== null
      ? plan.nextDueKm - vehicleCurrentKm
      : null;

  if (
    plan.statusOverride === 'aguardando_aprovacao' ||
    plan.statusOverride === 'aguardando_execucao'
  ) {
    return {
      computedStatus: plan.statusOverride,
      daysRemaining,
      kmRemaining,
    };
  }

  const isDateOverdue = daysRemaining !== null && daysRemaining < 0;
  const isKmOverdue = kmRemaining !== null && kmRemaining <= 0;

  if (isDateOverdue || isKmOverdue) {
    return { computedStatus: 'vencida', daysRemaining, kmRemaining };
  }

  const isDateSoon =
    daysRemaining !== null && daysRemaining <= (plan.alertLeadDays ?? 15);
  const isKmSoon =
    kmRemaining !== null && kmRemaining <= (plan.alertLeadKm ?? 500);

  if (isDateSoon || isKmSoon) {
    return { computedStatus: 'proxima_vencimento', daysRemaining, kmRemaining };
  }

  return { computedStatus: 'em_dia', daysRemaining, kmRemaining };
}

export function formatActorLabel(user: Pick<DbUser, 'rank' | 'warName' | 'fullName' | 'email'>): string {
  const name = user.warName || user.fullName || user.email;
  return user.rank ? `${user.rank} ${name}` : name;
}

export async function writeAuditLog(params: {
  entityType: string;
  entityId?: string | number | null;
  action: string;
  actor: DbUser;
  previousData?: unknown;
  newData?: unknown;
  justification?: string | null;
  approvalRequestId?: number | null;
}) {
  try {
    await db.insert(auditLogs).values({
      entityType: params.entityType,
      entityId:
        params.entityId !== undefined && params.entityId !== null
          ? String(params.entityId)
          : null,
      action: params.action,
      actorUserId: params.actor.id,
      actorLabel: formatActorLabel(params.actor),
      previousData: params.previousData ?? null,
      newData: params.newData ?? null,
      justification: params.justification ?? null,
      approvalRequestId: params.approvalRequestId ?? null,
    });
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}

export async function notifyUsers(params: {
  userIds: number[];
  type: string;
  title: string;
  message: string;
  linkPath?: string;
  dedupeKey?: string;
}) {
  const uniqueIds = Array.from(new Set(params.userIds.filter((id) => id > 0)));
  if (uniqueIds.length === 0) return;

  try {
    const targetUsers = await db
      .select()
      .from(users)
      .where(and(inArray(users.id, uniqueIds), eq(users.isActive, true)));

    for (const target of targetUsers) {
      // Respect user notification preferences
      const prefs = target.notificationPrefs;
      if (params.type.includes('request') && prefs && prefs.requests === false) continue;
      if (params.type.includes('maintenance') && prefs && prefs.maintenance === false) continue;
      if (params.type === 'vehicle_updated' && prefs && prefs.statusChanges === false) continue;
      if (params.type === 'fuel_anomaly' && prefs && prefs.fuelAnomalies === false) continue;

      if (params.dedupeKey) {
        const existing = await db
          .select({ id: notifications.id })
          .from(notifications)
          .where(
            and(
              eq(notifications.userId, target.id),
              eq(notifications.dedupeKey, params.dedupeKey)
            )
          )
          .limit(1);
        if (existing.length > 0) continue;
      }

      await db.insert(notifications).values({
        userId: target.id,
        type: params.type,
        title: params.title,
        message: params.message,
        linkPath: params.linkPath ?? null,
        dedupeKey: params.dedupeKey ?? null,
      });

      // Emit Web Push if VAPID keys are configured and user opted in
      if (isPushConfigured && prefs?.pushEnabled) {
        const subs = await db
          .select()
          .from(pushSubscriptions)
          .where(
            and(
              eq(pushSubscriptions.userId, target.id),
              eq(pushSubscriptions.isActive, true)
            )
          );

        const payload = JSON.stringify({
          title: params.title,
          body: params.message,
          url: params.linkPath || '/',
          tag: params.dedupeKey || params.type,
        });

        for (const sub of subs) {
          try {
            await webpush.sendNotification(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              payload
            );
          } catch (pushErr: unknown) {
            const statusCode =
              typeof pushErr === 'object' && pushErr !== null && 'statusCode' in pushErr
                ? Number((pushErr as { statusCode?: number }).statusCode)
                : 0;
            if (statusCode === 404 || statusCode === 410) {
              await db
                .update(pushSubscriptions)
                .set({ isActive: false })
                .where(eq(pushSubscriptions.id, sub.id));
            }
          }
        }
      }
    }
  } catch (err) {
    console.error('Failed to dispatch notifications:', err);
  }
}

export async function getApproverUserIds(): Promise<number[]> {
  const allActive = await db
    .select()
    .from(users)
    .where(eq(users.isActive, true));
  return allActive
    .filter((u) => u.role === 'chefe' || u.permissions?.approveRequests)
    .map((u) => u.id);
}

let defaultsBootstrapped = false;

export async function ensureSystemDefaults() {
  if (defaultsBootstrapped) return;
  try {
    const existingCats = await db.select({ id: vehicleCategories.id }).from(vehicleCategories).limit(1);
    if (existingCats.length === 0) {
      await db
        .insert(vehicleCategories)
        .values([
          {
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
        ])
        .onConflictDoNothing();
    }

    const existingStatuses = await db.select({ id: vehicleStatuses.id }).from(vehicleStatuses).limit(1);
    if (existingStatuses.length === 0) {
      await db
        .insert(vehicleStatuses)
        .values([
          {
            slug: 'disponivel',
            label: 'Disponível',
            groupType: 'available',
            colorToken: 'emerald',
            displayOrder: 1,
            isActive: true,
          },
          {
            slug: 'em_manutencao',
            label: 'Em manutenção',
            groupType: 'maintenance',
            colorToken: 'amber',
            displayOrder: 2,
            isActive: true,
          },
          {
            slug: 'aguardando_pecas',
            label: 'Aguardando peças',
            groupType: 'maintenance',
            colorToken: 'amber',
            displayOrder: 3,
            isActive: true,
          },
          {
            slug: 'em_avaliacao',
            label: 'Em avaliação',
            groupType: 'maintenance',
            colorToken: 'sky',
            displayOrder: 4,
            isActive: true,
          },
          {
            slug: 'indisponivel',
            label: 'Indisponível',
            groupType: 'unavailable',
            colorToken: 'red',
            displayOrder: 5,
            isActive: true,
          },
        ])
        .onConflictDoNothing();
    }

    const existingChefe = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, 'chefe'))
      .limit(1);

    if (existingChefe.length === 0) {
      await db
        .insert(users)
        .values({
          username: 'chefe',
          email: 'chefe@pmt.local',
          passwordHash: null,
          fullName: 'Chefe do PMT',
          warName: 'Chefe',
          rank: 'Chefe PMT',
          role: 'chefe',
          isActive: true,
          permissions: DEFAULT_PERMISSIONS_BY_ROLE.chefe,
          notificationPrefs: DEFAULT_NOTIFICATION_PREFS,
        })
        .onConflictDoNothing();
    }

    defaultsBootstrapped = true;
  } catch (err) {
    console.error('Failed to bootstrap default categories/statuses:', err);
    throw new Error('Erro ao inicializar tabelas de referência do sistema.', { cause: err });
  }
}

export async function syncMaintenanceAlerts() {
  try {
    const activePlans = await db
      .select()
      .from(maintenancePlans)
      .where(eq(maintenancePlans.isActive, true));

    if (activePlans.length === 0) return;

    const allVehicles = await db.select().from(vehicles);
    const vehicleById = new Map(allVehicles.map((v) => [v.id, v]));
    const approverIds = await getApproverUserIds();
    const todayKey = new Date().toISOString().slice(0, 7); // YYYY-MM dedupe window

    for (const plan of activePlans) {
      const veh = plan.vehicleId ? vehicleById.get(plan.vehicleId) : null;
      const state = computeMaintenancePlanState(plan, veh ? veh.currentKm : null);
      if (state.computedStatus !== 'vencida' && state.computedStatus !== 'proxima_vencimento') {
        continue;
      }

      const recipients = [...approverIds];
      if (plan.responsibleUserId) recipients.push(plan.responsibleUserId);
      if (veh?.sponsorUserId) recipients.push(veh.sponsorUserId);

      const prefixLabel = veh ? `Vtr ${veh.prefix}` : 'Plano de categoria';
      const isOverdue = state.computedStatus === 'vencida';
      const dedupeKey = `maint:${plan.id}:${state.computedStatus}:${todayKey}`;

      await notifyUsers({
        userIds: recipients,
        type: isOverdue ? 'maintenance_overdue' : 'maintenance_due_soon',
        title: isOverdue
          ? `Manutenção vencida — ${prefixLabel}`
          : `Manutenção próxima do vencimento — ${prefixLabel}`,
        message: `${plan.name}${plan.nextDueDate ? ` · Prazo: ${plan.nextDueDate}` : ''}${plan.nextDueKm ? ` · Limite: ${plan.nextDueKm.toLocaleString('pt-BR')} km` : ''}`,
        linkPath: veh ? `/viaturas/${veh.id}` : '/manutencao',
        dedupeKey,
      });
    }
  } catch (err) {
    console.error('Maintenance alert sync failed:', err);
  }
}

export async function evaluateFuelEntry(
  vehicleId: number,
  odometerKm: number,
  liters: number
): Promise<{ calculatedKmPerL: string | null; anomalyNote: string | null }> {
  const history = await db
    .select()
    .from(fuelLogs)
    .where(eq(fuelLogs.vehicleId, vehicleId))
    .orderBy(desc(fuelLogs.fueledAt), desc(fuelLogs.id))
    .limit(12);

  if (history.length === 0) {
    return { calculatedKmPerL: null, anomalyNote: null };
  }

  const last = history[0];
  const deltaKm = odometerKm - last.odometerKm;
  if (deltaKm < 0) {
    return {
      calculatedKmPerL: null,
      anomalyNote: `Possível inconsistência de hodômetro: leitura informada (${odometerKm.toLocaleString('pt-BR')} km) inferior ao último abastecimento (${last.odometerKm.toLocaleString('pt-BR')} km). Requer conferência.`,
    };
  }
  if (deltaKm === 0 || liters <= 0) {
    return { calculatedKmPerL: null, anomalyNote: null };
  }

  const kmPerL = deltaKm / liters;
  const formatted = kmPerL.toFixed(2);

  const validPrev = history
    .map((h) => (h.calculatedKmPerL ? Number(h.calculatedKmPerL) : null))
    .filter((v): v is number => v !== null && v > 0);

  if (validPrev.length >= 2) {
    const avg = validPrev.reduce((a, b) => a + b, 0) / validPrev.length;
    if (kmPerL < avg * 0.65 || kmPerL > avg * 1.45) {
      return {
        calculatedKmPerL: formatted,
        anomalyNote: `Possível inconsistência de consumo: média calculada de ${formatted} km/L diverge do histórico recente da viatura (${avg.toFixed(2)} km/L). Recomenda-se verificação de registro ou rendimento.`,
      };
    }
  }

  return { calculatedKmPerL: formatted, anomalyNote: null };
}

export async function seedDemoFleet(actor: DbUser) {
  await ensureSystemDefaults();

  const existingDemo = await db
    .select({ id: vehicles.id })
    .from(vehicles)
    .where(eq(vehicles.isDemo, true))
    .limit(1);

  if (existingDemo.length > 0) {
    return { alreadySeeded: true, createdCount: 0 };
  }

  const cats = await db.select().from(vehicleCategories);
  const bySlug = new Map(cats.map((c) => [c.slug, c]));

  const c5 = bySlug.get('5-ton') || cats[0];
  const cM = bySlug.get('marrua') || cats[0];
  const cC = bySlug.get('veiculos-civis') || cats[0];
  const cA = bySlug.get('apoio-manutencao') || cats[0];

  const today = new Date().toISOString().slice(0, 10);
  const twoMonthsAgo = addCalendarMonths(today, -2);
  const threeMonthsAgo = addCalendarMonths(today, -3);
  const fourMonthsAgo = addCalendarMonths(today, -4);

  const demoVehicles = [
    {
      prefix: 'DEMO-5T-01',
      categoryId: c5.id,
      brand: 'Volkswagen',
      model: 'Worker 15.210 4x4 (Fictício)',
      year: 2021,
      plate: null,
      assetNumber: 'EB-DEMO-001',
      fuelType: 'Diesel S10',
      currentKm: 42680,
      statusSlug: 'disponivel',
      sponsorUserId: actor.id,
      notes: 'REGISTRO DEMONSTRATIVO (FICTÍCIO) para avaliação da interface. Pode ser removido nas Configurações sem afetar dados reais.',
      isDemo: true,
      createdByUserId: actor.id,
    },
    {
      prefix: 'DEMO-5T-02',
      categoryId: c5.id,
      brand: 'Mercedes-Benz',
      model: 'Atego 1725 4x4 (Fictício)',
      year: 2020,
      plate: null,
      assetNumber: 'EB-DEMO-002',
      fuelType: 'Diesel S10',
      currentKm: 61420,
      statusSlug: 'em_manutencao',
      sponsorUserId: actor.id,
      notes: 'REGISTRO DEMONSTRATIVO (FICTÍCIO) em revisão preventiva.',
      isDemo: true,
      createdByUserId: actor.id,
    },
    {
      prefix: 'DEMO-MR-01',
      categoryId: cM.id,
      brand: 'Agrale',
      model: 'Marruá AM21 (Fictício)',
      year: 2022,
      plate: null,
      assetNumber: 'EB-DEMO-003',
      fuelType: 'Diesel S10',
      currentKm: 28940,
      statusSlug: 'disponivel',
      sponsorUserId: actor.id,
      notes: 'REGISTRO DEMONSTRATIVO (FICTÍCIO) de viatura tática 4x4.',
      isDemo: true,
      createdByUserId: actor.id,
    },
    {
      prefix: 'DEMO-MR-02',
      categoryId: cM.id,
      brand: 'Agrale',
      model: 'Marruá AM23 (Fictício)',
      year: 2019,
      plate: null,
      assetNumber: 'EB-DEMO-004',
      fuelType: 'Diesel S10',
      currentKm: 53110,
      statusSlug: 'aguardando_pecas',
      sponsorUserId: actor.id,
      notes: 'REGISTRO DEMONSTRATIVO (FICTÍCIO) aguardando conjunto de embreagem.',
      isDemo: true,
      createdByUserId: actor.id,
    },
    {
      prefix: 'DEMO-CV-01',
      categoryId: cC.id,
      brand: 'Toyota',
      model: 'Hilux CD 4x4 (Fictício)',
      year: 2023,
      plate: 'PMT-0A01',
      assetNumber: 'PAT-DEMO-005',
      fuelType: 'Diesel S10',
      currentKm: 19450,
      statusSlug: 'disponivel',
      sponsorUserId: actor.id,
      notes: 'REGISTRO DEMONSTRATIVO (FICTÍCIO) de viatura administrativa.',
      isDemo: true,
      createdByUserId: actor.id,
    },
    {
      prefix: 'DEMO-AP-01',
      categoryId: cA.id,
      brand: 'Iveco',
      model: 'Tector Oficina Móvel (Fictício)',
      year: 2021,
      plate: null,
      assetNumber: 'EB-DEMO-006',
      fuelType: 'Diesel S10',
      currentKm: 34200,
      statusSlug: 'indisponivel',
      sponsorUserId: actor.id,
      notes: 'REGISTRO DEMONSTRATIVO (FICTÍCIO) de viatura de apoio técnico.',
      isDemo: true,
      createdByUserId: actor.id,
    },
  ];

  const inserted = await db.insert(vehicles).values(demoVehicles).returning();

  // Seed odometer, status history, fuel, maintenance plans, and 1 pending request
  for (const v of inserted) {
    await db.insert(odometerLogs).values({
      vehicleId: v.id,
      previousKm: Math.max(0, v.currentKm - 480),
      newKm: v.currentKm,
      recordedByUserId: actor.id,
      approvedByUserId: actor.id,
      notes: 'Leitura demonstrativa inicial (fictícia).',
    });

    await db.insert(statusHistory).values({
      vehicleId: v.id,
      previousStatus: 'disponivel',
      newStatus: v.statusSlug,
      changedByUserId: actor.id,
      justification: 'Registro inicial de demonstração (dados fictícios).',
    });
  }

  const v1 = inserted[0];
  const v3 = inserted[2];
  const v5 = inserted[4];

  if (v1 && v3 && v5) {
    const now = Date.now();
    await db.insert(fuelLogs).values([
      {
        vehicleId: v1.id,
        fueledAt: new Date(now - 1000 * 60 * 60 * 24 * 18),
        odometerKm: 42020,
        liters: '145.00',
        totalValue: '884.50',
        station: 'Posto Interno PMT (Fictício)',
        recordedByUserId: actor.id,
        calculatedKmPerL: '3.95',
        notes: 'Abastecimento demonstrativo.',
        isDemo: true,
      },
      {
        vehicleId: v1.id,
        fueledAt: new Date(now - 1000 * 60 * 60 * 24 * 5),
        odometerKm: 42680,
        liters: '162.50',
        totalValue: '991.25',
        station: 'Posto Interno PMT (Fictício)',
        recordedByUserId: actor.id,
        calculatedKmPerL: '4.06',
        notes: 'Abastecimento demonstrativo.',
        isDemo: true,
      },
      {
        vehicleId: v3.id,
        fueledAt: new Date(now - 1000 * 60 * 60 * 24 * 10),
        odometerKm: 28480,
        liters: '64.00',
        totalValue: '390.40',
        station: 'Posto Interno PMT (Fictício)',
        recordedByUserId: actor.id,
        calculatedKmPerL: '7.60',
        notes: 'Abastecimento demonstrativo.',
        isDemo: true,
      },
      {
        vehicleId: v3.id,
        fueledAt: new Date(now - 1000 * 60 * 60 * 24 * 2),
        odometerKm: 28940,
        liters: '60.50',
        totalValue: '369.05',
        station: 'Posto Interno PMT (Fictício)',
        recordedByUserId: actor.id,
        calculatedKmPerL: '7.60',
        notes: 'Abastecimento demonstrativo.',
        isDemo: true,
      },
      {
        vehicleId: v5.id,
        fueledAt: new Date(now - 1000 * 60 * 60 * 24 * 4),
        odometerKm: 19450,
        liters: '52.00',
        totalValue: '317.20',
        station: 'Posto Credenciado (Fictício)',
        recordedByUserId: actor.id,
        calculatedKmPerL: '10.85',
        notes: 'Abastecimento demonstrativo.',
        isDemo: true,
      },
    ]);

    await db.insert(maintenancePlans).values([
      {
        name: 'Troca de óleo do motor e filtro',
        description: 'Plano preventivo trimestral (3 meses ou 5.000 km).',
        vehicleId: v1.id,
        intervalMonths: 3,
        intervalKm: 5000,
        alertLeadDays: 15,
        alertLeadKm: 500,
        lastExecutionDate: fourMonthsAgo,
        lastExecutionKm: 37500,
        nextDueDate: addCalendarMonths(fourMonthsAgo, 3), // Overdue
        nextDueKm: 42500, // Overdue
        responsibleUserId: actor.id,
        isActive: true,
        isDemo: true,
      },
      {
        name: 'Troca de óleo e inspeção de diferenciais',
        description: 'Plano preventivo de 3 meses com alerta de 15 dias.',
        vehicleId: v3.id,
        intervalMonths: 3,
        intervalKm: 5000,
        alertLeadDays: 15,
        alertLeadKm: 500,
        lastExecutionDate: addCalendarDays(threeMonthsAgo, 8),
        lastExecutionKm: 24300,
        nextDueDate: addCalendarDays(today, 8), // Due soon!
        nextDueKm: 29300,
        responsibleUserId: actor.id,
        isActive: true,
        isDemo: true,
      },
      {
        name: 'Revisão periódica e rodízio de pneus',
        description: 'Inspeção completa de freios, suspensão e pneus.',
        vehicleId: v5.id,
        intervalMonths: 6,
        intervalKm: 10000,
        alertLeadDays: 15,
        alertLeadKm: 1000,
        lastExecutionDate: twoMonthsAgo,
        lastExecutionKm: 15000,
        nextDueDate: addCalendarMonths(twoMonthsAgo, 6), // Up to date
        nextDueKm: 25000,
        responsibleUserId: actor.id,
        isActive: true,
        isDemo: true,
      },
    ]);

    await db.insert(changeRequests).values({
      vehicleId: v3.id,
      requestType: 'odometer',
      fieldName: 'currentKm',
      currentValue: { currentKm: v3.currentKm },
      proposedValue: { currentKm: v3.currentKm + 145 },
      justification: 'Atualização demonstrativa de hodômetro após deslocamento administrativo (registro fictício).',
      requestedByUserId: actor.id,
      status: 'pendente',
      isDemo: true,
    });
  }

  await writeAuditLog({
    entityType: 'vehicle',
    action: 'seed_demo_data',
    actor,
    newData: { createdVehicles: inserted.length },
    justification: 'Carga de dados demonstrativos fictícios para avaliação do sistema.',
  });

  return { alreadySeeded: false, createdCount: inserted.length };
}

export async function clearDemoFleet(actor: DbUser) {
  // Deleting demo vehicles cascades to their odometer/fuel/maintenance/status/request logs
  const deletedVehicles = await db
    .delete(vehicles)
    .where(eq(vehicles.isDemo, true))
    .returning({ id: vehicles.id });

  await db.delete(maintenancePlans).where(eq(maintenancePlans.isDemo, true));
  await db.delete(fuelLogs).where(eq(fuelLogs.isDemo, true));
  await db.delete(maintenanceLogs).where(eq(maintenanceLogs.isDemo, true));
  await db.delete(changeRequests).where(eq(changeRequests.isDemo, true));

  await writeAuditLog({
    entityType: 'vehicle',
    action: 'clear_demo_data',
    actor,
    previousData: { removedVehicles: deletedVehicles.length },
    justification: 'Remoção limpa dos dados demonstrativos fictícios preservando cadastros reais.',
  });

  return { removedVehicles: deletedVehicles.length };
}

export async function hasAnyDemoData(): Promise<boolean> {
  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(vehicles)
    .where(eq(vehicles.isDemo, true));
  return total > 0;
}
