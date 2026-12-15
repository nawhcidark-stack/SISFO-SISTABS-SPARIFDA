import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Student,
  HomeroomTeacher,
  MerdekaAssessment,
  AttendanceLog,
  SchoolIdentity,
  CurriculumSubject
} from '../types';
import {
  normalizeSubject,
  isSameSubject,
  normClass,
  DEFAULT_REPORT_SUBJECTS
} from '../components/WakaKurikulumPanel';
import {
  RaporSemesterDataConfig,
  getDisplayedExtracurricularRows
} from './raporAkhirPrint';

export type LedgerScoreMode = 'akhir' | 'pts' | 'rata_tp' | 'pas';

export interface LedgerSubjectColumn {
  id: string;
  code: string;
  name: string;
  shortLabel: string;
  category: string;
  kktp: number;
  orderNum: number;
}

export interface LedgerSubjectCell {
  subjectId: string;
  score: number;
  kktp: number;
  isBelowKktp: boolean;
  avgTp: number;
  koku: number;
  pts: number;
  pas: number;
  naPts: number;
  naAkhir: number;
}

export interface LedgerStudentRow {
  student: Student;
  nis: string;
  name: string;
  gender: string;
  scoresBySubject: Record<string, LedgerSubjectCell>;
  kokurikulerScore: number;
  filledCount: number;
  belowKktpCount: number;
  totalScore: number;
  averageScore: number;
  rank: number | null;
  attendance: { Sakit: number; Izin: number; Alpa: number };
  extracurricularText: string;
}

export interface LedgerSubjectStat {
  subjectId: string;
  code: string;
  kktp: number;
  filledCount: number;
  max: number;
  min: number;
  average: number;
  passedCount: number;
  passRate: number;
}

export interface ClassLedgerDataset {
  className: string;
  homeroomTeacherName: string;
  homeroomTeacherNip?: string;
  semester: string;
  academicYear: string;
  scoreMode: LedgerScoreMode;
  subjects: LedgerSubjectColumn[];
  rows: LedgerStudentRow[];
  subjectStats: Record<string, LedgerSubjectStat>;
  classSummary: {
    totalStudents: number;
    studentsWithGrades: number;
    highestAverage: number;
    lowestAverage: number;
    classAverage: number;
    totalBelowKktpCells: number;
    topStudentName: string;
    topStudentAverage: number;
  };
}

export const LEDGER_MODE_LABELS: Record<LedgerScoreMode, string> = {
  akhir: 'Nilai Akhir Rapor (NA)',
  pts: 'Nilai Tengah Semester (PTS/ASTS)',
  rata_tp: 'Rata-Rata Formatif (TP)',
  pas: 'Nilai Sumatif Akhir Semester (PAS/SAS)'
};

export const LEDGER_MODE_SHORT: Record<LedgerScoreMode, string> = {
  akhir: 'NILAI AKHIR RAPOR',
  pts: 'NILAI TENGAH SEMESTER (PTS)',
  rata_tp: 'RATA-RATA FORMATIF (TP)',
  pas: 'NILAI PAS / SAS'
};

export function deriveShortSubjectCode(subj: { code?: string; name: string }): string {
  const existing = (subj.code || '').trim().toUpperCase();
  if (existing && existing.length <= 7) return existing;

  const norm = normalizeSubject(subj.name).toLowerCase();
  if (norm.includes('agama islam')) return 'PAI';
  if (norm.includes('pancasila')) return 'PPKN';
  if (norm.includes('indonesia')) return 'B.IND';
  if (norm.includes('matematika')) return 'MTK';
  if (norm.includes('pengetahuan alam') || norm === 'ipa') return 'IPA';
  if (norm.includes('pengetahuan sosial') || norm === 'ips') return 'IPS';
  if (norm.includes('inggris')) return 'B.ING';
  if (norm.includes('jasmani') || norm.includes('olahraga')) return 'PJOK';
  if (norm.includes('informatika')) return 'INFO';
  if (norm.includes('seni')) return 'SENI';
  if (norm.includes('daerah') || norm.includes('jawa')) return 'B.JWA';
  if (norm.includes('baca tulis') || norm.includes('qur')) return 'BTQ';
  if (norm.includes('prakarya')) return 'PKRY';
  if (norm.includes('aswaja') || norm.includes('nu')) return 'ASWJ';
  if (norm.includes('arab')) return 'B.ARB';

  const words = subj.name.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].substring(0, 5).toUpperCase();
  return words.map(w => w[0]).join('').substring(0, 6).toUpperCase();
}

export function buildCanonicalLedgerSubjects(
  curriculumSubjects?: Partial<CurriculumSubject>[]
): LedgerSubjectColumn[] {
  const source =
    curriculumSubjects && curriculumSubjects.length > 0
      ? curriculumSubjects
      : DEFAULT_REPORT_SUBJECTS;

  const seen = new Set<string>();
  const list: LedgerSubjectColumn[] = [];

  [...source]
    .sort((a, b) => (Number(a.orderNum) || 99) - (Number(b.orderNum) || 99))
    .forEach((cs, idx) => {
      const name = String(cs.name || '').trim();
      if (!name) return;
      const normKey = normalizeSubject(name).toLowerCase();
      if (normKey === 'kokurikuler' || normKey.includes('bimbingan konseling')) return;
      if (seen.has(normKey)) return;
      seen.add(normKey);

      const code = deriveShortSubjectCode({ code: cs.code, name });
      list.push({
        id: String(cs.id || `subj-${idx + 1}-${code.toLowerCase()}`),
        code,
        name,
        shortLabel: code,
        category: String(cs.category || 'Muatan Nasional'),
        kktp: Number(cs.kktp) > 0 ? Number(cs.kktp) : 75,
        orderNum: Number(cs.orderNum) || idx + 1
      });
    });

  return list;
}

function resolveGenderShort(student: Student): string {
  const raw = String((student as any).gender || (student as any).jenisKelamin || '').trim().toUpperCase();
  if (!raw) return '-';
  if (raw === 'L' || raw.startsWith('LAKI') || raw === 'M' || raw === 'MALE') return 'L';
  if (raw === 'P' || raw.startsWith('PEREMPUAN') || raw === 'F' || raw === 'FEMALE') return 'P';
  return raw.substring(0, 1);
}

