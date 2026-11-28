import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Plus, Upload, X } from 'lucide-react';
import { apiFetch, uploadFile } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { AppUser, VehicleCategory, VehicleRecord } from '../types/fleet';

interface FuelResponse {
  summary: {
    totalLiters: number;
    totalCost: number;
    fleetAvgKmPerL: number | null;
    entriesCount: number;
    anomalyCount: number;
  };
  records: {
    id: number;
    vehicleId: number;
    vehiclePrefix: string;
    vehicleModel: string;
    categoryName: string;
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
}

export const FuelPage: React.FC<{ onOpenVehicle: (id: number) => void }> = ({
  onOpenVehicle,
}) => {
  const { can, markCacheState } = useAuth();
  const [fuelData, setFuelData] = useState<FuelResponse | null>(null);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [categories, setCategories] = useState<VehicleCategory[]>([]);
  const [usersList, setUsersList] = useState<Partial<AppUser>[]>([]);

  // Filters
  const [vehicleId, setVehicleId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [userId, setUserId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [fVehicleId, setFVehicleId] = useState('');
  const [fDate, setFDate] = useState(() => new Date().toISOString().slice(0, 16));
  const [fKm, setFKm] = useState('');
  const [fLiters, setFLiters] = useState('');
  const [fValue, setFValue] = useState('');
  const [fStation, setFStation] = useState('');
  const [fNotes, setFNotes] = useState('');
  const [fAttachment, setFAttachment] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadRefs = useCallback(async () => {
    const [vRes, cRes, uRes] = await Promise.all([
      apiFetch<VehicleRecord[]>('/api/vehicles'),
      apiFetch<VehicleCategory[]>('/api/categories'),
      apiFetch<Partial<AppUser>[]>('/api/users'),
    ]);
    setVehicles(vRes.data);
    setCategories(cRes.data);
    setUsersList(uRes.data);
    if (!fVehicleId && vRes.data.length > 0) {
      setFVehicleId(String(vRes.data[0].id));
      setFKm(String(vRes.data[0].currentKm));
    }
  }, [fVehicleId]);

  const loadFuel = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (vehicleId) qs.set('vehicleId', vehicleId);
      if (categoryId) qs.set('categoryId', categoryId);
      if (userId) qs.set('userId', userId);
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const q = qs.toString() ? `?${qs.toString()}` : '';
      const { data, fromCache, cachedAt } = await apiFetch<FuelResponse>(`/api/fuel${q}`);
      setFuelData(data);
      markCacheState(fromCache, cachedAt);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar abastecimentos.');
    } finally {
      setLoading(false);
    }
  }, [vehicleId, categoryId, userId, fromDate, toDate, markCacheState]);

