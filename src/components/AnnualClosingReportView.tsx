import React, { useMemo, useState, useEffect } from 'react';
import {
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Calendar,
  TrendingUp,
  TrendingDown,
  Wallet,
  Building2,
  CheckCircle2,
  AlertTriangle,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Layers,
  BarChart3,
  Receipt,
  Banknote,
  Landmark,
  ShieldCheck,
  Users
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';
import {
  SchoolIdentity,
  TeacherSalary,
  TreasurerTransaction
} from '../types';
import {
  ClosingPeriodMode,
  buildAnnualClosingReport,
  exportAnnualClosingToExcel,
  exportAnnualClosingToPdf,
  formatDateLongId,
  formatRp
} from '../utils/annualClosingExport';

interface AnnualClosingReportViewProps {
  transactions: TreasurerTransaction[];
  salaries?: TeacherSalary[];
  schoolIdentity?: SchoolIdentity;
  onRefresh?: () => void;
  isLoading?: boolean;
}

const LS_TREASURER_NAME = 'treasurer_closing_signatory_name';
const LS_TREASURER_TITLE = 'treasurer_closing_signatory_title';
const LS_PRINCIPAL_NAME = 'treasurer_closing_principal_name';
const LS_FOUNDATION_NAME = 'treasurer_closing_foundation_name';
const LS_CLOSING_PLACE = 'treasurer_closing_place';

function getTodayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDefaultAcademicYear(refYear: number): string {
  const now = new Date();
  if (refYear === now.getFullYear()) {
    // Jika bulan Juli-Desember, TP aktif adalah refYear/(refYear+1); jika Jan-Jun, (refYear-1)/refYear
    if (now.getMonth() >= 6) return `${refYear}/${refYear + 1}`;
    return `${refYear - 1}/${refYear}`;
  }
  return `${refYear}/${refYear + 1}`;
}

export default function AnnualClosingReportView({
  transactions,
  salaries = [],
  schoolIdentity,
  onRefresh,
  isLoading = false
}: AnnualClosingReportViewProps) {
  // Ekstrak daftar tahun yang tersedia dari transaksi + tahun berjalan
  const availableYears = useMemo(() => {
    const yearSet = new Set<number>();
    const currentYear = new Date().getFullYear();
    yearSet.add(currentYear);
    transactions.forEach(tx => {
      const m = String(tx.date || '').match(/^(\d{4})/);
      if (m) {
        const y = Number(m[1]);
        if (y >= 2020 && y <= 2100) yearSet.add(y);
      }
    });
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [transactions]);

  const latestDataYear = useMemo(() => {
    let maxY = 0;
    transactions.forEach(tx => {
      const m = String(tx.date || '').match(/^(\d{4})/);
      if (m) {
        const y = Number(m[1]);
        if (y > maxY) maxY = y;
      }
    });
    return maxY || new Date().getFullYear();
  }, [transactions]);

  const academicYearOptions = useMemo(() => {
    const set = new Set<string>();
    availableYears.forEach(y => {
      set.add(`${y - 1}/${y}`);
      set.add(`${y}/${y + 1}`);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [availableYears]);

  const [periodMode, setPeriodMode] = useState<ClosingPeriodMode>('calendar_year');
  const [calendarYear, setCalendarYear] = useState<number>(latestDataYear);
  const [academicYear, setAcademicYear] = useState<string>(() => getDefaultAcademicYear(latestDataYear));
  const [customStartDate, setCustomStartDate] = useState<string>(() => `${latestDataYear}-01-01`);
  const [customEndDate, setCustomEndDate] = useState<string>(() => `${latestDataYear}-12-31`);

  // Sinkronkan default tahun ketika transaksi pertama kali selesai dimuat
  const [hasSyncedInitialYear, setHasSyncedInitialYear] = useState(false);
  useEffect(() => {
    if (!hasSyncedInitialYear && transactions.length > 0) {
      setCalendarYear(latestDataYear);
      setAcademicYear(getDefaultAcademicYear(latestDataYear));
      setCustomStartDate(`${latestDataYear}-01-01`);
      setCustomEndDate(`${latestDataYear}-12-31`);
      setHasSyncedInitialYear(true);
    }
  }, [hasSyncedInitialYear, transactions.length, latestDataYear]);

  // Pengaturan Pengesahan & Berita Acara (persisted in localStorage)
  const [showSignatoryPanel, setShowSignatoryPanel] = useState(false);
  const [treasurerName, setTreasurerName] = useState<string>(() => {
    try {
      return localStorage.getItem(LS_TREASURER_NAME) || '';
    } catch {
      return '';
    }
  });
  const [treasurerTitle, setTreasurerTitle] = useState<string>(() => {
    try {
      return localStorage.getItem(LS_TREASURER_TITLE) || 'Bendahara Sekolah';
    } catch {
      return 'Bendahara Sekolah';
    }
  });
  const [principalName, setPrincipalName] = useState<string>(() => {
    try {
      return localStorage.getItem(LS_PRINCIPAL_NAME) || schoolIdentity?.principal || '';
    } catch {
      return schoolIdentity?.principal || '';
    }
  });
  const [foundationName, setFoundationName] = useState<string>(() => {
    try {
      return localStorage.getItem(LS_FOUNDATION_NAME) || '';
    } catch {
      return '';
    }
  });
  const [closingPlace, setClosingPlace] = useState<string>(() => {
    try {
      return localStorage.getItem(LS_CLOSING_PLACE) || 'Pandaan';
    } catch {
      return 'Pandaan';
    }
  });
  const [closingDateYmd, setClosingDateYmd] = useState<string>(() => getTodayYmd());
  const [closingNotes, setClosingNotes] = useState<string>('');

  // Isi default principalName dari schoolIdentity jika masih kosong
  useEffect(() => {
    if (!principalName && schoolIdentity?.principal) {
      setPrincipalName(schoolIdentity.principal);
    }
  }, [schoolIdentity?.principal, principalName]);

  // Persist signatory inputs
  useEffect(() => {
    try {
      localStorage.setItem(LS_TREASURER_NAME, treasurerName);
      localStorage.setItem(LS_TREASURER_TITLE, treasurerTitle);
      localStorage.setItem(LS_PRINCIPAL_NAME, principalName);
      localStorage.setItem(LS_FOUNDATION_NAME, foundationName);
      localStorage.setItem(LS_CLOSING_PLACE, closingPlace);
    } catch {
      // Ignore storage quota errors
    }
  }, [treasurerName, treasurerTitle, principalName, foundationName, closingPlace]);

  // Active sub-view untuk tabel rincian
  const [detailTab, setDetailTab] = useState<'monthly' | 'category' | 'cash_bank'>('monthly');
  const [categorySearch, setCategorySearch] = useState('');

  // Export states & inline feedback
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    window.setTimeout(() => {
      setToast(prev => (prev?.message === message ? null : prev));
    }, 4500);
  };

  // Hitung laporan tutup buku tahunan
  const report = useMemo(() => {
    return buildAnnualClosingReport({
      transactions,
      salaries,
      periodMode,
      calendarYear,
      academicYear,
      customStartDate,
      customEndDate
    });
  }, [transactions, salaries, periodMode, calendarYear, academicYear, customStartDate, customEndDate]);

  // Validasi keseimbangan (Balance Check): Saldo Akhir BKU === Kas Tunai + Kas Bank
  const reconciliationDiff = useMemo(() => {
    const sumCashBank = report.closingCashBalance + report.closingBankBalance;
    return Math.abs(report.closingBalance - sumCashBank);
  }, [report.closingBalance, report.closingCashBalance, report.closingBankBalance]);

  const isBalanced = reconciliationDiff < 1;

  // Data grafik bulanan
  const chartData = useMemo(() => {
    return report.monthlyRows.map(r => ({
      name: r.shortLabel,
      Penerimaan: r.incoming,
      Pengeluaran: r.outgoing
    }));
  }, [report.monthlyRows]);

  // Filter kategori POS
  const filteredCategoryRows = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return report.categoryRows;
    return report.categoryRows.filter(
      r =>
        r.category.toLowerCase().includes(q) ||
        r.kodeRekening.toLowerCase().includes(q)
    );
  }, [report.categoryRows, categorySearch]);

  const buildExportOptions = () => ({
    schoolIdentity,
    treasurerName: treasurerName.trim() || 'Bendahara Sekolah',
    treasurerTitle: treasurerTitle.trim() || 'Bendahara Sekolah',
    principalName: principalName.trim() || schoolIdentity?.principal || 'Kepala Sekolah',
    foundationName: foundationName.trim() || undefined,
    closingPlace: closingPlace.trim() || 'Pandaan',
    closingDateStr: formatDateLongId(closingDateYmd),
    closingNotes: closingNotes.trim() || undefined
  });

  const handleExportExcel = async () => {
    setIsExportingExcel(true);
    try {
      await exportAnnualClosingToExcel(report, buildExportOptions());
      showToast('success', 'Laporan Tutup Buku Tahunan berhasil diekspor ke Excel (.xlsx) 4 sheet rapi.');
    } catch (err) {
      console.error('Excel export failed:', err);
      showToast('error', 'Gagal mengekspor Excel. Silakan coba lagi.');
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleExportPdf = () => {
    setIsExportingPdf(true);
    try {
      exportAnnualClosingToPdf(report, buildExportOptions());
      showToast('success', 'Laporan Tutup Buku Tahunan siap cetak (PDF A4) berhasil diunduh.');
    } catch (err) {
      console.error('PDF export failed:', err);
      showToast('error', 'Gagal membuat file PDF. Silakan coba lagi.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Running cash & bank balances per month for the Kas Tunai vs Bank tab
  const monthlyCashBankRows = useMemo(() => {
    let runCash = report.openingCashBalance;
    let runBank = report.openingBankBalance;
    return report.monthlyRows.map(m => {
      runCash += m.cashIncoming - m.cashOutgoing;
      runBank += m.bankIncoming - m.bankOutgoing;
      return {
        ...m,
        closingCash: runCash,
        closingBank: runBank,
        closingTotal: runCash + runBank
      };
    });
  }, [report]);

  return (
    <div className="flex flex-col gap-6">
      {/* Inline Feedback Toast */}
      {toast && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-semibold shadow-sm ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle size={16} className="text-rose-600 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-[11px] underline opacity-75 hover:opacity-100 cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Header & Action Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0 shadow-sm">
              <ShieldCheck size={22} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-extrabold text-slate-900 tracking-tight">
                  Ringkasan Laporan Keuangan Tutup Buku Tahunan
                </h2>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                    isBalanced
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  {isBalanced ? (
                    <>
                      <CheckCircle2 size={12} /> Rekonsiliasi Seimbang
                    </>
                  ) : (
                    <>
                      <AlertTriangle size={12} /> Selisih {formatRp(reconciliationDiff)}
                    </>
                  )}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {report.periodLabel} • {report.totalTransactions.toLocaleString('id-ID')} transaksi tercatat • Siap cetak PDF resmi &amp; ekspor Excel multi-sheet.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={isLoading}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
                <span>Segarkan</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={isExportingExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              <FileSpreadsheet size={15} />
              <span>{isExportingExcel ? 'Menyiapkan Excel...' : 'Export Excel Rapi (.xlsx)'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              <FileText size={15} />
              <span>{isExportingPdf ? 'Menyiapkan PDF...' : 'Cetak / Unduh PDF (.pdf)'}</span>
            </button>
          </div>
        </div>

        {/* Period Filter Controls */}
        <div className="pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Model Periode Tutup Buku
              </label>
              <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setPeriodMode('calendar_year')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    periodMode === 'calendar_year'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tahun Kalender (Jan–Des)
                </button>
                <button
                  type="button"
                  onClick={() => setPeriodMode('academic_year')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    periodMode === 'academic_year'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tahun Pelajaran (Jul–Jun)
                </button>
                <button
                  type="button"
                  onClick={() => setPeriodMode('custom')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    periodMode === 'custom'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Rentang Kustom
                </button>
              </div>
            </div>

            {periodMode === 'calendar_year' && (
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  Tahun Buku
                </label>
                <div className="relative">
                  <Calendar
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <select
                    value={calendarYear}
                    onChange={e => setCalendarYear(Number(e.target.value))}
                    className="pl-8 pr-8 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  >
                    {availableYears.map(y => (
                      <option key={y} value={y}>
                        Tahun {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {periodMode === 'academic_year' && (
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  Tahun Pelajaran
                </label>
                <div className="relative">
                  <Calendar
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <select
                    value={academicYear}
                    onChange={e => setAcademicYear(e.target.value)}
                    className="pl-8 pr-8 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  >
                    {academicYearOptions.map(ay => (
                      <option key={ay} value={ay}>
                        TP {ay}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {periodMode === 'custom' && (
              <div className="flex flex-wrap items-center gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                    Dari Tanggal
                  </label>
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={e => setCustomStartDate(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                    Sampai Tanggal
                  </label>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={e => setCustomEndDate(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Toggle Pengaturan Pengesahan & Berita Acara */}
          <button
            type="button"
            onClick={() => setShowSignatoryPanel(prev => !prev)}
            className="inline-flex items-center justify-between md:justify-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal size={14} />
              Pengesahan &amp; Berita Acara (PDF/Excel)
            </span>
            {showSignatoryPanel ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>

        {/* Collapsible Pengesahan & Berita Acara Panel */}
        {showSignatoryPanel && (
          <div className="mt-1 p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Nama Bendahara (Penanda Tangan)
              </label>
              <input
                type="text"
                value={treasurerName}
                onChange={e => setTreasurerName(e.target.value)}
                placeholder="Contoh: Siti Aminah, S.E."
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Jabatan Bendahara
              </label>
              <input
                type="text"
                value={treasurerTitle}
                onChange={e => setTreasurerTitle(e.target.value)}
                placeholder="Bendahara Sekolah"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Nama Kepala Sekolah
              </label>
              <input
                type="text"
                value={principalName}
                onChange={e => setPrincipalName(e.target.value)}
                placeholder={schoolIdentity?.principal || 'Kepala Sekolah'}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Pengurus Yayasan / Komite (Opsional)
              </label>
              <input
                type="text"
                value={foundationName}
                onChange={e => setFoundationName(e.target.value)}
                placeholder="Kosongkan jika hanya 2 penanda tangan"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Kota / Tempat Penandatanganan
              </label>
              <input
                type="text"
                value={closingPlace}
                onChange={e => setClosingPlace(e.target.value)}
                placeholder="Pandaan"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Tanggal Tutup Buku / Cetak
              </label>
              <input
                type="date"
                value={closingDateYmd}
                onChange={e => setClosingDateYmd(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Catatan Berita Acara Tutup Buku (Opsional — otomatis terisi jika dikosongkan)
              </label>
              <textarea
                rows={2}
                value={closingNotes}
                onChange={e => setClosingNotes(e.target.value)}
                placeholder={`Berita Acara Tutup Buku: Pada tanggal ${formatDateLongId(closingDateYmd)}, buku kas tahunan (${report.periodLabel}) telah diperiksa dan ditutup dengan Saldo Akhir sebesar ${formatRp(report.closingBalance)}...`}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15 resize-none"
              />
            </div>
          </div>
        )}
      </div>

      {/* 4 Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Saldo Awal */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              Saldo Awal Periode
            </span>
            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center">
              <Wallet size={16} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-xl font-extrabold text-slate-900 tabular-nums tracking-tight">
              {formatRp(report.openingBalance)}
            </div>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Tunai {formatRp(report.openingCashBalance)} • Bank {formatRp(report.openingBankBalance)}
            </p>
          </div>
        </div>

        {/* Total Penerimaan */}
        <div className="bg-white rounded-2xl border border-emerald-200/80 p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">
              Total Penerimaan (Debet)
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <TrendingUp size={16} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-xl font-extrabold text-emerald-700 tabular-nums tracking-tight">
              {formatRp(report.totalIncoming)}
            </div>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Tunai {formatRp(report.cashIncoming)} • Bank {formatRp(report.bankIncoming)}
            </p>
          </div>
        </div>

        {/* Total Pengeluaran */}
        <div className="bg-white rounded-2xl border border-rose-200/80 p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-rose-700 uppercase tracking-wider">
              Total Pengeluaran (Kredit)
            </span>
            <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <TrendingDown size={16} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-xl font-extrabold text-rose-700 tabular-nums tracking-tight">
              {formatRp(report.totalOutgoing)}
            </div>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Tunai {formatRp(report.cashOutgoing)} • Bank {formatRp(report.bankOutgoing)}
            </p>
          </div>
        </div>

        {/* Saldo Akhir Tutup Buku */}
        <div className="bg-slate-900 rounded-2xl border border-slate-800 p-5 shadow-sm flex flex-col justify-between text-white">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
              Saldo Akhir Tutup Buku
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                report.surplusDeficit >= 0
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
              }`}
            >
              {report.surplusDeficit >= 0 ? 'Surplus' : 'Defisit'}: {formatRp(report.surplusDeficit)}
            </span>
          </div>
          <div className="mt-3">
            <div className="text-xl font-extrabold text-white tabular-nums tracking-tight">
              {formatRp(report.closingBalance)}
            </div>
            <p className="text-[11px] text-slate-300 mt-1 tabular-nums">
              Tunai {formatRp(report.closingCashBalance)} • Bank {formatRp(report.closingBankBalance)}
            </p>
          </div>
        </div>
      </div>

      {/* Rekonsiliasi Kas Tunai vs Kas Bank + Ringkasan Sumber Dana */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Rekonsiliasi Kas Tunai vs Bank */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Landmark size={16} className="text-slate-700" />
              <h3 className="text-sm font-extrabold text-slate-900">
                Rekonsiliasi Posisi Kas Tunai &amp; Rekening Bank
              </h3>
            </div>
            <span className="text-[11px] font-semibold text-slate-500">
              s.d. {formatDateLongId(report.endDate)}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <th className="py-2.5 px-4 text-left font-bold">Jenis Buku Kas</th>
                  <th className="py-2.5 px-3 text-right font-bold">Saldo Awal</th>
                  <th className="py-2.5 px-3 text-right font-bold">Penerimaan</th>
                  <th className="py-2.5 px-3 text-right font-bold">Pengeluaran</th>
                  <th className="py-2.5 px-4 text-right font-bold">Saldo Akhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                <tr className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-bold text-slate-800">
                    <div className="flex items-center gap-2">
                      <Banknote size={14} className="text-emerald-600 shrink-0" />
                      <span>Kas Tunai (Brankas)</span>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right text-slate-600">
                    {formatRp(report.openingCashBalance)}
                  </td>
                  <td className="py-3 px-3 text-right text-emerald-700 font-semibold">
                    {formatRp(report.cashIncoming)}
                  </td>
                  <td className="py-3 px-3 text-right text-rose-700 font-semibold">
                    {formatRp(report.cashOutgoing)}
                  </td>
                  <td className="py-3 px-4 text-right font-extrabold text-slate-900">
                    {formatRp(report.closingCashBalance)}
                  </td>
                </tr>

                <tr className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-bold text-slate-800">
                    <div className="flex items-center gap-2">
                      <Building2 size={14} className="text-indigo-600 shrink-0" />
                      <span>Kas Bank (Transfer / Midtrans)</span>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right text-slate-600">
                    {formatRp(report.openingBankBalance)}
                  </td>
                  <td className="py-3 px-3 text-right text-emerald-700 font-semibold">
                    {formatRp(report.bankIncoming)}
                  </td>
                  <td className="py-3 px-3 text-right text-rose-700 font-semibold">
                    {formatRp(report.bankOutgoing)}
                  </td>
                  <td className="py-3 px-4 text-right font-extrabold text-slate-900">
                    {formatRp(report.closingBankBalance)}
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="bg-slate-900 text-white font-extrabold tabular-nums">
                  <td className="py-3 px-4">TOTAL KAS UMUM (BKU)</td>
                  <td className="py-3 px-3 text-right">{formatRp(report.openingBalance)}</td>
                  <td className="py-3 px-3 text-right text-emerald-300">
                    {formatRp(report.totalIncoming)}
                  </td>
                  <td className="py-3 px-3 text-right text-rose-300">
                    {formatRp(report.totalOutgoing)}
                  </td>
                  <td className="py-3 px-4 text-right">{formatRp(report.closingBalance)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Right: Ringkasan Sumber Dana & Realisasi Gaji Guru */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
              <Layers size={16} className="text-slate-700" />
              <h3 className="text-sm font-extrabold text-slate-900">
                Ringkasan per Sumber Dana
              </h3>
            </div>
            <div className="p-4 flex flex-col gap-2.5 text-xs tabular-nums">
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                <div>
                  <div className="font-bold text-slate-800">Pembayaran SPP &amp; Tagihan Siswa</div>
                  <div className="text-[11px] text-slate-500">
                    {report.sourceBreakdown.sppTxCount.toLocaleString('id-ID')} transaksi
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-extrabold text-emerald-700">
                    +{formatRp(report.sourceBreakdown.sppIncoming)}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                <div>
                  <div className="font-bold text-slate-800">Tabungan Siswa (Setoran &amp; Tarikan)</div>
                  <div className="text-[11px] text-slate-500">
                    Masuk {formatRp(report.sourceBreakdown.savingsDeposit)} • Keluar{' '}
                    {formatRp(report.sourceBreakdown.savingsWithdrawal)}
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={`font-extrabold ${
                      report.sourceBreakdown.savingsNet >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {report.sourceBreakdown.savingsNet >= 0 ? '+' : ''}
                    {formatRp(report.sourceBreakdown.savingsNet)}
                  </div>
                  <div className="text-[10px] text-slate-400">Netto Tabungan</div>
                </div>
              </div>

              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                <div>
                  <div className="font-bold text-slate-800">
                    Operasional, BOS, Koperasi &amp; Lainnya
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Masuk {formatRp(report.sourceBreakdown.customIncoming)} • Keluar{' '}
                    {formatRp(report.sourceBreakdown.customOutgoing)}
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={`font-extrabold ${
                      report.sourceBreakdown.customNet >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {report.sourceBreakdown.customNet >= 0 ? '+' : ''}
                    {formatRp(report.sourceBreakdown.customNet)}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {report.sourceBreakdown.customTxCount.toLocaleString('id-ID')} transaksi
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Realisasi Gaji Guru (jika ada data gaji pada periode ini) */}
          {report.salarySummary.totalRecords > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
              <div className="flex items-center justify-between mb-2.5">
                <div className="flex items-center gap-2">
                  <Users size={15} className="text-indigo-600" />
                  <h4 className="text-xs font-extrabold text-slate-900">
                    Realisasi Penggajian Guru (Periode Laporan)
                  </h4>
                </div>
                <span className="text-[11px] font-bold text-slate-500">
                  {report.salarySummary.totalRecords} slip
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs tabular-nums">
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-100">
                  <div className="text-[10px] font-bold text-emerald-700 uppercase">
                    Terbayar ({report.salarySummary.paidCount})
                  </div>
                  <div className="text-sm font-extrabold text-emerald-800 mt-0.5">
                    {formatRp(report.salarySummary.paidAmount)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-100">
                  <div className="text-[10px] font-bold text-amber-700 uppercase">
                    Belum Dibayar ({report.salarySummary.unpaidCount})
                  </div>
                  <div className="text-sm font-extrabold text-amber-800 mt-0.5">
                    {formatRp(report.salarySummary.unpaidAmount)}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Grafik Arus Kas Bulanan */}
      {chartData.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <BarChart3 size={17} className="text-slate-700" />
              <h3 className="text-sm font-extrabold text-slate-900">
                Grafik Arus Kas Bulanan (Penerimaan vs Pengeluaran)
              </h3>
            </div>
            <span className="text-[11px] text-slate-500">
              Menampilkan {chartData.length} bulan pada {report.periodLabel}
            </span>
          </div>
          <div className="w-full h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 6, right: 12, left: 8, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(val: number) =>
                    val >= 1_000_000
                      ? `${(val / 1_000_000).toFixed(val % 1_000_000 === 0 ? 0 : 1)} jt`
                      : val >= 1000
                      ? `${Math.round(val / 1000)} rb`
                      : String(val)
                  }
                />
                <Tooltip
                  formatter={(value: number) => formatRp(Number(value) || 0)}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                    boxShadow: '0 8px 20px rgba(15,23,42,0.08)'
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                <Bar dataKey="Penerimaan" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={32} />
                <Bar dataKey="Pengeluaran" fill="#f43f5e" radius={[6, 6, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Detail Tables Card with Subtabs */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 self-start">
            <button
              type="button"
              onClick={() => setDetailTab('monthly')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                detailTab === 'monthly'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Rekap Bulanan ({report.monthlyRows.length})
            </button>
            <button
              type="button"
              onClick={() => setDetailTab('category')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                detailTab === 'category'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              POS Anggaran &amp; Kategori ({report.categoryRows.length})
            </button>
            <button
              type="button"
              onClick={() => setDetailTab('cash_bank')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                detailTab === 'cash_bank'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Mutasi Kas Tunai vs Bank
            </button>
          </div>

          {detailTab === 'category' && (
            <div className="relative w-full sm:w-64">
              <Receipt
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={categorySearch}
                onChange={e => setCategorySearch(e.target.value)}
                placeholder="Cari kategori atau kode rekening..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
          )}
        </div>

        {/* Tab 1: Rekap Bulanan */}
        {detailTab === 'monthly' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <th className="py-3 px-4 text-left font-bold">Bulan</th>
                  <th className="py-3 px-3 text-center font-bold">Jml Tx</th>
                  <th className="py-3 px-3 text-right font-bold">Penerimaan (Debet)</th>
                  <th className="py-3 px-3 text-right font-bold">Pengeluaran (Kredit)</th>
                  <th className="py-3 px-3 text-right font-bold">Surplus / (Defisit)</th>
                  <th className="py-3 px-4 text-right font-bold">Saldo Akhir Bulan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                <tr className="bg-amber-50/60 font-bold text-slate-700">
                  <td className="py-2.5 px-4">Saldo Awal (Bawaan Sebelum Periode)</td>
                  <td className="py-2.5 px-3 text-center">—</td>
                  <td className="py-2.5 px-3 text-right">—</td>
                  <td className="py-2.5 px-3 text-right">—</td>
                  <td className="py-2.5 px-3 text-right">—</td>
                  <td className="py-2.5 px-4 text-right text-slate-900">
                    {formatRp(report.openingBalance)}
                  </td>
                </tr>
                {report.monthlyRows.map(row => (
                  <tr key={row.monthKey} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-bold text-slate-800">{row.label}</td>
                    <td className="py-2.5 px-3 text-center text-slate-500">
                      {row.txCount.toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold">
                      {formatRp(row.incoming)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-rose-700 font-semibold">
                      {formatRp(row.outgoing)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-bold ${
                        row.net >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {row.net >= 0 ? '+' : ''}
                      {formatRp(row.net)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-extrabold text-slate-900">
                      {formatRp(row.closingBalance)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-900 text-white font-extrabold tabular-nums">
                  <td className="py-3 px-4">TOTAL PERIODE</td>
                  <td className="py-3 px-3 text-center">
                    {report.totalTransactions.toLocaleString('id-ID')}
                  </td>
                  <td className="py-3 px-3 text-right text-emerald-300">
                    {formatRp(report.totalIncoming)}
                  </td>
                  <td className="py-3 px-3 text-right text-rose-300">
                    {formatRp(report.totalOutgoing)}
                  </td>
                  <td className="py-3 px-3 text-right">
                    {report.surplusDeficit >= 0 ? '+' : ''}
                    {formatRp(report.surplusDeficit)}
                  </td>
                  <td className="py-3 px-4 text-right">{formatRp(report.closingBalance)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Tab 2: POS Anggaran & Kategori */}
        {detailTab === 'category' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <th className="py-3 px-4 text-left font-bold">Kode Rek.</th>
                  <th className="py-3 px-3 text-left font-bold">POS Anggaran / Kategori</th>
                  <th className="py-3 px-3 text-center font-bold">Jml Tx</th>
                  <th className="py-3 px-3 text-right font-bold">Penerimaan</th>
                  <th className="py-3 px-3 text-right font-bold">Pengeluaran</th>
                  <th className="py-3 px-3 text-right font-bold">Netto POS</th>
                  <th className="py-3 px-4 text-right font-bold">Porsi (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {filteredCategoryRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      Tidak ada transaksi kategori pada periode ini.
                    </td>
                  </tr>
                ) : (
                  filteredCategoryRows.map(row => {
                    const dominantPct =
                      row.incoming >= row.outgoing
                        ? row.shareOfIncomePct
                        : row.shareOfExpensePct;
                    const dominantLabel = row.incoming >= row.outgoing ? 'Masuk' : 'Keluar';
                    return (
                      <tr key={row.category} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">
                          {row.kodeRekening}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-800">{row.category}</td>
                        <td className="py-2.5 px-3 text-center text-slate-500">
                          {row.txCount.toLocaleString('id-ID')}
                        </td>
                        <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold">
                          {row.incoming > 0 ? formatRp(row.incoming) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right text-rose-700 font-semibold">
                          {row.outgoing > 0 ? formatRp(row.outgoing) : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-extrabold ${
                            row.net >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {row.net >= 0 ? '+' : ''}
                          {formatRp(row.net)}
                        </td>
                        <td className="py-2.5 px-4 text-right text-slate-600">
                          {dominantPct.toFixed(1)}%{' '}
                          <span className="text-[10px] text-slate-400">({dominantLabel})</span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {report.categoryRows.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-900 text-white font-extrabold tabular-nums">
                    <td colSpan={2} className="py-3 px-4">
                      TOTAL SELURUH POS ANGGARAN
                    </td>
                    <td className="py-3 px-3 text-center">
                      {report.totalTransactions.toLocaleString('id-ID')}
                    </td>
                    <td className="py-3 px-3 text-right text-emerald-300">
                      {formatRp(report.totalIncoming)}
                    </td>
                    <td className="py-3 px-3 text-right text-rose-300">
                      {formatRp(report.totalOutgoing)}
                    </td>
                    <td className="py-3 px-3 text-right">
                      {report.surplusDeficit >= 0 ? '+' : ''}
                      {formatRp(report.surplusDeficit)}
                    </td>
                    <td className="py-3 px-4 text-right">100%</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {/* Tab 3: Mutasi Kas Tunai vs Bank */}
        {detailTab === 'cash_bank' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <th className="py-3 px-4 text-left font-bold">Bulan</th>
                  <th className="py-3 px-2.5 text-right font-bold">Tunai Masuk</th>
                  <th className="py-3 px-2.5 text-right font-bold">Tunai Keluar</th>
                  <th className="py-3 px-3 text-right font-bold bg-emerald-50/50 text-emerald-900">
                    Saldo Tunai
                  </th>
                  <th className="py-3 px-2.5 text-right font-bold">Bank Masuk</th>
                  <th className="py-3 px-2.5 text-right font-bold">Bank Keluar</th>
                  <th className="py-3 px-3 text-right font-bold bg-indigo-50/50 text-indigo-900">
                    Saldo Bank
                  </th>
                  <th className="py-3 px-4 text-right font-bold">Total Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                <tr className="bg-amber-50/60 font-bold text-slate-700">
                  <td className="py-2.5 px-4">Saldo Awal</td>
                  <td className="py-2.5 px-2.5 text-right">—</td>
                  <td className="py-2.5 px-2.5 text-right">—</td>
                  <td className="py-2.5 px-3 text-right bg-emerald-50/40 text-slate-900">
                    {formatRp(report.openingCashBalance)}
                  </td>
                  <td className="py-2.5 px-2.5 text-right">—</td>
                  <td className="py-2.5 px-2.5 text-right">—</td>
                  <td className="py-2.5 px-3 text-right bg-indigo-50/40 text-slate-900">
                    {formatRp(report.openingBankBalance)}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-900">
                    {formatRp(report.openingBalance)}
                  </td>
                </tr>
                {monthlyCashBankRows.map(row => (
                  <tr key={row.monthKey} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-bold text-slate-800">{row.shortLabel}</td>
                    <td className="py-2.5 px-2.5 text-right text-emerald-700">
                      {formatRp(row.cashIncoming)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right text-rose-700">
                      {formatRp(row.cashOutgoing)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold bg-emerald-50/30 text-slate-900">
                      {formatRp(row.closingCash)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right text-emerald-700">
                      {formatRp(row.bankIncoming)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right text-rose-700">
                      {formatRp(row.bankOutgoing)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold bg-indigo-50/30 text-slate-900">
                      {formatRp(row.closingBank)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-extrabold text-slate-900">
                      {formatRp(row.closingTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-900 text-white font-extrabold tabular-nums">
                  <td className="py-3 px-4">POSISI AKHIR</td>
                  <td className="py-3 px-2.5 text-right text-emerald-300">
                    {formatRp(report.cashIncoming)}
                  </td>
                  <td className="py-3 px-2.5 text-right text-rose-300">
                    {formatRp(report.cashOutgoing)}
                  </td>
                  <td className="py-3 px-3 text-right">{formatRp(report.closingCashBalance)}</td>
                  <td className="py-3 px-2.5 text-right text-emerald-300">
                    {formatRp(report.bankIncoming)}
                  </td>
                  <td className="py-3 px-2.5 text-right text-rose-300">
                    {formatRp(report.bankOutgoing)}
                  </td>
                  <td className="py-3 px-3 text-right">{formatRp(report.closingBankBalance)}</td>
                  <td className="py-3 px-4 text-right">{formatRp(report.closingBalance)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Preview Berita Acara Tutup Buku */}
      <div className="bg-slate-50 rounded-2xl border border-slate-200 p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
            Pratinjau Berita Acara &amp; Pengesahan Tutup Buku
          </h4>
          <button
            type="button"
            onClick={() => setShowSignatoryPanel(true)}
            className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
          >
            Ubah Penanda Tangan
          </button>
        </div>
        <p className="text-xs text-slate-600 italic leading-relaxed">
          {closingNotes.trim() ||
            `Berita Acara Tutup Buku: Pada tanggal ${formatDateLongId(closingDateYmd)}, buku kas tahunan (${report.periodLabel}) telah diperiksa dan ditutup dengan Saldo Akhir sebesar ${formatRp(report.closingBalance)} (Kas Tunai: ${formatRp(report.closingCashBalance)} + Kas Bank: ${formatRp(report.closingBankBalance)}).`}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-200/80 text-center text-xs">
          <div>
            <div className="text-slate-500">Mengetahui,</div>
            <div className="font-bold text-slate-800">Kepala Sekolah</div>
            <div className="mt-8 font-bold text-slate-900 underline underline-offset-4">
              {principalName.trim() || schoolIdentity?.principal || 'Kepala Sekolah'}
            </div>
          </div>
          {foundationName.trim() ? (
            <div>
              <div className="text-slate-500">Menyetujui,</div>
              <div className="font-bold text-slate-800">Pengurus Yayasan / Komite</div>
              <div className="mt-8 font-bold text-slate-900 underline underline-offset-4">
                {foundationName.trim()}
              </div>
            </div>
          ) : (
            <div className="hidden sm:block" />
          )}
          <div>
            <div className="text-slate-500">
              {closingPlace.trim() || 'Pandaan'}, {formatDateLongId(closingDateYmd)}
            </div>
            <div className="font-bold text-slate-800">
              {treasurerTitle.trim() || 'Bendahara Sekolah'}
            </div>
            <div className="mt-8 font-bold text-slate-900 underline underline-offset-4">
              {treasurerName.trim() || 'Bendahara Sekolah'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
