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
  Shield,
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
    chefe: 'Chefe da Garagem',
    adjunto: 'Adjunto',
    padrinho: 'Padrinho',
    usuario: 'Usuário',
  };

  return (
    <div className="min-h-screen bg-[#0E1114] text-[#ECEFF2] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-white/[0.07] bg-[#111519] sticky top-0 h-screen">
        <div className="h-16 px-5 border-b border-white/[0.07] flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[#192017] border border-[#4D5D3B] flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4 text-[#8EA872]" />
          </div>
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="text-left min-w-0 cursor-pointer"
          >
            <div className="font-display font-semibold text-sm text-[#F3F5F7] tracking-tight truncate">
              SIGA-PMT
            </div>
            <div className="text-[11px] text-[#7E8791] truncate">Gestão da Garagem</div>
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Menu principal">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#4A5D36]/25 text-[#E8F0DF] border border-[#5D7445]/40'
                    : 'text-[#9BA3AC] hover:text-[#ECEFF2] hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#9BB67D]' : 'text-[#78828C]'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/[0.07] space-y-2">
          {!isInstalled && (isInstallable || isIOS) && (
            <button
              type="button"
              onClick={() => (isInstallable ? install() : setShowIOSGuide(true))}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#4D5D3B]/60 bg-[#4A5D36]/15 text-xs font-medium text-[#CBD9BC] hover:bg-[#4A5D36]/30 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Instalar PWA
            </button>
          )}

          <div className="px-2.5 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[#E4E8EC] truncate">
                {profile?.rank ? `${profile.rank} ` : ''}
                {profile?.warName || profile?.fullName}
              </div>
              <div className="text-[11px] text-[#7E8791] truncate">
                {profile ? roleLabels[profile.role] || profile.role : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              title="Sair"
              aria-label="Sair do sistema"
              className="p-2 rounded-lg text-[#8D96A0] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (Compact on mobile to obey <= 15% sticky cap) */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 px-4 sm:px-6 lg:px-8 border-b border-white/[0.07] bg-[#0E1114]/95 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate('overview')}
              className="lg:hidden flex items-center gap-2 shrink-0 cursor-pointer"
            >
              <div className="w-7 h-7 rounded-md bg-[#192017] border border-[#4D5D3B] flex items-center justify-center">
                <Shield className="w-3.5 h-3.5 text-[#8EA872]" />
              </div>
              <span className="font-display font-semibold text-sm text-[#F3F5F7] whitespace-nowrap">
                SIGA-PMT
              </span>
            </button>

            <div className="hidden lg:flex items-center gap-2 text-sm text-[#9BA3AC] min-w-0">
              <span className="text-[#F3F5F7] font-medium truncate">
                {breadcrumb || navItems.find((n) => n.id === activeSection)?.label || 'Frota'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {!isInstalled && (isInstallable || isIOS) && (
              <button
                type="button"
                onClick={() => (isInstallable ? install() : setShowIOSGuide(true))}
                className="lg:hidden inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg border border-[#4D5D3B]/60 bg-[#4A5D36]/15 text-xs font-medium text-[#CBD9BC]"
              >
                <Download className="w-3.5 h-3.5" />
                Instalar
              </button>
            )}

            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Abrir notificações"
              className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-white/[0.08] bg-[#14181D] text-[#B6BEC7] hover:text-white hover:bg-[#1B2128] transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded bg-[#5D7445] text-[10px] font-mono-num font-semibold text-white flex items-center justify-center">
                  {unreadNotifications > 99 ? '99+' : unreadNotifications}
                </span>
              )}
            </button>

            {primaryAction && <div className="shrink-0">{primaryAction}</div>}
          </div>
        </header>

        {/* Offline / Stale Data / Queued Requests Notice */}
        {(!isOnline || usingCachedData || offlineQueueCount > 0) && (
          <div className="px-4 sm:px-6 lg:px-8 py-2.5 border-b border-amber-500/20 bg-amber-950/30 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200">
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
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-medium transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingQueue ? 'animate-spin' : ''}`} />
                Sincronizar agora
              </button>
            )}
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navegação móvel"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-white/[0.08] bg-[#111519]/95 h-16 px-2 grid items-center"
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
              className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-lg transition-colors ${
                active ? 'text-[#A5C088]' : 'text-[#848E98]'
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
        <div className="fixed inset-0 z-50 flex justify-end bg-black/65">
          <div className="w-full max-w-md bg-[#13171B] border-l border-white/[0.08] h-full flex flex-col">
            <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between">
              <div>
                <h2 className="font-display font-semibold text-base text-[#F3F5F7]">
                  Central de Notificações
                </h2>
                <p className="text-xs text-[#8D96A0]">
                  Solicitações, prazos preventivos e alterações da frota
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                className="p-2 rounded-lg text-[#8D96A0] hover:text-white hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-3 border-b border-white/[0.07] bg-[#101418] flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleEnablePush}
                className="text-xs font-medium text-[#A5C088] hover:text-[#BFD8A5] transition-colors cursor-pointer"
              >
                {pushConfigured
                  ? 'Ativar alertas Web Push neste dispositivo'
                  : 'Verificar suporte Web Push'}
              </button>
              {notifList.some((n) => !n.isRead) && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-xs text-[#9BA3AC] hover:text-white cursor-pointer"
                >
                  Marcar todas como lidas
                </button>
              )}
            </div>

            {pushMessage && (
              <div className="px-5 py-2.5 text-xs bg-[#181F1A] border-b border-[#4D5D3B]/40 text-[#CBD9BC]">
                {pushMessage}
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
              {loadingNotif ? (
                <div className="p-6 text-xs text-[#8D96A0]">Carregando notificações...</div>
              ) : notifList.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#8D96A0]">
                  Nenhuma notificação registrada até o momento.
                </div>
              ) : (
                notifList.map((n) => (
                  <div
                    key={n.id}
                    className={`px-5 py-4 space-y-1 ${n.isRead ? 'opacity-70' : 'bg-[#171C21]'}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-xs font-semibold text-[#ECEFF2]">{n.title}</span>
                      <span className="text-[11px] font-mono-num text-[#7E8791] shrink-0">
                        {new Date(n.createdAt).toLocaleDateString('pt-BR')}
                      </span>
                    </div>
                    <p className="text-xs text-[#9BA3AC] leading-relaxed">{n.message}</p>
                  </div>
                ))
              )}
            </div>

            <div className="px-5 py-3 border-t border-white/[0.07] bg-[#101418] text-[11px] text-[#7E8791] leading-relaxed">
              Web Push em segundo plano requer HTTPS, permissão concedida no navegador, chaves
              VAPID configuradas no servidor e conectividade ativa.
            </div>
          </div>
        </div>
      )}

      {/* iOS Install Guide Modal */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-xl border border-white/10 bg-[#15191E] p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-[#F3F5F7]">
              <Smartphone className="w-5 h-5 text-[#8EA872]" />
              <h3 className="font-display font-semibold text-base">Instalar no iOS</h3>
            </div>
            <p className="text-xs text-[#A9B2BC] leading-relaxed">
              1. Toque no ícone <strong className="text-white">Compartilhar</strong> do Safari.
              <br />
              2. Selecione <strong className="text-white">Adicionar à Tela de Início</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2.5 rounded-lg bg-[#232931] text-xs font-medium text-[#ECEFF2]"
            >
              Fechar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
