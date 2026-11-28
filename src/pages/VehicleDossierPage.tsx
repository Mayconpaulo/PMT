import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Edit3,
  ExternalLink,
  FileText,
  Send,
  Upload,
  X,
} from 'lucide-react';
import {
  apiFetch,
  buildAuthenticatedFileUrl,
  enqueueOfflineRequest,
  uploadFile,
} from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Vehicle3DViewer } from '../components/Vehicle3DViewer';
import type {
  AppUser,
  MaintenancePlanView,
  VehicleRecord,
  VehicleStatusConfig,
} from '../types/fleet';

interface DossierResponse {
  vehicle: VehicleRecord;
  fuelSummary: {
    avgKmPerL: number | null;
    totalFuelLiters: number;
    totalFuelCost: number;
    entriesCount: number;
  };
  documents: {
    id: number;
    title: string;
    docType: string;
    fileUrl: string;
    fileName: string;
    uploadedByName: string | null;
    notes: string | null;
    createdAt: string;
  }[];
  odometerLogs: {
    id: number;
    previousKm: number;
    newKm: number;
    isCorrection: boolean;
    isInconsistent: boolean;
    recordedByName: string;
    approvedByName: string | null;
    notes: string | null;
    attachmentUrl: string | null;
    recordedAt: string;
  }[];
  fuelLogs: {
    id: number;
    fueledAt: string;
    odometerKm: number;
    liters: string;
    totalValue: string;
    station: string;
    recordedByName: string;
    calculatedKmPerL: string | null;
    anomalyNote: string | null;
    notes: string | null;
  }[];
  maintenancePlans: MaintenancePlanView[];
  maintenanceLogs: {
    id: number;
    serviceName: string;
    serviceDate: string;
    serviceKm: number;
    cost: string | null;
    performedByName: string;
    approvedByName: string | null;
    notes: string | null;
  }[];
  statusHistory: {
    id: number;
    previousLabel: string;
    newLabel: string;
    changedByName: string;
    justification: string;
    createdAt: string;
  }[];
  changeRequests: {
    id: number;
    requestType: string;
    status: string;
    justification: string;
    requestedByName: string;
    reviewedByName: string | null;
    decisionJustification: string | null;
    requestedAt: string;
    proposedValue: Record<string, unknown>;
  }[];
  auditLogs: {
    id: number;
    action: string;
    actorLabel: string;
    justification: string | null;
    createdAt: string;
  }[];
}

interface VehicleDossierPageProps {
  vehicleId: number;
  onBack: () => void;
}

type DossierTab = 'overview' | 'maintenance' | 'fuel' | 'odometer' | 'history';