function resolveScoreFromAssessment(
  a: MerdekaAssessment | undefined,
  mode: LedgerScoreMode
): {
  score: number;
  avgTp: number;
  koku: number;
  pts: number;
  pas: number;
  naPts: number;
  naAkhir: number;
} {
  if (!a) {
    return { score: 0, avgTp: 0, koku: 0, pts: 0, pas: 0, naPts: 0, naAkhir: 0 };
  }
  const avgTp = a.nilaiRataTp !== undefined && a.nilaiRataTp !== null ? Number(a.nilaiRataTp) || 0 : 0;
  const koku = a.nilaiKokurikuler !== undefined && a.nilaiKokurikuler !== null ? Number(a.nilaiKokurikuler) || 0 : 0;
  const pts = a.nilaiPts !== undefined && a.nilaiPts !== null ? Number(a.nilaiPts) || 0 : 0;
  const pas = a.nilaiPas !== undefined && a.nilaiPas !== null ? Number(a.nilaiPas) || 0 : 0;

  let naPts = 0;
  if (avgTp > 0 && pts > 0) {
    naPts = Math.round(avgTp * 0.8 + pts * 0.2);
  } else if (avgTp > 0 && pts === 0) {
    naPts = Math.round(avgTp);
  } else if (pts > 0 && avgTp === 0) {
    naPts = Math.round(pts);
  } else if (a.nilaiAkhirMapel && Number(a.nilaiAkhirMapel) > 0) {
    naPts = Math.round(Number(a.nilaiAkhirMapel));
  }

  let naAkhir = 0;
  if (a.nilaiAkhirMapel !== undefined && a.nilaiAkhirMapel !== null && Number(a.nilaiAkhirMapel) > 0) {
    naAkhir = Math.round(Number(a.nilaiAkhirMapel));
  } else if (a.nilaiRapor !== undefined && a.nilaiRapor !== null && Number(a.nilaiRapor) > 0) {
    naAkhir = Math.round(Number(a.nilaiRapor));
  } else if (avgTp > 0 || koku > 0 || pts > 0 || pas > 0) {
    naAkhir = Math.round((avgTp * 3 + koku + pts + pas) / 6);
  }

  let score = 0;
  if (mode === 'akhir') score = naAkhir;
  else if (mode === 'pts') score = naPts;
  else if (mode === 'rata_tp') score = Math.round(avgTp);
  else if (mode === 'pas') score = Math.round(pas);

  return { score, avgTp: Math.round(avgTp), koku: Math.round(koku), pts: Math.round(pts), pas: Math.round(pas), naPts, naAkhir };
}

