import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ClipboardCheck,
  Database,
  Plus,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { FleetOverviewSummary } from '../types/fleet';
import type { NavSection } from '../components/Layout';
import { VehicleStageImage } from '../components/VehicleStageImage';

interface FleetOverviewPageProps {
  onSelectCategory: (categoryId: number) => void;
  onNavigate: (section: NavSection) => void;
  onOpenNewVehicle: () => void;
}

export const FleetOverviewPage: React.FC<FleetOverviewPageProps> = ({
  onSelectCategory,
  onNavigate,
  onOpenNewVehicle,
}) => {
  const { can, markCacheState } = useAuth();
  const [summary, setSummary] = useState<FleetOverviewSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, fromCache, cachedAt } = await apiFetch<FleetOverviewSummary>('/api/overview');
      setSummary(data);
      markCacheState(fromCache, cachedAt);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar visão geral.');
    } finally {
      setLoading(false);
    }
  }, [markCacheState]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleSeedDemo = async () => {
    setDemoBusy(true);
    try {
      await apiFetch('/api/demo/seed', { method: 'POST', cacheable: false });
      await loadOverview();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar demonstração.');
    } finally {
      setDemoBusy(false);
    }
  };

  const handleClearDemo = async () => {
    setDemoBusy(true);
    try {
      await apiFetch('/api/demo/clear', { method: 'DELETE', cacheable: false });
      await loadOverview();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Falha ao limpar dados demonstrativos.');
    } finally {
      setDemoBusy(false);
    }
  };

  if (loading && !summary) {
    return (
      <div className="space-y-8">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-[#15191E] border border-white/[0.06] animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-72 rounded-xl bg-[#15191E] border border-white/[0.06] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-500/25 bg-red-950/20 p-6 space-y-3">
        <p className="text-sm text-red-200">{error}</p>
        <button
          type="button"
          onClick={loadOverview}
          className="px-4 py-2 rounded-lg bg-[#1E242B] text-xs font-medium text-white hover:bg-[#272F38]"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  if (!summary) return null;

  const kpis = [
    {
      label: 'Total da frota',
      value: summary.totalVehicles,
      tone: 'text-[#F3F5F7]',
      onClick: () => onNavigate('vehicles'),
    },
    {
      label: 'Disponíveis',
      value: summary.availableVehicles,
      tone: 'text-[#9BB67D]',
      onClick: () => onNavigate('vehicles'),
    },
    {
      label: 'Em manutenção',
      value: summary.maintenanceVehicles,
      tone: 'text-amber-400',
      onClick: () => onNavigate('vehicles'),
    },
    {
      label: 'Indisponíveis',
      value: summary.unavailableVehicles,
      tone: 'text-red-400',
      onClick: () => onNavigate('vehicles'),
    },
    {
      label: 'Preventivas próximas',
      value: summary.dueSoonMaintenances,
      tone: 'text-amber-300',
      onClick: () => onNavigate('maintenance'),
    },
    {
      label: 'Preventivas vencidas',
      value: summary.overdueMaintenances,
      tone: 'text-red-400',
      onClick: () => onNavigate('maintenance'),
    },
  ];

  return (
    <div className="space-y-8">
      {/* Header Title & Clean Demo Notice */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#8EA872]">
            Pelotão de Manutenção e Transporte
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F3F5F7]">
            Visão Geral da Frota
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {can('manageVehicles') && (
            <button
              type="button"
              onClick={onOpenNewVehicle}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Cadastrar viatura
            </button>
          )}
          {can('manageVehicles') && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-white/[0.09] bg-[#15191E] hover:bg-[#1C2128] text-[#D7DDE4] text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#8EA872]" />
              Importar planilha
            </button>
          )}
        </div>
      </div>

      {/* Explicit Fictional Demo Banner when active */}
      {summary.hasDemoData && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-950/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-amber-200 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>Modo com dados demonstrativos (fictícios):</strong> registros com prefixo{' '}
              <code className="font-mono-num">DEMO-*</code> são exclusivamente ilustrativos e podem
              ser removidos sem afetar cadastros reais.
            </span>
          </div>
          {can('manageSettings') && (
            <button
              type="button"
              onClick={handleClearDemo}
              disabled={demoBusy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 hover:bg-amber-500/20 text-xs font-medium text-amber-100 whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remover dados fictícios
            </button>
          )}
        </div>
      )}

      {/* Real-Time Fleet KPI Strip */}
      <section aria-label="Indicadores gerais da frota">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {kpis.map((kpi) => (
            <button
              key={kpi.label}
              type="button"
              onClick={kpi.onClick}
              className="text-left rounded-xl border border-white/[0.07] bg-[#14181D] hover:bg-[#191E24] hover:border-white/[0.12] px-4 py-3.5 transition-colors cursor-pointer"
            >
              <div className={`font-mono-num text-2xl sm:text-3xl font-semibold ${kpi.tone}`}>
                {kpi.value}
              </div>
              <div className="mt-1 text-xs text-[#9BA3AC] truncate">{kpi.label}</div>
            </button>
          ))}
        </div>
      </section>

      {/* Primary Focal Anchor: Fleet Categories Showcase with Transparent PNG Vehicles */}
      <section aria-label="Categorias de viaturas" className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-display text-lg font-semibold text-[#F3F5F7]">
            Categorias de Viaturas
          </h2>
          <span className="text-xs text-[#7E8791] font-mono-num">
            {summary.categories.length} categorias configuradas
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-2 gap-5">
          {summary.categories.map((cat, idx) => {
            const total = cat.stats?.total ?? 0;
            const available = cat.stats?.available ?? 0;
            const maintenance = cat.stats?.maintenance ?? 0;
            const unavailable = cat.stats?.unavailable ?? 0;
            const availPct = total > 0 ? Math.round((available / total) * 100) : 0;
            const isFeaturedLast =
              summary.categories.length % 2 === 1 && idx === summary.categories.length - 1;

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectCategory(cat.id)}
                className={`group text-left rounded-xl border border-white/[0.07] bg-[#14181D] hover:border-[#5D7445]/55 hover:bg-[#171C22] transition-all duration-200 overflow-hidden flex flex-col cursor-pointer ${
                  isFeaturedLast ? 'md:col-span-2' : ''
                }`}
              >
                {/* Transparent PNG Vehicle Stage — imposing scale with grounded tire contact shadow */}
                <div
                  className={`relative w-full overflow-hidden ${
                    isFeaturedLast
                      ? 'h-72 sm:h-[340px] lg:h-[370px]'
                      : 'h-64 sm:h-[300px] lg:h-[330px]'
                  }`}
                >
                  {cat.imageUrl ? (
                    <VehicleStageImage
                      src={cat.imageUrl}
                      alt={`Viatura da categoria ${cat.name}`}
                      size={isFeaturedLast ? 'dossier' : 'hero'}
                      interactive
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-[#7E8791]">
                      Sem imagem configurada
                    </div>
                  )}
                </div>

                {/* Category Metadata & Real Availability Indicator */}
                <div className="px-6 pb-5 pt-3.5 space-y-3 border-t border-white/[0.05]">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h3 className="font-display text-xl font-semibold text-[#F3F5F7] group-hover:text-white transition-colors truncate">
                        {cat.name}
                      </h3>
                      {cat.description && (
                        <p className="text-xs text-[#8D96A0] mt-0.5 line-clamp-1">
                          {cat.description}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono-num text-2xl font-semibold text-[#F3F5F7]">
                        {total}
                      </div>
                      <div className="text-[11px] text-[#7E8791]">
                        {total === 1 ? 'viatura' : 'viaturas'}
                      </div>
                    </div>
                  </div>

                  {/* Clean availability bar + unboxed typographic breakdown */}
                  <div className="space-y-1.5">
                    <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                      <div
                        className="h-full bg-[#69824D] transition-all duration-300"
                        style={{ width: `${availPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs text-[#9BA3AC]">
                      <div className="flex items-center gap-2 flex-wrap font-mono-num">
                        <span className="text-[#9BB67D]">{available} disp.</span>
                        <span aria-hidden="true" className="text-[#4F5760]">·</span>
                        <span className="text-amber-300/90">{maintenance} manut.</span>
                        <span aria-hidden="true" className="text-[#4F5760]">·</span>
                        <span className="text-red-400/90">{unavailable} indisp.</span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[#CBD9BC] font-medium group-hover:translate-x-0.5 transition-transform whitespace-nowrap">
                        Acessar
                        <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Empty Fleet Onboarding (when 0 real vehicles and 0 demo vehicles exist) */}
      {summary.totalVehicles === 0 && (
        <section className="rounded-xl border border-white/[0.08] bg-[#14181D] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1.5 max-w-2xl">
            <h3 className="font-display text-base font-semibold text-[#F3F5F7]">
              Nenhuma viatura cadastrada ainda na garagem
            </h3>
            <p className="text-xs sm:text-sm text-[#9BA3AC] leading-relaxed">
              O sistema está pronto para receber o inventário oficial do PMT via cadastro manual ou
              importação de planilha (XLSX/CSV). Se desejar avaliar todas as telas antes de inserir
              os dados reais, você pode carregar registros demonstrativos identificados como
              fictícios e removê-los depois com um clique.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {can('manageVehicles') && (
              <button
                type="button"
                onClick={onOpenNewVehicle}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] text-white text-xs font-medium cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Cadastrar primeira viatura
              </button>
            )}
            {can('manageSettings') && (
              <button
                type="button"
                onClick={handleSeedDemo}
                disabled={demoBusy}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-white/10 bg-[#1B2027] hover:bg-[#232A33] text-[#DDE2E7] text-xs font-medium cursor-pointer"
              >
                <Database className="w-3.5 h-3.5 text-[#8EA872]" />
                {demoBusy ? 'Carregando...' : 'Carregar dados demonstrativos (fictícios)'}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Subtle Secondary Operational Access Strip */}
      <section className="pt-2 border-t border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('requests')}
          className="text-left px-4 py-3.5 rounded-xl border border-white/[0.07] bg-[#12161A] hover:bg-[#171C22] flex items-center justify-between gap-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <ClipboardCheck className="w-4 h-4 text-[#8EA872] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[#ECEFF2] truncate">
                Solicitações pendentes
              </div>
              <div className="text-xs text-[#8D96A0] truncate">
                Fluxo de aprovação e rastreabilidade
              </div>
            </div>
          </div>
          <span className="font-mono-num text-lg font-semibold text-[#F3F5F7]">
            {summary.pendingRequests}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('maintenance')}
          className="text-left px-4 py-3.5 rounded-xl border border-white/[0.07] bg-[#12161A] hover:bg-[#171C22] flex items-center justify-between gap-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Wrench className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[#ECEFF2] truncate">
                Pendências preventivas
              </div>
              <div className="text-xs text-[#8D96A0] truncate">
                Planos vencidos e próximos do prazo
              </div>
            </div>
          </div>
          <span className="font-mono-num text-lg font-semibold text-amber-300">
            {summary.overdueMaintenances + summary.dueSoonMaintenances}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(can('accessReports') ? 'reports' : 'fuel')}
          className="text-left px-4 py-3.5 rounded-xl border border-white/[0.07] bg-[#12161A] hover:bg-[#171C22] flex items-center justify-between gap-4 transition-colors cursor-pointer"
        >
          <div className="min-w-0">
            <div className="text-sm font-medium text-[#ECEFF2] truncate">
              {can('accessReports') ? 'Relatórios e auditoria' : 'Controle de abastecimento'}
            </div>
            <div className="text-xs text-[#8D96A0] truncate">
              {can('accessReports')
                ? 'Exportação em PDF, Excel e histórico'
                : 'Consumo médio km/L e registros'}
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#8D96A0] shrink-0" />
        </button>
      </section>
    </div>
  );
};