export const VehicleDossierPage: React.FC<VehicleDossierPageProps> = ({
  vehicleId,
  onBack,
}) => {
  const { can, isOnline, markCacheState } = useAuth();
  const [dossier, setDossier] = useState<DossierResponse | null>(null);
  const [statuses, setStatuses] = useState<VehicleStatusConfig[]>([]);
  const [usersList, setUsersList] = useState<Partial<AppUser>[]>([]);
  const [activeTab, setActiveTab] = useState<DossierTab>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Request Change Modal
  const [reqOpen, setReqOpen] = useState(false);
  const [reqType, setReqType] = useState<
    'odometer' | 'status' | 'oil_change' | 'maintenance' | 'vehicle_data'
  >('odometer');
  const [reqKm, setReqKm] = useState('');
  const [reqStatus, setReqStatus] = useState('em_manutencao');
  const [reqServiceName, setReqServiceName] = useState('Troca de óleo do motor');
  const [reqServiceDate, setReqServiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [reqPlate, setReqPlate] = useState('');
  const [reqNotes, setReqNotes] = useState('');
  const [reqJustification, setReqJustification] = useState('');
  const [reqAttachment, setReqAttachment] = useState<string | null>(null);
  const [submittingReq, setSubmittingReq] = useState(false);

  // Direct Official Edit Modal (manageVehicles)
  const [editOpen, setEditOpen] = useState(false);
  const [editBrand, setEditBrand] = useState('');
  const [editModel, setEditModel] = useState('');
  const [editYear, setEditYear] = useState('');
  const [editPlate, setEditPlate] = useState('');
  const [editAsset, setEditAsset] = useState('');
  const [editKm, setEditKm] = useState('');
  const [editStatus, setEditStatus] = useState('');
  const [editSponsor, setEditSponsor] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editJustification, setEditJustification] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Attach Document Modal
  const [docOpen, setDocOpen] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState<'foto' | 'documento' | 'comprovante' | 'laudo'>('documento');
  const [docNotes, setDocNotes] = useState('');
  const [docFile, setDocFile] = useState<{ fileUrl: string; fileName: string } | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const loadDossier = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dRes, sRes, uRes] = await Promise.all([
        apiFetch<DossierResponse>(`/api/vehicles/${vehicleId}`),
        apiFetch<VehicleStatusConfig[]>('/api/statuses'),
        apiFetch<Partial<AppUser>[]>('/api/users'),
      ]);
      setDossier(dRes.data);
      setStatuses(sRes.data);
      setUsersList(uRes.data);
      markCacheState(dRes.fromCache, dRes.cachedAt);

      const v = dRes.data.vehicle;
      setReqKm(String(v.currentKm));
      setReqPlate(v.plate || '');
      setReqNotes(v.notes || '');
      setEditBrand(v.brand);
      setEditModel(v.model);
      setEditYear(v.year ? String(v.year) : '');
      setEditPlate(v.plate || '');
      setEditAsset(v.assetNumber || '');
      setEditKm(String(v.currentKm));
      setEditStatus(v.statusSlug);
      setEditSponsor(v.sponsorUserId ? String(v.sponsorUserId) : '');
      setEditNotes(v.notes || '');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar prontuário.');
    } finally {
      setLoading(false);
    }
  }, [vehicleId, markCacheState]);

  useEffect(() => {
    loadDossier();
  }, [loadDossier]);

  const openProtectedFile = async (fileUrl: string) => {
    const url = await buildAuthenticatedFileUrl(fileUrl);
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier) return;
    setSubmittingReq(true);
    setError(null);
    setBanner(null);

    let proposedValue: Record<string, unknown> = {};
    if (reqType === 'odometer') {
      proposedValue = { currentKm: Number(reqKm) };
    } else if (reqType === 'status') {
      proposedValue = { statusSlug: reqStatus };
    } else if (reqType === 'oil_change' || reqType === 'maintenance') {
      proposedValue = {
        serviceName: reqServiceName,
        serviceDate: reqServiceDate,
        serviceKm: Number(reqKm) || dossier.vehicle.currentKm,
      };
    } else {
      proposedValue = { plate: reqPlate || null, notes: reqNotes || null };
    }

    const payload = {
      vehicleId: dossier.vehicle.id,
      requestType: reqType,
      fieldName: reqType,
      proposedValue,
      justification: reqJustification.trim(),
      attachmentUrl: reqAttachment,
    };

    try {
      if (!isOnline) {
        enqueueOfflineRequest(dossier.vehicle.prefix, payload);
        setBanner(
          'Sem conexão: solicitação salva na fila offline. Ela será enviada automaticamente para aprovação quando a rede retornar.'
        );
        setReqOpen(false);
        setReqJustification('');
        return;
      }

      await apiFetch('/api/requests', {
        method: 'POST',
        cacheable: false,
        body: JSON.stringify(payload),
      });
      setBanner('Solicitação registrada e encaminhada para análise autorizada.');
      setReqOpen(false);
      setReqJustification('');
      setReqAttachment(null);
      await loadDossier();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar solicitação.');
    } finally {
      setSubmittingReq(false);
    }
  };

  const handleSaveOfficialEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier) return;
    setSavingEdit(true);
    setError(null);
    try {
      await apiFetch(`/api/vehicles/${dossier.vehicle.id}`, {
        method: 'PATCH',
        cacheable: false,
        body: JSON.stringify({
          brand: editBrand.trim(),
          model: editModel.trim(),
          year: editYear ? Number(editYear) : null,
          plate: editPlate.trim() || null,
          assetNumber: editAsset.trim() || null,
          currentKm: Number(editKm),
          statusSlug: editStatus,
          sponsorUserId: editSponsor ? Number(editSponsor) : null,
          notes: editNotes.trim() || null,
          justification: editJustification.trim() || undefined,
        }),
      });
      setEditOpen(false);
      setEditJustification('');
      setBanner('Dados oficiais atualizados com registro em trilha de auditoria.');
      await loadDossier();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar dados oficiais.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSaveDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier || !docFile) return;
    try {
      await apiFetch(`/api/vehicles/${dossier.vehicle.id}/documents`, {
        method: 'POST',
        cacheable: false,
        body: JSON.stringify({
          title: docTitle.trim(),
          docType,
          fileUrl: docFile.fileUrl,
          fileName: docFile.fileName,
          notes: docNotes.trim() || null,
        }),
      });
      setDocOpen(false);
      setDocTitle('');
      setDocNotes('');
      setDocFile(null);
      await loadDossier();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao anexar documento.');
    }
  };

  if (loading && !dossier) {
    return (
      <div className="space-y-6">
        <div className="h-10 w-48 rounded-sm bg-[#0B0D10] animate-pulse" />
        <div className="h-96 rounded-sm bg-[#0B0D10] animate-pulse" />
      </div>
    );
  }

  if (!dossier) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs text-[#9BA3AC] hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          Voltar para viaturas
        </button>
        <div className="rounded-sm border border-red-500/25 bg-red-950/20 p-6 text-sm text-red-200">
          {error || 'Prontuário indisponível.'}
        </div>
      </div>
    );
  }

  const v = dossier.vehicle;
  const statusColor =
    v.statusGroup === 'available'
      ? 'text-[#9BB67D]'
      : v.statusGroup === 'maintenance'
      ? 'text-amber-400'
      : 'text-red-400';

  const maintLabel: Record<string, { text: string; tone: string }> = {
    em_dia: { text: 'Em dia', tone: 'text-[#9BB67D]' },
    proxima_vencimento: { text: 'Próxima do vencimento', tone: 'text-amber-400' },
    vencida: { text: 'Vencida', tone: 'text-red-400' },
    aguardando_execucao: { text: 'Aguardando execução', tone: 'text-sky-400' },
    aguardando_aprovacao: { text: 'Aguardando aprovação', tone: 'text-amber-300' },
  };

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Primary Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-[#9BA3AC] hover:text-white transition-colors w-fit cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Voltar à listagem de viaturas
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          {can('requestChanges') && (
            <button
              type="button"
              onClick={() => setReqOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-sm border border-white/10 bg-[#0C0E11] hover:bg-[#1C222A] text-xs font-medium text-[#E4E8EC] transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5 text-[#95AF70]" />
              Propor alteração
            </button>
          )}
          {can('manageVehicles') && (
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] text-xs font-medium text-white transition-colors cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Editar prontuário oficial
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div className="rounded-sm border border-[#7E965C]/40 bg-[#5B7042]/15 px-4 py-3 text-xs text-[#D6E5C5]">
          {banner}
        </div>
      )}
      {error && (
        <div className="rounded-sm border border-red-500/25 bg-red-950/20 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Hero Split: 3D Viewer + Key Dossier Identity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7">
          <Vehicle3DViewer
            categoryName={v.categoryName || 'Viatura'}
            categorySlug={v.categorySlug || 'viatura'}
            fallbackImageUrl={v.categoryImageUrl}
            model3dUrl={v.categoryModel3dUrl}
            model3dPreset={v.categoryModel3dPreset}
          />
        </div>

        <div className="lg:col-span-5 rounded-sm border border-white/[0.07] bg-[#0B0D10] p-6 flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-[#95AF70] font-medium flex items-center gap-2">
                  <span>{v.categoryName}</span>
                  {v.isDemo && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-400">Registro demonstrativo fictício</span>
                    </>
                  )}
                </div>
                <h1 className="font-display text-3xl font-bold tracking-tight text-[#F3F5F7] mt-1 font-mono-num">
                  {v.prefix}
                </h1>
                <p className="text-sm text-[#B6BEC7] mt-0.5">
                  {v.brand} {v.model}
                  {v.year ? ` · ${v.year}` : ''}
                </p>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-[#7E8791]">Situação</div>
                <div className={`text-sm font-semibold mt-0.5 ${statusColor}`}>
                  {v.statusLabel}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-4 border-t border-white/[0.07]">
              <div>
                <div className="text-[11px] text-[#7E8791]">Quilometragem oficial</div>
                <div className="font-mono-num text-xl font-semibold text-[#F3F5F7] mt-0.5">
                  {v.currentKm.toLocaleString('pt-BR')} km
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#7E8791]">Padrinho responsável</div>
                <div className="text-sm font-medium text-[#ECEFF2] mt-1">
                  {v.sponsorName || 'Não atribuído'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#7E8791]">Placa</div>
                <div className="font-mono-num text-sm text-[#DDE2E7] mt-0.5">
                  {v.plate || 'Não aplicável'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#7E8791]">Patrimônio / EB</div>
                <div className="font-mono-num text-sm text-[#DDE2E7] mt-0.5">
                  {v.assetNumber || 'Não aplicável'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#7E8791]">Combustível</div>
                <div className="text-sm text-[#DDE2E7] mt-0.5">{v.fuelType || '—'}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#7E8791]">Consumo médio</div>
                <div className="font-mono-num text-sm text-[#DDE2E7] mt-0.5">
                  {dossier.fuelSummary.avgKmPerL
                    ? `${dossier.fuelSummary.avgKmPerL} km/L`
                    : 'Sem média'}
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-white/[0.07] text-[11px] text-[#7E8791] flex items-center justify-between">
            <span>Cadastrada em {new Date(v.createdAt).toLocaleDateString('pt-BR')}</span>
            <span>Atualizada em {new Date(v.updatedAt).toLocaleDateString('pt-BR')}</span>
          </div>
        </div>
      </div>

      {/* Prontuário Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-white/[0.07] pb-2">
        {(
          [
            { id: 'overview', label: 'Dados e Documentos' },
            { id: 'maintenance', label: `Manutenção (${dossier.maintenancePlans.length})` },
            { id: 'fuel', label: `Abastecimentos (${dossier.fuelLogs.length})` },
            { id: 'odometer', label: 'Hodômetro e Situação' },
            { id: 'history', label: 'Solicitações e Auditoria' },
          ] as { id: DossierTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-2 rounded-sm text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === tab.id
                ? 'bg-[#5B7042] text-white'
                : 'text-[#9BA3AC] hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 rounded-sm border border-white/[0.07] bg-[#0B0D10] p-5 space-y-3">
            <h2 className="font-display text-sm font-semibold text-[#F3F5F7]">
              Observações do Prontuário
            </h2>
            <p className="text-sm text-[#B6BEC7] leading-relaxed whitespace-pre-wrap">
              {v.notes || 'Nenhuma observação cadastrada para esta viatura.'}
            </p>
          </div>

          <div className="lg:col-span-6 rounded-sm border border-white/[0.07] bg-[#0B0D10] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-[#F3F5F7]">
                Documentos e Fotografias Associadas
              </h2>
              {(can('manageVehicles') || can('requestChanges')) && (
                <button
                  type="button"
                  onClick={() => setDocOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A2BC7C] hover:text-[#C4DFAA] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Anexar arquivo
                </button>
              )}
            </div>

            {dossier.documents.length === 0 ? (
              <p className="text-xs text-[#7E8791]">
                Nenhum documento ou fotografia anexada ainda.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {dossier.documents.map((doc) => (
                  <div key={doc.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <FileText className="w-4 h-4 text-[#95AF70] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#ECEFF2] truncate">
                          {doc.title}
                        </div>
                        <div className="text-[11px] text-[#7E8791]">
                          {doc.docType} · {new Date(doc.createdAt).toLocaleDateString('pt-BR')}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openProtectedFile(doc.fileUrl)}
                      className="inline-flex items-center gap-1 text-xs text-[#A2BC7C] hover:underline shrink-0 cursor-pointer"
                    >
                      Abrir
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'maintenance' && (
        <div className="space-y-6">
          <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.07] bg-[#090B0D] text-xs font-semibold text-[#E4E8EC]">
              Planos de Manutenção Preventiva
            </div>
            {dossier.maintenancePlans.length === 0 ? (
              <div className="p-6 text-xs text-[#7E8791]">
                Nenhum plano preventivo configurado para esta viatura ou categoria.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {dossier.maintenancePlans.map((p) => {
                  const st = maintLabel[p.computedStatus] || {
                    text: p.computedStatus,
                    tone: 'text-[#B6BEC7]',
                  };
                  return (
                    <div
                      key={p.id}
                      className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="text-sm font-medium text-[#F3F5F7]">{p.name}</div>
                        <div className="text-xs text-[#8D96A0] flex items-center gap-2 flex-wrap font-mono-num">
                          <span className={st.tone}>{st.text}</span>
                          {p.nextDueDate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Próxima data: {p.nextDueDate}</span>
                            </>
                          )}
                          {p.nextDueKm !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Limite: {p.nextDueKm.toLocaleString('pt-BR')} km</span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="text-xs text-[#8D96A0] font-mono-num">
                        Última: {p.lastExecutionDate || '—'}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.07] bg-[#090B0D] text-xs font-semibold text-[#E4E8EC]">
              Histórico de Serviços Executados
            </div>
            {dossier.maintenanceLogs.length === 0 ? (
              <div className="p-6 text-xs text-[#7E8791]">
                Nenhum serviço executado registrado ainda.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {dossier.maintenanceLogs.map((m) => (
                  <div key={m.id} className="px-5 py-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-[#ECEFF2]">{m.serviceName}</span>
                      <span className="text-xs font-mono-num text-[#9BA3AC]">
                        {m.serviceDate} · {m.serviceKm.toLocaleString('pt-BR')} km
                      </span>
                    </div>
                    <div className="text-xs text-[#8D96A0]">
                      Executado por {m.performedByName}
                      {m.approvedByName ? ` · Confirmado por ${m.approvedByName}` : ''}
                    </div>
                    {m.notes && <p className="text-xs text-[#A9B2BC] pt-0.5">{m.notes}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'fuel' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] p-4">
              <div className="text-xs text-[#8D96A0]">Consumo médio calculado</div>
              <div className="font-mono-num text-xl font-semibold text-[#F3F5F7] mt-1">
                {dossier.fuelSummary.avgKmPerL ? `${dossier.fuelSummary.avgKmPerL} km/L` : '—'}
              </div>
            </div>
            <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] p-4">
              <div className="text-xs text-[#8D96A0]">Total abastecido</div>
              <div className="font-mono-num text-xl font-semibold text-[#F3F5F7] mt-1">
                {dossier.fuelSummary.totalFuelLiters.toLocaleString('pt-BR')} L
              </div>
            </div>
            <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] p-4">
              <div className="text-xs text-[#8D96A0]">Despesa acumulada</div>
              <div className="font-mono-num text-xl font-semibold text-[#F3F5F7] mt-1">
                R$ {dossier.fuelSummary.totalFuelCost.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
              </div>
            </div>
          </div>

          <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] overflow-hidden">
            {dossier.fuelLogs.length === 0 ? (
              <div className="p-6 text-xs text-[#7E8791]">
                Nenhum abastecimento registrado para esta viatura.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {dossier.fuelLogs.map((f) => (
                  <div key={f.id} className="px-5 py-3.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#ECEFF2]">{f.station}</span>
                      <span className="font-mono-num text-[#9BA3AC]">
                        {new Date(f.fueledAt).toLocaleDateString('pt-BR')} ·{' '}
                        {f.odometerKm.toLocaleString('pt-BR')} km · {Number(f.liters).toFixed(2)} L ·
                        R$ {Number(f.totalValue).toFixed(2)}
                        {f.calculatedKmPerL ? ` · ${f.calculatedKmPerL} km/L` : ''}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#7E8791]">
                      Registrado por {f.recordedByName}
                    </div>
                    {f.anomalyNote && (
                      <div className="text-xs text-amber-300 flex items-start gap-2 pt-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{f.anomalyNote}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'odometer' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.07] bg-[#090B0D] text-xs font-semibold text-[#E4E8EC]">
              Histórico de Quilometragem
            </div>
            <div className="divide-y divide-white/[0.06]">
              {dossier.odometerLogs.map((o) => (
                <div key={o.id} className="px-5 py-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs font-mono-num">
                    <span className="text-[#ECEFF2]">
                      {o.previousKm.toLocaleString('pt-BR')} km → {o.newKm.toLocaleString('pt-BR')} km
                    </span>
                    <span className="text-[#7E8791]">
                      {new Date(o.recordedAt).toLocaleDateString('pt-BR')}
                    </span>
                  </div>
                  {o.isInconsistent && (
                    <div className="text-xs text-amber-400">
                      Sinalização: redução ou correção de hodômetro registrada com justificativa
                    </div>
                  )}
                  <div className="text-[11px] text-[#8D96A0]">
                    Por {o.recordedByName}
                    {o.approvedByName ? ` · Autorizado por ${o.approvedByName}` : ''}
                  </div>
                  {o.notes && <p className="text-xs text-[#A9B2BC]">{o.notes}</p>}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.07] bg-[#090B0D] text-xs font-semibold text-[#E4E8EC]">
              Histórico de Situação e Disponibilidade
            </div>
            <div className="divide-y divide-white/[0.06]">
              {dossier.statusHistory.map((s) => (
                <div key={s.id} className="px-5 py-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#ECEFF2]">
                      {s.previousLabel} → {s.newLabel}
                    </span>
                    <span className="font-mono-num text-[#7E8791]">
                      {new Date(s.createdAt).toLocaleDateString('pt-BR')}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#8D96A0]">Responsável: {s.changedByName}</div>
                  <p className="text-xs text-[#A9B2BC]">{s.justification}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'history' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.07] bg-[#090B0D] text-xs font-semibold text-[#E4E8EC]">
              Solicitações da Viatura
            </div>
            {dossier.changeRequests.length === 0 ? (
              <div className="p-6 text-xs text-[#7E8791]">Nenhuma solicitação registrada.</div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {dossier.changeRequests.map((r) => (
                  <div key={r.id} className="px-5 py-3.5 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#ECEFF2]">
                        {r.requestType} · {r.status}
                      </span>
                      <span className="font-mono-num text-[#7E8791]">
                        {new Date(r.requestedAt).toLocaleDateString('pt-BR')}
                      </span>
                    </div>
                    <p className="text-xs text-[#A9B2BC]">{r.justification}</p>
                    <div className="text-[11px] text-[#7E8791]">
                      Solicitante: {r.requestedByName}
                      {r.reviewedByName ? ` · Analisado por ${r.reviewedByName}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.07] bg-[#090B0D] text-xs font-semibold text-[#E4E8EC]">
              Trilha de Auditoria Imutável
            </div>
            <div className="divide-y divide-white/[0.06]">
              {dossier.auditLogs.map((a) => (
                <div key={a.id} className="px-5 py-3 space-y-0.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#ECEFF2]">{a.action}</span>
                    <span className="font-mono-num text-[#7E8791]">
                      {new Date(a.createdAt).toLocaleString('pt-BR')}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#8D96A0]">{a.actorLabel}</div>
                  {a.justification && <p className="text-xs text-[#A9B2BC]">{a.justification}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Request Change (Approval Flow) */}
      {reqOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-sm border border-white/10 bg-[#0B0D10] overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-[#F3F5F7]">
                  Propor Alteração — {v.prefix}
                </h2>
                <p className="text-xs text-[#8D96A0]">
                  Toda proposta passa por aprovação antes de alterar dados oficiais
                </p>
              </div>
              <button type="button" onClick={() => setReqOpen(false)} className="text-[#8D96A0]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitRequest} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                  Tipo de solicitação
                </label>
                <select
                  value={reqType}
                  onChange={(e) => setReqType(e.target.value as typeof reqType)}
                  className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                >
                  <option value="odometer">Atualização de quilometragem</option>
                  <option value="status">Alteração da situação da viatura</option>
                  <option value="oil_change">Registro de troca de óleo</option>
                  <option value="maintenance">Registro de manutenção</option>
                  <option value="vehicle_data">Correção de dados cadastrais</option>
                </select>
              </div>

              {reqType === 'odometer' && (
                <div>
                  <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                    Nova quilometragem proposta (atual: {v.currentKm.toLocaleString('pt-BR')} km)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={reqKm}
                    onChange={(e) => setReqKm(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
              )}

              {reqType === 'status' && (
                <div>
                  <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                    Nova situação proposta
                  </label>
                  <select
                    value={reqStatus}
                    onChange={(e) => setReqStatus(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                  >
                    {statuses.map((s) => (
                      <option key={s.slug} value={s.slug}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(reqType === 'oil_change' || reqType === 'maintenance') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                      Serviço realizado
                    </label>
                    <input
                      required
                      value={reqServiceName}
                      onChange={(e) => setReqServiceName(e.target.value)}
                      className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                      Data da execução
                    </label>
                    <input
                      type="date"
                      required
                      value={reqServiceDate}
                      onChange={(e) => setReqServiceDate(e.target.value)}
                      className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                      Km na execução
                    </label>
                    <input
                      type="number"
                      required
                      min={0}
                      value={reqKm}
                      onChange={(e) => setReqKm(e.target.value)}
                      className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                    />
                  </div>
                </div>
              )}

              {reqType === 'vehicle_data' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                      Placa proposta
                    </label>
                    <input
                      value={reqPlate}
                      onChange={(e) => setReqPlate(e.target.value)}
                      className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                      Observações propostas
                    </label>
                    <textarea
                      rows={2}
                      value={reqNotes}
                      onChange={(e) => setReqNotes(e.target.value)}
                      className="w-full p-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                  Justificativa obrigatória *
                </label>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  value={reqJustification}
                  onChange={(e) => setReqJustification(e.target.value)}
                  placeholder="Explique o motivo da atualização proposta..."
                  className="w-full p-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                />
              </div>

              {isOnline && (
                <div>
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-sm border border-white/10 bg-[#070809] text-xs text-[#C8D0D8] cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-[#95AF70]" />
                    {reqAttachment ? 'Comprovante anexado' : 'Anexar foto ou comprovante (opcional)'}
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      className="hidden"
                      onChange={async (ev) => {
                        const f = ev.target.files?.[0];
                        if (!f) return;
                        const up = await uploadFile(f);
                        setReqAttachment(up.fileUrl);
                      }}
                    />
                  </label>
                </div>
              )}

              <div className="pt-2 flex justify-end gap-2.5 border-t border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setReqOpen(false)}
                  className="px-4 py-2 rounded-sm border border-white/10 text-xs text-[#B6BEC7]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingReq}
                  className="px-5 py-2 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] text-xs font-medium text-white cursor-pointer"
                >
                  {submittingReq
                    ? 'Enviando...'
                    : isOnline
                    ? 'Enviar solicitação'
                    : 'Salvar na fila offline'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Direct Official Edit (Chefe / Authorized Manager) */}
      {editOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-sm border border-white/10 bg-[#0B0D10] overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#F3F5F7]">
                Editar Prontuário Oficial — {v.prefix}
              </h2>
              <button type="button" onClick={() => setEditOpen(false)} className="text-[#8D96A0]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveOfficialEdit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Marca</label>
                  <input
                    required
                    value={editBrand}
                    onChange={(e) => setEditBrand(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Modelo</label>
                  <input
                    required
                    value={editModel}
                    onChange={(e) => setEditModel(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Ano</label>
                  <input
                    type="number"
                    value={editYear}
                    onChange={(e) => setEditYear(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Quilometragem</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={editKm}
                    onChange={(e) => setEditKm(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Placa</label>
                  <input
                    value={editPlate}
                    onChange={(e) => setEditPlate(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Patrimônio / EB</label>
                  <input
                    value={editAsset}
                    onChange={(e) => setEditAsset(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Situação atual</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                  >
                    {statuses.map((s) => (
                      <option key={s.slug} value={s.slug}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Padrinho responsável</label>
                  <select
                    value={editSponsor}
                    onChange={(e) => setEditSponsor(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                  >
                    <option value="">Sem padrinho atribuído</option>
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
                <label className="block text-xs text-[#B6BEC7] mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full p-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-[#B6BEC7] mb-1">
                  Justificativa da alteração (obrigatória para mudança de situação ou redução de km)
                </label>
                <input
                  required={
                    editStatus !== v.statusSlug || Number(editKm) < v.currentKm
                  }
                  value={editJustification}
                  onChange={(e) => setEditJustification(e.target.value)}
                  placeholder="Informe o motivo operacional/administrativo..."
                  className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2.5 border-t border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="px-4 py-2 rounded-sm border border-white/10 text-xs text-[#B6BEC7]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] text-xs font-medium text-white cursor-pointer"
                >
                  {savingEdit ? 'Salvando...' : 'Salvar alterações oficiais'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Attach Document */}
      {docOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-sm border border-white/10 bg-[#0B0D10] overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#F3F5F7]">
                Anexar Documento / Fotografia
              </h2>
              <button type="button" onClick={() => setDocOpen(false)} className="text-[#8D96A0]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDocument} className="p-6 space-y-4">
              <div>
                <label className="block text-xs text-[#B6BEC7] mb-1">Título *</label>
                <input
                  required
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="Ex.: Laudo de inspeção ou foto lateral"
                  className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-[#B6BEC7] mb-1">Tipo</label>
                <select
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as typeof docType)}
                  className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                >
                  <option value="documento">Documento</option>
                  <option value="foto">Fotografia</option>
                  <option value="comprovante">Comprovante</option>
                  <option value="laudo">Laudo técnico</option>
                </select>
              </div>
              <div>
                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-sm border border-white/10 bg-[#070809] text-xs text-[#C8D0D8] cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#95AF70]" />
                  {uploadingDoc
                    ? 'Enviando...'
                    : docFile
                    ? docFile.fileName
                    : 'Selecionar arquivo (JPG, PNG, PDF)'}
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    className="hidden"
                    onChange={async (ev) => {
                      const f = ev.target.files?.[0];
                      if (!f) return;
                      setUploadingDoc(true);
                      try {
                        const up = await uploadFile(f);
                        setDocFile(up);
                      } finally {
                        setUploadingDoc(false);
                      }
                    }}
                  />
                </label>
              </div>
              <div>
                <label className="block text-xs text-[#B6BEC7] mb-1">Observações</label>
                <input
                  value={docNotes}
                  onChange={(e) => setDocNotes(e.target.value)}
                  className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDocOpen(false)}
                  className="px-4 py-2 rounded-sm border border-white/10 text-xs text-[#B6BEC7]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!docFile}
                  className="px-4 py-2 rounded-sm bg-[#5B7042] disabled:opacity-40 text-xs font-medium text-white cursor-pointer"
                >
                  Salvar anexo
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
