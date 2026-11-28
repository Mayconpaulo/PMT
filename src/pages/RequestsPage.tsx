import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  RotateCcw,
  Trash2,
  X,
  WifiOff,
} from 'lucide-react';
import {
  apiFetch,
  buildAuthenticatedFileUrl,
  getOfflineQueue,
  removeOfflineQueuedRequest,
  OfflineQueuedRequest,
} from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface RequestRecord {
  id: number;
  vehicleId: number;
  vehiclePrefix: string;
  vehicleModel: string;
  requestType: string;
  fieldName: string | null;
  currentValue: Record<string, unknown> | null;
  proposedValue: Record<string, unknown>;
  justification: string;
  attachmentUrl: string | null;
  status: string;
  requestedByName: string;
  reviewedByName: string | null;
  decisionJustification: string | null;
  requestedAt: string;
  reviewedAt: string | null;
}

const TYPE_LABELS: Record<string, string> = {
  odometer: 'Quilometragem',
  status: 'Situação da viatura',
  oil_change: 'Troca de óleo',
  maintenance: 'Manutenção',
  vehicle_data: 'Dados cadastrais',
  fuel: 'Abastecimento',
};

const STATUS_STYLE: Record<string, { label: string; tone: string }> = {
  pendente: { label: 'Pendente', tone: 'text-amber-400' },
  aprovada: { label: 'Aprovada', tone: 'text-[#9BB67D]' },
  rejeitada: { label: 'Rejeitada', tone: 'text-red-400' },
  correcao_solicitada: { label: 'Correção solicitada', tone: 'text-sky-400' },
};

function formatValueObject(obj: Record<string, unknown> | null): string {
  if (!obj || Object.keys(obj).length === 0) return '—';
  return Object.entries(obj)
    .filter(([, val]) => val !== null && val !== undefined && val !== '')
    .map(([k, val]) => `${k}: ${String(val)}`)
    .join(' · ');
}

