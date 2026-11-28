import React, { useEffect, useState } from 'react';
import {
  Bell,
  CarFront,
  ClipboardCheck,
  Download,
  FileBarChart2,
  Fuel,
  LayoutGrid,
  LogOut,
  RefreshCw,
  Settings,
  Smartphone,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePWAInstall, subscribeBrowserPush } from '../hooks/usePWAInstall';
import { apiFetch } from '../lib/api';

export type NavSection =
  | 'overview'
  | 'vehicles'
  | 'requests'
  | 'fuel'
  | 'maintenance'
  | 'reports'
  | 'admin';

interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  linkPath: string | null;
  isRead: boolean;
  createdAt: string;
}

interface LayoutProps {
  activeSection: NavSection;
  breadcrumb?: string;
  primaryAction?: React.ReactNode;
  onNavigate: (section: NavSection, params?: { categoryId?: number; vehicleId?: number }) => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  activeSection,
  breadcrumb,
  primaryAction,
  onNavigate,
  children,
}) => {
  const {
    profile,
    unreadNotifications,
    pushConfigured,
    isOnline,
    usingCachedData,
    lastSyncedAt,
    offlineQueueCount,
    logout,
    refreshProfile,
    syncOfflineNow,
    can,
  } = useAuth();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifList, setNotifList] = useState<NotificationItem[]>([]);
  const [loadingNotif, setLoadingNotif] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [syncingQueue, setSyncingQueue] = useState(false);

  const allNavItems: {
    id: NavSection;
    label: string;
    mobileLabel: string;
    icon: React.FC<{ className?: string }>;
    visible: boolean;
  }[] = [
    {
      id: 'overview',
      label: 'Visão Geral',
      mobileLabel: 'Frota',
      icon: LayoutGrid,
      visible: can('viewVehicles'),
    },
    {
      id: 'vehicles',
      label: 'Viaturas',
      mobileLabel: 'Viaturas',
      icon: CarFront,
      visible: can('viewVehicles'),
    },
    {
      id: 'maintenance',
      label: 'Preventivas',
      mobileLabel: 'Manut.',
      icon: Wrench,
      visible: can('viewVehicles'),
    },
    {
      id: 'fuel',
      label: 'Abastecimentos',
      mobileLabel: 'Combust.',
      icon: Fuel,
      visible: can('viewVehicles'),
    },
    {
      id: 'requests',
      label: 'Solicitações',
      mobileLabel: 'Pedidos',
      icon: ClipboardCheck,
      visible: can('requestChanges') || can('approveRequests'),
    },
    {
      id: 'reports',
      label: 'Relatórios',
      mobileLabel: 'Relat.',
      icon: FileBarChart2,
      visible: can('accessReports'),
    },
    {
      id: 'admin',
      label: 'Administração',
      mobileLabel: 'Admin',
      icon: Settings,
      visible: can('manageUsers') || can('manageSettings') || can('manageVehicles'),
    },
  ];
  const navItems = allNavItems.filter((item) => item.visible);

  const mobileBottomItems = navItems.slice(0, 5);

  const loadNotifications = async () => {
    setLoadingNotif(true);
    try {
      const { data } = await apiFetch<NotificationItem[]>('/api/notifications');
      setNotifList(data);
    } catch {
      // Ignore offline fetch error
    } finally {
      setLoadingNotif(false);
    }
  };

  useEffect(() => {
    if (notifOpen) {
      loadNotifications();
    }
  }, [notifOpen]);

  const handleMarkAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST', cacheable: false });
    setNotifList((prev) => prev.map((n) => ({ ...n, isRead: true })));
    await refreshProfile();
  };

  const handleEnablePush = async () => {
    setPushMessage(null);
    const res = await subscribeBrowserPush();
    setPushMessage(res.message);
    if (res.ok) await refreshProfile();
  };

  const handleManualSync = async () => {
    setSyncingQueue(true);
    try {
      await syncOfflineNow();
    } finally {
      setSyncingQueue(false);
    }
  };

  const roleLabels: Record<string, string> = {
    chefe: 'Chefe do PMT',
    adjunto: 'Adjunto',
    padrinho: 'Padrinho',
    usuario: 'Usuário',
  };

  return (
    <div className="min-h-screen bg-[#070809] text-[#F2F4F6] flex flex-col lg:flex-row">
      {/* Minimalist Monolithic Sidebar — Pure Typography, Zero Logo */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-white/[0.07] bg-[#0A0C0E] sticky top-0 h-screen">
        <div className="px-6 py-6 border-b border-white/[0.07]">
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="text-left block w-full group cursor-pointer"
          >
            <div className="font-display font-extrabold text-3xl text-white tracking-[0.14em] leading-none group-hover:text-[#DCE6CF] transition-colors">
              PMT
            </div>
            <div className="mt-1.5 text-[11px] text-[#7D858E] leading-snug">
              Pelotão de Manutenção e Transporte
            </div>
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto" aria-label="Menu principal">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-sm text-sm transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white/[0.07] text-white font-semibold'
                    : 'text-[#87909A] hover:text-white hover:bg-white/[0.03] font-medium'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-[#95AF70]' : 'text-[#5C646E]'}`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/[0.07] space-y-3">
          {!isInstalled && (isInstallable || isIOS) && (
            <button
              type="button"
              onClick={() => (isInstallable ? install() : setShowIOSGuide(true))}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-sm border border-white/12 bg-white/[0.03] hover:bg-white/[0.07] text-xs font-medium text-[#E4E8EC] transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#95AF70]" />
              Instalar aplicativo
            </button>
          )}

          <div className="px-2 py-1 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#F2F4F6] truncate">
                {profile?.rank ? `${profile.rank} ` : ''}
                {profile?.warName || profile?.fullName}
              </div>
              <div className="text-[11px] text-[#737B84] truncate">
                {profile ? roleLabels[profile.role] || profile.role : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              title="Sair"
              aria-label="Sair do sistema"
              className="p-2 rounded-sm text-[#7D858E] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Minimal Top Bar */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 px-4 sm:px-6 lg:px-10 border-b border-white/[0.07] bg-[#070809]/95 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate('overview')}
              className="lg:hidden flex items-center shrink-0 cursor-pointer"
            >
              <span className="font-display font-extrabold text-2xl tracking-[0.12em] text-white whitespace-nowrap">
                PMT
              </span>
            </button>

            <div className="hidden lg:flex items-center gap-2 min-w-0">
              <span className="font-display text-xl font-bold tracking-wide text-white truncate">
                {breadcrumb || navItems.find((n) => n.id === activeSection)?.label || 'Frota'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {!isInstalled && (isInstallable || isIOS) && (
              <button
                type="button"
                onClick={() => (isInstallable ? install() : setShowIOSGuide(true))}
                className="lg:hidden inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-sm border border-white/15 bg-white/[0.03] text-xs font-medium text-[#E4E8EC]"
              >
                <Download className="w-3.5 h-3.5 text-[#95AF70]" />
                Instalar
              </button>
            )}

            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Abrir notificações"
              className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-sm border border-white/[0.09] bg-[#0C0E11] text-[#A9B2BC] hover:text-white hover:border-white/20 transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-sm bg-[#5B7042] text-[10px] font-mono-num font-semibold text-white flex items-center justify-center">
                  {unreadNotifications > 99 ? '99+' : unreadNotifications}
                </span>
              )}
            </button>

            {primaryAction && <div className="shrink-0">{primaryAction}</div>}
          </div>
        </header>

        {/* Offline / Stale Data / Queued Requests Notice */}
        {(!isOnline || usingCachedData || offlineQueueCount > 0) && (
          <div className="px-4 sm:px-6 lg:px-10 py-2.5 border-b border-amber-500/20 bg-amber-950/25 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0 text-amber-400" />
              <span>
                {!isOnline
                  ? 'Modo offline ativo — exibindo dados sincronizados anteriormente (podem estar desatualizados).'
                  : usingCachedData
                  ? 'Exibindo cache local sincronizado anteriormente.'
                  : `${offlineQueueCount} solicitação(ões) registrada(s) offline aguardando sincronização para análise.`}
                {lastSyncedAt && (
                  <span className="text-amber-300/80 ml-1.5 font-mono-num">
                    Última sincronização: {new Date(lastSyncedAt).toLocaleString('pt-BR')}
                  </span>
                )}
              </span>
            </div>
            {isOnline && offlineQueueCount > 0 && (
              <button
                type="button"
                onClick={handleManualSync}
                disabled={syncingQueue}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-sm bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-medium transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingQueue ? 'animate-spin' : ''}`} />
                Sincronizar agora
              </button>
            )}
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 px-4 sm:px-6 lg:px-10 py-8 pb-24 lg:pb-12 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navegação móvel"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-white/[0.08] bg-[#0A0C0E]/95 h-16 px-2 grid items-center"
        style={{ gridTemplateColumns: `repeat(${mobileBottomItems.length}, minmax(0, 1fr))` }}
      >
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-sm transition-colors ${
                active ? 'text-[#95AF70]' : 'text-[#7A838D]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium truncate max-w-full px-1">
                {item.mobileLabel}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Notifications Drawer */}
      {notifOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/75">
          <div className="w-full max-w-md bg-[#0B0D10] border-l border-white/[0.08] h-full flex flex-col">
            <div className="px-6 py-5 border-b border-white/[0.07] flex items-center justify-between">
              <div>
                <h2 className="font-display font-bold text-xl tracking-wide text-white">
                  Central de Notificações
                </h2>
                <p className="text-xs text-[#7D858E]">
                  Solicitações, prazos preventivos e alterações da frota
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                className="p-2 rounded-sm text-[#8D96A0] hover:text-white hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 py-3 border-b border-white/[0.07] bg-[#070809] flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleEnablePush}
                className="text-xs font-medium text-[#95AF70] hover:text-[#B4CD91] transition-colors cursor-pointer"
              >
                {pushConfigured
                  ? 'Ativar alertas Web Push neste dispositivo'
                  : 'Verificar suporte Web Push'}
              </button>
              {notifList.some((n) => !n.isRead) && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-xs text-[#8E96A0] hover:text-white cursor-pointer"
                >
                  Marcar todas como lidas
                </button>
              )}
            </div>

            {pushMessage && (
              <div className="px-6 py-2.5 text-xs bg-[#11160F] border-b border-[#5B7042]/40 text-[#CBD9BC]">
                {pushMessage}
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
              {loadingNotif ? (
                <div className="p-6 text-xs text-[#7D858E]">Carregando notificações...</div>
              ) : notifList.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#7D858E]">
                  Nenhuma notificação registrada até o momento.
                </div>
              ) : (
                notifList.map((n) => (
                  <div
                    key={n.id}
                    className={`px-6 py-4 space-y-1 ${n.isRead ? 'opacity-65' : 'bg-white/[0.02]'}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-xs font-semibold text-white">{n.title}</span>
                      <span className="text-[11px] font-mono-num text-[#737B84] shrink-0">
                        {new Date(n.createdAt).toLocaleDateString('pt-BR')}
                      </span>
                    </div>
                    <p className="text-xs text-[#9BA3AC] leading-relaxed">{n.message}</p>
                  </div>
                ))
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-white/[0.07] bg-[#070809] text-[11px] text-[#6A727B] leading-relaxed">
              Web Push em segundo plano requer HTTPS, permissão concedida no navegador e
              conectividade ativa.
            </div>
          </div>
        </div>
      )}

      {/* iOS Install Guide Modal */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm rounded-sm border border-white/12 bg-[#0C0E11] p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-white">
              <Smartphone className="w-5 h-5 text-[#95AF70]" />
              <h3 className="font-display font-bold text-xl tracking-wide">Instalar no iOS</h3>
            </div>
            <p className="text-xs text-[#9BA3AC] leading-relaxed">
              1. Toque no ícone <strong className="text-white">Compartilhar</strong> do Safari.
              <br />
              2. Selecione <strong className="text-white">Adicionar à Tela de Início</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2.5 rounded-sm bg-white/10 text-xs font-medium text-white hover:bg-white/15 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
