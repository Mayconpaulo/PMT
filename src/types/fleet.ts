export type UserRole = 'chefe' | 'adjunto' | 'padrinho' | 'usuario';

export interface UserPermissions {
  viewVehicles: boolean;
  viewDossiers: boolean;
  requestChanges: boolean;
  recordFuel: boolean;
  recordMaintenance: boolean;
  approveRequests: boolean;
  manageUsers: boolean;
  manageVehicles: boolean;
  accessReports: boolean;
  manageSettings: boolean;
  allowedCategoryIds: number[] | null; // null = todas as categorias
}

export interface NotificationPreferences {
  requests: boolean;
  maintenance: boolean;
  statusChanges: boolean;
  fuelAnomalies: boolean;
  pushEnabled: boolean;
}

export const DEFAULT_PERMISSIONS_BY_ROLE: Record<UserRole, UserPermissions> = {
  chefe: {
    viewVehicles: true,
    viewDossiers: true,
    requestChanges: true,
    recordFuel: true,
    recordMaintenance: true,
    approveRequests: true,
    manageUsers: true,
    manageVehicles: true,
    accessReports: true,
    manageSettings: true,
    allowedCategoryIds: null,
  },
  adjunto: {
    viewVehicles: true,
    viewDossiers: true,
    requestChanges: true,
    recordFuel: true,
    recordMaintenance: true,
    approveRequests: true,
    manageUsers: false,
    manageVehicles: true,
    accessReports: true,
    manageSettings: false,
    allowedCategoryIds: null,
  },
  padrinho: {
    viewVehicles: true,
    viewDossiers: true,
    requestChanges: true,
    recordFuel: true,
    recordMaintenance: false,
    approveRequests: false,
    manageUsers: false,
    manageVehicles: false,
    accessReports: false,
    manageSettings: false,
    allowedCategoryIds: null,
  },
  usuario: {
    viewVehicles: true,
    viewDossiers: true,
    requestChanges: false,
    recordFuel: false,
    recordMaintenance: false,
    approveRequests: false,
    manageUsers: false,
    manageVehicles: false,
    accessReports: false,
    manageSettings: false,
    allowedCategoryIds: null,
  },
};

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  requests: true,
  maintenance: true,
  statusChanges: true,
  fuelAnomalies: true,
  pushEnabled: false,
};

export interface CategoryFieldConfig {
  requirePlate: boolean;
  requireAssetNumber: boolean;
  showPlate: boolean;
  showAssetNumber: boolean;
  defaultFuelType: string;
}

export interface AppUser {
  id: number;
  uid: string | null;
  username?: string | null;
  email: string;
  hasPassword?: boolean;
  fullName: string;
  warName: string | null;
  rank: string | null;
  role: UserRole;
  isActive: boolean;
  permissions: UserPermissions;
  notificationPrefs: NotificationPreferences;
  createdAt: string;
  updatedAt: string;
}

export interface VehicleCategory {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  model3dUrl: string | null;
  model3dPreset: string | null;
  fieldConfig: CategoryFieldConfig;
  displayOrder: number;
  isSystem: boolean;
  stats?: {
    total: number;
    available: number;
    maintenance: number;
    unavailable: number;
  };
}

export interface VehicleStatusConfig {
  id: number;
  slug: string;
  label: string;
  groupType: 'available' | 'maintenance' | 'unavailable';
  colorToken: string;
  displayOrder: number;
  isActive: boolean;
}

export interface VehicleRecord {
  id: number;
  prefix: string;
  categoryId: number;
  categoryName?: string;
  categorySlug?: string;
  categoryImageUrl?: string | null;
  categoryModel3dUrl?: string | null;
  categoryModel3dPreset?: string | null;
  brand: string;
  model: string;
  year: number | null;
  plate: string | null;
  assetNumber: string | null;
  fuelType: string | null;
  currentKm: number;
  statusSlug: string;
  statusLabel?: string;
  statusGroup?: 'available' | 'maintenance' | 'unavailable';
  statusColor?: string;
  sponsorUserId: number | null;
  sponsorName?: string | null;
  sponsorRank?: string | null;
  photos: string[];
  notes: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MaintenancePlanView {
  id: number;
  name: string;
  description: string | null;
  vehicleId: number | null;
  vehiclePrefix?: string | null;
  vehicleCurrentKm?: number | null;
  categoryId: number | null;
  categoryName?: string | null;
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
  responsibleName?: string | null;
  statusOverride: string | null;
  computedStatus: 'em_dia' | 'proxima_vencimento' | 'vencida' | 'aguardando_execucao' | 'aguardando_aprovacao';
  daysRemaining: number | null;
  kmRemaining: number | null;
  isActive: boolean;
  isDemo: boolean;
}

export interface FleetOverviewSummary {
  totalVehicles: number;
  availableVehicles: number;
  maintenanceVehicles: number;
  unavailableVehicles: number;
  dueSoonMaintenances: number;
  overdueMaintenances: number;
  pendingRequests: number;
  hasDemoData: boolean;
  categories: VehicleCategory[];
}
