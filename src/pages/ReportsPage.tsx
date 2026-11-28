import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiFetch } from '../lib/api';
import type {
  AppUser,
  VehicleCategory,
  VehicleRecord,
  VehicleStatusConfig,
} from '../types/fleet';

interface ReportPayload {
  generatedAt: string;
  vehicles: {
    id: number;
    prefix: string;
    category: string;
    brandModel: string;
    year: number | null;
    plate: string;
    assetNumber: string;
    currentKm: number;
    status: string;
    sponsor: string;
    isDemo: boolean;
  }[];
  fuel: {
    id: number;
    date: string;
    vehiclePrefix: string;
    odometerKm: number;
    liters: number;
    totalValue: number;
    kmPerL: number | null;
    station: string;
    recordedBy: string;
    anomalyNote: string;
  }[];
  maintenancePlans: {
    id: number;
    name: string;
    vehiclePrefix: string;
    nextDueDate: string | null;
    nextDueKm: number | null;
    computedStatus: string;
    responsibleName: string;
  }[];
  maintenanceLogs: {
    id: number;
    date: string;
    vehiclePrefix: string;
    serviceName: string;
    serviceKm: number;
    cost: number;
    performedBy: string;
    notes: string;
  }[];
}

interface AuditRow {
  id: number;
  entityType: string;
  entityId: string | null;
  action: string;
  actorLabel: string;
  justification: string | null;
  createdAt: string;
}