export function buildClassLedgerDataset(params: {
  className: string;
  students: Student[];
  homerooms?: HomeroomTeacher[];
  assessments: MerdekaAssessment[];
  curriculumSubjects?: Partial<CurriculumSubject>[];
  attendanceLogs?: AttendanceLog[];
  raporSemesterData?: RaporSemesterDataConfig | null;
  semester: string;
  academicYear: string;
  scoreMode: LedgerScoreMode;
  sortBy?: 'name' | 'rank' | 'nis';
}): ClassLedgerDataset {
  const {
    className,
    students,
    homerooms = [],
    assessments,
    curriculumSubjects,
    attendanceLogs = [],
    raporSemesterData,
    semester,
    academicYear,
    scoreMode,
    sortBy = 'name'
  } = params;

  const targetNormClass = normClass(className);
  const subjects = buildCanonicalLedgerSubjects(curriculumSubjects);

  // Filter students in this class (active non-alumni)
  const classStudents = students
    .filter(s => {
      if (s.status === 'alumni' || s.status === 'mutated' || s.status === 'dropped') return false;
      return normClass(s.class) === targetNormClass;
    })
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'id'));

  // Find homeroom teacher for this class
  const matchedHomeroom = homerooms.find(h => normClass(h.className) === targetNormClass);

  // Filter assessments by semester & academic year
  const semLower = (semester || '').trim().toLowerCase();
  const yearLower = (academicYear || '').trim().toLowerCase();
  const periodAssessments = assessments.filter(a => {
    const matchSem = !semLower || semLower === 'all' || (a.semester || '').trim().toLowerCase() === semLower;
    const matchYear = !yearLower || yearLower === 'all' || (a.academicYear || '').trim().toLowerCase() === yearLower;
    return matchSem && matchYear;
  });

  // Pre-index assessments per student (by id, nis, normalized name)
  const assByKey = new Map<string, MerdekaAssessment[]>();
  const pushAss = (key: string, item: MerdekaAssessment) => {
    if (!key) return;
    let arr = assByKey.get(key);
    if (!arr) {
      arr = [];
      assByKey.set(key, arr);
    }
    arr.push(item);
  };
  periodAssessments.forEach(a => {
    if (a.studentId) pushAss(a.studentId, a);
    if (a.studentName) pushAss(`name:${a.studentName.trim().toLowerCase()}`, a);
  });

  // Pre-index attendance logs for this semester
  const attMap = new Map<string, { Sakit: number; Izin: number; Alpa: number }>();
  const incAtt = (key: string, field: 'Sakit' | 'Izin' | 'Alpa') => {
    if (!key) return;
    let rec = attMap.get(key);
    if (!rec) {
      rec = { Sakit: 0, Izin: 0, Alpa: 0 };
      attMap.set(key, rec);
    }
    rec[field]++;
  };

  attendanceLogs.forEach(l => {
    const d = l.date ? new Date(l.date) : null;
    if (semLower && semLower !== 'all' && d && !isNaN(d.getTime())) {
      const m = d.getMonth() + 1;
      const logSem = m >= 7 && m <= 12 ? 'ganjil' : 'genap';
      if (logSem !== semLower) return;
    }
    const st = (l.status || '').trim();
    const stLower = st.toLowerCase();
    let field: 'Sakit' | 'Izin' | 'Alpa' | null = null;
    if (st === 'Sakit' || st === 'S') field = 'Sakit';
    else if (st === 'Izin' || st === 'I') field = 'Izin';
    else if (st === 'Alpa' || st === 'A' || stLower === 'tanpa keterangan') field = 'Alpa';
    if (!field) return;

    if (l.studentId) incAtt(l.studentId, field);
    if ((l as any).studentName) incAtt(`name:${String((l as any).studentName).trim().toLowerCase()}`, field);
  });

  // Build rows
  const rows: LedgerStudentRow[] = classStudents.map(st => {
    const seenIds = new Set<string>();
    const studentAssessments: MerdekaAssessment[] = [];
    [
      assByKey.get(st.id),
      st.nis && st.nis !== st.id ? assByKey.get(st.nis) : undefined,
      st.name ? assByKey.get(`name:${st.name.trim().toLowerCase()}`) : undefined
    ].forEach(arr => {
      if (!arr) return;
      arr.forEach(a => {
        if (!seenIds.has(a.id)) {
          seenIds.add(a.id);
          studentAssessments.push(a);
        }
      });
    });

    const scoresBySubject: Record<string, LedgerSubjectCell> = {};
    let totalScore = 0;
    let filledCount = 0;
    let belowKktpCount = 0;
    let kokurikulerScore = 0;

    // Look for dedicated Kokurikuler assessment or any non-zero nilaiKokurikuler
    const kokuAss = studentAssessments.find(
      a => normalizeSubject(a.subject) === 'Kokurikuler' && Number(a.nilaiKokurikuler || 0) > 0
    );
    if (kokuAss) {
      kokurikulerScore = Math.round(Number(kokuAss.nilaiKokurikuler || 0));
    }

    subjects.forEach(subj => {
      const matched = studentAssessments.find(
        m => isSameSubject(m.subject, subj.name) || isSameSubject(m.subject, subj.code)
      );
      const calc = resolveScoreFromAssessment(matched, scoreMode);
      if (kokurikulerScore === 0 && calc.koku > 0) {
        kokurikulerScore = calc.koku;
      }
      const isBelowKktp = calc.score > 0 && calc.score < subj.kktp;
      if (calc.score > 0) {
        totalScore += calc.score;
        filledCount++;
        if (isBelowKktp) belowKktpCount++;
      }
      scoresBySubject[subj.id] = {
        subjectId: subj.id,
        score: calc.score,
        kktp: subj.kktp,
        isBelowKktp,
        avgTp: calc.avgTp,
        koku: calc.koku,
        pts: calc.pts,
        pas: calc.pas,
        naPts: calc.naPts,
        naAkhir: calc.naAkhir
      };
    });

    const averageScore = filledCount > 0 ? Number((totalScore / filledCount).toFixed(2)) : 0;

    const att =
      attMap.get(st.id) ||
      (st.nis ? attMap.get(st.nis) : undefined) ||
      (st.name ? attMap.get(`name:${st.name.trim().toLowerCase()}`) : undefined) ||
      { Sakit: 0, Izin: 0, Alpa: 0 };

    // Extracurricular from raporSemesterData
    let extracurricularText = '-';
    if (raporSemesterData && raporSemesterData.studentRecords) {
      const scopedKey = `${st.id}__${semester}__${academicYear}`;
      const rec =
        raporSemesterData.studentRecords[scopedKey] ||
        raporSemesterData.studentRecords[st.id];
      const eksRows = getDisplayedExtracurricularRows(
        rec,
        raporSemesterData.extracurricularMaster || []
      ).filter(e => e.name && e.name !== '-');
      if (eksRows.length > 0) {
        extracurricularText = eksRows
          .map(e => `${e.name}${e.predicate && e.predicate !== '-' ? ` (${e.predicate})` : ''}`)
          .join(', ');
      }
    }

    return {
      student: st,
      nis: st.nis || '-',
      name: st.name || '-',
      gender: resolveGenderShort(st),
      scoresBySubject,
      kokurikulerScore,
      filledCount,
      belowKktpCount,
      totalScore,
      averageScore,
      rank: null,
      attendance: att,
      extracurricularText
    };
  });

  // Assign standard competition ranking (1, 2, 2, 4) based on totalScore then averageScore
  const rankedCandidates = [...rows]
    .filter(r => r.totalScore > 0)
    .sort((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      if (b.averageScore !== a.averageScore) return b.averageScore - a.averageScore;
      return a.name.localeCompare(b.name, 'id');
    });

  let lastKey = '';
  let lastRank = 0;
  rankedCandidates.forEach((r, idx) => {
    const key = `${r.totalScore}_${r.averageScore}`;
    const assigned = key === lastKey ? lastRank : idx + 1;
    r.rank = assigned;
    lastKey = key;
    lastRank = assigned;
  });

  // Apply requested display sort
  if (sortBy === 'rank') {
    rows.sort((a, b) => {
      const ra = a.rank ?? 9999;
      const rb = b.rank ?? 9999;
      if (ra !== rb) return ra - rb;
      return a.name.localeCompare(b.name, 'id');
    });
  } else if (sortBy === 'nis') {
    rows.sort((a, b) => a.nis.localeCompare(b.nis, undefined, { numeric: true }));
  } else {
    rows.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }

  // Subject column statistics
  const subjectStats: Record<string, LedgerSubjectStat> = {};
  let totalBelowKktpCells = 0;

  subjects.forEach(subj => {
    const validScores = rows
      .map(r => r.scoresBySubject[subj.id]?.score || 0)
      .filter(v => v > 0);
    const max = validScores.length > 0 ? Math.max(...validScores) : 0;
    const min = validScores.length > 0 ? Math.min(...validScores) : 0;
    const avg =
      validScores.length > 0
        ? Number((validScores.reduce((acc, v) => acc + v, 0) / validScores.length).toFixed(2))
        : 0;
    const passedCount = validScores.filter(v => v >= subj.kktp).length;
    const belowCount = validScores.length - passedCount;
    totalBelowKktpCells += belowCount;
    const passRate =
      validScores.length > 0 ? Math.round((passedCount / validScores.length) * 100) : 0;

    subjectStats[subj.id] = {
      subjectId: subj.id,
      code: subj.code,
      kktp: subj.kktp,
      filledCount: validScores.length,
      max,
      min,
      average: avg,
      passedCount,
      passRate
    };
  });

  const validAvgs = rows.filter(r => r.averageScore > 0).map(r => r.averageScore);
  const highestAverage = validAvgs.length > 0 ? Math.max(...validAvgs) : 0;
  const lowestAverage = validAvgs.length > 0 ? Math.min(...validAvgs) : 0;
  const classAverage =
    validAvgs.length > 0
      ? Number((validAvgs.reduce((acc, v) => acc + v, 0) / validAvgs.length).toFixed(2))
      : 0;
  const topStudent = rankedCandidates[0];

  return {
    className,
    homeroomTeacherName: matchedHomeroom?.name || '-',
    homeroomTeacherNip: (matchedHomeroom as any)?.nip || '',
    semester,
    academicYear,
    scoreMode,
    subjects,
    rows,
    subjectStats,
    classSummary: {
      totalStudents: rows.length,
      studentsWithGrades: validAvgs.length,
      highestAverage,
      lowestAverage,
      classAverage,
      totalBelowKktpCells,
      topStudentName: topStudent?.name || '-',
      topStudentAverage: topStudent?.averageScore || 0
    }
  };
}

