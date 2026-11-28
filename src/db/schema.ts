import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type {
  CategoryFieldConfig,
  NotificationPreferences,
  UserPermissions,
} from '../types/fleet.ts';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').unique(),
  username: text('username'),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  fullName: text('full_name').notNull(),
  warName: text('war_name'),
  rank: text('rank'),
  role: text('role').notNull().default('usuario'),
  isActive: boolean('is_active').notNull().default(true),
  permissions: jsonb('permissions').$type<UserPermissions>().notNull(),
  notificationPrefs: jsonb('notification_prefs')
    .$type<NotificationPreferences>()
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const vehicleCategories = pgTable('vehicle_categories', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  imageUrl: text('image_url'),
  model3dUrl: text('model_3d_url'),
  model3dPreset: text('model_3d_preset'),
  fieldConfig: jsonb('field_config').$type<CategoryFieldConfig>().notNull(),
  displayOrder: integer('display_order').notNull().default(0),
  isSystem: boolean('is_system').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const vehicleStatuses = pgTable('vehicle_statuses', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  label: text('label').notNull(),
  groupType: text('group_type').notNull().default('available'),
  colorToken: text('color_token').notNull().default('emerald'),
  displayOrder: integer('display_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const vehicles = pgTable('vehicles', {
  id: serial('id').primaryKey(),
  prefix: text('prefix').notNull().unique(),
  categoryId: integer('category_id')
    .references(() => vehicleCategories.id)
    .notNull(),
  brand: text('brand').notNull(),
  model: text('model').notNull(),
  year: integer('year'),
  plate: text('plate'),
  assetNumber: text('asset_number'),
  fuelType: text('fuel_type').default('Diesel'),
  currentKm: integer('current_km').notNull().default(0),
  statusSlug: text('status_slug').notNull().default('disponivel'),
  sponsorUserId: integer('sponsor_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  photos: jsonb('photos').$type<string[]>().notNull().default([]),
  notes: text('notes'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdByUserId: integer('created_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const vehicleDocuments = pgTable('vehicle_documents', {
  id: serial('id').primaryKey(),
  vehicleId: integer('vehicle_id')
    .references(() => vehicles.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  docType: text('doc_type').notNull().default('documento'),
  fileUrl: text('file_url').notNull(),
  fileName: text('file_name').notNull(),
  uploadedByUserId: integer('uploaded_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const odometerLogs = pgTable('odometer_logs', {
  id: serial('id').primaryKey(),
  vehicleId: integer('vehicle_id')
    .references(() => vehicles.id, { onDelete: 'cascade' })
    .notNull(),
  previousKm: integer('previous_km').notNull(),
  newKm: integer('new_km').notNull(),
  isCorrection: boolean('is_correction').notNull().default(false),
  isInconsistent: boolean('is_inconsistent').notNull().default(false),
  recordedByUserId: integer('recorded_by_user_id')
    .references(() => users.id)
    .notNull(),
  approvedByUserId: integer('approved_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  notes: text('notes'),
  attachmentUrl: text('attachment_url'),
  recordedAt: timestamp('recorded_at').defaultNow().notNull(),
});

export const fuelLogs = pgTable('fuel_logs', {
  id: serial('id').primaryKey(),
  vehicleId: integer('vehicle_id')
    .references(() => vehicles.id, { onDelete: 'cascade' })
    .notNull(),
  fueledAt: timestamp('fueled_at').notNull(),
  odometerKm: integer('odometer_km').notNull(),
  liters: numeric('liters', { precision: 10, scale: 2 }).notNull(),
  totalValue: numeric('total_value', { precision: 12, scale: 2 }).notNull(),
  station: text('station').notNull(),
  recordedByUserId: integer('recorded_by_user_id')
    .references(() => users.id)
    .notNull(),
  notes: text('notes'),
  attachmentUrl: text('attachment_url'),
  calculatedKmPerL: numeric('calculated_km_per_l', { precision: 10, scale: 2 }),
  anomalyNote: text('anomaly_note'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const maintenancePlans = pgTable('maintenance_plans', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  vehicleId: integer('vehicle_id').references(() => vehicles.id, {
    onDelete: 'cascade',
  }),
  categoryId: integer('category_id').references(() => vehicleCategories.id, {
    onDelete: 'cascade',
  }),
  intervalMonths: integer('interval_months'),
  intervalDays: integer('interval_days'),
  intervalKm: integer('interval_km'),
  alertLeadDays: integer('alert_lead_days').notNull().default(15),
  alertLeadKm: integer('alert_lead_km').notNull().default(500),
  lastExecutionDate: text('last_execution_date'),
  lastExecutionKm: integer('last_execution_km'),
  nextDueDate: text('next_due_date'),
  nextDueKm: integer('next_due_km'),
  responsibleUserId: integer('responsible_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  statusOverride: text('status_override'),
  isActive: boolean('is_active').notNull().default(true),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const maintenanceLogs = pgTable('maintenance_logs', {
  id: serial('id').primaryKey(),
  planId: integer('plan_id').references(() => maintenancePlans.id, {
    onDelete: 'set null',
  }),
  vehicleId: integer('vehicle_id')
    .references(() => vehicles.id, { onDelete: 'cascade' })
    .notNull(),
  serviceName: text('service_name').notNull(),
  serviceDate: text('service_date').notNull(),
  serviceKm: integer('service_km').notNull(),
  cost: numeric('cost', { precision: 12, scale: 2 }),
  performedByUserId: integer('performed_by_user_id')
    .references(() => users.id)
    .notNull(),
  approvedByUserId: integer('approved_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  notes: text('notes'),
  attachmentUrl: text('attachment_url'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const statusHistory = pgTable('status_history', {
  id: serial('id').primaryKey(),
  vehicleId: integer('vehicle_id')
    .references(() => vehicles.id, { onDelete: 'cascade' })
    .notNull(),
  previousStatus: text('previous_status').notNull(),
  newStatus: text('new_status').notNull(),
  changedByUserId: integer('changed_by_user_id')
    .references(() => users.id)
    .notNull(),
  justification: text('justification').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const changeRequests = pgTable('change_requests', {
  id: serial('id').primaryKey(),
  vehicleId: integer('vehicle_id')
    .references(() => vehicles.id, { onDelete: 'cascade' })
    .notNull(),
  requestType: text('request_type').notNull(),
  fieldName: text('field_name'),
  currentValue: jsonb('current_value'),
  proposedValue: jsonb('proposed_value').notNull(),
  justification: text('justification').notNull(),
  attachmentUrl: text('attachment_url'),
  requestedByUserId: integer('requested_by_user_id')
    .references(() => users.id)
    .notNull(),
  status: text('status').notNull().default('pendente'),
  reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  decisionJustification: text('decision_justification'),
  requestedAt: timestamp('requested_at').defaultNow().notNull(),
  reviewedAt: timestamp('reviewed_at'),
  offlineClientId: text('offline_client_id'),
  isDemo: boolean('is_demo').notNull().default(false),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id'),
  action: text('action').notNull(),
  actorUserId: integer('actor_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  actorLabel: text('actor_label').notNull(),
  previousData: jsonb('previous_data'),
  newData: jsonb('new_data'),
  justification: text('justification'),
  approvalRequestId: integer('approval_request_id').references(
    () => changeRequests.id,
    { onDelete: 'set null' }
  ),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  type: text('type').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  linkPath: text('link_path'),
  dedupeKey: text('dedupe_key'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const pushSubscriptions = pgTable('push_subscriptions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  userAgent: text('user_agent'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const vehiclesRelations = relations(vehicles, ({ one, many }) => ({
  category: one(vehicleCategories, {
    fields: [vehicles.categoryId],
    references: [vehicleCategories.id],
  }),
  sponsor: one(users, {
    fields: [vehicles.sponsorUserId],
    references: [users.id],
  }),
  documents: many(vehicleDocuments),
  odometerLogs: many(odometerLogs),
  fuelLogs: many(fuelLogs),
  maintenancePlans: many(maintenancePlans),
  maintenanceLogs: many(maintenanceLogs),
  statusHistory: many(statusHistory),
  changeRequests: many(changeRequests),
}));