export const ReportsPage: React.FC = () => {
  const [report, setReport] = useState<ReportPayload | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [categories, setCategories] = useState<VehicleCategory[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [statuses, setStatuses] = useState<VehicleStatusConfig[]>([]);
  const [usersList, setUsersList] = useState<Partial<AppUser>[]>([]);

  // Filters
  const [categoryId, setCategoryId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [status, setStatus] = useState('');
  const [responsibleId, setResponsibleId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [tab, setTab] = useState<'vehicles' | 'fuel' | 'maintenance' | 'audit'>('vehicles');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRefs = useCallback(async () => {
    const [cRes, vRes, sRes, uRes] = await Promise.all([
      apiFetch<VehicleCategory[]>('/api/categories'),
      apiFetch<VehicleRecord[]>('/api/vehicles'),
      apiFetch<VehicleStatusConfig[]>('/api/statuses'),
      apiFetch<Partial<AppUser>[]>('/api/users'),
    ]);
    setCategories(cRes.data);
    setVehicles(vRes.data);
    setStatuses(sRes.data);
    setUsersList(uRes.data);
  }, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (categoryId) qs.set('categoryId', categoryId);
      if (vehicleId) qs.set('vehicleId', vehicleId);
      if (status) qs.set('status', status);
      if (responsibleId) qs.set('responsibleId', responsibleId);
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const query = qs.toString() ? `?${qs.toString()}` : '';

      const [rRes, aRes] = await Promise.all([
        apiFetch<ReportPayload>(`/api/reports/data${query}`),
        apiFetch<AuditRow[]>('/api/audit'),
      ]);
      setReport(rRes.data);
      setAuditLogs(aRes.data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar relatório.');
    } finally {
      setLoading(false);
    }
  }, [categoryId, vehicleId, status, responsibleId, from, to]);

  useEffect(() => {
    loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const exportExcel = () => {
    if (!report) return;
    const wb = XLSX.utils.book_new();

    const wsVehicles = XLSX.utils.json_to_sheet(
      report.vehicles.map((v) => ({
        Prefixo: v.prefix,
        Categoria: v.category,
        'Marca / Modelo': v.brandModel,
        Ano: v.year ?? '',
        Placa: v.plate,
        Patrimônio: v.assetNumber,
        'Km Atual': v.currentKm,
        Situação: v.status,
        Padrinho: v.sponsor,
        Tipo: v.isDemo ? 'Demonstrativo (Fictício)' : 'Oficial',
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsVehicles, 'Frota');

    const wsFuel = XLSX.utils.json_to_sheet(
      report.fuel.map((f) => ({
        Data: f.date,
        Viatura: f.vehiclePrefix,
        Hodômetro: f.odometerKm,
        Litros: f.liters,
        'Valor (R$)': f.totalValue,
        'Consumo (km/L)': f.kmPerL ?? '',
        Posto: f.station,
        Responsável: f.recordedBy,
        Observação: f.anomalyNote,
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsFuel, 'Abastecimentos');

    const wsPlans = XLSX.utils.json_to_sheet(
      report.maintenancePlans.map((p) => ({
        Viatura: p.vehiclePrefix,
        Plano: p.name,
        'Próx. Data': p.nextDueDate || '',
        'Próx. Km': p.nextDueKm ?? '',
        Situação: p.computedStatus,
        Responsável: p.responsibleName,
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsPlans, 'Manutencao Preventiva');

    const wsLogs = XLSX.utils.json_to_sheet(
      report.maintenanceLogs.map((m) => ({
        Data: m.date,
        Viatura: m.vehiclePrefix,
        Serviço: m.serviceName,
        Km: m.serviceKm,
        'Custo (R$)': m.cost,
        ExecutadoPor: m.performedBy,
        Observações: m.notes,
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsLogs, 'Servicos Executados');

    XLSX.writeFile(wb, `PMT-Relatorio-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const exportPdf = () => {
    if (!report) return;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

    doc.setFontSize(14);
    doc.text('PMT — Relatório Operacional da Frota', 40, 42);
    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text(
      `Pelotão de Manutenção e Transporte · Emitido em ${new Date(report.generatedAt).toLocaleString('pt-BR')}`,
      40,
      58
    );

    autoTable(doc, {
      startY: 74,
      head: [['Prefixo', 'Categoria', 'Marca / Modelo', 'Placa / Patr.', 'Km Atual', 'Situação', 'Padrinho']],
      body: report.vehicles.map((v) => [
        v.prefix,
        v.category,
        v.brandModel,
        v.plate !== '—' ? v.plate : v.assetNumber,
        v.currentKm.toLocaleString('pt-BR'),
        v.status,
        v.sponsor,
      ]),
      styles: { fontSize: 8, cellPadding: 5 },
      headStyles: { fillColor: [42, 54, 34] },
    });

    if (report.fuel.length > 0) {
      doc.addPage();
      doc.setFontSize(12);
      doc.setTextColor(20);
      doc.text('Controle de Abastecimentos', 40, 42);
      autoTable(doc, {
        startY: 56,
        head: [['Data', 'Viatura', 'Km', 'Litros', 'Valor (R$)', 'km/L', 'Posto', 'Responsável']],
        body: report.fuel.map((f) => [
          f.date,
          f.vehiclePrefix,
          f.odometerKm.toLocaleString('pt-BR'),
          f.liters.toFixed(2),
          f.totalValue.toFixed(2),
          f.kmPerL ? f.kmPerL.toFixed(2) : '—',
          f.station,
          f.recordedBy,
        ]),
        styles: { fontSize: 8, cellPadding: 5 },
        headStyles: { fillColor: [42, 54, 34] },
      });
    }

    if (report.maintenancePlans.length > 0) {
      doc.addPage();
      doc.setFontSize(12);
      doc.setTextColor(20);
      doc.text('Manutenção Preventiva', 40, 42);
      autoTable(doc, {
        startY: 56,
        head: [['Viatura / Cat.', 'Plano', 'Próxima Data', 'Próximo Km', 'Situação', 'Responsável']],
        body: report.maintenancePlans.map((p) => [
          p.vehiclePrefix,
          p.name,
          p.nextDueDate || '—',
          p.nextDueKm ? p.nextDueKm.toLocaleString('pt-BR') : '—',
          p.computedStatus,
          p.responsibleName,
        ]),
        styles: { fontSize: 8, cellPadding: 5 },
        headStyles: { fillColor: [42, 54, 34] },
      });
    }

    doc.save(`PMT-Relatorio-${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Relatórios e Auditoria
          </h1>
          <p className="text-xs text-[#8D96A0]">
            Dados consolidados diretamente do banco de dados com exportação em PDF e Excel
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!report}
            onClick={exportPdf}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-sm bg-[#5B7042] hover:bg-[#6A824E] disabled:opacity-40 text-xs font-medium text-white cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            Exportar PDF
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={exportExcel}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-sm border border-white/10 bg-[#0C0E11] hover:bg-[#1C222A] disabled:opacity-40 text-xs font-medium text-[#ECEFF2] cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#95AF70]" />
            Exportar Excel (.xlsx)
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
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
              {v.prefix}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-10 px-3 rounded-sm border border-white/[0.08] bg-[#0B0D10] text-xs text-[#ECEFF2]"
        >
          <option value="">Todas situações</option>
          {statuses.map((s) => (
            <option key={s.slug} value={s.slug}>
              {s.label}
            </option>
          ))}
        </select>
        <select
          value={responsibleId}
          onChange={(e) => setResponsibleId(e.target.value)}
          className="h-10 px-3 rounded-sm border border-white/[0.08] bg-[#0B0D10] text-xs text-[#ECEFF2]"
        >
          <option value="">Todos padrinhos</option>
          {usersList.map((u) => (
            <option key={u.id} value={u.id}>
              {u.rank ? `${u.rank} ` : ''}
              {u.warName || u.fullName}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="h-10 px-3 rounded-sm border border-white/[0.08] bg-[#0B0D10] text-xs font-mono-num text-[#ECEFF2]"
        />
        <input
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="h-10 px-3 rounded-sm border border-white/[0.08] bg-[#0B0D10] text-xs font-mono-num text-[#ECEFF2]"
        />
      </div>

      {error && (
        <div className="rounded-sm border border-red-500/25 bg-red-950/20 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Report Preview Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-white/[0.07] pb-2">
        {(
          [
            { id: 'vehicles', label: `Frota (${report?.vehicles.length ?? 0})` },
            { id: 'fuel', label: `Abastecimentos (${report?.fuel.length ?? 0})` },
            { id: 'maintenance', label: `Preventivas (${report?.maintenancePlans.length ?? 0})` },
            { id: 'audit', label: `Auditoria (${auditLogs.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded-sm text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              tab === t.id ? 'bg-[#5B7042] text-white' : 'text-[#9BA3AC] hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="rounded-sm border border-white/[0.07] bg-[#0B0D10] overflow-x-auto">
        {loading ? (
          <div className="p-6 text-xs text-[#8D96A0]">Consolidando dados do banco...</div>
        ) : tab === 'vehicles' ? (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/[0.07] bg-[#090B0D] text-[#8D96A0]">
                <th className="py-3 px-4">Prefixo</th>
                <th className="py-3 px-4">Categoria</th>
                <th className="py-3 px-4">Marca / Modelo</th>
                <th className="py-3 px-4">Placa / Patr.</th>
                <th className="py-3 px-4 text-right">Km Atual</th>
                <th className="py-3 px-4">Situação</th>
                <th className="py-3 px-4">Padrinho</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {(report?.vehicles || []).map((v) => (
                <tr key={v.id}>
                  <td className="py-2.5 px-4 font-mono-num font-semibold text-[#F3F5F7]">
                    {v.prefix}
                  </td>
                  <td className="py-2.5 px-4 text-[#C4CCD4]">{v.category}</td>
                  <td className="py-2.5 px-4 text-[#ECEFF2]">{v.brandModel}</td>
                  <td className="py-2.5 px-4 font-mono-num text-[#9BA3AC]">
                    {v.plate !== '—' ? v.plate : v.assetNumber}
                  </td>
                  <td className="py-2.5 px-4 font-mono-num text-right text-[#ECEFF2]">
                    {v.currentKm.toLocaleString('pt-BR')}
                  </td>
                  <td className="py-2.5 px-4 text-[#C4CCD4]">{v.status}</td>
                  <td className="py-2.5 px-4 text-[#C4CCD4]">{v.sponsor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : tab === 'fuel' ? (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/[0.07] bg-[#090B0D] text-[#8D96A0]">
                <th className="py-3 px-4">Data</th>
                <th className="py-3 px-4">Viatura</th>
                <th className="py-3 px-4 text-right">Km</th>
                <th className="py-3 px-4 text-right">Litros</th>
                <th className="py-3 px-4 text-right">Valor (R$)</th>
                <th className="py-3 px-4 text-right">km/L</th>
                <th className="py-3 px-4">Posto</th>
                <th className="py-3 px-4">Responsável</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {(report?.fuel || []).map((f) => (
                <tr key={f.id}>
                  <td className="py-2.5 px-4 font-mono-num text-[#9BA3AC]">{f.date}</td>
                  <td className="py-2.5 px-4 font-mono-num font-semibold text-[#F3F5F7]">
                    {f.vehiclePrefix}
                  </td>
                  <td className="py-2.5 px-4 font-mono-num text-right">
                    {f.odometerKm.toLocaleString('pt-BR')}
                  </td>
                  <td className="py-2.5 px-4 font-mono-num text-right">{f.liters.toFixed(2)}</td>
                  <td className="py-2.5 px-4 font-mono-num text-right text-[#9BB67D]">
                    {f.totalValue.toFixed(2)}
                  </td>
                  <td className="py-2.5 px-4 font-mono-num text-right">
                    {f.kmPerL ? f.kmPerL.toFixed(2) : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-[#C4CCD4]">{f.station}</td>
                  <td className="py-2.5 px-4 text-[#C4CCD4]">{f.recordedBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : tab === 'maintenance' ? (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/[0.07] bg-[#090B0D] text-[#8D96A0]">
                <th className="py-3 px-4">Viatura / Cat.</th>
                <th className="py-3 px-4">Plano</th>
                <th className="py-3 px-4">Próx. Data</th>
                <th className="py-3 px-4 text-right">Próx. Km</th>
                <th className="py-3 px-4">Situação</th>
                <th className="py-3 px-4">Responsável</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {(report?.maintenancePlans || []).map((p) => (
                <tr key={p.id}>
                  <td className="py-2.5 px-4 font-mono-num font-semibold text-[#F3F5F7]">
                    {p.vehiclePrefix}
                  </td>
                  <td className="py-2.5 px-4 text-[#ECEFF2]">{p.name}</td>
                  <td className="py-2.5 px-4 font-mono-num text-[#9BA3AC]">
                    {p.nextDueDate || '—'}
                  </td>
                  <td className="py-2.5 px-4 font-mono-num text-right">
                    {p.nextDueKm ? p.nextDueKm.toLocaleString('pt-BR') : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-[#C4CCD4]">{p.computedStatus}</td>
                  <td className="py-2.5 px-4 text-[#C4CCD4]">{p.responsibleName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/[0.07] bg-[#090B0D] text-[#8D96A0]">
                <th className="py-3 px-4">Data / Hora</th>
                <th className="py-3 px-4">Responsável</th>
                <th className="py-3 px-4">Entidade</th>
                <th className="py-3 px-4">Operação</th>
                <th className="py-3 px-4">Justificativa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {auditLogs.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 px-4 font-mono-num text-[#9BA3AC] whitespace-nowrap">
                    {new Date(a.createdAt).toLocaleString('pt-BR')}
                  </td>
                  <td className="py-2.5 px-4 text-[#ECEFF2] whitespace-nowrap">{a.actorLabel}</td>
                  <td className="py-2.5 px-4 font-mono-num text-[#9BA3AC]">
                    {a.entityType}
                    {a.entityId ? ` #${a.entityId}` : ''}
                  </td>
                  <td className="py-2.5 px-4 font-mono-num text-[#C4CCD4]">{a.action}</td>
                  <td className="py-2.5 px-4 text-[#9BA3AC]">{a.justification || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex items-center gap-2 text-[11px] text-[#7E8791]">
        <Download className="w-3.5 h-3.5" />
        <span>
          Os arquivos PDF e Excel refletem exatamente os filtros selecionados e os dados reais
          armazenados no banco PostgreSQL.
        </span>
      </div>
    </div>
  );
};
