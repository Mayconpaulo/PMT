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
      <div className="space-y-10">
        <div className="h-24 rounded-sm bg-[#0C0E11] border border-white/[0.07] animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-80 rounded-sm bg-[#0C0E11] border border-white/[0.07] animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-sm border border-red-500/25 bg-red-950/20 p-6 space-y-3">
        <p className="text-sm text-red-200">{error}</p>
        <button
          type="button"
          onClick={loadOverview}
          className="px-4 py-2 rounded-sm bg-white/10 text-xs font-medium text-white hover:bg-white/15 cursor-pointer"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  if (!summary) return null;

  const overallReadiness =
    summary.totalVehicles > 0
      ? Math.round((summary.availableVehicles / summary.totalVehicles) * 100)
      : 0;

  const kpis = [
    {
      label: 'Total da frota',
      value: summary.totalVehicles,
      tone: 'text-white',
      onClick: () => onNavigate('vehicles'),
    },
    {
      label: 'Disponíveis',
      value: summary.availableVehicles,
      tone: 'text-[#A2BC7C]',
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
    <div className="space-y-10">
      {/* Monolithic Command Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-white/[0.08]">
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#95AF70] tracking-wide">
            Pelotão de Manutenção e Transporte
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-[0.95]">
            Poder Operacional da Frota
          </h1>
          <div className="flex items-center gap-3 pt-1 text-xs text-[#8A929C]">
            <span className="font-mono-num text-[#DCE2E8] font-medium">
              {overallReadiness}% de prontidão
            </span>
            <span aria-hidden="true" className="text-white/20">
              ·
            </span>
            <span className="font-mono-num">
              {summary.availableVehicles} de {summary.totalVehicles} viaturas disponíveis
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {can('manageVehicles') && (
            <button
              type="button"
              onClick={onOpenNewVehicle}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] text-white text-xs font-semibold tracking-wide transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Cadastrar viatura
            </button>
          )}
          {can('manageVehicles') && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-sm border border-white/15 bg-transparent hover:bg-white/[0.05] text-[#E4E8EC] text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#95AF70]" />
              Importar planilha
            </button>
          )}
        </div>
      </div>

      {/* Explicit Fictional Demo Banner when active */}
      {summary.hasDemoData && (
        <div className="rounded-sm border border-amber-500/25 bg-amber-950/20 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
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
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm border border-amber-400/30 bg-amber-500/10 hover:bg-amber-500/20 text-xs font-medium text-amber-100 whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remover dados fictícios
            </button>
          )}
        </div>
      )}

      {/* Unified Architectural KPI Ledger (Single Monolithic Strip) */}
      <section aria-label="Indicadores gerais da frota">
        <div className="rounded-sm border border-white/[0.08] bg-[#0B0D10] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-x divide-y lg:divide-y-0 divide-white/[0.07] overflow-hidden">
          {kpis.map((kpi) => (
            <button
              key={kpi.label}
              type="button"
              onClick={kpi.onClick}
              className="text-left px-5 py-5 hover:bg-white/[0.03] transition-colors cursor-pointer"
            >
              <div
                className={`font-mono-num text-3xl sm:text-4xl font-semibold tracking-tight ${kpi.tone}`}
              >
                {kpi.value}
              </div>
              <div className="mt-1.5 text-xs text-[#8A929C] truncate">{kpi.label}</div>
            </button>
          ))}
        </div>
      </section>

      {/* Primary Focal Anchor: Imposing Vehicle Category Showroom */}
      <section aria-label="Categorias de viaturas" className="space-y-5">
        <div className="flex items-baseline justify-between gap-4 border-b border-white/[0.07] pb-3">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-wide text-white">
            Frota por Categoria
          </h2>
          <span className="text-xs text-[#7D858E] font-mono-num">
            {summary.categories.length} categorias
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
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
                className={`group text-left rounded-sm border border-white/[0.08] bg-[#0B0D10] hover:border-white/25 transition-colors duration-200 overflow-hidden flex flex-col cursor-pointer ${
                  isFeaturedLast ? 'md:col-span-2' : ''
                }`}
              >
                {/* Obsidian Studio Vehicle Pedestal */}
                <div
                  className={`relative w-full overflow-hidden ${
                    isFeaturedLast
                      ? 'h-80 sm:h-[380px] lg:h-[430px]'
                      : 'h-72 sm:h-[340px] lg:h-[380px]'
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
                    <div className="w-full h-full flex items-center justify-center text-xs text-[#737B84]">
                      Sem imagem configurada
                    </div>
                  )}
                </div>

                {/* Minimalist Architectural Specification Footer */}
                <div className="px-6 sm:px-7 pb-6 pt-5 space-y-4 border-t border-white/[0.07] bg-[#090B0D]">
                  <div className="flex items-end justify-between gap-4">
                    <div className="min-w-0">
                      <h3 className="font-display text-2xl sm:text-3xl font-bold tracking-wide text-white leading-none truncate">
                        {cat.name}
                      </h3>
                      {cat.description && (
                        <p className="text-xs text-[#7F8790] mt-1.5 line-clamp-1">
                          {cat.description}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono-num text-3xl sm:text-4xl font-semibold text-white leading-none">
                        {total}
                      </div>
                      <div className="mt-1 text-[11px] text-[#737B84]">
                        {total === 1 ? 'viatura' : 'viaturas'}
                      </div>
                    </div>
                  </div>

                  {/* Precision Readiness Bar + Unboxed Inline Telemetry */}
                  <div className="space-y-2.5">
                    <div className="h-[3px] w-full bg-white/[0.07] overflow-hidden">
                      <div
                        className="h-full bg-[#7D965B] transition-all duration-300"
                        style={{ width: `${availPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs text-[#8A929C]">
                      <div className="flex items-center gap-2 flex-wrap font-mono-num">
                        <span className="text-[#A2BC7C]">{available} disp.</span>
                        <span aria-hidden="true" className="text-white/20">
                          ·
                        </span>
                        <span className="text-amber-300/90">{maintenance} manut.</span>
                        <span aria-hidden="true" className="text-white/20">
                          ·
                        </span>
                        <span className="text-red-400/90">{unavailable} indisp.</span>
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-white font-medium group-hover:translate-x-1 transition-transform whitespace-nowrap">
                        Acessar
                        <ArrowRight className="w-3.5 h-3.5 text-[#95AF70]" />
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Empty Fleet Onboarding */}
      {summary.totalVehicles === 0 && (
        <section className="rounded-sm border border-white/[0.08] bg-[#0B0D10] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1.5 max-w-2xl">
            <h3 className="font-display text-2xl font-bold tracking-wide text-white">
              Nenhuma viatura cadastrada ainda
            </h3>
            <p className="text-xs sm:text-sm text-[#8A929C] leading-relaxed">
              Inicie o inventário oficial do PMT via cadastro manual ou importação de planilha
              (XLSX/CSV). Se desejar testar o painel antes de inserir os dados reais, carregue
              registros demonstrativos e remova-os depois com um clique.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {can('manageVehicles') && (
              <button
                type="button"
                onClick={onOpenNewVehicle}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] text-white text-xs font-semibold cursor-pointer"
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
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-sm border border-white/15 bg-transparent hover:bg-white/[0.05] text-[#E4E8EC] text-xs font-medium cursor-pointer"
              >
                <Database className="w-3.5 h-3.5 text-[#95AF70]" />
                {demoBusy ? 'Carregando...' : 'Carregar dados de demonstração'}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Unified Operational Shortcuts Strip */}
      <section className="rounded-sm border border-white/[0.08] bg-[#0B0D10] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.07]">
        <button
          type="button"
          onClick={() => onNavigate('requests')}
          className="text-left px-6 py-5 hover:bg-white/[0.03] flex items-center justify-between gap-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <ClipboardCheck className="w-4 h-4 text-[#95AF70] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white">Solicitações pendentes</div>
              <div className="text-xs text-[#7D858E] truncate">
                Aprovações de alterações da frota
              </div>
            </div>
          </div>
          <span className="font-mono-num text-2xl font-semibold text-white shrink-0">
            {summary.pendingRequests}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('maintenance')}
          className="text-left px-6 py-5 hover:bg-white/[0.03] flex items-center justify-between gap-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <Wrench className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white">Manutenções preventivas</div>
              <div className="text-xs text-[#7D858E] truncate">Prazos próximos e vencidos</div>
            </div>
          </div>
          <span className="font-mono-num text-2xl font-semibold text-amber-300 shrink-0">
            {summary.dueSoonMaintenances + summary.overdueMaintenances}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="text-left px-6 py-5 hover:bg-white/[0.03] flex items-center justify-between gap-4 transition-colors cursor-pointer"
        >
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white">Relatórios operacionais</div>
            <div className="text-xs text-[#7D858E] truncate">
              Consumo, custos e exportação PDF/Excel
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#95AF70] shrink-0" />
        </button>
      </section>
    </div>
  );
};
