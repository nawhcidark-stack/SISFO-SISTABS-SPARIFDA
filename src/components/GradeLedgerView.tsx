import React, { useState, useMemo, useEffect } from 'react';
import {
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Search,
  Trophy,
  Users,
  BarChart3,
  AlertTriangle,
  Download,
  CheckCircle2,
  BookOpen,
  ArrowUpDown,
  Info
} from 'lucide-react';
import {
  Student,
  HomeroomTeacher,
  MerdekaAssessment,
  AttendanceLog,
  SchoolIdentity,
  CurriculumSubject
} from '../types';
import { RaporSemesterDataConfig } from '../utils/raporAkhirPrint';
import {
  LedgerScoreMode,
  LEDGER_MODE_LABELS,
  buildClassLedgerDataset,
  exportGradeLedgerToExcel,
  exportGradeLedgerToPdf
} from '../utils/gradeLedgerExport';
import { normClass } from './WakaKurikulumPanel';

interface GradeLedgerViewProps {
  role: 'waka' | 'homeroom';
  students: Student[];
  homerooms?: HomeroomTeacher[];
  merdekaAssessments: MerdekaAssessment[];
  curriculumSubjects?: Partial<CurriculumSubject>[];
  attendanceLogs?: AttendanceLog[];
  schoolIdentity?: SchoolIdentity;
  raporSemesterData?: RaporSemesterDataConfig | null;
  lockedClassName?: string;
  initialClassName?: string;
  semester: string;
  academicYear: string;
  academicYearOptions?: string[];
  onSemesterChange?: (sem: string) => void;
  onAcademicYearChange?: (year: string) => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

export const GradeLedgerView: React.FC<GradeLedgerViewProps> = ({
  role,
  students,
  homerooms = [],
  merdekaAssessments,
  curriculumSubjects,
  attendanceLogs = [],
  schoolIdentity,
  raporSemesterData: externalRaporData,
  lockedClassName,
  initialClassName,
  semester,
  academicYear,
  academicYearOptions,
  onSemesterChange,
  onAcademicYearChange,
  onRefresh,
  isRefreshing = false
}) => {
  const [internalRaporData, setInternalRaporData] = useState<RaporSemesterDataConfig | null>(
    externalRaporData || null
  );

  // Fetch rapor-data (for extracurriculars & principal settings) when not provided by parent
  useEffect(() => {
    if (externalRaporData) {
      setInternalRaporData(externalRaporData);
      return;
    }
    let mounted = true;
    fetch(`/api/curriculum/rapor-data?_t=${Date.now()}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (mounted && data) {
          setInternalRaporData({
            settings: data.settings || {},
            studentRecords: data.studentRecords || {},
            extracurricularMaster: data.extracurricularMaster || []
          } as RaporSemesterDataConfig);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [externalRaporData]);

  const effectiveRaporData = externalRaporData || internalRaporData;

  // Build available classes list
  const availableClasses = useMemo(() => {
    const map = new Map<string, string>();
    students.forEach(s => {
      if (s.status === 'alumni' || s.status === 'mutated' || s.status === 'dropped') return;
      if (!s.class) return;
      const key = normClass(s.class);
      if (key && !map.has(key)) map.set(key, s.class.trim());
    });
    homerooms.forEach(h => {
      if (!h.className) return;
      const key = normClass(h.className);
      if (key && !map.has(key)) map.set(key, h.className.trim());
    });
    return Array.from(map.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [students, homerooms]);

  const [selectedClass, setSelectedClass] = useState<string>(() => {
    if (lockedClassName) return lockedClassName;
    if (initialClassName && initialClassName !== 'all') return initialClassName;
    return availableClasses[0] || '';
  });

  useEffect(() => {
    if (lockedClassName) {
      setSelectedClass(lockedClassName);
      return;
    }
    if (initialClassName && initialClassName !== 'all') {
      setSelectedClass(initialClassName);
      return;
    }
    if (!selectedClass && availableClasses.length > 0) {
      setSelectedClass(availableClasses[0]);
    }
  }, [lockedClassName, initialClassName, availableClasses, selectedClass]);

  const [scoreMode, setScoreMode] = useState<LedgerScoreMode>('akhir');
  const [sortBy, setSortBy] = useState<'name' | 'rank' | 'nis'>('name');
  const [searchQuery, setSearchQuery] = useState('');
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingAllExcel, setIsExportingAllExcel] = useState(false);
  const [isExportingAllPdf, setIsExportingAllPdf] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setStatusNotice({ type, text });
    setTimeout(() => {
      setStatusNotice(prev => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const activeSemester = semester && semester !== 'all' ? semester : 'Ganjil';
  const activeAcademicYear =
    academicYear && academicYear !== 'all'
      ? academicYear
      : schoolIdentity?.activeAcademicYear || '2026/2027';

  const yearOptions = useMemo(() => {
    const set = new Set<string>(
      academicYearOptions && academicYearOptions.length > 0
        ? academicYearOptions
        : ['2026/2027', '2025/2026', '2024/2025']
    );
    if (activeAcademicYear) set.add(activeAcademicYear);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [academicYearOptions, activeAcademicYear]);

  // Compute current class ledger dataset
  const dataset = useMemo(() => {
    if (!selectedClass) return null;
    return buildClassLedgerDataset({
      className: selectedClass,
      students,
      homerooms,
      assessments: merdekaAssessments || [],
      curriculumSubjects,
      attendanceLogs,
      raporSemesterData: effectiveRaporData,
      semester: activeSemester,
      academicYear: activeAcademicYear,
      scoreMode,
      sortBy
    });
  }, [
    selectedClass,
    students,
    homerooms,
    merdekaAssessments,
    curriculumSubjects,
    attendanceLogs,
    effectiveRaporData,
    activeSemester,
    activeAcademicYear,
    scoreMode,
    sortBy
  ]);

  // Filtered rows by search query (display only — ranking & stats stay based on full class!)
  const displayedRows = useMemo(() => {
    if (!dataset) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return dataset.rows;
    return dataset.rows.filter(
      r =>
        r.name.toLowerCase().includes(q) ||
        r.nis.toLowerCase().includes(q)
    );
  }, [dataset, searchQuery]);

  const handleExportCurrentExcel = async () => {
    if (!dataset || dataset.rows.length === 0) {
      showNotice('error', 'Belum ada data siswa pada kelas ini untuk diekspor.');
      return;
    }
    try {
      setIsExportingExcel(true);
      await exportGradeLedgerToExcel([dataset], {
        schoolIdentity,
        raporSettings: effectiveRaporData?.settings
      });
      showNotice('success', `Leger Nilai Kelas ${dataset.className} berhasil diekspor ke Excel (.xlsx).`);
    } catch (err: any) {
      console.error('Export Excel Leger error:', err);
      showNotice('error', err?.message || 'Gagal mengekspor Leger Nilai ke Excel.');
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleExportCurrentPdf = () => {
    if (!dataset || dataset.rows.length === 0) {
      showNotice('error', 'Belum ada data siswa pada kelas ini untuk diekspor.');
      return;
    }
    try {
      setIsExportingPdf(true);
      exportGradeLedgerToPdf([dataset], {
        schoolIdentity,
        raporSettings: effectiveRaporData?.settings
      });
      showNotice('success', `Leger Nilai Kelas ${dataset.className} berhasil diunduh dalam format PDF Landscape F4.`);
    } catch (err: any) {
      console.error('Export PDF Leger error:', err);
      showNotice('error', err?.message || 'Gagal mengekspor Leger Nilai ke PDF.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const buildAllClassDatasets = () => {
    return availableClasses
      .map(cls =>
        buildClassLedgerDataset({
          className: cls,
          students,
          homerooms,
          assessments: merdekaAssessments || [],
          curriculumSubjects,
          attendanceLogs,
          raporSemesterData: effectiveRaporData,
          semester: activeSemester,
          academicYear: activeAcademicYear,
          scoreMode,
          sortBy
        })
      )
      .filter(ds => ds.rows.length > 0);
  };

  const handleExportAllClassesExcel = async () => {
    const allDs = buildAllClassDatasets();
    if (allDs.length === 0) {
      showNotice('error', 'Tidak ada data kelas yang dapat diekspor.');
      return;
    }
    try {
      setIsExportingAllExcel(true);
      await exportGradeLedgerToExcel(allDs, {
        schoolIdentity,
        raporSettings: effectiveRaporData?.settings
      });
      showNotice('success', `Berhasil mengekspor Leger Nilai ${allDs.length} kelas (Multi-Sheet Excel rapi).`);
    } catch (err: any) {
      console.error('Export All Excel Leger error:', err);
      showNotice('error', err?.message || 'Gagal mengekspor Excel semua kelas.');
    } finally {
      setIsExportingAllExcel(false);
    }
  };

  const handleExportAllClassesPdf = () => {
    const allDs = buildAllClassDatasets();
    if (allDs.length === 0) {
      showNotice('error', 'Tidak ada data kelas yang dapat diekspor.');
      return;
    }
    try {
      setIsExportingAllPdf(true);
      exportGradeLedgerToPdf(allDs, {
        schoolIdentity,
        raporSettings: effectiveRaporData?.settings
      });
      showNotice('success', `Berhasil mengunduh Leger Nilai ${allDs.length} kelas dalam 1 file PDF Landscape F4.`);
    } catch (err: any) {
      console.error('Export All PDF Leger error:', err);
      showNotice('error', err?.message || 'Gagal mengekspor PDF semua kelas.');
    } finally {
      setIsExportingAllPdf(false);
    }
  };

  return (
    <div className="space-y-5 text-left">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100">
                <BookOpen size={18} />
              </span>
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight flex items-center gap-2 flex-wrap">
                  <span>Leger Nilai Siswa</span>
                  {selectedClass && (
                    <span className="px-2.5 py-0.5 rounded-lg bg-indigo-600 text-white text-xs font-extrabold">
                      Kelas {selectedClass}
                    </span>
                  )}
                </h2>
                <p className="text-xs text-slate-500">
                  Rekapitulasi nilai seluruh mata pelajaran, jumlah, rata-rata, peringkat kelas, absensi (S/I/A), dan ekstrakurikuler siap cetak Excel &amp; PDF.
                </p>
              </div>
            </div>
          </div>

          {/* Export & Refresh Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={isRefreshing}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                title="Muat ulang data nilai terbaru dari database"
              >
                <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
                <span>Segarkan</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportCurrentExcel}
              disabled={isExportingExcel || !dataset || dataset.rows.length === 0}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-all shadow-xs"
            >
              <FileSpreadsheet size={14} />
              <span>{isExportingExcel ? 'Menyiapkan Excel...' : 'Export Excel Rapi'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCurrentPdf}
              disabled={isExportingPdf || !dataset || dataset.rows.length === 0}
              className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-all shadow-xs"
            >
              <FileText size={14} />
              <span>{isExportingPdf ? 'Menyiapkan PDF...' : 'Export PDF (F4)'}</span>
            </button>

            {role === 'waka' && availableClasses.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={handleExportAllClassesExcel}
                  disabled={isExportingAllExcel}
                  className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 disabled:opacity-50 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors"
                  title="Unduh 1 file Excel berisi semua kelas (1 sheet per kelas + sheet ringkasan)"
                >
                  <Download size={13} />
                  <span>{isExportingAllExcel ? 'Memproses...' : 'Semua Kelas (Excel)'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportAllClassesPdf}
                  disabled={isExportingAllPdf}
                  className="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 disabled:opacity-50 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors"
                  title="Unduh 1 file PDF berisi semua kelas (masing-masing kelas halaman terpisah)"
                >
                  <Download size={13} />
                  <span>{isExportingAllPdf ? 'Memproses...' : 'Semua Kelas (PDF)'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Status Toast */}
        {statusNotice && (
          <div
            className={`mt-4 px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
              statusNotice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {statusNotice.type === 'success' ? (
              <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle size={15} className="text-rose-600 shrink-0" />
            )}
            <span>{statusNotice.text}</span>
          </div>
        )}

        {/* Controls / Filter Strip */}
        <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Class Selector (Editable for Waka, Locked badge for Wali Kelas) */}
          <div>
            <label className="block text-[10px] font-black uppercase text-slate-500 tracking-wider mb-1">
              Kelas / Rombel
            </label>
            {lockedClassName ? (
              <div className="w-full px-3 py-2 bg-indigo-50 border border-indigo-200 rounded-xl text-xs font-extrabold text-indigo-800 flex items-center justify-between">
                <span>Kelas {lockedClassName}</span>
                <span className="text-[10px] font-bold text-indigo-600">Kelas Binaan</span>
              </div>
            ) : (
              <select
                value={selectedClass}
                onChange={e => setSelectedClass(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                {availableClasses.length === 0 ? (
                  <option value="">Belum ada kelas</option>
                ) : (
                  availableClasses.map(cls => (
                    <option key={cls} value={cls}>
                      Kelas {cls}
                    </option>
                  ))
                )}
              </select>
            )}
          </div>

          {/* Semester */}
          <div>
            <label className="block text-[10px] font-black uppercase text-slate-500 tracking-wider mb-1">
              Semester
            </label>
            {onSemesterChange ? (
              <select
                value={activeSemester}
                onChange={e => onSemesterChange(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="Ganjil">Semester Ganjil</option>
                <option value="Genap">Semester Genap</option>
              </select>
            ) : (
              <div className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700">
                Semester {activeSemester}
              </div>
            )}
          </div>

          {/* Tahun Ajaran */}
          <div>
            <label className="block text-[10px] font-black uppercase text-slate-500 tracking-wider mb-1">
              Tahun Pelajaran
            </label>
            {onAcademicYearChange ? (
              <select
                value={activeAcademicYear}
                onChange={e => onAcademicYearChange(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                {yearOptions.map(y => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            ) : (
              <div className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700">
                {activeAcademicYear}
              </div>
            )}
          </div>

          {/* Score Mode */}
          <div>
            <label className="block text-[10px] font-black uppercase text-slate-500 tracking-wider mb-1">
              Jenis Nilai Leger
            </label>
            <select
              value={scoreMode}
              onChange={e => setScoreMode(e.target.value as LedgerScoreMode)}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-indigo-500 cursor-pointer"
            >
              {(Object.keys(LEDGER_MODE_LABELS) as LedgerScoreMode[]).map(modeKey => (
                <option key={modeKey} value={modeKey}>
                  {LEDGER_MODE_LABELS[modeKey]}
                </option>
              ))}
            </select>
          </div>

          {/* Sort & Search */}
          <div>
            <label className="block text-[10px] font-black uppercase text-slate-500 tracking-wider mb-1">
              Urutkan Data
            </label>
            <div className="relative">
              <select
                value={sortBy}
                onChange={e => setSortBy(e.target.value as 'name' | 'rank' | 'nis')}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="name">Abjad Nama (A - Z)</option>
                <option value="rank">Peringkat Tertinggi (Rank 1..N)</option>
                <option value="nis">Nomor Induk Siswa (NIS)</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Summary Cards */}
      {dataset && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3 shadow-2xs">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Users size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase text-slate-500">Siswa / Terisi Nilai</div>
              <div className="text-base font-black text-slate-900">
                {dataset.classSummary.studentsWithGrades}{' '}
                <span className="text-xs font-semibold text-slate-400">
                  / {dataset.classSummary.totalStudents} Siswa
                </span>
              </div>
              <div className="text-[10px] text-slate-500 truncate">
                Wali: <strong className="text-slate-700">{dataset.homeroomTeacherName}</strong>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3 shadow-2xs">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <BarChart3 size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase text-slate-500">Rata-Rata Kelas</div>
              <div className="text-base font-black text-blue-700 font-mono">
                {dataset.classSummary.classAverage > 0
                  ? dataset.classSummary.classAverage.toFixed(2)
                  : '-'}
              </div>
              <div className="text-[10px] text-slate-500">
                Min: {dataset.classSummary.lowestAverage > 0 ? dataset.classSummary.lowestAverage.toFixed(1) : '-'} &bull; Max: {dataset.classSummary.highestAverage > 0 ? dataset.classSummary.highestAverage.toFixed(1) : '-'}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3 shadow-2xs">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <Trophy size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase text-slate-500">Peringkat 1 Kelas</div>
              <div className="text-xs font-extrabold text-slate-900 truncate" title={dataset.classSummary.topStudentName}>
                {dataset.classSummary.topStudentName}
              </div>
              <div className="text-[10px] font-bold text-amber-700 font-mono">
                {dataset.classSummary.topStudentAverage > 0
                  ? `Rata-rata ${dataset.classSummary.topStudentAverage.toFixed(2)}`
                  : 'Belum ada nilai'}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3 shadow-2xs">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <AlertTriangle size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase text-slate-500">Nilai &lt; KKTP</div>
              <div className="text-base font-black text-rose-700 font-mono">
                {dataset.classSummary.totalBelowKktpCells}
              </div>
              <div className="text-[10px] text-slate-500">
                Sel mapel di bawah standar KKTP
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Search + Legend Info Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70">
          <div className="relative flex-1 max-w-sm">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Cari nama siswa atau NIS..."
              className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[10.5px] font-semibold text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-rose-100 border border-rose-300 inline-block" />
              <span>Nilai &lt; KKTP</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-amber-100 border border-amber-300 inline-block" />
              <span>Peringkat 1–3</span>
            </span>
            <span className="inline-flex items-center gap-1 text-slate-500">
              <ArrowUpDown size={11} />
              <span>Arahkan kursor ke angka nilai untuk lihat detail TP/PTS/PAS</span>
            </span>
          </div>
        </div>

        {/* Main Matrix Table */}
        {!dataset || dataset.rows.length === 0 ? (
          <div className="p-10 text-center text-slate-500 text-xs">
            Belum ada siswa aktif pada kelas yang dipilih.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[68vh]">
            <table className="w-full border-collapse text-[11px] font-sans">
              <thead className="sticky top-0 z-20">
                <tr className="bg-slate-800 text-white">
                  <th
                    rowSpan={2}
                    className="sticky left-0 z-30 bg-slate-800 border border-slate-700 px-2 py-2 text-center font-extrabold w-9"
                  >
                    No
                  </th>
                  <th
                    rowSpan={2}
                    className="sticky left-9 z-30 bg-slate-800 border border-slate-700 px-2 py-2 text-center font-extrabold w-20"
                  >
                    NIS
                  </th>
                  <th
                    rowSpan={2}
                    className="sticky left-[116px] z-30 bg-slate-800 border border-slate-700 px-3 py-2 text-left font-extrabold min-w-[180px] shadow-[2px_0_4px_rgba(0,0,0,0.12)]"
                  >
                    Nama Peserta Didik
                  </th>
                  <th
                    rowSpan={2}
                    className="border border-slate-700 px-2 py-2 text-center font-extrabold w-10"
                  >
                    L/P
                  </th>
                  <th
                    colSpan={dataset.subjects.length}
                    className="border border-slate-700 px-2 py-1.5 text-center font-extrabold bg-indigo-900 uppercase tracking-wider text-[10px]"
                  >
                    Nilai Mata Pelajaran ({LEDGER_MODE_LABELS[scoreMode]})
                  </th>
                  <th
                    rowSpan={2}
                    className="border border-slate-700 px-2 py-2 text-center font-extrabold w-14 bg-slate-900"
                  >
                    Jml
                  </th>
                  <th
                    rowSpan={2}
                    className="border border-slate-700 px-2 py-2 text-center font-extrabold w-16 bg-blue-950"
                  >
                    Rata2
                  </th>
                  <th
                    rowSpan={2}
                    className="border border-slate-700 px-2 py-2 text-center font-extrabold w-12 bg-slate-900"
                  >
                    Rank
                  </th>
                  <th
                    colSpan={3}
                    className="border border-slate-700 px-2 py-1.5 text-center font-extrabold bg-teal-800 uppercase tracking-wider text-[10px]"
                  >
                    Absensi
                  </th>
                  <th
                    rowSpan={2}
                    className="border border-slate-700 px-3 py-2 text-left font-extrabold min-w-[145px]"
                  >
                    Ekstrakurikuler
                  </th>
                </tr>
                <tr className="bg-blue-700 text-white">
                  {dataset.subjects.map(subj => (
                    <th
                      key={subj.id}
                      title={`${subj.name} (KKTP: ${subj.kktp})`}
                      className="border border-blue-600 px-1.5 py-1.5 text-center font-bold min-w-[52px] cursor-help"
                    >
                      <div className="leading-tight text-[10px] font-black">{subj.code}</div>
                      <div className="text-[9px] text-blue-200 font-semibold">({subj.kktp})</div>
                    </th>
                  ))}
                  <th className="border border-teal-600 bg-teal-700 px-2 py-1 text-center font-bold w-8">S</th>
                  <th className="border border-teal-600 bg-teal-700 px-2 py-1 text-center font-bold w-8">I</th>
                  <th className="border border-teal-600 bg-teal-700 px-2 py-1 text-center font-bold w-8">A</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200">
                {displayedRows.map((row, idx) => {
                  const rowBg = idx % 2 === 1 ? 'bg-slate-50' : 'bg-white';
                  return (
                    <tr key={row.student.id} className={`${rowBg} hover:bg-indigo-50/40 transition-colors`}>
                      <td
                        className={`sticky left-0 z-10 ${rowBg} border border-slate-200 px-2 py-2 text-center font-mono text-slate-600`}
                      >
                        {idx + 1}
                      </td>
                      <td
                        className={`sticky left-9 z-10 ${rowBg} border border-slate-200 px-2 py-2 text-center font-mono text-[10.5px] text-slate-600`}
                      >
                        {row.nis}
                      </td>
                      <td
                        className={`sticky left-[116px] z-10 ${rowBg} border border-slate-200 px-3 py-2 font-bold text-slate-800 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.04)]`}
                      >
                        {row.name}
                      </td>
                      <td className="border border-slate-200 px-2 py-2 text-center font-semibold text-slate-600">
                        {row.gender}
                      </td>

                      {dataset.subjects.map(subj => {
                        const cell = row.scoresBySubject[subj.id];
                        const sc = cell?.score || 0;
                        const detailTooltip = cell
                          ? `${subj.name}\nRata TP: ${cell.avgTp || '-'} | Koku: ${cell.koku || '-'} | PTS: ${cell.pts || '-'} | PAS: ${cell.pas || '-'}\nNA PTS: ${cell.naPts || '-'} | NA Akhir: ${cell.naAkhir || '-'} (KKTP: ${subj.kktp})`
                          : subj.name;
                        return (
                          <td
                            key={subj.id}
                            title={detailTooltip}
                            className={`border border-slate-200 px-1.5 py-2 text-center font-mono ${
                              sc <= 0
                                ? 'text-slate-300'
                                : cell.isBelowKktp
                                ? 'bg-rose-100/90 text-rose-800 font-extrabold'
                                : 'text-slate-800 font-semibold'
                            }`}
                          >
                            {sc > 0 ? sc : '-'}
                          </td>
                        );
                      })}

                      <td className="border border-slate-200 px-2 py-2 text-center font-mono font-bold text-slate-800 bg-slate-50/80">
                        {row.totalScore > 0 ? row.totalScore : '-'}
                      </td>
                      <td className="border border-slate-200 px-2 py-2 text-center font-mono font-extrabold text-blue-800 bg-blue-50/70">
                        {row.averageScore > 0 ? row.averageScore.toFixed(2) : '-'}
                      </td>
                      <td className="border border-slate-200 px-2 py-2 text-center font-mono">
                        {row.rank ? (
                          <span
                            className={`inline-flex items-center justify-center min-w-[24px] px-1.5 py-0.5 rounded-md text-[10.5px] font-black ${
                              row.rank === 1
                                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                : row.rank === 2
                                ? 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                                : row.rank === 3
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : 'text-slate-700 font-bold'
                            }`}
                          >
                            {row.rank}
                          </span>
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>
                      <td className="border border-slate-200 px-2 py-2 text-center font-mono text-slate-700">
                        {row.attendance.Sakit}
                      </td>
                      <td className="border border-slate-200 px-2 py-2 text-center font-mono text-slate-700">
                        {row.attendance.Izin}
                      </td>
                      <td
                        className={`border border-slate-200 px-2 py-2 text-center font-mono ${
                          row.attendance.Alpa > 0 ? 'text-rose-700 font-extrabold bg-rose-50/70' : 'text-slate-700'
                        }`}
                      >
                        {row.attendance.Alpa}
                      </td>
                      <td className="border border-slate-200 px-2.5 py-2 text-left text-[10.5px] text-slate-600">
                        {row.extracurricularText}
                      </td>
                    </tr>
                  );
                })}
              </tbody>

              {/* Class Statistical Summary Footer */}
              <tfoot className="font-bold text-[10.5px]">
                <tr className="bg-emerald-50/90 text-emerald-950">
                  <td
                    colSpan={4}
                    className="sticky left-0 z-10 bg-emerald-50 border border-slate-300 px-3 py-2 text-right uppercase tracking-wide"
                  >
                    Nilai Tertinggi
                  </td>
                  {dataset.subjects.map(subj => {
                    const st = dataset.subjectStats[subj.id];
                    return (
                      <td key={subj.id} className="border border-slate-300 px-1.5 py-2 text-center font-mono">
                        {st && st.max > 0 ? st.max : '-'}
                      </td>
                    );
                  })}
                  <td className="border border-slate-300 px-2 py-2 text-center">-</td>
                  <td className="border border-slate-300 px-2 py-2 text-center font-mono text-emerald-800">
                    {dataset.classSummary.highestAverage > 0
                      ? dataset.classSummary.highestAverage.toFixed(2)
                      : '-'}
                  </td>
                  <td colSpan={5} className="border border-slate-300 px-2 py-2" />
                </tr>

                <tr className="bg-rose-50/80 text-rose-950">
                  <td
                    colSpan={4}
                    className="sticky left-0 z-10 bg-rose-50 border border-slate-300 px-3 py-2 text-right uppercase tracking-wide"
                  >
                    Nilai Terendah
                  </td>
                  {dataset.subjects.map(subj => {
                    const st = dataset.subjectStats[subj.id];
                    return (
                      <td key={subj.id} className="border border-slate-300 px-1.5 py-2 text-center font-mono">
                        {st && st.min > 0 ? st.min : '-'}
                      </td>
                    );
                  })}
                  <td className="border border-slate-300 px-2 py-2 text-center">-</td>
                  <td className="border border-slate-300 px-2 py-2 text-center font-mono text-rose-800">
                    {dataset.classSummary.lowestAverage > 0
                      ? dataset.classSummary.lowestAverage.toFixed(2)
                      : '-'}
                  </td>
                  <td colSpan={5} className="border border-slate-300 px-2 py-2" />
                </tr>

                <tr className="bg-blue-50/90 text-blue-950">
                  <td
                    colSpan={4}
                    className="sticky left-0 z-10 bg-blue-50 border border-slate-300 px-3 py-2 text-right uppercase tracking-wide"
                  >
                    Rata-Rata Kelas
                  </td>
                  {dataset.subjects.map(subj => {
                    const st = dataset.subjectStats[subj.id];
                    return (
                      <td key={subj.id} className="border border-slate-300 px-1.5 py-2 text-center font-mono">
                        {st && st.average > 0 ? st.average.toFixed(1) : '-'}
                      </td>
                    );
                  })}
                  <td className="border border-slate-300 px-2 py-2 text-center">-</td>
                  <td className="border border-slate-300 px-2 py-2 text-center font-mono text-blue-800">
                    {dataset.classSummary.classAverage > 0
                      ? dataset.classSummary.classAverage.toFixed(2)
                      : '-'}
                  </td>
                  <td colSpan={5} className="border border-slate-300 px-2 py-2" />
                </tr>

                <tr className="bg-slate-100 text-slate-800">
                  <td
                    colSpan={4}
                    className="sticky left-0 z-10 bg-slate-100 border border-slate-300 px-3 py-2 text-right uppercase tracking-wide"
                  >
                    Ketuntasan (≥ KKTP)
                  </td>
                  {dataset.subjects.map(subj => {
                    const st = dataset.subjectStats[subj.id];
                    return (
                      <td
                        key={subj.id}
                        title={
                          st && st.filledCount > 0
                            ? `${st.passedCount} dari ${st.filledCount} siswa tuntas (≥ ${subj.kktp})`
                            : 'Belum ada nilai'
                        }
                        className="border border-slate-300 px-1.5 py-2 text-center font-mono"
                      >
                        {st && st.filledCount > 0 ? `${st.passRate}%` : '-'}
                      </td>
                    );
                  })}
                  <td colSpan={7} className="border border-slate-300 px-2 py-2" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Subject Code Legend Footer */}
        {dataset && dataset.subjects.length > 0 && (
          <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col gap-2">
            <div className="flex items-center gap-1.5 text-[10.5px] font-extrabold text-slate-700 uppercase tracking-wide">
              <Info size={13} className="text-indigo-600" />
              <span>Keterangan Kode Mata Pelajaran &amp; KKTP</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {dataset.subjects.map(subj => (
                <span
                  key={subj.id}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-200 text-[10.5px] text-slate-700"
                >
                  <strong className="text-indigo-700 font-mono">{subj.code}</strong>
                  <span>=</span>
                  <span>{subj.name}</span>
                  <span className="text-slate-400">(KKTP {subj.kktp})</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default GradeLedgerView;