function sanitizeSheetName(name: string): string {
  return name.replace(/[\\/*?:[\]]/g, '').trim().substring(0, 31) || 'Leger';
}

function formatDateIndonesian(date = new Date()): string {
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 200);
}

/**
 * Export Leger Nilai ke Excel (.xlsx) rapi dengan ExcelJS:
 * - Kop sekolah & metadata kelas
 * - Header grup 2 baris berborder rapi & warna navy profesional
 * - Highlight nilai < KKTP (merah lembut) & Peringkat 1-3 (hijau/emas)
 * - Baris ringkasan Tertinggi, Terendah, Rata-Rata, Tuntas, % Ketuntasan
 * - Keterangan kode mata pelajaran & blok tanda tangan Kepala Sekolah & Wali Kelas
 * - Mendukung 1 kelas atau banyak kelas sekaligus (multi-sheet + sheet Ringkasan)
 */
export async function exportGradeLedgerToExcel(
  datasets: ClassLedgerDataset[],
  options: {
    schoolIdentity?: SchoolIdentity;
    raporSettings?: RaporSemesterDataConfig['settings'];
    fileName?: string;
  } = {}
): Promise<void> {
  if (!datasets || datasets.length === 0) return;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = options.schoolIdentity?.name || "SMP Ma'arif NU Pandaan";
  workbook.created = new Date();

  const schoolName = (
    options.schoolIdentity?.name ||
    options.raporSettings?.schoolName ||
    "SMP MA'ARIF NU PANDAAN"
  ).toUpperCase();
  const schoolAddress =
    options.schoolIdentity?.address ||
    options.raporSettings?.schoolAddress ||
    'Pandaan, Pasuruan';
  const principalName =
    options.schoolIdentity?.principal ||
    options.raporSettings?.principalName ||
    'Kepala Sekolah';
  const place = options.raporSettings?.place || 'Pandaan';
  const todayStr = formatDateIndonesian();

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF94A3B8' } },
    left: { style: 'thin', color: { argb: 'FF94A3B8' } },
    bottom: { style: 'thin', color: { argb: 'FF94A3B8' } },
    right: { style: 'thin', color: { argb: 'FF94A3B8' } }
  };

  const darkBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF334155' } },
    left: { style: 'thin', color: { argb: 'FF334155' } },
    bottom: { style: 'thin', color: { argb: 'FF334155' } },
    right: { style: 'thin', color: { argb: 'FF334155' } }
  };

  // If multiple classes, add a clean executive overview sheet first
  if (datasets.length > 1) {
    const sumSheet = workbook.addWorksheet('Ringkasan Semua Kelas', {
      pageSetup: {
        paperSize: 9,
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0
      }
    });

    sumSheet.mergeCells('A1:I1');
    sumSheet.getCell('A1').value = `REKAPITULASI LEGER NILAI SEMUA KELAS — ${schoolName}`;
    sumSheet.getCell('A1').font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0F172A' } };
    sumSheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    sumSheet.getRow(1).height = 24;

    const first = datasets[0];
    sumSheet.mergeCells('A2:I2');
    sumSheet.getCell('A2').value = `${LEDGER_MODE_SHORT[first.scoreMode]} • Semester ${first.semester} • Tahun Pelajaran ${first.academicYear}`;
    sumSheet.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
    sumSheet.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };
    sumSheet.getRow(2).height = 18;

    const sumHeaderRow = sumSheet.getRow(4);
    const sumHeaders = [
      'NO',
      'KELAS',
      'WALI KELAS',
      'JUMLAH SISWA',
      'TERISI NILAI',
      'RATA-RATA KELAS',
      'NILAI TERTINGGI',
      'NILAI TERENDAH',
      'PERINGKAT 1 KELAS'
    ];
    sumHeaders.forEach((h, i) => {
      const c = sumHeaderRow.getCell(i + 1);
      c.value = h;
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      c.border = darkBorder;
    });
    sumHeaderRow.height = 26;

    datasets.forEach((ds, idx) => {
      const r = sumSheet.getRow(5 + idx);
      r.height = 20;
      const vals = [
        idx + 1,
        `Kelas ${ds.className}`,
        ds.homeroomTeacherName,
        ds.classSummary.totalStudents,
        ds.classSummary.studentsWithGrades,
        ds.classSummary.classAverage || '-',
        ds.classSummary.highestAverage || '-',
        ds.classSummary.lowestAverage || '-',
        ds.classSummary.topStudentName !== '-'
          ? `${ds.classSummary.topStudentName} (${ds.classSummary.topStudentAverage.toFixed(2)})`
          : '-'
      ];
      vals.forEach((v, cIdx) => {
        const cell = r.getCell(cIdx + 1);
        cell.value = v;
        cell.font = { name: 'Calibri', size: 10, bold: cIdx === 1 };
        cell.border = thinBorder;
        cell.alignment = {
          horizontal: cIdx === 2 || cIdx === 8 ? 'left' : 'center',
          vertical: 'middle'
        };
        if (idx % 2 === 1) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        }
        if ((cIdx === 5 || cIdx === 6 || cIdx === 7) && typeof v === 'number') {
          cell.numFmt = '0.00';
        }
      });
    });

    sumSheet.columns = [
      { width: 6 },
      { width: 13 },
      { width: 28 },
      { width: 14 },
      { width: 14 },
      { width: 16 },
      { width: 16 },
      { width: 16 },
      { width: 32 }
    ];
  }

  // Create one clean formatted worksheet per class
  datasets.forEach(ds => {
    const sheetName = sanitizeSheetName(`Kelas ${ds.className}`);
    const ws = workbook.addWorksheet(sheetName, {
      pageSetup: {
        paperSize: 9, // A4 / landscape fit to 1 page wide
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: {
          left: 0.35,
          right: 0.35,
          top: 0.45,
          bottom: 0.45,
          header: 0.2,
          footer: 0.2
        }
      }
    });

    const subjCount = ds.subjects.length;
    // Columns layout:
    // 1: NO, 2: NIS, 3: NAMA SISWA, 4: L/P
    // 5 .. 4 + subjCount: Subjects
    // 5 + subjCount: JUMLAH
    // 6 + subjCount: RATA-RATA
    // 7 + subjCount: RANK
    // 8 + subjCount: S, 9 + subjCount: I, 10 + subjCount: A
    // 11 + subjCount: EKSTRAKURIKULER
    const subjStartCol = 5;
    const subjEndCol = 4 + subjCount;
    const colJumlah = subjEndCol + 1;
    const colRata = subjEndCol + 2;
    const colRank = subjEndCol + 3;
    const colS = subjEndCol + 4;
    const colI = subjEndCol + 5;
    const colA = subjEndCol + 6;
    const colEkskul = subjEndCol + 7;
    const totalCols = colEkskul;

    // Row 1-3: School Kop Header
    ws.mergeCells(1, 1, 1, totalCols);
    const titleCell = ws.getCell(1, 1);
    titleCell.value = `LEGER ${LEDGER_MODE_SHORT[ds.scoreMode]}`;
    titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 24;

    ws.mergeCells(2, 1, 2, totalCols);
    const schoolCell = ws.getCell(2, 1);
    schoolCell.value = schoolName;
    schoolCell.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF1E3A8A' } };
    schoolCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(2).height = 20;

    ws.mergeCells(3, 1, 3, totalCols);
    const addrCell = ws.getCell(3, 1);
    addrCell.value = schoolAddress;
    addrCell.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FF475569' } };
    addrCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(3).height = 16;

    // Row 5-6: Metadata info bar
    ws.mergeCells(5, 1, 5, 4);
    ws.getCell(5, 1).value = `Kelas : ${ds.className}`;
    ws.getCell(5, 1).font = { name: 'Calibri', size: 10, bold: true };

    ws.mergeCells(5, 5, 5, Math.min(totalCols, 10));
    ws.getCell(5, 5).value = `Wali Kelas : ${ds.homeroomTeacherName}`;
    ws.getCell(5, 5).font = { name: 'Calibri', size: 10, bold: true };

    ws.mergeCells(5, Math.min(totalCols, 11), 5, totalCols);
    ws.getCell(5, Math.min(totalCols, 11)).value = `Semester : ${ds.semester} | Tahun Pelajaran : ${ds.academicYear}`;
    ws.getCell(5, Math.min(totalCols, 11)).font = { name: 'Calibri', size: 10, bold: true };
    ws.getCell(5, Math.min(totalCols, 11)).alignment = { horizontal: 'right' };
    ws.getRow(5).height = 18;

    // Table Headers (Rows 7 & 8)
    const headerRow1 = 7;
    const headerRow2 = 8;
    ws.getRow(headerRow1).height = 22;
    ws.getRow(headerRow2).height = 28;

    // Merge vertical headers for fixed columns
    const fixedHeaders: Array<{ col: number; label: string }> = [
      { col: 1, label: 'NO' },
      { col: 2, label: 'NIS' },
      { col: 3, label: 'NAMA PESERTA DIDIK' },
      { col: 4, label: 'L/P' },
      { col: colJumlah, label: 'JML' },
      { col: colRata, label: 'RATA-\nRATA' },
      { col: colRank, label: 'RANK' },
      { col: colEkskul, label: 'EKSTRAKURIKULER' }
    ];

    fixedHeaders.forEach(({ col, label }) => {
      ws.mergeCells(headerRow1, col, headerRow2, col);
      const cell = ws.getCell(headerRow1, col);
      cell.value = label;
      cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = darkBorder;
      ws.getCell(headerRow2, col).border = darkBorder;
    });

    // Subjects group header
    if (subjCount > 0) {
      ws.mergeCells(headerRow1, subjStartCol, headerRow1, subjEndCol);
      const subjGroupCell = ws.getCell(headerRow1, subjStartCol);
      subjGroupCell.value = 'NILAI MATA PELAJARAN (KODE & KKTP)';
      subjGroupCell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
      subjGroupCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
      subjGroupCell.alignment = { horizontal: 'center', vertical: 'middle' };

      ds.subjects.forEach((subj, i) => {
        const col = subjStartCol + i;
        ws.getCell(headerRow1, col).border = darkBorder;
        const c2 = ws.getCell(headerRow2, col);
        c2.value = `${subj.code}\n(${subj.kktp})`;
        c2.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FFFFFFFF' } };
        c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
        c2.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        c2.border = darkBorder;
      });
    }

    // Absensi group header
    ws.mergeCells(headerRow1, colS, headerRow1, colA);
    const absGroupCell = ws.getCell(headerRow1, colS);
    absGroupCell.value = 'ABSENSI';
    absGroupCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
    absGroupCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    absGroupCell.alignment = { horizontal: 'center', vertical: 'middle' };

    [
      { col: colS, label: 'S' },
      { col: colI, label: 'I' },
      { col: colA, label: 'A' }
    ].forEach(({ col, label }) => {
      ws.getCell(headerRow1, col).border = darkBorder;
      const c2 = ws.getCell(headerRow2, col);
      c2.value = label;
      c2.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
      c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D9488' } };
      c2.alignment = { horizontal: 'center', vertical: 'middle' };
      c2.border = darkBorder;
    });

    // Freeze panes below table header and right of student name
    ws.views = [{ state: 'frozen', xSplit: 3, ySplit: headerRow2 }];

    // Student Data Rows
    const dataStartRow = headerRow2 + 1;
    ds.rows.forEach((row, idx) => {
      const rIdx = dataStartRow + idx;
      const excelRow = ws.getRow(rIdx);
      excelRow.height = 19;
      const isEven = idx % 2 === 1;
      const baseFill: ExcelJS.Fill | undefined = isEven
        ? { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
        : undefined;

      const setCell = (
        col: number,
        val: any,
        align: 'left' | 'center' | 'right' = 'center',
        opts?: { bold?: boolean; color?: string; bgColor?: string; numFmt?: string; size?: number }
      ) => {
        const cell = excelRow.getCell(col);
        cell.value = val;
        cell.font = {
          name: 'Calibri',
          size: opts?.size || 9.5,
          bold: Boolean(opts?.bold),
          color: opts?.color ? { argb: opts.color } : { argb: 'FF0F172A' }
        };
        cell.alignment = { horizontal: align, vertical: 'middle', wrapText: col === colEkskul };
        cell.border = thinBorder;
        if (opts?.bgColor) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: opts.bgColor } };
        } else if (baseFill) {
          cell.fill = baseFill;
        }
        if (opts?.numFmt) cell.numFmt = opts.numFmt;
      };

      setCell(1, idx + 1, 'center');
      setCell(2, row.nis, 'center');
      setCell(3, row.name, 'left', { bold: true });
      setCell(4, row.gender, 'center');

      ds.subjects.forEach((subj, sIdx) => {
        const sc = row.scoresBySubject[subj.id];
        const col = subjStartCol + sIdx;
        if (!sc || sc.score <= 0) {
          setCell(col, '-', 'center', { color: 'FF94A3B8' });
        } else if (sc.isBelowKktp) {
          setCell(col, sc.score, 'center', {
            bold: true,
            color: 'FFB91C1C',
            bgColor: 'FFFEE2E2',
            numFmt: '0'
          });
        } else {
          setCell(col, sc.score, 'center', { numFmt: '0' });
        }
      });

      setCell(colJumlah, row.totalScore > 0 ? row.totalScore : '-', 'center', {
        bold: true,
        bgColor: isEven ? 'FFF1F5F9' : 'FFF8FAFC',
        numFmt: row.totalScore > 0 ? '0' : undefined
      });
      setCell(colRata, row.averageScore > 0 ? row.averageScore : '-', 'center', {
        bold: true,
        color: 'FF1E3A8A',
        bgColor: 'FFEFF6FF',
        numFmt: row.averageScore > 0 ? '0.00' : undefined
      });

      const rankBg =
        row.rank === 1
          ? 'FFFEF3C7'
          : row.rank === 2
          ? 'FFE0E7FF'
          : row.rank === 3
          ? 'FFDCFCE7'
          : undefined;
      const rankColor =
        row.rank === 1
          ? 'FFB45309'
          : row.rank === 2
          ? 'FF3730A3'
          : row.rank === 3
          ? 'FF15803D'
          : 'FF334155';
      setCell(colRank, row.rank ?? '-', 'center', {
        bold: Boolean(row.rank && row.rank <= 3),
        bgColor: rankBg,
        color: rankColor
      });

      setCell(colS, row.attendance.Sakit, 'center');
      setCell(colI, row.attendance.Izin, 'center');
      setCell(colA, row.attendance.Alpa, 'center', {
        bold: row.attendance.Alpa > 0,
        color: row.attendance.Alpa > 0 ? 'FFB91C1C' : 'FF0F172A'
      });
      setCell(colEkskul, row.extracurricularText, 'left', { size: 8.5 });
    });

    // Summary Footer Rows
    const summaryStartRow = dataStartRow + ds.rows.length;
    const summaryDefs: Array<{
      label: string;
      bg: string;
      getSubjVal: (stat: LedgerSubjectStat) => string | number;
      getAvgCol: () => string | number;
      numFmt?: string;
    }> = [
      {
        label: 'NILAI TERTINGGI',
        bg: 'FFECFDF5',
        getSubjVal: st => (st.max > 0 ? st.max : '-'),
        getAvgCol: () => (ds.classSummary.highestAverage > 0 ? ds.classSummary.highestAverage : '-'),
        numFmt: '0'
      },
      {
        label: 'NILAI TERENDAH',
        bg: 'FFFEF2F2',
        getSubjVal: st => (st.min > 0 ? st.min : '-'),
        getAvgCol: () => (ds.classSummary.lowestAverage > 0 ? ds.classSummary.lowestAverage : '-'),
        numFmt: '0'
      },
      {
        label: 'RATA-RATA KELAS',
        bg: 'FFEFF6FF',
        getSubjVal: st => (st.average > 0 ? st.average : '-'),
        getAvgCol: () => (ds.classSummary.classAverage > 0 ? ds.classSummary.classAverage : '-'),
        numFmt: '0.00'
      },
      {
        label: 'JUMLAH TUNTAS (≥ KKTP)',
        bg: 'FFF8FAFC',
        getSubjVal: st => (st.filledCount > 0 ? st.passedCount : '-'),
        getAvgCol: () => '-',
        numFmt: '0'
      },
      {
        label: 'KETUNTASAN (%)',
        bg: 'FFF1F5F9',
        getSubjVal: st => (st.filledCount > 0 ? `${st.passRate}%` : '-'),
        getAvgCol: () => '-'
      }
    ];

    summaryDefs.forEach((def, idx) => {
      const rIdx = summaryStartRow + idx;
      const r = ws.getRow(rIdx);
      r.height = 19;
      ws.mergeCells(rIdx, 1, rIdx, 4);
      const lblCell = ws.getCell(rIdx, 1);
      lblCell.value = def.label;
      lblCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF0F172A' } };
      lblCell.alignment = { horizontal: 'right', vertical: 'middle' };
      lblCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: def.bg } };
      for (let c = 1; c <= 4; c++) {
        ws.getCell(rIdx, c).border = darkBorder;
        ws.getCell(rIdx, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: def.bg } };
      }

      ds.subjects.forEach((subj, sIdx) => {
        const col = subjStartCol + sIdx;
        const stat = ds.subjectStats[subj.id];
        const val = stat ? def.getSubjVal(stat) : '-';
        const c = ws.getCell(rIdx, col);
        c.value = val;
        c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF0F172A' } };
        c.alignment = { horizontal: 'center', vertical: 'middle' };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: def.bg } };
        c.border = darkBorder;
        if (typeof val === 'number' && def.numFmt) c.numFmt = def.numFmt;
      });

      for (let col = colJumlah; col <= totalCols; col++) {
        const c = ws.getCell(rIdx, col);
        const val = col === colRata ? def.getAvgCol() : '';
        c.value = val;
        c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF1E3A8A' } };
        c.alignment = { horizontal: 'center', vertical: 'middle' };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: def.bg } };
        c.border = darkBorder;
        if (col === colRata && typeof val === 'number') c.numFmt = '0.00';
      }
    });

    // Legend row for subject codes
    const legendRowIdx = summaryStartRow + summaryDefs.length + 1;
    ws.mergeCells(legendRowIdx, 1, legendRowIdx, totalCols);
    const legendText =
      'Keterangan Kode Mapel: ' +
      ds.subjects.map(s => `${s.code} = ${s.name} (KKTP ${s.kktp})`).join('  |  ');
    const legendCell = ws.getCell(legendRowIdx, 1);
    legendCell.value = legendText;
    legendCell.font = { name: 'Calibri', size: 8.5, italic: true, color: { argb: 'FF475569' } };
    legendCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    ws.getRow(legendRowIdx).height = 26;

    // Signature block
    const sigStart = legendRowIdx + 2;
    const rightSigStartCol = Math.max(subjEndCol, totalCols - 4);

    ws.mergeCells(sigStart, 2, sigStart, 5);
    ws.getCell(sigStart, 2).value = 'Mengetahui,';
    ws.getCell(sigStart, 2).font = { name: 'Calibri', size: 10 };

    ws.mergeCells(sigStart, rightSigStartCol, sigStart, totalCols);
    ws.getCell(sigStart, rightSigStartCol).value = `${place}, ${todayStr}`;
    ws.getCell(sigStart, rightSigStartCol).font = { name: 'Calibri', size: 10 };

    ws.mergeCells(sigStart + 1, 2, sigStart + 1, 5);
    ws.getCell(sigStart + 1, 2).value = 'Kepala Sekolah';
    ws.getCell(sigStart + 1, 2).font = { name: 'Calibri', size: 10, bold: true };

    ws.mergeCells(sigStart + 1, rightSigStartCol, sigStart + 1, totalCols);
    ws.getCell(sigStart + 1, rightSigStartCol).value = `Wali Kelas ${ds.className}`;
    ws.getCell(sigStart + 1, rightSigStartCol).font = { name: 'Calibri', size: 10, bold: true };

    ws.mergeCells(sigStart + 5, 2, sigStart + 5, 5);
    ws.getCell(sigStart + 5, 2).value = principalName;
    ws.getCell(sigStart + 5, 2).font = { name: 'Calibri', size: 10, bold: true, underline: true };

    ws.mergeCells(sigStart + 5, rightSigStartCol, sigStart + 5, totalCols);
    ws.getCell(sigStart + 5, rightSigStartCol).value = ds.homeroomTeacherName;
    ws.getCell(sigStart + 5, rightSigStartCol).font = { name: 'Calibri', size: 10, bold: true, underline: true };

    // Set crisp column widths
    const colWidths: Array<{ width: number }> = [
      { width: 4.5 }, // NO
      { width: 11 }, // NIS
      { width: 28 }, // NAMA
      { width: 4.5 } // L/P
    ];
    ds.subjects.forEach(() => colWidths.push({ width: 6.5 }));
    colWidths.push(
      { width: 7.5 }, // JML
      { width: 8 }, // RATA-RATA
      { width: 6 }, // RANK
      { width: 4 }, // S
      { width: 4 }, // I
      { width: 4 }, // A
      { width: 24 } // EKSTRAKURIKULER
    );
    ws.columns = colWidths;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const first = datasets[0];
  const safeSem = (first.semester || 'Semester').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeYear = (first.academicYear || 'TA').replace(/[^a-zA-Z0-9_-]/g, '-');
  const scopeLabel = datasets.length === 1 ? `Kelas_${first.className.replace(/\s+/g, '')}` : 'Semua_Kelas';
  const defaultFileName = `Leger_Nilai_${scopeLabel}_${safeSem}_${safeYear}.xlsx`;
  triggerBlobDownload(blob, options.fileName || defaultFileName);
}