export const RequestsPage: React.FC<{ onOpenVehicle: (id: number) => void }> = ({
  onOpenVehicle,
}) => {
  const { can, refreshProfile, syncOfflineNow, isOnline } = useAuth();
  const [requests, setRequests] = useState<RequestRecord[]>([]);
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuedRequest[]>(() => getOfflineQueue());
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Decision Modal
  const [activeReq, setActiveReq] = useState<RequestRecord | null>(null);
  const [decision, setDecision] = useState<'aprovada' | 'rejeitada' | 'correcao_solicitada'>('aprovada');
  const [decisionText, setDecisionText] = useState('');
  const [savingDecision, setSavingDecision] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
      const { data } = await apiFetch<RequestRecord[]>(`/api/requests${qs}`);
      setRequests(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar solicitações.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadRequests();
    const syncQueueListener = () => setOfflineQueue(getOfflineQueue());
    window.addEventListener('siga-offline-queue-changed', syncQueueListener);
    return () => window.removeEventListener('siga-offline-queue-changed', syncQueueListener);
  }, [loadRequests]);

  const handleDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReq) return;
    setSavingDecision(true);
    setError(null);
    try {
      await apiFetch(`/api/requests/${activeReq.id}/decision`, {
        method: 'POST',
        cacheable: false,
        body: JSON.stringify({
          decision,
          decisionJustification: decisionText.trim(),
        }),
      });
      setActiveReq(null);
      setDecisionText('');
      await loadRequests();
      await refreshProfile();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar decisão.');
    } finally {
      setSavingDecision(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
          Solicitações e Aprovações
        </h1>
        <p className="text-xs text-[#8D96A0]">
          Análise controlada de propostas de alteração com histórico permanente e rastreabilidade
        </p>
      </div>

      {/* Offline Queue Section */}
      {offlineQueue.length > 0 && (
        <div className="rounded-sm border border-amber-500/25 bg-amber-950/20 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
              <WifiOff className="w-4 h-4 text-amber-400" />
              Fila Offline Local ({offlineQueue.length} aguardando sincronização)
            </div>
            {isOnline && (
              <button
                type="button"
                onClick={async () => {
                  await syncOfflineNow();
                  setOfflineQueue(getOfflineQueue());
                  await loadRequests();
                }}
                className="px-3 py-1.5 rounded-sm bg-amber-500/20 hover:bg-amber-500/30 text-xs font-medium text-amber-100 cursor-pointer"
              >
                Enviar fila para aprovação
              </button>
            )}
          </div>
          <div className="divide-y divide-amber-500/15">
            {offlineQueue.map((item) => (
              <div key={item.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-mono-num font-semibold text-amber-100">
                    {item.vehiclePrefix}
                  </span>{' '}
                  · {TYPE_LABELS[item.payload.requestType] || item.payload.requestType} —{' '}
                  <span className="text-amber-200/80">{item.payload.justification}</span>
                </div>
                <button
                  type="button"
                  onClick={() => removeOfflineQueuedRequest(item.id)}
                  className="text-amber-300/70 hover:text-amber-100 p-1"
                  title="Remover da fila local"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Segmented Status Filter */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { val: '', label: 'Todas' },
          { val: 'pendente', label: 'Pendentes' },
          { val: 'aprovada', label: 'Aprovadas' },
          { val: 'rejeitada', label: 'Rejeitadas' },
          { val: 'correcao_solicitada', label: 'Correção solicitada' },
        ].map((f) => (
          <button
            key={f.val}
            type="button"
            onClick={() => setStatusFilter(f.val)}
            className={`px-3.5 py-2 rounded-sm text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              statusFilter === f.val
                ? 'bg-[#5B7042] text-white'
                : 'bg-[#0B0D10] border border-white/[0.07] text-[#9BA3AC] hover:text-white'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-sm border border-red-500/25 bg-red-950/20 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-28 rounded-sm bg-[#0B0D10] animate-pulse" />
          ))}
        </div>
      ) : requests.length === 0 ? (
        <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] p-10 text-center text-xs text-[#8D96A0]">
          Nenhuma solicitação encontrada para este filtro.
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((req) => {
            const st = STATUS_STYLE[req.status] || { label: req.status, tone: 'text-[#B6BEC7]' };
            const isPending =
              req.status === 'pendente' || req.status === 'correcao_solicitada';

            return (
              <div
                key={req.id}
                className="rounded-sm border border-white/[0.07] bg-[#0B0D10] p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap text-xs">
                      <button
                        type="button"
                        onClick={() => onOpenVehicle(req.vehicleId)}
                        className="font-mono-num font-semibold text-sm text-[#F3F5F7] hover:text-[#A2BC7C] cursor-pointer"
                      >
                        {req.vehiclePrefix}
                      </button>
                      <span aria-hidden="true" className="text-[#4F5760]">·</span>
                      <span className="text-[#C4CCD4]">
                        {TYPE_LABELS[req.requestType] || req.requestType}
                      </span>
                      <span aria-hidden="true" className="text-[#4F5760]">·</span>
                      <span className={`font-medium ${st.tone}`}>{st.label}</span>
                    </div>
                    <div className="text-[11px] text-[#7E8791] font-mono-num">
                      Solicitante: {req.requestedByName} ·{' '}
                      {new Date(req.requestedAt).toLocaleString('pt-BR')}
                    </div>
                  </div>

                  {can('approveRequests') && isPending && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveReq(req);
                          setDecision('aprovada');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] text-xs font-medium text-white cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Aprovar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveReq(req);
                          setDecision('correcao_solicitada');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-white/10 bg-[#121519] hover:bg-[#191D23] text-xs font-medium text-[#D7DDE4] cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Correção
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveReq(req);
                          setDecision('rejeitada');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-red-500/30 bg-red-950/30 hover:bg-red-950/50 text-xs font-medium text-red-200 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        Rejeitar
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-[#090B0D] rounded-sm p-3.5 border border-white/[0.05]">
                  <div>
                    <div className="text-[11px] text-[#7E8791] mb-0.5">Informação anterior</div>
                    <div className="font-mono-num text-[#B6BEC7]">
                      {formatValueObject(req.currentValue)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#7E8791] mb-0.5">Valor proposto</div>
                    <div className="font-mono-num text-[#ECEFF2]">
                      {formatValueObject(req.proposedValue)}
                    </div>
                  </div>
                </div>

                <div className="text-xs text-[#C4CCD4] space-y-1">
                  <div>
                    <span className="text-[#7E8791]">Justificativa: </span>
                    {req.justification}
                  </div>
                  {req.attachmentUrl && (
                    <button
                      type="button"
                      onClick={async () => {
                        const url = await buildAuthenticatedFileUrl(req.attachmentUrl!);
                        const a = document.createElement('a');
                        a.href = url;
                        a.target = '_blank';
                        a.rel = 'noopener noreferrer';
                        a.click();
                      }}
                      className="inline-flex items-center gap-1 text-[#A2BC7C] hover:underline cursor-pointer"
                    >
                      Visualizar comprovante anexo
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {req.reviewedByName && (
                  <div className="pt-3 border-t border-white/[0.06] text-xs text-[#8D96A0] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Decisão por <strong className="text-[#DDE2E7]">{req.reviewedByName}</strong>:{' '}
                      {req.decisionJustification}
                    </span>
                    {req.reviewedAt && (
                      <span className="font-mono-num">
                        {new Date(req.reviewedAt).toLocaleString('pt-BR')}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Decision Modal */}
      {activeReq && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-sm border border-white/10 bg-[#0B0D10] overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#F3F5F7]">
                {decision === 'aprovada'
                  ? 'Confirmar Aprovação'
                  : decision === 'rejeitada'
                  ? 'Rejeitar Solicitação'
                  : 'Solicitar Correção'}{' '}
                — {activeReq.vehiclePrefix}
              </h2>
              <button
                type="button"
                onClick={() => setActiveReq(null)}
                className="text-[#8D96A0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleDecisionSubmit} className="p-6 space-y-4">
              <p className="text-xs text-[#9BA3AC]">
                {decision === 'aprovada'
                  ? 'Ao aprovar, a alteração será incorporada imediatamente ao registro oficial da viatura com trilha de auditoria.'
                  : 'Esta decisão será registrada permanentemente no histórico e notificada ao solicitante.'}
              </p>
              <div>
                <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                  Justificativa da decisão *
                </label>
                <textarea
                  required
                  minLength={3}
                  rows={3}
                  value={decisionText}
                  onChange={(e) => setDecisionText(e.target.value)}
                  placeholder="Registre o despacho ou observação da análise..."
                  className="w-full p-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                />
              </div>
              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveReq(null)}
                  className="px-4 py-2 rounded-sm border border-white/10 text-xs text-[#B6BEC7]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingDecision}
                  className={`px-5 py-2 rounded-sm text-xs font-medium text-white cursor-pointer ${
                    decision === 'rejeitada'
                      ? 'bg-red-700 hover:bg-red-600'
                      : 'bg-[#5B7042] hover:bg-[#6A824E]'
                  }`}
                >
                  {savingDecision ? 'Processando...' : 'Confirmar decisão'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