  useEffect(() => {
    loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    loadFuel();
  }, [loadFuel]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/api/fuel', {
        method: 'POST',
        cacheable: false,
        body: JSON.stringify({
          vehicleId: Number(fVehicleId),
          fueledAt: new Date(fDate).toISOString(),
          odometerKm: Number(fKm),
          liters: Number(fLiters),
          totalValue: Number(fValue),
          station: fStation.trim(),
          notes: fNotes.trim() || null,
          attachmentUrl: fAttachment,
        }),
      });
      setModalOpen(false);
      setFLiters('');
      setFValue('');
      setFNotes('');
      setFAttachment(null);
      await loadFuel();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar abastecimento.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Controle de Abastecimento
          </h1>
          <p className="text-xs text-[#8D96A0]">
            Consumo médio automático (km/L), despesas por período e sinalização de possíveis
            inconsistências
          </p>
        </div>

        {can('recordFuel') && (
          <button
            type="button"
            disabled={vehicles.length === 0}
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] disabled:opacity-40 text-xs font-medium text-white cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Registrar abastecimento
          </button>
        )}
      </div>

      {/* KPI Strip */}
      {fuelData && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] p-4">
            <div className="text-xs text-[#8D96A0]">Consumo médio</div>
            <div className="font-mono-num text-2xl font-semibold text-[#F3F5F7] mt-1">
              {fuelData.summary.fleetAvgKmPerL
                ? `${fuelData.summary.fleetAvgKmPerL} km/L`
                : '—'}
            </div>
          </div>
          <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] p-4">
            <div className="text-xs text-[#8D96A0]">Litros no período</div>
            <div className="font-mono-num text-2xl font-semibold text-[#F3F5F7] mt-1">
              {fuelData.summary.totalLiters.toLocaleString('pt-BR')} L
            </div>
          </div>
          <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] p-4">
            <div className="text-xs text-[#8D96A0]">Despesa total</div>
            <div className="font-mono-num text-2xl font-semibold text-[#9BB67D] mt-1">
              R${' '}
              {fuelData.summary.totalCost.toLocaleString('pt-BR', {
                minimumFractionDigits: 2,
              })}
            </div>
          </div>
          <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] p-4">
            <div className="text-xs text-[#8D96A0]">Possíveis inconsistências</div>
            <div className="font-mono-num text-2xl font-semibold text-amber-400 mt-1">
              {fuelData.summary.anomalyCount}
            </div>
          </div>
        </div>
      )}

      {/* Multi-Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="h-10 px-3 rounded-sm border border-white/[0.08] bg-[#0B0D10] text-xs text-[#ECEFF2]"
        >
          <option value="">Todas categorias</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={vehicleId}
          onChange={(e) => setVehicleId(e.target.value)}
          className="h-10 px-3 rounded-sm border border-white/[0.08] bg-[#0B0D10] text-xs text-[#ECEFF2]"
        >
          <option value="">Todas viaturas</option>
          {vehicles.map((v) => (
            <option key={v.id} value={v.id}>
              {v.prefix} — {v.model}
            </option>
          ))}
        </select>
        <select
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          className="h-10 px-3 rounded-sm border border-white/[0.08] bg-[#0B0D10] text-xs text-[#ECEFF2]"
        >
          <option value="">Todos responsáveis</option>
          {usersList.map((u) => (
            <option key={u.id} value={u.id}>
              {u.rank ? `${u.rank} ` : ''}
              {u.warName || u.fullName}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          aria-label="Data inicial"
          className="h-10 px-3 rounded-sm border border-white/[0.08] bg-[#0B0D10] text-xs font-mono-num text-[#ECEFF2]"
        />
        <input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          aria-label="Data final"
          className="h-10 px-3 rounded-sm border border-white/[0.08] bg-[#0B0D10] text-xs font-mono-num text-[#ECEFF2]"
        />
      </div>

      {error && (
        <div className="rounded-sm border border-red-500/25 bg-red-950/20 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Records List */}
      <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] overflow-hidden">
        {loading ? (
          <div className="p-6 text-xs text-[#8D96A0]">Carregando abastecimentos...</div>
        ) : !fuelData || fuelData.records.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#8D96A0]">
            Nenhum registro de abastecimento encontrado para os filtros atuais.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {fuelData.records.map((r) => (
              <div key={r.id} className="px-5 py-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => onOpenVehicle(r.vehicleId)}
                      className="font-mono-num font-semibold text-sm text-[#F3F5F7] hover:text-[#A2BC7C] cursor-pointer"
                    >
                      {r.vehiclePrefix}
                    </button>
                    <span aria-hidden="true" className="text-[#4F5760]">·</span>
                    <span className="text-[#9BA3AC]">{r.categoryName}</span>
                    <span aria-hidden="true" className="text-[#4F5760]">·</span>
                    <span className="text-[#C4CCD4]">{r.station}</span>
                  </div>
                  <div className="text-xs font-mono-num text-[#DDE2E7] flex items-center gap-2 flex-wrap">
                    <span>{new Date(r.fueledAt).toLocaleDateString('pt-BR')}</span>
                    <span aria-hidden="true" className="text-[#4F5760]">·</span>
                    <span>{r.odometerKm.toLocaleString('pt-BR')} km</span>
                    <span aria-hidden="true" className="text-[#4F5760]">·</span>
                    <span>{Number(r.liters).toFixed(2)} L</span>
                    <span aria-hidden="true" className="text-[#4F5760]">·</span>
                    <span className="text-[#9BB67D]">R$ {Number(r.totalValue).toFixed(2)}</span>
                    {r.calculatedKmPerL && (
                      <>
                        <span aria-hidden="true" className="text-[#4F5760]">·</span>
                        <span>{r.calculatedKmPerL} km/L</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="text-[11px] text-[#7E8791]">
                  Responsável: {r.recordedByName}
                  {r.notes ? ` · ${r.notes}` : ''}
                </div>
                {r.anomalyNote && (
                  <div className="rounded-sm border border-amber-500/25 bg-amber-950/20 px-3 py-2 text-xs text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>{r.anomalyNote}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Record Fuel Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-sm border border-white/10 bg-[#0B0D10] overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#F3F5F7]">
                Registrar Abastecimento
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-[#8D96A0]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#B6BEC7] mb-1">Viatura *</label>
                  <select
                    required
                    value={fVehicleId}
                    onChange={(e) => {
                      setFVehicleId(e.target.value);
                      const v = vehicles.find((x) => x.id === Number(e.target.value));
                      if (v) setFKm(String(v.currentKm));
                    }}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                  >
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.prefix} — {v.brand} {v.model} ({v.currentKm.toLocaleString('pt-BR')} km)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Data e hora *</label>
                  <input
                    type="datetime-local"
                    required
                    value={fDate}
                    onChange={(e) => setFDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Hodômetro (km) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={fKm}
                    onChange={(e) => setFKm(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Litros *</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    min={0.1}
                    value={fLiters}
                    onChange={(e) => setFLiters(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Valor total (R$) *</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    min={0}
                    value={fValue}
                    onChange={(e) => setFValue(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#B6BEC7] mb-1">Posto ou local *</label>
                  <input
                    required
                    value={fStation}
                    onChange={(e) => setFStation(e.target.value)}
                    placeholder="Ex.: Posto interno da garagem ou posto credenciado"
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#B6BEC7] mb-1">Observações</label>
                <input
                  value={fNotes}
                  onChange={(e) => setFNotes(e.target.value)}
                  className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white"
                />
              </div>
              <div>
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-sm border border-white/10 bg-[#070809] text-xs text-[#C8D0D8] cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#95AF70]" />
                  {fAttachment ? 'Comprovante anexado' : 'Anexar comprovante (opcional)'}
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    className="hidden"
                    onChange={async (ev) => {
                      const f = ev.target.files?.[0];
                      if (!f) return;
                      const up = await uploadFile(f);
                      setFAttachment(up.fileUrl);
                    }}
                  />
                </label>
              </div>
              <div className="pt-2 flex justify-end gap-2.5 border-t border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-sm border border-white/10 text-xs text-[#B6BEC7]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] text-xs font-medium text-white cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Salvar abastecimento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
