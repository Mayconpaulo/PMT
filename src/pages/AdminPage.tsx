import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Database,
  Download,
  FileSpreadsheet,
  Plus,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { apiFetch, uploadFile } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  AppUser,
  DEFAULT_PERMISSIONS_BY_ROLE,
  UserPermissions,
  UserRole,
  VehicleCategory,
  VehicleRecord,
  VehicleStatusConfig,
} from '../types/fleet';

type AdminTab = 'users' | 'categories' | 'statuses' | 'import' | 'system';

const PERM_LABELS: { key: keyof Omit<UserPermissions, 'allowedCategoryIds'>; label: string }[] = [
  { key: 'viewVehicles', label: 'Visualizar viaturas' },
  { key: 'viewDossiers', label: 'Consultar prontuários' },
  { key: 'requestChanges', label: 'Solicitar alterações' },
  { key: 'recordFuel', label: 'Registrar abastecimentos' },
  { key: 'recordMaintenance', label: 'Registrar manutenções' },
  { key: 'approveRequests', label: 'Aprovar solicitações' },
  { key: 'manageVehicles', label: 'Cadastrar e editar viaturas' },
  { key: 'manageUsers', label: 'Administrar usuários' },
  { key: 'accessReports', label: 'Acessar relatórios e auditoria' },
  { key: 'manageSettings', label: 'Administrar configurações' },
];

interface ParsedImportRow {
  rowNum: number;
  prefix: string;
  categoryId: number | '';
  brand: string;
  model: string;
  year: string;
  plate: string;
  assetNumber: string;
  currentKm: string;
  statusSlug: string;
  notes: string;
  issues: string[];
}

