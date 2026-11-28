import React, { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Plus, Search, Upload, X } from 'lucide-react';
import { apiFetch, uploadFile } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type {
  AppUser,
  VehicleCategory,
  VehicleRecord,
  VehicleStatusConfig,
} from '../types/fleet';
import { VehicleStageImage } from '../components/VehicleStageImage';

interface VehiclesPageProps {
  initialCategoryId?: number | null;
  openCreateInitially?: boolean;
  onConsumeCreateFlag?: () => void;
  onSelectVehicle: (vehicleId: number) => void;
}

export const VehiclesPage: React.FC<VehiclesPageProps> = ({
  initialCategoryId = null,
  openCreateInitially = false,
  onConsumeCreateFlag,
  onSelectVehicle,
}) => {
  const { can, markCacheState } = useAuth();
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [categories, setCategories] = useState<VehicleCategory[]>([]);
  const [statuses, setStatuses] = useState<VehicleStatusConfig[]>([]);
  const [usersList, setUsersList] = useState<Partial<AppUser>[]>([]);

  const [categoryId, setCategoryId] = useState<number | ''>(initialCategoryId || '');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(openCreateInitially);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Create form state
  const [prefix, setPrefix] = useState('');
  const [formCategoryId, setFormCategoryId] = useState<number | ''>(initialCategoryId || '');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState('');
  const [plate, setPlate] = useState('');
  const [assetNumber, setAssetNumber] = useState('');
  const [fuelType, setFuelType] = useState('Diesel S10');
  const [currentKm, setCurrentKm] = useState('0');
  const [statusSlug, setStatusSlug] = useState('disponivel');
  const [sponsorUserId, setSponsorUserId] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  useEffect(() => {
    setCategoryId(initialCategoryId || '');
    if (initialCategoryId) setFormCategoryId(initialCategoryId);
  }, [initialCategoryId]);

  useEffect(() => {
    if (openCreateInitially) {
      setCreateOpen(true);
      onConsumeCreateFlag?.();
    }
  }, [openCreateInitially, onConsumeCreateFlag]);

  const loadRefs = useCallback(async () => {
    try {
      const [cRes, sRes, uRes] = await Promise.all([
        apiFetch<VehicleCategory[]>('/api/categories'),
        apiFetch<VehicleStatusConfig[]>('/api/statuses'),
        apiFetch<Partial<AppUser>[]>('/api/users'),
      ]);
      setCategories(cRes.data);
      setStatuses(sRes.data);
      setUsersList(uRes.data);
      if (!formCategoryId && cRes.data.length > 0) {
        setFormCategoryId(cRes.data[0].id);
        setFuelType(cRes.data[0].fieldConfig?.defaultFuelType || 'Diesel S10');
      }
    } catch {
      // Handled by main fetch
    }
  }, [formCategoryId]);

  const loadVehicles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (categoryId) params.set('categoryId', String(categoryId));
      if (statusFilter) params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      const query = params.toString() ? `?${params.toString()}` : '';
      const { data, fromCache, cachedAt } = await apiFetch<VehicleRecord[]>(
        `/api/vehicles${query}`
      );
      setVehicles(data);
      markCacheState(fromCache, cachedAt);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar viaturas.');
    } finally {
      setLoading(false);
    }
  }, [categoryId, statusFilter, search, markCacheState]);

  useEffect(() => {
    loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadVehicles();
    }, 150);
    return () => clearTimeout(t);
  }, [loadVehicles]);

  const selectedFormCat = categories.find((c) => c.id === Number(formCategoryId));

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setFormError(null);
    try {
      const uploaded = await uploadFile(file);
      setPhotoUrls((prev) => [...prev, uploaded.fileUrl]);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Erro ao enviar fotografia.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!formCategoryId) {
      setFormError('Selecione uma categoria.');
      return;
    }
    if (selectedFormCat?.fieldConfig?.requirePlate && !plate.trim()) {
      setFormError(`A categoria ${selectedFormCat.name} exige o preenchimento da placa.`);
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/api/vehicles', {
        method: 'POST',
        cacheable: false,
        body: JSON.stringify({
          prefix: prefix.trim(),
          categoryId: Number(formCategoryId),
          brand: brand.trim(),
          model: model.trim(),
          year: year ? Number(year) : null,
          plate: plate.trim() || null,
          assetNumber: assetNumber.trim() || null,
          fuelType: fuelType.trim() || null,
          currentKm: Number(currentKm) || 0,
          statusSlug,
          sponsorUserId: sponsorUserId ? Number(sponsorUserId) : null,
          photos: photoUrls,
          notes: notes.trim() || null,
        }),
      });
      setCreateOpen(false);
      setPrefix('');
      setBrand('');
      setModel('');
      setYear('');
      setPlate('');
      setAssetNumber('');
      setCurrentKm('0');
      setNotes('');
      setPhotoUrls([]);
      await loadVehicles();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Erro ao cadastrar viatura.');
    } finally {
      setSaving(false);
    }
  };

  const statusTone = (group?: string) => {
    if (group === 'available') return 'text-[#9BB67D]';
    if (group === 'maintenance') return 'text-amber-400';
    return 'text-red-400';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Viaturas da Garagem
          </h1>
          <p className="text-xs text-[#8D96A0]">
            Consulta rápida, filtros por categoria e acesso ao prontuário individual
          </p>
        </div>
        {can('manageVehicles') && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nova viatura
          </button>
        )}
      </div>

      {/* Category Segmented Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setCategoryId('')}
          className={`px-3.5 py-2 rounded-sm text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            categoryId === ''
              ? 'bg-[#5B7042] text-white'
              : 'bg-[#0B0D10] border border-white/[0.07] text-[#9BA3AC] hover:text-white'
          }`}
        >
          Todas categorias
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCategoryId(c.id)}
            className={`px-3.5 py-2 rounded-sm text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              categoryId === c.id
                ? 'bg-[#5B7042] text-white'
                : 'bg-[#0B0D10] border border-white/[0.07] text-[#9BA3AC] hover:text-white'
            }`}
          >
            {c.name}
          </button>
        ))}
      </div>

      {/* Search & Status Filter Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="sm:col-span-8 relative">
          <Search className="w-4 h-4 text-[#7E8791] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por prefixo, marca, modelo, placa ou patrimônio..."
            className="w-full h-11 pl-10 pr-4 rounded-sm border border-white/[0.08] bg-[#0B0D10] text-sm text-[#ECEFF2] placeholder-[#6F7882] focus:outline-none focus:border-[#7E965C]"
          />
        </div>
        <div className="sm:col-span-4">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrar por situação"
            className="w-full h-11 px-3.5 rounded-sm border border-white/[0.08] bg-[#0B0D10] text-sm text-[#ECEFF2] focus:outline-none focus:border-[#7E965C]"
          >
            <option value="">Todas as situações</option>
            {statuses.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-sm border border-red-500/25 bg-red-950/20 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-16 rounded-sm bg-[#0B0D10] border border-white/[0.06] animate-pulse" />
          ))}
        </div>
      ) : vehicles.length === 0 ? (
        <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] p-10 text-center space-y-3">
          <p className="text-sm text-[#C8D0D8]">Nenhuma viatura encontrada para os filtros selecionados.</p>
          {can('manageVehicles') && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-sm bg-[#5B7042] text-xs font-medium text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              Cadastrar viatura
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Mobile & Tablet Touch Card List */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:hidden gap-3">
            {vehicles.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => onSelectVehicle(v.id)}
                className="text-left rounded-sm border border-white/[0.07] bg-[#0B0D10] hover:bg-[#111418] p-4 flex items-center gap-4 transition-colors cursor-pointer"
              >
                <div className="w-32 h-[88px] sm:w-36 sm:h-24 shrink-0">
                  {v.categoryImageUrl && (
                    <VehicleStageImage
                      src={v.categoryImageUrl}
                      alt={v.categoryName || 'Viatura'}
                      size="card"
                    />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num font-semibold text-sm text-[#F3F5F7] truncate">
                      {v.prefix}
                    </span>
                    {v.isDemo && (
                      <span className="text-[10px] font-mono-num text-amber-400">FICTÍCIO</span>
                    )}
                  </div>
                  <div className="text-xs text-[#C4CCD4] truncate">
                    {v.brand} {v.model}
                  </div>
                  <div className="text-[11px] text-[#8D96A0] flex items-center gap-1.5 flex-wrap">
                    <span className={statusTone(v.statusGroup)}>{v.statusLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{v.currentKm.toLocaleString('pt-BR')} km</span>
                    {v.sponsorName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{v.sponsorName}</span>
                      </>
                    )}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#6F7882] shrink-0" />
              </button>
            ))}
          </div>

          {/* Desktop High-Density Table */}
          <div className="hidden lg:block rounded-sm border border-white/[0.07] bg-[#0B0D10] overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.07] bg-[#090B0D] text-[11px] font-medium text-[#8D96A0]">
                  <th className="py-3 px-4">Prefixo</th>
                  <th className="py-3 px-4">Categoria</th>
                  <th className="py-3 px-4">Marca / Modelo</th>
                  <th className="py-3 px-4">Placa / Patr.</th>
                  <th className="py-3 px-4">Padrinho</th>
                  <th className="py-3 px-4 text-right">Quilometragem</th>
                  <th className="py-3 px-4">Situação</th>
                  <th className="py-3 px-4 text-right">Prontuário</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-sm">
                {vehicles.map((v) => (
                  <tr
                    key={v.id}
                    onClick={() => onSelectVehicle(v.id)}
                    className="hover:bg-white/[0.03] transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 font-mono-num font-semibold text-[#F3F5F7] whitespace-nowrap">
                      <div className="flex items-center gap-3">
                        {v.categoryImageUrl && (
                          <div className="w-20 h-12 shrink-0">
                            <VehicleStageImage
                              src={v.categoryImageUrl}
                              alt=""
                              size="compact"
                            />
                          </div>
                        )}
                        <div>
                          <div>{v.prefix}</div>
                          {v.isDemo && (
                            <div className="text-[10px] font-normal text-amber-400">
                              Fictício (demo)
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#C4CCD4] whitespace-nowrap">
                      {v.categoryName}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#ECEFF2]">
                      {v.brand} {v.model}
                      {v.year ? <span className="text-[#7E8791] ml-1.5 font-mono-num">{v.year}</span> : null}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono-num text-[#9BA3AC] whitespace-nowrap">
                      {v.plate || v.assetNumber || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#C4CCD4]">
                      {v.sponsorName || <span className="text-[#6F7882]">Não atribuído</span>}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono-num text-right text-[#ECEFF2] whitespace-nowrap">
                      {v.currentKm.toLocaleString('pt-BR')} km
                    </td>
                    <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                      <span className={statusTone(v.statusGroup)}>{v.statusLabel}</span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#A2BC7C]">
                        Abrir
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Register Vehicle Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-sm border border-white/10 bg-[#0B0D10] my-8 overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#F3F5F7]">
                  Cadastrar Nova Viatura
                </h2>
                <p className="text-xs text-[#8D96A0]">
                  Os campos adaptam-se automaticamente à categoria selecionada
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-2 rounded-sm text-[#8D96A0] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-6 space-y-5">
              {formError && (
                <div className="rounded-sm border border-red-500/30 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-200">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                    Prefixo / Identificação *
                  </label>
                  <input
                    required
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                    placeholder="Ex.: VTR-5T-04 ou EB-2104"
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white focus:outline-none focus:border-[#7E965C]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                    Categoria *
                  </label>
                  <select
                    required
                    value={formCategoryId}
                    onChange={(e) => {
                      const id = Number(e.target.value);
                      setFormCategoryId(id);
                      const cat = categories.find((c) => c.id === id);
                      if (cat?.fieldConfig?.defaultFuelType) {
                        setFuelType(cat.fieldConfig.defaultFuelType);
                      }
                    }}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white focus:outline-none focus:border-[#7E965C]"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                    Marca *
                  </label>
                  <input
                    required
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="Ex.: Agrale, Volkswagen, Toyota"
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white focus:outline-none focus:border-[#7E965C]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                    Modelo *
                  </label>
                  <input
                    required
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="Ex.: Marruá AM21, Worker 15.210"
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white focus:outline-none focus:border-[#7E965C]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                    Ano de fabricação
                  </label>
                  <input
                    type="number"
                    min={1950}
                    max={2040}
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    placeholder="Ex.: 2022"
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white focus:outline-none focus:border-[#7E965C]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                    Quilometragem atual *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={currentKm}
                    onChange={(e) => setCurrentKm(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white focus:outline-none focus:border-[#7E965C]"
                  />
                </div>

                {(selectedFormCat?.fieldConfig?.showPlate ?? true) && (
                  <div>
                    <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                      Placa {selectedFormCat?.fieldConfig?.requirePlate ? '*' : '(quando aplicável)'}
                    </label>
                    <input
                      required={Boolean(selectedFormCat?.fieldConfig?.requirePlate)}
                      value={plate}
                      onChange={(e) => setPlate(e.target.value)}
                      placeholder="Ex.: ABC-1D23"
                      className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white focus:outline-none focus:border-[#7E965C]"
                    />
                  </div>
                )}

                {(selectedFormCat?.fieldConfig?.showAssetNumber ?? true) && (
                  <div>
                    <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                      Patrimônio / Registro EB (quando aplicável)
                    </label>
                    <input
                      value={assetNumber}
                      onChange={(e) => setAssetNumber(e.target.value)}
                      placeholder="Ex.: EB-00142"
                      className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm font-mono-num text-white focus:outline-none focus:border-[#7E965C]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                    Situação inicial *
                  </label>
                  <select
                    value={statusSlug}
                    onChange={(e) => setStatusSlug(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white focus:outline-none focus:border-[#7E965C]"
                  >
                    {statuses.map((s) => (
                      <option key={s.slug} value={s.slug}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                    Padrinho / Madrinha responsável
                  </label>
                  <select
                    value={sponsorUserId}
                    onChange={(e) => setSponsorUserId(e.target.value)}
                    className="w-full h-10 px-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white focus:outline-none focus:border-[#7E965C]"
                  >
                    <option value="">Definir posteriormente</option>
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
                <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                  Fotografia inicial (opcional)
                </label>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-sm border border-white/10 bg-[#070809] text-xs text-[#C8D0D8] hover:bg-[#192027] cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-[#95AF70]" />
                    {uploadingPhoto ? 'Enviando...' : 'Anexar foto'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </label>
                  {photoUrls.length > 0 && (
                    <span className="text-xs text-[#9BB67D]">
                      {photoUrls.length} arquivo(s) anexado(s)
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#B6BEC7] mb-1.5">
                  Observações
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Anotações técnicas ou observações de recebimento..."
                  className="w-full p-3 rounded-sm border border-white/10 bg-[#070809] text-sm text-white focus:outline-none focus:border-[#7E965C]"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3 border-t border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-sm border border-white/10 text-xs font-medium text-[#B6BEC7] hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] text-xs font-medium text-white cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Confirmar cadastro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
