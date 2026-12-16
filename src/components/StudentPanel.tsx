import React, { useState, useEffect, useMemo } from 'react';
import { Student, SppBill, SavingsTransaction, SchoolIdentity, AttendanceLog, RealtimeNotification, TeachingJournal, StudentDevelopmentLog, StudentInfractionLog, StudentCounselingLog, isSppBillOverdue, MiscBill, ClassSchedule, HomeroomTeacher, SubjectTeacher, MerdekaAssessment } from '../types';
import { isSameSubject } from '../utils/subjectMatcher';
import { DEFAULT_REPORT_SUBJECTS, OFFICIAL_REPORT_ORDER } from './WakaKurikulumPanel';
import { RaporAkhirF4Preview } from './RaporAkhirF4Preview';
import {
  RaporSemesterDataConfig,
  RaporSubjectRow,
  buildCapaianTujuanPembelajaran,
  cleanSubjectDisplayName,
  printRaporAkhirSemesterF4,
  DEFAULT_FINAL_MARGIN_TOP_CM,
  DEFAULT_FINAL_MARGIN_BOTTOM_CM,
  DEFAULT_FINAL_MARGIN_LEFT_CM,
  DEFAULT_FINAL_MARGIN_RIGHT_CM,
  DEFAULT_MIDTERM_MARGIN_TOP_CM,
  DEFAULT_MIDTERM_MARGIN_BOTTOM_CM,
  DEFAULT_MIDTERM_MARGIN_LEFT_CM,
  DEFAULT_MIDTERM_MARGIN_RIGHT_CM
} from '../utils/raporAkhirPrint';
import { motion, AnimatePresence } from 'motion/react';
import { GraduationCap, Award, User, CreditCard, Wallet, Landmark, ArrowUpRight, ArrowDownLeft, Clock, RefreshCw, Send, CheckCircle2, ChevronRight, Check, Key, AlertCircle, Info, CalendarRange, Printer, Download, Home, History, Bell, BookOpen, ClipboardList, QrCode, Lock, LayoutGrid, Smartphone, Apple, Edit, X, XCircle, Banknote, ExternalLink, Calendar, ShoppingCart, ShieldAlert, Megaphone, LogOut, PanelLeftClose, PanelLeftOpen, Menu } from 'lucide-react';
import QRCode from 'qrcode';
import StudentPaymentCard from './StudentPaymentCard';
import ScheduleView from './ScheduleView';
import { SavingsPassbookModal } from './SavingsPassbookModal';
import { Pagination } from './Pagination';
import ReceiptFinancialFooter, { getStudentFinancialSummary } from './ReceiptFinancialFooter';
import { NotifTabCategory, CATEGORY_TABS, getNotificationCategory, filterNotificationsByCategory, getCategoryCounts } from '../utils/notificationUtils';
import { isNotificationForAccount } from '../utils/pwaPushNotifications';
import PushNotificationToggleBanner from './PushNotificationToggleBanner';
import { OnlineExamStudentPortal } from './OnlineExamStudentPortal';

// Component for rendering beautifully styled, local QR Codes without API dependency
function StudentQrCode({ text, size = 140 }: { text: string; size?: number }) {
  const [qrUrl, setQrUrl] = useState<string>('');

  useEffect(() => {
    let isMounted = true;
    QRCode.toDataURL(text, {
      margin: 1,
      width: size,
      color: {
        dark: '#0f172a', // slate-900
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (isMounted) setQrUrl(url);
      })
      .catch((err) => console.error('Error in scanning StudentQrCode:', err));

    return () => {
      isMounted = false;
    };
  }, [text, size]);

  if (!qrUrl) {
    return (
      <div 
        style={{ width: size, height: size }}
        className="bg-slate-50 border border-slate-100 rounded-xl flex items-center justify-center animate-pulse text-[8px] text-slate-400 font-extrabold"
      >
        QR...
      </div>
    );
  }

  return (
    <img
      src={qrUrl}
      alt="QR Code Siswa"
      style={{ width: size, height: size }}
      className="object-contain rounded-xl"
      referrerPolicy="no-referrer"
    />
  );
}

interface StudentPanelProps {
  students: Student[];
  currentStudent: Student | null;
  bills: SppBill[];
  transactions: SavingsTransaction[];
  isLoading: boolean;
  onSelectStudent: (id: string) => void;
  onPaySpp: (bill: SppBill) => void;
  onDepositSavings: (amount: number) => void;
  onWithdrawSavings: (amount: number, notes: string) => Promise<boolean>;
  onRefresh: () => void;
  onChangePassword?: (studentId: string, oldPassword?: string, newPassword?: string) => Promise<{ success: boolean; error?: string }>;
  isLoginLocked?: boolean;
  schoolIdentity?: SchoolIdentity;
  attendanceLogs?: AttendanceLog[];
  notifications?: RealtimeNotification[];
  onLogout?: () => void;
  midtransStatus?: {
    merchantId: string;
    clientKey: string;
    hasServerKey: boolean;
    isProduction: boolean;
    isDisabled?: boolean;
    adminFee?: number;
    systemMaintenanceFee?: number;
    chargeFeesToUser?: boolean;
  } | null;
  onUpdateStudent?: (id: string, data: any) => Promise<boolean>;
  miscBills?: MiscBill[];
  onPayMiscSnap?: (bill: MiscBill, installmentAmount?: number) => void;
  onPayCartSnap?: (billIds: string[]) => void;
  classSchedules?: ClassSchedule[];
  subjectTeachers?: SubjectTeacher[];
  homerooms?: HomeroomTeacher[];
  merdekaAssessments?: MerdekaAssessment[];
  globalAcademicYear?: string;
  onSelectAcademicYear?: (year: string) => void;
}

export default function StudentPanel({
  students,
  currentStudent,
  bills,
  transactions,
  isLoading,
  onSelectStudent,
  onPaySpp,
  onDepositSavings,
  onWithdrawSavings,
  onRefresh,
  onChangePassword,
  isLoginLocked = false,
  schoolIdentity,
  attendanceLogs = [],
  notifications = [],
  onLogout,
  midtransStatus,
  onUpdateStudent,
  miscBills = [],
  onPayMiscSnap,
  onPayCartSnap,
  classSchedules = [],
  subjectTeachers = [],
  homerooms = [],
  merdekaAssessments = [],
  globalAcademicYear,
  onSelectAcademicYear
}: StudentPanelProps) {
  // Track selected academic year at the very top to prevent TDZ ReferenceError in memos
  const [selectedAcademicYear, setSelectedAcademicYear] = useState<string>(
    globalAcademicYear || schoolIdentity?.activeAcademicYear || '2026/2027'
  );

  useEffect(() => {
    if (globalAcademicYear) {
      setSelectedAcademicYear(globalAcademicYear);
    }
  }, [globalAcademicYear]);

  const [activeTab, setActiveTab] = useState<'spp' | 'tabungan' | 'pembayaran_lain' | 'absensi' | 'jadwal' | 'kartu_qr' | 'jurnal_catatan' | 'buku_induk' | 'rapor' | 'ujian_online'>('spp');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [raporSubTab, setRaporSubTab] = useState<'tengah_semester' | 'akhir_semester'>('tengah_semester');
  const [reportReleaseConfig, setReportReleaseConfig] = useState<{
    midtermReleased?: boolean;
    finalReleased?: boolean;
    activeSemester?: string;
    activeAcademicYear?: string;
    midtermDate?: string;
    finalDate?: string;
  }>({
    midtermReleased: true,
    finalReleased: true,
    activeSemester: 'Ganjil',
    activeAcademicYear: '2026/2027'
  });
  const [isRefreshingRaporStatus, setIsRefreshingRaporStatus] = useState<boolean>(false);
  const [liveAssessments, setLiveAssessments] = useState<MerdekaAssessment[]>(merdekaAssessments);

  const fetchReportReleaseStatus = async () => {
    try {
      setIsRefreshingRaporStatus(true);
      const res = await fetch(`/api/curriculum/report-status?_t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        if (data && data.config) {
          setReportReleaseConfig({
            ...data.config,
            midtermReleased: Boolean(data.config.midtermReleased),
            finalReleased: Boolean(data.config.finalReleased)
          });
        }
      }
    } catch (err) {
      console.warn("Gagal memuat status rilis rapor di akun siswa:", err);
    } finally {
      setIsRefreshingRaporStatus(false);
    }
  };

  useEffect(() => {
    fetchReportReleaseStatus();
  }, []);

  useEffect(() => {
    if (merdekaAssessments && merdekaAssessments.length > 0) {
      setLiveAssessments(merdekaAssessments);
    }
  }, [merdekaAssessments]);
  const [printQrCard, setPrintQrCard] = useState<boolean>(false);
  const [showPassbookModal, setShowPassbookModal] = useState<boolean>(false);
  const [mobileTab, setMobileTab] = useState<'beranda' | 'log' | 'lonceng' | 'orang'>('beranda');
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [mobileNotifSearch, setMobileNotifSearch] = useState('');
  const [activeNotifCategory, setActiveNotifCategory] = useState<NotifTabCategory>('semua');
  const [mobileLogFilter, setMobileLogFilter] = useState<'all' | 'savings' | 'spp'>('all');

  const isNotificationForThisStudent = (n: RealtimeNotification, studentId?: string) => {
    const targetStudent =
      currentStudent && (!studentId || currentStudent.id === studentId)
        ? currentStudent
        : studentId
        ? students.find(s => s.id === studentId) || { id: studentId }
        : null;
    return isNotificationForAccount(n, 'student', targetStudent);
  };

  // Helpers for Rapor matching WakaKurikulumPanel exactly
  const normClass = (cls?: string) => (cls || '').replace(/[\s-]/g, '').toUpperCase();

  const formatIndonesianDate = (dateStr?: string): string => {
    if (!dateStr) return '';
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      const y = parts[0];
      const mIdx = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      return `${d} ${months[mIdx] || parts[1]} ${y}`;
    }
    return dateStr;
  };

  const [curriculumSubjectsList, setCurriculumSubjectsList] = useState<any[]>([]);
  const [tpLevelsList, setTpLevelsList] = useState<any[]>([]);
  const [sharedTpsList, setSharedTpsList] = useState<any[]>([]);
  const [raporSemesterData, setRaporSemesterData] = useState<RaporSemesterDataConfig>({
    settings: {
      place: 'Pandaan',
      midtermDate: new Date().toISOString().split('T')[0],
      finalDate: new Date().toISOString().split('T')[0],
      schoolName: schoolIdentity?.name || '',
      schoolAddress: schoolIdentity?.address || '',
      principalName: schoolIdentity?.principal || '',
      fase: 'D',
      showHomeroomNameInSig: true,
      midtermMarginTopCm: DEFAULT_MIDTERM_MARGIN_TOP_CM,
      midtermMarginBottomCm: DEFAULT_MIDTERM_MARGIN_BOTTOM_CM,
      midtermMarginLeftCm: DEFAULT_MIDTERM_MARGIN_LEFT_CM,
      midtermMarginRightCm: DEFAULT_MIDTERM_MARGIN_RIGHT_CM,
      finalMarginTopCm: DEFAULT_FINAL_MARGIN_TOP_CM,
      finalMarginBottomCm: DEFAULT_FINAL_MARGIN_BOTTOM_CM,
      finalMarginLeftCm: DEFAULT_FINAL_MARGIN_LEFT_CM,
      finalMarginRightCm: DEFAULT_FINAL_MARGIN_RIGHT_CM
    },
    studentRecords: {}
  });

  useEffect(() => {
    const ts = Date.now();
    fetch(`/api/curriculum/subjects?_t=${ts}`)
      .then(res => res.json())
      .then(data => {
        if (data && Array.isArray(data.subjects) && data.subjects.length > 0) {
          setCurriculumSubjectsList(data.subjects);
        }
      })
      .catch(() => {});

    fetch(`/api/curriculum/rapor-data?_t=${ts}`)
      .then(res => res.json())
      .then(data => {
        const payload = data?.data || data?.raporData;
        if (payload) {
          setRaporSemesterData(prev => ({
            settings: { ...prev.settings, ...(payload.settings || {}) },
            studentRecords: payload.studentRecords || {}
          }));
        }
      })
      .catch(() => {});

    fetch(`/api/curriculum/tp-levels?_t=${ts}`)
      .then(res => res.json())
      .then(data => {
        if (data && Array.isArray(data.tpDescriptions)) {
          setTpLevelsList(data.tpDescriptions);
        }
      })
      .catch(() => {});

    fetch(`/api/curriculum/shared-tps?_t=${ts}`)
      .then(res => res.json())
      .then(data => {
        const list = data?.tps || data?.sharedTps;
        if (Array.isArray(list)) {
          setSharedTpsList(list);
        }
      })
      .catch(() => {});
  }, []);

  // Catatan wali kelas tersimpan langsung di MySQL (tanpa localStorage)
  const studentNote = useMemo(() => {
    if (!currentStudent) return '';
    const rec = raporSemesterData.studentRecords?.[currentStudent.id];
    return rec?.note || '';
  }, [currentStudent, raporSemesterData]);

  // Tanggal Rapor Tersinkron dari MySQL
  const raporDateStr = useMemo(() => {
    if (raporSubTab === 'akhir_semester') {
      const d = raporSemesterData.settings?.finalDate || reportReleaseConfig.finalDate;
      if (d) return formatIndonesianDate(d);
    } else {
      const d = raporSemesterData.settings?.midtermDate || reportReleaseConfig.midtermDate;
      if (d) return formatIndonesianDate(d);
    }
    return new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  }, [reportReleaseConfig, raporSubTab, raporSemesterData]);

  const studentHomeroom = useMemo(() => {
    if (!currentStudent || !currentStudent.class) return null;
    return homerooms.find(h => h.className && normClass(h.className) === normClass(currentStudent.class)) || null;
  }, [homerooms, currentStudent]);

  const homeroomTeacherName = studentHomeroom?.name || 'Wali Kelas';

  // Memoized Rapor calculations for logged in student (Exact sync with WakaKurikulumPanel)
  const studentAssessmentsForRapor = useMemo<RaporSubjectRow[]>(() => {
    if (!currentStudent) return [];
    const activeSem = reportReleaseConfig.activeSemester || 'Ganjil';
    const activeYear = selectedAcademicYear || reportReleaseConfig.activeAcademicYear || schoolIdentity?.activeAcademicYear || '2026/2027';

    const matched = liveAssessments.filter(a =>
      (a.studentId === currentStudent.id || a.studentId === currentStudent.nis || (a.studentName && a.studentName.trim().toLowerCase() === currentStudent.name.trim().toLowerCase())) &&
      (!activeSem || activeSem === 'all' || a.semester === activeSem) &&
      (!activeYear || activeYear === 'all' || a.academicYear === activeYear)
    );

    // Tampilkan mata pelajaran murni sesuai yang ada di Master Data Mapel Waka Kurikulum
    const baseSubjects = [...(curriculumSubjectsList || [])];
    baseSubjects.sort((a, b) => (Number(a.orderNum) || 99) - (Number(b.orderNum) || 99));

    const studentRecord = raporSemesterData.studentRecords?.[currentStudent.id];

    const reportRows: RaporSubjectRow[] = baseSubjects.map((cs, index) => {
      const a = matched.find(m => isSameSubject(m.subject, cs.name) || isSameSubject(m.subject, cs.code));
      const kktp = cs.kktp || (a ? (a as any).kktp : 75) || 75;
      const avgTp = a && a.nilaiRataTp !== undefined && a.nilaiRataTp !== null ? Number(a.nilaiRataTp) : 0;
      const koku = a && a.nilaiKokurikuler !== undefined && a.nilaiKokurikuler !== null ? Number(a.nilaiKokurikuler) : 0;
      const pts = a && a.nilaiPts !== undefined && a.nilaiPts !== null ? Number(a.nilaiPts) : 0;
      const pas = a && a.nilaiPas !== undefined && a.nilaiPas !== null ? Number(a.nilaiPas) : 0;

      // Rumus NA Rapor Tengah Semester tetap (tidak ada perubahan)
      let naPts = 0;
      if (avgTp > 0 && pts > 0) {
        naPts = Math.round((avgTp * 0.8) + (pts * 0.2));
      } else if (avgTp > 0 && pts === 0) {
        naPts = Math.round(avgTp);
      } else if (pts > 0 && avgTp === 0) {
        naPts = Math.round(pts);
      } else if (a && a.nilaiAkhirMapel && Number(a.nilaiAkhirMapel) > 0) {
        naPts = Number(a.nilaiAkhirMapel);
      }

      // Rumus NA Rapor Akhir Semester tetap (tidak ada perubahan)
      let naAkhir = 0;
      if (a && a.nilaiAkhirMapel && Number(a.nilaiAkhirMapel) > 0) {
        naAkhir = Number(a.nilaiAkhirMapel);
      } else if (avgTp > 0 || koku > 0 || pts > 0 || pas > 0) {
        naAkhir = Math.round(((avgTp * 3) + koku + pts + pas) / 6);
      } else if (naPts > 0) {
        naAkhir = naPts;
      }

      let descPts = '';
      if (a && a.deskripsiCapaian && a.deskripsiCapaian.trim()) {
        descPts = a.deskripsiCapaian.trim();
      } else if (naPts >= 85) {
        descPts = `Menunjukkan pemahaman prima dalam seluruh materi dan tujuan pembelajaran tengah semester.`;
      } else if (naPts >= 75) {
        descPts = `Menunjukkan capaian kompetensi yang tuntas dan pemahaman materi tengah semester yang baik.`;
      } else if (naPts > 0) {
        descPts = `Perlu bimbingan dan pendampingan remedial pada capaian materi tengah semester.`;
      } else {
        descPts = `-`;
      }

      const clsUpper = (currentStudent.class || '').toUpperCase();
      const studentGrade = (clsUpper.includes('9') || clsUpper.includes('IX'))
        ? '9'
        : (clsUpper.includes('8') || clsUpper.includes('VIII'))
        ? '8'
        : '7';
      const allAssForSubj = liveAssessments.filter(m => isSameSubject(m.subject, cs.name) || isSameSubject(m.subject, cs.code));

      const capaianResult = buildCapaianTujuanPembelajaran({
        assessment: a,
        allAssessmentsForSubject: allAssForSubj,
        tpDescriptions: tpLevelsList,
        sharedTps: sharedTpsList,
        subjectName: cs.name,
        subjectCode: cs.code,
        gradeLevel: studentGrade,
        semester: activeSem,
        academicYear: activeYear,
        kktp,
        naAkhir: naAkhir > 0 ? naAkhir : naPts
      });

      const orderNo = index + 1;
      const isMulok =
        (cs.category || '').toLowerCase().includes('lokal') ||
        orderNo >= 11 ||
        isSameSubject(cs.name, 'Bahasa Daerah') ||
        isSameSubject(cs.name, "Baca Tulis Al Qur'an");

      return {
        id: a ? a.id : `subj-${cs.id || cs.code}-${currentStudent.id}`,
        orderNo,
        subject: cs.name,
        displayName: cleanSubjectDisplayName(cs.name, isMulok),
        code: cs.code || '',
        category: isMulok ? 'Muatan Lokal' : 'Wajib',
        kktp,
        avgTp,
        koku,
        pts,
        pas,
        naPts,
        naAkhir,
        descPts,
        descAkhir: capaianResult.descAkhir,
        descHighest: capaianResult.descHighest,
        descLowest: capaianResult.descLowest,
        desc: raporSubTab === 'akhir_semester' ? capaianResult.descAkhir : descPts,
        highestTpText: capaianResult.highestTpText,
        highestTpScore: capaianResult.highestTpScore,
        lowestTpText: capaianResult.lowestTpText,
        lowestTpScore: capaianResult.lowestTpScore,
        hasAssessment: !!a
      } as RaporSubjectRow & { desc: string };
    });

    return reportRows;
  }, [currentStudent, liveAssessments, reportReleaseConfig, curriculumSubjectsList, raporSemesterData, tpLevelsList, sharedTpsList, raporSubTab, selectedAcademicYear, schoolIdentity]);

  // Total dan Rata-rata Nilai Rapor
  const { totalScore, avgScore } = useMemo(() => {
    let tot = 0;
    let count = 0;
    studentAssessmentsForRapor.forEach(s => {
      const val = raporSubTab === 'akhir_semester' ? (s.naAkhir > 0 ? s.naAkhir : s.naPts) : s.naPts;
      if (val > 0) {
        tot += val;
        count++;
      }
    });
    return {
      totalScore: tot,
      avgScore: count > 0 ? Math.round(tot / count) : 0
    };
  }, [studentAssessmentsForRapor, raporSubTab]);

  const studentRaporAttendance = useMemo(() => {
    const att = { Sakit: 0, Izin: 0, Alpa: 0, Terlambat: 0 };
    if (!attendanceLogs || attendanceLogs.length === 0 || !currentStudent) return att;

    const activeSem = reportReleaseConfig.activeSemester;
    attendanceLogs.forEach(l => {
      const match = (l.studentId && (l.studentId === currentStudent.id || l.studentId === currentStudent.nis)) ||
                    ((l as any).studentName && (l as any).studentName.trim().toLowerCase() === currentStudent.name.trim().toLowerCase());
      if (match) {
        const d = l.date ? new Date(l.date) : null;
        let isCurrentSemester = true;
        if (activeSem && activeSem !== 'all' && d && !isNaN(d.getTime())) {
          const m = d.getMonth() + 1;
          const sem = (m >= 7 && m <= 12) ? 'Ganjil' : 'Genap';
          isCurrentSemester = (sem === activeSem);
        }

        if (isCurrentSemester) {
          const st = (l.status || '').trim();
          if (st === 'Sakit' || st === 'S') att.Sakit++;
          else if (st === 'Izin' || st === 'I') att.Izin++;
          else if (st === 'Alpa' || st === 'A' || st.toLowerCase() === 'tanpa keterangan') att.Alpa++;
          else if (st === 'Terlambat' || st === 'T') att.Terlambat++;
        }
      }
    });
    return att;
  }, [attendanceLogs, currentStudent, reportReleaseConfig]);

  // Fungsi Cetak Lembar Rapor Resmi (Tengah Semester A4 & Akhir Semester F4 2 Halaman)
  const handlePrintStudentReport = (reportType: 'tengah_semester' | 'akhir_semester' = raporSubTab) => {
    if (!currentStudent) return;
    const activeSem = reportReleaseConfig.activeSemester || 'Ganjil';
    const activeYear = selectedAcademicYear || reportReleaseConfig.activeAcademicYear || schoolIdentity?.activeAcademicYear || '2026/2027';

    if (reportType === 'akhir_semester') {
      printRaporAkhirSemesterF4({
        studentsToPrint: [currentStudent],
        getStudentSubjectRows: () => studentAssessmentsForRapor,
        getStudentAttendance: () => studentRaporAttendance,
        getStudentRaporRecord: (st) =>
          raporSemesterData.studentRecords?.[`${st.id}_${activeSem}_${activeYear}`] ||
          raporSemesterData.studentRecords?.[st.id] ||
          (st.nis ? raporSemesterData.studentRecords?.[st.nis] : undefined),
        getHomeroomTeacherName: () => homeroomTeacherName,
        raporSettings: raporSemesterData.settings,
        extracurricularMaster: raporSemesterData.extracurricularMaster || [],
        schoolIdentity,
        semester: activeSem,
        academicYear: activeYear,
        formattedDateStr: raporDateStr
      });
      return;
    }

    const printWin = window.open('', '_blank');
    if (!printWin) {
      alert("Gagal membuka jendela cetak. Pastikan pop-up diizinkan pada browser Anda.");
      return;
    }

    const city = raporSemesterData.settings?.place || "Pandaan";
    const principalName = raporSemesterData.settings?.principalName || schoolIdentity?.principal || "H. Achmad Fauzi, M.Pd";
    const isAkhir = false;

    const officialKopHtml = schoolIdentity?.letterhead
      ? `<div style="width: 100%; margin: 0 0 8px 0; padding: 0;">
           <img src="${schoolIdentity.letterhead}" style="width: 100%; height: auto; display: block; border: none; margin: 0; padding: 0;" alt="KOP Resmi Sekolah" />
         </div>`
      : `<div style="width: 100%; text-align: center; margin-bottom: 8px;">
           <div style="font-size: 10pt; font-weight: 700; letter-spacing: 0.5px;">LEMBAGA PENDIDIKAN MA'ARIF NU</div>
           <div style="font-size: 13.5pt; font-weight: 800; text-transform: uppercase; margin: 1px 0;">${schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}</div>
           <div style="font-size: 8pt; color: #222;">NPSN: ${schoolIdentity?.npsn || '20519280'} &bull; Status Akreditasi: ${schoolIdentity?.accreditation || 'A (Unggul)'}</div>
           <div style="font-size: 8pt; color: #222;">${schoolIdentity?.address || "Jl. Dr. Sutomo No. 1 Pandaan, Pasuruan"} &bull; Telp: ${schoolIdentity?.phone || "0343-631234"}</div>
         </div>`;

    const defaultNote = isAkhir
      ? "Ananda telah menuntaskan seluruh proses pembelajaran Kurikulum Merdeka pada semester ini dengan penuh dedikasi. Terus kembangkan potensi diri, pertahankan akhlak mulia dan prestasi pada semester berikutnya."
      : "";
    const noteText = studentNote || defaultNote;

    const subjectRowsHtml = studentAssessmentsForRapor.length === 0
      ? `<tr><td colspan="5" style="text-align: center; padding: 12px; border: 1px solid #000; font-style: italic; color: #555;">Belum ada data penilaian mata pelajaran untuk semester ini.</td></tr>`
      : isAkhir
        ? studentAssessmentsForRapor.map((s, idx) => `
            <tr>
              <td style="text-align: center; border: 1px solid #000; padding: 3.5px 3px; font-weight: 500; width: 6%;">${idx + 1}</td>
              <td style="border: 1px solid #000; padding: 3.5px 6px; font-weight: bold; width: 26%;">${s.subject}</td>
              <td style="text-align: center; border: 1px solid #000; padding: 3.5px 3px; font-weight: 600; width: 10%;">${s.kktp || 75}</td>
              <td style="text-align: center; border: 1px solid #000; padding: 3.5px 3px; font-weight: 800; background-color: #f8fafc; width: 12%;">${(s.naAkhir > 0 ? s.naAkhir : s.naPts) > 0 ? (s.naAkhir > 0 ? s.naAkhir : s.naPts) : '-'}</td>
              <td style="border: 1px solid #000; padding: 3.5px 6px; font-size: 7.2pt; line-height: 1.25; color: #334155; width: 46%;">${s.descAkhir || s.descPts}</td>
            </tr>
          `).join('')
        : studentAssessmentsForRapor.map((s, idx) => `
            <tr>
              <td style="text-align: center; border: 1px solid #000; padding: 3.5px 3px; font-weight: 500;">${idx + 1}</td>
              <td style="border: 1px solid #000; padding: 3.5px 6px; font-weight: bold;">${s.subject}</td>
              <td style="text-align: center; border: 1px solid #000; padding: 3.5px 3px; font-weight: 600; color: #1e293b;">${s.avgTp > 0 ? s.avgTp : '-'}</td>
              <td style="text-align: center; border: 1px solid #000; padding: 3.5px 3px; font-weight: 600; color: #3730a3;">${s.pts > 0 ? s.pts : '-'}</td>
              <td style="text-align: center; border: 1px solid #000; padding: 3.5px 3px; font-weight: 800; background-color: #f8fafc;">${s.naPts > 0 ? s.naPts : '-'}</td>
            </tr>
          `).join('');

    const tableHeaderHtml = isAkhir
      ? `<tr style="background-color: #f1f5f9; text-align: center; font-weight: bold;">
           <th style="border: 1px solid #000; padding: 4px 3px; width: 6%;">NO</th>
           <th style="border: 1px solid #000; padding: 4px 6px; text-align: left; width: 26%;">MATA PELAJARAN</th>
           <th style="border: 1px solid #000; padding: 4px 3px; width: 10%;">KKTP</th>
           <th style="border: 1px solid #000; padding: 4px 3px; width: 12%;">NILAI AKHIR</th>
           <th style="border: 1px solid #000; padding: 4px 6px; text-align: left; width: 46%;">CAPAIAN KOMPETENSI</th>
         </tr>`
      : `<tr style="background-color: #f1f5f9; text-align: center; font-weight: bold;">
           <th style="border: 1px solid #000; padding: 4px 3px; width: 6%;">NO</th>
           <th style="border: 1px solid #000; padding: 4px 6px; text-align: left;">MATA PELAJARAN</th>
           <th style="border: 1px solid #000; padding: 4px 3px; width: 16%;">HARIAN</th>
           <th style="border: 1px solid #000; padding: 4px 3px; width: 16%;">ASTS</th>
           <th style="border: 1px solid #000; padding: 4px 3px; width: 18%;">NILAI AKHIR</th>
         </tr>`;

    const titleDocHtml = isAkhir
      ? `<div style="text-align: center; margin-bottom: 7px;">
           <div style="font-size: 11pt; font-weight: 800; text-transform: uppercase; text-decoration: underline; letter-spacing: 0.5px;">LAPORAN HASIL BELAJAR AKHIR SEMESTER</div>
           <div style="font-size: 8.5pt; font-weight: 700; text-transform: uppercase; margin-top: 1px;">(SUMATIF AKHIR SEMESTER / SAS)</div>
         </div>`
      : `<div style="text-align: center; margin-bottom: 7px;">
           <div style="font-size: 11pt; font-weight: 800; text-transform: uppercase; text-decoration: underline; letter-spacing: 0.5px;">LAPORAN PENILAIAN HASIL BELAJAR TENGAH SEMESTER</div>
           <div style="font-size: 8.5pt; font-weight: 700; text-transform: uppercase; margin-top: 1px;">(RAPOR TENGAH SEMESTER)</div>
         </div>`;

    const footerRowHtml = isAkhir
      ? `<tr style="background-color: #f8fafc; font-weight: bold; text-align: center;">
           <td colspan="3" style="border: 1px solid #000; padding: 3.5px 6px; text-align: right;">RATA-RATA NILAI AKHIR</td>
           <td style="border: 1px solid #000; padding: 3.5px 3px; font-weight: bold;">${avgScore}</td>
           <td style="border: 1px solid #000; padding: 3.5px 6px; font-size: 7.5pt; font-style: italic; color: #555;">Tuntas Capaian Pembelajaran Fase D</td>
         </tr>`
      : `<tr style="background-color: #f8fafc; font-weight: bold; text-align: center;">
           <td colspan="4" style="border: 1px solid #000; padding: 3.5px 6px; text-align: right;">JUMLAH NILAI</td>
           <td style="border: 1px solid #000; padding: 3.5px 3px; font-weight: bold;">${totalScore}</td>
         </tr>
         <tr style="background-color: #f8fafc; font-weight: bold; text-align: center;">
           <td colspan="4" style="border: 1px solid #000; padding: 3.5px 6px; text-align: right;">RATA-RATA NILAI</td>
           <td style="border: 1px solid #000; padding: 3.5px 3px; font-weight: bold;">${avgScore}</td>
         </tr>`;

    const nameLen = (currentStudent.name || '').trim().length;
    let nameFontSize = '9pt';
    if (nameLen > 36) {
      nameFontSize = '7pt';
    } else if (nameLen > 28) {
      nameFontSize = '7.5pt';
    } else if (nameLen > 22) {
      nameFontSize = '8pt';
    }

    const principalSigHtml = schoolIdentity?.principalSignature
      ? `<img src="${schoolIdentity.principalSignature}" style="max-height: 40px; max-width: 115px; object-fit: contain; margin: 0 auto; display: block;" alt="TTD Kepala Sekolah" />`
      : `<div style="height: 40px;"></div>`;

    const pageHtml = `
      <div class="page-container">
        ${officialKopHtml}

        ${titleDocHtml}

        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 7px; font-size: 8.5pt; line-height: 1.35; width: 100%;">
          <table style="border-collapse: collapse; font-size: 8.5pt;">
            <tr>
              <td style="font-weight: 600; white-space: nowrap; padding-right: 8px;">Nama Murid</td>
              <td style="white-space: nowrap; line-height: 1.2;">: <span style="font-size: ${nameFontSize}; font-weight: 700; white-space: nowrap; display: inline-block; vertical-align: middle;">${currentStudent.name}</span></td>
            </tr>
            <tr>
              <td style="font-weight: 600; white-space: nowrap; padding-right: 8px;">NIS</td>
              <td style="white-space: nowrap;">: ${currentStudent.nis || "-"}</td>
            </tr>
            <tr>
              <td style="font-weight: 600; white-space: nowrap; padding-right: 8px;">Nama Sekolah</td>
              <td style="white-space: nowrap;">: ${schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}</td>
            </tr>
          </table>

          <table style="border-collapse: collapse; font-size: 8.5pt; margin-left: auto;">
            <tr>
              <td style="font-weight: 600; white-space: nowrap; padding-right: 8px;">Tahun Ajaran</td>
              <td style="white-space: nowrap; text-align: left;">: ${activeYear}</td>
            </tr>
            <tr>
              <td style="font-weight: 600; white-space: nowrap; padding-right: 8px;">Kelas / Fase</td>
              <td style="white-space: nowrap; text-align: left;">: ${currentStudent.class} / Fase D</td>
            </tr>
            <tr>
              <td style="font-weight: 600; white-space: nowrap; padding-right: 8px;">Semester</td>
              <td style="white-space: nowrap; text-align: left;">: ${activeSem}</td>
            </tr>
          </table>
        </div>

        <div style="margin-bottom: 3px; font-weight: 700; font-size: 8.5pt; text-transform: uppercase;">A. CAPAIAN HASIL BELAJAR ${isAkhir ? 'AKHIR SEMESTER' : 'TENGAH SEMESTER'}</div>
        <table style="width: 100%; border-collapse: collapse; font-size: 8pt; margin-bottom: 7px;">
          <thead>
            ${tableHeaderHtml}
          </thead>
          <tbody>
            ${subjectRowsHtml}
          </tbody>
          <tfoot>
            ${footerRowHtml}
          </tfoot>
        </table>

        <!-- ABSENSI SEBELUM CATATAN WALI KELAS -->
        <div style="display: grid; grid-template-columns: 220px 1fr; gap: 8px; margin-bottom: 7px; align-items: stretch;">
          <div>
            <div style="font-weight: 700; font-size: 8.5pt; text-transform: uppercase; margin-bottom: 2px;">B. REKAPITULASI KEHADIRAN</div>
            <table style="width: 100%; border-collapse: collapse; font-size: 7.5pt;">
              <tr>
                <td style="border: 1px solid #000; padding: 2.5px 5px; width: 65%;">Sakit (S)</td>
                <td style="border: 1px solid #000; padding: 2.5px 5px; text-align: center; font-weight: bold; width: 35%;">${studentRaporAttendance.Sakit} Hari</td>
              </tr>
              <tr>
                <td style="border: 1px solid #000; padding: 2.5px 5px;">Izin (I)</td>
                <td style="border: 1px solid #000; padding: 2.5px 5px; text-align: center; font-weight: bold; width: 35%;">${studentRaporAttendance.Izin} Hari</td>
              </tr>
              <tr>
                <td style="border: 1px solid #000; padding: 2.5px 5px;">Tanpa Keterangan (A)</td>
                <td style="border: 1px solid #000; padding: 2.5px 5px; text-align: center; font-weight: bold; width: 35%;">${studentRaporAttendance.Alpa} Hari</td>
              </tr>
              <tr style="background-color: #f8fafc; font-weight: bold;">
                <td style="border: 1px solid #000; padding: 2.5px 5px;">Jumlah Tidak Hadir</td>
                <td style="border: 1px solid #000; padding: 2.5px 5px; text-align: center;">${studentRaporAttendance.Sakit + studentRaporAttendance.Izin + studentRaporAttendance.Alpa} Hari</td>
              </tr>
            </table>
          </div>

          <div>
            <div style="font-weight: 700; font-size: 8.5pt; text-transform: uppercase; margin-bottom: 2px;">C. CATATAN WALI KELAS</div>
            <div style="border: 1px solid #000; padding: 5px 8px; font-size: 7.8pt; line-height: 1.35; font-style: italic; min-height: 48px; box-sizing: border-box; background-color: #fff;">
              ${noteText ? `"${noteText}"` : ''}
            </div>
          </div>
        </div>

        <!-- TANDA TANGAN (3 KOLOM) -->
        <table style="width: 100%; border-collapse: collapse; font-size: 8.5pt; margin-top: 4px; page-break-inside: avoid;">
          <tr>
            <td style="width: 33%; text-align: center; vertical-align: top;">
              Mengetahui,<br/>
              Orang Tua / Wali Murid
              <div style="height: 38px;"></div>
              ( .................................................. )
            </td>
            <td style="width: 34%; text-align: center; vertical-align: top;">
              ${city}, ${raporDateStr}<br/>
              Wali Kelas ${currentStudent.class}
              <div style="height: 38px;"></div>
              <u><strong>${homeroomTeacherName}</strong></u>
            </td>
            <td style="width: 33%; text-align: center; vertical-align: top;">
              Mengetahui,<br/>
              Kepala Sekolah
              <div style="height: 38px; display: flex; align-items: center; justify-content: center; position: relative;">
                ${principalSigHtml}
              </div>
              <u><strong>${principalName}</strong></u>
            </td>
          </tr>
        </table>
      </div>
    `;

    const docTitle = `${isAkhir ? 'Rapor Akhir Semester' : 'Rapor Tengah Semester'} - ${currentStudent.name}`;

    const midTopCm = Number.isFinite(Number(raporSemesterData.settings?.midtermMarginTopCm)) && Number(raporSemesterData.settings?.midtermMarginTopCm) >= 0
      ? Number(raporSemesterData.settings?.midtermMarginTopCm)
      : DEFAULT_MIDTERM_MARGIN_TOP_CM;
    const midBottomCm = Number.isFinite(Number(raporSemesterData.settings?.midtermMarginBottomCm)) && Number(raporSemesterData.settings?.midtermMarginBottomCm) >= 0
      ? Number(raporSemesterData.settings?.midtermMarginBottomCm)
      : DEFAULT_MIDTERM_MARGIN_BOTTOM_CM;
    const midLeftCm = Number.isFinite(Number(raporSemesterData.settings?.midtermMarginLeftCm)) && Number(raporSemesterData.settings?.midtermMarginLeftCm) >= 0
      ? Number(raporSemesterData.settings?.midtermMarginLeftCm)
      : DEFAULT_MIDTERM_MARGIN_LEFT_CM;
    const midRightCm = Number.isFinite(Number(raporSemesterData.settings?.midtermMarginRightCm)) && Number(raporSemesterData.settings?.midtermMarginRightCm) >= 0
      ? Number(raporSemesterData.settings?.midtermMarginRightCm)
      : DEFAULT_MIDTERM_MARGIN_RIGHT_CM;

    const midTopMm = Number((midTopCm * 10).toFixed(2));
    const midBottomMm = Number((midBottomCm * 10).toFixed(2));
    const midLeftMm = Number((midLeftCm * 10).toFixed(2));
    const midRightMm = Number((midRightCm * 10).toFixed(2));
    const midMaxHeightMm = Number(Math.max(150, 297 - midTopMm - midBottomMm).toFixed(2));

    printWin.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${docTitle}</title>
          <style>
            @page {
              size: A4 portrait;
              margin: ${midTopMm}mm ${midRightMm}mm ${midBottomMm}mm ${midLeftMm}mm;
            }
            * {
              box-sizing: border-box;
            }
            html, body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
              color: #000;
              margin: 0;
              padding: 0;
              background-color: #fff;
              font-size: 8.5pt;
              line-height: 1.3;
            }
            .page-container {
              box-sizing: border-box;
              padding: 0;
              margin: 0;
              width: 100%;
              max-height: ${midMaxHeightMm}mm;
              page-break-inside: avoid;
              break-inside: avoid;
              overflow: hidden;
            }
            table {
              border-collapse: collapse;
            }
            @media print {
              html, body {
                margin: 0;
                padding: 0;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
              }
              .page-container {
                page-break-inside: avoid;
                break-inside: avoid;
                max-height: ${midMaxHeightMm}mm;
                overflow: hidden;
              }
            }
          </style>
        </head>
        <body>
          ${pageHtml}
          <script>
            window.onload = function() {
              window.print();
            };
          </script>
        </body>
      </html>
    `);
    printWin.document.close();
  };

  // Shopping Cart State
  const [cartBillIds, setCartBillIds] = useState<string[]>([]);

  const handleToggleCart = (billId: string) => {
    // Check if toggling an SPP bill
    const targetSpp = bills.find(b => b.id === billId);
    if (targetSpp) {
      const MONTH_MAP: Record<string, number> = {
        "Januari": 0, "Februari": 1, "Maret": 2, "April": 3, "Mei": 4, "Juni": 5,
        "Juli": 6, "Agustus": 7, "September": 8, "Oktober": 9, "November": 10, "Desember": 11
      };
      const getAcademicScore = (m: string, y: number) => {
        const mIdx = MONTH_MAP[m] ?? 0;
        const aYear = mIdx >= 6 ? y : y - 1;
        const offset = mIdx >= 6 ? mIdx - 6 : mIdx + 6;
        return aYear * 12 + offset;
      };

      const targetScore = getAcademicScore(targetSpp.month, targetSpp.year);

      // If user is selecting (checking) this month:
      if (!cartBillIds.includes(billId)) {
        // Find any strictly prior unpaid/unwaived SPP bills not already in cart
        const priorUnpaid = bills.filter(b => {
          if (b.status === "paid" || b.status === "waived") return false;
          const bScore = getAcademicScore(b.month, b.year);
          return bScore < targetScore && !cartBillIds.includes(b.id);
        });

        if (priorUnpaid.length > 0) {
          // Auto-include all prior unpaid SPP bills so sequence is maintained
          const priorIds = priorUnpaid.map(b => b.id);
          setCartBillIds(prev => Array.from(new Set([...prev, ...priorIds, billId])));
          return;
        }
      } else {
        // If user is deselecting (unchecking) this month:
        // Also deselect any future SPP bills in cart that depend on this month
        const futureInCart = bills.filter(b => {
          const bScore = getAcademicScore(b.month, b.year);
          return bScore > targetScore && cartBillIds.includes(b.id);
        }).map(b => b.id);

        if (futureInCart.length > 0) {
          setCartBillIds(prev => prev.filter(id => id !== billId && !futureInCart.includes(id)));
          return;
        }
      }
    }

    setCartBillIds(prev =>
      prev.includes(billId) ? prev.filter(id => id !== billId) : [...prev, billId]
    );
  };

  const handleClearCart = () => {
    setCartBillIds([]);
  };

  // Manual Midtrans Verification states
  const [manualOrderId, setManualOrderId] = useState('');
  const [isManualVerifying, setIsManualVerifying] = useState(false);
  const [manualVerifyStatus, setManualVerifyStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const handleManualVerify = async () => {
    if (!manualOrderId.trim()) return;
    setIsManualVerifying(true);
    setManualVerifyStatus(null);
    try {
      const response = await fetch('/api/simulate-payment-success', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ orderId: manualOrderId.trim() }),
      });
      const data = await response.json();
      if (!response.ok || data.error) {
        setManualVerifyStatus({
          type: 'error',
          message: data.error || 'Gagal memverifikasi transaksi. Pastikan ID Transaksi/Order ID benar dan sudah berstatus lunas di Midtrans.',
        });
      } else {
        setManualVerifyStatus({
          type: 'success',
          message: data.message || 'Pembayaran berhasil disinkronkan! Tagihan ini sekarang tercatat LUNAS di sistem.',
        });
        setManualOrderId('');
        if (onRefresh) {
          onRefresh();
        }
      }
    } catch (err: any) {
      console.error('Error manual verifying payment:', err);
      setManualVerifyStatus({
        type: 'error',
        message: 'Terjadi kesalahan koneksi jaringan saat menghubungi server.',
      });
    } finally {
      setIsManualVerifying(false);
    }
  };

  // -------------------------------------------------------------
  // FITUR RETRY REKONSILIASI OTOMATIS MIDTRANS (3X PERCOBAAN PER SISWA)
  // -------------------------------------------------------------
  const pendingOrders = useMemo(() => {
    const list: { type: 'spp' | 'misc' | 'savings'; id: string; orderId: string; title: string; amount: number }[] = [];
    bills.filter(b => (b.status === 'pending' || b.status === 'unpaid') && b.orderId)
      .forEach(b => list.push({ type: 'spp', id: b.id, orderId: b.orderId!, title: `SPP ${b.month} ${b.year}`, amount: b.amount }));
    (miscBills || []).filter(m => m.status !== 'paid' && m.orderId)
      .forEach(m => list.push({ type: 'misc', id: m.id, orderId: m.orderId!, title: m.title, amount: m.amount }));
    transactions.filter(t => t.status === 'pending' && t.orderId)
      .forEach(t => list.push({ type: 'savings', id: t.id, orderId: t.orderId!, title: 'Setoran Tabungan', amount: t.amount }));
    return list;
  }, [bills, miscBills, transactions]);

  // Silent background status sync (event-driven: runs on mount & when returning from m-Banking/e-wallet ONLY if pending orders exist)
  const lastSilentReconcileAtRef = React.useRef<number>(0);
  useEffect(() => {
    if (!currentStudent || pendingOrders.length === 0) return;

    const triggerSilentVerify = () => {
      const now = Date.now();
      if (now - lastSilentReconcileAtRef.current < 20_000) return;
      lastSilentReconcileAtRef.current = now;

      fetch('/api/student/auto-reconcile-retry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: currentStudent.id })
      })
        .then(res => res.json())
        .then(data => {
          if ((data.reconciled || data.newlyResolvedCount > 0) && onRefresh) {
            onRefresh();
          }
        })
        .catch(() => {});
    };

    // 1. Check immediately on mount / new pending order
    triggerSilentVerify();

    // 2. Re-check automatically when student/parent switches back from BCA/BRI/GoPay/Dana/ShopeePay
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        triggerSilentVerify();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [pendingOrders.length, currentStudent?.id]);

  // Buku Induk Editor states
  const [isEditingBukuInduk, setIsEditingBukuInduk] = useState<boolean>(false);
  const [bukuIndukForm, setBukuIndukForm] = useState<Partial<Student>>({});
  const [activeFormTab, setActiveFormTab] = useState<'siswa' | 'ayah' | 'ibu' | 'wali'>('siswa');
  const [isSavingBukuInduk, setIsSavingBukuInduk] = useState<boolean>(false);
  const [errorBukuInduk, setErrorBukuInduk] = useState<string | null>(null);
  const [successBukuInduk, setSuccessBukuInduk] = useState<string | null>(null);
  
  // Subject Teacher journals and attendance data states
  const [teachingJournals, setTeachingJournals] = useState<TeachingJournal[]>([]);
  const [loadingJournals, setLoadingJournals] = useState<boolean>(false);
  const [attendanceSubTab, setAttendanceSubTab] = useState<'harian' | 'mapel'>('harian');

  // Student synchronized journals/logs states
  const [devLogs, setDevLogs] = useState<StudentDevelopmentLog[]>([]);
  const [infractionLogs, setInfractionLogs] = useState<StudentInfractionLog[]>([]);
  const [counselingLogs, setCounselingLogs] = useState<StudentCounselingLog[]>([]);
  const [loadingStudentLogs, setLoadingStudentLogs] = useState<boolean>(false);
  const [journalSubTab, setJournalSubTab] = useState<'perkembangan' | 'pelanggaran' | 'bimbingan'>('perkembangan');

  const [readNotifIds, setReadNotifIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('student_read_notif_ids');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Fetch teaching journals from server to extract subject student attendance
  useEffect(() => {
    if (currentStudent) {
      setLoadingJournals(true);
      fetch('/api/teaching-journals?_t=' + Date.now())
        .then((res) => {
          if (res.ok) {
            return res.json();
          }
          throw new Error('Gagal mengambil data jurnal mapel');
        })
        .then((data) => {
          if (Array.isArray(data)) {
            setTeachingJournals(data);
          }
        })
        .catch((err) => console.error("Error fetching teaching journals inside student panel:", err))
        .finally(() => setLoadingJournals(false));
    }
  }, [currentStudent]);

  // Fetch synchronized student development, infraction, and counseling logs on load / selection
  useEffect(() => {
    if (currentStudent) {
      setLoadingStudentLogs(true);
      Promise.all([
        fetch('/api/student-development-logs?_t=' + Date.now()).then(res => res.ok ? res.json() : []),
        fetch('/api/student-infraction-logs?_t=' + Date.now()).then(res => res.ok ? res.json() : []),
        fetch('/api/student-counseling-logs?_t=' + Date.now()).then(res => res.ok ? res.json() : [])
      ])
        .then(([devData, infData, counData]) => {
          const normCurrentName = currentStudent.name ? currentStudent.name.trim().toLowerCase() : '';
          const normCurrentNisn = currentStudent.nisn ? String(currentStudent.nisn).trim() : '';
          const normCurrentNis = currentStudent.nis ? String(currentStudent.nis).trim() : '';
          const currentId = currentStudent.id;

          const isLogMatch = (log: any) => {
            if (log.studentId && log.studentId === currentId) return true;
            if (normCurrentNisn && log.studentNisn && String(log.studentNisn).trim() === normCurrentNisn) return true;
            if (normCurrentNis && log.nis && String(log.nis).trim() === normCurrentNis) return true;
            if (normCurrentName && log.studentName && log.studentName.trim().toLowerCase() === normCurrentName) return true;
            return false;
          };

          if (Array.isArray(devData)) {
            setDevLogs(devData.filter(isLogMatch));
          }
          if (Array.isArray(infData)) {
            setInfractionLogs(infData.filter(isLogMatch));
          }
          if (Array.isArray(counData)) {
            setCounselingLogs(counData.filter(isLogMatch));
          }
        })
        .catch((err) => console.error("Error fetching personal student logs inside student panel:", err))
        .finally(() => setLoadingStudentLogs(false));
    }
  }, [currentStudent, isLoading]);

  const totalInfractionPoints = useMemo(() => {
    return infractionLogs.reduce((acc, log) => acc + (log.points || 0), 0);
  }, [infractionLogs]);

  const handleBukuIndukInputChange = (field: keyof Student, value: any) => {
    setBukuIndukForm(prev => {
      const updated = { ...prev, [field]: value };
      
      // Auto-copy Father's data to Guardian if "Wali Sama Dengan Ayah" is checked
      if (field === 'guardianIsSameAsFather' && value === true) {
        updated.guardianName = prev.fatherName || '';
        updated.guardianNik = prev.fatherNik || '';
        updated.guardianBirthPlace = prev.fatherBirthPlace || '';
        updated.guardianBirthDate = prev.fatherBirthDate || '';
        updated.guardianEducation = prev.fatherEducation || '';
        updated.guardianOccupation = prev.fatherOccupation || '';
        updated.guardianIncome = prev.fatherIncome || '';
        updated.guardianAddress = prev.fatherAddress || '';
        updated.guardianPhone = prev.fatherPhone || '';
        updated.guardianStatus = prev.fatherStatus || '';
      }
      return updated;
    });
  };

  const handleSaveBukuInduk = async () => {
    if (!currentStudent || !onUpdateStudent) return;
    setIsSavingBukuInduk(true);
    setErrorBukuInduk(null);
    setSuccessBukuInduk(null);
    try {
      const success = await onUpdateStudent(currentStudent.id, bukuIndukForm);
      if (success) {
        setSuccessBukuInduk('🎉 Biodata Buku Induk Anda berhasil diperbarui secara mandiri!');
        setIsEditingBukuInduk(false);
        onRefresh();
        // Hide success alert after 4 seconds
        setTimeout(() => {
          setSuccessBukuInduk(null);
        }, 4000);
      } else {
        setErrorBukuInduk('Gagal memperbarui Buku Induk Siswa. Hubungi administrator sekolah.');
      }
    } catch (err: any) {
      console.error(err);
      setErrorBukuInduk('Terjadi kesalahan koneksi saat menyimpan perubahan.');
    } finally {
      setIsSavingBukuInduk(false);
    }
  };

  // Memoized subject attendance entries for current student
  const studentSubjectAttendance = useMemo(() => {
    if (!currentStudent) return [];
    
    interface SubjectAttItem {
      journalId: string;
      date: string;
      subject: string;
      teacherName: string;
      topic: string;
      status: 'Hadir' | 'Sakit' | 'Izin' | 'Alpa' | 'Terlambat';
      notes?: string;
      jamKe?: string;
    }

    const list: SubjectAttItem[] = [];

    for (const journal of teachingJournals) {
      if (!journal.attendance) continue;
      const entry = journal.attendance.find(a => a.studentId === currentStudent.id);
      if (entry) {
        list.push({
          journalId: journal.id,
          date: journal.date,
          subject: journal.subject,
          teacherName: journal.teacherName,
          topic: journal.topic,
          status: entry.status as any,
          notes: entry.notes || journal.notes,
          jamKe: journal.jamKe
        });
      }
    }

    // Sort descending by date
    return list.sort((a, b) => b.date.localeCompare(a.date));
  }, [teachingJournals, currentStudent]);

  useEffect(() => {
    if (mobileTab === 'lonceng' && notifications.length > 0) {
      const allIds = notifications.map(n => n.id);
      setReadNotifIds(prev => {
        const merged = Array.from(new Set([...prev, ...allIds]));
        localStorage.setItem('student_read_notif_ids', JSON.stringify(merged));
        return merged;
      });
    }
  }, [mobileTab, notifications]);

  // Calculate dynamic SPP nominal
  let sppRateAmount = 150000;
  if (currentStudent?.customSppRate && currentStudent.customSppRate > 0) {
    sppRateAmount = currentStudent.customSppRate;
  } else if (schoolIdentity?.sppRates && currentStudent) {
    const cls = currentStudent.class.trim().toUpperCase();
    if (cls.startsWith('7') || cls.startsWith('VII')) {
      sppRateAmount = schoolIdentity.sppRates.grade7;
    } else if (cls.startsWith('8') || cls.startsWith('VIII')) {
      sppRateAmount = schoolIdentity.sppRates.grade8;
    } else if (cls.startsWith('9') || cls.startsWith('IX')) {
      sppRateAmount = schoolIdentity.sppRates.grade9;
    } else {
      sppRateAmount = bills.length > 0 ? bills[0].amount : schoolIdentity.sppRates.grade7;
    }
  } else if (bills.length > 0) {
    sppRateAmount = bills[0].amount;
  }
  const [topUpAmount, setTopUpAmount] = useState<string>('50000');
  const [customTopUp, setCustomTopUp] = useState<string>('');
  const [withdrawAmount, setWithdrawAmount] = useState<string>('');
  const [withdrawNotes, setWithdrawNotes] = useState<string>('Tarik tunai keperluan sekolah');
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawSuccess, setWithdrawSuccess] = useState(false);

  // Password Update States
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const handlePasswordChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentStudent || !onChangePassword) return;

    if (newPassword.length < 6) {
      setPasswordError('Sandi baru harus berjumlah minimal 6 karakter.');
      return;
    }

    setChangingPassword(true);
    setPasswordError(null);
    setPasswordSuccess(null);

    const res = await onChangePassword(currentStudent.id, oldPassword, newPassword);
    setChangingPassword(false);

    if (res.success) {
      setPasswordSuccess('🎉 Sandi akun berhasil diperbarui secara aman.');
      setOldPassword('');
      setNewPassword('');
      setTimeout(() => {
        setIsChangingPassword(false);
        setPasswordSuccess(null);
      }, 3000);
    } else {
      setPasswordError(res.error || 'Gagal mengubah sandi akun.');
    }
  };

  // Invoice/Receipt state & download helpers
  const [receiptToPrint, setReceiptToPrint] = useState<{ type: 'spp' | 'savings' | 'misc'; detail: any; student: Student } | null>(null);
  const [receiptPrintFormat, setReceiptPrintFormat] = useState<'standard' | 'thermal'>('standard');

  // Handle ESC key to quickly close the receipt modal if open
  useEffect(() => {
    if (!receiptToPrint) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setReceiptToPrint(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [receiptToPrint]);

  const wordifyAmount = (nominal: number): string => {
    const words = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];
    if (nominal < 12) {
      return words[nominal];
    } else if (nominal < 20) {
      return wordifyAmount(nominal - 10) + " belas";
    } else if (nominal < 100) {
      return wordifyAmount(Math.floor(nominal / 10)) + " puluh " + wordifyAmount(nominal % 10);
    } else if (nominal < 200) {
      return "seratus " + wordifyAmount(nominal - 100);
    } else if (nominal < 1000) {
      return wordifyAmount(Math.floor(nominal / 100)) + " ratus " + wordifyAmount(nominal % 100);
    } else if (nominal < 2000) {
      return "seribu " + wordifyAmount(nominal - 1000);
    } else if (nominal < 1000000) {
      return wordifyAmount(Math.floor(nominal / 1000)) + " ribu " + wordifyAmount(nominal % 1000);
    } else if (nominal < 1000000000) {
      return wordifyAmount(Math.floor(nominal / 1000000)) + " juta " + wordifyAmount(nominal % 1000000);
    }
    return nominal.toString();
  };

  const indonesianWordsForRupiah = (num: number): string => {
    const cleanVal = Math.floor(Math.abs(num));
    if (cleanVal === 0) return "Nol Rupiah";
    const str = wordifyAmount(cleanVal).trim().replace(/\s+/g, ' ');
    return str.substring(0, 1).toUpperCase() + str.substring(1) + " Rupiah";
  };

  const handleDownloadInvoice = async (type: 'spp' | 'savings' | 'misc' | string, detail: any, student: Student, sIdentity?: SchoolIdentity) => {
    const refNum = (detail.id || 'INV').substring(0, 10).toUpperCase();
    const dateStr = new Date(detail.paidAt || detail.createdAt || '').toLocaleDateString('id-ID', {day: 'numeric', month: 'long', year: 'numeric'});
    const wordified = indonesianWordsForRupiah(detail.amount);
    
    let itemTitle = "";
    let itemSubtitle = "";
    if (type === 'spp') {
      itemTitle = "Pembayaran Iuran SPP Wajib Bulanan";
      itemSubtitle = `Bulan periodik: ${detail.month} ${detail.year} • Metode: ${detail.paymentMethod?.toUpperCase() || 'ONLINE/MANUAL'}`;
    } else if (type === 'misc') {
      itemTitle = detail.title || "Pembayaran Tagihan Lainnya";
      const billTotal = Math.max(0, Number(detail.billTotalAmount ?? detail.amount ?? 0));
      const paidAmt = typeof detail.paidAmount === 'number' ? Math.max(0, Number(detail.paidAmount)) : (detail.status === 'paid' ? billTotal : 0);
      const remAmt = typeof detail.remainingAmount === 'number' ? Math.max(0, Number(detail.remainingAmount)) : (detail.status === 'paid' ? 0 : Math.max(0, billTotal - paidAmt));
      const isInst = Boolean(detail.isInstallmentPayment || detail.allowInstallment || remAmt > 0 || (Array.isArray(detail.installments) && detail.installments.length > 0));
      const instLine = isInst
        ? ` • Total Tagihan: Rp ${billTotal.toLocaleString('id-ID')} • Terbayar: Rp ${paidAmt.toLocaleString('id-ID')} • Kekurangan/Sisa: ${remAmt > 0 ? `Rp ${remAmt.toLocaleString('id-ID')}` : 'Rp 0 (LUNAS)'}`
        : '';
      itemSubtitle = `Kategori: ${detail.category || 'Biaya Sekolah'} • Metode: ${detail.paymentMethod?.toUpperCase() || 'MANUAL'}${instLine}`;
    } else {
      itemTitle = "Mutasi Keuangan Rekening Tabungan";
      itemSubtitle = `${detail.type === 'deposit' ? 'Penyetoran Saldo Tunai' : 'Penarikan Saldo Tunai'} • Memo: "${detail.notes || 'Transaksi Teller Tabungan'}"`;
    }

    const finSummary = getStudentFinancialSummary({
      student,
      bills,
      miscBills,
      allStudents: students,
      currentReceipt: { type, detail },
    });

    let qrDataUrl = '';
    try {
      qrDataUrl = await QRCode.toDataURL(String(student.nis), {
        width: 160,
        margin: 1,
        color: { dark: '#000000', light: '#ffffff' },
      });
    } catch (e) {
      console.error('Error generating QR for invoice download', e);
    }

    const schoolLogoStr = sIdentity?.logo ? `<img src="${sIdentity.logo}" style="width: 50px; height: 50px; object-fit: contain;" alt="Logo" />` : '';
    const schoolLogo2Str = sIdentity?.logo2 ? `<img src="${sIdentity.logo2}" style="width: 50px; height: 50px; object-fit: contain;" alt="Logo 2" />` : '';

    const htmlContent = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>Invoice Kuitansi #${refNum}</title>
  <style>
    body {
      font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
      color: #334155;
      background-color: #f8fafc;
      margin: 0;
      padding: 40px 20px;
    }
    .invoice-card {
      background-color: #ffffff;
      max-width: 650px;
      margin: 0 auto;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.05);
      padding: 35px;
    }
    .header-table {
      width: 100%;
      border-collapse: collapse;
      border-bottom: 3px double #0d9488;
      padding-bottom: 15px;
      margin-bottom: 25px;
    }
    .school-info {
      text-align: left;
      padding-left: 15px;
    }
    .school-name {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .school-sub {
      font-size: 10px;
      color: #0d9488;
      margin: 2px 0 0 0;
      text-transform: uppercase;
      font-weight: 700;
    }
    .school-meta {
      font-size: 9px;
      color: #64748b;
      margin: 4px 0 0 0;
    }
    .title-area {
      text-align: right;
    }
    .doc-type {
      font-size: 16px;
      font-weight: 800;
      color: #1d4ed8;
      margin: 0;
      text-transform: uppercase;
      letter-spacing: 1px;
    }
    .doc-ref {
      font-family: monospace;
      font-size: 10px;
      color: #64748b;
      margin: 3px 0 0 0;
    }
    .meta-table {
      width: 100%;
      border-collapse: collapse;
      border-bottom: 1px dashed #cbd5e1;
      margin-bottom: 20px;
    }
    .meta-td {
      width: 25%;
      padding-bottom: 12px;
    }
    .meta-label {
      font-size: 9px;
      font-weight: 700;
      color: #94a3b8;
      text-transform: uppercase;
      display: block;
      margin-bottom: 3px;
    }
    .meta-val {
      font-size: 12px;
      font-weight: 700;
      color: #334155;
    }
    .details-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 20px;
    }
    .details-table th {
      border-bottom: 2px solid #e2e8f0;
      color: #475569;
      font-size: 10px;
      text-transform: uppercase;
      padding: 8px 0;
      font-weight: 700;
      text-align: left;
    }
    .details-table td {
      padding: 12px 0;
      border-bottom: 1px solid #f1f5f9;
    }
    .item-desc {
      font-weight: 700;
      font-size: 12px;
      color: #1e293b;
    }
    .item-sub {
      font-size: 10px;
      color: #64748b;
      margin-top: 3px;
    }
    .item-total {
      font-family: monospace;
      font-weight: 750;
      font-size: 13px;
      color: #0f172a;
      text-align: right;
    }
    .wordify-box {
      background-color: #f0fdf4;
      padding: 12px;
      border-radius: 8px;
      border: 1px solid #bbf7d0;
      font-style: italic;
      color: #166534;
      font-size: 11px;
      margin-bottom: 25px;
    }
    .sig-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 30px;
    }
    .sig-td {
      width: 50%;
      vertical-align: top;
    }
    .sig-label {
      font-size: 9px;
      font-weight: bold;
      color: #94a3b8;
      text-transform: uppercase;
    }
    .sig-line {
      font-weight: bold;
      color: #334155;
      display: inline-block;
      width: 180px;
      border-top: 1px solid #cbd5e1;
      padding-top: 5px;
      margin-top: 65px;
      text-align: center;
      font-size: 11px;
    }
    .class-badge {
      display: inline-block;
      background-color: #2563eb;
      color: #ffffff;
      font-size: 11px;
      font-weight: 800;
      padding: 4px 10px;
      border-radius: 6px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      border: 1px solid #1d4ed8;
      box-shadow: 0 1px 2px rgba(0,0,0,0.05);
    }
    .action-bar {
      margin-bottom: 20px;
      text-align: center;
    }
    .btn {
      background-color: #059669;
      color: #ffffff;
      border: none;
      padding: 8px 16px;
      border-radius: 6px;
      font-weight: 700;
      font-size: 11px;
      text-transform: uppercase;
      cursor: pointer;
      margin: 0 5px;
      box-shadow: 0 4px 6px -1px rgba(5, 150, 105, 0.2);
    }
    .btn:hover {
      background-color: #047857;
    }
    @media print {
      body {
        background-color: #ffffff;
        padding: 0;
      }
      .invoice-card {
        border: none;
        box-shadow: none;
        padding: 0;
      }
      .action-bar {
        display: none;
      }
    }
  </style>
</head>
<body>
  <div class="action-bar row-layout">
    <button class="btn" onclick="window.print()">Cetak Invoice 🖨️</button>
  </div>
  
  <div class="invoice-card">
    <table class="header-table">
      <tr>
        <td style="width: 50px; vertical-align: middle;">
          ${schoolLogoStr}
        </td>
        <td class="school-info" style="vertical-align: middle;">
          <h1 class="school-name">${sIdentity?.name || "SMP MA'ARIF NU PANDAAN"}</h1>
          <h2 class="school-sub">${sIdentity?.subheading || "Lembaga Pendidikan Maarif Nahdlatul Ulama"}</h2>
          <p class="school-meta">${sIdentity?.accreditation || "Terakreditasi A"} &bull; ${sIdentity?.address || "Pasuruan, Jawa Timur, Indonesia"} &bull; Telp: ${sIdentity?.phone || "(0343) 631234"}</p>
        </td>
        <td style="width: 50px; text-align: right; vertical-align: middle;">
          ${schoolLogo2Str}
        </td>
        <td class="title-area" style="vertical-align: middle; padding-left: 15px;">
          <h1 class="doc-type">Invoice Resmi</h1>
          <p class="doc-ref">Ref: #${refNum}</p>
        </td>
      </tr>
    </table>

    <table class="meta-table">
      <tr>
        <td class="meta-td">
          <span class="meta-label">Nama Siswa</span>
          <span class="meta-val">${student.name}</span>
        </td>
        <td class="meta-td">
          <span class="meta-label">ID / NIS</span>
          <span class="meta-val">${student.nis}</span>
        </td>
        <td class="meta-td">
          <span class="meta-label">Pendidikan / Kelas</span>
          <span class="meta-val">Kelas ${student.class}</span>
        </td>
      </tr>
    </table>

    <table class="details-table">
      <thead>
        <tr>
          <th>Deskripsi Pembayaran</th>
          <th style="text-align: right;">Jumlah Nominal</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <div class="item-desc">${itemTitle}</div>
            <div class="item-sub">${itemSubtitle}</div>
          </td>
          <td class="item-total">Rp ${detail.amount.toLocaleString('id-ID')},00</td>
        </tr>
      </tbody>
    </table>

    <div class="wordify-box">
      Terbilang: <strong>#${wordified}#</strong>
      <div style="font-size: 9px; color: #166534; font-style: normal; margin-top: 5px; font-weight: bold;">
        Tanggal Cetak: ${new Date().toLocaleDateString('id-ID', {day: 'numeric', month: 'long', year: 'numeric'})}
      </div>
    </div>

    <table class="sig-table">
      <tr>
        <td class="sig-td" style="text-align: left;">
          <span class="sig-label">Wali Murid / Pembayar</span>
          <br />
          <span class="sig-line" style="margin-top: 48px;">(${student.name.substring(0, 16)})</span>
        </td>
        <td class="sig-td" style="text-align: right;">
          <span style="font-size: 11px; font-weight: bold; color: #1e293b; display: block; margin-bottom: 2px;">Pandaan, ${dateStr}</span>
          <span class="sig-label">${sIdentity?.name || "SMP MA'ARIF NU PANDAAN"}</span>
          <br />
          <span class="sig-line" style="margin-top: 25px;">(${sIdentity?.treasurer || "Bendahara Sekolah"})</span>
        </td>
      </tr>
    </table>

    <!-- Ringkasan Status Keuangan Siswa & QR Code NIS -->
    <div style="margin-top: 25px; padding: 12px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
      <table style="width: 100%; border-collapse: collapse;">
        <tr>
          <td style="vertical-align: top; text-align: left;">
            <div style="font-size: 10px; font-weight: 800; color: #334155; text-transform: uppercase; margin-bottom: 6px; letter-spacing: 0.5px;">
              Informasi Status Keuangan Siswa (NIS: ${student.nis})
            </div>
            <div style="font-size: 11px; color: #475569; margin-bottom: 4px;">
              <strong>1. SPP Lunas:</strong> <span style="font-family: monospace; color: #0f172a; font-weight: 600;">${finSummary.paidMonthsText}</span>
            </div>
            <div style="font-size: 11px; color: #475569; margin-bottom: 4px;">
              <strong>2. Saldo Akhir Tabungan:</strong> <span style="font-family: monospace; color: #059669; font-weight: 700;">Rp ${finSummary.endingSavingsBalance.toLocaleString('id-ID')},00</span>
            </div>
            <div style="font-size: 11px; color: #475569;">
              <strong>3. Tunggakan Lain-lain:</strong> <span style="font-family: monospace; color: ${finSummary.totalOutstandingMisc > 0 ? '#dc2626' : '#334155'}; font-weight: 700;">${finSummary.totalOutstandingMisc === 0 ? 'Rp 0,00 (Nihil / Lunas)' : 'Rp ' + finSummary.totalOutstandingMisc.toLocaleString('id-ID') + ',00'}</span>
              ${finSummary.unpaidMiscItems.length > 0 ? `<div style="margin-top: 4px; padding-left: 10px; font-size: 10px; color: #334155;">${finSummary.unpaidMiscItems.map((it) => it.paidAmount > 0 ? `<div style="margin-bottom: 2px;">&bull; <strong>${it.title}:</strong> <span style="font-family: monospace; color: #dc2626; font-weight: 700;">Kekurangan/Sisa Cicilan Rp ${it.remainingAmount.toLocaleString('id-ID')},00</span> <span style="color: #64748b; font-family: monospace;">(Terbayar Rp ${it.paidAmount.toLocaleString('id-ID')} dari Rp ${it.totalAmount.toLocaleString('id-ID')})</span></div>` : `<div style="margin-bottom: 2px;">&bull; <strong>${it.title}:</strong> <span style="font-family: monospace; color: #dc2626; font-weight: 600;">Rp ${it.remainingAmount.toLocaleString('id-ID')},00</span></div>`).join('')}</div>` : ''}
            </div>
          </td>
          <td style="width: 100px; text-align: center; vertical-align: middle; border-left: 1px solid #e2e8f0; padding-left: 12px;">
            ${qrDataUrl ? `<img src="${qrDataUrl}" style="width: 75px; height: 75px; object-fit: contain; display: block; margin: 0 auto;" alt="QR Code NIS" />` : ''}
            <div style="font-size: 9px; font-family: monospace; font-weight: bold; color: #334155; margin-top: 4px;">NIS: ${student.nis}</div>
            <div style="font-size: 7.5px; color: #94a3b8; text-transform: uppercase;">QR Code Siswa</div>
          </td>
        </tr>
      </table>
    </div>
  </div>
</body>
</html>`;

    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `invoice_${type}_${student.nis}_${refNum}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Quick select chip helper for deposits
  const presetAmounts = ['50000', '100000', '250000', '500000'];

  // Helper to get academic year of a bill
  const getAcademicYearOfBill = (bill: SppBill) => {
    const startYear = ["Juli", "Agustus", "September", "Oktober", "November", "Desember"].includes(bill.month)
      ? bill.year
      : bill.year - 1;
    return `${startYear}/${startYear + 1}`;
  };

  // Helper to determine active / inactive state of an SPP bill
  const checkIsBillActive = (bill: SppBill, allBills: SppBill[]) => {
    const MONTH_MAP: Record<string, number> = {
      "Januari": 0, "Februari": 1, "Maret": 2, "April": 3, "Mei": 4, "Juni": 5,
      "Juli": 6, "Agustus": 7, "September": 8, "Oktober": 9, "November": 10, "Desember": 11
    };

    const billMonthIdx = MONTH_MAP[bill.month] !== undefined ? MONTH_MAP[bill.month] : 0;
    const billScore = bill.year * 12 + billMonthIdx;

    const isMut = currentStudent && (!!currentStudent.mutationDate || (currentStudent.class && (currentStudent.class.toLowerCase() === 'mutasi' || currentStudent.class.toLowerCase() === 'mutasi keluar')));
    if (isMut && currentStudent) {
      let mutYear: number;
      let mutMonthIdx: number;

      if (currentStudent.mutationDate && currentStudent.mutationDate.trim()) {
        const d = new Date(currentStudent.mutationDate.trim());
        if (!isNaN(d.getTime())) {
          mutYear = d.getFullYear();
          mutMonthIdx = d.getMonth();
        } else {
          const parts = currentStudent.mutationDate.trim().split("-");
          mutYear = parseInt(parts[0], 10) || new Date().getFullYear();
          mutMonthIdx = (parseInt(parts[1], 10) || 1) - 1;
        }
      } else {
        const now = new Date();
        mutYear = now.getFullYear();
        mutMonthIdx = now.getMonth();
      }

      const mutationScore = mutYear * 12 + mutMonthIdx;

      if (billScore >= mutationScore && (bill.status === "unpaid" || bill.status === "pending")) {
        return false;
      }
    }

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonthIdx = now.getMonth();
    const currentScore = currentYear * 12 + currentMonthIdx;

    // 1. If it's a past month or current month, it is always active
    if (billScore <= currentScore) {
      return true;
    }

    // 2. If it is a future month, check if all bills strictly prior are paid or waived
    const priorBills = allBills.filter(b => {
      const bMonthIdx = MONTH_MAP[b.month] !== undefined ? MONTH_MAP[b.month] : 0;
      const bScore = b.year * 12 + bMonthIdx;
      return bScore < billScore;
    });

    return priorBills.every(b => b.status === 'paid' || b.status === 'waived');
  };

  // Get list of unique academic years present in the bills list
  const academicYears = useMemo(() => {
    const years = Array.from(new Set(bills.map(getAcademicYearOfBill)));
    return years.sort((a, b) => b.localeCompare(a)); // Sort latest first
  }, [bills]);

  // Auto-select latest year if empty and none selected
  useEffect(() => {
    if (academicYears.length > 0) {
      if (!selectedAcademicYear || !academicYears.includes(selectedAcademicYear)) {
        if (!globalAcademicYear) {
          setSelectedAcademicYear(academicYears[0]);
        }
      }
    }
  }, [academicYears, selectedAcademicYear, globalAcademicYear]);

  // Sort months in school calendar standard index: Juli = 0, ... Juni = 11
  const monthOrder = useMemo(() => [
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
    "Januari", "Februari", "Maret", "April", "Mei", "Juni"
  ], []);

  // Filter & sort bills by academic year
  const filteredBills = useMemo(() => {
    let result = bills;
    const isMut = currentStudent && (!!currentStudent.mutationDate || (currentStudent.class && (currentStudent.class.toLowerCase() === 'mutasi' || currentStudent.class.toLowerCase() === 'mutasi keluar')));
    if (selectedAcademicYear) {
      const selectedStartYear = parseInt(selectedAcademicYear.split('/')[0], 10);
      result = bills.filter(b => {
        const billYearStr = getAcademicYearOfBill(b);
        if (billYearStr === selectedAcademicYear) return true;
        // Include unpaid bills from previous academic years
        const billStartYear = parseInt(billYearStr.split('/')[0], 10);
        if (billStartYear < selectedStartYear && (b.status === 'unpaid' || b.status === 'pending') && (!isMut || checkIsBillActive(b, bills))) {
          return true;
        }
        return false;
      });
    }
    return [...result].sort((a, b) => {
      if (a.year !== b.year) {
        return a.year - b.year;
      }
      return monthOrder.indexOf(a.month) - monthOrder.indexOf(b.month);
    });
  }, [bills, selectedAcademicYear, monthOrder, currentStudent]);

  // SPP Bills Pagination state
  const [sppPage, setSppPage] = useState(1);
  const [sppPageSize, setSppPageSize] = useState(10);

  useEffect(() => {
    setSppPage(1);
  }, [selectedAcademicYear]);

  const paginatedBills = useMemo(() => {
    const start = (sppPage - 1) * sppPageSize;
    return filteredBills.slice(start, start + sppPageSize);
  }, [filteredBills, sppPage, sppPageSize]);

  // Savings Transactions Pagination state
  const [savingsPage, setSavingsPage] = useState(1);
  const [savingsPageSize, setSavingsPageSize] = useState(10);

  const paginatedSavingsTransactions = useMemo(() => {
    const start = (savingsPage - 1) * savingsPageSize;
    return transactions.slice(start, start + savingsPageSize);
  }, [transactions, savingsPage, savingsPageSize]);

  const handleSelectMultipleMonths = (count: number) => {
    const isMut = currentStudent && (!!currentStudent.mutationDate || (currentStudent.class && (currentStudent.class.toLowerCase() === 'mutasi' || currentStudent.class.toLowerCase() === 'mutasi keluar')));
    const unpaidSorted = [...bills]
      .filter(b => (b.status === 'unpaid' || b.status === 'pending') && (!isMut || checkIsBillActive(b, bills)))
      .sort((a, b) => {
        if (a.year !== b.year) {
          return a.year - b.year;
        }
        return monthOrder.indexOf(a.month) - monthOrder.indexOf(b.month);
      });

    const selected = unpaidSorted.slice(0, count === -1 ? unpaidSorted.length : count);
    setCartBillIds(selected.map(b => b.id));
  };

  const unpaidBillsCount = useMemo(() => {
    const isMut = currentStudent && (!!currentStudent.mutationDate || (currentStudent.class && (currentStudent.class.toLowerCase() === 'mutasi' || currentStudent.class.toLowerCase() === 'mutasi keluar')));
    return filteredBills.filter(b => (b.status === 'unpaid' || b.status === 'pending') && (!isMut || checkIsBillActive(b, bills))).length;
  }, [filteredBills, currentStudent, bills]);
  const paidBillsCount = useMemo(() => filteredBills.filter(b => b.status === 'paid').length, [filteredBills]);

  const studentMiscBills = useMemo(() => {
    return miscBills.filter(b => b.studentId === currentStudent?.id);
  }, [miscBills, currentStudent]);

  const [miscSavingsPayingId, setMiscSavingsPayingId] = useState<string | null>(null);
  const [miscSavingsError, setMiscSavingsError] = useState<string>('');
  const [miscInstallmentInputs, setMiscInstallmentInputs] = useState<Record<string, string>>({});

  const getEffectiveInstallmentAmount = (bill: MiscBill): number => {
    const remaining = Math.max(0, Math.round(Number(bill.amount || 0) - Number(bill.paidAmount || 0)));
    if (!bill.allowInstallment) return remaining;
    const raw = miscInstallmentInputs[bill.id];
    if (raw === undefined || raw.trim() === '') return remaining;
    const parsed = Math.round(Number(raw.replace(/\D/g, '')));
    return isNaN(parsed) ? 0 : parsed;
  };

  const handlePayMiscWithSavingsLocal = async (bill: MiscBill, customAmount?: number) => {
    if (!currentStudent) return;
    const remaining = Math.max(0, Math.round(Number(bill.amount || 0) - Number(bill.paidAmount || 0)));
    const payAmount = bill.allowInstallment && customAmount !== undefined ? Math.round(customAmount) : remaining;
    if (payAmount <= 0) {
      alert('Masukkan nominal cicilan yang valid (lebih dari Rp 0).');
      return;
    }
    if (payAmount > remaining) {
      alert(`Nominal cicilan tidak boleh melebihi sisa tagihan (Rp ${remaining.toLocaleString('id-ID')}).`);
      return;
    }
    if (currentStudent.savingsBalance < payAmount) {
      alert('Maaf, saldo tabungan Anda tidak mencukupi untuk membayar nominal ini.');
      return;
    }
    const isPartial = bill.allowInstallment && payAmount < remaining;
    const confirmPay = window.confirm(
      isPartial
        ? `Bayar CICILAN "${bill.title}" sebesar Rp ${payAmount.toLocaleString('id-ID')} dengan memotong saldo Tabungan Anda? (Sisa setelah bayar: Rp ${(remaining - payAmount).toLocaleString('id-ID')})`
        : `Apakah Anda yakin ingin membayar "${bill.title}" sebesar Rp ${payAmount.toLocaleString('id-ID')} dengan memotong saldo Tabungan Anda?`
    );
    if (!confirmPay) return;

    try {
      setMiscSavingsPayingId(bill.id);
      setMiscSavingsError('');
      const res = await fetch('/api/student/pay-misc-savings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billId: bill.id,
          studentId: currentStudent.id,
          installmentAmount: bill.allowInstallment ? payAmount : undefined
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal memproses pembayaran via tabungan.');
      }
      setMiscInstallmentInputs(prev => {
        const next = { ...prev };
        delete next[bill.id];
        return next;
      });
      alert(
        data.remainingAmount > 0
          ? `Cicilan sebesar Rp ${payAmount.toLocaleString('id-ID')} berhasil! Sisa tagihan: Rp ${Number(data.remainingAmount).toLocaleString('id-ID')}.`
          : 'Pembayaran berhasil LUNAS! Saldo tabungan Anda telah terpotong.'
      );
      onRefresh();
    } catch (err: any) {
      console.error(err);
      alert(err.message || 'Gagal memproses pembayaran.');
    } finally {
      setMiscSavingsPayingId(null);
    }
  };

  const [cancellingSavingsTxId, setCancellingSavingsTxId] = useState<string | null>(null);

  const handleCancelSavingsDeposit = async (tx: SavingsTransaction) => {
    if (!window.confirm(`Batalkan setoran tabungan online sebesar Rp ${tx.amount.toLocaleString('id-ID')}?`)) {
      return;
    }
    setCancellingSavingsTxId(tx.id);
    try {
      const res = await fetch('/api/cancel-savings-deposit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionId: tx.id,
          orderId: tx.orderId,
          studentId: currentStudent?.id
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal membatalkan transaksi setoran tabungan.');
      }
      alert('Setoran tabungan online berhasil dibatalkan.');
      if (onRefresh) {
        onRefresh();
      }
    } catch (err: any) {
      console.error(err);
      alert(err.message || 'Terjadi kesalahan saat membatalkan transaksi.');
    } finally {
      setCancellingSavingsTxId(null);
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(withdrawAmount);
    if (!currentStudent || isNaN(amount) || amount <= 0) return;
    if (amount > currentStudent.savingsBalance) {
      alert('Maaf, saldo tabungan Anda tidak mencukupi.');
      return;
    }

    setWithdrawing(true);
    const success = await onWithdrawSavings(amount, withdrawNotes);
    setWithdrawing(false);
    if (success) {
      setWithdrawSuccess(true);
      setWithdrawAmount('');
      setWithdrawNotes('Tarik tunai keperluan sekolah');
      setTimeout(() => setWithdrawSuccess(false), 3000);
    }
  };

  if (!currentStudent) {
    return (
      <div id="student-panel-loading" className="col-span-12 flex flex-col items-center justify-center min-h-[400px] p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-3xs">
        <RefreshCw className="w-8 h-8 text-indigo-600 animate-spin mb-3" />
        <h3 className="font-extrabold text-sm text-slate-800 tracking-tight">Memuat Data Siswa...</h3>
        <p className="text-[10px] text-slate-400 mt-1 leading-relaxed max-w-sm">
          Silakan tunggu sebentar sementara sistem menyinkronkan profil Anda dari Server SMP Maarif NU Pandaan.
        </p>
      </div>
    );
  }

  return (
    <div id="student-panel-root" className="flex flex-col md:flex-row gap-6 pb-24 md:pb-0 relative items-start">
      {/* Left Column: Account Selector and Profile Details */}
      <div
        className={`shrink-0 transition-all duration-300 ease-in-out flex-col gap-4 ${
          mobileTab === 'beranda' ? 'flex w-full' : 'hidden md:flex'
        } ${isSidebarCollapsed ? 'md:w-[64px]' : 'md:w-80 lg:w-88'}`}
      >
        <div className="hidden md:flex flex-col gap-1.5 bg-white border border-slate-200 rounded-xl p-2.5 shadow-2xs overflow-hidden transition-all duration-300 ease-in-out">
          <div className={`flex items-center px-1.5 ${isSidebarCollapsed ? '' : 'pb-2 border-b border-slate-100'}`}>
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed((prev) => !prev)}
              title={
                isSidebarCollapsed
                  ? 'Tampilkan Teks Panel Profil'
                  : 'Sembunyikan Teks Panel Profil'
              }
              aria-label="Toggle Teks Panel Profil"
              className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-900 text-slate-700 hover:text-white flex items-center justify-center cursor-pointer transition-all duration-200 shrink-0 shadow-2xs"
            >
              <Menu size={17} />
            </button>
            <span
              className={`text-[10px] font-black uppercase tracking-wider text-slate-500 overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                isSidebarCollapsed
                  ? 'max-w-0 opacity-0 -translate-x-4 ml-0 pointer-events-none'
                  : 'max-w-[200px] opacity-100 translate-x-0 ml-2.5'
              }`}
            >
              Panel Profil &amp; Saldo
            </span>
          </div>

          {isSidebarCollapsed && currentStudent && (
            <div className="flex flex-col items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsSidebarCollapsed(false)}
                title={`${currentStudent.name} (${currentStudent.nis}) - Kelas ${currentStudent.class}`}
                className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center cursor-pointer hover:bg-indigo-600 transition-colors"
              >
                <User size={16} />
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('tabungan')}
                title={`Saldo Tabungan: Rp ${currentStudent.savingsBalance.toLocaleString('id-ID')}`}
                className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center cursor-pointer hover:bg-emerald-100 transition-colors"
              >
                <Wallet size={16} />
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('spp')}
                title={`Tagihan SPP: ${unpaidBillsCount === 0 ? 'Lunas' : `${unpaidBillsCount} Bulan`}`}
                className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-200 flex items-center justify-center cursor-pointer hover:bg-indigo-100 transition-colors"
              >
                <CreditCard size={16} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsSidebarCollapsed(false);
                  setIsChangingPassword(true);
                }}
                title="Keamanan Sandi Akun"
                className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center cursor-pointer hover:bg-amber-100 transition-colors"
              >
                <Key size={16} />
              </button>
            </div>
          )}
        </div>

        <div
          className={`flex flex-col gap-6 overflow-hidden transition-all duration-300 ease-in-out ${
            isSidebarCollapsed
              ? 'md:max-w-0 md:max-h-0 md:opacity-0 md:-translate-x-4 md:pointer-events-none'
              : 'md:max-w-[400px] md:max-h-[2000px] md:opacity-100 md:translate-x-0'
          }`}
        >
        {/* Student Selector */}
        {isLoginLocked ? (
          <div className="bg-gradient-to-r from-blue-700 to-emerald-600 border-4 border-emerald-400 text-white p-5 rounded-xl shadow-lg relative overflow-hidden flex items-center gap-3">
            <div className="absolute right-0 bottom-0 text-emerald-800/20 translate-x-3 translate-y-3 pointer-events-none">
              <GraduationCap size={72} className="rotate-12" />
            </div>
            <div className="z-10">
              <span className="text-[9px] font-black text-yellow-300 uppercase tracking-widest block mb-1">Status Sesi Masuk</span>
              <h4 className="font-extrabold text-[12px] leading-tight flex items-center gap-1.5 text-white">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-300 animate-ping inline-block" /> Terhubung Sesi Orang Tua
              </h4>
              <p className="text-[10px] text-slate-100 mt-1.5 leading-relaxed">
                Anda masuk secara resmi untuk memonitor keuangan, setor tabungan, atau bayar SPP murid di bawah ini.
              </p>
            </div>
          </div>
        ) : (
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">
              Pilih Akun Siswa & Wali Murid
            </label>
            <div className="relative">
              <select
                id="student-select"
                value={currentStudent?.id || ''}
                onChange={(e) => onSelectStudent(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:border-slate-800 focus:ring-1 focus:ring-slate-850 transition-all font-semibold text-slate-800 appearance-none"
              >
                <option value="" disabled>-- Pilih Siswa --</option>
                {students.map((std) => (
                  <option key={std.id} value={std.id}>
                    {std.name} ({std.nis}) - Kelas {std.class}
                  </option>
                ))}
              </select>
              <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                <User size={15} />
              </div>
              <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500 border-l border-slate-200 pl-2 text-[10px] font-bold">
                SWITCH
              </div>
            </div>
            <p className="text-[10px] text-slate-400 mt-2 italic">
              *Silakan ganti siswa untuk mensimulasikan login wali murid yang berbeda.
            </p>
          </div>
        )}

        {/* Profile Card & Balances */}
        {currentStudent ? (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col gap-6"
          >
            {/* Student Profile Card */}
            <div className="hidden md:block bg-slate-900 text-slate-200 p-6 rounded-xl border border-slate-800 shadow-lg relative overflow-hidden">
              {/* Decorative branding elements */}
              <div className="absolute -right-16 -top-16 w-48 h-48 rounded-full bg-emerald-500/10 blur-2xl" />
              <div className="absolute -left-12 -bottom-12 w-36 h-36 rounded-full bg-indigo-500/10 blur-xl" />
              
              <div className="flex justify-between items-start mb-4">
                <span className="bg-slate-800 border border-slate-700 text-[10px] px-2.5 py-1 rounded text-slate-300 font-semibold font-mono">
                  NIS: {currentStudent.nis}
                </span>
                <span className="bg-emerald-500 text-white text-[10px] font-bold uppercase px-2.5 py-0.5 rounded tracking-wider">
                  Kelas {currentStudent.class}
                </span>
              </div>

              <h3 className="text-base font-bold truncate leading-tight tracking-tight text-white mb-1">
                {currentStudent.name}
              </h3>
              <p className="text-slate-400 text-xs">{schoolIdentity?.name || "SMP Maarif NU Pandaan"}</p>

              <div className="border-t border-slate-800 my-4 pt-4 flex flex-col gap-2">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Wali Murid:</span>
                  <span className="font-semibold text-slate-300">Bp/Ibu {currentStudent.name.split(' ')[0]}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Kontak:</span>
                  <span className="font-semibold text-slate-300">{currentStudent.phone}</span>
                </div>
              </div>
            </div>

            {/* Quick Balances Stats */}
            <div className={`grid grid-cols-2 gap-4 ${mobileTab === 'beranda' ? 'grid' : 'hidden md:grid'}`}>
              {/* Savings Card */}
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between h-full hover:shadow-md transition-all">
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <Wallet size={14} className="text-emerald-500" />
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">TABUNGAN</span>
                  </div>
                  <span className="text-[11px] text-slate-400 block leading-tight">Saldo Aktif</span>
                </div>
                <strong className="text-lg text-slate-900 mt-2 font-bold block truncate leading-none">
                  Rp {currentStudent.savingsBalance.toLocaleString('id-ID')}
                </strong>
              </div>

              {/* SPP Pending Card */}
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between h-full hover:shadow-md transition-all">
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <CreditCard size={14} className="text-indigo-500" />
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">TAGIHAN</span>
                  </div>
                  <span className="text-[11px] text-slate-400 block leading-tight">Sisa SPP</span>
                </div>
                <strong className={`text-lg mt-2 font-bold block truncate leading-none ${unpaidBillsCount > 0 ? 'text-indigo-600' : 'text-emerald-600'}`}>
                  {unpaidBillsCount === 0 ? 'Lunas 🎉' : `${unpaidBillsCount} Bulan`}
                </strong>
              </div>
            </div>

            {/* Keamanan Akun (Sandi) Card */}
            <div className="hidden md:flex bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex-col gap-3 hover:shadow-sm transition-all">
              <div className="flex items-center gap-1.5 justify-between">
                <div className="flex items-center gap-1.5">
                  <Key size={14} className="text-amber-500" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-450 uppercase">Keamanan Sandi Akun</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsChangingPassword(!isChangingPassword);
                    setPasswordError(null);
                    setPasswordSuccess(null);
                  }}
                  className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 transition-colors hover:underline cursor-pointer"
                >
                  {isChangingPassword ? 'Batal' : 'Ganti Kata Sandi'}
                </button>
              </div>
              
              {!isChangingPassword ? (
                <div className="text-[11px] text-slate-500 leading-normal">
                  Sandi bawaan Anda adalah nomor <span className="font-mono font-bold bg-slate-100/80 px-1 py-0.5 rounded text-slate-700">NIS Siswa</span> atau <span className="font-mono font-bold bg-slate-100/100 px-1 py-0.5 rounded text-slate-700">123456</span>. Demi keamanan wali murid, amankan dengan sandi baru di sini.
                </div>
              ) : (
                <form onSubmit={handlePasswordChangeSubmit} className="flex flex-col gap-3 mt-1 text-slate-700 border-t border-slate-100 pt-3">
                  {passwordError && (
                    <div className="p-2 bg-red-50 border border-red-200 text-red-700 rounded-lg font-bold flex items-center gap-1.5 text-[11px]">
                      <AlertCircle size={13} /> {passwordError}
                    </div>
                  )}

                  {passwordSuccess && (
                    <div className="p-2 bg-emerald-50 border border-emerald-250 text-emerald-800 rounded-lg font-bold flex items-center gap-1.5 text-[11px]">
                      <Check size={13} /> {passwordSuccess}
                    </div>
                  )}

                  <div className="flex flex-col gap-1">
                    <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wide">Kata Sandi Lama / Saat Ini *</label>
                    <input
                      type="password"
                      required
                      placeholder="Masukkan sandi lama/default"
                      value={oldPassword}
                      onChange={(e) => setOldPassword(e.target.value)}
                      className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-indigo-650 transition-all text-slate-800 focus:ring-1 focus:ring-indigo-600"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wide">Kata Sandi Baru *</label>
                    <input
                      type="password"
                      required
                      placeholder="Minimal 6 karakter baru"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-indigo-655 transition-all text-slate-800 focus:ring-1 focus:ring-indigo-600"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={changingPassword}
                    className="w-full mt-1.5 py-2.5 bg-slate-900 hover:bg-slate-950 text-white font-bold rounded-lg text-xs uppercase tracking-wider transition-all shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    {changingPassword ? 'Sedang Memproses...' : 'Ubah Sandi Baru Anda 🔐'}
                  </button>
                </form>
              )}
            </div>
          </motion.div>
        ) : (
          <div className="bg-slate-100/50 p-8 rounded-xl border border-dashed border-slate-300 text-center text-slate-500 text-xs">
            Silakan pilih siswa di atas terlebih dahulu untuk memuat portal.
          </div>
        )}

        {/* Unduh Aplikasi Mobile Block (Khusus Desktop, di mobile cukup di Menu Lainnya) */}
        <div className="hidden md:flex bg-white p-5 rounded-xl border border-slate-200 shadow-sm text-xs flex-col gap-2.5 text-left select-none">
          <h4 className="font-extrabold text-slate-800 text-[11px] uppercase tracking-wider flex items-center gap-1.5">
            <Smartphone size={14} className="text-emerald-700" /> Aplikasi Mobile Sekolah
          </h4>
          <p className="text-[10px] text-slate-500 leading-normal">
            Gunakan aplikasi mobile resmi untuk kemudahan monitor laporan presensi, aktivitas, & pembayaran SPP langsung dari handphone Anda.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <a
              href={schoolIdentity?.apkUrl || "#"}
              target={schoolIdentity?.apkUrl ? "_blank" : undefined}
              rel="noopener noreferrer"
              onClick={(e) => {
                if (!schoolIdentity?.apkUrl) {
                  e.preventDefault();
                  alert("Link unduhan Android belum diatur oleh Administrator.");
                }
              }}
              className={`px-1.5 py-2 rounded-lg border text-center transition-all flex flex-col items-center gap-1 cursor-pointer select-none group font-bold ${
                schoolIdentity?.apkUrl 
                  ? "bg-emerald-50 hover:bg-emerald-100 hover:border-emerald-300 text-emerald-800 border-emerald-250 shadow-3xs" 
                  : "bg-slate-50/50 text-slate-400 border-slate-100 opacity-70"
              }`}
            >
              <Smartphone size={16} className={`${schoolIdentity?.apkUrl ? "text-emerald-500 drop-shadow-[0_0_4px_rgba(16,185,129,0.4)] group-hover:scale-110" : "text-emerald-300/60"} transition-transform stroke-[2.5]`} />
              <span className="text-[8.5px]">Android APK</span>
            </a>
            <a
              href={schoolIdentity?.iosUrl || "#"}
              target={schoolIdentity?.iosUrl ? "_blank" : undefined}
              rel="noopener noreferrer"
              onClick={(e) => {
                if (!schoolIdentity?.iosUrl) {
                  e.preventDefault();
                  alert("Link unduhan iOS belum diatur oleh Administrator.");
                }
              }}
              className={`px-1.5 py-2 rounded-lg border text-center transition-all flex flex-col items-center gap-1 cursor-pointer select-none group font-bold ${
                schoolIdentity?.iosUrl 
                  ? "bg-sky-50 hover:bg-sky-100 hover:border-sky-300 text-sky-800 border-sky-250 shadow-3xs" 
                  : "bg-slate-50/50 text-slate-400 border-slate-100 opacity-70"
              }`}
            >
              <Apple size={16} className={`${schoolIdentity?.iosUrl ? "text-sky-500 drop-shadow-[0_0_4px_rgba(14,165,233,0.4)] group-hover:scale-110" : "text-sky-300/60"} transition-transform stroke-[2.5]`} />
              <span className="text-[8.5px]">iOS Apple</span>
            </a>
          </div>
        </div>
        </div>
      </div>

      {/* Right Column: SPP Checklist / Deposits Form & History */}
      <div
        className={`flex-1 min-w-0 w-full transition-all duration-300 ease-in-out ${mobileTab === 'beranda' ? 'block' : 'hidden md:block'} flex flex-col gap-4`}
      >
        {currentStudent ? (
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm flex flex-col h-full"
          >
            {/* Mobile 4x2 Menu Grid (Khusus Mobile: 4 Horizontal x 2 Vertikal = 8 Menu, Kartu QR dipindah ke Menu Lainnya) */}
            <div className="block md:hidden p-3.5 bg-gradient-to-b from-slate-50/90 to-white border-b border-slate-200">
              <div className="flex items-center justify-between mb-3 px-1">
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-indigo-600 animate-pulse" />
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                    Menu Siswa
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={onRefresh}
                    disabled={isLoading}
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 bg-white transition-colors cursor-pointer"
                    title="Refresh Data"
                  >
                    <RefreshCw size={12} className={isLoading ? 'animate-spin' : ''} />
                  </button>
                  <button
                    onClick={async () => {
                      const confirmReset = window.confirm("Bersihkan cache lokal & muat ulang paksa aplikasi untuk menarik data terbaru?");
                      if (!confirmReset) return;
                      try {
                        if ('caches' in window) {
                          const cacheNames = await caches.keys();
                          await Promise.all(cacheNames.map(name => caches.delete(name)));
                        }
                        sessionStorage.clear();
                        window.location.href = window.location.pathname + '?_bust=' + Date.now() + window.location.hash;
                      } catch (e) {
                        window.location.reload();
                      }
                    }}
                    className="px-2 py-1 text-[9.5px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg border border-amber-200/70 flex items-center gap-1 cursor-pointer transition-colors"
                    title="Hapus Cache"
                  >
                    <Smartphone size={10} className="text-amber-600 animate-pulse" />
                    <span>Cache</span>
                  </button>
                </div>
              </div>

              {/* 4 Horizontal x 2 Vertikal (Tepat 8 Menu Beranda) */}
              <div className="grid grid-cols-4 gap-y-3.5 gap-x-2">
                {/* 1. Tagihan SPP */}
                <button
                  id="mobile-menu-spp"
                  type="button"
                  onClick={() => setActiveTab('spp')}
                  className="flex flex-col items-center justify-start text-center group cursor-pointer focus:outline-none transition-all active:scale-95"
                >
                  <div className={`relative w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-xs ${
                    activeTab === 'spp'
                      ? 'bg-gradient-to-br from-indigo-600 to-indigo-700 text-white ring-2 ring-indigo-600 ring-offset-2 scale-105 shadow-md shadow-indigo-500/25'
                      : 'bg-indigo-50 text-indigo-600 border border-indigo-100/80 group-hover:bg-indigo-100/70'
                  }`}>
                    <CreditCard className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <span className={`text-[10px] leading-tight text-center mt-1.5 transition-colors line-clamp-1 max-w-[76px] ${
                    activeTab === 'spp' ? 'font-extrabold text-indigo-700' : 'font-semibold text-slate-700'
                  }`}>
                    Tagihan SPP
                  </span>
                  {activeTab === 'spp' && (
                    <span className="w-3.5 h-0.5 bg-indigo-600 rounded-full mt-0.5 animate-fade-in" />
                  )}
                </button>

                {/* 2. Tabungan */}
                <button
                  id="mobile-menu-tabungan"
                  type="button"
                  onClick={() => setActiveTab('tabungan')}
                  className="flex flex-col items-center justify-start text-center group cursor-pointer focus:outline-none transition-all active:scale-95"
                >
                  <div className={`relative w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-xs ${
                    activeTab === 'tabungan'
                      ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white ring-2 ring-emerald-600 ring-offset-2 scale-105 shadow-md shadow-emerald-500/25'
                      : 'bg-emerald-50 text-emerald-600 border border-emerald-100/80 group-hover:bg-emerald-100/70'
                  }`}>
                    <Wallet className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <span className={`text-[10px] leading-tight text-center mt-1.5 transition-colors line-clamp-1 max-w-[76px] ${
                    activeTab === 'tabungan' ? 'font-extrabold text-emerald-700' : 'font-semibold text-slate-700'
                  }`}>
                    Tabungan
                  </span>
                  {activeTab === 'tabungan' && (
                    <span className="w-3.5 h-0.5 bg-emerald-600 rounded-full mt-0.5 animate-fade-in" />
                  )}
                </button>

                {/* 3. Tagihan Lain */}
                <button
                  id="mobile-menu-pembayaran-lain"
                  type="button"
                  onClick={() => setActiveTab('pembayaran_lain')}
                  className="flex flex-col items-center justify-start text-center group cursor-pointer focus:outline-none transition-all active:scale-95"
                >
                  <div className={`relative w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-xs ${
                    activeTab === 'pembayaran_lain'
                      ? 'bg-gradient-to-br from-blue-500 to-cyan-600 text-white ring-2 ring-blue-600 ring-offset-2 scale-105 shadow-md shadow-blue-500/25'
                      : 'bg-blue-50 text-blue-600 border border-blue-100/80 group-hover:bg-blue-100/70'
                  }`}>
                    <Banknote className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <span className={`text-[10px] leading-tight text-center mt-1.5 transition-colors line-clamp-1 max-w-[76px] ${
                    activeTab === 'pembayaran_lain' ? 'font-extrabold text-blue-700' : 'font-semibold text-slate-700'
                  }`}>
                    Tagihan Lain
                  </span>
                  {activeTab === 'pembayaran_lain' && (
                    <span className="w-3.5 h-0.5 bg-blue-600 rounded-full mt-0.5 animate-fade-in" />
                  )}
                </button>

                {/* 4. Rapor Nilai */}
                <button
                  id="mobile-menu-rapor"
                  type="button"
                  onClick={() => setActiveTab('rapor')}
                  className="flex flex-col items-center justify-start text-center group cursor-pointer focus:outline-none transition-all active:scale-95"
                >
                  <div className={`relative w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-xs ${
                    activeTab === 'rapor'
                      ? 'bg-gradient-to-br from-purple-500 to-indigo-600 text-white ring-2 ring-purple-600 ring-offset-2 scale-105 shadow-md shadow-purple-500/25'
                      : 'bg-purple-50 text-purple-600 border border-purple-100/80 group-hover:bg-purple-100/70'
                  }`}>
                    <GraduationCap className="w-5 h-5 stroke-[2.2]" />
                    {(reportReleaseConfig.midtermReleased || reportReleaseConfig.finalReleased) && (
                      <span className="absolute -top-1 -right-1 h-3 w-3 rounded-full bg-emerald-400 border-2 border-white animate-pulse" />
                    )}
                  </div>
                  <span className={`text-[10px] leading-tight text-center mt-1.5 transition-colors line-clamp-1 max-w-[76px] ${
                    activeTab === 'rapor' ? 'font-extrabold text-purple-700' : 'font-semibold text-slate-700'
                  }`}>
                    Rapor Nilai
                  </span>
                  {activeTab === 'rapor' && (
                    <span className="w-3.5 h-0.5 bg-purple-600 rounded-full mt-0.5 animate-fade-in" />
                  )}
                </button>

                {/* 5. Jadwal Pelajaran */}
                <button
                  id="mobile-menu-jadwal"
                  type="button"
                  onClick={() => setActiveTab('jadwal')}
                  className="flex flex-col items-center justify-start text-center group cursor-pointer focus:outline-none transition-all active:scale-95"
                >
                  <div className={`relative w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-xs ${
                    activeTab === 'jadwal'
                      ? 'bg-gradient-to-br from-amber-500 to-orange-600 text-white ring-2 ring-amber-600 ring-offset-2 scale-105 shadow-md shadow-amber-500/25'
                      : 'bg-amber-50 text-amber-600 border border-amber-100/80 group-hover:bg-amber-100/70'
                  }`}>
                    <Calendar className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <span className={`text-[10px] leading-tight text-center mt-1.5 transition-colors line-clamp-1 max-w-[76px] ${
                    activeTab === 'jadwal' ? 'font-extrabold text-amber-700' : 'font-semibold text-slate-700'
                  }`}>
                    Jadwal
                  </span>
                  {activeTab === 'jadwal' && (
                    <span className="w-3.5 h-0.5 bg-amber-600 rounded-full mt-0.5 animate-fade-in" />
                  )}
                </button>

                {/* 6. Presensi / Kehadiran */}
                <button
                  id="mobile-menu-absensi"
                  type="button"
                  onClick={() => setActiveTab('absensi')}
                  className="flex flex-col items-center justify-start text-center group cursor-pointer focus:outline-none transition-all active:scale-95"
                >
                  <div className={`relative w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-xs ${
                    activeTab === 'absensi'
                      ? 'bg-gradient-to-br from-rose-500 to-pink-600 text-white ring-2 ring-rose-600 ring-offset-2 scale-105 shadow-md shadow-rose-500/25'
                      : 'bg-rose-50 text-rose-600 border border-rose-100/80 group-hover:bg-rose-100/70'
                  }`}>
                    <CalendarRange className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <span className={`text-[10px] leading-tight text-center mt-1.5 transition-colors line-clamp-1 max-w-[76px] ${
                    activeTab === 'absensi' ? 'font-extrabold text-rose-700' : 'font-semibold text-slate-700'
                  }`}>
                    Presensi
                  </span>
                  {activeTab === 'absensi' && (
                    <span className="w-3.5 h-0.5 bg-rose-600 rounded-full mt-0.5 animate-fade-in" />
                  )}
                </button>

                {/* 7. Catatan Siswa */}
                <button
                  id="mobile-menu-jurnal-catatan"
                  type="button"
                  onClick={() => setActiveTab('jurnal_catatan')}
                  className="flex flex-col items-center justify-start text-center group cursor-pointer focus:outline-none transition-all active:scale-95"
                >
                  <div className={`relative w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-xs ${
                    activeTab === 'jurnal_catatan'
                      ? 'bg-gradient-to-br from-teal-500 to-emerald-600 text-white ring-2 ring-teal-600 ring-offset-2 scale-105 shadow-md shadow-teal-500/25'
                      : 'bg-teal-50 text-teal-600 border border-teal-100/80 group-hover:bg-teal-100/70'
                  }`}>
                    <ClipboardList className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <span className={`text-[10px] leading-tight text-center mt-1.5 transition-colors line-clamp-1 max-w-[76px] ${
                    activeTab === 'jurnal_catatan' ? 'font-extrabold text-teal-700' : 'font-semibold text-slate-700'
                  }`}>
                    Catatan Siswa
                  </span>
                  {activeTab === 'jurnal_catatan' && (
                    <span className="w-3.5 h-0.5 bg-teal-600 rounded-full mt-0.5 animate-fade-in" />
                  )}
                </button>

                {/* 8. Buku Induk */}
                <button
                  id="mobile-menu-buku-induk"
                  type="button"
                  onClick={() => setActiveTab('buku_induk')}
                  className="flex flex-col items-center justify-start text-center group cursor-pointer focus:outline-none transition-all active:scale-95"
                >
                  <div className={`relative w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-xs ${
                    activeTab === 'buku_induk'
                      ? 'bg-gradient-to-br from-slate-700 to-slate-900 text-white ring-2 ring-slate-800 ring-offset-2 scale-105 shadow-md shadow-slate-800/25'
                      : 'bg-slate-100 text-slate-600 border border-slate-200/80 group-hover:bg-slate-200/70'
                  }`}>
                    <BookOpen className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <span className={`text-[10px] leading-tight text-center mt-1.5 transition-colors line-clamp-1 max-w-[76px] ${
                    activeTab === 'buku_induk' ? 'font-extrabold text-slate-800' : 'font-semibold text-slate-700'
                  }`}>
                    Buku Induk
                  </span>
                  {activeTab === 'buku_induk' && (
                    <span className="w-3.5 h-0.5 bg-slate-800 rounded-full mt-0.5 animate-fade-in" />
                  )}
                </button>
              </div>
            </div>

            {/* Banner Khusus jika Kartu QR dibuka dari Menu Lainnya */}
            {activeTab === 'kartu_qr' && (
              <div className="md:hidden mx-4 mt-3 p-3 bg-gradient-to-r from-cyan-50 to-blue-50 border border-cyan-200 rounded-2xl flex items-center justify-between shadow-xs">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-cyan-600 text-white flex items-center justify-center shadow-xs">
                    <QrCode size={18} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900 leading-tight">Sistem Kartu QR Siswa</p>
                    <p className="text-[10px] text-cyan-700">Dibuka dari Menu Lainnya</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('spp')}
                  className="text-[10px] font-bold px-2.5 py-1.5 bg-white border border-slate-200 text-slate-700 hover:text-indigo-600 rounded-xl shadow-3xs cursor-pointer"
                >
                  Ke Tagihan SPP
                </button>
              </div>
            )}

            {/* Banner Khusus jika Ujian Online (CBT) dibuka dari Menu Lainnya */}
            {activeTab === 'ujian_online' && (
              <div className="md:hidden mx-4 mt-3 p-3 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-2xl flex items-center justify-between shadow-xs">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#185abd] text-white flex items-center justify-center shadow-xs">
                    <Award size={18} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900 leading-tight">Ujian Online (CBT)</p>
                    <p className="text-[10px] text-[#185abd]">Dibuka dari Menu Lainnya</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('spp')}
                  className="text-[10px] font-bold px-2.5 py-1.5 bg-white border border-slate-200 text-slate-700 hover:text-indigo-600 rounded-xl shadow-3xs cursor-pointer"
                >
                  Ke Tagihan SPP
                </button>
              </div>
            )}

            {/* Desktop Folder Header Tabs */}
            <div className="hidden md:flex bg-slate-50 border-b border-slate-200 px-4 md:px-6 py-2 flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex gap-5 md:gap-4 items-center overflow-x-auto scrollbar-thin pb-1.5 -mb-1.5 w-full sm:w-auto flex-nowrap justify-start select-none touch-pan-x">
                <button
                  id="tab-spp"
                  onClick={() => setActiveTab('spp')}
                  className={`py-2 px-3 md:py-3 md:px-1 font-bold text-[11px] uppercase tracking-wider border-b-2 transition-all cursor-pointer flex items-center justify-center gap-2 focus:outline-none shrink-0 whitespace-nowrap ${
                    activeTab === 'spp'
                      ? 'border-indigo-600 text-slate-905 font-extrabold'
                      : 'border-transparent text-slate-500 hover:text-indigo-600'
                  }`}
                  title={`Pembayaran SPP ${selectedAcademicYear ? `(TA ${selectedAcademicYear})` : ''}`}
                >
                  <div className={`p-2 rounded-xl transition-all flex items-center justify-center ${
                    activeTab === 'spp'
                      ? 'bg-indigo-100 text-indigo-705 shadow-xs ring-1 ring-indigo-200/50'
                      : 'bg-indigo-50/50 text-indigo-400/80 hover:bg-indigo-100/50 hover:text-indigo-600'
                  } md:bg-transparent md:p-0 md:shadow-none md:ring-0 md:text-inherit`}>
                    <CreditCard className="w-5 h-5 md:w-3.5 md:h-3.5 shrink-0" />
                  </div>
                  <span className="hidden md:inline">Pembayaran SPP {selectedAcademicYear ? `(TA ${selectedAcademicYear})` : ''}</span>
                </button>
                <button
                  id="tab-tabungan"
                  onClick={() => setActiveTab('tabungan')}
                  className={`py-2 px-3 md:py-3 md:px-1 font-bold text-[11px] uppercase tracking-wider border-b-2 transition-all cursor-pointer flex items-center justify-center gap-2 focus:outline-none shrink-0 whitespace-nowrap ${
                    activeTab === 'tabungan'
                      ? 'border-emerald-600 text-emerald-705 font-extrabold'
                      : 'border-transparent text-slate-500 hover:text-emerald-600'
                  }`}
                  title="Metode Tabungan & Setoran"
                >
                  <div className={`p-2 rounded-xl transition-all flex items-center justify-center ${
                    activeTab === 'tabungan'
                      ? 'bg-emerald-100 text-emerald-705 shadow-xs ring-1 ring-emerald-200/50'
                      : 'bg-emerald-50/50 text-emerald-400/80 hover:bg-emerald-100/50 hover:text-emerald-600'
                  } md:bg-transparent md:p-0 md:shadow-none md:ring-0 md:text-inherit`}>
                    <Wallet className="w-5 h-5 md:w-3.5 md:h-3.5 shrink-0" />
                  </div>
                  <span className="hidden md:inline">Metode Tabungan & Setoran</span>
                </button>
                <button
                  id="tab-pembayaran-lain"
                  onClick={() => setActiveTab('pembayaran_lain')}
                  className={`py-2 px-3 md:py-3 md:px-1 font-bold text-[11px] uppercase tracking-wider border-b-2 transition-all cursor-pointer flex items-center justify-center gap-2 focus:outline-none shrink-0 whitespace-nowrap ${
                    activeTab === 'pembayaran_lain'
                      ? 'border-blue-600 text-blue-705 font-extrabold'
                      : 'border-transparent text-slate-500 hover:text-blue-600'
                  }`}
                  title="Pembayaran Lain-lain"
                >
                  <div className={`p-2 rounded-xl transition-all flex items-center justify-center ${
                    activeTab === 'pembayaran_lain'
                      ? 'bg-blue-100 text-blue-705 shadow-xs ring-1 ring-blue-200/50'
                      : 'bg-blue-50/50 text-blue-400/80 hover:bg-blue-100/50 hover:text-blue-600'
                  } md:bg-transparent md:p-0 md:shadow-none md:ring-0 md:text-inherit`}>
                    <Banknote className="w-5 h-5 md:w-3.5 md:h-3.5 shrink-0" />
                  </div>
                  <span className="hidden md:inline">Pembayaran Lain-lain</span>
                </button>
                <button
                  id="tab-absensi"
                  onClick={() => setActiveTab('absensi')}
                  className={`py-2 px-3 md:py-3 md:px-1 font-bold text-[11px] uppercase tracking-wider border-b-2 transition-all cursor-pointer flex items-center justify-center gap-2 focus:outline-none shrink-0 whitespace-nowrap ${
                    activeTab === 'absensi'
                      ? 'border-amber-500 text-amber-705 font-extrabold'
                      : 'border-transparent text-slate-500 hover:text-amber-500'
                  }`}
                  title="Sistem Absensi Kehadiran"
                >
                  <div className={`p-2 rounded-xl transition-all flex items-center justify-center ${
                    activeTab === 'absensi'
                      ? 'bg-amber-100 text-amber-600 shadow-xs ring-1 ring-amber-200/50'
                      : 'bg-amber-50/50 text-amber-400/80 hover:bg-amber-100/50 hover:text-amber-600'
                  } md:bg-transparent md:p-0 md:shadow-none md:ring-0 md:text-inherit`}>
                    <CalendarRange className="w-5 h-5 md:w-3.5 md:h-3.5 shrink-0" />
                  </div>
                  <span className="hidden md:inline">Sistem Absensi Kehadiran</span>
                </button>
                <button
                  id="tab-jadwal"
                  onClick={() => setActiveTab('jadwal')}
                  className={`py-2 px-3 md:py-3 md:px-1 font-bold text-[11px] uppercase tracking-wider border-b-2 transition-all cursor-pointer flex items-center justify-center gap-2 focus:outline-none shrink-0 whitespace-nowrap ${
                    activeTab === 'jadwal'
                      ? 'border-indigo-600 text-indigo-705 font-extrabold'
                      : 'border-transparent text-slate-500 hover:text-indigo-600'
                  }`}
                  title="Jadwal Pelajaran Siswa"
                >
                  <div className={`p-2 rounded-xl transition-all flex items-center justify-center ${
                    activeTab === 'jadwal'
                      ? 'bg-indigo-100 text-indigo-600 shadow-xs ring-1 ring-indigo-200/50'
                      : 'bg-indigo-50/50 text-indigo-400/80 hover:bg-indigo-100/50 hover:text-indigo-600'
                  } md:bg-transparent md:p-0 md:shadow-none md:ring-0 md:text-inherit`}>
                    <Calendar className="w-5 h-5 md:w-3.5 md:h-3.5 shrink-0" />
                  </div>
                  <span className="hidden md:inline">Jadwal Pelajaran</span>
                </button>
                <button
                  id="tab-kartu-qr"
                  onClick={() => setActiveTab('kartu_qr')}
                  className={`py-2 px-3 md:py-3 md:px-1 font-bold text-[11px] uppercase tracking-wider border-b-2 transition-all cursor-pointer flex items-center justify-center gap-2 focus:outline-none shrink-0 whitespace-nowrap ${
                    activeTab === 'kartu_qr'
                      ? 'border-indigo-600 text-indigo-705 font-extrabold'
                      : 'border-transparent text-slate-500 hover:text-indigo-600'
                  }`}
                  title="Kartu QR Pembayaran Siswa"
                >
                  <div className={`p-2 rounded-xl transition-all flex items-center justify-center ${
                    activeTab === 'kartu_qr'
                      ? 'bg-indigo-100 text-indigo-755 shadow-xs ring-1 ring-indigo-200/50'
                      : 'bg-indigo-50/50 text-indigo-400/80 hover:bg-indigo-100/50 hover:text-indigo-600'
                  } md:bg-transparent md:p-0 md:shadow-none md:ring-0 md:text-inherit`}>
                    <QrCode className="w-5 h-5 md:w-3.5 md:h-3.5 shrink-0" />
                  </div>
                  <span className="hidden md:inline">Kartu QR Pembayaran</span>
                </button>
                <button
                  id="tab-jurnal-catatan"
                  onClick={() => setActiveTab('jurnal_catatan')}
                  className={`py-2 px-3 md:py-3 md:px-1 font-bold text-[11px] uppercase tracking-wider border-b-2 transition-all cursor-pointer flex items-center justify-center gap-2 focus:outline-none shrink-0 whitespace-nowrap ${
                    activeTab === 'jurnal_catatan'
                      ? 'border-rose-600 text-rose-705 font-extrabold'
                      : 'border-transparent text-slate-500 hover:text-rose-600'
                  }`}
                  title="Jurnal Catatan Perkembangan, Pelanggaran, dan Bimbingan Siswa"
                >
                  <div className={`p-2 rounded-xl transition-all flex items-center justify-center ${
                    activeTab === 'jurnal_catatan'
                      ? 'bg-rose-100 text-rose-700 shadow-xs ring-1 ring-rose-200/50'
                      : 'bg-rose-50/50 text-rose-400/80 hover:bg-rose-100/50 hover:text-rose-600'
                  } md:bg-transparent md:p-0 md:shadow-none md:ring-0 md:text-inherit`}>
                    <ClipboardList className="w-5 h-5 md:w-3.5 md:h-3.5 shrink-0" />
                  </div>
                  <span className="hidden md:inline">Jurnal & Catatan</span>
                </button>
                <button
                  id="tab-buku-induk"
                  onClick={() => setActiveTab('buku_induk')}
                  className={`py-2 px-3 md:py-3 md:px-1 font-bold text-[11px] uppercase tracking-wider border-b-2 transition-all cursor-pointer flex items-center justify-center gap-2 focus:outline-none shrink-0 whitespace-nowrap ${
                    activeTab === 'buku_induk'
                      ? 'border-indigo-600 text-indigo-705 font-extrabold'
                      : 'border-transparent text-slate-500 hover:text-indigo-600'
                  }`}
                  title="Buku Induk Digital"
                >
                  <div className={`p-2 rounded-xl transition-all flex items-center justify-center ${
                    activeTab === 'buku_induk'
                      ? 'bg-indigo-100 text-indigo-750 shadow-xs ring-1 ring-indigo-200/50'
                      : 'bg-indigo-50/50 text-indigo-400/80 hover:bg-indigo-100/50 hover:text-indigo-600'
                  } md:bg-transparent md:p-0 md:shadow-none md:ring-0 md:text-inherit`}>
                    <BookOpen className="w-5 h-5 md:w-3.5 md:h-3.5 shrink-0" />
                  </div>
                  <span className="hidden md:inline">Buku Induk Digital</span>
                </button>
                <button
                  id="tab-rapor"
                  onClick={() => setActiveTab('rapor')}
                  className={`py-2 px-3 md:py-3 md:px-1 font-bold text-[11px] uppercase tracking-wider border-b-2 transition-all cursor-pointer flex items-center justify-center gap-2 focus:outline-none shrink-0 whitespace-nowrap ${
                    activeTab === 'rapor'
                      ? 'border-purple-600 text-purple-700 font-extrabold'
                      : 'border-transparent text-slate-500 hover:text-purple-600'
                  }`}
                  title="Rapor Hasil Belajar Kurikulum Merdeka (Tengah & Akhir Semester)"
                >
                  <div className={`p-2 rounded-xl transition-all flex items-center justify-center relative ${
                    activeTab === 'rapor'
                      ? 'bg-purple-100 text-purple-700 shadow-xs ring-1 ring-purple-200/50'
                      : 'bg-purple-50/50 text-purple-400/80 hover:bg-purple-100/50 hover:text-purple-600'
                  } md:bg-transparent md:p-0 md:shadow-none md:ring-0 md:text-inherit`}>
                    <GraduationCap className="w-5 h-5 md:w-3.5 md:h-3.5 shrink-0" />
                    {(reportReleaseConfig.midtermReleased || reportReleaseConfig.finalReleased) && (
                      <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-500 animate-pulse md:hidden" />
                    )}
                  </div>
                  <span className="hidden md:inline">Rapor Hasil Belajar</span>
                  {(reportReleaseConfig.midtermReleased || reportReleaseConfig.finalReleased) && (
                    <span className="hidden md:inline-flex items-center px-1.5 py-0.2 rounded-full text-[9px] font-black bg-emerald-100 text-emerald-800">
                      Dirilis
                    </span>
                  )}
                </button>
                <button
                  id="tab-ujian-online"
                  onClick={() => setActiveTab('ujian_online')}
                  className={`py-2 px-3 md:py-3 md:px-1 font-bold text-[11px] uppercase tracking-wider border-b-2 transition-all cursor-pointer flex items-center justify-center gap-2 focus:outline-none shrink-0 whitespace-nowrap ${
                    activeTab === 'ujian_online'
                      ? 'border-[#185abd] text-[#185abd] font-extrabold'
                      : 'border-transparent text-slate-500 hover:text-[#185abd]'
                  }`}
                  title="Portal Ujian Online (CBT) - Otomatis Aktif Sesuai Jadwal WIB & Radius GPS"
                >
                  <div className={`p-2 rounded-xl transition-all flex items-center justify-center ${
                    activeTab === 'ujian_online'
                      ? 'bg-blue-100 text-[#185abd] shadow-xs ring-1 ring-blue-200/50'
                      : 'bg-blue-50/50 text-blue-500/80 hover:bg-blue-100/50 hover:text-[#185abd]'
                  } md:bg-transparent md:p-0 md:shadow-none md:ring-0 md:text-inherit`}>
                    <Award className="w-5 h-5 md:w-3.5 md:h-3.5 shrink-0" />
                  </div>
                  <span className="hidden md:inline">Ujian Online (CBT)</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 sm:self-center shrink-0">
                <button
                  onClick={onRefresh}
                  disabled={isLoading}
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
                  title="Refresh Sinkronisasi Data"
                >
                  <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
                </button>
                <button
                  onClick={async () => {
                    const confirmReset = window.confirm("Bersihkan cache lokal & muat ulang paksa aplikasi untuk menarik data terbaru?");
                    if (!confirmReset) return;
                    try {
                      if ('caches' in window) {
                        const cacheNames = await caches.keys();
                        await Promise.all(cacheNames.map(name => caches.delete(name)));
                      }
                      sessionStorage.clear();
                      window.location.href = window.location.pathname + '?_bust=' + Date.now() + window.location.hash;
                    } catch (e) {
                      console.error("Gagal membersihkan cache:", e);
                      window.location.reload();
                    }
                  }}
                  className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg border border-amber-200/60 transition-colors flex items-center gap-1 cursor-pointer"
                  title="Gunakan ini jika data Anda terlambat terupdate di HP/Browser"
                >
                  <Smartphone size={11} className="animate-pulse text-amber-600" />
                  <span>Hapus Cache</span>
                </button>
              </div>
            </div>

            {/* Panel Tab Core Content */}
            <div className="p-6 flex-1">
              {activeTab === 'ujian_online' && currentStudent && (
                <OnlineExamStudentPortal
                  student={currentStudent}
                  onExamSubmitted={() => {
                    setTimeout(() => {
                      onRefresh();
                    }, 3500);
                  }}
                />
              )}

              {activeTab === 'spp' && (
                <div>
                  {midtransStatus?.isDisabled && (
                    <div className="mb-4 p-3.5 bg-rose-50 border border-rose-150 rounded-xl flex items-start gap-2.5 text-rose-900 shadow-3xs animate-fade-in text-xs shrink-0">
                      <Info size={14} className="text-rose-600 shrink-0 mt-0.5 animate-pulse" />
                      <div>
                        <span className="font-extrabold text-rose-950 block">⚠️ Pembayaran Online Midtrans Dinonaktifkan Sementara</span>
                        <p className="m-0 text-slate-500 font-medium mt-0.5 leading-relaxed">
                          Sistem pembayaran SPP online via gerbang pembayaran elektronik Midtrans dibatalkan/dinonaktifkan sementara oleh Administrator demi kelancaran rekonsiliasi manual kas keuangan sekolah. Sementara waktu, silakan melakukan pembayaran tunai langsung di loket Teller SMP Maarif NU Pandaan.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="font-bold text-slate-800 text-sm">Tagihan SPP Bulanan Siswa</h4>
                      <p className="text-slate-550 text-xs mt-0.5">
                        Besaran SPP sebesar Rp {sppRateAmount.toLocaleString('id-ID')},- / bulan wajib diselesaikan sebelum tanggal 10.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 self-start sm:self-center">
                      {academicYears.length > 1 && (
                        <div className="flex items-center gap-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 px-2 py-1 rounded border border-slate-200/80 transition-colors">
                          <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">TA:</span>
                          <select
                            id="ta-selector"
                            value={selectedAcademicYear}
                            onChange={(e) => setSelectedAcademicYear(e.target.value)}
                            className="text-[10px] bg-transparent font-bold text-slate-800 border-none p-0 outline-none focus:ring-0 cursor-pointer"
                          >
                            {academicYears.map(year => (
                              <option key={year} value={year}>{year}</option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div className="flex gap-2 text-[10px]">
                        <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded border border-emerald-100 font-bold">
                          Lunas: {paidBillsCount}
                        </span>
                        <span className="px-2.5 py-1 bg-indigo-50 text-indigo-700 rounded border border-indigo-100 font-bold">
                          Belum: {unpaidBillsCount}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Quick Select Multiple Months Option */}
                  {!midtransStatus?.isDisabled && unpaidBillsCount > 0 && (
                    <div className="mb-5 p-4.5 bg-indigo-50/40 border border-indigo-100 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-fade-in">
                      <div className="text-left">
                        <span className="text-[10px] font-extrabold text-indigo-650 uppercase tracking-wider block mb-1">
                          ⚡ Bayar SPP Sekaligus (Multi-Bulan)
                        </span>
                        <p className="text-[11.5px] text-slate-550 font-semibold leading-normal">
                          Butuh membayar beberapa bulan sekaligus? Pilih opsi di bawah untuk otomatis mencentang tagihan terlama Anda ke keranjang pembayaran online.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 select-none shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSelectMultipleMonths(3)}
                          className="px-3 py-1.5 text-[10px] font-extrabold bg-white border border-slate-200 text-indigo-600 hover:bg-indigo-50 hover:border-indigo-200 rounded-lg transition-all cursor-pointer shadow-3xs"
                        >
                          3 Bulan
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectMultipleMonths(6)}
                          className="px-3 py-1.5 text-[10px] font-extrabold bg-white border border-slate-200 text-indigo-600 hover:bg-indigo-50 hover:border-indigo-200 rounded-lg transition-all cursor-pointer shadow-3xs"
                        >
                          6 Bulan
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectMultipleMonths(12)}
                          className="px-3 py-1.5 text-[10px] font-extrabold bg-white border border-slate-200 text-indigo-600 hover:bg-indigo-50 hover:border-indigo-200 rounded-lg transition-all cursor-pointer shadow-3xs"
                        >
                          1 Tahun (12 Bln)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectMultipleMonths(-1)}
                          className="px-3 py-1.5 text-[10px] font-extrabold bg-indigo-600 border border-transparent text-white hover:bg-indigo-750 rounded-lg transition-all cursor-pointer shadow-xs"
                        >
                          Semua Sisa ({unpaidBillsCount})
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Desktop Table View */}
                  <div className="hidden md:block border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 text-slate-400 uppercase font-bold tracking-widest text-[9px] border-b border-slate-200">
                          {!midtransStatus?.isDisabled && (
                            <th className="px-4 py-3 w-12 text-center whitespace-nowrap">
                              <span className="inline-flex items-center justify-center gap-1" title="Masukkan ke Keranjang Multi-Pembayaran">
                                <ShoppingCart size={12} className="text-indigo-500" />
                              </span>
                            </th>
                          )}
                          <th className="px-5 py-3 whitespace-nowrap">Bulan / Periode</th>
                          <th className="px-5 py-3 text-right whitespace-nowrap">Nominal</th>
                          <th className="px-5 py-3 text-center whitespace-nowrap">Status</th>
                          <th className="px-5 py-3 text-right whitespace-nowrap">Aksi Pembayaran</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredBills.map((bill) => {
                          const isPaid = bill.status === 'paid';
                          const isWaived = bill.status === 'waived';
                          const isPending = bill.status === 'pending';
                          const isCurrentlyActive = checkIsBillActive(bill, bills);
                          const isInCart = cartBillIds.includes(bill.id);

                          return (
                            <tr key={bill.id} className={`hover:bg-slate-50 transition-colors ${!isCurrentlyActive && !isPaid && !isWaived ? 'opacity-60 bg-slate-50/50' : ''} ${isInCart ? 'bg-indigo-50/40' : ''}`}>
                              {!midtransStatus?.isDisabled && (
                                <td className="px-4 py-3.5 text-center whitespace-nowrap">
                                  {(!isPaid && !isWaived && isCurrentlyActive) ? (
                                    <button
                                      type="button"
                                      id={`cart-checkbox-${bill.id}`}
                                      onClick={() => handleToggleCart(bill.id)}
                                      aria-pressed={isInCart}
                                      className={`relative inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-all cursor-pointer ${
                                        isInCart
                                          ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm shadow-indigo-200 scale-105'
                                          : 'bg-white border-slate-200 text-slate-500 hover:border-indigo-300 hover:text-indigo-600 hover:bg-indigo-50/50'
                                      }`}
                                      title={isInCart ? 'Hapus dari keranjang pembayaran' : 'Masukkan ke keranjang untuk bayar sekaligus'}
                                    >
                                      <ShoppingCart size={15} strokeWidth={2.2} />
                                      {isInCart && (
                                        <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-emerald-500 text-white flex items-center justify-center ring-2 ring-white">
                                          <Check size={8} strokeWidth={3.5} />
                                        </span>
                                      )}
                                    </button>
                                  ) : (
                                    <span className="text-slate-300 font-bold">-</span>
                                  )}
                                </td>
                              )}
                              <td className="px-5 py-3.5 font-semibold text-slate-850 whitespace-nowrap">
                                <div className="flex flex-col gap-0.5">
                                  <span className={!isCurrentlyActive && !isPaid && !isWaived ? 'text-slate-400 font-normal' : ''}>{bill.month} {bill.year}</span>
                                  {selectedAcademicYear && getAcademicYearOfBill(bill) !== selectedAcademicYear && (
                                    <span className="inline-block text-[8px] bg-rose-50 text-rose-600 font-bold px-1.5 py-0.5 rounded border border-rose-100 max-w-max uppercase tracking-wider mt-1.5 animate-pulse">
                                      Tunggakan TA {getAcademicYearOfBill(bill)}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className={`px-5 py-3.5 text-right font-bold whitespace-nowrap ${!isCurrentlyActive && !isPaid && !isWaived ? 'text-slate-400' : 'text-slate-800'}`}>
                                Rp {bill.amount.toLocaleString('id-ID')}
                              </td>
                              <td className="px-5 py-3.5 text-center whitespace-nowrap">
                                {isPaid ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[10px] font-bold tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-100 uppercase">
                                    <Check size={10} strokeWidth={3} /> Lunas
                                  </span>
                                ) : isWaived ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[10px] font-bold tracking-wider bg-indigo-50 text-indigo-705 border border-indigo-100 uppercase">
                                    {bill.achievementType === 'non-prestasi'
                                      ? "🤝 BEBAS SPP (DILUAR PRESTASI)"
                                      : bill.achievementType === 'kebijakan'
                                      ? "📜 BEBAS SPP (KEBIJAKAN)"
                                      : "🏆 BEBAS SPP (PRESTASI)"}
                                  </span>
                                ) : isPending ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[10px] font-bold tracking-wider bg-amber-50 text-amber-700 border border-amber-100 uppercase animate-pulse">
                                    <Clock size={10} /> Pending
                                  </span>
                                ) : !isCurrentlyActive ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-500 border border-slate-200 uppercase">
                                    <Lock size={10} /> Belum Aktif
                                  </span>
                                ) : isSppBillOverdue(bill) ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[10px] font-bold tracking-wider bg-rose-50 text-rose-700 border border-rose-100 uppercase animate-pulse">
                                    Menunggak ⚠️
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[10px] font-bold tracking-wider bg-amber-50 text-amber-700 border border-amber-100 uppercase">
                                    Belum Bayar
                                  </span>
                                )}
                              </td>
                              <td className="px-5 py-3.5 text-right whitespace-nowrap">
                                {isPaid ? (
                                  <div className="flex items-center justify-end gap-2 text-right">
                                    <div className="text-[10px] text-slate-400">
                                      <span className="block font-semibold text-slate-600">{bill.paymentMethod}</span>
                                      <span className="block font-mono text-[9px] mt-0.5">
                                        {new Date(bill.paidAt || '').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setReceiptToPrint({ type: 'spp', detail: bill, student: currentStudent! })}
                                      className="p-1.5 hover:bg-slate-100 text-indigo-600 hover:text-indigo-800 rounded-lg border border-slate-200 shadow-xs transition-colors cursor-pointer flex items-center justify-center shrink-0"
                                      title="Cetak & Unduh Invoice Kuitansi"
                                    >
                                      <Printer size={13} />
                                    </button>
                                  </div>
                                ) : isWaived ? (
                                  <div className="flex flex-col text-right leading-tight">
                                    <span className="text-[10px] font-bold text-indigo-650 uppercase">
                                      {bill.achievementType === 'non-prestasi'
                                        ? "Bebas SPP (Keringanan)"
                                        : bill.achievementType === 'kebijakan'
                                        ? "Bebas SPP (Kebijakan)"
                                        : "Prestasi Dibebaskan"}
                                    </span>
                                    <span className="text-[9px] text-slate-400 italic max-w-[150px] truncate block" title={bill.achievementDetail || "Pembebasan SPP"}>
                                      {bill.achievementDetail || (bill.achievementType === 'non-prestasi' ? "Keringanan Khusus" : "Apresiasi Prestasi")}
                                    </span>
                                  </div>
                                ) : !isCurrentlyActive ? (
                                  <button
                                    disabled
                                    className="px-3 py-1.5 font-bold rounded-lg text-[10px] uppercase tracking-wider bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed"
                                    title="SPP bulan berjalan harus dilunasi terlebih dahulu"
                                  >
                                    Nonaktif
                                  </button>
                                ) : (
                                  <button
                                    id={`pay-spp-${bill.id}`}
                                    onClick={() => onPaySpp(bill)}
                                    className={`px-3 py-1.5 font-bold rounded-lg text-[10px] uppercase tracking-wider shadow-sm transition-all focus:outline-none cursor-pointer ${
                                      isPending 
                                        ? 'bg-amber-500 hover:bg-amber-600 text-white' 
                                        : 'bg-indigo-600 hover:bg-indigo-750 text-white shadow-md shadow-indigo-100'
                                    }`}
                                  >
                                    {isPending ? 'Lanjutkan' : 'Bayar Online'}
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Mobile-Friendly Card List View */}
                  <div className="block md:hidden flex flex-col gap-3">
                    {filteredBills.map((bill) => {
                      const isPaid = bill.status === 'paid';
                      const isWaived = bill.status === 'waived';
                      const isPending = bill.status === 'pending';
                      const isCurrentlyActive = checkIsBillActive(bill, bills);
                      const isInCart = cartBillIds.includes(bill.id);

                      return (
                        <div key={`mob-${bill.id}`} className={`bg-white p-4 rounded-xl border shadow-xs flex flex-col gap-3.5 hover:border-slate-350 transition-colors ${!isCurrentlyActive && !isPaid && !isWaived ? 'opacity-60 bg-slate-50/50 border-slate-200' : isInCart ? 'border-indigo-300 bg-indigo-50/20' : 'border-slate-200'}`}>
                          <div className="flex justify-between items-start">
                            <div className="flex gap-2.5 items-center">
                              {!midtransStatus?.isDisabled && !isPaid && !isWaived && isCurrentlyActive && (
                                <button
                                  type="button"
                                  id={`cart-checkbox-mob-${bill.id}`}
                                  onClick={() => handleToggleCart(bill.id)}
                                  aria-pressed={isInCart}
                                  className={`relative inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-all cursor-pointer shrink-0 ${
                                    isInCart
                                      ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm shadow-indigo-200'
                                      : 'bg-slate-50 border-slate-200 text-slate-500 hover:border-indigo-300 hover:text-indigo-600 hover:bg-indigo-50/60'
                                  }`}
                                  title={isInCart ? 'Hapus dari keranjang pembayaran' : 'Masukkan ke keranjang untuk bayar sekaligus'}
                                >
                                  <ShoppingCart size={15} strokeWidth={2.2} />
                                  {isInCart && (
                                    <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-emerald-500 text-white flex items-center justify-center ring-2 ring-white">
                                      <Check size={8} strokeWidth={3.5} />
                                    </span>
                                  )}
                                </button>
                              )}
                              <div className="flex flex-col gap-1">
                              <span className={`font-bold text-sm leading-tight ${!isCurrentlyActive && !isPaid && !isWaived ? 'text-slate-400 font-normal' : 'text-slate-800'}`}>{bill.month} {bill.year}</span>
                              {selectedAcademicYear && getAcademicYearOfBill(bill) !== selectedAcademicYear && (
                                <span className="inline-block text-[8px] bg-rose-50 text-rose-600 font-bold px-1.5 py-0.5 rounded border border-rose-100 max-w-max uppercase tracking-wider animate-pulse">
                                  Tunggakan TA {getAcademicYearOfBill(bill)}
                                </span>
                              )}
                            </div>
                            </div>
                            <div className="text-right">
                              <span className={`block font-extrabold text-sm ${!isCurrentlyActive && !isPaid && !isWaived ? 'text-slate-400' : 'text-slate-900'}`}>
                                Rp {bill.amount.toLocaleString('id-ID')}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-3 border-t border-slate-100 gap-2">
                            <div>
                              {isPaid ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[9px] font-bold tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-100 uppercase">
                                  <Check size={9} strokeWidth={3} /> Lunas
                                </span>
                              ) : isWaived ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[9px] font-bold tracking-wider bg-indigo-50 text-indigo-705 border border-indigo-100 uppercase">
                                  🏆 Bebas SPP (Prestasi)
                                </span>
                              ) : isPending ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[9px] font-bold tracking-wider bg-amber-50 text-amber-700 border border-amber-100 uppercase animate-pulse">
                                  <Clock size={9} /> Pending
                                </span>
                              ) : !isCurrentlyActive ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-semibold bg-slate-100 text-slate-500 border border-slate-200 uppercase">
                                  <Lock size={9} /> Belum Aktif
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[9px] font-bold tracking-wider bg-rose-50 text-rose-700 border border-rose-100 uppercase animate-pulse">
                                  Belum Lunas
                                </span>
                              )}
                            </div>

                            <div className="flex items-center justify-end">
                              {isPaid ? (
                                <div className="flex items-center gap-2">
                                  <div className="text-right text-[9px] text-slate-400 leading-tight">
                                    <span className="block font-bold text-slate-600">{bill.paymentMethod}</span>
                                    <span className="block font-mono">
                                      {new Date(bill.paidAt || '').toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setReceiptToPrint({ type: 'spp', detail: bill, student: currentStudent! })}
                                    className="p-2 hover:bg-slate-100 text-indigo-600 hover:text-indigo-800 rounded-lg border border-slate-200 shadow-xs transition-colors cursor-pointer flex items-center justify-center shrink-0"
                                    title="Cetak & Unduh Invoice Kuitansi"
                                  >
                                    <Printer size={13} />
                                  </button>
                                </div>
                              ) : isWaived ? (
                                <span className="text-[9px] italic text-slate-500 max-w-[120px] truncate" title={bill.achievementDetail}>
                                  {bill.achievementDetail || "Apresiasi"}
                                </span>
                              ) : !isCurrentlyActive ? (
                                <button
                                  disabled
                                  className="px-4 py-2 font-black rounded-lg text-[10px] uppercase tracking-wider bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed flex items-center justify-center gap-1.5"
                                  title="SPP bulan berjalan harus dilunasi terlebih dahulu"
                                >
                                  Nonaktif
                                </button>
                              ) : (
                                <button
                                  id={`pay-spp-mob-${bill.id}`}
                                  onClick={() => onPaySpp(bill)}
                                  className={`px-4 py-2 font-black rounded-lg text-[10px] uppercase tracking-wider shadow-sm transition-all focus:outline-none cursor-pointer flex items-center justify-center gap-1.5 ${
                                    isPending 
                                      ? 'bg-amber-500 hover:bg-amber-600 text-white' 
                                      : 'bg-indigo-600 hover:bg-indigo-750 text-white shadow-md shadow-indigo-100'
                                  }`}
                                >
                                  {isPending ? 'Lanjutkan' : 'Bayar Sekarang'}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Manual Midtrans Verification Component */}
                  <div className="mt-8 p-5 bg-gradient-to-br from-slate-50 to-slate-100 rounded-2xl border border-slate-205 shadow-3xs text-left animate-fade-in">
                    <div className="flex items-start gap-3">
                      <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl border border-indigo-100 shrink-0">
                        <RefreshCw className="w-4 h-4 animate-pulse" />
                      </div>
                      <div className="flex-1">
                        <h5 className="font-extrabold text-slate-900 text-xs uppercase tracking-wider">
                          Sinkronisasi Mandiri Transaksi Midtrans
                        </h5>
                        <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                          Punya bukti bayar sukses dari Midtrans tetapi status tagihan belum berubah? Masukkan <strong>Order ID</strong> atau <strong>ID Transaksi Midtrans (UUID)</strong> di bawah ini untuk memicu sinkronisasi status real-time secara instan.
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-col sm:flex-row gap-2 max-w-xl">
                      <div className="relative flex-1">
                        <input
                          type="text"
                          id="input-manual-order-id"
                          placeholder="Contoh: SPP-B-178... atau UUID: a44d6803-902d..."
                          className="w-full text-xs bg-white text-slate-800 placeholder-slate-400 border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                          value={manualOrderId}
                          onChange={(e) => setManualOrderId(e.target.value)}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleManualVerify}
                        disabled={isManualVerifying || !manualOrderId.trim()}
                        className={`px-4 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider text-white transition-all cursor-pointer flex items-center justify-center gap-2 ${
                          isManualVerifying || !manualOrderId.trim()
                            ? 'bg-slate-400 cursor-not-allowed'
                            : 'bg-indigo-600 hover:bg-indigo-750 shadow-md shadow-indigo-100'
                        }`}
                      >
                        {isManualVerifying ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>Sinkronisasi...</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-3.5 h-3.5" />
                            <span>Sinkronkan</span>
                          </>
                        )}
                      </button>
                    </div>

                    {manualVerifyStatus && (
                      <div className={`mt-3 p-3.5 rounded-xl border text-xs flex items-start gap-2.5 shadow-3xs animate-fade-in ${
                        manualVerifyStatus.type === 'success'
                          ? 'bg-emerald-50 border-emerald-150 text-emerald-900'
                          : 'bg-rose-50 border-rose-150 text-rose-900'
                      }`}>
                        {manualVerifyStatus.type === 'success' ? (
                          <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <span className="font-extrabold block">
                            {manualVerifyStatus.type === 'success' ? 'Verifikasi Berhasil!' : 'Sinkronisasi Gagal'}
                          </span>
                          <p className="m-0 text-slate-600 mt-0.5 leading-relaxed font-medium">
                            {manualVerifyStatus.message}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'tabungan' && (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Tabungan Deposit Box */}
                  <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between shadow-sm">
                    <div>
                      <h4 className="font-bold text-slate-800 text-xs flex items-center gap-2">
                        <Landmark size={14} className="text-indigo-600" /> Setor Tabungan Online
                      </h4>
                      <p className="text-slate-500 text-[11px] mt-1 leading-relaxed">
                        Lakukan penambahan saldo tabungan siswa secara instan menggunakan Virtual Account atau QRIS Midtrans.
                      </p>
                    </div>

                    <div className="flex flex-col gap-2.5 mt-4">
                      {midtransStatus?.isDisabled ? (
                        <div className="p-4 bg-rose-50 border border-rose-150 rounded-xl flex flex-col gap-1.5 text-xs text-rose-900 leading-relaxed font-sans">
                          <span className="font-extrabold text-rose-950 flex items-center gap-1">⚠️ Fitur Online Nonaktif Sementara</span>
                          <p className="m-0 text-rose-800 font-medium font-sans">
                            Deposit tabungan online via Midtrans sedang dinonaktifkan sementara oleh Administrator keuangan demi kelancaran penyesuaian saldo berkala. Silakan berkoordinasi langsung dengan bagian kasir/bendahara sekolah untuk penyetoran manual secara tunai.
                          </p>
                        </div>
                      ) : (
                        <>
                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Pilih Nominal Cepat</label>
                          <div className="grid grid-cols-4 gap-1.5">
                            {presetAmounts.map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => {
                                  setTopUpAmount(preset);
                                  setCustomTopUp('');
                                }}
                                className={`py-2 text-[11px] font-bold rounded-lg border transition-all cursor-pointer ${
                                  topUpAmount === preset && !customTopUp
                                    ? 'border-slate-900 bg-slate-900 text-white'
                                    : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-600'
                                }`}
                              >
                                {Number(preset) / 1000}K
                              </button>
                            ))}
                          </div>

                          <div className="relative mt-1">
                            <input
                              id="topup-amount-input"
                              type="number"
                              placeholder="Atau masukkan jumlah kustom..."
                              value={customTopUp}
                              onChange={(e) => {
                                setCustomTopUp(e.target.value);
                                setTopUpAmount('');
                              }}
                              className="w-full pl-8 pr-4 py-2 text-xs border border-slate-200 bg-white rounded-lg focus:border-slate-900 focus:ring-1 focus:ring-slate-900 font-semibold text-slate-800"
                            />
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-semibold text-[10px]">Rp</span>
                          </div>

                          <div className="grid grid-cols-2 gap-2 mt-2">
                            <button
                              id="btn-add-savings-cart"
                              type="button"
                              onClick={() => {
                                const amt = customTopUp ? Number(customTopUp) : Number(topUpAmount);
                                if (isNaN(amt) || amt < 10000) {
                                  alert('Minimum setoran tabungan online adalah Rp 10.000');
                                  return;
                                }
                                const depositId = `savings-deposit-${Date.now()}-${amt}`;
                                setCartBillIds(prev => [...prev, depositId]);
                              }}
                              className="py-2.5 px-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-lg transition-all shadow-sm cursor-pointer flex items-center justify-center gap-1.5"
                            >
                              <ShoppingCart size={13} /> + Keranjang
                            </button>
                            <button
                              id="btn-deposit-savings"
                              type="button"
                              onClick={() => {
                                const amt = customTopUp ? Number(customTopUp) : Number(topUpAmount);
                                if (isNaN(amt) || amt < 10000) {
                                  alert('Minimum setoran tabungan online adalah Rp 10.000');
                                  return;
                                }
                                onDepositSavings(amt);
                              }}
                              className="py-2.5 px-2 bg-indigo-600 hover:bg-indigo-750 text-white font-bold text-xs rounded-lg transition-all shadow-md shadow-indigo-100 cursor-pointer flex items-center justify-center gap-1.5"
                            >
                              <Wallet size={13} /> Setor Langsung
                            </button>
                          </div>

                          {cartBillIds.filter(id => typeof id === 'string' && id.startsWith('savings-deposit-')).length > 0 && (
                            <div className="mt-3 p-3 bg-indigo-50/80 border border-indigo-100 rounded-xl flex flex-col gap-2">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-bold text-indigo-950 uppercase tracking-wider flex items-center gap-1">
                                  <ShoppingCart size={12} className="text-indigo-600" /> Tabungan Di Keranjang
                                </span>
                                <span className="text-[10px] font-extrabold bg-indigo-200 text-indigo-800 px-1.5 py-0.5 rounded-md">
                                  {cartBillIds.filter(id => typeof id === 'string' && id.startsWith('savings-deposit-')).length} Item
                                </span>
                              </div>
                              <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto">
                                {cartBillIds.filter(id => typeof id === 'string' && id.startsWith('savings-deposit-')).map(id => {
                                  const parts = id.split('-');
                                  const amt = Number(parts[parts.length - 1]);
                                  return (
                                    <div key={id} className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-indigo-100 text-xs shadow-3xs">
                                      <div className="flex items-center gap-1.5">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                        <span className="font-bold text-slate-800">Setor Tabungan Rp {amt.toLocaleString('id-ID')}</span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => setCartBillIds(prev => prev.filter(item => item !== id))}
                                        className="text-rose-600 hover:text-rose-800 font-extrabold text-[10px] uppercase tracking-wider px-2 py-0.5 rounded hover:bg-rose-50 transition-all cursor-pointer"
                                      >
                                        Hapus
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Tabungan Withdrawal Box */}
                  <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between shadow-sm">
                    <div>
                      <h4 className="font-bold text-slate-800 text-xs flex items-center gap-2">
                        <Send size={14} className="text-slate-800" /> Pengajuan Tarik Tabungan
                      </h4>
                      <p className="text-slate-500 text-[11px] mt-1 leading-relaxed">
                        Tarik saldo tabungan siswa untuk keperluan tunai di sekolah (Buku LKS, Pramuka, dll).
                      </p>
                    </div>

                    <form onSubmit={handleWithdrawSubmit} className="flex flex-col gap-2.5 mt-4">
                      <div>
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Nominal Tarik Tunai</label>
                        <div className="relative">
                          <input
                            id="withdraw-amount"
                            type="number"
                            required
                            placeholder="Contoh: 50000"
                            value={withdrawAmount}
                            onChange={(e) => setWithdrawAmount(e.target.value)}
                            max={currentStudent?.savingsBalance || 0}
                            className="w-full pl-8 pr-4 py-2 text-xs border border-slate-200 bg-white rounded-lg focus:border-slate-900 focus:ring-1 focus:ring-slate-900 font-semibold text-slate-800"
                          />
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-semibold text-[10px]">Rp</span>
                        </div>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Keperluan / Keterangan</label>
                        <input
                          id="withdraw-notes"
                          type="text"
                          required
                          placeholder="cth: Modul LKS/Buku Kas Latihan"
                          value={withdrawNotes}
                          onChange={(e) => setWithdrawNotes(e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-slate-200 bg-white rounded-lg focus:border-slate-900 focus:ring-1 focus:ring-slate-900 text-slate-700"
                        />
                      </div>

                      <button
                        type="submit"
                        id="btn-withdraw-savings"
                        disabled={withdrawing || !withdrawAmount}
                        className="w-full mt-2 py-2.5 bg-slate-900 hover:bg-slate-855 text-white disabled:opacity-50 font-bold text-xs rounded-lg transition-all shadow cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        {withdrawing ? (
                          'Memproses...'
                        ) : (
                          <>
                            <Send size={13} /> Ajukan Tarik Tunai
                          </>
                        )}
                      </button>

                      {withdrawSuccess && (
                        <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 p-2.5 rounded-lg flex flex-col gap-1 font-semibold leading-relaxed">
                          <div className="flex items-center gap-1.5 text-[11px] text-amber-800 font-bold">
                            <span className="text-sm">⏳</span> Pengajuan Berhasil Terkirim!
                          </div>
                          <span>Penarikan sedang diproses dan menunggu persetujuan/konfirmasi oleh Admin secara manual. Terima kasih!</span>
                        </div>
                      )}
                    </form>
                  </div>
                </div>

              {/* History Section (Under content) */}
              <div className="mt-8 hidden md:block">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                    Log Transaksi Tabungan Siswa
                  </h4>
                  <button
                    type="button"
                    onClick={() => setShowPassbookModal(true)}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs rounded-xl shadow-xs transition-all cursor-pointer flex items-center gap-1.5 shadow-emerald-100"
                  >
                    <Printer size={13} /> Cetak Buku Tabungan / Mutasi
                  </button>
                </div>
                
                {transactions.length === 0 ? (
                  <p className="text-[11px] text-slate-400 italic bg-slate-50 p-4 rounded-xl text-center border border-slate-200">
                    Belum ada riwayat transaksi tabungan untuk siswa ini.
                  </p>
                ) : (
                  <>
                    {/* Desktop Transaction Log View */}
                    <div className="hidden md:block border border-slate-200 rounded-xl overflow-hidden shadow-sm max-h-[220px] overflow-y-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-50 text-slate-450 uppercase font-bold tracking-widest text-[9px] border-b border-slate-200">
                            <th className="px-5 py-2.5">Tanggal</th>
                            <th className="px-5 py-2.5">Keterangan</th>
                            <th className="px-5 py-2.5 text-center">Metode</th>
                            <th className="px-5 py-2.5 text-center">Tipe</th>
                            <th className="px-5 py-2.5 text-right">Jumlah</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {paginatedSavingsTransactions.map((tx) => {
                            const isDeposit = tx.type === 'deposit';

                            return (
                              <tr key={tx.id} className="hover:bg-slate-50/50 transition-colors">
                                <td className="px-5 py-3 font-mono text-[10px] text-slate-450 whitespace-nowrap">
                                  {new Date(tx.createdAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                </td>
                                <td className="px-5 py-3 whitespace-nowrap">
                                  <div className="font-semibold text-slate-800">{tx.notes || 'Penyesuaian Saldo'}</div>
                                  {tx.orderId && <div className="text-[9px] text-slate-400 font-mono mt-0.5">ID: {tx.orderId}</div>}
                                </td>
                                <td className="px-5 py-3 text-center text-[10px] font-semibold text-slate-500 whitespace-nowrap">
                                  {tx.paymentMethod || 'Manual Teller'}
                                </td>
                                <td className="px-5 py-3 text-center whitespace-nowrap">
                                  <div className="flex flex-col items-center gap-1">
                                    {isDeposit ? (
                                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-100 font-bold rounded text-[9px] uppercase tracking-wide">
                                        <ArrowUpRight size={9} /> Setor
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 bg-rose-50 text-rose-700 border border-rose-100 font-bold rounded text-[9px] uppercase tracking-wide">
                                        <ArrowDownLeft size={9} /> Tarik
                                      </span>
                                    )}
                                    {tx.status === 'pending' && (
                                      <span className="inline-flex px-1 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded text-[8px] font-bold uppercase tracking-wider leading-none">
                                        Pending
                                      </span>
                                    )}
                                    {tx.status === 'failed' && (
                                      <span className="inline-flex px-1 py-0.5 bg-rose-100 text-rose-700 border border-rose-200 rounded text-[8px] font-bold uppercase tracking-wider leading-none">
                                        Ditolak
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-5 py-3 text-right whitespace-nowrap">
                                  <div className="flex items-center justify-end gap-2">
                                    <span className={`font-bold font-mono text-[11px] ${isDeposit ? 'text-emerald-600' : 'text-rose-600'}`}>
                                      {isDeposit ? '+' : '-'} Rp {tx.amount.toLocaleString('id-ID')}
                                    </span>
                                    {tx.status === 'pending' && (
                                      <button
                                        type="button"
                                        onClick={() => handleCancelSavingsDeposit(tx)}
                                        disabled={cancellingSavingsTxId === tx.id}
                                        className="p-1 px-2 hover:bg-rose-50 text-rose-600 hover:text-rose-800 rounded border border-rose-200 shadow-xs transition-colors cursor-pointer flex items-center gap-1 shrink-0 text-[10px] font-bold"
                                        title="Batalkan Setoran Tabungan Online Ini"
                                      >
                                        <XCircle size={11} /> {cancellingSavingsTxId === tx.id ? '...' : 'Batal'}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setReceiptToPrint({ type: 'savings', detail: tx, student: currentStudent! })}
                                      className="p-1.5 hover:bg-slate-100 text-slate-500 hover:text-slate-800 rounded border border-slate-200 shadow-xs transition-colors cursor-pointer flex items-center justify-center shrink-0"
                                      title="Cetak & Unduh Bukti Transaksi"
                                    >
                                      <Printer size={11} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Transaction Log View (Touch-Optimized Cards with quick Action) */}
                    <div className="block md:hidden flex flex-col gap-3 max-h-[350px] overflow-y-auto">
                      {paginatedSavingsTransactions.map((tx) => {
                        const isDeposit = tx.type === 'deposit';

                        return (
                          <div key={`tx-mob-${tx.id}`} className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col gap-3 hover:border-slate-350 transition-colors text-left">
                            <div className="flex justify-between items-start">
                              <div className="flex flex-col gap-1 max-w-[65%]">
                                <span className="font-bold text-slate-800 text-sm leading-snug">{tx.notes || 'Penyesuaian Saldo'}</span>
                                <span className="text-[10px] text-slate-450 font-mono">
                                  {new Date(tx.createdAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                </span>
                                {tx.orderId && <span className="text-[8px] text-slate-400 font-mono leading-none">ID: {tx.orderId}</span>}
                              </div>
                              <div className="text-right">
                                <span className={`block font-extrabold text-sm font-mono ${isDeposit ? 'text-emerald-600' : 'text-rose-600'}`}>
                                  {isDeposit ? '+' : '-'} Rp {tx.amount.toLocaleString('id-ID')}
                                </span>
                                <span className="text-[9px] text-slate-450 font-medium block mt-0.5">
                                  {tx.paymentMethod || 'Manual Teller'}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between pt-2.5 border-t border-slate-100">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {isDeposit ? (
                                  <span className="inline-flex items-center gap-0.5 px-2.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-100 font-bold rounded text-[9px] uppercase tracking-wide">
                                    <ArrowUpRight size={9} /> Setor Masuk
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-0.5 px-2.5 py-0.5 bg-rose-50 text-rose-700 border border-rose-100 font-bold rounded text-[9px] uppercase tracking-wide">
                                    <ArrowDownLeft size={9} /> Tarik Keluar
                                  </span>
                                )}
                                {tx.status === 'pending' && (
                                  <span className="inline-flex px-1.5 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded text-[8px] font-bold uppercase tracking-wider leading-none">
                                    Pending
                                  </span>
                                )}
                                {tx.status === 'failed' && (
                                  <span className="inline-flex px-1.5 py-0.5 bg-rose-100 text-rose-700 border border-rose-200 rounded text-[8px] font-bold uppercase tracking-wider leading-none">
                                    Ditolak
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                {tx.status === 'pending' && (
                                  <button
                                    type="button"
                                    onClick={() => handleCancelSavingsDeposit(tx)}
                                    disabled={cancellingSavingsTxId === tx.id}
                                    className="px-2.5 py-1 bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 font-bold rounded-lg text-[10px] uppercase tracking-wider flex items-center gap-1 shadow-xs transition-all cursor-pointer"
                                    title="Batalkan Setoran Tabungan Online Ini"
                                  >
                                    <XCircle size={10} className="shrink-0" /> {cancellingSavingsTxId === tx.id ? '...' : 'Batal'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setReceiptToPrint({ type: 'savings', detail: tx, student: currentStudent! })}
                                  className="px-3 py-1.5 bg-white text-indigo-600 hover:text-indigo-850 hover:bg-slate-50 border border-slate-200 hover:border-slate-350 font-bold rounded-lg text-[10px] uppercase tracking-wider flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
                                  title="Cetak & Unduh Bukti Transaksi"
                                >
                                  <Printer size={11} className="shrink-0" /> Cetak Bukti
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <Pagination
                      currentPage={savingsPage}
                      totalItems={transactions.length}
                      pageSize={savingsPageSize}
                      onPageChange={setSavingsPage}
                      onPageSizeChange={setSavingsPageSize}
                      pageSizeOptions={[10, 20, 50]}
                    />
                  </>
                )}
              </div>
                </>
              )}
              
              {activeTab === 'pembayaran_lain' && currentStudent && (
                <div className="flex flex-col gap-6 animate-fade-in text-left">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-150 pb-4">
                    <div>
                      <h4 className="font-extrabold text-slate-900 text-sm">Pembayaran &amp; Iuran Lain-lain</h4>
                      <p className="text-slate-500 text-xs mt-0.5">
                        Kelola, pantau, dan lunasi iuran sekolah lainnya (Wisuda, Pramuka, Study Tour, Seragam, dll.) secara instan.
                      </p>
                    </div>
                    <div className="text-[11px] font-bold text-slate-650 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg flex items-center gap-2">
                      <Wallet size={13} className="text-emerald-600" />
                      <span>Saldo Tabungan Anda: <strong className="text-emerald-700">Rp {currentStudent.savingsBalance.toLocaleString('id-ID')}</strong></span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* SECTION 1: UNPAID BILLS */}
                    <div className="flex flex-col gap-4">
                      <h5 className="font-bold text-slate-800 text-xs uppercase tracking-wider flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse"></span>
                        Tagihan Aktif ({studentMiscBills.filter(b => b.status === 'unpaid' || b.status === 'pending').length})
                      </h5>

                      {studentMiscBills.filter(b => b.status === 'unpaid' || b.status === 'pending').length === 0 ? (
                        <div className="p-8 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-center flex flex-col items-center justify-center gap-2">
                          <CheckCircle2 size={32} className="text-emerald-500" />
                          <h6 className="font-bold text-slate-700 text-xs mt-1">Lunas / Bebas Tagihan</h6>
                          <p className="text-[10px] text-slate-500 max-w-xs leading-normal">
                            Alhamdulillah! Seluruh tagihan iuran lain-lain Anda telah lunas diselesaikan. Terima kasih atas partisipasi Anda.
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-3">
                          {studentMiscBills.filter(b => b.status === 'unpaid' || b.status === 'pending').map(bill => {
                            const paidAmount = Number(bill.paidAmount || 0);
                            const remainingAmount = Math.max(0, Math.round(Number(bill.amount || 0) - paidAmount));
                            const progressPct = bill.amount > 0 ? Math.min(100, Math.round((paidAmount / bill.amount) * 100)) : 0;
                            const isInstallmentMode = Boolean(bill.allowInstallment);
                            const rawInputVal = miscInstallmentInputs[bill.id] !== undefined ? miscInstallmentInputs[bill.id] : String(remainingAmount);
                            const enteredPayAmt = getEffectiveInstallmentAmount(bill);
                            const isAmountValid = enteredPayAmt > 0 && enteredPayAmt <= remainingAmount;
                            const canPayWithSavings = isAmountValid && currentStudent.savingsBalance >= enteredPayAmt;
                            const isPending = bill.status === 'pending';
                            const isInCart = cartBillIds.includes(bill.id);
                            return (
                              <div key={bill.id} className={`p-4 rounded-xl border bg-white shadow-xs hover:border-slate-300 transition-all flex flex-col gap-3 ${isInCart ? 'border-indigo-300 bg-indigo-50/20' : 'border-slate-200'}`}>
                                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                                  {!midtransStatus?.isDisabled && (
                                    <div className="flex items-center shrink-0 pr-1">
                                      <button
                                        type="button"
                                        id={`cart-checkbox-misc-${bill.id}`}
                                        onClick={() => handleToggleCart(bill.id)}
                                        aria-pressed={isInCart}
                                        className={`relative inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-all cursor-pointer shrink-0 ${
                                          isInCart
                                            ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm shadow-indigo-200'
                                            : 'bg-slate-50 border-slate-200 text-slate-500 hover:border-indigo-300 hover:text-indigo-600 hover:bg-indigo-50/60'
                                        }`}
                                        title={isInCart ? 'Hapus dari keranjang pembayaran' : 'Masukkan ke keranjang untuk bayar sekaligus (sisa penuh)'}
                                      >
                                        <ShoppingCart size={15} strokeWidth={2.2} />
                                        {isInCart && (
                                          <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-emerald-500 text-white flex items-center justify-center ring-2 ring-white">
                                            <Check size={8} strokeWidth={3.5} />
                                          </span>
                                        )}
                                      </button>
                                    </div>
                                  )}
                                  <div className="flex-1">
                                    <span className="text-[9px] font-mono text-slate-400 block tracking-wider uppercase">Ref: {bill.id.substring(0, 10).toUpperCase()}</span>
                                    <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                                      <h6 className="font-bold text-slate-800 text-xs leading-tight">{bill.title}</h6>
                                      {isInstallmentMode && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-extrabold tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200 uppercase">
                                          Cicilan Bebas
                                        </span>
                                      )}
                                      {bill.isMonthly && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-bold tracking-wider bg-purple-50 text-purple-700 border border-purple-200 uppercase">
                                          Bulanan {bill.month ? `• ${bill.month}` : ''}
                                        </span>
                                      )}
                                      {isPending && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-bold tracking-wider bg-amber-50 text-amber-700 border border-amber-100 uppercase animate-pulse">
                                          <Clock size={8} /> Pending
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[10px] text-slate-500 mt-1">
                                      Dibuat: {new Date(bill.createdAt).toLocaleDateString('id-ID', {day: 'numeric', month: 'short', year: 'numeric'})}
                                    </p>
                                  </div>
                                  <div className="flex flex-col items-end gap-1 self-stretch sm:self-auto shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100">
                                    {isInstallmentMode ? (
                                      <>
                                        <span className="text-[9px] text-slate-500 font-semibold">Sisa Tagihan</span>
                                        <span className="font-mono font-extrabold text-indigo-700 text-sm">Rp {remainingAmount.toLocaleString('id-ID')}</span>
                                        <span className="text-[9px] text-slate-400 font-mono">Total: Rp {bill.amount.toLocaleString('id-ID')}</span>
                                      </>
                                    ) : (
                                      <span className="font-mono font-bold text-slate-800 text-xs">Rp {bill.amount.toLocaleString('id-ID')}</span>
                                    )}
                                  </div>
                                </div>

                                {/* Progress & Flexible Installment Input Box */}
                                {isInstallmentMode && (
                                  <div className="p-3 rounded-xl bg-indigo-50/50 border border-indigo-100 space-y-2.5">
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between text-[10px]">
                                        <span className="text-slate-600 font-semibold">
                                          Terbayar: <strong className="text-emerald-700 font-mono">Rp {paidAmount.toLocaleString('id-ID')}</strong> ({progressPct}%)
                                        </span>
                                        <span className="text-slate-600 font-semibold">
                                          Sisa: <strong className="text-indigo-700 font-mono">Rp {remainingAmount.toLocaleString('id-ID')}</strong>
                                        </span>
                                      </div>
                                      <div className="w-full h-1.5 rounded-full bg-indigo-100 overflow-hidden">
                                        <div
                                          className="h-full bg-emerald-500 transition-all rounded-full"
                                          style={{ width: `${progressPct}%` }}
                                        />
                                      </div>
                                    </div>

                                    <div className="space-y-1.5">
                                      <label className="block text-[10px] font-bold text-slate-700">
                                        Nominal Bayar / Cicilan Bebas (Rp):
                                      </label>
                                      <div className="flex flex-col sm:flex-row gap-2">
                                        <input
                                          type="number"
                                          min={1000}
                                          max={remainingAmount}
                                          step={1000}
                                          value={rawInputVal}
                                          onChange={(e) => setMiscInstallmentInputs(prev => ({ ...prev, [bill.id]: e.target.value }))}
                                          placeholder={`Maks Rp ${remainingAmount.toLocaleString('id-ID')}`}
                                          className="flex-1 px-3 py-1.5 bg-white border border-indigo-200 rounded-lg text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                                        />
                                        <div className="flex flex-wrap gap-1">
                                          {[100000, 200000].filter(v => v < remainingAmount).map(preset => (
                                            <button
                                              key={preset}
                                              type="button"
                                              onClick={() => setMiscInstallmentInputs(prev => ({ ...prev, [bill.id]: String(preset) }))}
                                              className="px-2 py-1 bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-700 rounded-md text-[9px] font-bold cursor-pointer"
                                            >
                                              Rp {(preset / 1000).toLocaleString('id-ID')}rb
                                            </button>
                                          ))}
                                          <button
                                            type="button"
                                            onClick={() => setMiscInstallmentInputs(prev => ({ ...prev, [bill.id]: String(remainingAmount) }))}
                                            className="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md text-[9px] font-bold cursor-pointer"
                                          >
                                            Lunasi
                                          </button>
                                        </div>
                                      </div>
                                      {!isAmountValid && (
                                        <p className="text-[9.5px] text-rose-600 font-semibold">
                                          Masukkan nominal antara Rp 1 s/d Rp {remainingAmount.toLocaleString('id-ID')}.
                                        </p>
                                      )}
                                    </div>

                                    {Array.isArray(bill.installments) && bill.installments.length > 0 && (
                                      <div className="pt-2 border-t border-indigo-100/80 space-y-1">
                                        <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">
                                          Riwayat Cicilan ({bill.installments.length}x):
                                        </span>
                                        <div className="space-y-1">
                                          {bill.installments.map((inst, idx) => (
                                            <div key={inst.id || idx} className="flex items-center justify-between gap-2 text-[10px] bg-white/80 px-2 py-1 rounded border border-indigo-100">
                                              <span className="text-slate-600">
                                                Cicilan #{idx + 1} • {new Date(inst.paidAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })} ({inst.paymentMethod})
                                              </span>
                                              <div className="flex items-center gap-1.5 shrink-0">
                                                <span className="font-mono font-bold text-emerald-700">Rp {Number(inst.amount || 0).toLocaleString('id-ID')}</span>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    const totalBillAmt = Math.max(0, Number(bill.amount || 0));
                                                    const paidTotal = Math.max(0, Number(bill.paidAmount || 0));
                                                    const remAfter = Math.max(0, totalBillAmt - paidTotal);
                                                    setReceiptToPrint({
                                                      type: 'misc',
                                                      detail: {
                                                        ...bill,
                                                        id: inst.id || bill.id,
                                                        billId: bill.id,
                                                        originalTitle: bill.title,
                                                        title: remAfter > 0 ? `Cicilan #${idx + 1} - ${bill.title}` : bill.title,
                                                        amount: Number(inst.amount || 0),
                                                        billTotalAmount: totalBillAmt,
                                                        paidAmount: paidTotal,
                                                        remainingAmount: remAfter,
                                                        installmentNumber: idx + 1,
                                                        isInstallmentPayment: true,
                                                        paidAt: inst.paidAt || bill.paidAt || new Date().toISOString(),
                                                        paymentMethod: inst.paymentMethod || bill.paymentMethod || 'MANUAL',
                                                      },
                                                      student: currentStudent,
                                                    });
                                                  }}
                                                  className="px-1.5 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded font-bold text-[9px] cursor-pointer flex items-center gap-0.5"
                                                  title="Cetak Nota Cicilan"
                                                >
                                                  <Printer size={9} /> Nota
                                                </button>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}

                                <div className="flex gap-1.5 w-full sm:w-auto sm:justify-end">
                                  {/* Pay with Savings option */}
                                  <button
                                    type="button"
                                    disabled={!canPayWithSavings || miscSavingsPayingId === bill.id}
                                    onClick={() => handlePayMiscWithSavingsLocal(bill, isInstallmentMode ? enteredPayAmt : undefined)}
                                    className={`flex-1 sm:flex-none px-2.5 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1 border ${
                                      canPayWithSavings
                                        ? 'bg-emerald-50 hover:bg-emerald-600 border-emerald-200 text-emerald-700 hover:text-white shadow-2xs'
                                        : 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
                                    }`}
                                    title={canPayWithSavings ? 'Bayar menggunakan saldo tabungan siswa' : 'Saldo tabungan tidak mencukupi atau nominal tidak valid'}
                                  >
                                    <Wallet size={11} />
                                    <span>{isInstallmentMode ? 'Cicil via Tabungan' : 'Potong Tabungan'}</span>
                                  </button>

                                  {/* Pay with Midtrans Option */}
                                  {!midtransStatus?.isDisabled && (
                                    <button
                                      type="button"
                                      disabled={!isAmountValid}
                                      onClick={() => {
                                        if (!onPayMiscSnap) return;
                                        if (isInstallmentMode) {
                                          const minOnline = Math.min(1000, remainingAmount);
                                          if (enteredPayAmt < minOnline) {
                                            alert(`Nominal minimal pembayaran online adalah Rp ${minOnline.toLocaleString('id-ID')}.`);
                                            return;
                                          }
                                          onPayMiscSnap(bill, enteredPayAmt);
                                        } else {
                                          onPayMiscSnap(bill);
                                        }
                                      }}
                                      className={`flex-1 sm:flex-none px-2.5 py-1.5 font-bold rounded-lg text-[9px] uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1 shadow-2xs disabled:opacity-50 ${
                                        isPending
                                          ? 'bg-amber-500 hover:bg-amber-600 border border-amber-500 text-white shadow-sm'
                                          : 'bg-blue-600 hover:bg-blue-750 border border-blue-600 text-white shadow-sm'
                                      }`}
                                    >
                                      <CreditCard size={11} />
                                      <span>{isPending ? 'Lanjutkan' : isInstallmentMode ? 'Bayar Cicilan Online' : 'Bayar Online'}</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* SECTION 2: PAID BILLS HISTORY */}
                    <div className="flex flex-col gap-4">
                      <h5 className="font-bold text-slate-800 text-xs uppercase tracking-wider flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        Riwayat Pembayaran Lunas ({studentMiscBills.filter(b => b.status === 'paid').length})
                      </h5>

                      {studentMiscBills.filter(b => b.status === 'paid').length === 0 ? (
                        <div className="p-8 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-center flex flex-col items-center justify-center gap-2">
                          <History size={32} className="text-slate-300" />
                          <h6 className="font-bold text-slate-500 text-xs mt-1">Belum Ada Riwayat</h6>
                          <p className="text-[10px] text-slate-500 max-w-xs leading-normal">
                            Belum ada riwayat pembayaran lunas untuk iuran atau dana pembangunan lainnya.
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-3">
                          {studentMiscBills.filter(b => b.status === 'paid').map(bill => (
                            <div key={bill.id} className="p-4 rounded-xl border border-slate-250 bg-slate-50/50 hover:border-slate-350 transition-all flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                              <div className="flex-1">
                                <span className="text-[9px] font-mono text-slate-400 block tracking-wider uppercase">Ref: {bill.id.substring(0, 10).toUpperCase()}</span>
                                <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                                  <h6 className="font-bold text-slate-800 text-xs leading-tight">{bill.title}</h6>
                                  {bill.isMonthly && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-bold tracking-wider bg-purple-50 text-purple-700 border border-purple-200 uppercase">
                                      Bulanan {bill.month ? `• ${bill.month}` : ''}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[9px] text-slate-500 mt-1 flex flex-wrap gap-x-2 gap-y-1">
                                  <span>Lunas: {bill.paidAt ? new Date(bill.paidAt).toLocaleDateString('id-ID', {day: 'numeric', month: 'short', year: 'numeric'}) : '-'}</span>
                                  <span>&bull;</span>
                                  <span>Metode: <strong className="text-slate-650 uppercase">{bill.paymentMethod || 'MANUAL'}</strong></span>
                                </p>
                              </div>
                              <div className="flex flex-col items-end gap-2 self-stretch sm:self-auto shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-150">
                                <span className="font-mono font-extrabold text-emerald-700 text-xs flex items-center gap-1.5 bg-emerald-50 border border-emerald-150 px-2 py-0.5 rounded-md">
                                  <CheckCircle2 size={11} /> Rp {bill.amount.toLocaleString('id-ID')}
                                </span>
                                
                                <button
                                  type="button"
                                  onClick={() => setReceiptToPrint({ type: 'misc', detail: bill, student: currentStudent })}
                                  className="w-full sm:w-auto px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 hover:border-slate-300 font-bold rounded-lg text-[9px] uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1"
                                >
                                  <Printer size={11} />
                                  <span>Cetak Bukti</span>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
              
              {activeTab === 'absensi' && (
                <div className="flex flex-col gap-6 animate-fade-in text-left">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-150 pb-4">
                    <div>
                      <h4 className="font-extrabold text-slate-900 text-sm">Sistem Rekapitulasi Presensi Kehadiran Siswa</h4>
                      <p className="text-slate-500 text-xs mt-0.5">
                        Pantau riwayat presensi harian dari Wali Kelas dan presensi per-sesi KBM dari Guru Mapel secara terperinci.
                      </p>
                    </div>

                    {/* Sub-tab Pill Switcher */}
                    <div className="inline-flex bg-slate-100 p-1 rounded-2xl border border-slate-200/60 select-none self-start sm:self-center">
                      <button
                        type="button"
                        onClick={() => setAttendanceSubTab('harian')}
                        className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase tracking-wide transition-all cursor-pointer flex items-center gap-1.5 ${
                          attendanceSubTab === 'harian'
                            ? 'bg-white text-emerald-850 shadow-xs ring-1 ring-slate-200/20'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <ClipboardList size={12} className={attendanceSubTab === 'harian' ? 'text-emerald-600 animate-pulse' : 'text-slate-400'} />
                        <span>Wali Kelas (Harian)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAttendanceSubTab('mapel')}
                        className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase tracking-wide transition-all cursor-pointer flex items-center gap-1.5 ${
                          attendanceSubTab === 'mapel'
                            ? 'bg-white text-indigo-850 shadow-xs ring-1 ring-slate-200/20'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <BookOpen size={12} className={attendanceSubTab === 'mapel' ? 'text-indigo-600' : 'text-slate-400'} />
                        <span>Guru Mapel (KBM)</span>
                      </button>
                    </div>
                  </div>

                  {/* SUB TAB 1: DAILY ATTENDANCE (WALI KELAS) */}
                  {attendanceSubTab === 'harian' && (
                    <div className="flex flex-col gap-5 animate-fade-in">
                      <div className="bg-emerald-50/40 border border-emerald-100/60 p-3.5 rounded-2xl flex gap-3 text-xs text-slate-600 leading-relaxed">
                        <ClipboardList size={20} className="text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-extrabold text-emerald-900 block text-[11px] uppercase tracking-wider mb-0.5">Catatan Presensi Harian Wali Kelas</span>
                          Presensi di bawah ini dikonfirmasi satu kali setiap hari oleh <strong>Wali Kelas {currentStudent?.class}</strong>. Menentukan kualifikasi kehadiran umum siswa untuk penilaian akhir semester di rapor sekolah.
                        </div>
                      </div>

                      {(() => {
                        const logs = attendanceLogs || [];
                        const total = logs.length;
                        const hCount = logs.filter(l => l.status === 'Hadir').length;
                        const sCount = logs.filter(l => l.status === 'Sakit').length;
                        const iCount = logs.filter(l => l.status === 'Izin').length;
                        const aCount = logs.filter(l => l.status === 'Alpa').length;
                        const tCount = logs.filter(l => l.status === 'Terlambat').length;
                        const attendanceRate = total > 0 ? Math.round(((hCount + tCount) / total) * 100) : 100;

                        return (
                          <div className="flex flex-col gap-4">
                            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                              <div className="bg-emerald-50 border border-emerald-100/70 rounded-2xl p-3 text-center transition-all hover:bg-emerald-100/40">
                                <span className="block text-[9px] font-extrabold text-emerald-600 uppercase tracking-wider">Hadir</span>
                                <span className="block text-lg font-black text-emerald-850 mt-1">{hCount} Hari</span>
                              </div>
                              <div className="bg-purple-50 border border-purple-100/70 rounded-2xl p-3 text-center transition-all hover:bg-purple-100/40">
                                <span className="block text-[9px] font-extrabold text-purple-600 uppercase tracking-wider">Terlambat</span>
                                <span className="block text-lg font-black text-purple-850 mt-1">{tCount} Hari</span>
                              </div>
                              <div className="bg-amber-50 border border-amber-100/70 rounded-2xl p-3 text-center transition-all hover:bg-amber-100/40">
                                <span className="block text-[9px] font-extrabold text-amber-600 uppercase tracking-wider">Sakit</span>
                                <span className="block text-lg font-black text-amber-850 mt-1">{sCount} Hari</span>
                              </div>
                              <div className="bg-blue-50 border border-blue-100/70 rounded-2xl p-3 text-center transition-all hover:bg-blue-100/40">
                                <span className="block text-[9px] font-extrabold text-blue-600 uppercase tracking-wider">Izin</span>
                                <span className="block text-lg font-black text-blue-850 mt-1">{iCount} Hari</span>
                              </div>
                              <div className="bg-rose-50 border border-rose-100/70 rounded-2xl p-3 text-center transition-all hover:bg-rose-100/40">
                                <span className="block text-[9px] font-extrabold text-rose-600 uppercase tracking-wider">Alpa</span>
                                <span className="block text-lg font-black text-rose-850 mt-1">{aCount} Hari</span>
                              </div>
                              <div className="col-span-2 sm:col-span-1 bg-slate-900 border border-slate-950 rounded-2xl p-3 text-center text-white shadow-sm shadow-slate-900/10">
                                <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider">Persentase</span>
                                <span className="block text-lg font-black mt-1 text-emerald-400">{attendanceRate}%</span>
                              </div>
                            </div>

                            {/* Recent Attendance Logs Table */}
                            <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-xs">
                              {logs.length === 0 ? (
                                <div className="p-12 text-center text-slate-400 text-xs font-semibold flex flex-col items-center justify-center gap-2">
                                  <ClipboardList className="text-slate-300 stroke-[1.5]" size={32} />
                                  <span>Belum ada catatan absensi harian wali kelas untuk {currentStudent?.name || ''}.</span>
                                </div>
                              ) : (
                                <div className="overflow-x-auto">
                                  <table className="w-full text-left border-collapse text-xs">
                                    <thead>
                                      <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600 text-[10px] uppercase tracking-wider select-none">
                                        <th className="py-3 px-4">Hari & Tanggal</th>
                                        <th className="py-3 px-4 text-center border-l border-r border-slate-100">Status</th>
                                        <th className="py-3 px-4">Keterangan / Alasan dari Wali Kelas</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {logs.slice().sort((a,b) => b.date.localeCompare(a.date)).map((log) => {
                                        const statusColors: Record<string, string> = {
                                          'Hadir': 'bg-emerald-50 text-emerald-750 border-emerald-200 text-emerald-700',
                                          'Terlambat': 'bg-purple-50 text-purple-750 border-purple-200 text-purple-700',
                                          'Sakit': 'bg-amber-50 text-amber-750 border-amber-200 text-amber-700',
                                          'Izin': 'bg-blue-50 text-blue-750 border-blue-200 text-blue-700',
                                          'Alpa': 'bg-rose-50 text-rose-750 border-rose-200 text-rose-700'
                                        };
                                        return (
                                          <tr key={log.id} className="hover:bg-slate-50/50">
                                            <td className="py-3 px-4 font-bold text-slate-800">
                                              {new Date(log.date).toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                                            </td>
                                            <td className="py-3 px-4 text-center border-l border-r border-slate-100">
                                              <span className={`inline-flex items-center px-2 py-0.5 rounded-md font-black text-[9px] uppercase border ${statusColors[log.status] || 'bg-slate-100 text-slate-800'}`}>
                                                {log.status}
                                              </span>
                                            </td>
                                            <td className="py-3 px-4 text-slate-500 font-semibold italic">
                                              {log.notes || <span className="text-slate-300 font-normal">Tidak ada catatan</span>}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {/* SUB TAB 2: SUBJECT ATTENDANCE (GURU MAPEL KBM) */}
                  {attendanceSubTab === 'mapel' && (
                    <div className="flex flex-col gap-5 animate-fade-in">
                      <div className="bg-indigo-50/40 border border-indigo-100/60 p-3.5 rounded-2xl flex gap-3 text-xs text-slate-600 leading-relaxed">
                        <BookOpen size={20} className="text-indigo-600 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-extrabold text-indigo-900 block text-[11px] uppercase tracking-wider mb-0.5">Catatan Presensi Mata Pelajaran Guru Mapel</span>
                          Presensi di bawah ini diisi secara real-time oleh para <strong>Guru Mata Pelajaran</strong> pada setiap sesi KBM (Kegiatan Belajar Mengajar) sesuai dengan topik materi yang diajarkan pada hari itu.
                        </div>
                      </div>

                      {loadingJournals ? (
                        <div className="py-16 flex flex-col items-center justify-center text-slate-400 font-semibold text-xs gap-3">
                          <RefreshCw className="animate-spin text-indigo-500" size={24} />
                          <span>Memproses histori presensi KBM Mapel...</span>
                        </div>
                      ) : (
                        (() => {
                          const list = studentSubjectAttendance;
                          const total = list.length;
                          const hCount = list.filter(l => l.status === 'Hadir').length;
                          const sCount = list.filter(l => l.status === 'Sakit').length;
                          const iCount = list.filter(l => l.status === 'Izin').length;
                          const aCount = list.filter(l => l.status === 'Alpa').length;
                          const tCount = list.filter(l => l.status === 'Terlambat').length;
                          const attendanceRate = total > 0 ? Math.round(((hCount + tCount) / total) * 100) : 100;

                          return (
                            <div className="flex flex-col gap-4">
                              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                                <div className="bg-emerald-50 border border-emerald-100/70 rounded-2xl p-3 text-center transition-all hover:bg-emerald-100/40">
                                  <span className="block text-[9px] font-extrabold text-emerald-600 uppercase tracking-wider">Hadir</span>
                                  <span className="block text-lg font-black text-emerald-850 mt-1">{hCount} Sesi</span>
                                </div>
                                <div className="bg-purple-50 border border-purple-100/70 rounded-2xl p-3 text-center transition-all hover:bg-purple-100/40">
                                  <span className="block text-[9px] font-extrabold text-purple-600 uppercase tracking-wider">Terlambat</span>
                                  <span className="block text-lg font-black text-purple-850 mt-1">{tCount} Sesi</span>
                                </div>
                                <div className="bg-amber-50 border border-amber-100/70 rounded-2xl p-3 text-center transition-all hover:bg-amber-100/40">
                                  <span className="block text-[9px] font-extrabold text-amber-600 uppercase tracking-wider">Sakit</span>
                                  <span className="block text-lg font-black text-amber-850 mt-1">{sCount} Sesi</span>
                                </div>
                                <div className="bg-blue-50 border border-blue-100/70 rounded-2xl p-3 text-center transition-all hover:bg-blue-100/40">
                                  <span className="block text-[9px] font-extrabold text-blue-600 uppercase tracking-wider">Izin</span>
                                  <span className="block text-lg font-black text-blue-850 mt-1">{iCount} Sesi</span>
                                </div>
                                <div className="bg-rose-50 border border-rose-100/70 rounded-2xl p-3 text-center transition-all hover:bg-rose-100/40">
                                  <span className="block text-[9px] font-extrabold text-rose-600 uppercase tracking-wider">Alpa</span>
                                  <span className="block text-lg font-black text-rose-850 mt-1">{aCount} Sesi</span>
                                </div>
                                <div className="col-span-2 sm:col-span-1 bg-slate-900 border border-slate-950 rounded-2xl p-3 text-center text-white shadow-sm shadow-slate-900/10">
                                  <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider">Kehadiran KBM</span>
                                  <span className="block text-lg font-black mt-1 text-indigo-400">{attendanceRate}%</span>
                                </div>
                              </div>

                              {/* Subject Attendance Logs Table */}
                              <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-xs">
                                {list.length === 0 ? (
                                  <div className="p-12 text-center text-slate-400 text-xs font-semibold flex flex-col items-center justify-center gap-2">
                                    <BookOpen className="text-slate-300 stroke-[1.5]" size={32} />
                                    <span>Belum ada catatan kehadiran mata pelajaran untuk {currentStudent?.name || ''}.</span>
                                  </div>
                                ) : (
                                  <div className="overflow-x-auto">
                                    <table className="w-full text-left border-collapse text-xs">
                                      <thead>
                                        <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600 text-[10px] uppercase tracking-wider select-none">
                                          <th className="py-3 px-4">Hari / Tanggal</th>
                                          <th className="py-3 px-4">Mata Pelajaran & Guru</th>
                                          <th className="py-3 px-4">Materi Kegiatan Pembelajaran (KBM)</th>
                                          <th className="py-3 px-4 text-center border-l border-r border-slate-100">Status</th>
                                          <th className="py-3 px-4">Keterangan Khusus Mapel</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {list.map((item, idx) => {
                                          const statusColors: Record<string, string> = {
                                            'Hadir': 'bg-emerald-50 text-emerald-700 border-emerald-200',
                                            'Terlambat': 'bg-purple-50 text-purple-700 border-purple-200',
                                            'Sakit': 'bg-amber-50 text-amber-700 border-amber-200',
                                            'Izin': 'bg-blue-50 text-blue-700 border-blue-200',
                                            'Alpa': 'bg-rose-50 text-rose-700 border-rose-200'
                                          };
                                          return (
                                            <tr key={`${item.journalId}-${idx}`} className="hover:bg-slate-50/50">
                                              <td className="py-3 px-4 font-bold text-slate-800">
                                                <div>
                                                  {new Date(item.date).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                                                </div>
                                                {item.jamKe && (
                                                  <span className="inline-block text-[9px] font-extrabold bg-slate-100 text-slate-500 rounded px-1.5 py-0.5 mt-0.5 font-mono">
                                                    Jam Ke-{item.jamKe}
                                                  </span>
                                                )}
                                              </td>
                                              <td className="py-3 px-4">
                                                <div className="font-extrabold text-indigo-950 text-[12px]">{item.subject}</div>
                                                <div className="text-slate-400 font-semibold text-[10px]">{item.teacherName}</div>
                                              </td>
                                              <td className="py-3 px-4 text-slate-600 font-bold max-w-xs truncate leading-relaxed">
                                                {item.topic}
                                              </td>
                                              <td className="py-3 px-4 text-center border-l border-r border-slate-100">
                                                <span className={`inline-flex items-center px-2 py-0.5 rounded-md font-black text-[9px] uppercase border ${statusColors[item.status] || 'bg-slate-100 text-slate-800'}`}>
                                                  {item.status}
                                                </span>
                                              </td>
                                              <td className="py-3 px-4 text-slate-500 font-semibold italic">
                                                {item.notes || <span className="text-slate-300 font-normal">-</span>}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })()
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'jadwal' && (
                <div className="flex flex-col gap-6 animate-fade-in text-left">
                  <ScheduleView
                    role="student"
                    userClass={currentStudent?.class}
                    schedules={classSchedules}
                    onRefreshSchedule={onRefresh}
                    availableClasses={Array.from(new Set(students.map(s => s.class))).filter(Boolean).sort()}
                    subjectTeachers={subjectTeachers}
                    homerooms={homerooms}
                    academicYear={selectedAcademicYear || globalAcademicYear || schoolIdentity?.activeAcademicYear || '2026/2027'}
                  />
                </div>
              )}

              {activeTab === 'kartu_qr' && currentStudent && (
                <div className="flex flex-col gap-6 animate-fade-in text-left">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-150 pb-4">
                    <div>
                      <h4 className="font-extrabold text-slate-900 text-sm">Sistem Kartu QR Pembayaran Siswa</h4>
                      <p className="text-slate-500 text-xs mt-0.5">
                        Download atau cetak kartu QR pembayaran Anda secara mandiri. Kode QR ini digunakan saat melakukan pembayaran tunai (SPP/Setoran Tabungan) di loket sekolah agar teller dapat instan mendeteksi profil siswa melalui scan barcode / kamera.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col md:flex-row items-center justify-center gap-8 py-4">
                    {/* Beautiful physical QR card mockup */}
                    <StudentPaymentCard 
                      student={currentStudent} 
                      schoolIdentity={schoolIdentity} 
                      isPreview={true}
                    />

                    {/* Explanatory cards & interactive actions */}
                    <div className="flex-1 flex flex-col gap-4 w-full">
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl">
                        <h5 className="font-bold text-slate-800 text-xs flex items-center gap-1.5 mb-1.5">
                          <CheckCircle2 size={14} className="text-emerald-600" />
                          Petunjuk Penggunaan Kartu QR
                        </h5>
                        <ul className="text-[11px] text-slate-600 space-y-2 list-disc list-inside">
                          <li>Saran terbaik: klik tombol <strong>Cetak Kartu Fisik</strong> kemudian potong sesuai garis horisontal putus-putus.</li>
                          <li>Anda juga dapat menyimpan QR Code sebagai gambar di galeri HP Anda untuk dibuka secara instan saat dibutuhkan.</li>
                          <li>Scan QR code ini pada petugas loket sekolah untuk penarikan/penyetoran tabungan maupun iuran SPP tunai agar proses input cepat dan bebas dari kesalahan entri data.</li>
                        </ul>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            const tempCanvas = document.createElement('canvas');
                            QRCode.toCanvas(tempCanvas, currentStudent.nis, {
                              width: 400,
                              margin: 4,
                              color: {
                                dark: '#0f172a',
                                light: '#ffffff'
                              }
                            }, (error) => {
                              if (error) {
                                console.error(error);
                                return;
                              }
                              const link = document.createElement('a');
                              link.download = `${currentStudent.nis}.png`;
                              link.href = tempCanvas.toDataURL('image/png');
                              link.click();
                            });
                          }}
                          className="flex-1 py-3 bg-white hover:bg-indigo-50 border-2 border-indigo-150 hover:border-indigo-500 text-indigo-700 font-extrabold rounded-2xl text-[11px] uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm"
                        >
                          <Download size={14} />
                          <span>Unduh Gambar QR</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrintQrCard(true)}
                          className="flex-1 py-3 bg-slate-900 border border-slate-950 text-white font-extrabold rounded-2xl text-[11px] uppercase tracking-wider flex items-center justify-center gap-2 hover:bg-slate-950 transition-all cursor-pointer shadow-md"
                        >
                          <Printer size={14} />
                          <span>Cetak Kartu Fisik</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'jurnal_catatan' && (
                <div className="flex flex-col gap-6 animate-fade-in text-left">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-150 pb-4">
                    <div>
                      <h4 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                        📋 Jurnal Catatan & Perkembangan Siswa
                      </h4>
                      <p className="text-slate-500 text-xs mt-0.5">
                        Rekaman riwayat catatan perkembangan, pelanggaran kedisiplinan, dan histori bimbingan konseling Anda secara langsung dari sekolah.
                      </p>
                    </div>
                  </div>

                  {/* Infraction Points Banner */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50 border border-slate-200 p-4 rounded-2xl">
                    <div className="bg-white border border-slate-150 rounded-xl p-4.5 text-left shadow-2xs">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Total Catatan Pelanggaran</span>
                      <div className="text-xl font-black text-slate-800 mt-1 flex items-baseline gap-1">
                        <span>{infractionLogs.length}</span>
                        <span className="text-xs text-slate-400 font-semibold">Kejadian</span>
                      </div>
                    </div>
                    <div className="bg-red-50/50 border border-red-150 rounded-xl p-4.5 text-left shadow-2xs">
                      <span className="text-[10px] uppercase font-bold text-red-700 block tracking-wider">Akumulasi Poin Pelanggaran</span>
                      <div className="text-xl font-black text-red-650 mt-1 flex items-baseline gap-1 font-mono">
                        <span>{totalInfractionPoints}</span>
                        <span className="text-xs text-red-500 font-black">POIN PENALTI</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
                        Makin rendah poin, makin tinggi indeks kedisiplinan Anda.
                      </p>
                    </div>
                    <div className="bg-emerald-50/50 border border-emerald-150 rounded-xl p-4.5 text-left shadow-2xs">
                      <span className="text-[10px] uppercase font-bold text-emerald-700 block tracking-wider">Status Disiplin Siswa</span>
                      <div className="text-sm font-black text-emerald-750 mt-1.5 flex items-center gap-1.5">
                        <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                        <span>{totalInfractionPoints === 0 ? "Sangat Baik & Disiplin" : totalInfractionPoints <= 15 ? "Kondusif" : totalInfractionPoints <= 50 ? "Perlu Pembinaan" : "Rekomendasi Skorsing/Panggilan Wali"}</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
                        Sistem Penilaian Kedisiplinan Terkendali Utama.
                      </p>
                    </div>
                  </div>

                  {/* Sub Tab Switcher */}
                  <div className="flex p-1 bg-slate-100 rounded-2xl w-full sm:w-max gap-2 text-xs font-bold shadow-xs">
                    <button
                      type="button"
                      onClick={() => setJournalSubTab('perkembangan')}
                      className={`flex-1 sm:flex-none px-4 py-2 rounded-xl transition-all cursor-pointer whitespace-nowrap text-[11px] ${
                        journalSubTab === 'perkembangan'
                          ? 'bg-rose-500 text-white shadow-xs font-black'
                          : 'text-slate-650 hover:bg-slate-200'
                      }`}
                    >
                      📈 Catatan Perkembangan ({devLogs.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setJournalSubTab('pelanggaran')}
                      className={`flex-1 sm:flex-none px-4 py-2 rounded-xl transition-all cursor-pointer whitespace-nowrap text-[11px] ${
                        journalSubTab === 'pelanggaran'
                          ? 'bg-amber-600 text-white shadow-xs font-black'
                          : 'text-slate-655 hover:bg-slate-200'
                      }`}
                    >
                      🚨 Pelanggaran & Disiplin ({infractionLogs.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setJournalSubTab('bimbingan')}
                      className={`flex-1 sm:flex-none px-4 py-2 rounded-xl transition-all cursor-pointer whitespace-nowrap text-[11px] ${
                        journalSubTab === 'bimbingan'
                          ? 'bg-emerald-600 text-white shadow-xs font-black'
                          : 'text-slate-655 hover:bg-slate-200'
                      }`}
                    >
                      🤝 Bimbingan & Konseling ({counselingLogs.length})
                    </button>
                  </div>

                  {/* SUB TAB CONTENT */}
                  {loadingStudentLogs ? (
                    <div className="flex flex-col items-center justify-center py-12 gap-2 text-slate-400">
                      <RefreshCw size={24} className="animate-spin text-rose-500" />
                      <p className="text-xs font-medium">Memuat jurnal catatan siswa...</p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* SUB TAB: CATATAN PERKEMBANGAN */}
                      {journalSubTab === 'perkembangan' && (
                        <div className="space-y-4">
                          {devLogs.length === 0 ? (
                            <div className="border border-dashed border-slate-200 rounded-2xl p-10 text-center text-slate-400 flex flex-col items-center justify-center bg-slate-50/50 gap-2">
                              <BookOpen size={28} className="text-slate-350" />
                              <p className="text-xs font-bold text-slate-600">Belum Ada Catatan Perkembangan</p>
                              <p className="text-[11px] text-slate-400 max-w-sm leading-relaxed">
                                Wali kelas belum memasukkan catatan perkembangan akademik, sikap, maupun prestasi terkait Anda.
                              </p>
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {devLogs.map((log) => {
                                const categoryColors: Record<string, string> = {
                                  'Akademik': 'bg-blue-50 text-blue-700 border-blue-200',
                                  'Sikap': 'bg-purple-50 text-purple-700 border-purple-200',
                                  'Prestasi': 'bg-amber-50 text-amber-700 border-amber-200',
                                  'Minat': 'bg-pink-50 text-pink-700 border-pink-200',
                                  'Catatan Khusus': 'bg-slate-50 text-slate-700 border-slate-200'
                                };
                                const col = categoryColors[log.category] || 'bg-slate-50 text-slate-700 border-slate-200';
                                return (
                                  <div key={log.id} className="bg-white border border-slate-150 rounded-2xl p-5 shadow-2xs hover:shadow-xs transition-shadow text-left flex flex-col gap-3">
                                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                                      <span className={`text-[10px] uppercase font-black tracking-wider px-2 py-0.5 rounded-full border ${col}`}>
                                        {log.category}
                                      </span>
                                      <span className="text-[10px] font-bold text-slate-400 font-mono flex items-center gap-1">
                                        <Clock size={10} />
                                        {new Date(log.date).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                                      </span>
                                    </div>
                                    <p className="text-xs text-slate-705 leading-relaxed font-semibold whitespace-pre-wrap">
                                      {log.notes}
                                    </p>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {/* SUB TAB: PELANGGARAN & DISIPLIN */}
                      {journalSubTab === 'pelanggaran' && (
                        <div className="space-y-4">
                          {infractionLogs.length === 0 ? (
                            <div className="border border-dashed border-slate-200 rounded-2xl p-10 text-center text-slate-400 flex flex-col items-center justify-center bg-slate-50/50 gap-2">
                              <CheckCircle2 size={28} className="text-emerald-500" />
                              <p className="text-xs font-bold text-slate-650">Siswa Berkelakuan Sangat Baik</p>
                              <p className="text-[11px] text-slate-400 max-w-sm leading-relaxed">
                                Tidak ada rekam jejak pelanggaran tata tertib sekolah atau catatan kedisplinan yang tercatat untuk Anda. Terus pertahankan!
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-4">
                               {infractionLogs.map((log) => {
                                 const statusColors: Record<string, string> = {
                                   'Selesai': 'bg-green-50 text-green-700 border-green-200',
                                   'Dalam Proses': 'bg-amber-50 text-amber-700 border-amber-200',
                                   'Belum Selesai': 'bg-rose-50 text-rose-700 border-rose-200'
                                 };
                                 const statusCol = statusColors[log.resolutionStatus] || 'bg-slate-50 text-slate-705';
                                 const isReduction = log.points !== undefined && log.points < 0;
                                 return (
                                   <div key={log.id} className={`bg-white border border-slate-150 rounded-2xl p-5 shadow-2xs hover:shadow-xs transition-shadow text-left flex flex-col md:flex-row md:items-start justify-between gap-4 ${isReduction ? 'bg-emerald-50/5 border-emerald-100' : ''}`}>
                                     <div className="flex-grow flex flex-col gap-2">
                                       <div className="flex items-center gap-2 flex-wrap">
                                         {isReduction ? (
                                           <span className="text-[11px] font-black text-emerald-950 bg-emerald-50 border border-emerald-150 px-2.5 py-0.5 rounded-lg">
                                             ❇️ {log.infractionType}
                                           </span>
                                         ) : (
                                           <span className="text-[11px] font-black text-rose-950 bg-rose-50 border border-rose-150 px-2.5 py-0.5 rounded-lg">
                                             🚨 {log.infractionType}
                                           </span>
                                         )}
                                         {log.points !== undefined && (
                                           <span className={`text-[10px] px-2 py-0.5 rounded-lg font-black font-mono border ${isReduction ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
                                             {isReduction ? 'Pengurangan:' : 'Penalti:'} {log.points} pt
                                           </span>
                                         )}
                                         <span className="text-[10px] text-slate-400 font-bold font-mono">
                                           ⏱️ {new Date(log.date).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })} pukul {log.time}
                                         </span>
                                       </div>
                                       
                                       <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                                         <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 text-left">
                                           <div className="text-[9px] uppercase font-bold text-slate-400 tracking-wider">Tempat Kejadian</div>
                                           <p className="text-xs font-bold text-slate-750 mt-0.5">{log.location}</p>
                                         </div>
                                         <div className={`p-2.5 rounded-xl border text-left ${isReduction ? 'bg-emerald-50/40 border-emerald-100/60' : 'bg-amber-50/40 border-amber-100/60'}`}>
                                           <div className="text-[9px] uppercase font-bold text-slate-500 tracking-wider">
                                             {isReduction ? 'Apresiasi / Hasil Pembinaan BK' : 'Tindak Lanjut / Sanksi'}
                                           </div>
                                           <p className="text-xs font-bold text-slate-755 text-slate-750 mt-0.5">{log.actionTaken}</p>
                                         </div>
                                       </div>
                                     </div>

                                    <div className="shrink-0 flex md:flex-col justify-between items-center md:items-end gap-2 border-t md:border-t-0 border-slate-110 pt-3 md:pt-0">
                                      <span className="text-[9px] font-medium text-slate-400 hidden md:block">Status Penanganan</span>
                                      <span className={`text-[10px] font-black tracking-wide px-2.5 py-1 rounded-full border ${statusCol}`}>
                                        ● {log.resolutionStatus}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {/* SUB TAB: BIMBINGAN & KONSELING */}
                      {journalSubTab === 'bimbingan' && (
                        <div className="space-y-4">
                          {counselingLogs.length === 0 ? (
                            <div className="border border-dashed border-slate-200 rounded-2xl p-10 text-center text-slate-400 flex flex-col items-center justify-center bg-slate-50/50 gap-2">
                              <User size={28} className="text-slate-350" />
                              <p className="text-xs font-bold text-slate-650">Tidak Ada Rekaman Konseling</p>
                              <p className="text-[11px] text-slate-400 max-w-sm leading-relaxed">
                                Konselor / Guru BK belum mencatat adanya sesi bimbingan, mediasi, atau mediasi konsultasi pribadi untuk Anda.
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-4">
                              {counselingLogs.map((log) => (
                                <div key={log.id} className="bg-white border border-slate-150 rounded-2xl p-5 shadow-2xs hover:shadow-xs transition-shadow text-left flex flex-col gap-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                                    <div className="flex items-center gap-2">
                                      <span className="text-xs font-black text-indigo-950 bg-indigo-50 border border-indigo-150 px-2.5 py-0.5 rounded-lg flex items-center gap-1">
                                        🤝 Bimbingan BK
                                      </span>
                                      {log.bkFeedback || log.result ? (
                                        <span className="text-[10px] font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                                          <CheckCircle2 size={10} /> Ditindaklanjuti BK
                                        </span>
                                      ) : (
                                        <span className="text-[10px] font-extrabold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                                          <Clock size={10} /> Dalam Proses BK
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[10px] font-bold text-slate-400 font-mono flex items-center gap-1">
                                      <Clock size={10} />
                                      {new Date(log.date).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                                    </span>
                                  </div>

                                  <div className="text-left font-medium space-y-2">
                                    <div>
                                      <span className="text-[9px] uppercase font-bold text-indigo-500 tracking-wider">Topik Pembahasan Bimbingan:</span>
                                      <p className="text-xs font-bold text-slate-800 whitespace-pre-wrap">{log.topic}</p>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1 pt-1 border-t border-slate-50">
                                      <div>
                                        <span className="text-[9px] uppercase font-bold text-slate-400 tracking-wider">Rencana Pemecahan Solusi:</span>
                                        <p className="text-xs text-slate-650 mt-0.5 whitespace-pre-wrap">{log.actionPlan}</p>
                                      </div>
                                      <div>
                                        <span className="text-[9px] uppercase font-bold text-emerald-600 tracking-wider">Hasil Bimbingan &amp; Tindak Lanjut:</span>
                                        <p className="text-xs text-slate-650 mt-0.5 whitespace-pre-wrap">{log.result || "Dalam pemantauan Bimbingan Konseling"}</p>
                                      </div>
                                    </div>

                                    {log.bkFeedback && (
                                      <div className="mt-3 p-3.5 bg-indigo-50/70 border border-indigo-200/90 rounded-xl">
                                        <div className="flex items-center justify-between mb-1">
                                          <span className="text-[10px] font-black text-indigo-950 uppercase tracking-wide flex items-center gap-1">
                                            💡 Solusi &amp; Catatan Tanggapan Guru BK:
                                          </span>
                                          {log.bkFeedbackAt && (
                                            <span className="text-[9px] text-indigo-600 font-mono font-bold">
                                              {new Date(log.bkFeedbackAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-xs text-indigo-950 font-semibold leading-relaxed whitespace-pre-wrap">{log.bkFeedback}</p>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'buku_induk' && currentStudent && (
                <div className="flex flex-col gap-6 animate-fade-in text-left">
                  {/* Header info */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-150 pb-4">
                    <div>
                      <h4 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                        📗 Buku Induk Siswa Pasuruan (Master Portfolio)
                      </h4>
                      <p className="text-slate-500 text-xs mt-0.5 font-medium">
                        Rekaman daftar riwayat hidup resmi Anda dan keluarga kandung yang tercatat di database kesiswaan sekolah.
                      </p>
                    </div>
                    <div>
                      {!isEditingBukuInduk ? (
                        <button
                          type="button"
                          onClick={() => {
                            setBukuIndukForm({ ...currentStudent });
                            setActiveFormTab('siswa');
                            setIsEditingBukuInduk(true);
                            setErrorBukuInduk(null);
                            setSuccessBukuInduk(null);
                          }}
                          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-705 text-white font-black text-xs uppercase tracking-wider rounded-xl cursor-pointer shadow-sm transition-all flex items-center gap-1.5 focus:outline-none"
                        >
                          <Edit size={14} /> Edit Data Mandiri
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setIsEditingBukuInduk(false)}
                          className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl cursor-pointer transition-all flex items-center gap-1.5 focus:outline-none"
                        >
                          <X size={14} /> Batal Edit
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Notifications for CRUD */}
                  {successBukuInduk && (
                    <div className="p-4 bg-emerald-50 border border-emerald-250 rounded-xl text-emerald-800 text-xs font-bold leading-relaxed shadow-sm animate-fade-in">
                      {successBukuInduk}
                    </div>
                  )}
                  {errorBukuInduk && (
                    <div className="p-4 bg-rose-50 border border-rose-250 rounded-xl text-rose-800 text-xs font-bold leading-relaxed shadow-sm animate-fade-in">
                      {errorBukuInduk}
                    </div>
                  )}

                  {isEditingBukuInduk ? (
                    <div className="flex flex-col gap-5 animate-fade-in">
                      {/* Sub-tabs for Editing Form */}
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-2 flex gap-1 overflow-x-auto shrink-0">
                        <button
                          type="button"
                          onClick={() => setActiveFormTab('siswa')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                            activeFormTab === 'siswa'
                              ? 'bg-slate-900 text-white shadow-sm'
                              : 'text-slate-650 hover:bg-slate-150'
                          }`}
                        >
                          🏫 I. Data Siswa
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveFormTab('ayah')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                            activeFormTab === 'ayah'
                              ? 'bg-slate-900 text-white shadow-sm'
                              : 'text-slate-650 hover:bg-slate-150'
                          }`}
                        >
                          👨🏼‍💼 II. Data Ayah
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveFormTab('ibu')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                            activeFormTab === 'ibu'
                              ? 'bg-slate-900 text-white shadow-sm'
                              : 'text-slate-650 hover:bg-slate-150'
                          }`}
                        >
                          👩🏼‍💼 III. Data Ibu
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveFormTab('wali')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                            activeFormTab === 'wali'
                              ? 'bg-slate-900 text-white shadow-sm'
                              : 'text-slate-650 hover:bg-slate-150'
                          }`}
                        >
                          💼 IV. Data Wali (Opsional)
                        </button>
                      </div>

                      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-3xs flex flex-col gap-4">
                        {activeFormTab === 'siswa' && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Nama Lengkap (Sesuai Akte)</label>
                              <input
                                type="text"
                                value={bukuIndukForm.name || ''}
                                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none cursor-not-allowed"
                                disabled
                              />
                              <span className="text-[9px] text-slate-400 mt-1 block">Terkunci secara sistem. Laporkan ke Tata Usaha jika ada kesalahan nama.</span>
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Nama Panggilan</label>
                              <input
                                type="text"
                                value={bukuIndukForm.nickname || ''}
                                onChange={(e) => handleBukuIndukInputChange('nickname', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                placeholder="Nama panggilan"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">NIS (Nomor Induk Siswa) 🔒</label>
                              <input
                                type="text"
                                value={bukuIndukForm.nis || ''}
                                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold cursor-not-allowed"
                                disabled
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">NISN (Siswa Nasional)</label>
                              <input
                                type="text"
                                value={bukuIndukForm.nisn || ''}
                                onChange={(e) => handleBukuIndukInputChange('nisn', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                                placeholder="10 digit NISN"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">No. NIK KTP</label>
                              <input
                                type="text"
                                value={bukuIndukForm.nik || ''}
                                onChange={(e) => handleBukuIndukInputChange('nik', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-505"
                                placeholder="16 digit NIK"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Jenis Kelamin</label>
                              <select
                                value={bukuIndukForm.gender || 'Laki-laki'}
                                onChange={(e) => handleBukuIndukInputChange('gender', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                              >
                                <option value="Laki-laki">Laki-laki</option>
                                <option value="Perempuan">Perempuan</option>
                              </select>
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Tempat Lahir</label>
                              <input
                                type="text"
                                value={bukuIndukForm.birthPlace || ''}
                                onChange={(e) => handleBukuIndukInputChange('birthPlace', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Tanggal Lahir</label>
                              <input
                                type="date"
                                value={bukuIndukForm.birthDate ? String(bukuIndukForm.birthDate).split('T')[0] : ''}
                                onChange={(e) => handleBukuIndukInputChange('birthDate', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">No. KK (Kartu Keluarga)</label>
                              <input
                                type="text"
                                value={bukuIndukForm.kkNumber || ''}
                                onChange={(e) => handleBukuIndukInputChange('kkNumber', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">No. Akta Kelahiran</label>
                              <input
                                type="text"
                                value={bukuIndukForm.birthCertNumber || ''}
                                onChange={(e) => handleBukuIndukInputChange('birthCertNumber', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">No. HP / WA Siswa</label>
                              <input
                                type="text"
                                value={bukuIndukForm.phone || ''}
                                onChange={(e) => handleBukuIndukInputChange('phone', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Tinggal Bersama</label>
                              <select
                                value={bukuIndukForm.livingWith || 'Orang Tua'}
                                onChange={(e) => handleBukuIndukInputChange('livingWith', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold"
                              >
                                <option value="Orang Tua">Orang Tua</option>
                                <option value="Wali">Wali</option>
                                <option value="Asrama">Asrama / Pondok</option>
                                <option value="Kos">Kos</option>
                                <option value="Lainnya">Lainnya</option>
                              </select>
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Anak Ke- (Angka)</label>
                              <input
                                type="number"
                                value={bukuIndukForm.childOrder || ''}
                                onChange={(e) => handleBukuIndukInputChange('childOrder', e.target.value ? Number(e.target.value) : '')}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Jumlah Saudara Kandung</label>
                              <input
                                type="number"
                                value={bukuIndukForm.siblingsCount || ''}
                                onChange={(e) => handleBukuIndukInputChange('siblingsCount', e.target.value ? Number(e.target.value) : '')}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold"
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Alamat Lengkap Domisili Siswa</label>
                              <textarea
                                value={bukuIndukForm.address || ''}
                                onChange={(e) => handleBukuIndukInputChange('address', e.target.value)}
                                rows={2}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className="text-[10px] font-black text-indigo-600 uppercase tracking-wider block mb-1">Link Google Drive Berkas Pendukung (KK, Akta Lahir, dll.)</label>
                              <input
                                type="url"
                                value={bukuIndukForm.googleDriveLink || ''}
                                onChange={(e) => handleBukuIndukInputChange('googleDriveLink', e.target.value)}
                                className="w-full p-2.5 border border-indigo-250 text-indigo-750 bg-indigo-50/20 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500 focus:bg-white placeholder-indigo-300"
                                placeholder="Contoh: https://drive.google.com/drive/folders/..."
                              />
                            </div>
                          </div>
                        )}

                        {activeFormTab === 'ayah' && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Nama Kandung Ayah</label>
                              <input
                                type="text"
                                value={bukuIndukForm.fatherName || ''}
                                onChange={(e) => handleBukuIndukInputChange('fatherName', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                placeholder="Nama lengkap ayah"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">NIK Ayah</label>
                              <input
                                type="text"
                                value={bukuIndukForm.fatherNik || ''}
                                onChange={(e) => handleBukuIndukInputChange('fatherNik', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                                placeholder="16 digit NIK"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Tempat Lahir Ayah</label>
                              <input
                                type="text"
                                value={bukuIndukForm.fatherBirthPlace || ''}
                                onChange={(e) => handleBukuIndukInputChange('fatherBirthPlace', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                placeholder="Kota / Kabupaten"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Tanggal Lahir Ayah</label>
                              <input
                                type="date"
                                value={bukuIndukForm.fatherBirthDate ? String(bukuIndukForm.fatherBirthDate).split('T')[0] : ''}
                                onChange={(e) => handleBukuIndukInputChange('fatherBirthDate', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold font-mono outline-none focus:border-indigo-500"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Pendidikan Terakhir Ayah</label>
                              <input
                                type="text"
                                value={bukuIndukForm.fatherEducation || ''}
                                onChange={(e) => handleBukuIndukInputChange('fatherEducation', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                placeholder="SD, SMP, SMA, S1, S2, D3"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Pekerjaan Ayah</label>
                              <input
                                type="text"
                                value={bukuIndukForm.fatherOccupation || ''}
                                onChange={(e) => handleBukuIndukInputChange('fatherOccupation', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                placeholder="Wiraswasta, PNS, Buruh, Petani"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Rata-rata Penghasilan Bulanan</label>
                              <input
                                type="text"
                                value={bukuIndukForm.fatherIncome || ''}
                                onChange={(e) => handleBukuIndukInputChange('fatherIncome', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                                placeholder="Contoh: 3500000"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Nomor Kontak HP / WA</label>
                              <input
                                type="text"
                                value={bukuIndukForm.fatherPhone || ''}
                                onChange={(e) => handleBukuIndukInputChange('fatherPhone', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                                placeholder="08xxxxxxxxxx"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Status Keberadaan Ayah</label>
                              <select
                                value={bukuIndukForm.fatherStatus || 'Hidup'}
                                onChange={(e) => handleBukuIndukInputChange('fatherStatus', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-505"
                              >
                                <option value="Hidup">Masih Hidup</option>
                                <option value="Meninggal">Sudah Meninggal</option>
                              </select>
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Alamat Tinggal Ayah</label>
                              <input
                                type="text"
                                value={bukuIndukForm.fatherAddress || ''}
                                onChange={(e) => handleBukuIndukInputChange('fatherAddress', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                placeholder="Kosongkan jika sama dengan siswa"
                              />
                            </div>
                          </div>
                        )}

                        {activeFormTab === 'ibu' && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Nama Kandung Ibu</label>
                              <input
                                type="text"
                                value={bukuIndukForm.motherName || ''}
                                onChange={(e) => handleBukuIndukInputChange('motherName', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                placeholder="Nama lengkap ibu"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">NIK Ibu</label>
                              <input
                                type="text"
                                value={bukuIndukForm.motherNik || ''}
                                onChange={(e) => handleBukuIndukInputChange('motherNik', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                                placeholder="16 digit NIK"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Tempat Lahir Ibu</label>
                              <input
                                type="text"
                                value={bukuIndukForm.motherBirthPlace || ''}
                                onChange={(e) => handleBukuIndukInputChange('motherBirthPlace', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                placeholder="Kota / Kabupaten"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Tanggal Lahir Ibu</label>
                              <input
                                type="date"
                                value={bukuIndukForm.motherBirthDate ? String(bukuIndukForm.motherBirthDate).split('T')[0] : ''}
                                onChange={(e) => handleBukuIndukInputChange('motherBirthDate', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold font-mono outline-none focus:border-indigo-500"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Pendidikan Terakhir Ibu</label>
                              <input
                                type="text"
                                value={bukuIndukForm.motherEducation || ''}
                                onChange={(e) => handleBukuIndukInputChange('motherEducation', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                placeholder="SD, SMP, SMA, S1, S2, D3"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Pekerjaan Ibu</label>
                              <input
                                type="text"
                                value={bukuIndukForm.motherOccupation || ''}
                                onChange={(e) => handleBukuIndukInputChange('motherOccupation', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                placeholder="Wiraswasta, PNS, BUMN, IRT"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Rata-rata Penghasilan Ibu</label>
                              <input
                                type="text"
                                value={bukuIndukForm.motherIncome || ''}
                                onChange={(e) => handleBukuIndukInputChange('motherIncome', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                                placeholder="0 jika IRT"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Nomor Kontak Ibu</label>
                              <input
                                type="text"
                                value={bukuIndukForm.motherPhone || ''}
                                onChange={(e) => handleBukuIndukInputChange('motherPhone', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                                placeholder="08xxxxxxxxxx"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Status Keberadaan Ibu</label>
                              <select
                                value={bukuIndukForm.motherStatus || 'Hidup'}
                                onChange={(e) => handleBukuIndukInputChange('motherStatus', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-505"
                              >
                                <option value="Hidup">Masih Hidup</option>
                                <option value="Meninggal">Sudah Meninggal</option>
                              </select>
                            </div>
                            <div>
                              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Alamat Tinggal Ibu</label>
                              <input
                                type="text"
                                value={bukuIndukForm.motherAddress || ''}
                                onChange={(e) => handleBukuIndukInputChange('motherAddress', e.target.value)}
                                className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                placeholder="Kosongkan jika sama dengan siswa"
                              />
                            </div>
                          </div>
                        )}

                        {activeFormTab === 'wali' && (
                          <div className="flex flex-col gap-4">
                            <label className="flex items-center gap-2 bg-slate-50 border border-slate-200 p-3 rounded-xl cursor-pointer">
                              <input
                                type="checkbox"
                                checked={!!bukuIndukForm.guardianIsSameAsFather}
                                onChange={(e) => handleBukuIndukInputChange('guardianIsSameAsFather', e.target.checked)}
                                className="accent-indigo-600 h-4 w-4"
                              />
                              <div className="text-left">
                                <span className="text-xs font-bold text-slate-705 block">Sama dengan Ayah Kandung?</span>
                                <span className="text-[9px] text-slate-400 block font-semibold">Centang kotak ini untuk menyalin seluruh data ayah sebagai wali secara otomatis.</span>
                              </div>
                            </label>

                            {!bukuIndukForm.guardianIsSameAsFather && (
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-fade-in text-left">
                                <div>
                                  <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Nama Lengkap Wali</label>
                                  <input
                                    type="text"
                                    value={bukuIndukForm.guardianName || ''}
                                    onChange={(e) => handleBukuIndukInputChange('guardianName', e.target.value)}
                                    className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                    placeholder="Nama lengkap wali"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">NIK Wali</label>
                                  <input
                                    type="text"
                                    value={bukuIndukForm.guardianNik || ''}
                                    onChange={(e) => handleBukuIndukInputChange('guardianNik', e.target.value)}
                                    className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                                    placeholder="16 digit NIK"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Tempat Lahir Wali</label>
                                  <input
                                    type="text"
                                    value={bukuIndukForm.guardianBirthPlace || ''}
                                    onChange={(e) => handleBukuIndukInputChange('guardianBirthPlace', e.target.value)}
                                    className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                    placeholder="Kota / Kabupaten"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Tanggal Lahir Wali</label>
                                  <input
                                    type="date"
                                    value={bukuIndukForm.guardianBirthDate ? String(bukuIndukForm.guardianBirthDate).split('T')[0] : ''}
                                    onChange={(e) => handleBukuIndukInputChange('guardianBirthDate', e.target.value)}
                                    className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold font-mono outline-none focus:border-indigo-500"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Pendidikan Terakhir Wali</label>
                                  <input
                                    type="text"
                                    value={bukuIndukForm.guardianEducation || ''}
                                    onChange={(e) => handleBukuIndukInputChange('guardianEducation', e.target.value)}
                                    className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                    placeholder="SD, SMP, SMA, S1, S2, D3"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Pekerjaan Wali</label>
                                  <input
                                    type="text"
                                    value={bukuIndukForm.guardianOccupation || ''}
                                    onChange={(e) => handleBukuIndukInputChange('guardianOccupation', e.target.value)}
                                    className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-bold outline-none focus:border-indigo-500"
                                    placeholder="Pekerjaan wali"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Rata-rata Penghasilan Wali</label>
                                  <input
                                    type="text"
                                    value={bukuIndukForm.guardianIncome || ''}
                                    onChange={(e) => handleBukuIndukInputChange('guardianIncome', e.target.value)}
                                    className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                                    placeholder="Contoh: 3000000"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block mb-1">Nomor Kontak Wali</label>
                                  <input
                                    type="text"
                                    value={bukuIndukForm.guardianPhone || ''}
                                    onChange={(e) => handleBukuIndukInputChange('guardianPhone', e.target.value)}
                                    className="w-full p-2.5 border border-slate-205 rounded-xl text-xs font-mono font-bold outline-none focus:border-indigo-500"
                                    placeholder="08xxxxxxxxxx"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="border-t border-slate-150 pt-4 flex items-center justify-end gap-3 shrink-0">
                          <button
                            type="button"
                            onClick={() => setIsEditingBukuInduk(false)}
                            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            disabled={isSavingBukuInduk}
                            onClick={handleSaveBukuInduk}
                            className="px-5 py-2 bg-indigo-600 hover:bg-indigo-705 text-white text-xs font-black uppercase tracking-wider rounded-xl transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isSavingBukuInduk ? (
                              <>
                                <RefreshCw size={13} className="animate-spin" /> Menyimpan...
                              </>
                            ) : (
                              <>
                                <Check size={13} /> Simpan Perubahan Mandiri
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Completeness score banner */}
                      <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="text-left">
                          <span className="text-xs font-black text-slate-800 uppercase block">Simbol Validasi Buku Induk</span>
                          <span className="text-[11px] text-slate-400 block mt-0.5">Siswa wajib melaporkan perubahan biodata/KK ke staf tata usaha untuk pembaharuan fisik mapel.</span>
                        </div>
                        
                        {/* Progress score */}
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right font-mono text-[11px]">
                            <span className="font-bold text-slate-500">Kredensial Profil:</span>{' '}
                            <span className="font-black text-indigo-705">
                              {(() => {
                                const fields = ['nis', 'nisn', 'name', 'nickname', 'nik', 'gender', 'birthPlace', 'birthDate', 'kkNumber', 'birthCertNumber', 'phone', 'address', 'livingWith', 'childOrder', 'siblingsCount', 'stepSiblingsCount', 'googleDriveLink', 'fatherName', 'fatherNik', 'motherName', 'motherNik'];
                                const filled = fields.filter(f => (currentStudent as any)[f]).length;
                                return `${Math.round((filled / fields.length) * 100)}% Terisi`;
                              })()}
                            </span>
                          </div>
                          <div className="inline-flex items-center px-2.5 py-1 bg-emerald-50 border border-emerald-250 text-emerald-705 text-[9.5px] font-black uppercase rounded-lg tracking-wider">
                            ● TERVERIFIKASI
                          </div>
                        </div>
                      </div>

                      {/* Sections grids */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Section I: Data Pribadi */}
                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-3xs flex flex-col gap-3">
                          <h5 className="font-black text-xs text-slate-900 border-b border-slate-100 pb-2 uppercase tracking-wide flex items-center gap-1.5 text-indigo-700">
                            🏫 I. Biodata Utama Siswa
                          </h5>
                          <div className="space-y-2 text-[11px] font-medium text-slate-650">
                            <div className="grid grid-cols-3 py-1 border-b border-slate-50">
                              <span className="text-slate-400">Nama Lengkap</span>
                              <span className="col-span-2 text-slate-800 font-extrabold">{currentStudent.name}</span>
                            </div>
                            <div className="grid grid-cols-3 py-1 border-b border-slate-50">
                              <span className="text-slate-400">Nama Panggilan</span>
                              <span className="col-span-2 text-slate-800 font-bold">{currentStudent.nickname || '-'}</span>
                            </div>
                            <div className="grid grid-cols-3 py-1 border-b border-slate-50 font-mono">
                              <span className="text-slate-400 font-sans">NIS / NISN</span>
                              <span className="col-span-2 text-slate-800 font-bold">{currentStudent.nis} / {currentStudent.nisn || '-'}</span>
                            </div>
                            <div className="grid grid-cols-3 py-1 border-b border-slate-50 font-mono">
                              <span className="text-slate-400 font-sans">No. NIK KTP</span>
                              <span className="col-span-2 text-slate-800 font-bold">{currentStudent.nik || '-'}</span>
                            </div>
                            <div className="grid grid-cols-3 py-1 border-b border-slate-50">
                              <span className="text-slate-400">Jenis Kelamin</span>
                              <span className="col-span-2 text-slate-800 font-bold">{currentStudent.gender || 'Laki-laki'}</span>
                            </div>
                            <div className="grid grid-cols-3 py-1 border-b border-slate-50">
                              <span className="text-slate-400">TTL</span>
                              <span className="col-span-2 text-slate-800 font-bold">
                                {currentStudent.birthPlace ? `${currentStudent.birthPlace}, ` : ''}{currentStudent.birthDate ? new Date(currentStudent.birthDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) : '-'}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 py-1 border-b border-slate-50 font-mono">
                              <span className="text-slate-400 font-sans">No. KK / Akte</span>
                              <span className="col-span-2 text-slate-800 font-bold">{currentStudent.kkNumber || '-'} / {currentStudent.birthCertNumber || '-'}</span>
                            </div>
                            <div className="grid grid-cols-3 py-1 border-b border-slate-50 font-mono">
                              <span className="text-slate-400 font-sans">No. HP / WA</span>
                              <span className="col-span-2 text-slate-800 font-bold">{currentStudent.phone || '-'}</span>
                            </div>
                            <div className="grid grid-cols-3 py-1">
                              <span className="text-slate-400">Tinggal Bersama</span>
                              <span className="col-span-2 text-slate-800 font-bold">{currentStudent.livingWith || 'Orang Tua'}</span>
                            </div>
                            <div className="grid grid-cols-3 py-1">
                              <span className="text-slate-400">Anak Ke / Sdr</span>
                              <span className="col-span-2 text-slate-800 font-mono font-bold">Anak ke-{currentStudent.childOrder || '1'} (Dari {Number(currentStudent.siblingsCount || 0) + 1} bersaudara)</span>
                            </div>
                            <div className="pt-2 border-t border-slate-100 flex flex-col gap-1">
                              <span className="text-slate-400">Alamat Domisili Siswa</span>
                              <p className="text-slate-700 leading-relaxed font-bold block">{currentStudent.address || 'Alamat tidak diinput'}</p>
                            </div>
                            <div className="pt-2 border-t border-slate-100 flex flex-col gap-1">
                              <span className="text-slate-455 font-bold text-[9.5px] uppercase tracking-wider block">Berkas Google Drive</span>
                              {currentStudent.googleDriveLink ? (
                                <a 
                                  href={currentStudent.googleDriveLink} 
                                  target="_blank" 
                                  rel="noreferrer"
                                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center justify-center gap-2 transition text-xs rounded-xl shadow-sm hover:shadow-md uppercase tracking-wider w-full text-center"
                                >
                                  <ExternalLink size={13} /> BERKAS SISWA
                                </a>
                              ) : (
                                <span className="text-slate-400 italic text-[10px]">Belum diinput / belum ada berkas Google Drive</span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Section II: Orang Tua */}
                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-3xs flex flex-col gap-3">
                          <h5 className="font-black text-xs text-slate-900 border-b border-slate-100 pb-2 uppercase tracking-wide flex items-center gap-1.5 text-indigo-700">
                            👨🏼‍👩🏼‍👦🏼 II. Biodata Orang Tua Kandung
                          </h5>
                          <div className="space-y-4">
                            {/* Ayah */}
                            <div>
                              <span className="text-[10px] font-black uppercase text-indigo-500 block mb-1">👨🏼‍💼 Data Ayah</span>
                              <div className="space-y-1.5 text-[11px] font-semibold text-slate-650">
                                <div className="flex justify-between border-b border-slate-50 py-0.5">
                                  <span className="text-slate-400">Nama Lengkap</span>
                                  <span className="text-slate-800 font-bold">{currentStudent.fatherName || '-'}</span>
                                </div>
                                <div className="flex justify-between border-b border-slate-50 py-0.5">
                                  <span className="text-slate-400">NIK Ayah</span>
                                  <span className="text-slate-800 font-mono">{currentStudent.fatherNik || '-'}</span>
                                </div>
                                <div className="flex justify-between border-b border-slate-50 py-0.5">
                                  <span className="text-slate-400">Pekerjaan / Gaji</span>
                                  <span className="text-slate-808">{currentStudent.fatherOccupation || '-'} {currentStudent.fatherIncome ? `(Rp ${Number(currentStudent.fatherIncome).toLocaleString('id-ID')})` : ''}</span>
                                </div>
                                <div className="flex justify-between py-0.5">
                                  <span className="text-slate-400">Hub WA / Status</span>
                                  <span className="text-slate-800">{currentStudent.fatherPhone || '-'} ({currentStudent.fatherStatus || 'Hidup'})</span>
                                </div>
                              </div>
                            </div>

                            {/* Ibu */}
                            <div className="pt-2 border-t border-slate-100">
                              <span className="text-[10px] font-black uppercase text-indigo-500 block mb-1">👩🏼‍💼 Data Ibu</span>
                              <div className="space-y-1.5 text-[11px] font-semibold text-slate-650">
                                <div className="flex justify-between border-b border-slate-50 py-0.5">
                                  <span className="text-slate-400">Nama Lengkap</span>
                                  <span className="text-slate-800 font-bold">{currentStudent.motherName || '-'}</span>
                                </div>
                                <div className="flex justify-between border-b border-slate-50 py-0.5">
                                  <span className="text-slate-400">NIK Ibu</span>
                                  <span className="text-slate-800 font-mono">{currentStudent.motherNik || '-'}</span>
                                </div>
                                <div className="flex justify-between border-b border-slate-50 py-0.5">
                                  <span className="text-slate-400">Pekerjaan</span>
                                  <span className="text-slate-800">{currentStudent.motherOccupation || '-'}</span>
                                </div>
                                <div className="flex justify-between py-0.5">
                                  <span className="text-slate-400">Hub WA / Status</span>
                                  <span className="text-slate-800">{currentStudent.motherPhone || '-'} ({currentStudent.motherStatus || 'Hidup'})</span>
                                </div>
                              </div>
                            </div>

                            {/* Wali */}
                            <div className="pt-2 border-t border-slate-100 bg-slate-50/50 p-2.5 rounded-xl border border-slate-150">
                              <span className="text-[10px] font-black uppercase text-slate-500 block mb-1">💼 III. Pihak Wali (Jika Ada)</span>
                              {currentStudent.guardianIsSameAsFather ? (
                                <span className="text-[10.5px] font-bold text-slate-455 italic flex items-center gap-1">✔ Wali diwakili langsung oleh Ayah kandung.</span>
                              ) : currentStudent.guardianName ? (
                                <div className="space-y-1.5 text-[11px] font-semibold text-slate-650">
                                  <div className="flex justify-between py-0.5">
                                    <span className="text-slate-400">Nama Wali</span>
                                    <span className="text-slate-800 font-bold">{currentStudent.guardianName}</span>
                                  </div>
                                  <div className="flex justify-between py-0.5">
                                    <span className="text-slate-400">Hub Kontak</span>
                                    <span className="text-slate-800 font-mono">{currentStudent.guardianPhone || '-'}</span>
                                  </div>
                                </div>
                              ) : (
                                <span className="text-[10.5px] text-slate-400 block">Belum ada data wali tambahan terinput.</span>
                              )}
                            </div>

                          </div>
                        </div>
                      </div>
                    </>
                  )}

                </div>
              )}

              {/* ================= TAB: MENU UTAMA RAPOR (SUB-MENU: RAPOR TENGAH & AKHIR SEMESTER) ================= */}
              {activeTab === 'rapor' && currentStudent && (
                <div className="flex flex-col gap-6 animate-fade-in text-left">
                  {/* Sub Navigation Bar: Rapor Tengah Semester & Rapor Akhir Semester */}
                  <div className="flex items-center justify-between border-b border-slate-200 pb-3 flex-wrap gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setRaporSubTab('tengah_semester')}
                        className={`px-4 py-2.5 rounded-2xl text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer ${
                          raporSubTab === 'tengah_semester'
                            ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25'
                            : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
                        }`}
                      >
                        <GraduationCap size={15} />
                        <span>Rapor Tengah Semester (PTS / STS)</span>
                        {reportReleaseConfig.midtermReleased ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500 text-white">
                            ✓ Dirilis ke Siswa
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-200 text-slate-600">
                            Belum Dirilis
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setRaporSubTab('akhir_semester')}
                        className={`px-4 py-2.5 rounded-2xl text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer ${
                          raporSubTab === 'akhir_semester'
                            ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25'
                            : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
                        }`}
                      >
                        <Award size={15} />
                        <span>Rapor Akhir Semester</span>
                        {reportReleaseConfig.finalReleased ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500 text-white">
                            ✓ Dirilis ke Siswa
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-200 text-slate-600">
                            Belum Dirilis
                          </span>
                        )}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={fetchReportReleaseStatus}
                      disabled={isRefreshingRaporStatus}
                      className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
                      title="Segarkan status rilis rapor dari Waka Kurikulum"
                    >
                      <RefreshCw size={13} className={isRefreshingRaporStatus ? 'animate-spin' : ''} />
                      <span>Segarkan Status</span>
                    </button>
                  </div>

                  {/* ================= SUB TAB 1: RAPOR TENGAH SEMESTER ================= */}
                  {raporSubTab === 'tengah_semester' && (
                    <>
                      {!reportReleaseConfig.midtermReleased ? (
                        /* KONDISI: BELUM DIRILIS WAKA KURIKULUM */
                        <div className="bg-white border border-slate-200 rounded-3xl p-8 sm:p-12 text-center shadow-sm max-w-xl mx-auto my-6 space-y-4 animate-fade-in">
                          <div className="h-16 w-16 mx-auto rounded-3xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center">
                            <Lock size={30} />
                          </div>
                          <div>
                            <span className="text-[10px] font-black uppercase text-amber-600 bg-amber-50 border border-amber-200 px-3 py-1 rounded-full">
                              Menunggu Rilis Waka Kurikulum
                            </span>
                            <h3 className="font-extrabold text-xl text-slate-900 mt-3">
                              Rapor Tengah Semester Belum Dirilis
                            </h3>
                            <p className="text-xs text-slate-500 mt-2 max-w-md mx-auto leading-relaxed">
                              Lembar hasil belajar Penilaian Tengah Semester (PTS / STS) Kurikulum Merdeka untuk kelas <strong>{currentStudent.class}</strong> belum dirilis secara publik oleh Wakil Kepala Sekolah Bidang Kurikulum.
                            </p>
                            <p className="text-[11px] text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">
                              Rapor akan otomatis tampil di akun Anda begitu Waka Kurikulum menekan tombol rilis rapor.
                            </p>
                          </div>
                          <div className="pt-2">
                            <button
                              type="button"
                              onClick={fetchReportReleaseStatus}
                              disabled={isRefreshingRaporStatus}
                              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs rounded-xl shadow-sm transition-all cursor-pointer inline-flex items-center gap-2"
                            >
                              <RefreshCw size={14} className={isRefreshingRaporStatus ? 'animate-spin' : ''} />
                              <span>Periksa Kembali Status Rilis</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* KONDISI: TELAH DIRILIS WAKA KURIKULUM */
                        <div className="flex flex-col gap-5 animate-fade-in">
                          {/* Action Toolbar */}
                          <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] font-black text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md uppercase tracking-wider">
                                  Pratinjau Lembar Rapor Resmi
                                </span>
                                <span className="text-[10px] font-bold text-slate-400">
                                  Kelas {currentStudent.class} &bull; Semester {reportReleaseConfig.activeSemester || 'Ganjil'}
                                </span>
                              </div>
                              <h3 className="font-black text-slate-900 text-lg leading-tight mt-1">
                                {currentStudent.name}
                              </h3>
                            </div>

                            <button
                              type="button"
                              onClick={() => handlePrintStudentReport('tengah_semester')}
                              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs tracking-wider rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 shadow-xs self-start sm:self-auto"
                            >
                              <Printer size={14} />
                              <span>Cetak Lembar Rapor Resmi (A4)</span>
                            </button>
                          </div>

                          {/* Report Card Document Simulation (A4 Look - Exact Sync with WakaKurikulumPanel) */}
                          <div className="bg-white border-2 border-slate-300 rounded-2xl p-6 sm:p-8 shadow-xs text-black font-sans text-xs select-text">
                            {/* 1. KOP Resmi Sekolah (Full kanan-kiri, tanpa garis pembatas) */}
                            {schoolIdentity?.letterhead ? (
                              <div className="-mx-6 -mt-6 sm:-mx-8 sm:-mt-8 mb-5 overflow-hidden rounded-t-2xl">
                                <img
                                  src={schoolIdentity.letterhead}
                                  alt="KOP Resmi Sekolah"
                                  className="w-full h-auto block"
                                  style={{ width: '100%', display: 'block' }}
                                />
                              </div>
                            ) : (
                              <div className="w-full text-center mb-4">
                                <div className="text-xs font-bold tracking-wider uppercase">LEMBAGA PENDIDIKAN MA'ARIF NU</div>
                                <div className="text-base font-black uppercase mt-0.5">{schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}</div>
                                <div className="text-[10px] text-slate-600 mt-0.5">
                                  NPSN: {schoolIdentity?.npsn || '20519280'} &bull; Status Akreditasi: {schoolIdentity?.accreditation || 'A (Unggul)'}
                                </div>
                                <div className="text-[10px] text-slate-600">
                                  {schoolIdentity?.address || "Jl. Dr. Sutomo No. 1 Pandaan, Pasuruan"} &bull; Telp: {schoolIdentity?.phone || "0343-631234"}
                                </div>
                              </div>
                            )}

                            {/* 2. Judul Dokumen Rapor */}
                            <div className="text-center my-3">
                              <h4 className="font-extrabold text-sm uppercase underline tracking-wide">
                                LAPORAN PENILAIAN HASIL BELAJAR TENGAH SEMESTER
                              </h4>
                              <p className="font-bold text-xs uppercase mt-0.5">
                                (RAPOR TENGAH SEMESTER)
                              </p>
                            </div>

                            {/* 3. Grid Metadata Identitas Siswa & Sekolah (Dua Kolom) */}
                            {(() => {
                              const nameLen = (currentStudent.name || '').trim().length;
                              const nameSizeClass = nameLen > 36
                                ? 'text-[10px]'
                                : nameLen > 28
                                ? 'text-[11px]'
                                : nameLen > 22
                                ? 'text-[11.5px]'
                                : 'text-xs';
                              return (
                                <div className="flex justify-between items-start mb-3 text-xs leading-relaxed w-full">
                                  <table className="border-collapse">
                                    <tbody>
                                      <tr>
                                        <td className="font-semibold py-0.5 whitespace-nowrap pr-2">Nama Murid</td>
                                        <td className="py-0.5 whitespace-nowrap">
                                          : <strong className={`${nameSizeClass} inline-block whitespace-nowrap align-middle`}>
                                              {currentStudent.name}
                                            </strong>
                                        </td>
                                      </tr>
                                      <tr>
                                        <td className="font-semibold py-0.5 whitespace-nowrap pr-2">NIS</td>
                                        <td className="py-0.5 font-mono whitespace-nowrap">: {currentStudent.nis || "-"}</td>
                                      </tr>
                                      <tr>
                                        <td className="font-semibold py-0.5 whitespace-nowrap pr-2">Nama Sekolah</td>
                                        <td className="py-0.5 whitespace-nowrap">: {schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}</td>
                                      </tr>
                                    </tbody>
                                  </table>

                                  <table className="border-collapse ml-auto">
                                    <tbody>
                                      <tr>
                                        <td className="font-semibold py-0.5 whitespace-nowrap pr-2">Tahun Ajaran</td>
                                        <td className="py-0.5 whitespace-nowrap text-left">: {selectedAcademicYear || reportReleaseConfig.activeAcademicYear || schoolIdentity?.activeAcademicYear || '2026/2027'}</td>
                                      </tr>
                                      <tr>
                                        <td className="font-semibold py-0.5 whitespace-nowrap pr-2">Kelas / Fase</td>
                                        <td className="py-0.5 whitespace-nowrap text-left">: {currentStudent.class} / Fase D</td>
                                      </tr>
                                      <tr>
                                        <td className="font-semibold py-0.5 whitespace-nowrap pr-2">Semester</td>
                                        <td className="py-0.5 whitespace-nowrap text-left">: {reportReleaseConfig.activeSemester || 'Ganjil'}</td>
                                      </tr>
                                    </tbody>
                                  </table>
                                </div>
                              );
                            })()}

                            {/* 4. Tabel Hasil Belajar Tengah Semester */}
                            <div className="font-bold uppercase text-[11px] mb-1">
                              A. CAPAIAN HASIL BELAJAR TENGAH SEMESTER
                            </div>
                            <div className="overflow-x-auto border border-black mb-3">
                              <table className="w-full text-xs border-collapse">
                                <thead>
                                  <tr className="bg-slate-100 text-center font-bold">
                                    <th className="border border-black py-1.5 px-1 w-10">NO</th>
                                    <th className="border border-black py-1.5 px-3 text-left">MATA PELAJARAN</th>
                                    <th className="border border-black py-1.5 px-2 w-28">HARIAN</th>
                                    <th className="border border-black py-1.5 px-2 w-28">ASTS</th>
                                    <th className="border border-black py-1.5 px-2 w-32 bg-slate-200">NILAI AKHIR</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {studentAssessmentsForRapor.length === 0 ? (
                                    <tr>
                                      <td colSpan={5} className="border border-black py-8 text-center text-slate-500 italic">
                                        Belum ada data penilaian mata pelajaran untuk tengah semester ini.
                                      </td>
                                    </tr>
                                  ) : (
                                    studentAssessmentsForRapor.map((s, idx) => (
                                      <tr key={s.id || idx} className="hover:bg-slate-50">
                                        <td className="border border-black py-1.5 px-1 text-center font-medium">{idx + 1}</td>
                                        <td className="border border-black py-1.5 px-3 font-bold">{s.subject}</td>
                                        <td className="border border-black py-1.5 px-2 text-center font-semibold text-slate-700">
                                          {s.avgTp > 0 ? s.avgTp : '-'}
                                        </td>
                                        <td className="border border-black py-1.5 px-2 text-center font-bold text-indigo-700">
                                          {s.pts > 0 ? s.pts : '-'}
                                        </td>
                                        <td className="border border-black py-1.5 px-2 text-center font-black bg-slate-100">
                                          {s.naPts > 0 ? s.naPts : '-'}
                                        </td>
                                      </tr>
                                    ))
                                  )}
                                </tbody>
                                {studentAssessmentsForRapor.length > 0 && (
                                  <tfoot>
                                    <tr className="bg-slate-50 font-bold text-center">
                                      <td colSpan={4} className="border border-black py-1.5 px-3 text-right">JUMLAH NILAI</td>
                                      <td className="border border-black py-1.5 px-2 font-black">{totalScore}</td>
                                    </tr>
                                    <tr className="bg-slate-50 font-bold text-center">
                                      <td colSpan={4} className="border border-black py-1.5 px-3 text-right">RATA-RATA NILAI</td>
                                      <td className="border border-black py-1.5 px-2 font-black">{avgScore}</td>
                                    </tr>
                                  </tfoot>
                                )}
                              </table>
                            </div>

                            {/* 5. REKAPITULASI KEHADIRAN (ABSENSI) SEBELUM CATATAN WALI KELAS */}
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 mb-4 items-stretch">
                              {/* Absensi (5 Cols) */}
                              <div className="md:col-span-5 flex flex-col">
                                <div className="font-bold uppercase text-[11px] mb-1">
                                  B. REKAPITULASI KEHADIRAN
                                </div>
                                <table className="w-full text-xs border border-black border-collapse h-full">
                                  <tbody>
                                    <tr>
                                      <td className="border border-black py-1 px-2 w-7/12">Sakit (S)</td>
                                      <td className="border border-black py-1 px-2 text-center font-bold">{studentRaporAttendance.Sakit} Hari</td>
                                    </tr>
                                    <tr>
                                      <td className="border border-black py-1 px-2">Izin (I)</td>
                                      <td className="border border-black py-1 px-2 text-center font-bold">{studentRaporAttendance.Izin} Hari</td>
                                    </tr>
                                    <tr>
                                      <td className="border border-black py-1 px-2">Tanpa Keterangan (A)</td>
                                      <td className="border border-black py-1 px-2 text-center font-bold">{studentRaporAttendance.Alpa} Hari</td>
                                    </tr>
                                    <tr className="bg-slate-100 font-bold">
                                      <td className="border border-black py-1 px-2">Jumlah Tidak Hadir</td>
                                      <td className="border border-black py-1 px-2 text-center">
                                        {studentRaporAttendance.Sakit + studentRaporAttendance.Izin + studentRaporAttendance.Alpa} Hari
                                      </td>
                                    </tr>
                                  </tbody>
                                </table>
                              </div>

                              {/* Catatan Wali Kelas (7 Cols) */}
                              <div className="md:col-span-7 flex flex-col">
                                <div className="font-bold uppercase text-[11px] mb-1">
                                  C. CATATAN WALI KELAS
                                </div>
                                <div className="border border-black p-3 text-xs leading-relaxed italic bg-white flex-1 min-h-[70px]">
                                  {studentNote ? (
                                    `"${studentNote}"`
                                  ) : (
                                    <span className="text-slate-400 not-italic">(Catatan dikosongkan)</span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* 6. Kolom Tanda Tangan (3 Kolom: Orang Tua, Wali Kelas, Kepala Sekolah) */}
                            <table className="w-full text-xs mt-6 border-collapse">
                              <tbody>
                                <tr>
                                  <td className="w-1/3 text-center align-top">
                                    Mengetahui,<br />
                                    Orang Tua / Wali Murid
                                    <div className="h-14"></div>
                                    ( .................................................. )
                                  </td>
                                  <td className="w-1/3 text-center align-top">
                                    Pandaan, {raporDateStr}<br />
                                    Wali Kelas {currentStudent.class}
                                    <div className="h-14"></div>
                                    <u><strong>{homeroomTeacherName}</strong></u>
                                  </td>
                                  <td className="w-1/3 text-center align-top">
                                    Mengetahui,<br />
                                    Kepala Sekolah
                                    <div className="h-14 flex items-center justify-center">
                                      {schoolIdentity?.principalSignature ? (
                                        <img
                                          src={schoolIdentity.principalSignature}
                                          alt="TTD Kepala Sekolah"
                                          className="max-h-12 max-w-[120px] object-contain mx-auto"
                                        />
                                      ) : null}
                                    </div>
                                    <u><strong>{schoolIdentity?.principal || "H. Achmad Fauzi, M.Pd"}</strong></u>
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {/* ================= SUB TAB 2: RAPOR AKHIR SEMESTER ================= */}
                  {raporSubTab === 'akhir_semester' && (
                    <>
                      {!reportReleaseConfig.finalReleased ? (
                        /* KONDISI: BELUM DIRILIS WAKA KURIKULUM */
                        <div className="bg-white border border-slate-200 rounded-3xl p-8 sm:p-12 text-center shadow-sm max-w-xl mx-auto my-6 space-y-4 animate-fade-in">
                          <div className="h-16 w-16 mx-auto rounded-3xl bg-purple-50 border border-purple-200 text-purple-600 flex items-center justify-center">
                            <Lock size={30} />
                          </div>
                          <div>
                            <span className="text-[10px] font-black uppercase text-purple-600 bg-purple-50 border border-purple-200 px-3 py-1 rounded-full">
                              Menunggu Rilis Waka Kurikulum
                            </span>
                            <h3 className="font-extrabold text-xl text-slate-900 mt-3">
                              Rapor Akhir Semester Belum Dirilis
                            </h3>
                            <p className="text-xs text-slate-500 mt-2 max-w-md mx-auto leading-relaxed">
                              Lembar laporan hasil belajar Sumatif Akhir Semester (SAS / Rapor Lengkap) Kurikulum Merdeka untuk kelas <strong>{currentStudent.class}</strong> belum dirilis oleh Waka Kurikulum.
                            </p>
                            <p className="text-[11px] text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">
                              Rapor akhir akan otomatis dapat diakses di akun Anda begitu Waka Kurikulum menyelesaikan pengesahan dan merilisnya.
                            </p>
                          </div>
                          <div className="pt-2">
                            <button
                              type="button"
                              onClick={fetchReportReleaseStatus}
                              disabled={isRefreshingRaporStatus}
                              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs rounded-xl shadow-sm transition-all cursor-pointer inline-flex items-center gap-2"
                            >
                              <RefreshCw size={14} className={isRefreshingRaporStatus ? 'animate-spin' : ''} />
                              <span>Periksa Kembali Status Rilis</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* KONDISI: TELAH DIRILIS WAKA KURIKULUM */
                        <div className="flex flex-col gap-5 animate-fade-in">
                          {/* Action Toolbar */}
                          <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[10px] font-black text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md uppercase tracking-wider">
                                  Pratinjau Rapor Akhir Semester (F4 — 2 Halaman)
                                </span>
                                <span className="text-[10px] font-bold text-slate-400">
                                  Kelas {currentStudent.class} &bull; Semester {reportReleaseConfig.activeSemester || 'Ganjil'} &bull; NIS/NISN: {[currentStudent.nis, currentStudent.nisn].filter(Boolean).join(' / ') || '-'}
                                </span>
                              </div>
                              <h3 className="font-black text-slate-900 text-lg leading-tight mt-1">
                                {currentStudent.name}
                              </h3>
                            </div>

                            <button
                              type="button"
                              onClick={() => handlePrintStudentReport('akhir_semester')}
                              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs tracking-wider rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 shadow-xs self-start sm:self-auto"
                            >
                              <Printer size={14} />
                              <span>Cetak Rapor Akhir (F4 - 2 Halaman)</span>
                            </button>
                          </div>

                          {/* Report Card Document Simulation (F4 2 Halaman - Exact Sync with WakaKurikulumPanel) */}
                          <RaporAkhirF4Preview
                            student={currentStudent}
                            subjectRows={studentAssessmentsForRapor}
                            rawAttendance={studentRaporAttendance}
                            studentRecord={
                              raporSemesterData.studentRecords?.[`${currentStudent.id}_${reportReleaseConfig.activeSemester || 'Ganjil'}_${selectedAcademicYear || reportReleaseConfig.activeAcademicYear || schoolIdentity?.activeAcademicYear || '2026/2027'}`] ||
                              raporSemesterData.studentRecords?.[currentStudent.id] ||
                              (currentStudent.nis ? raporSemesterData.studentRecords?.[currentStudent.nis] : undefined)
                            }
                            raporSettings={raporSemesterData.settings}
                            extracurricularMaster={raporSemesterData.extracurricularMaster || []}
                            semester={reportReleaseConfig.activeSemester || 'Ganjil'}
                            academicYear={selectedAcademicYear || reportReleaseConfig.activeAcademicYear || schoolIdentity?.activeAcademicYear || '2026/2027'}
                            homeroomTeacherName={homeroomTeacherName}
                            schoolIdentity={schoolIdentity}
                            formattedDateStr={raporDateStr}
                            editable={false}
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 p-12 text-center shadow-sm flex flex-col items-center justify-center h-64 text-slate-400 gap-3">
            <User size={32} className="text-slate-350" />
            <div>
              <p className="font-bold text-slate-700 text-sm">Portal Belum Memuat Murid</p>
              <p className="text-xs text-slate-400 max-w-[280px] mx-auto mt-1 leading-relaxed">
                Silakan pilih profil murid di kolom sebelah kiri untuk menyimulasikan sistem pembayaran sekolah.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* ================= MOBILE NAVIGATION TAB VIEWS (lg:hidden) ================= */}
      {currentStudent && (
        <div className="md:hidden col-span-1">
          {/* 1. MOBILE TAB: LOG TRANSAKSI */}
          {mobileTab === 'log' && (
            <div className="flex flex-col gap-4 animate-fade-in text-left">
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <div className="flex flex-col gap-1.5 mb-4 text-left">
                  <h3 className="font-extrabold text-slate-900 text-sm uppercase tracking-wider">Log & Riwayat Transaksi Siswa</h3>
                  <p className="text-slate-400 text-xs">Rekaman bukti transaksi tabungan dan pembayaran SPP Anda.</p>
                </div>

                {/* Filter Tabs for Mobile logs */}
                <div className="flex gap-2 p-1 bg-slate-100 rounded-lg text-xs font-semibold mb-4">
                  <button
                    onClick={() => setMobileLogFilter('all')}
                    className={`flex-1 py-1.5 rounded-md text-center transition-all cursor-pointer ${
                      mobileLogFilter === 'all'
                        ? 'bg-white text-slate-800 shadow-xs font-bold'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Semua
                  </button>
                  <button
                    onClick={() => setMobileLogFilter('savings')}
                    className={`flex-1 py-1.5 rounded-md text-center transition-all cursor-pointer ${
                      mobileLogFilter === 'savings'
                        ? 'bg-white text-emerald-700 shadow-xs font-bold'
                        : 'text-slate-500 hover:text-emerald-650'
                    }`}
                  >
                    Tabungan
                  </button>
                  <button
                    onClick={() => setMobileLogFilter('spp')}
                    className={`flex-1 py-1.5 rounded-md text-center transition-all cursor-pointer ${
                      mobileLogFilter === 'spp'
                        ? 'bg-white text-indigo-700 shadow-xs font-bold'
                        : 'text-slate-500 hover:text-indigo-650'
                    }`}
                  >
                    SPP
                  </button>
                </div>

                {/* Container Mutasi */}
                <div className="flex flex-col gap-3 max-h-[55vh] overflow-y-auto pr-1">
                  {/* Render Mutasi Tabungan */}
                  {(mobileLogFilter === 'all' || mobileLogFilter === 'savings') && (
                    <div className="flex flex-col gap-2">
                      {(mobileLogFilter === 'savings' || (mobileLogFilter === 'all' && transactions.length > 0)) && (
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Mutasi Tabungan</span>
                      )}
                      {transactions.length === 0 ? (
                        mobileLogFilter === 'savings' && (
                          <p className="text-[11px] text-slate-400 italic bg-slate-50 p-4 rounded-xl text-center border border-dashed border-slate-200">
                            Belum ada riwayat transaksi tabungan untuk siswa ini.
                          </p>
                        )
                      ) : (
                        transactions.map((tx) => {
                          const isDeposit = tx.type === 'deposit';
                          return (
                            <div key={`m-tx-${tx.id}`} className="bg-slate-50 border border-slate-150 rounded-xl p-3.5 flex items-center justify-between gap-3 text-xs text-left">
                              <div className="flex items-center gap-3">
                                <div className={`p-2 rounded-xl shrink-0 ${isDeposit ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                                  {isDeposit ? <ArrowUpRight size={15} /> : <ArrowDownLeft size={15} />}
                                </div>
                                <div className="flex flex-col gap-0.5">
                                  <span className="font-bold text-slate-800 leading-tight block">{tx.notes || 'Penyesuaian Saldo'}</span>
                                  <div className="flex items-center gap-1.5 text-[9px] text-slate-400 mt-0.5 font-medium flex-wrap">
                                    <span className="font-mono">{new Date(tx.createdAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                                    <span>&bull;</span>
                                    <span>{tx.paymentMethod || 'Teller'}</span>
                                    {tx.status === 'pending' && (
                                      <span className="inline-flex px-1 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded text-[8px] font-bold uppercase">
                                        Pending
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span className={`font-black font-mono text-[12px] ${isDeposit ? 'text-emerald-600' : 'text-rose-600'}`}>
                                  {isDeposit ? '+' : '-'}Rp{tx.amount.toLocaleString('id-ID')}
                                </span>
                                {tx.status === 'pending' && (
                                  <button
                                    type="button"
                                    onClick={() => handleCancelSavingsDeposit(tx)}
                                    disabled={cancellingSavingsTxId === tx.id}
                                    className="p-1 px-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 font-bold rounded text-[9px] uppercase flex items-center gap-0.5 shadow-xs transition-all cursor-pointer"
                                    title="Batalkan Setoran Tabungan Online Ini"
                                  >
                                    <XCircle size={10} /> {cancellingSavingsTxId === tx.id ? '...' : 'Batal'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setReceiptToPrint({ type: 'savings', detail: tx, student: currentStudent })}
                                  className="p-1.5 bg-white hover:bg-slate-100 text-slate-500 rounded border border-slate-200 transition-colors cursor-pointer shrink-0"
                                  title="Cetak/Unduh Bukti"
                                >
                                  <Printer size={12} />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {/* Render Mutasi/Tagihan SPP Lunas */}
                  {(mobileLogFilter === 'all' || mobileLogFilter === 'spp') && (
                    <div className="flex flex-col gap-2 mt-2">
                      {(mobileLogFilter === 'spp' || (mobileLogFilter === 'all' && bills.filter(b => b.status === 'paid').length > 0)) && (
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Riwayat SPP Selesai</span>
                      )}
                      {bills.filter(b => b.status === 'paid').length === 0 ? (
                        mobileLogFilter === 'spp' && (
                          <p className="text-[11px] text-slate-400 italic bg-slate-50 p-4 rounded-xl text-center border border-dashed border-slate-200">
                            Belum ada riwayat iuran SPP lunas.
                          </p>
                        )
                      ) : (
                        bills.filter(b => b.status === 'paid').map((bill) => (
                          <div key={`m-spp-${bill.id}`} className="bg-indigo-50/40 border border-indigo-100 rounded-xl p-3.5 flex items-center justify-between gap-3 text-xs text-left">
                            <div className="flex items-center gap-3">
                              <div className="p-2 rounded-xl bg-indigo-100 text-indigo-700 shrink-0">
                                <CreditCard size={15} />
                              </div>
                              <div className="flex flex-col gap-0.5">
                                <span className="font-bold text-slate-800 leading-tight">SPP {bill.month} {bill.year}</span>
                                <div className="flex items-center gap-1.5 text-[9px] text-indigo-600 font-bold uppercase tracking-wider mt-0.5">
                                  <span>TERBAYAR 🎉</span>
                                  {bill.paidAt && (
                                    <>
                                      <span>&bull;</span>
                                      <span className="font-mono text-slate-400">{new Date(bill.paidAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-extrabold text-[12px] text-indigo-700 font-mono">
                                Rp{bill.amount.toLocaleString('id-ID')}
                              </span>
                              <button
                                type="button"
                                onClick={() => setReceiptToPrint({ type: 'spp', detail: bill, student: currentStudent })}
                                className="p-1.5 bg-white hover:bg-indigo-100/50 text-indigo-600 rounded border border-indigo-150 transition-colors cursor-pointer shrink-0"
                                title="Cetak/Unduh Bukti"
                              >
                                <Printer size={12} />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. MOBILE TAB: NOTIFIKASI LONCENG */}
          {mobileTab === 'lonceng' && (
            <div className="flex flex-col gap-4 animate-fade-in text-left">
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <div className="flex flex-col gap-1.5 mb-4 text-left">
                  <h3 className="font-extrabold text-slate-900 text-sm uppercase tracking-wider flex items-center gap-2">
                    <span className="relative inline-block">
                      <Bell size={16} className="text-slate-800" />
                      {notifications.filter(n => isNotificationForThisStudent(n, currentStudent?.id) && !readNotifIds.includes(n.id)).length > 0 && (
                        <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-rose-500 rounded-full ring-2 ring-white animate-pulse" />
                      )}
                    </span>
                    Notifikasi Sekolah
                  </h3>
                  <p className="text-slate-400 text-xs text-left">Pemberitahuan resmi iuran SPP, mutasi tabungan, pembayaran lain-lain, KBM, bimbingan konseling (BK), dan informasi sekolah.</p>
                </div>

                {/* Pengaturan Push Notifikasi Browser & Aplikasi PWA */}
                <div className="mb-3.5">
                  <PushNotificationToggleBanner
                    variant="card"
                    accountName={currentStudent?.name}
                    studentId={currentStudent?.id}
                    schoolLogo={schoolIdentity?.logo}
                  />
                </div>

                {/* Filter Cari Notifikasi */}
                <div className="relative mb-3">
                  <input
                    type="text"
                    placeholder="Cari pengumuman atau kata kunci..."
                    value={mobileNotifSearch}
                    onChange={(e) => setMobileNotifSearch(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-600 transition-all font-semibold"
                  />
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
                  </div>
                </div>

                {/* Category Filter Tabs */}
                {(() => {
                  const studentNotifs = notifications.filter(n => isNotificationForThisStudent(n, currentStudent?.id));
                  const counts = getCategoryCounts(studentNotifs, mobileNotifSearch);

                  return (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-2.5 mb-3 scrollbar-none select-none">
                      {CATEGORY_TABS.map((tab) => {
                        const count = counts[tab.id] || 0;
                        const isActive = activeNotifCategory === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveNotifCategory(tab.id)}
                            className={`px-3 py-1.5 rounded-xl border text-[11px] font-extrabold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                              isActive ? tab.activeClass : tab.inactiveClass
                            }`}
                          >
                            <span>{tab.shortLabel}</span>
                            <span
                              className={`px-1.5 py-0.2 text-[9.5px] rounded-full font-black ${
                                isActive ? 'bg-white/20 text-white' : tab.badgeBg
                              }`}
                            >
                              {count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}

                {/* List Notifikasi */}
                <div className="flex flex-col gap-3.5 pr-1">
                  {(() => {
                    const studentNotifs = notifications.filter(n => isNotificationForThisStudent(n, currentStudent?.id));
                    const filtered = filterNotificationsByCategory(studentNotifs, activeNotifCategory, mobileNotifSearch);

                    if (filtered.length === 0) {
                      return (
                        <div className="text-center py-10 px-4 bg-slate-50 border border-slate-100 rounded-2xl flex flex-col items-center justify-center text-slate-400 gap-2.5">
                          <Bell size={24} className="text-slate-300 stroke-1" />
                          <div>
                            <p className="font-bold text-slate-600 text-[11px]">Belum Ada Pengumuman Pada Kategori Ini</p>
                            <p className="text-[10px] text-slate-400 mt-0.5">Semua notifikasi penting wali murid akan muncul di sini.</p>
                          </div>
                        </div>
                      );
                    }

                    return filtered.map((notif) => {
                      const category = getNotificationCategory(notif);
                      let bgClass = 'bg-slate-50/70 border-slate-200';
                      let barColor = 'bg-slate-600';
                      let labelText = 'Info Sekolah';
                      let categoryPillClass = 'bg-slate-100 text-slate-700 border-slate-200';

                      if (category === 'kbm') {
                        bgClass = 'bg-sky-50/50 border-sky-150';
                        barColor = 'bg-sky-600';
                        labelText = 'KBM & Akademik';
                        categoryPillClass = 'bg-sky-100 text-sky-800 border-sky-200';
                      } else if (category === 'pembayaran') {
                        bgClass = 'bg-emerald-50/50 border-emerald-150';
                        barColor = 'bg-emerald-600';
                        labelText = 'Pembayaran & Keuangan';
                        categoryPillClass = 'bg-emerald-100 text-emerald-800 border-emerald-200';
                      } else if (category === 'bk') {
                        bgClass = 'bg-purple-50/50 border-purple-150';
                        barColor = 'bg-purple-600';
                        labelText = 'BK & Konseling';
                        categoryPillClass = 'bg-purple-100 text-purple-800 border-purple-200';
                      } else {
                        bgClass = 'bg-indigo-50/40 border-indigo-150';
                        barColor = 'bg-indigo-600';
                        labelText = 'Admin & Pengumuman';
                        categoryPillClass = 'bg-indigo-100 text-indigo-800 border-indigo-200';
                      }

                      // Robust helper to resolve descriptions from any source or keyword patterns
                      const getNotifDetails = (n: RealtimeNotification): string => {
                        if (n.message && n.message.trim() !== '') return n.message;
                        const anyNotif = n as any;
                        if (anyNotif.pesan && anyNotif.pesan.trim() !== '') return anyNotif.pesan;
                        if (anyNotif.notes && anyNotif.notes.trim() !== '') return anyNotif.notes;
                        if (anyNotif.description && anyNotif.description.trim() !== '') return anyNotif.description;
                        if (anyNotif.content && anyNotif.content.trim() !== '') return anyNotif.content;
                        if (anyNotif.messageText && anyNotif.messageText.trim() !== '') return anyNotif.messageText;

                        const lowerTitle = (n.title || "").toLowerCase();
                        if (lowerTitle.includes("identitas")) {
                          return "Data administrasi dan identitas resmi SMP MA'ARIF NU PANDAAN berhasil dimutakhirkan oleh Administrator.";
                        }
                        if (lowerTitle.includes("massal") || lowerTitle.includes("bulk")) {
                          return `Prosedur penarikan tabungan massal perwalian kelas berhasil dibukukan oleh sistem teller sekolah secara aman.`;
                        }
                        if (lowerTitle.includes("tarik") || lowerTitle.includes("tabungan") || lowerTitle.includes("withdraw")) {
                          return "Mutasi rekening atau status penarikan tabungan siswa telah dicatat dan didebet sesuai otorisasi.";
                        }
                        if (lowerTitle.includes("setoran") || lowerTitle.includes("deposit")) {
                          return "Mutasi penyetoran dana tabungan siswa telah berhasil diverifikasi dan ditambahkan ke saldo utama.";
                        }
                        if (lowerTitle.includes("gateway") || lowerTitle.includes("biaya") || lowerTitle.includes("midtrans")) {
                          return "Konfigurasi payment gateway otomatis dan biaya administrasi diperbarui untuk opsi pelunasan SPP online.";
                        }
                        if (lowerTitle.includes("spp") || lowerTitle.includes("bayar") || lowerTitle.includes("lunas")) {
                          return "Catatan pelunasan iuran bulanan SPP wajib siswa berhasil dicatatkan dalam server keuangan sekolah.";
                        }
                        if (lowerTitle.includes("sandi") || lowerTitle.includes("katasandi") || lowerTitle.includes("password")) {
                          return "Pengaturan kata sandi akun masuk portal siswa & wali murid berhasil diperbarui demi tujuan keamanan.";
                        }
                        return "Pengumuman berkala reguler mengenai kemajuan akademik dan aktivitas operasional harian sekolah.";
                      };

                      const fullMessage = getNotifDetails(notif);

                      return (
                        <div key={`m-notif-${notif.id}`} className={`p-4 rounded-xl border ${bgClass} flex flex-col gap-2 relative overflow-hidden text-left shadow-xs transition-colors`}>
                          <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${barColor}`} />
                          
                          {/* Title and Badge Metadata Row */}
                          <div className="flex justify-between items-start gap-3 pl-2.5">
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`px-2 py-0.5 rounded-md border text-[8.5px] font-black uppercase tracking-wider ${categoryPillClass}`}>
                                  {labelText}
                                </span>
                              </div>
                              <h4 className="font-extrabold text-slate-900 text-xs sm:text-sm leading-tight pr-10">{notif.title}</h4>
                            </div>
                            <span className="text-[9px] text-slate-500 font-mono font-bold whitespace-nowrap hidden sm:inline-block">
                              {new Date(notif.createdAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>

                          {/* Mobile Screen Spec Date Badge */}
                          <div className="pl-2.5 text-[9px] text-slate-500 font-mono font-bold block sm:hidden">
                            {new Date(notif.createdAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                          </div>

                          {/* High Contrast Detailed Message Grid (Keterangan) */}
                          <div className="pl-2.5 mt-1 pb-0.5">
                            <span className="text-[9px] font-black text-slate-700 uppercase tracking-wider block mb-1">Keterangan:</span>
                            <p className="text-[12px] sm:text-xs text-slate-900 leading-relaxed font-bold break-words px-2.5 py-1.5 bg-white/80 border border-slate-250/25 rounded-lg">
                              {fullMessage}
                            </p>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* 3. MOBILE TAB: PROFIL ORANG */}
          {mobileTab === 'orang' && (
            <div className="flex flex-col gap-5 animate-fade-in text-left">
              {/* Digital School Card Samping */}
              <div className="bg-slate-900 text-slate-200 p-6 rounded-2xl border border-slate-800 shadow-xl relative overflow-hidden">
                <div className="absolute -right-16 -top-16 w-48 h-48 rounded-full bg-indigo-500/10 blur-2xl pointer-events-none" />
                <div className="absolute -left-12 -bottom-12 w-36 h-36 rounded-full bg-emerald-500/10 blur-xl pointer-events-none" />

                <div className="flex justify-between items-start mb-5">
                  <div className="flex flex-col gap-0.5 text-left">
                    <span className="text-[9px] font-black text-emerald-400 uppercase tracking-widest leading-none">Kartu Profil Siswa</span>
                    <span className="text-slate-400 text-[10px] mt-0.5 leading-none">{schoolIdentity?.name || "SMP Maarif NU Pandaan"}</span>
                  </div>
                  <span className="bg-emerald-500 text-white text-[10px] font-black uppercase px-2.5 py-0.5 rounded-md tracking-wider">
                    Kelas {currentStudent.class}
                  </span>
                </div>

                <div className="flex flex-col gap-3.5 border-t border-slate-800/80 pt-4">
                  <div className="flex flex-col gap-0.5 text-left">
                    <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wide">Nama Lengkap Siswa</span>
                    <span className="text-base font-extrabold text-white leading-tight block">{currentStudent.name}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-4 mt-1.5">
                    <div className="flex flex-col gap-0.5 text-left">
                      <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wide">Nomor Induk Siswa (NIS)</span>
                      <span className="text-xs font-mono font-bold text-slate-300 bg-slate-800/55 border border-slate-700/50 px-2 py-0.5 rounded w-fit">{currentStudent.nis}</span>
                    </div>
                    <div className="flex flex-col gap-0.5 text-left">
                      <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wide">Kontak Wali Phone</span>
                      <span className="text-xs font-semibold text-slate-300">{currentStudent.phone}</span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-0.5 text-left mt-1">
                    <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wide">Orang Tua / Wali Sesi</span>
                    <span className="text-xs font-semibold text-slate-300">Bp/Ibu {currentStudent.name.split(' ')[0]}</span>
                  </div>
                </div>
              </div>

              {/* Security password form */}
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col gap-3">
                <div className="flex items-center gap-2 justify-between">
                  <div className="flex items-center gap-1.5">
                    <Key size={14} className="text-amber-500" />
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Ubah Kata Sandi Akun</span>
                  </div>
                </div>
                
                <p className="text-[11px] text-slate-500 leading-relaxed text-left">
                  Sandi bawaan Anda adalah nomor <span className="font-mono font-bold bg-slate-100/100 px-1 py-0.5 rounded text-slate-700">NIS Siswa</span> atau <span className="font-mono font-bold bg-slate-100/100 px-1 py-0.5 rounded text-slate-700">123456</span>. Amankan dengan sandi baru di sini.
                </p>

                <form onSubmit={handlePasswordChangeSubmit} className="flex flex-col gap-3.5 mt-2 border-t border-slate-100 pt-3">
                  {passwordError && (
                    <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 rounded-lg font-bold flex items-center gap-1.5 text-[11px] text-left">
                      <AlertCircle size={14} /> {passwordError}
                    </div>
                  )}

                  {passwordSuccess && (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-250 text-emerald-800 rounded-lg font-bold flex items-center gap-1.5 text-[11px] text-left">
                      <Check size={14} /> {passwordSuccess}
                    </div>
                  )}

                  <div className="flex flex-col gap-1 text-left">
                    <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wide">Kata Sandi Lama / Default *</label>
                    <input
                      type="password"
                      required
                      placeholder="Masukkan sandi lama"
                      value={oldPassword}
                      onChange={(e) => setOldPassword(e.target.value)}
                      className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-indigo-600 transition-all text-slate-800 focus:ring-1 focus:ring-indigo-600"
                    />
                  </div>

                  <div className="flex flex-col gap-1 text-left">
                    <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wide">Kata Sandi Baru *</label>
                    <input
                      type="password"
                      required
                      placeholder="Minimal 6 karakter"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-indigo-600 transition-all text-slate-800 focus:ring-1 focus:ring-indigo-600"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={changingPassword}
                    className="w-full mt-1.5 py-2.5 bg-slate-900 hover:bg-slate-950 text-white font-bold rounded-lg text-xs uppercase tracking-wider transition-all shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    {changingPassword ? 'Sedang Memproses...' : 'Ubah Sandi Baru Anda 🔐'}
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= PERSISTENT BOTTOM NAVIGATION BAR (Selaras di Semua Akun) ================= */}
      {currentStudent && (
        <div 
          style={{ contentVisibility: 'auto' }}
          className="fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 shadow-[0_-4px_12px_rgba(0,0,0,0.05)] px-4 py-2 flex md:hidden justify-around items-center h-16 no-print select-none"
        >
          {/* Menu 1 (Home - paling kiri) */}
          <button
            type="button"
            onClick={() => {
              setMobileTab('beranda');
              setActiveTab('spp');
              setShowMoreMenu(false);
            }}
            className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
          >
            <div className={`p-1.5 rounded-xl transition-colors ${mobileTab === 'beranda' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
              <Home size={20} className={mobileTab === 'beranda' ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
            </div>
            <span className={`text-[9.5px] leading-none ${mobileTab === 'beranda' ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Beranda</span>
          </button>

          {/* Menu 2 (Log Trx) */}
          <button
            type="button"
            onClick={() => {
              setMobileTab('log');
              setShowMoreMenu(false);
            }}
            className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
          >
            <div className={`p-1.5 rounded-xl transition-colors ${mobileTab === 'log' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
              <History size={20} className={mobileTab === 'log' ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
            </div>
            <span className={`text-[9.5px] leading-none ${mobileTab === 'log' ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Log Trx</span>
          </button>

          {/* Menu 3 (Notifikasi) */}
          <button
            type="button"
            onClick={() => {
              setMobileTab('lonceng');
              setShowMoreMenu(false);
            }}
            className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all relative"
          >
            <div className={`p-1.5 rounded-xl transition-colors relative ${mobileTab === 'lonceng' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
              <Bell size={20} className={mobileTab === 'lonceng' ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
              {notifications.filter(n => isNotificationForThisStudent(n, currentStudent?.id) && !readNotifIds.includes(n.id)).length > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 text-[8px] font-black text-white px-1 leading-none shadow-sm border border-white">
                  {notifications.filter(n => isNotificationForThisStudent(n, currentStudent?.id) && !readNotifIds.includes(n.id)).length}
                </span>
              )}
            </div>
            <span className={`text-[9.5px] leading-none ${mobileTab === 'lonceng' ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Notif</span>
          </button>

          {/* Menu 4 (Profil) */}
          <button
            type="button"
            onClick={() => {
              setMobileTab('orang');
              setShowMoreMenu(false);
            }}
            className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
          >
            <div className={`p-1.5 rounded-xl transition-colors ${mobileTab === 'orang' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
              <User size={20} className={mobileTab === 'orang' ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
            </div>
            <span className={`text-[9.5px] leading-none ${mobileTab === 'orang' ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Profil</span>
          </button>

          {/* Menu 5 (Lainnya - 4 kotak, paling kanan) */}
          <button
            type="button"
            onClick={() => setShowMoreMenu(prev => !prev)}
            className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
          >
            <div className={`p-1.5 rounded-xl transition-colors ${showMoreMenu ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
              <LayoutGrid size={20} className={showMoreMenu ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
            </div>
            <span className={`text-[9.5px] leading-none ${showMoreMenu ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Lainnya</span>
          </button>
        </div>
      )}

      {/* Slide-over menu bottom sheet overlay for "Lainnya" */}
      <AnimatePresence>
        {showMoreMenu && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.3 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowMoreMenu(false)}
              className="fixed inset-0 z-40 bg-black"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed bottom-16 left-0 right-0 z-40 bg-white border-t border-slate-200 rounded-t-3xl p-5 shadow-2xl text-left flex flex-col gap-2 max-h-[85vh] overflow-y-auto pb-8 shadow-[0_-5px_20px_rgba(0,0,0,0.1)]"
            >
              {/* Android Top Drag Handle */}
              <div className="w-12 h-1.5 bg-slate-300 rounded-full mx-auto mb-1 shrink-0" />

              {/* Minimal Header */}
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-indigo-600" />
                  <h4 className="text-slate-900 font-bold text-sm tracking-tight">
                    Menu Lainnya
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMoreMenu(false)}
                  className="w-7 h-7 flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 font-bold text-xs cursor-pointer transition-colors"
                >
                  ✕
                </button>
              </div>

              {/* 3 Horizontal Columns Android App Drawer Grid */}
              <div className="grid grid-cols-3 gap-y-4 gap-x-2 py-2">
                {/* 1. Ujian Online (CBT) (Dipindahkan dari Menu Utama Beranda Mobile) */}
                <button
                  id="mobile-menu-ujian-online"
                  type="button"
                  onClick={() => {
                    setMobileTab('beranda');
                    setActiveTab('ujian_online');
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#185abd] to-indigo-700 shadow-md shadow-blue-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    <Award className="w-7 h-7 text-white stroke-[2.2]" />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Ujian Online
                  </span>
                </button>

                {/* 2. Sistem Kartu QR (Dipindahkan dari Menu Utama Beranda) */}
                <button
                  type="button"
                  onClick={() => {
                    setMobileTab('beranda');
                    setActiveTab('kartu_qr');
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 shadow-md shadow-cyan-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    <QrCode className="w-7 h-7 text-white stroke-[2.2]" />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Sistem Kartu QR
                  </span>
                </button>

                {/* 2. Cetak Kartu Fisik */}
                <button
                  type="button"
                  onClick={() => {
                    setPrintQrCard(true);
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 shadow-md shadow-indigo-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    <Printer className="w-7 h-7 text-white stroke-[2.2]" />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Cetak Kartu
                  </span>
                </button>

                {/* 3. Ubah Kata Sandi */}
                <button
                  type="button"
                  onClick={() => {
                    setMobileTab('orang');
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 shadow-md shadow-amber-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    <Key className="w-7 h-7 text-white stroke-[2.2]" />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Ubah Sandi
                  </span>
                </button>

                {/* 4. Unduh APK */}
                <button
                  type="button"
                  onClick={() => {
                    if (schoolIdentity?.apkUrl) {
                      window.open(schoolIdentity.apkUrl, "_blank");
                    } else {
                      alert("Link unduhan Android belum diatur oleh Administrator.");
                    }
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-green-600 shadow-md shadow-emerald-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    <Smartphone className="w-7 h-7 text-white stroke-[2.2]" />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Unduh APK
                  </span>
                </button>

                {/* 5. Unduh iOS */}
                <button
                  type="button"
                  onClick={() => {
                    if (schoolIdentity?.iosUrl) {
                      window.open(schoolIdentity.iosUrl, "_blank");
                    } else {
                      alert("Link unduhan iOS belum diatur oleh Administrator.");
                    }
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-slate-700 to-slate-900 shadow-md shadow-slate-700/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    <Apple className="w-7 h-7 text-white stroke-[2.2]" />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Aplikasi iOS
                  </span>
                </button>

                {/* 6. Keluar Sesi */}
                <button
                  type="button"
                  onClick={() => {
                    onLogout && onLogout();
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-rose-500 to-red-600 shadow-md shadow-rose-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    <LogOut className="w-7 h-7 text-white stroke-[2.2]" />
                  </div>
                  <span className="text-[11px] font-semibold text-rose-600 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Keluar Sesi
                  </span>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Sticky Floating Payment Cart Bar */}
      <AnimatePresence>
        {cartBillIds.length > 0 && currentStudent && (
          <motion.div
            initial={{ opacity: 0, y: 100 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 100 }}
            className="fixed bottom-6 left-6 right-6 md:left-[35%] md:right-10 z-40"
          >
            <div className="bg-slate-900 text-white rounded-2xl border border-slate-800 shadow-2xl p-4 md:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 ring-2 ring-indigo-500/50">
              <div className="flex items-center gap-3.5 text-left w-full sm:w-auto">
                <div className="bg-indigo-600 text-white p-2.5 rounded-xl flex items-center justify-center shrink-0 shadow-lg shadow-indigo-500/30">
                  <LayoutGrid className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <h5 className="font-extrabold text-sm text-white tracking-tight flex items-center gap-2">
                    Keranjang Pembayaran ({cartBillIds.length} Item)
                  </h5>
                  <p className="text-slate-400 text-[10px] font-medium leading-none mt-1">
                    Total: <strong className="text-indigo-400 font-mono text-xs">Rp {(
                      bills.filter(b => cartBillIds.includes(b.id)).reduce((sum, b) => sum + b.amount, 0) +
                      (miscBills || []).filter(b => cartBillIds.includes(b.id)).reduce((sum, b) => sum + Math.max(0, Number(b.amount || 0) - Number(b.paidAmount || 0)), 0) +
                      cartBillIds
                        .filter(id => typeof id === "string" && id.startsWith("savings-deposit-"))
                        .reduce((sum, id) => {
                          const parts = id.split("-");
                          const amt = Number(parts[parts.length - 1]);
                          return sum + (isNaN(amt) ? 0 : amt);
                        }, 0)
                    ).toLocaleString('id-ID')}</strong>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 w-full sm:w-auto justify-end border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-800">
                <button
                  type="button"
                  onClick={handleClearCart}
                  className="px-3.5 py-2 hover:bg-slate-800 text-slate-350 hover:text-white font-extrabold text-[10px] uppercase tracking-wider rounded-xl transition-all cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  id="checkout-cart-button"
                  onClick={() => {
                    if (onPayCartSnap) {
                      onPayCartSnap(cartBillIds);
                      handleClearCart();
                    }
                  }}
                  className="px-5 py-2.5 bg-gradient-to-r from-indigo-500 to-blue-600 hover:from-indigo-600 hover:to-blue-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer shadow-lg shadow-indigo-500/25 flex items-center gap-2 focus:outline-none"
                >
                  <CreditCard size={13} />
                  <span>Bayar Sekaligus Online</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {printQrCard && currentStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs no-print p-4 overflow-y-auto">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-2xl p-6 md:p-8 shadow-2xl border border-slate-200 max-w-xl w-full flex flex-col gap-6 relative"
          >
            {/* Header Action Buttons */}
            <div className="flex justify-between items-center pb-3 border-b border-slate-100 flex-shrink-0">
              <div className="flex items-center gap-2 text-slate-900">
                <QrCode className="text-indigo-600 animate-pulse" size={17} />
                <span className="font-extrabold text-sm uppercase tracking-wide">Pratinjau Cetak Kartu QR</span>
              </div>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setTimeout(() => window.print(), 100);
                  }}
                  className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs uppercase tracking-wide flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                >
                  <Printer size={12} /> Cetak Kartu 🖨️
                </button>
                <button
                  type="button"
                  onClick={() => setPrintQrCard(false)}
                  className="px-3 py-1.5 border border-slate-200 hover:bg-slate-100 text-slate-600 font-bold rounded-lg text-xs uppercase cursor-pointer transition-all"
                >
                  Tutup
                </button>
              </div>
            </div>

            {/* Printable Area Wrapper */}
            <div className="bg-white p-4 rounded-lg border border-slate-100 flex flex-col items-center">
              <div id="print-report-section">
                <StudentPaymentCard 
                  student={currentStudent} 
                  schoolIdentity={schoolIdentity} 
                  isPreview={true}
                />
              </div>

              <span className="text-center text-[7.5px] text-slate-400 uppercase tracking-widest font-extrabold pt-4 no-print select-none">
                ✂️ Potong Mengikuti Batas Luar Kartu
              </span>
            </div>

          </motion.div>
        </div>
      )}

      {receiptToPrint && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex flex-col items-center justify-start sm:justify-center p-2 sm:p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReceiptToPrint(null);
          }}
        >
          {/* Floating Close Button: ALWAYS VISIBLE at top-right corner */}
          <button
            type="button"
            onClick={() => setReceiptToPrint(null)}
            className="fixed top-2.5 right-2.5 sm:top-4 sm:right-4 z-[70] px-3.5 py-2 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white rounded-full shadow-2xl transition-all cursor-pointer flex items-center gap-1.5 font-bold text-xs ring-4 ring-white/90 no-print"
            title="Tutup Kuitansi (Esc)"
            aria-label="Tutup Kuitansi"
          >
            <X size={18} className="stroke-[3]" />
            <span className="text-[11px] font-black uppercase tracking-wider">Tutup</span>
          </button>

          <div className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200 shadow-2xl max-w-xl w-full flex flex-col relative h-[94dvh] sm:h-auto sm:max-h-[88vh] min-h-0 my-auto overflow-hidden select-none">
            {/* Top Fixed Sticky Header (Always visible on all screens & mobile) */}
            <div className="sticky top-0 z-20 p-3 sm:p-4 bg-slate-50/95 backdrop-blur-xs border-b border-slate-200 flex flex-col gap-2.5 shrink-0 no-print">
              <div className="flex items-center justify-between gap-3 pr-20 sm:pr-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="p-1.5 bg-indigo-100 text-indigo-800 rounded-xl text-xs font-bold shrink-0">🧾</span>
                  <div className="truncate">
                    <h3 className="font-black text-xs sm:text-sm text-slate-900 leading-tight truncate">Kuitansi Resmi Pembayaran</h3>
                    <p className="text-[10px] text-slate-500 font-medium truncate">
                      {receiptToPrint.type === 'spp' 
                        ? `Iuran SPP (${receiptToPrint.detail.month} ${receiptToPrint.detail.year})` 
                        : receiptToPrint.type === 'savings' 
                        ? `Tabungan Siswa (${receiptToPrint.detail.type === 'deposit' ? 'Penyetoran' : 'Penarikan'})` 
                        : (receiptToPrint.detail.title || 'Tagihan Non-SPP')}
                    </p>
                  </div>
                </div>

                {/* Primary Close Button (X) at Top Right - Always accessible immediately without scrolling or zooming */}
                <button
                  type="button"
                  onClick={() => setReceiptToPrint(null)}
                  className="p-1.5 sm:px-3 sm:py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 hover:text-rose-800 border border-rose-200 rounded-xl transition-all cursor-pointer flex items-center gap-1 shrink-0 font-bold text-xs shadow-2xs"
                  title="Tutup Kuitansi (Esc)"
                  aria-label="Tutup Kuitansi"
                >
                  <X size={16} />
                  <span className="text-[11px]">Tutup</span>
                </button>
              </div>

              {/* Format Selection Switcher */}
              <div className="flex gap-1.5 p-1 bg-white rounded-xl border border-slate-200/80 text-[11px] font-bold text-slate-650 w-full justify-center shadow-3xs">
                <button
                  type="button"
                  onClick={() => setReceiptPrintFormat('standard')}
                  className={`flex-1 py-1.5 rounded-lg transition-all text-center cursor-pointer text-xs font-bold ${receiptPrintFormat === 'standard' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'}`}
                >
                  Format Standar (Kuitansi PDF)
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptPrintFormat('thermal')}
                  className={`flex-1 py-1.5 rounded-lg transition-all text-center cursor-pointer text-xs font-bold ${receiptPrintFormat === 'thermal' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'}`}
                >
                  Format Thermal (Roll Kasir)
                </button>
              </div>
            </div>

            {/* Scrollable Middle Container: Receipt preview scrolls freely inside max-height */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-6 bg-slate-100/50 print:p-0 print:overflow-visible print:bg-white custom-scrollbar">
              {/* Receipt Preview */}
              <div 
                id="print-receipt-section" 
              className={receiptPrintFormat === 'thermal'
                ? "bg-white text-slate-900 p-2 font-mono flex flex-col gap-2.5 text-[10px] leading-tight text-center relative print-thermal w-full max-w-[76mm] mx-auto border-none select-all"
                : "bg-white text-slate-900 p-6 rounded-lg font-sans border border-slate-100 flex flex-col gap-6 text-[11px] leading-relaxed relative"
              }
            >
              {receiptPrintFormat === 'thermal' ? (
                /* THERMAL RECEIPT LAYOUT */
                <div className="flex flex-col gap-2.5 text-slate-900 font-mono text-left select-all">
                  {/* Small Header */}
                  <div className="flex items-center gap-1.5 border-b border-dashed border-slate-900 pb-2.5">
                    {schoolIdentity?.logo && (
                      <img
                        src={schoolIdentity.logo}
                        className="w-8 h-8 object-contain shrink-0 grayscale"
                        alt="Logo Left"
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <div className="flex-1 text-center font-black uppercase text-xs tracking-wider">
                      <span className="block text-sm font-extrabold leading-tight">
                        {schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}
                      </span>
                      <span className="block text-[8px] font-normal normal-case leading-none mt-1">
                        {schoolIdentity?.subheading ||
                          "Lembaga Pendidikan Maarif Nahdlatul Ulama"}
                      </span>
                      <span className="block text-[7.5px] font-normal mt-0.5 leading-tight">
                        {schoolIdentity?.address || "Pasuruan, Jawa Timur"}
                      </span>
                    </div>
                    {schoolIdentity?.logo2 && (
                      <img
                        src={schoolIdentity.logo2}
                        className="w-8 h-8 object-contain shrink-0 grayscale"
                        alt="Logo Right"
                        referrerPolicy="no-referrer"
                      />
                    )}
                  </div>

                  <div className="text-center font-mono font-bold uppercase text-[9px] py-1 border-b border-dashed border-slate-900">
                    <span>* BUKTI PEMBAYARAN RESMI *</span>
                    <p className="text-[8px] font-mono normal-case tracking-tight mt-0.5">Ref: #{receiptToPrint.detail.id.substring(0,10).toUpperCase()}</p>
                    <div className="flex flex-col gap-0.5 text-[8px] font-semibold normal-case mt-1 border-t border-dotted border-slate-300 pt-1 text-left">
                      <div className="flex justify-between">
                        <span className="text-slate-600">Tgl. Bayar:</span>
                        <span className="font-bold text-slate-900">
                          {receiptToPrint.type === 'spp'
                            ? (receiptToPrint.detail.paidAt
                                ? new Date(receiptToPrint.detail.paidAt).toLocaleDateString('id-ID', {day: 'numeric', month: 'short', year: 'numeric'})
                                : (receiptToPrint.detail.status === 'paid' ? new Date().toLocaleDateString('id-ID', {day: 'numeric', month: 'short', year: 'numeric'}) : 'Belum Lunas'))
                            : receiptToPrint.type === 'misc'
                              ? new Date(receiptToPrint.detail.paidAt || receiptToPrint.detail.createdAt || new Date().toISOString()).toLocaleDateString('id-ID', {day: 'numeric', month: 'short', year: 'numeric'})
                              : (receiptToPrint.detail.createdAt
                                  ? new Date(receiptToPrint.detail.createdAt).toLocaleDateString('id-ID', {day: 'numeric', month: 'short', year: 'numeric'})
                                  : new Date().toLocaleDateString('id-ID', {day: 'numeric', month: 'short', year: 'numeric'}))}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">Tgl. Cetak:</span>
                        <span className="font-mono text-slate-900">
                          {new Date().toLocaleDateString('id-ID', {day: 'numeric', month: 'short', year: 'numeric'})} &bull; {new Date().toLocaleTimeString('id-ID', {hour: '2-digit', minute: '2-digit'})}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Student details */}
                  <div className="flex flex-col gap-0.5 text-[8.5px] pb-1.5 border-b border-dashed border-slate-900 uppercase">
                    <div className="flex justify-between">
                      <span>Murid:</span>
                      <span className="font-bold">{receiptToPrint.student.name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>NIS:</span>
                      <span className="font-mono">{receiptToPrint.student.nis}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Kelas:</span>
                      <span>Kelas {receiptToPrint.student.class}</span>
                    </div>
                  </div>

                  {/* Items list */}
                  <div className="flex flex-col gap-1.5 py-1 text-[8.5px] border-b border-dashed border-slate-900">
                    <div className="flex justify-between font-bold uppercase border-b border-dotted border-slate-950 pb-0.5">
                      <span>Pesanan / Item</span>
                      <span>Subtotal</span>
                    </div>
                    <div className="flex justify-between font-bold py-0.5 uppercase">
                      <div>
                        {receiptToPrint.type === 'spp' ? (
                          <>
                            <span>Iuran SPP Bulanan</span>
                            <p className="text-[7.5px] text-slate-650 normal-case">Bulan: {receiptToPrint.detail.month} {receiptToPrint.detail.year}</p>
                          </>
                        ) : receiptToPrint.type === 'misc' ? (
                          (() => {
                            const det = receiptToPrint.detail || {};
                            const liveBill = miscBills.find((b) => b.id === det.billId || b.id === det.id);
                            const billTotal = Math.max(0, Number(det.billTotalAmount ?? liveBill?.amount ?? det.amount ?? 0));
                            const paidAmt = typeof det.paidAmount === 'number'
                              ? Math.max(0, Number(det.paidAmount))
                              : Math.max(0, Number(liveBill?.paidAmount ?? (det.status === 'paid' ? billTotal : 0)));
                            const remAmt = typeof det.remainingAmount === 'number'
                              ? Math.max(0, Number(det.remainingAmount))
                              : (det.status === 'paid' ? 0 : Math.max(0, billTotal - paidAmt));
                            const isInst = Boolean(det.isInstallmentPayment || det.allowInstallment || liveBill?.allowInstallment || remAmt > 0 || (Array.isArray(det.installments) && det.installments.length > 0));
                            const instNum = Number(det.installmentNumber || (Array.isArray(det.installments) ? det.installments.length : 0) || (Array.isArray(liveBill?.installments) ? liveBill.installments.length : 0));
                            return (
                              <>
                                <span>{det.title || 'Pembayaran Tagihan Lainnya'}</span>
                                {isInst && remAmt > 0 ? (
                                  <div className="text-[7.5px] text-slate-700 normal-case font-normal mt-0.5 space-y-0.5">
                                    <p className="font-bold text-slate-900">Status: CICILAN{instNum > 0 ? ` KE-${instNum}` : ''}</p>
                                    <p>Total Tagihan: Rp {billTotal.toLocaleString('id-ID')}</p>
                                    <p>Total Terbayar: Rp {paidAmt.toLocaleString('id-ID')}</p>
                                    <p className="font-bold text-slate-900">Kekurangan/Sisa: Rp {remAmt.toLocaleString('id-ID')}</p>
                                  </div>
                                ) : isInst ? (
                                  <div className="text-[7.5px] text-slate-700 normal-case font-normal mt-0.5 space-y-0.5">
                                    <p className="font-bold">Status: LUNAS (PELUNASAN CICILAN)</p>
                                    <p>Total: Rp {billTotal.toLocaleString('id-ID')} | Sisa: Rp 0</p>
                                  </div>
                                ) : (
                                  <p className="text-[7.5px] text-slate-650 normal-case">Status: LUNAS (PAID)</p>
                                )}
                              </>
                            );
                          })()
                        ) : (
                          <>
                            <span>Tabungan ({receiptToPrint.detail.type === 'deposit' ? 'Penyetoran' : 'Penarikan'})</span>
                            <p className="text-[7.5px] text-slate-650 normal-case">Memo: "{receiptToPrint.detail.notes || 'Transaksi Tabungan'}"</p>
                          </>
                        )}
                      </div>
                      <span className="font-mono shrink-0">Rp {receiptToPrint.detail.amount.toLocaleString('id-ID')}</span>
                    </div>
                  </div>

                  {/* Grand total */}
                  <div className="flex justify-between items-center text-[10px] font-bold uppercase py-1 border-b border-dashed border-slate-900">
                    <span>Total Pembayaran:</span>
                    <span className="font-mono text-xs">Rp {receiptToPrint.detail.amount.toLocaleString('id-ID')}</span>
                  </div>

                  {/* Words */}
                  <div className="text-[7.5px] leading-tight italic pb-2 border-b border-dashed border-slate-900">
                    Terbilang: {indonesianWordsForRupiah(receiptToPrint.detail.amount)}
                  </div>

                  {/* Penyetor & Bendahara Info (No signature space) */}
                  <div className="grid grid-cols-2 text-[8px] text-center uppercase gap-1 pt-2">
                    <div>
                      <span className="block text-[6.5px] text-slate-500">Penyetor/Murid</span>
                      <span className="font-bold block truncate">({receiptToPrint.student.name.substring(0, 14)})</span>
                    </div>
                    <div>
                      <span className="block text-[6.5px] text-slate-500">Bendahara/Admin</span>
                      <span className="font-bold block truncate">({schoolIdentity?.treasurer || "Bendahara"})</span>
                    </div>
                  </div>

                  {/* Ringkasan Status Keuangan & QR Code NIS */}
                  <ReceiptFinancialFooter
                    student={receiptToPrint.student}
                    bills={bills}
                    miscBills={miscBills}
                    allStudents={students}
                    currentReceipt={receiptToPrint}
                    format="thermal"
                  />

                  <div className="text-center text-[7px] leading-none tracking-tight mt-4 text-slate-550 border-t border-dotted border-slate-900 pt-2 uppercase">
                    *** TERIMA KASIH ***
                    <p className="mt-1 font-mono text-[6.5px] tracking-widest text-[6px]">SMP Ma'arif NU Pandaan</p>
                  </div>
                </div>
              ) : (
                /* STANDARD RECEIPT LAYOUT */
                <>
                  {/* Paid / Installment Status Watermark Badge on the Receipt itself */}
                  {((receiptToPrint.type === 'spp' && receiptToPrint.detail.status === 'paid') ||
                    (receiptToPrint.type === 'misc' && (receiptToPrint.detail.status === 'paid' || receiptToPrint.detail.isInstallmentPayment || Number(receiptToPrint.detail.paidAmount || 0) > 0)) ||
                    (receiptToPrint.type === 'savings' && (receiptToPrint.detail.status === 'success' || !receiptToPrint.detail.status || receiptToPrint.detail.status === 'completed'))) && (() => {
                    const isMiscPartial = receiptToPrint.type === 'misc' && receiptToPrint.detail.status !== 'paid' && Number(receiptToPrint.detail.remainingAmount ?? 0) > 0;
                    return (
                      <div className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rotate-12 border-4 border-dashed rounded-2xl px-6 py-2 pointer-events-none select-none z-0 ${isMiscPartial ? 'border-amber-500/20' : 'border-emerald-500/15'}`}>
                        <span className={`font-sans font-black tracking-widest text-[36px] uppercase ${isMiscPartial ? 'text-amber-500/20' : 'text-emerald-500/15'}`}>
                          {isMiscPartial ? 'CICILAN' : receiptToPrint.type === 'spp' || receiptToPrint.type === 'misc' ? 'LUNAS' : 'SUKSES'}
                        </span>
                      </div>
                    );
                  })()}

                  {/* Receipt Header */}
                  {schoolIdentity?.letterhead ? (
                    <div className="border-b-2 border-slate-900 pb-2 flex flex-col items-center">
                      <img 
                        src={schoolIdentity.letterhead} 
                        className="w-full h-auto block" 
                        alt="Kop Surat" 
                        referrerPolicy="no-referrer"
                      />
                      <div className="w-full text-right font-mono mt-1 text-[8px] text-slate-400 flex justify-between items-center">
                        <span className="font-extrabold text-slate-800 text-[9px]">KUITANSI RESMI</span>
                        <span>Ref: #{receiptToPrint.detail.id.substring(0,10).toUpperCase()}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="border-b-2 border-slate-900 pb-3 flex justify-between items-center gap-3">
                      <div className="flex items-center gap-3">
                        {schoolIdentity?.logo && (
                          <img 
                            src={schoolIdentity.logo} 
                            className="w-10 h-10 object-contain" 
                            alt="Logo" 
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <div className="flex flex-col gap-0.5 text-left">
                          <span className="text-xs font-black uppercase tracking-wider text-slate-800">{schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}</span>
                          <span className="text-[9px] text-slate-500 uppercase tracking-widest leading-none block">{schoolIdentity?.subheading || "Lembaga Pendidikan Maarif Nahdlatul Ulama"}</span>
                          <span className="text-[8px] text-slate-400 block font-medium mt-0.5">{schoolIdentity?.accreditation || "Terakreditasi A"} &bull; {schoolIdentity?.address || "Pasuruan, Jawa Timur"}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {schoolIdentity?.logo2 && (
                          <img 
                            src={schoolIdentity.logo2} 
                            className="w-10 h-10 object-contain" 
                            alt="Logo 2" 
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <div className="text-right flex flex-col gap-0.5 font-mono">
                          <span className="text-xs font-extrabold text-slate-850">KUITANSI RESMI</span>
                          <span className="text-[8px] text-slate-400 block">Ref: #{receiptToPrint.detail.id.substring(0,10).toUpperCase()}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Patient/Student Data Row */}
                  <div className="flex flex-col gap-1 text-left pb-3 border-b border-dashed border-slate-300 text-slate-700 font-sans text-xs">
                    <div className="grid grid-cols-[120px_12px_1fr] leading-relaxed">
                      <span className="font-bold text-slate-500">Wali Murid/Siswa</span>
                      <span className="text-slate-400 font-bold">:</span>
                      <span className="font-bold text-slate-900">{receiptToPrint.student.name}</span>
                    </div>
                    <div className="grid grid-cols-[120px_12px_1fr] leading-relaxed">
                      <span className="font-bold text-slate-500">NIS</span>
                      <span className="text-slate-400 font-bold">:</span>
                      <span className="font-mono font-bold text-slate-800">{receiptToPrint.student.nis}</span>
                    </div>
                    <div className="grid grid-cols-[120px_12px_1fr] leading-relaxed">
                      <span className="font-bold text-slate-500">Kelas</span>
                      <span className="text-slate-400 font-bold">:</span>
                      <span className="font-bold text-slate-800 text-normal">{receiptToPrint.student.class}</span>
                    </div>
                  </div>

                  {/* Transactions details */}
                  <div className="flex flex-col gap-2 py-1">
                    <div className="flex justify-between font-bold border-b border-slate-200 pb-1 text-[9px] uppercase text-slate-400">
                      <span>Deskripsi Item Pembayaran</span>
                      <span>Total Rupiah</span>
                    </div>
                    <div className="flex justify-between items-center text-slate-800">
                      <div className="flex flex-col gap-0.5 text-left">
                        {receiptToPrint.type === 'spp' ? (
                          <>
                            <span className="font-bold text-slate-800 text-xs">Pembayaran Iuran SPP Wajib Bulanan</span>
                            <span className="text-[9px] text-slate-500 font-medium leading-none mt-1">Bulan periodik: {receiptToPrint.detail.month} {receiptToPrint.detail.year} &bull; Metode: {receiptToPrint.detail.paymentMethod?.toUpperCase() || 'ONLINE/MANUAL'}</span>
                          </>
                        ) : receiptToPrint.type === 'misc' ? (
                          (() => {
                            const det = receiptToPrint.detail || {};
                            const liveBill = miscBills.find((b) => b.id === det.billId || b.id === det.id);
                            const billTotal = Math.max(0, Number(det.billTotalAmount ?? liveBill?.amount ?? det.amount ?? 0));
                            const paidAmt = typeof det.paidAmount === 'number'
                              ? Math.max(0, Number(det.paidAmount))
                              : Math.max(0, Number(liveBill?.paidAmount ?? (det.status === 'paid' ? billTotal : 0)));
                            const remAmt = typeof det.remainingAmount === 'number'
                              ? Math.max(0, Number(det.remainingAmount))
                              : (det.status === 'paid' ? 0 : Math.max(0, billTotal - paidAmt));
                            const isInst = Boolean(det.isInstallmentPayment || det.allowInstallment || liveBill?.allowInstallment || remAmt > 0 || (Array.isArray(det.installments) && det.installments.length > 0));
                            return (
                              <>
                                <span className="font-bold text-slate-800 text-xs">{det.title || 'Pembayaran Tagihan Lainnya'}</span>
                                <span className="text-[9px] text-slate-500 font-medium leading-none mt-1">
                                  {isInst && remAmt > 0 ? 'Pembayaran Cicilan Iuran Lain-lain' : `Kategori: ${det.category || 'Biaya Sekolah'}`} &bull; Metode: {det.paymentMethod?.toUpperCase() || 'MANUAL'}
                                </span>
                                {isInst && (
                                  <div className={`mt-1.5 px-2.5 py-1.5 rounded-lg border text-[9.5px] font-mono flex flex-wrap items-center gap-x-3 gap-y-0.5 ${remAmt <= 0 ? 'bg-emerald-50/80 border-emerald-200 text-emerald-800' : 'bg-amber-50/90 border-amber-200 text-slate-800'}`}>
                                    <span>Total Tagihan: <strong>Rp {billTotal.toLocaleString('id-ID')}</strong></span>
                                    <span>Total Terbayar: <strong className="text-emerald-700">Rp {paidAmt.toLocaleString('id-ID')}</strong></span>
                                    <span>Kekurangan/Sisa: <strong className={remAmt > 0 ? 'text-rose-600 font-extrabold' : 'text-emerald-700 font-extrabold'}>{remAmt > 0 ? `Rp ${remAmt.toLocaleString('id-ID')}` : 'Rp 0 (LUNAS)'}</strong></span>
                                  </div>
                                )}
                              </>
                            );
                          })()
                        ) : (
                          <>
                            <span className="font-bold text-slate-800 text-xs">Mutasi Keuangan Rekening Tabungan</span>
                            <span className="text-[9px] text-slate-500 font-medium leading-none mt-1">{receiptToPrint.detail.type === 'deposit' ? 'Penyetoran Saldo Tunai' : 'Penarikan Saldo Tunai'} &bull; Memo: "{receiptToPrint.detail.notes || 'Transaksi Teller Tabungan'}"</span>
                          </>
                        )}
                      </div>
                      <span className="font-mono font-bold text-slate-800 text-xs">Rp {receiptToPrint.detail.amount.toLocaleString('id-ID')},00</span>
                    </div>
                  </div>

                  {/* Wordify Terbilang Words */}
                  <div className="flex flex-col gap-2">
                    <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100 font-medium italic text-slate-650 text-[10px] text-left">
                      Terbilang: <span className="font-bold not-italic font-sans text-indigo-700">#{indonesianWordsForRupiah(receiptToPrint.detail.amount)}#</span>
                    </div>
                    <div className="text-[9px] text-slate-500 font-semibold pl-1 text-left">
                      Tanggal Cetak: {new Date().toLocaleDateString('id-ID', {day: 'numeric', month: 'long', year: 'numeric'})}
                    </div>
                  </div>

                  {/* Signatures */}
                  <div className="grid grid-cols-2 mt-4 pt-3 border-t border-slate-100 text-[10px]">
                    <div className="flex flex-col justify-between h-[120px] text-left">
                      <span className="text-[8px] font-bold text-slate-400 uppercase tracking-wider block">Wali Murid / Penyetor</span>
                      <span className="font-bold text-slate-700 font-sans border-t border-slate-300 w-28 pt-1 text-center font-bold">({receiptToPrint.student.name.substring(0, 16)})</span>
                    </div>
                    <div className="flex flex-col justify-between items-end h-[120px] text-right relative">
                      <div className="flex flex-col items-end gap-0.5">
                        <span className="text-[10px] font-bold text-slate-800 font-sans">
                          Pandaan, {receiptToPrint.type === 'spp'
                            ? (receiptToPrint.detail.paidAt 
                                ? new Date(receiptToPrint.detail.paidAt).toLocaleDateString('id-ID', {day: 'numeric', month: 'long', year: 'numeric'})
                                : (receiptToPrint.detail.status === 'paid' ? new Date().toLocaleDateString('id-ID', {day: 'numeric', month: 'long', year: 'numeric'}) : 'Belum Lunas'))
                            : receiptToPrint.type === 'misc'
                              ? new Date(receiptToPrint.detail.paidAt || receiptToPrint.detail.createdAt || new Date().toISOString()).toLocaleDateString('id-ID', {day: 'numeric', month: 'long', year: 'numeric'})
                              : new Date(receiptToPrint.detail.createdAt || new Date().toISOString()).toLocaleDateString('id-ID', {day: 'numeric', month: 'long', year: 'numeric'})}
                        </span>
                        <span className="text-[8px] font-bold text-slate-400 uppercase tracking-wider block">{schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}</span>
                      </div>
                      
                      {/* Signature and Stamp layer for paid/completed/installment receipts */}
                      {((receiptToPrint.type === 'spp' && receiptToPrint.detail.status === 'paid') ||
                        (receiptToPrint.type === 'misc' && (receiptToPrint.detail.status === 'paid' || receiptToPrint.detail.isInstallmentPayment || Number(receiptToPrint.detail.paidAmount || 0) > 0)) ||
                        (receiptToPrint.type === 'savings' && (receiptToPrint.detail.status === 'success' || !receiptToPrint.detail.status || receiptToPrint.detail.status === 'completed'))) && (
                        <div className="absolute top-[28px] right-2 w-32 h-[55px] pointer-events-none select-none z-10 flex items-center justify-center">
                          {/* Treasurer signature */}
                          {schoolIdentity?.treasurerSignature && (
                            <img 
                              src={schoolIdentity.treasurerSignature} 
                              alt="Ttd Bendahara" 
                              className="absolute -bottom-1 right-2 max-h-12 max-w-[90px] object-contain z-10 mix-blend-multiply" 
                              referrerPolicy="no-referrer"
                            />
                          )}
                          
                          {/* School stamp */}
                          {schoolIdentity?.schoolStamp && (
                            <img 
                              src={schoolIdentity.schoolStamp} 
                              alt="Stempel Sekolah" 
                              className="absolute -bottom-2 right-[60px] max-h-[70px] max-w-[112px] object-contain z-20 mix-blend-multiply opacity-85" 
                              referrerPolicy="no-referrer"
                            />
                          )}
                        </div>
                      )}

                      <span className="font-bold text-slate-700 font-sans border-t border-slate-300 w-28 pt-1 text-center font-bold">({schoolIdentity?.treasurer || "Bendahara Sekolah"})</span>
                    </div>
                  </div>

                  {/* Ringkasan Status Keuangan Siswa & QR Code NIS */}
                  <ReceiptFinancialFooter
                    student={receiptToPrint.student}
                    bills={bills}
                    miscBills={miscBills}
                    allStudents={students}
                    currentReceipt={receiptToPrint}
                    format="standard"
                  />

                  {/* Footer */}
                  <div className="text-center text-[8px] text-slate-400 mt-2 font-medium">
                    Bukti pembayaran sah diterbitkan otomatis oleh {schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}.
                  </div>
                </>
              )}
              </div>
            </div>

            {/* Bottom Fixed Sticky Action Bar: Always visible on mobile & desktop */}
            <div className="sticky bottom-0 z-20 p-3 sm:p-4 bg-white border-t border-slate-200 flex flex-col sm:flex-row gap-2.5 justify-between items-center shrink-0 no-print shadow-[0_-4px_16px_rgba(0,0,0,0.08)]">
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-slate-400 text-left hidden sm:inline">
                Kuitansi Resmi Pembayaran
              </span>
              <div className="flex flex-wrap sm:flex-nowrap gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => setReceiptToPrint(null)}
                  className="px-4 py-2 bg-rose-50 hover:bg-rose-100 border-2 border-rose-300 text-rose-700 font-bold rounded-xl text-xs uppercase cursor-pointer transition-all flex items-center justify-center gap-1.5 order-last sm:order-first shadow-xs"
                >
                  <X size={15} /> Tutup
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadInvoice(receiptToPrint.type, receiptToPrint.detail, receiptToPrint.student, schoolIdentity)}
                  className="flex-1 sm:flex-none px-3.5 py-2 bg-indigo-600 hover:bg-slate-900 text-white font-bold rounded-xl text-xs uppercase tracking-wide flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                >
                  <Download size={14} /> Unduh Invoice HTML 📥
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 sm:flex-none px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs uppercase tracking-wide flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                >
                  <Printer size={14} /> Cetak / Save PDF 🖨️
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PASSBOOK MUTATION PRINT MODAL */}
      <SavingsPassbookModal
        isOpen={showPassbookModal}
        onClose={() => setShowPassbookModal(false)}
        student={currentStudent}
        transactions={transactions}
        schoolIdentity={schoolIdentity}
      />
    </div>
  );
}
