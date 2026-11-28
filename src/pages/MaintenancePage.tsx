import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Plus, Upload, X } from 'lucide-react';
import { apiFetch, uploadFile } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type {
  AppUser,
  MaintenancePlanView,
  VehicleCategory,
  VehicleRecord,
} from '../types/fleet';

interface MaintenanceLogRow {
  id: number;
  vehicleId: number;
  vehiclePrefix: string;
  vehicleModel: string;
  serviceName: string;
  serviceDate: string;
  serviceKm: number;
  cost: string | null;
  performedByName: string;
  approvedByName: string | null;
  notes: string | null;
}

const STATUS_META: Record<string, { label: string; tone: string }> = {
  em_dia: { label: 'Em dia', tone: 'text-[#9BB67D]' },
  proxima_vencimento: { label: 'Próxima do vencimento', tone: 'text-amber-400' },
  vencida: { label: 'Vencida', tone: 'text-red-400' },
  aguardando_execucao: { label: 'Aguardando execução', tone: 'text-sky-400' },
  aguardando_aprovacao: { label: 'Aguardando aprovação', tone: 'text-amber-300' },
};

export const MaintenancePage: React.FC<{ onOpenVehicle: (id: number) => void }> = ({
  onOpenVehicle,
}) => {
  const { can, markCacheState } = useAuth();
  const [plans, setPlans] = useState<MaintenancePlanView[]>([]);
  const [logs, setLogs] = useState<MaintenanceLogRow[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [categories, setCategories] = useState<VehicleCategory[]>([]);
  const [usersList, setUsersList] = useState<Partial<AppUser>[]>([]);

  const [tab, setTab] = useState<'plans' | 'history'>('plans');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create Plan Modal
  const [planOpen, setPlanOpen] = useState(false);
  const [pName, setPName] = useState('Troca de óleo e filtros');
  const [pDesc, setPDesc] = useState('');
  const [pScope, setPScope] = useState<'vehicle' | 'category'>('vehicle');
  const [pVehicleId, setPVehicleId] = useState('');
  const [pCategoryId, setPCategoryId] = useState('');
  const [pMonths, setPMonths] = useState('3');
  const [pKmInterval, setPKmInterval] = useState('5000');
  const [pLeadDays, setPLeadDays] = useState('15');
  const [pLeadKm, setPLeadKm] = useState('500');
  const [pLastDate, setPLastDate] = useState(new Date().toISOString().slice(0, 10));
  const [pLastKm, setPLastKm] = useState('');
  const [pRespId, setPRespId] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  // Execute Modal
  const [execPlan, setExecPlan] = useState<MaintenancePlanView | null>(null);
  const [execVehicleId, setExecVehicleId] = useState('');
  const [execDate, setExecDate] = useState(new Date().toISOString().slice(0, 10));
  const [execKm, setExecKm] = useState('');
  const [execCost, setExecCost] = useState('');
  const [execNotes, setExecNotes] = useState('');
  const [execAttachment, setExecAttachment] = useState<string | null>(null);
  const [savingExec, setSavingExec] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pRes, lRes, vRes, cRes, uRes] = await Promise.all([
        apiFetch<MaintenancePlanView[]>('/api/maintenance/plans'),
        apiFetch<MaintenanceLogRow[]>('/api/maintenance/logs'),
        apiFetch<VehicleRecord[]>('/api/vehicles'),
        apiFetch<VehicleCategory[]>('/api/categories'),
        apiFetch<Partial<AppUser>[]>('/api/users'),
      ]);
      setPlans(pRes.data);
      setLogs(lRes.data);
      setVehicles(vRes.data);
      setCategories(cRes.data);
      setUsersList(uRes.data);
      markCacheState(pRes.fromCache, pRes.cachedAt);
      if (!pVehicleId && vRes.data.length > 0) {
        setPVehicleId(String(vRes.data[0].id));
        setPLastKm(String(vRes.data[0].currentKm));
      }
      if (!pCategoryId && cRes.data.length > 0) {
        setPCategoryId(String(cRes.data[0].id));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar manutenção preventiva.');
    } finally {
      setLoading(false);
    }
  }, [markCacheState, pCategoryId, pVehicleId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPlan(true);
    setError(null);
    try {
      await apiFetch('/api/maintenance/plans', {
        method: 'POST',
        cacheable: false,
        body: JSON.stringify({
          name: pName.trim(),
          description: pDesc.trim() || null,
          vehicleId: pScope === 'vehicle' && pVehicleId ? Number(pVehicleId) : null,
          categoryId: pScope === 'category' && pCategoryId ? Number(pCategoryId) : null,
          intervalMonths: pMonths ? Number(pMonths) : null,
          intervalKm: pKmInterval ? Number(pKmInterval) : null,
          alertLeadDays: Number(pLeadDays) || 15,
          alertLeadKm: Number(pLeadKm) || 500,
          lastExecutionDate: pLastDate || null,
          lastExecutionKm: pLastKm !== '' ? Number(pLastKm) : null,
          responsibleUserId: pRespId ? Number(pRespId) : null,
        }),
      });
      setPlanOpen(false);
      setFeedback('Plano preventivo configurado com cálculo automático de vencimento.');
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao criar plano preventivo.');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleExecutePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!execPlan) return;
    setSavingExec(true);
    setError(null);
    try {
      const { data } = await apiFetch<{ mode: string; message?: string }>(
        `/api/maintenance/plans/${execPlan.id}/execute`,
        {
          method: 'POST',
          cacheable: false,
          body: JSON.stringify({
            vehicleId: Number(execVehicleId),
            serviceDate: execDate,
            serviceKm: Number(execKm),
            cost: execCost ? Number(execCost) : null,
            notes: execNotes.trim(),
            attachmentUrl: execAttachment,
          }),
        }
      );
      setExecPlan(null);
      setExecNotes('');
      setExecCost('');
      setExecAttachment(null);
      setFeedback(
        data.mode === 'pending_approval'
          ? data.message ||
              'Execução enviada para aprovação autorizada antes de recalcular o vencimento.'
          : 'Execução confirmada e próximo vencimento recalculado automaticamente.'
      );
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar execução.');
    } finally {
      setSavingExec(false);
    }
  };

  const filteredPlans = statusFilter
    ? plans.filter((p) => p.computedStatus === statusFilter)
    : plans;

  const overdueCount = plans.filter((p) => p.computedStatus === 'vencida').length;
  const dueSoonCount = plans.filter((p) => p.computedStatus === 'proxima_vencimento').length;
  const pendingApprovalCount = plans.filter(
    (p) => p.computedStatus === 'aguardando_aprovacao'
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Manutenção Preventiva
          </h1>
          <p className="text-xs text-[#8D96A0]">
            Planos configuráveis por tempo de calendário e quilometragem com painel de pendências
          </p>
        </div>

        {(can('recordMaintenance') || can('manageSettings')) && (
          <button
            type="button"
            onClick={() => setPlanOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] text-xs font-medium text-white cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Novo plano preventivo
          </button>
        )}
      </div>

      {/* Pending Alerts Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'vencida' ? '' : 'vencida')}
          className="text-left rounded-sm border border-white/[0.07] bg-[#0B0D10] hover:bg-[#111418] p-4 cursor-pointer"
        >
          <div className="font-mono-num text-2xl font-semibold text-red-400">{overdueCount}</div>
          <div className="text-xs text-[#9BA3AC] mt-1">Manutenções vencidas</div>
        </button>
        <button
          type="button"
          onClick={() =>
            setStatusFilter(statusFilter === 'proxima_vencimento' ? '' : 'proxima_vencimento')
          }
          className="text-left rounded-sm border border-white/[0.07] bg-[#0B0D10] hover:bg-[#111418] p-4 cursor-pointer"
        >
          <div className="font-mono-num text-2xl font-semibold text-amber-400">
            {dueSoonCount}
          </div>
          <div className="text-xs text-[#9BA3AC] mt-1">Próximas do vencimento</div>
        </button>
        <button
          type="button"
          onClick={() =>
            setStatusFilter(
              statusFilter === 'aguardando_aprovacao' ? '' : 'aguardando_aprovacao'
            )
          }
          className="text-left rounded-sm border border-white/[0.07] bg-[#0B0D10] hover:bg-[#111418] p-4 cursor-pointer"
        >
          <div className="font-mono-num text-2xl font-semibold text-amber-300">
            {pendingApprovalCount}
          </div>
          <div className="text-xs text-[#9BA3AC] mt-1">Aguardando aprovação</div>
        </button>
      </div>

      {feedback && (
        <div className="rounded-sm border border-[#7E965C]/40 bg-[#5B7042]/15 px-4 py-3 text-xs text-[#D6E5C5]">
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-sm border border-red-500/25 bg-red-950/20 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] pb-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('plans')}
            className={`px-3.5 py-2 rounded-sm text-xs font-medium cursor-pointer ${
              tab === 'plans' ? 'bg-[#5B7042] text-white' : 'text-[#9BA3AC] hover:text-white'
            }`}
          >
            Planos configurados ({plans.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-3.5 py-2 rounded-sm text-xs font-medium cursor-pointer ${
              tab === 'history' ? 'bg-[#5B7042] text-white' : 'text-[#9BA3AC] hover:text-white'
            }`}
          >
            Histórico de execuções ({logs.length})
          </button>
        </div>

        {statusFilter && tab === 'plans' && (
          <button
            type="button"
            onClick={() => setStatusFilter('')}
            className="text-xs text-[#A2BC7C] hover:underline cursor-pointer"
          >
            Limpar filtro
          </button>
        )}
      </div>

      {tab === 'plans' ? (
        <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] overflow-hidden">
          {loading ? (
            <div className="p-6 text-xs text-[#8D96A0]">Carregando planos preventivos...</div>
          ) : filteredPlans.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#8D96A0]">
              Nenhum plano preventivo encontrado.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {filteredPlans.map((p) => {
                const st = STATUS_META[p.computedStatus] || {
                  label: p.computedStatus,
                  tone: 'text-[#B6BEC7]',
                };
                return (
                  <div
                    key={p.id}
                    className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[#F3F5F7]">{p.name}</span>
                        <span aria-hidden="true" className="text-[#4F5760]">·</span>
                        {p.vehicleId ? (
                          <button
                            type="button"
                            onClick={() => onOpenVehicle(p.vehicleId!)}
                            className="font-mono-num text-xs font-medium text-[#A2BC7C] hover:underline cursor-pointer"
                          >
                            {p.vehiclePrefix}
                          </button>
                        ) : (
                          <span className="text-xs text-[#C4CCD4]">
                            Categoria: {p.categoryName}
                          </span>
                        )}
                        <span aria-hidden="true" className="text-[#4F5760]">·</span>
                        <span className={`text-xs font-medium ${st.tone}`}>{st.label}</span>
                      </div>

                      <div className="text-xs text-[#8D96A0] flex items-center gap-2 flex-wrap font-mono-num">
                        {p.intervalMonths && <span>A cada {p.intervalMonths} mês(es)</span>}
                        {p.intervalKm && (
                          <span>· A cada {p.intervalKm.toLocaleString('pt-BR')} km</span>
                        )}
                        {p.nextDueDate && (
                          <span>
                            · Próx. data: {p.nextDueDate}
                            {p.daysRemaining !== null
                              ? p.daysRemaining < 0
                                ? ` (${Math.abs(p.daysRemaining)}d atraso)`
                                : ` (${p.daysRemaining}d)`
                              : ''}
                          </span>
                        )}
                        {p.nextDueKm !== null && (
                          <span>· Próx. km: {p.nextDueKm.toLocaleString('pt-BR')}</span>
                        )}
                      </div>
                      {p.responsibleName && (
                        <div className="text-[11px] text-[#7E8791]">
                          Responsável: {p.responsibleName}
                        </div>
                      )}
                    </div>

                    {(can('recordMaintenance') || can('requestChanges')) && (
                      <button
                        type="button"
                        onClick={() => {
                          setExecPlan(p);
                          const targetVehId =
                            p.vehicleId ||
                            vehicles.find((v) => v.categoryId === p.categoryId)?.id ||
                            vehicles[0]?.id;
                          setExecVehicleId(targetVehId ? String(targetVehId) : '');
                          const veh = vehicles.find((v) => v.id === targetVehId);
                          setExecKm(veh ? String(veh.currentKm) : '0');
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-sm border border-white/10 bg-[#121519] hover:bg-[#191D23] text-xs font-medium text-[#ECEFF2] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#95AF70]" />
                        Registrar execução
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] overflow-hidden">
          {logs.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#8D96A0]">
              Nenhuma execução confirmada registrada ainda.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {logs.map((l) => (
                <div key={l.id} className="px-5 py-4 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenVehicle(l.vehicleId)}
                        className="font-mono-num font-semibold text-sm text-[#F3F5F7] hover:text-[#A2BC7C] cursor-pointer"
                      >
                        {l.vehiclePrefix}
                      </button>
                      <span aria-hidden="true" className="text-[#4F5760]">·</span>
                      <span className="font-medium text-[#ECEFF2]">{l.serviceName}</span>
                    </div>
                    <span className="font-mono-num text-[#9BA3AC]">
                      {l.serviceDate} · {l.serviceKm.toLocaleString('pt-BR')} km
                      {l.cost ? ` · R$ ${Number(l.cost).toFixed(2)}` : ''}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#7E8791]">
                    Executado por {l.performedByName}
                    {l.approvedByName ? ` · Confirmado por ${l.approvedByName}` : ''}
                  </div>
                  {l.notes && <p className="text-xs text-[#A9B2BC]">{l.notes}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create Plan Modal */}
      {planOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-sm border border-white/10 bg-[#0B0D10] overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#F3F5F7]">
                Configurar Plano Preventivo
              </h2>
              <button type="button" onClick={() => setPlanOpen(false)} className="text-[#8D96A0]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreatePlan} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#B6BEC7] mb-1">Nome da manutenção *</label>
                  <input
                    required
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Aplicação</label>
                  <select
                    value={pScope}
                    onChange={(e) => setPScope(e.target.value as 'vehicle' | 'category')}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                  >
                    <option value="vehicle">Viatura específica</option>
                    <option value="category">Categoria inteira</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">
                    {pScope === 'vehicle' ? 'Viatura *' : 'Categoria *'}
                  </label>
                  {pScope === 'vehicle' ? (
                    <select
                      required
                      value={pVehicleId}
                      onChange={(e) => {
                        setPVehicleId(e.target.value);
                        const v = vehicles.find((x) => x.id === Number(e.target.value));
                        if (v) setPLastKm(String(v.currentKm));
                      }}
                      className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                    >
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.prefix} — {v.model}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      required
                      value={pCategoryId}
                      onChange={(e) => setPCategoryId(e.target.value)}
                      className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">
                    Intervalo em meses (calendário)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={pMonths}
                    onChange={(e) => setPMonths(e.target.value)}
                    placeholder="Ex.: 3"
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">
                    Intervalo de quilometragem
                  </label>
                  <input
                    type="number"
                    min={100}
                    value={pKmInterval}
                    onChange={(e) => setPKmInterval(e.target.value)}
                    placeholder="Ex.: 5000"
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">
                    Data da última execução
                  </label>
                  <input
                    type="date"
                    value={pLastDate}
                    onChange={(e) => setPLastDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">
                    Km da última execução
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={pLastKm}
                    onChange={(e) => setPLastKm(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">
                    Antecedência do alerta (dias)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={pLeadDays}
                    onChange={(e) => setPLeadDays(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Responsável</label>
                  <select
                    value={pRespId}
                    onChange={(e) => setPRespId(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                  >
                    <option value="">Definir depois</option>
                    {usersList.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.rank ? `${u.rank} ` : ''}
                        {u.warName || u.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#B6BEC7] mb-1">Descrição</label>
                <input
                  value={pDesc}
                  onChange={(e) => setPDesc(e.target.value)}
                  placeholder="Detalhes técnicos do serviço preventivo..."
                  className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2.5 border-t border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setPlanOpen(false)}
                  className="px-4 py-2 rounded-sm border border-white/10 text-xs text-[#B6BEC7]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingPlan}
                  className="px-5 py-2 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] text-xs font-medium text-white cursor-pointer"
                >
                  {savingPlan ? 'Salvando...' : 'Salvar plano'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Execute Plan Modal */}
      {execPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-sm border border-white/10 bg-[#0B0D10] overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#F3F5F7]">
                Registrar Execução — {execPlan.name}
              </h2>
              <button type="button" onClick={() => setExecPlan(null)} className="text-[#8D96A0]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleExecutePlan} className="p-6 space-y-4">
              {!execPlan.vehicleId && (
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Viatura atendida *</label>
                  <select
                    required
                    value={execVehicleId}
                    onChange={(e) => setExecVehicleId(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                  >
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.prefix} — {v.model}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Data *</label>
                  <input
                    type="date"
                    required
                    value={execDate}
                    onChange={(e) => setExecDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Quilometragem *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={execKm}
                    onChange={(e) => setExecKm(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#B6BEC7] mb-1">Custo opcional (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={execCost}
                  onChange={(e) => setExecCost(e.target.value)}
                  className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-[#B6BEC7] mb-1">
                  Serviço realizado e observações *
                </label>
                <textarea
                  required
                  minLength={3}
                  rows={3}
                  value={execNotes}
                  onChange={(e) => setExecNotes(e.target.value)}
                  className="w-full p-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                />
              </div>
              <div>
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-sm border border-white/10 bg-[#070809] text-xs text-[#C8D0D8] cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#95AF70]" />
                  {execAttachment ? 'Comprovante anexado' : 'Anexar foto ou OS (opcional)'}
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    className="hidden"
                    onChange={async (ev) => {
                      const f = ev.target.files?.[0];
                      if (!f) return;
                      const up = await uploadFile(f);
                      setExecAttachment(up.fileUrl);
                    }}
                  />
                </label>
              </div>
              <div className="pt-2 flex justify-end gap-2 border-t border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setExecPlan(null)}
                  className="px-4 py-2 rounded-sm border border-white/10 text-xs text-[#B6BEC7]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingExec}
                  className="px-5 py-2 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] text-xs font-medium text-white cursor-pointer"
                >
                  {savingExec ? 'Registrando...' : 'Confirmar registro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