export const AdminPage: React.FC = () => {
  const { can } = useAuth();
  const [tab, setTab] = useState<AdminTab>(
    can('manageUsers') ? 'users' : can('manageVehicles') ? 'import' : 'categories'
  );
  const [usersList, setUsersList] = useState<AppUser[]>([]);
  const [categories, setCategories] = useState<VehicleCategory[]>([]);
  const [statuses, setStatuses] = useState<VehicleStatusConfig[]>([]);
  const [existingVehicles, setExistingVehicles] = useState<VehicleRecord[]>([]);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // User Create / Edit Modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [uUsername, setUUsername] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uFullName, setUFullName] = useState('');
  const [uWarName, setUWarName] = useState('');
  const [uRank, setURank] = useState('');
  const [uRole, setURole] = useState<UserRole>('padrinho');
  const [uPerms, setUPerms] = useState<UserPermissions>(DEFAULT_PERMISSIONS_BY_ROLE.padrinho);

  // Category Create Modal
  const [catOpen, setCatOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catReqPlate, setCatReqPlate] = useState(false);
  const [catReqAsset, setCatReqAsset] = useState(false);

  // Status Create
  const [stLabel, setStLabel] = useState('');
  const [stGroup, setStGroup] = useState<'available' | 'maintenance' | 'unavailable'>('maintenance');

  // Spreadsheet Import State
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [colMap, setColMap] = useState<Record<string, string>>({
    prefix: '',
    category: '',
    brand: '',
    model: '',
    year: '',
    plate: '',
    assetNumber: '',
    currentKm: '',
    notes: '',
  });
  const [previewRows, setPreviewRows] = useState<ParsedImportRow[]>([]);
  const [importing, setImporting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [uRes, cRes, sRes, vRes] = await Promise.all([
        apiFetch<AppUser[]>('/api/users'),
        apiFetch<VehicleCategory[]>('/api/categories'),
        apiFetch<VehicleStatusConfig[]>('/api/statuses'),
        apiFetch<VehicleRecord[]>('/api/vehicles'),
      ]);
      setUsersList(uRes.data);
      setCategories(cRes.data);
      setStatuses(sRes.data);
      setExistingVehicles(vRes.data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados administrativos.');
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openNewUser = () => {
    setEditingUser(null);
    setUUsername('');
    setUEmail('');
    setUPassword('');
    setUFullName('');
    setUWarName('');
    setURank('');
    setURole('padrinho');
    setUPerms({ ...DEFAULT_PERMISSIONS_BY_ROLE.padrinho });
    setUserModalOpen(true);
  };

  const openEditUser = (u: AppUser) => {
    setEditingUser(u);
    setUUsername(u.username || '');
    setUEmail(u.email);
    setUPassword('');
    setUFullName(u.fullName);
    setUWarName(u.warName || '');
    setURank(u.rank || '');
    setURole(u.role);
    setUPerms({ ...DEFAULT_PERMISSIONS_BY_ROLE[u.role], ...u.permissions });
    setUserModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBanner(null);
    try {
      if (editingUser) {
        await apiFetch(`/api/users/${editingUser.id}`, {
          method: 'PATCH',
          cacheable: false,
          body: JSON.stringify({
            username: uUsername.trim() || null,
            password: uPassword.trim() || undefined,
            fullName: uFullName.trim(),
            warName: uWarName.trim() || null,
            rank: uRank.trim() || null,
            role: uRole,
            permissions: uPerms,
          }),
        });
        setBanner(
          `Dados e permissões de ${uFullName} atualizados${uPassword.trim() ? ' (nova senha definida)' : ''}.`
        );
      } else {
        await apiFetch('/api/users', {
          method: 'POST',
          cacheable: false,
          body: JSON.stringify({
            username: uUsername.trim() || undefined,
            email: uEmail.trim() || undefined,
            password: uPassword.trim() || undefined,
            fullName: uFullName.trim(),
            warName: uWarName.trim() || null,
            rank: uRank.trim() || null,
            role: uRole,
            permissions: uPerms,
          }),
        });
        setBanner(`Usuário ${uFullName} cadastrado com sucesso.`);
      }
      setUserModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar usuário.');
    }
  };

  const toggleUserActive = async (u: AppUser) => {
    setError(null);
    try {
      await apiFetch(`/api/users/${u.id}`, {
        method: 'PATCH',
        cacheable: false,
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao alterar status do usuário.');
    }
  };

  const handleUploadCategoryModel = async (catId: number, file: File) => {
    setError(null);
    setBanner(null);
    try {
      const up = await uploadFile(file);
      await apiFetch(`/api/categories/${catId}`, {
        method: 'PATCH',
        cacheable: false,
        body: JSON.stringify({ model3dUrl: up.fileUrl }),
      });
      setBanner(`Modelo 3D (${file.name}) vinculado com sucesso à categoria.`);
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao vincular modelo 3D.');
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/categories', {
        method: 'POST',
        cacheable: false,
        body: JSON.stringify({
          name: catName.trim(),
          description: catDesc.trim() || null,
          fieldConfig: {
            requirePlate: catReqPlate,
            requireAssetNumber: catReqAsset,
            showPlate: true,
            showAssetNumber: true,
            defaultFuelType: 'Diesel S10',
          },
        }),
      });
      setCatOpen(false);
      setCatName('');
      setCatDesc('');
      setBanner('Nova categoria criada com sucesso.');
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao criar categoria.');
    }
  };

  const handleCreateStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stLabel.trim()) return;
    setError(null);
    try {
      await apiFetch('/api/statuses', {
        method: 'POST',
        cacheable: false,
        body: JSON.stringify({
          label: stLabel.trim(),
          groupType: stGroup,
          colorToken: stGroup === 'available' ? 'emerald' : stGroup === 'maintenance' ? 'amber' : 'red',
        }),
      });
      setStLabel('');
      setBanner('Nova situação operacional configurada.');
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao criar situação.');
    }
  };

  // Spreadsheet Import Logic
  const validatePreviewRows = useCallback(
    (rows: ParsedImportRow[]): ParsedImportRow[] => {
      const existingSet = new Set(existingVehicles.map((v) => v.prefix.toUpperCase()));
      const seenInBatch = new Set<string>();
      return rows.map((r) => {
        const issues: string[] = [];
        const pfx = r.prefix.trim().toUpperCase();
        if (!pfx || pfx.length < 2) issues.push('Prefixo ausente');
        else if (existingSet.has(pfx)) issues.push('Prefixo já existe no banco');
        else if (seenInBatch.has(pfx)) issues.push('Prefixo duplicado na planilha');
        if (pfx) seenInBatch.add(pfx);

        if (!r.categoryId) issues.push('Categoria ausente');
        if (!r.brand.trim()) issues.push('Marca ausente');
        if (!r.model.trim()) issues.push('Modelo ausente');
        if (r.currentKm && (Number.isNaN(Number(r.currentKm)) || Number(r.currentKm) < 0)) {
          issues.push('Km inválido');
        }
        return { ...r, issues };
      });
    },
    [existingVehicles]
  );

  const rebuildPreview = useCallback(
    (rows: Record<string, unknown>[], map: Record<string, string>) => {
      const parsed: ParsedImportRow[] = rows.map((raw, idx) => {
        const getVal = (field: string) => {
          const col = map[field];
          return col && raw[col] !== undefined && raw[col] !== null ? String(raw[col]).trim() : '';
        };
        const catText = getVal('category').toLowerCase();
        const matchedCat = categories.find(
          (c) => c.name.toLowerCase() === catText || c.slug.toLowerCase() === catText
        );
        return {
          rowNum: idx + 2,
          prefix: getVal('prefix'),
          categoryId: matchedCat ? matchedCat.id : '',
          brand: getVal('brand'),
          model: getVal('model'),
          year: getVal('year'),
          plate: getVal('plate'),
          assetNumber: getVal('assetNumber'),
          currentKm: getVal('currentKm') || '0',
          statusSlug: 'disponivel',
          notes: getVal('notes'),
          issues: [],
        };
      });
      setPreviewRows(validatePreviewRows(parsed));
    },
    [categories, validatePreviewRows]
  );

  const handleFileImportSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
      if (json.length === 0) {
        setError('A planilha selecionada está vazia.');
        return;
      }
      const headers = Object.keys(json[0]);
      setRawHeaders(headers);
      setRawRows(json);

      const findHeader = (keywords: string[]) =>
        headers.find((h) =>
          keywords.some((kw) => h.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(kw))
        ) || '';

      const autoMap = {
        prefix: findHeader(['prefixo', 'eb', 'identificacao', 'codigo']),
        category: findHeader(['categoria', 'tipo']),
        brand: findHeader(['marca', 'fabricante']),
        model: findHeader(['modelo', 'viatura']),
        year: findHeader(['ano']),
        plate: findHeader(['placa']),
        assetNumber: findHeader(['patrimonio', 'registro']),
        currentKm: findHeader(['km', 'quilometragem', 'hodometro']),
        notes: findHeader(['obs', 'observacao']),
      };
      setColMap(autoMap);
      rebuildPreview(json, autoMap);
    } catch {
      setError('Não foi possível ler o arquivo. Utilize formato XLSX ou CSV válido.');
    }
    e.target.value = '';
  };

  const updatePreviewCell = (idx: number, field: keyof ParsedImportRow, value: string | number) => {
    const next = [...previewRows];
    next[idx] = { ...next[idx], [field]: value };
    setPreviewRows(validatePreviewRows(next));
  };

  const handleConfirmImport = async () => {
    const validRows = previewRows.filter((r) => r.issues.length === 0);
    if (validRows.length === 0) {
      setError('Corrija os campos pendentes destacados antes de confirmar a importação.');
      return;
    }
    setImporting(true);
    setError(null);
    try {
      const { data } = await apiFetch<{ importedCount: number; skippedCount: number }>(
        '/api/import/vehicles',
        {
          method: 'POST',
          cacheable: false,
          body: JSON.stringify({
            rows: validRows.map((r) => ({
              prefix: r.prefix.trim(),
              categoryId: Number(r.categoryId),
              brand: r.brand.trim(),
              model: r.model.trim(),
              year: r.year ? Number(r.year) : null,
              plate: r.plate.trim() || null,
              assetNumber: r.assetNumber.trim() || null,
              currentKm: Number(r.currentKm) || 0,
              statusSlug: r.statusSlug,
              notes: r.notes.trim() || null,
            })),
          }),
        }
      );
      setBanner(
        `Importação concluída: ${data.importedCount} viatura(s) cadastrada(s), ${data.skippedCount} ignorada(s) por duplicidade.`
      );
      setPreviewRows([]);
      setRawRows([]);
      setRawHeaders([]);
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao confirmar importação.');
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadBackup = async () => {
    try {
      const { data } = await apiFetch<Record<string, unknown>>('/api/backup/export', {
        cacheable: false,
      });
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SIGA-PMT-Backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao exportar backup.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-semibold text-[#F3F5F7]">
          Administração e Configurações
        </h1>
        <p className="text-xs text-[#8D96A0]">
          Usuários, permissões granulares, categorias, modelos 3D, importação por planilha e backup
        </p>
      </div>

      {banner && (
        <div className="rounded-xl border border-[#5D7445]/40 bg-[#4A5D36]/15 px-4 py-3 text-xs text-[#D6E5C5]">
          {banner}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-500/25 bg-red-950/20 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Admin Sub-Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-white/[0.07] pb-2">
        {[
          { id: 'users' as AdminTab, label: 'Usuários e Permissões', show: can('manageUsers') },
          { id: 'categories' as AdminTab, label: 'Categorias e Modelos 3D', show: can('manageSettings') },
          { id: 'statuses' as AdminTab, label: 'Situações da Frota', show: can('manageSettings') },
          { id: 'import' as AdminTab, label: 'Importar Planilha (XLSX/CSV)', show: can('manageVehicles') },
          { id: 'system' as AdminTab, label: 'Backup e Dados Demo', show: can('manageSettings') },
        ]
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                tab === t.id ? 'bg-[#4A5D36] text-white' : 'text-[#9BA3AC] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {/* TAB: USERS & GRANULAR PERMISSIONS */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-[#8D96A0]">
              Cadastre militares e padrinhos com login próprio e configure suas permissões
              individuais no backend.
            </p>
            <button
              type="button"
              onClick={openNewUser}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] text-xs font-medium text-white shrink-0 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Novo usuário
            </button>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#14181D] divide-y divide-white/[0.06]">
            {usersList.map((u) => (
              <div
                key={u.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-[#F3F5F7]">
                      {u.rank ? `${u.rank} ` : ''}
                      {u.fullName}
                    </span>
                    <span aria-hidden="true" className="text-[#4F5760]">·</span>
                    <span className="text-xs text-[#A5C088] capitalize">{u.role}</span>
                    <span aria-hidden="true" className="text-[#4F5760]">·</span>
                    <span className={`text-xs ${u.isActive ? 'text-[#9BB67D]' : 'text-red-400'}`}>
                      {u.isActive ? 'Ativo' : 'Desativado'}
                    </span>
                  </div>
                  <div className="text-xs text-[#7E8791] font-mono-num">
                    {u.username ? `login: ${u.username} · ` : ''}
                    {u.email} ·{' '}
                    {u.hasPassword ? 'Senha definida' : 'Definirá senha no 1º acesso'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditUser(u)}
                    className="px-3 py-1.5 rounded-lg border border-white/10 bg-[#1B2027] hover:bg-[#242B34] text-xs text-[#ECEFF2] cursor-pointer"
                  >
                    Editar permissões
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleUserActive(u)}
                    className="px-3 py-1.5 rounded-lg border border-white/10 text-xs text-[#9BA3AC] hover:text-white cursor-pointer"
                  >
                    {u.isActive ? 'Desativar' : 'Reativar'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: CATEGORIES & 3D MODELS */}
      {tab === 'categories' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-[#8D96A0]">
              Gerencie categorias da garagem e vincule arquivos 3D reais (.glb / .gltf) sem alterar
              código.
            </p>
            <button
              type="button"
              onClick={() => setCatOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] text-xs font-medium text-white shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Nova categoria
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {categories.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-white/[0.07] bg-[#14181D] p-5 flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-20 h-14 shrink-0 flex items-center justify-center">
                    {c.imageUrl && (
                      <img
                        src={c.imageUrl}
                        alt={c.name}
                        referrerPolicy="no-referrer"
                        className="max-h-full max-w-full object-contain"
                      />
                    )}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="text-sm font-semibold text-[#F3F5F7] truncate">{c.name}</div>
                    <div className="text-xs text-[#8D96A0] flex items-center gap-1.5">
                      <Box className="w-3.5 h-3.5 text-[#8EA872] shrink-0" />
                      <span className="truncate">
                        {c.model3dUrl
                          ? 'Modelo 3D (.glb) vinculado'
                          : 'Usando PNG transparente (sem .glb)'}
                      </span>
                    </div>
                  </div>
                </div>

                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 bg-[#1B2027] hover:bg-[#232A33] text-xs font-medium text-[#ECEFF2] whitespace-nowrap shrink-0 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#8EA872]" />
                  Enviar .GLB
                  <input
                    type="file"
                    accept=".glb,.gltf"
                    className="hidden"
                    onChange={(ev) => {
                      const f = ev.target.files?.[0];
                      if (f) handleUploadCategoryModel(c.id, f);
                      ev.target.value = '';
                    }}
                  />
                </label>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: STATUSES */}
      {tab === 'statuses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-xl border border-white/[0.07] bg-[#14181D] divide-y divide-white/[0.06]">
            {statuses.map((s) => (
              <div key={s.id} className="px-5 py-3.5 flex items-center justify-between text-xs">
                <span className="font-medium text-[#F3F5F7]">{s.label}</span>
                <span className="font-mono-num text-[#8D96A0]">
                  Grupo: {s.groupType} · slug: {s.slug}
                </span>
              </div>
            ))}
          </div>
          <form
            onSubmit={handleCreateStatus}
            className="lg:col-span-5 rounded-xl border border-white/[0.07] bg-[#14181D] p-5 space-y-4 h-fit"
          >
            <h3 className="font-display text-sm font-semibold text-[#F3F5F7]">
              Adicionar Situação Personalizada
            </h3>
            <div>
              <label className="block text-xs text-[#B6BEC7] mb-1">Nome da situação *</label>
              <input
                required
                value={stLabel}
                onChange={(e) => setStLabel(e.target.value)}
                placeholder="Ex.: Em missão externa, Aguardando vistoria"
                className="w-full h-10 px-3 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-[#B6BEC7] mb-1">
                Impacto nos indicadores gerais
              </label>
              <select
                value={stGroup}
                onChange={(e) =>
                  setStGroup(e.target.value as 'available' | 'maintenance' | 'unavailable')
                }
                className="w-full h-10 px-3 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white"
              >
                <option value="available">Conta como Disponível</option>
                <option value="maintenance">Conta como Em manutenção</option>
                <option value="unavailable">Conta como Indisponível</option>
              </select>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] text-xs font-medium text-white cursor-pointer"
            >
              Cadastrar situação
            </button>
          </form>
        </div>
      )}

      {/* TAB: SPREADSHEET IMPORT (XLSX / CSV) */}
      {tab === 'import' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-white/[0.07] bg-[#14181D] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-display text-base font-semibold text-[#F3F5F7]">
                  Importação em Lote via Planilha (XLSX ou CSV)
                </h2>
                <p className="text-xs text-[#8D96A0]">
                  O sistema detecta colunas automaticamente, valida duplicidades e permite corrigir
                  campos ausentes antes de gravar — nunca inventa valores.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] text-xs font-medium text-white shrink-0 cursor-pointer">
                <FileSpreadsheet className="w-4 h-4" />
                Selecionar XLSX / CSV
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={handleFileImportSelect}
                />
              </label>
            </div>

            {rawHeaders.length > 0 && (
              <div className="pt-4 border-t border-white/[0.07] space-y-3">
                <div className="text-xs font-semibold text-[#DDE2E7]">
                  Associação de Colunas ({rawRows.length} linha(s) lida(s))
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  {[
                    { key: 'prefix', label: 'Prefixo *' },
                    { key: 'category', label: 'Categoria *' },
                    { key: 'brand', label: 'Marca *' },
                    { key: 'model', label: 'Modelo *' },
                    { key: 'year', label: 'Ano' },
                    { key: 'plate', label: 'Placa' },
                    { key: 'assetNumber', label: 'Patrimônio' },
                    { key: 'currentKm', label: 'Quilometragem' },
                    { key: 'notes', label: 'Observações' },
                  ].map((field) => (
                    <div key={field.key}>
                      <label className="block text-[11px] text-[#8D96A0] mb-1">{field.label}</label>
                      <select
                        value={colMap[field.key] || ''}
                        onChange={(e) => {
                          const nextMap = { ...colMap, [field.key]: e.target.value };
                          setColMap(nextMap);
                          rebuildPreview(rawRows, nextMap);
                        }}
                        className="w-full h-9 px-2.5 rounded-lg border border-white/10 bg-[#0F1317] text-xs text-white"
                      >
                        <option value="">Não mapear</option>
                        {rawHeaders.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {previewRows.length > 0 && (
            <div className="rounded-xl border border-white/[0.07] bg-[#14181D] overflow-hidden space-y-0">
              <div className="px-5 py-3.5 border-b border-white/[0.07] bg-[#101418] flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-[#C4CCD4]">
                  Prévia validada:{' '}
                  <strong className="text-[#9BB67D]">
                    {previewRows.filter((r) => r.issues.length === 0).length} válida(s)
                  </strong>{' '}
                  ·{' '}
                  <strong className="text-amber-400">
                    {previewRows.filter((r) => r.issues.length > 0).length} com pendências
                  </strong>
                </div>
                <button
                  type="button"
                  disabled={importing || previewRows.filter((r) => r.issues.length === 0).length === 0}
                  onClick={handleConfirmImport}
                  className="px-4 py-2 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] disabled:opacity-40 text-xs font-medium text-white cursor-pointer"
                >
                  {importing
                    ? 'Importando...'
                    : `Importar ${previewRows.filter((r) => r.issues.length === 0).length} registro(s) válido(s)`}
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.07] text-[#8D96A0]">
                      <th className="py-2.5 px-3">Linha</th>
                      <th className="py-2.5 px-3">Prefixo *</th>
                      <th className="py-2.5 px-3">Categoria *</th>
                      <th className="py-2.5 px-3">Marca *</th>
                      <th className="py-2.5 px-3">Modelo *</th>
                      <th className="py-2.5 px-3">Km</th>
                      <th className="py-2.5 px-3">Validação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {previewRows.map((row, idx) => (
                      <tr key={row.rowNum} className={row.issues.length > 0 ? 'bg-amber-950/15' : ''}>
                        <td className="py-2 px-3 font-mono-num text-[#7E8791]">{row.rowNum}</td>
                        <td className="py-2 px-3">
                          <input
                            value={row.prefix}
                            onChange={(e) => updatePreviewCell(idx, 'prefix', e.target.value)}
                            className="w-28 h-8 px-2 rounded border border-white/10 bg-[#0F1317] font-mono-num text-white"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <select
                            value={row.categoryId}
                            onChange={(e) =>
                              updatePreviewCell(
                                idx,
                                'categoryId',
                                e.target.value ? Number(e.target.value) : ''
                              )
                            }
                            className="h-8 px-2 rounded border border-white/10 bg-[#0F1317] text-white"
                          >
                            <option value="">Selecionar</option>
                            {categories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-3">
                          <input
                            value={row.brand}
                            onChange={(e) => updatePreviewCell(idx, 'brand', e.target.value)}
                            className="w-28 h-8 px-2 rounded border border-white/10 bg-[#0F1317] text-white"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            value={row.model}
                            onChange={(e) => updatePreviewCell(idx, 'model', e.target.value)}
                            className="w-36 h-8 px-2 rounded border border-white/10 bg-[#0F1317] text-white"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            value={row.currentKm}
                            onChange={(e) => updatePreviewCell(idx, 'currentKm', e.target.value)}
                            className="w-20 h-8 px-2 rounded border border-white/10 bg-[#0F1317] font-mono-num text-white"
                          />
                        </td>
                        <td className="py-2 px-3">
                          {row.issues.length === 0 ? (
                            <span className="text-[#9BB67D]">Pronto</span>
                          ) : (
                            <span className="text-amber-400 flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              {row.issues.join(', ')}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: BACKUP & DEMO CONTROLS */}
      {tab === 'system' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-xl border border-white/[0.07] bg-[#14181D] p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#F3F5F7]">
              Backup e Recuperação
            </h2>
            <p className="text-xs text-[#9BA3AC] leading-relaxed">
              Exporte uma cópia estruturada em JSON de todas as tabelas oficiais (viaturas,
              usuários, abastecimentos, manutenções, solicitações e auditoria) para guarda de
              segurança.
            </p>
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] text-xs font-medium text-white cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Baixar backup completo (.json)
            </button>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#14181D] p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#F3F5F7]">
              Dados Demonstrativos Isolados (Fictícios)
            </h2>
            <p className="text-xs text-[#9BA3AC] leading-relaxed">
              Os registros de demonstração utilizam a marcação <code className="font-mono-num">isDemo = true</code> e prefixo{' '}
              <code className="font-mono-num">DEMO-*</code>. Eles nunca se misturam aos cadastros
              oficiais e podem ser removidos integralmente a qualquer momento.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  await apiFetch('/api/demo/seed', { method: 'POST', cacheable: false });
                  setBanner('Dados demonstrativos fictícios carregados.');
                  await loadData();
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-white/10 bg-[#1B2027] hover:bg-[#232A33] text-xs text-[#ECEFF2] cursor-pointer"
              >
                <Database className="w-3.5 h-3.5 text-[#8EA872]" />
                Carregar dados fictícios
              </button>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch('/api/demo/clear', { method: 'DELETE', cacheable: false });
                  setBanner('Todos os dados fictícios foram removidos preservando cadastros reais.');
                  await loadData();
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-red-500/30 bg-red-950/25 hover:bg-red-950/40 text-xs text-red-200 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remover dados fictícios
              </button>
            </div>
          </div>
        </div>
      )}

      {/* User Create / Edit Permissions Modal */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-xl border border-white/10 bg-[#14181D] my-8 overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#F3F5F7]">
                {editingUser ? `Permissões — ${editingUser.fullName}` : 'Cadastrar Novo Usuário'}
              </h2>
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="text-[#8D96A0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveUser} className="p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">
                    Login de acesso (usuário) {!editingUser ? '*' : ''}
                  </label>
                  <input
                    type="text"
                    required={!editingUser && !uEmail.trim()}
                    value={uUsername}
                    onChange={(e) => setUUsername(e.target.value)}
                    placeholder="Ex.: sgt.silva"
                    className="w-full h-10 px-3 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white placeholder:text-[#5B646E]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">
                    {editingUser
                      ? 'Nova senha (deixe vazio para manter)'
                      : 'Senha inicial (opcional)'}
                  </label>
                  <input
                    type="password"
                    minLength={6}
                    value={uPassword}
                    onChange={(e) => setUPassword(e.target.value)}
                    placeholder={
                      editingUser
                        ? 'Mín. 6 caracteres'
                        : 'Vazio = define a senha no 1º acesso'
                    }
                    className="w-full h-10 px-3 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white placeholder:text-[#5B646E]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Nome completo *</label>
                  <input
                    required
                    value={uFullName}
                    onChange={(e) => setUFullName(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">E-mail (opcional)</label>
                  <input
                    type="email"
                    disabled={Boolean(editingUser)}
                    value={uEmail}
                    onChange={(e) => setUEmail(e.target.value)}
                    placeholder="Opcional se usar login"
                    className="w-full h-10 px-3 rounded-lg border border-white/10 bg-[#0F1317] disabled:opacity-50 text-sm text-white placeholder:text-[#5B646E]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Posto / Graduação</label>
                  <input
                    value={uRank}
                    onChange={(e) => setURank(e.target.value)}
                    placeholder="Ex.: 1º Sgt, Cb, Sd"
                    className="w-full h-10 px-3 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B6BEC7] mb-1">Nome de guerra</label>
                  <input
                    value={uWarName}
                    onChange={(e) => setUWarName(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#B6BEC7] mb-1">Perfil base *</label>
                  <select
                    value={uRole}
                    onChange={(e) => {
                      const nextRole = e.target.value as UserRole;
                      setURole(nextRole);
                      setUPerms({ ...DEFAULT_PERMISSIONS_BY_ROLE[nextRole] });
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white"
                  >
                    <option value="chefe">Chefe da Garagem (acesso total)</option>
                    <option value="adjunto">Adjunto (permissões configuráveis)</option>
                    <option value="padrinho">Padrinho / Madrinha</option>
                    <option value="usuario">Usuário de consulta</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2.5 pt-3 border-t border-white/[0.07]">
                <div className="text-xs font-semibold text-[#DDE2E7]">
                  Permissões Granulares (validadas no backend)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PERM_LABELS.map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center gap-2.5 text-xs text-[#C4CCD4] py-1 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={uRole === 'chefe' ? true : Boolean(uPerms[item.key])}
                        disabled={uRole === 'chefe'}
                        onChange={(e) =>
                          setUPerms((prev) => ({ ...prev, [item.key]: e.target.checked }))
                        }
                        className="accent-[#5D7445] w-4 h-4"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {uRole !== 'chefe' && (
                <div className="space-y-2 pt-3 border-t border-white/[0.07]">
                  <div className="text-xs font-semibold text-[#DDE2E7]">
                    Restrição por Categoria (deixe todas desmarcadas para liberar todas)
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {categories.map((c) => {
                      const checked = Boolean(uPerms.allowedCategoryIds?.includes(c.id));
                      return (
                        <label
                          key={c.id}
                          className="flex items-center gap-2 text-xs text-[#C4CCD4] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const current = uPerms.allowedCategoryIds || [];
                              const next = e.target.checked
                                ? [...current, c.id]
                                : current.filter((id) => id !== c.id);
                              setUPerms((prev) => ({
                                ...prev,
                                allowedCategoryIds: next.length > 0 ? next : null,
                              }));
                            }}
                            className="accent-[#5D7445] w-4 h-4"
                          />
                          <span>{c.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-2 flex justify-end gap-2.5 border-t border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setUserModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-white/10 text-xs text-[#B6BEC7]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] text-xs font-medium text-white cursor-pointer"
                >
                  Salvar usuário
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Category Modal */}
      {catOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-xl border border-white/10 bg-[#14181D] overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#F3F5F7]">
                Nova Categoria de Viatura
              </h2>
              <button type="button" onClick={() => setCatOpen(false)} className="text-[#8D96A0]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateCategory} className="p-6 space-y-4">
              <div>
                <label className="block text-xs text-[#B6BEC7] mb-1">Nome da categoria *</label>
                <input
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Ex.: Motocicletas, Ambulâncias, Blindados"
                  className="w-full h-10 px-3 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-[#B6BEC7] mb-1">Descrição</label>
                <input
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-white/10 bg-[#0F1317] text-sm text-white"
                />
              </div>
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs text-[#C4CCD4]">
                  <input
                    type="checkbox"
                    checked={catReqPlate}
                    onChange={(e) => setCatReqPlate(e.target.checked)}
                    className="accent-[#5D7445]"
                  />
                  Exigir preenchimento de placa no cadastro
                </label>
                <label className="flex items-center gap-2 text-xs text-[#C4CCD4]">
                  <input
                    type="checkbox"
                    checked={catReqAsset}
                    onChange={(e) => setCatReqAsset(e.target.checked)}
                    className="accent-[#5D7445]"
                  />
                  Exigir número de patrimônio / EB no cadastro
                </label>
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCatOpen(false)}
                  className="px-4 py-2 rounded-lg border border-white/10 text-xs text-[#B6BEC7]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#4A5D36] hover:bg-[#576D40] text-xs font-medium text-white cursor-pointer"
                >
                  Criar categoria
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