/**
 * Export Leger Nilai ke PDF (.pdf) Landscape F4 rapi siap cetak dengan jsPDF + autoTable.
 * Mendukung 1 kelas atau banyak kelas (setiap kelas mulai di halaman baru).
 */
export function exportGradeLedgerToPdf(
  datasets: ClassLedgerDataset[],
  options: {
    schoolIdentity?: SchoolIdentity;
    raporSettings?: RaporSemesterDataConfig['settings'];
    fileName?: string;
  } = {}
): void {
  if (!datasets || datasets.length === 0) return;

  // F4 Landscape (330mm x 215mm) — standar leger nilai sekolah Indonesia agar semua mapel terbaca lega
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [330, 215]
  });

  const schoolName = (
    options.schoolIdentity?.name ||
    options.raporSettings?.schoolName ||
    "SMP MA'ARIF NU PANDAAN"
  ).toUpperCase();
  const schoolAddress =
    options.schoolIdentity?.address ||
    options.raporSettings?.schoolAddress ||
    'Pandaan, Pasuruan';
  const principalName =
    options.schoolIdentity?.principal ||
    options.raporSettings?.principalName ||
    'Kepala Sekolah';
  const place = options.raporSettings?.place || 'Pandaan';
  const todayStr = formatDateIndonesian();

  datasets.forEach((ds, dsIdx) => {
    if (dsIdx > 0) {
      doc.addPage([330, 215], 'landscape');
    }

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const marginX = 10;

    // Kop Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`LEGER ${LEDGER_MODE_SHORT[ds.scoreMode]}`, pageWidth / 2, 12, { align: 'center' });

    doc.setFontSize(10.5);
    doc.setTextColor(30, 58, 138);
    doc.text(schoolName, pageWidth / 2, 17, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(schoolAddress, pageWidth / 2, 21, { align: 'center' });

    // Double separator rule
    doc.setDrawColor(30, 41, 59);
    doc.setLineWidth(0.6);
    doc.line(marginX, 23.5, pageWidth - marginX, 23.5);
    doc.setLineWidth(0.2);
    doc.line(marginX, 24.4, pageWidth - marginX, 24.4);

    // Metadata strip
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`Kelas: ${ds.className}`, marginX, 29);
    doc.text(`Wali Kelas: ${ds.homeroomTeacherName}`, marginX + 45, 29);
    doc.text(
      `Semester: ${ds.semester}   |   Tahun Pelajaran: ${ds.academicYear}`,
      pageWidth - marginX,
      29,
      { align: 'right' }
    );

    // Build table headers & body
    const headRow1: any[] = [
      { content: 'No', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'NIS', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'Nama Peserta Didik', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
      { content: 'L/P', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } }
    ];

    if (ds.subjects.length > 0) {
      headRow1.push({
        content: 'Nilai Mata Pelajaran (Kode / KKTP)',
        colSpan: ds.subjects.length,
        styles: { halign: 'center', fillColor: [30, 58, 138] }
      });
    }

    headRow1.push(
      { content: 'Jml', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'Rata2', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'Rank', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'Absensi', colSpan: 3, styles: { halign: 'center', fillColor: [15, 118, 110] } },
      { content: 'Ekstrakurikuler', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } }
    );

    const headRow2: any[] = [
      ...ds.subjects.map(s => ({
        content: `${s.code}\n(${s.kktp})`,
        styles: { halign: 'center', fillColor: [37, 99, 235], fontSize: 6.5 }
      })),
      { content: 'S', styles: { halign: 'center', fillColor: [13, 148, 136] } },
      { content: 'I', styles: { halign: 'center', fillColor: [13, 148, 136] } },
      { content: 'A', styles: { halign: 'center', fillColor: [13, 148, 136] } }
    ];

    const bodyRows: any[][] = ds.rows.map((row, idx) => {
      const cells: any[] = [
        idx + 1,
        row.nis,
        row.name,
        row.gender,
        ...ds.subjects.map(subj => {
          const sc = row.scoresBySubject[subj.id];
          if (!sc || sc.score <= 0) return { content: '-', styles: { textColor: [148, 163, 184] } };
          if (sc.isBelowKktp) {
            return {
              content: String(sc.score),
              styles: { fillColor: [254, 226, 226], textColor: [185, 28, 28], fontStyle: 'bold' }
            };
          }
          return String(sc.score);
        }),
        { content: row.totalScore > 0 ? String(row.totalScore) : '-', styles: { fontStyle: 'bold' } },
        {
          content: row.averageScore > 0 ? row.averageScore.toFixed(2) : '-',
          styles: { fontStyle: 'bold', textColor: [30, 58, 138], fillColor: [239, 246, 255] }
        },
        {
          content: row.rank ? String(row.rank) : '-',
          styles:
            row.rank === 1
              ? { fontStyle: 'bold', fillColor: [254, 243, 199], textColor: [180, 83, 9] }
              : row.rank === 2
              ? { fontStyle: 'bold', fillColor: [224, 231, 255], textColor: [55, 48, 163] }
              : row.rank === 3
              ? { fontStyle: 'bold', fillColor: [220, 252, 231], textColor: [21, 128, 61] }
              : {}
        },
        String(row.attendance.Sakit),
        String(row.attendance.Izin),
        {
          content: String(row.attendance.Alpa),
          styles: row.attendance.Alpa > 0 ? { textColor: [185, 28, 28], fontStyle: 'bold' } : {}
        },
        { content: row.extracurricularText, styles: { halign: 'left', fontSize: 6.5 } }
      ];
      return cells;
    });

    // Summary rows appended cleanly to body with distinct shading
    const buildSummaryPdfRow = (
      label: string,
      fillColor: [number, number, number],
      getVal: (st: LedgerSubjectStat) => string,
      avgVal: string
    ) => [
      { content: label, colSpan: 4, styles: { halign: 'right', fontStyle: 'bold', fillColor } },
      ...ds.subjects.map(s => {
        const st = ds.subjectStats[s.id];
        return { content: st ? getVal(st) : '-', styles: { fontStyle: 'bold', fillColor } };
      }),
      { content: '', styles: { fillColor } },
      { content: avgVal, styles: { fontStyle: 'bold', textColor: [30, 58, 138], fillColor } },
      { content: '', colSpan: 5, styles: { fillColor } }
    ];

    bodyRows.push(
      buildSummaryPdfRow(
        'Nilai Tertinggi',
        [236, 253, 245],
        st => (st.max > 0 ? String(st.max) : '-'),
        ds.classSummary.highestAverage > 0 ? ds.classSummary.highestAverage.toFixed(2) : '-'
      ),
      buildSummaryPdfRow(
        'Nilai Terendah',
        [254, 242, 242],
        st => (st.min > 0 ? String(st.min) : '-'),
        ds.classSummary.lowestAverage > 0 ? ds.classSummary.lowestAverage.toFixed(2) : '-'
      ),
      buildSummaryPdfRow(
        'Rata-Rata Kelas',
        [239, 246, 255],
        st => (st.average > 0 ? st.average.toFixed(1) : '-'),
        ds.classSummary.classAverage > 0 ? ds.classSummary.classAverage.toFixed(2) : '-'
      ),
      buildSummaryPdfRow(
        'Ketuntasan (≥ KKTP)',
        [241, 245, 249],
        st => (st.filledCount > 0 ? `${st.passRate}%` : '-'),
        '-'
      )
    );

    const subjColCount = ds.subjects.length;
    const colStyles: Record<number, any> = {
      0: { cellWidth: 7, halign: 'center' },
      1: { cellWidth: 16, halign: 'center' },
      2: { cellWidth: 44, halign: 'left' },
      3: { cellWidth: 7, halign: 'center' }
    };
    const colJmlIdx = 4 + subjColCount;
    colStyles[colJmlIdx] = { cellWidth: 11, halign: 'center' };
    colStyles[colJmlIdx + 1] = { cellWidth: 12, halign: 'center' };
    colStyles[colJmlIdx + 2] = { cellWidth: 9, halign: 'center' };
    colStyles[colJmlIdx + 3] = { cellWidth: 6, halign: 'center' };
    colStyles[colJmlIdx + 4] = { cellWidth: 6, halign: 'center' };
    colStyles[colJmlIdx + 5] = { cellWidth: 6, halign: 'center' };
    colStyles[colJmlIdx + 6] = { cellWidth: 28, halign: 'left' };

    autoTable(doc, {
      startY: 31.5,
      margin: { left: marginX, right: marginX, top: 12, bottom: 12 },
      head: [headRow1, headRow2],
      body: bodyRows,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.2,
        cellPadding: { top: 1.3, bottom: 1.3, left: 1.2, right: 1.2 },
        lineColor: [148, 163, 184],
        lineWidth: 0.15,
        textColor: [15, 23, 42],
        halign: 'center',
        valign: 'middle'
      },
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        lineColor: [51, 65, 85],
        lineWidth: 0.2
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252]
      },
      columnStyles: colStyles
    });

    let finalY = (doc as any).lastAutoTable?.finalY || 140;

    // Legend
    const legendStr =
      'Keterangan Kode Mapel: ' +
      ds.subjects.map(s => `${s.code} = ${s.name} (KKTP ${s.kktp})`).join(' | ');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.8);
    doc.setTextColor(71, 85, 105);
    const wrappedLegend = doc.splitTextToSize(legendStr, pageWidth - marginX * 2);
    const legendHeight = wrappedLegend.length * 3.2;

    if (finalY + legendHeight + 30 > pageHeight - 8) {
      doc.addPage([330, 215], 'landscape');
      finalY = 14;
    }

    doc.text(wrappedLegend, marginX, finalY + 4);
    const sigY = finalY + 4 + legendHeight + 4;

    // Signature block
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    const leftX = marginX + 20;
    const rightX = pageWidth - marginX - 75;

    doc.text('Mengetahui,', leftX, sigY);
    doc.text(`${place}, ${todayStr}`, rightX, sigY);

    doc.setFont('helvetica', 'bold');
    doc.text('Kepala Sekolah', leftX, sigY + 4.5);
    doc.text(`Wali Kelas ${ds.className}`, rightX, sigY + 4.5);

    doc.text(principalName, leftX, sigY + 21);
    doc.text(ds.homeroomTeacherName, rightX, sigY + 21);

    doc.setLineWidth(0.25);
    doc.line(leftX, sigY + 22, leftX + 48, sigY + 22);
    doc.line(rightX, sigY + 22, rightX + 48, sigY + 22);
  });

  const first = datasets[0];
  const safeSem = (first.semester || 'Semester').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeYear = (first.academicYear || 'TA').replace(/[^a-zA-Z0-9_-]/g, '-');
  const scopeLabel = datasets.length === 1 ? `Kelas_${first.className.replace(/\s+/g, '')}` : 'Semua_Kelas';
  doc.save(options.fileName || `Leger_Nilai_${scopeLabel}_${safeSem}_${safeYear}.pdf`);
}
