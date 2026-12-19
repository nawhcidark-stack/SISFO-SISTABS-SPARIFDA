import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Student, SubjectTeacher, TeachingJournal, SchoolIdentity, SubjectAttendanceEntry, RealtimeNotification, ClassSchedule, HomeroomTeacher, SharedLearningObjective } from '../types';
import { isSameSubject, normClass, isSameClass, toMasterSubjectName, normalizeSubject } from '../utils/subjectMatcher';
import { motion, AnimatePresence } from 'motion/react';
import * as XLSX from 'xlsx';
import ScheduleView from './ScheduleView';
import { TpJournalSelector } from './TpJournalSelector';
import { SharedTpBankView } from './SharedTpBankView';
import { SharedTpQuickSelector } from './SharedTpQuickSelector';
import { OnlineExamWordEditor } from './OnlineExamWordEditor';
import { 
  Calendar, Check, AlertCircle, AlertTriangle, Save, Loader2, Users, ClipboardCheck, 
  Sparkles, LogOut, ArrowRight, BookOpen, AlertCircle as ErrorIcon,
  Search, ShieldCheck, HelpCircle, History, CheckCircle2, ChevronRight, FileText, X, Printer, Lock, Unlock,
  User, Bell, LayoutGrid, Home, Smartphone, Apple, Download, Edit, Trash2, ShieldAlert, Megaphone, CreditCard, Award
} from 'lucide-react';
import { NotifTabCategory, CATEGORY_TABS, getNotificationCategory, filterNotificationsByCategory, getCategoryCounts } from '../utils/notificationUtils';
import { detectGradeHeaderMap, extractGradeFieldsFromRow, pickImportedGradeValue, isImportedGradeFilled, mergeNonEmptyGradeFields } from '../utils/gradeImportMerge';
import { downloadGradeTemplateExcel, downloadGradeExportExcel } from '../utils/gradeExcelExport';

const getWIBDateStr = (date: Date = new Date()): string => {
  const wibTime = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return wibTime.toISOString().substring(0, 10);
};

const getSemesterFromDate = (dateStr?: string): 'Ganjil' | 'Genap' => {
  if (!dateStr) {
    const now = new Date();
    const month = now.getMonth();
    return (month >= 6 && month <= 11) ? 'Ganjil' : 'Genap';
  }
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) {
    const now = new Date();
    const month = now.getMonth();
    return (month >= 6 && month <= 11) ? 'Ganjil' : 'Genap';
  }
  const month = d.getMonth(); // 0 = Jan, 11 = Dec
  return (month >= 6 && month <= 11) ? 'Ganjil' : 'Genap';
};

interface SubjectTeacherPanelProps {
  currentTeacher: SubjectTeacher;
  students: Student[];
  attendanceLogs: any[];
  schoolIdentity?: SchoolIdentity;
  onLogout: () => void;
  onRefresh: () => void;
  isLoading?: boolean;
  classSchedules?: ClassSchedule[];
  subjectTeachers?: SubjectTeacher[];
  homerooms?: HomeroomTeacher[];
}

export default function SubjectTeacherPanel({
  currentTeacher,
  students,
  attendanceLogs,
  schoolIdentity,
  onLogout,
  onRefresh,
  isLoading = false,
  classSchedules = [],
  subjectTeachers = [],
  homerooms = []
}: SubjectTeacherPanelProps) {
  const [activeSubTab, setActiveSubTab] = useState<'create' | 'history' | 'notifications' | 'profile' | 'penilaian' | 'pkg' | 'jadwal' | 'ujian_online'>('create');
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [selectedClass, setSelectedClass] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(getWIBDateStr());
  const [topic, setTopic] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [fase, setFase] = useState<string>('D');
  const [semester, setSemester] = useState<string>(() => getSemesterFromDate(getWIBDateStr()));
  const [alokasiWaktu, setAlokasiWaktu] = useState<string>('2');
  const [jamKe, setJamKe] = useState<string>('1');
  const [pertemuanKe, setPertemuanKe] = useState<string>('');
  const [tujuanPembelajaran, setTujuanPembelajaran] = useState<string>('');
  const [pencapaianKktp, setPencapaianKktp] = useState<string>('Tercapai');
  const [journals, setJournals] = useState<TeachingJournal[]>([]);
  const [allJournals, setAllJournals] = useState<TeachingJournal[]>([]);
  const [loadingJournals, setLoadingJournals] = useState<boolean>(false);

  // Edit journal states for Subject Teacher panel
  const [editingJournal, setEditingJournal] = useState<any | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);
  const [editTopic, setEditTopic] = useState<string>('');
  const [editNotes, setEditNotes] = useState<string>('');
  const [editDate, setEditDate] = useState<string>('');
  const [editFase, setEditFase] = useState<string>('D');
  const [editSemester, setEditSemester] = useState<string>(() => getSemesterFromDate(getWIBDateStr()));
  const [editAlokasiWaktu, setEditAlokasiWaktu] = useState<string>('2');
  const [editJamKe, setEditJamKe] = useState<string>('');
  const [editPertemuanKe, setEditPertemuanKe] = useState<string>('');
  const [editTujuanPembelajaran, setEditTujuanPembelajaran] = useState<string>('');
  const [editPencapaianKktp, setEditPencapaianKktp] = useState<string>('Tercapai');
  const [editDailyStatusMap, setEditDailyStatusMap] = useState<Record<string, { status: string; notes: string }>>({});
  const [isSavingEdit, setIsSavingEdit] = useState<boolean>(false);
  
  // Realtime notification lists for Teacher panel view
  const [systemNotifications, setSystemNotifications] = useState<RealtimeNotification[]>([]);
  const [loadingNotifications, setLoadingNotifications] = useState<boolean>(false);
  const [notifSearch, setNotifSearch] = useState<string>('');
  const [activeNotifCategory, setActiveNotifCategory] = useState<NotifTabCategory>('semua');

  // Principal Work Programs state
  const [workPrograms, setWorkPrograms] = useState<any[]>([]);
  const [loadingWorkPrograms, setLoadingWorkPrograms] = useState<boolean>(false);
  const [evaluations, setEvaluations] = useState<any[]>([]);
  const [loadingEvaluations, setLoadingEvaluations] = useState<boolean>(false);

  const fetchEvaluations = async () => {
    setLoadingEvaluations(true);
    try {
      const res = await fetch('/api/principal/teacher-evaluations');
      if (res.ok) {
        const data = await res.json();
        const filtered = data.filter((e: any) => 
          e.teacherId === currentTeacher?.id ||
          (currentTeacher?.name && e.teacherName && e.teacherName.trim().toLowerCase() === currentTeacher.name.trim().toLowerCase())
        );
        setEvaluations(filtered);
      }
    } catch (err) {
      console.error("Gagal menjaring evaluasi guru:", err);
    } finally {
      setLoadingEvaluations(false);
    }
  };

  const handlePrintPkg = (ev: any) => {
    const pWin = window.open("", "_blank");
    if (!pWin) return;
    
    const avgScore = Math.round((Number(ev.pedagogicScore) + Number(ev.professionalScore) + Number(ev.personalScore) + Number(ev.socialScore)) / 4);

    const rowG = `
      <tr><td>Kompetensi Pedagogis (KBM & Psikologi)</td><td style="text-align:center;">80</td><td style="text-align:center; font-weight:bold;">${ev.pedagogicScore}</td></tr>
      <tr><td>Kompetensi Profesional (Materi Ajar)</td><td style="text-align:center;">80</td><td style="text-align:center; font-weight:bold;">${ev.professionalScore}</td></tr>
      <tr><td>Kompetensi Kepribadian (Budi Pekerti/Sikap)</td><td style="text-align:center;">80</td><td style="text-align:center; font-weight:bold;">${ev.personalScore}</td></tr>
      <tr><td>Kompetensi Sosial (Paguyuban/Interaksi)</td><td style="text-align:center;">80</td><td style="text-align:center; font-weight:bold;">${ev.socialScore}</td></tr>
      <tr style="background:#f1f5f9; font-weight:bold;"><td>NILAI RATA-RATA EVALUASI</td><td style="text-align:center;">80</td><td style="text-align:center; color:#10b981;">${avgScore}</td></tr>
    `;

    pWin.document.write(`
      <html>
        <head>
          <title>OFFICIAL PKG - ${ev.teacherName}</title>
          <style>
            body { font-family: sans-serif; padding:40px; color:#333; font-size:12px; line-height:1.6; }
            .head-school { text-align:center; font-weight:bold; font-size:15px; border-bottom:3px double #000; padding-bottom:12px; margin-bottom:20px; }
            .meta-grid { width:100%; border-collapse:collapse; margin-bottom:20px; }
            .meta-grid td { padding:5px; }
            .rep-table { width:100%; border-collapse:collapse; margin-bottom:20px; }
            .rep-table th, .rep-table td { border:1px solid #64748b; padding:8px; }
            .recom-box { border: 1px solid #000; padding:15px; background:#f8fafc; font-weight:bold; margin-bottom:40px; }
            .sigs { width:100%; margin-top:50px; }
            .sigs td { text-align:center; width:50%; }
          </style>
        </head>
        <body>
          ${schoolIdentity?.letterhead ? `
            <div style="width: 100%; text-align: center; margin-bottom: 20px; border-bottom: 2px solid #0f172a; padding-bottom: 6px;">
              <img src="${schoolIdentity.letterhead}" style="width: 100%; height: auto; display: block;" />
            </div>
          ` : `
            <div class="head-school">
              ${schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}<br/>
              <span style="font-size:10px; font-weight:normal;">Address: ${schoolIdentity?.address || ""} | Phone: ${schoolIdentity?.phone || ""}</span>
            </div>
          `}
          
          <h3 style="text-align:center; text-transform:uppercase; text-decoration:underline;">LEMBAR HASIL PENILAIAN KINERJA GURU (PKG)</h3>
          <p style="text-align:center; font-weight:bold; font-size:10px; margin-top:-10px;">TAHUN AJARAN / AKADEMIK: ${ev.academicYear}</p>
          
          <table class="meta-grid">
            <tr><td style="width:20%; font-weight:bold;">Nama Pendidik</td><td>: <strong>${ev.teacherName}</strong></td></tr>
            <tr><td style="font-weight:bold;">Tugas Jabatan</td><td>: ${ev.teacherType === 'homeroom' ? 'Wali Kelas' : 'Guru Mata Pelajaran'}</td></tr>
            <tr><td style="font-weight:bold;">Penilai / Jabatan</td><td>: ${schoolIdentity?.principal || ev.evaluatorName || "H. Ahmad Fuad, S.Pd, M.PdI"} / Kepala Sekolah</td></tr>
            <tr><td style="font-weight:bold;">Tanggal Sinkron</td><td>: ${ev.date}</td></tr>
          </table>

          <h4>A. INDEKS KOMPETENSI RUJUKAN</h4>
          <table class="rep-table">
            <thead>
              <tr style="background:#f1f5f9;"><th>Aspek Kompetensi Utama</th><th style="width:15%">KKM Min</th><th style="width:15%">Nilai Dicapai</th></tr>
            </thead>
            <tbody>
              ${rowG}
            </tbody>
          </table>

          <h4>B. REKOMENDASI KARIR & CATATAN KHUSUS</h4>
          <div class="recom-box">
            "${ev.notes}"
          </div>

          <table class="sigs">
            <tr>
              <td>Guru yang Dinilai<div style="height:70px"></div><strong>( ${ev.teacherName} )</strong></td>
              <td>Mengetahui,<br/>Kepala Sekolah<div style="height:70px"></div><strong><u>${schoolIdentity?.principal || ev.evaluatorName || "H. Ahmad Fuad, S.Pd, M.PdI"}</u></strong><br/>NIP. Demonstration Creds</td>
            </tr>
          </table>
          <script>window.print();</script>
        </body>
      </html>
    `);
    pWin.document.close();
  };

  const fetchPrincipalWorkPrograms = async () => {
    setLoadingWorkPrograms(true);
    try {
      const res = await fetch('/api/principal/work-programs');
      if (res.ok) {
        const data = await res.json();
        setWorkPrograms(data);
      }
    } catch (err) {
      console.error("Gagal menjaring program kerja kepala sekolah:", err);
    } finally {
      setLoadingWorkPrograms(false);
    }
  };
  
  // Class attendance state mapper
  const [dailyStatusMap, setDailyStatusMap] = useState<Record<string, { status: 'Hadir' | 'Sakit' | 'Izin' | 'Alpa' | 'Terlambat'; notes: string }>>({});
  const [searchQuery, setSearchQuery] = useState('');
  
  // Submit & success states
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showSuccessCheck, setShowSuccessCheck] = useState(false);
  const [showGradeSuccessModal, setShowGradeSuccessModal] = useState(false);
  const [gradeSuccessSummary, setGradeSuccessSummary] = useState<{ className: string; subject: string; count: number } | null>(null);
  const [historyDetailJournal, setHistoryDetailJournal] = useState<TeachingJournal | null>(null);
  const [selectedJournalToPrint, setSelectedJournalToPrint] = useState<TeachingJournal | null>(null);
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [showCollectivePrintModal, setShowCollectivePrintModal] = useState<boolean>(false);

  // --- Kurikulum Merdeka State Settings ---
  const [merdekaAssessments, setMerdekaAssessments] = useState<any[]>([]);
  const [loadingAssessments, setLoadingAssessments] = useState<boolean>(false);
  const [masterCurriculumSubjects, setMasterCurriculumSubjects] = useState<Array<{ name: string; code?: string }>>([]);
  const [selectedSubject, setSelectedSubject] = useState<string>(() => toMasterSubjectName(currentTeacher?.subject || 'Matematika'));
  const [selectedGradeClass, setSelectedGradeClass] = useState<string>('');
  const [selectedSemesterGrading, setSelectedSemesterGrading] = useState<string>(() => getSemesterFromDate(getWIBDateStr()));
  const [selectedYearGrading, setSelectedYearGrading] = useState<string>(schoolIdentity?.activeAcademicYear || '2025/2026');

  useEffect(() => {
    fetch('/api/curriculum/subjects')
      .then(res => res.json())
      .then(data => {
        if (data && Array.isArray(data.subjects)) {
          setMasterCurriculumSubjects(data.subjects);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (currentTeacher?.subject) {
      setSelectedSubject(toMasterSubjectName(currentTeacher.subject, masterCurriculumSubjects));
    }
  }, [currentTeacher?.subject, masterCurriculumSubjects]);

  const subjectOptions = useMemo(() => {
    if (masterCurriculumSubjects && masterCurriculumSubjects.length > 0) {
      const names = masterCurriculumSubjects
        .map(s => s.name)
        .filter(n => {
          const l = n.toLowerCase();
          return !l.includes('bahasa arab') && !l.includes('aswaja') && !l.includes('ke-nu-an');
        });
      if (currentTeacher?.subject) {
        const teacherSub = toMasterSubjectName(currentTeacher.subject);
        if (teacherSub && !names.includes(teacherSub)) {
          names.unshift(teacherSub);
        }
      }
      return Array.from(new Set(names));
    }
    const list = [
      currentTeacher?.subject ? toMasterSubjectName(currentTeacher.subject) : null,
      'Pendidikan Agama Islam',
      'Pendidikan Pancasila',
      'Bahasa Indonesia',
      'Matematika',
      'Ilmu Pengetahuan Alam (IPA)',
      'Ilmu Pengetahuan Sosial (IPS)',
      'Bahasa Inggris',
      'Seni Budaya',
      'Pendidikan Jasmani, Olahraga, dan Kesehatan',
      'Informatika',
      'Muatan Lokal: Bahasa Daerah'
    ].filter(Boolean) as string[];
    return Array.from(new Set(list));
  }, [currentTeacher?.subject, masterCurriculumSubjects]);

  useEffect(() => {
    if (schoolIdentity?.activeAcademicYear) {
      setSelectedYearGrading(schoolIdentity.activeAcademicYear);
    }
  }, [schoolIdentity?.activeAcademicYear]);
  
  // High quality default TPs based on popular subjects
  const defaultTpsMap: Record<string, string[]> = {
    'Matematika': [
      'Memahami konsep & penyelesaian masalah relasi harian',
      'Menerapkan analisis logis persamaan nilai kompetensi',
      'Menyajikan representasi grafis hasil observasi',
      'Mengevaluasi hasil pemecahan masalah matematis kontekstual'
    ],
    'Bahasa Inggris': [
      'Identify main ideas in descriptive and narrative English texts',
      'Compose short conversations about expressing opinion and advice',
      'Use proper greeting, warning, and simple structures',
      'Construct simple reflective essays on daily topics'
    ],
    'Ilmu Pengetahuan Alam': [
      'Menjelaskan klasifikasi makhluk hidup dan ekosistem lokal',
      'Menganalisis konsep suhu, kalor, pemuaian, dan wujud benda',
      'Melakukan penyelidikan ilmiah tentang sifat zat kompleks',
      'Menyusun laporan hasil eksperimen sains secara sistematis'
    ],
    'Ilmu Pengetahuan Sosial': [
      'Menilai kontribusi interaksi sosial terhadap ruang geografis',
      'Mengidentifikasi kegiatan ekonomi masyarakat dan kebutuhan',
      'Menceritakan sejarah pembentukan budaya di wilayah Nusantara',
      'Menganalisis dampak perubahan sosial terhadap kearifan lokal'
    ],
    'Bahasa Indonesia': [
      'Menulis teks deskripsi deskriptif dari objek observasi',
      'Menelaah unsur buku fiksi dan non-fiksi secara obyektif',
      'Menyajikan teks prosedur dengan susunan kalimat efektif',
      'Menyusun naskah ulasan sastra dengan argumentasi kritis'
    ],
    'Pendidikan Agama Islam': [
      'Membaca dan melafalkan ayat Al-Quran mengenai adab',
      'Mendemonstrasikan rukun shalat fardhu dan khusyuk berniat',
      'Mengimplementasikan akhlakul karimah kepada guru dan teman',
      'Memahami nilai-nilai sejarah perjuangan dakwah Islamiah'
    ],
    'Pendidikan Jasmani & OR': [
      'Melakukan teknik dasar olahraga bersahabat koordinatif',
      'Menjaga kebugaran jasmani melalui senam ketangkasan terlatih',
      'Mengetahui pola makan seimbang pencegah penyakit menular',
      'Menerapkan pola hidup sehat dan kebiasaan berolahraga teratur'
    ]
  };

  const currentSubjectDefaultTps = useMemo(() => {
    return defaultTpsMap[selectedSubject] || [
      'Mengidentifikasi elemen kompetensi dasar materi pembelajaran',
      'Menyelesaikan tugas analisis praktis secara mandiri berfikir',
      'Menyajikan hasil evaluasi materi dalam bentuk simpulan logis',
      'Merefleksikan hasil pencapaian belajar demi perbaikan berkelanjutan'
    ];
  }, [selectedSubject]);

  const [tp1InputName, setTp1InputName] = useState<string>('');
  const [tp2InputName, setTp2InputName] = useState<string>('');
  const [tp3InputName, setTp3InputName] = useState<string>('');
  const [tp4InputName, setTp4InputName] = useState<string>('');
  const [tp1Id, setTp1Id] = useState<string>('');
  const [tp2Id, setTp2Id] = useState<string>('');
  const [tp3Id, setTp3Id] = useState<string>('');
  const [tp4Id, setTp4Id] = useState<string>('');
  const [penilaianSubTab, setPenilaianSubTab] = useState<'input_nilai' | 'bank_tp'>('input_nilai');
  const activeGradingGrade = useMemo(() => {
    const m = String(selectedGradeClass || '').match(/\d+/);
    return m ? m[0] : '7';
  }, [selectedGradeClass]);
  const [showAddSharedTpModal, setShowAddSharedTpModal] = useState<boolean>(false);
  const [tpFilledBy, setTpFilledBy] = useState<string>('');
  const [tpFilledAt, setTpFilledAt] = useState<string>('');
  const [tpEditedBy, setTpEditedBy] = useState<string>('');
  const [tpEditedAt, setTpEditedAt] = useState<string>('');
  const [tpEditedByRole, setTpEditedByRole] = useState<string>('');
  const [savedTpDescriptions, setSavedTpDescriptions] = useState<Record<string, { tp1Name?: string; tp2Name?: string; tp3Name?: string; tp4Name?: string; isLocked?: boolean; filledBy?: string; filledAt?: string; editedBy?: string; editedAt?: string; editedByRole?: string }>>({});
  const [isSavingTp, setIsSavingTp] = useState<boolean>(false);

  // Handle selecting a TP from Bank TP Bersama (one shared source, sets relation ID & title)
  const handleSelectSharedTp = (tp: SharedLearningObjective, slot: 1 | 2 | 3 | 4) => {
    if (slot === 1) {
      setTp1InputName(tp.title);
      setTp1Id(tp.id);
    } else if (slot === 2) {
      setTp2InputName(tp.title);
      setTp2Id(tp.id);
    } else if (slot === 3) {
      setTp3InputName(tp.title);
      setTp3Id(tp.id);
    } else if (slot === 4) {
      setTp4InputName(tp.title);
      setTp4Id(tp.id);
    }
    setFeedback({
      type: 'success',
      text: `🎉 Tujuan Pembelajaran ${slot} berhasil dihubungkan ke Bank TP [${tp.code}]!`
    });
  };

  const handleAutoFillAllTpsFromJournals = () => {
    const norm = (s?: string) => (s || '').toLowerCase().trim();
    const sourceJournals = allJournals.length > 0 ? allJournals : journals;
    let relevant = sourceJournals.filter(j => {
      const matchSubj = selectedSubject ? norm(j.subject) === norm(selectedSubject) : true;
      const matchClass = selectedGradeClass ? norm(j.className) === norm(selectedGradeClass) : true;
      return matchSubj && matchClass;
    });

    if (relevant.length === 0) {
      relevant = sourceJournals.filter(j => {
        return selectedSubject ? norm(j.subject) === norm(selectedSubject) : true;
      });
    }

    // Sort chronological: oldest to newest meeting
    const sorted = [...relevant].sort((a, b) => {
      const dateDiff = new Date(a.date).getTime() - new Date(b.date).getTime();
      if (dateDiff !== 0) return dateDiff;
      return (Number(a.pertemuanKe) || 0) - (Number(b.pertemuanKe) || 0);
    });

    if (sorted.length === 0) {
      setFeedback({
        type: 'error',
        text: `Belum ada Jurnal Pembelajaran yang diisi untuk Mata Pelajaran ${selectedSubject}. Anda dapat mengisi judul TP secara manual atau memilih lewat tombol "Link Jurnal" di tiap kolom TP.`
      });
      return;
    }

    let filledCount = 0;
    if (sorted[0]) {
      setTp1InputName(sorted[0].tujuanPembelajaran || sorted[0].topic || tp1InputName);
      filledCount++;
    }
    if (sorted[1]) {
      setTp2InputName(sorted[1].tujuanPembelajaran || sorted[1].topic || '');
      filledCount++;
    }
    if (sorted[2]) {
      setTp3InputName(sorted[2].tujuanPembelajaran || sorted[2].topic || '');
      filledCount++;
    }
    if (sorted[3]) {
      setTp4InputName(sorted[3].tujuanPembelajaran || sorted[3].topic || '');
      filledCount++;
    }

    setFeedback({
      type: 'success',
      text: `🎉 Berhasil mengambil ${filledCount} Tujuan Pembelajaran (TP) secara otomatis dari Jurnal Pembelajaran ${selectedSubject}!`
    });
  };

  // Fungsi pengambilan data deskripsi TP dari server (terhubung antar kelas 1 tingkat)
  const fetchTpDescriptions = async () => {
    try {
      const res = await fetch('/api/tp-descriptions');
      if (res.ok) {
        const data = await res.json();
        if (data && data.descriptions) {
          setSavedTpDescriptions(data.descriptions);
        }
      }
    } catch (e) {
      console.warn("Gagal mengambil deskripsi TP:", e);
    }
  };

  useEffect(() => {
    fetchTpDescriptions();
  }, []);

  // Simpan deskripsi TP secara mandiri untuk mapel yang aktif & KUNCI serumpun tingkat
  const handleSaveTpDescriptions = async () => {
    if (!selectedSubject) {
      setFeedback({ type: 'error', text: 'Pilih mata pelajaran terlebih dahulu.' });
      return;
    }
    setIsSavingTp(true);
    try {
      // Ekstrak tingkat kelas (misal "7-A" -> "7")
      const m = String(selectedGradeClass || '').match(/\d+/);
      const gradeLevel = m ? m[0] : '7';
      const teacherName = currentTeacher?.name || 'Guru Mata Pelajaran';

      const res = await fetch('/api/tp-descriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: selectedSubject,
          className: selectedGradeClass,
          gradeLevel,
          semester: selectedSemesterGrading,
          academicYear: selectedYearGrading,
          tp1Name: tp1InputName,
          tp2Name: tp2InputName,
          tp3Name: tp3InputName,
          tp4Name: tp4InputName,
          isLocked: false,
          filledBy: tpFilledBy || teacherName,
          filledByRole: `Guru ${selectedSubject}`,
          editedBy: teacherName,
          editedByRole: `Guru ${selectedSubject}`
        })
      });
      if (res.ok) {
        const data = await res.json();
        const subKey = (selectedSubject || '').trim().toLowerCase();
        const classKey = (selectedGradeClass || '').trim().toLowerCase();
        const semKey = (selectedSemesterGrading || 'ganjil').trim().toLowerCase();
        const yearKey = (selectedYearGrading || '2026/2027').trim().toLowerCase();
        const fullKey = `${classKey}_${subKey}_${semKey}_${yearKey}`;
        const levelKey = `tingkat_${gradeLevel}_${subKey}`;
        const nowIso = new Date().toISOString();
        
        const updated = {
          tp1Name: tp1InputName,
          tp2Name: tp2InputName,
          tp3Name: tp3InputName,
          tp4Name: tp4InputName,
          isLocked: false,
          filledBy: tpFilledBy || teacherName,
          filledAt: tpFilledAt || nowIso,
          editedBy: teacherName,
          editedAt: nowIso,
          editedByRole: `Guru ${selectedSubject}`
        };

        setSavedTpDescriptions(prev => ({
          ...prev,
          [fullKey]: updated,
          [subKey]: updated,
          [levelKey]: updated
        }));

        if (!tpFilledBy) setTpFilledBy(teacherName);
        if (!tpFilledAt) setTpFilledAt(nowIso);
        setTpEditedBy(teacherName);
        setTpEditedAt(nowIso);
        setTpEditedByRole(`Guru ${selectedSubject}`);

        setFeedback({
          type: 'success',
          text: `Deskripsi TP untuk mapel ${selectedSubject} tingkat ${gradeLevel} berhasil disimpan dan otomatis terhubung ke seluruh kelas tingkat ${gradeLevel}!`
        });
        fetchAssessments();
        fetchTpDescriptions();
      } else {
        setFeedback({ type: 'error', text: 'Gagal menyimpan deskripsi TP ke server.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Terjadi kesalahan sistem saat menyimpan TP.' });
    } finally {
      setIsSavingTp(false);
    }
  };

  // Saat berpindah mata pelajaran / kelas:
  // TP otomatis berganti sesuai yang tersimpan untuk mapel tersebut (atau kosong jika belum diisi),
  // dan jika kembali ke mapel yang sudah disimpan, otomatis terisi kembali sesuai simpanan awal.
  useEffect(() => {
    if (!selectedSubject) {
      setTp1InputName('');
      setTp2InputName('');
      setTp3InputName('');
      setTp4InputName('');
      return;
    }

    const subKey = (selectedSubject || '').trim().toLowerCase();
    const classKey = (selectedGradeClass || '').trim().toLowerCase();
    const semKey = (selectedSemesterGrading || 'ganjil').trim().toLowerCase();
    const yearKey = (selectedYearGrading || '2026/2027').trim().toLowerCase();
    const fullKey = `${classKey}_${subKey}_${semKey}_${yearKey}`;

    // Ekstrak tingkat kelas untuk pencocokan serumpun tingkat (misal "7-A" -> "7")
    const m = String(selectedGradeClass || '').match(/\d+/);
    const gradeLevel = m ? m[0] : '7';
    const levelKey = `tingkat_${gradeLevel}_${subKey}`;

    // 1. Cek dari savedTpDescriptions (tingkat kelas serumpun, spesifik kelas, atau umum mapel)
    const savedDesc = savedTpDescriptions[levelKey] || savedTpDescriptions[fullKey] || savedTpDescriptions[subKey];
    if (savedDesc && (savedDesc.tp1Name || savedDesc.tp2Name || savedDesc.tp3Name || savedDesc.tp4Name)) {
      setTp1InputName(savedDesc.tp1Name || '');
      setTp2InputName(savedDesc.tp2Name || '');
      setTp3InputName(savedDesc.tp3Name || '');
      setTp4InputName(savedDesc.tp4Name || '');
      setTpFilledBy(savedDesc.filledBy || '');
      setTpFilledAt(savedDesc.filledAt || '');
      setTpEditedBy(savedDesc.editedBy || '');
      setTpEditedAt(savedDesc.editedAt || '');
      setTpEditedByRole(savedDesc.editedByRole || '');
      return;
    }

    // 2. Cek dari merdekaAssessments yang sudah tersimpan di database pada tingkat yang sama
    const matchedAssGrade = merdekaAssessments.find(a => 
      matchSubject(a.subject, selectedSubject) &&
      (a.className || '').includes(gradeLevel) &&
      (a.tp1Name || a.tp2Name || a.tp3Name || a.tp4Name)
    );

    const matchedAss = matchedAssGrade || merdekaAssessments.find(a => 
      matchSubject(a.subject, selectedSubject) &&
      (!selectedGradeClass || (a.className || '').trim().toLowerCase() === classKey) &&
      (a.tp1Name || a.tp2Name || a.tp3Name || a.tp4Name)
    ) || merdekaAssessments.find(a => 
      matchSubject(a.subject, selectedSubject) &&
      (a.tp1Name || a.tp2Name || a.tp3Name || a.tp4Name)
    );

    if (matchedAss && (matchedAss.tp1Name || matchedAss.tp2Name || matchedAss.tp3Name || matchedAss.tp4Name)) {
      setTp1InputName(matchedAss.tp1Name || '');
      setTp2InputName(matchedAss.tp2Name || '');
      setTp3InputName(matchedAss.tp3Name || '');
      setTp4InputName(matchedAss.tp4Name || '');
      setTp1Id(matchedAss.tp1Id || '');
      setTp2Id(matchedAss.tp2Id || '');
      setTp3Id(matchedAss.tp3Id || '');
      setTp4Id(matchedAss.tp4Id || '');
      setTpFilledBy(matchedAss.teacherName || 'Guru Mata Pelajaran');
      setTpEditedBy('');
      setTpEditedAt('');
      setTpEditedByRole('');
      return;
    }

    // 3. Jika belum pernah disimpan untuk mapel ini, otomatis kosongkan agar guru dapat mengisinya
    setTp1InputName('');
    setTp2InputName('');
    setTp3InputName('');
    setTp4InputName('');
    setTp1Id('');
    setTp2Id('');
    setTp3Id('');
    setTp4Id('');
    setTpFilledBy('');
    setTpFilledAt('');
    setTpEditedBy('');
    setTpEditedAt('');
    setTpEditedByRole('');
  }, [selectedSubject, selectedGradeClass, selectedSemesterGrading, selectedYearGrading, savedTpDescriptions, merdekaAssessments]);

  const [gradeInputMap, setGradeInputMap] = useState<Record<string, {
    tp1Tugas1: string;
    tp1Uh: string;

    tp2Tugas1: string;
    tp2Uh: string;

    tp3Tugas1: string;
    tp3Uh: string;

    tp4Tugas1: string;
    tp4Uh: string;

    // legacy / computed
    tp1Grade?: string;
    tp2Grade?: string;
    tp3Grade?: string;
    tp4Grade?: string;
    nilaiSumatifLM?: string;
    nilaiSAS?: string;
    kokurikuler?: string;
    pts?: string;
    pas?: string;
    deskripsiCapaian?: string;
  }>>({});

  // Anti-Wipe Protection & Unsaved Manual Grade Tracking
  const dirtyStudentsRef = useRef<Set<string>>(new Set());
  const explicitlyClearedFieldsRef = useRef<Record<string, Set<string>>>({});
  const hasFetchedAssessmentsRef = useRef<boolean>(false);
  const lastGradingScopeRef = useRef<string>('');
  const [hasUnsavedGrades, setHasUnsavedGrades] = useState<boolean>(false);
  const [unsavedCount, setUnsavedCount] = useState<number>(0);

  // Warn teacher before closing/leaving page if there are unsaved grades
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedGrades) {
        e.preventDefault();
        e.returnValue = 'Ada nilai siswa yang belum disimpan ke server. Yakin ingin meninggalkan halaman?';
        return e.returnValue;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedGrades]);

  const [showExcelModal, setShowExcelModal] = useState<boolean>(false);
  const [showPrintGradePdfModal, setShowPrintGradePdfModal] = useState<boolean>(false);
  const [excelPasteContent, setExcelPasteContent] = useState<string>('');
  const [excelParseError, setExcelParseError] = useState<string | null>(null);
  const [excelParsedPreview, setExcelParsedPreview] = useState<any[]>([]);
  const [isApplyingExcelImport, setIsApplyingExcelImport] = useState<boolean>(false);
  const [selectedGradeStudentIds, setSelectedGradeStudentIds] = useState<string[]>([]);
  const [isDeletingGrades, setIsDeletingGrades] = useState<boolean>(false);

  // Get distinct classes from students
  const availableClasses = useMemo(() => {
    const classesSet = new Set<string>();
    students.forEach(s => {
      const isMut = !!s.mutationDate || (s.class && (s.class.toLowerCase() === 'mutasi' || s.class.toLowerCase() === 'mutasi keluar'));
      const isLulus = s.class && (s.class.toLowerCase() === 'lulus' || s.class.toLowerCase() === 'lulusan');
      if (!isMut && !isLulus && s.class) {
        classesSet.add(s.class.trim().toUpperCase());
      }
    });
    return Array.from(classesSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  }, [students]);

  useEffect(() => {
    if (!selectedGradeClass && availableClasses.length > 0) {
      setSelectedGradeClass(availableClasses[0]);
    }
  }, [availableClasses, selectedGradeClass]);

  // If no class is selected yet, default to the first available class
  useEffect(() => {
    if (!selectedClass && availableClasses.length > 0 && teacherSchedules.length === 0) {
      setSelectedClass(availableClasses[0]);
    }
  }, [availableClasses, selectedClass]);

  // Filter class schedules created in Waka Kurikulum for this current teacher
  const teacherSchedules = useMemo(() => {
    if (!classSchedules || classSchedules.length === 0) return [];
    const cId = currentTeacher?.id ? String(currentTeacher.id).trim().toLowerCase() : '';
    const cName = currentTeacher?.name ? currentTeacher.name.trim().toLowerCase() : '';
    return classSchedules.filter(s => {
      const tId = s.teacherId ? String(s.teacherId).trim().toLowerCase() : '';
      const tName = s.teacherName ? s.teacherName.trim().toLowerCase() : '';
      return (cId && tId === cId) || (cName && tName === cName);
    });
  }, [classSchedules, currentTeacher]);

  // Modul Penilaian: Hanya tampilkan mapel yang diampu dan kelas yang diajar saja sesuai jadwal pelajaran / monitoring jam mengajar
  const allowedSubjects = useMemo(() => {
    const set = new Set<string>();
    const seenNormalized = new Set<string>();

    const addSubject = (rawSubj?: string) => {
      if (!rawSubj || !rawSubj.trim()) return;
      const sub = rawSubj.trim();
      const lower = sub.toLowerCase();
      if (lower.includes('bimbingan wali') || lower.includes('upacara') || lower.includes('senam') || lower.includes('apel')) {
        return;
      }
      const canonical = toMasterSubjectName(sub, masterCurriculumSubjects);
      const normKey = normalizeSubject(canonical).toLowerCase();
      if (!seenNormalized.has(normKey)) {
        seenNormalized.add(normKey);
        set.add(canonical);
      }
    };

    teacherSchedules.forEach(s => {
      addSubject(s.subject);
    });

    if (currentTeacher?.subject) {
      addSubject(currentTeacher.subject);
    }

    if ((currentTeacher as any)?.subjects && Array.isArray((currentTeacher as any).subjects)) {
      (currentTeacher as any).subjects.forEach((s: string) => {
        addSubject(s);
      });
    }

    const arr = Array.from(set);
    if (arr.length > 0) return arr.sort((a, b) => a.localeCompare(b));
    return currentTeacher?.subject ? [toMasterSubjectName(currentTeacher.subject, masterCurriculumSubjects)] : ['Matematika'];
  }, [teacherSchedules, currentTeacher, masterCurriculumSubjects]);

  const allowedClasses = useMemo(() => {
    const set = new Set<string>();
    teacherSchedules.forEach(s => {
      if (s.className && s.className.trim()) {
        if (!selectedSubject || isSameSubject(s.subject, selectedSubject)) {
          set.add(s.className.trim());
        }
      }
    });
    if (set.size === 0) {
      teacherSchedules.forEach(s => {
        if (s.className && s.className.trim()) set.add(s.className.trim());
      });
    }
    const arr = Array.from(set);
    if (arr.length > 0) {
      return arr.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    }
    return availableClasses;
  }, [teacherSchedules, selectedSubject, availableClasses]);

  // Otomatis sinkronisasi selectedSubject & selectedGradeClass jika di luar jadwal yang diampu
  useEffect(() => {
    if (allowedSubjects.length > 0 && !allowedSubjects.some(s => isSameSubject(s, selectedSubject))) {
      setSelectedSubject(allowedSubjects[0]);
    }
  }, [allowedSubjects, selectedSubject]);

  useEffect(() => {
    if (allowedClasses.length > 0 && !allowedClasses.includes(selectedGradeClass)) {
      setSelectedGradeClass(allowedClasses[0]);
    }
  }, [allowedClasses, selectedGradeClass]);

  const [selectedScheduleId, setSelectedScheduleId] = useState<string>('');

  const getIndonesianDay = (dateStr: string) => {
    if (!dateStr) return 'Senin';
    const d = new Date(dateStr);
    const days: Array<'Minggu' | 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat' | 'Sabtu'> = [
      'Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'
    ];
    return days[d.getDay()] || 'Senin';
  };

  // Sync class, jamKe, and alokasiWaktu automatically based on schedule from Waka Kurikulum
  useEffect(() => {
    if (teacherSchedules.length > 0) {
      const dayOfWeek = getIndonesianDay(selectedDate);
      const match = teacherSchedules.find(s => s.day === dayOfWeek) || teacherSchedules[0];
      if (match) {
        setSelectedScheduleId(match.id);
        setSelectedClass(match.className);
        setJamKe(match.jamKe || '1 - 2');
        setAlokasiWaktu(match.alokasiWaktu ? match.alokasiWaktu.replace(/[^0-9]/g, '') || '2' : '2');
      }
    }
  }, [teacherSchedules, selectedDate]);

  // Auto calculate Pertemuan Ke based on existing journals count for this teacher & selected class
  useEffect(() => {
    if (selectedClass) {
      const prevJournals = journals.filter(j => 
        j.className?.trim().toUpperCase() === selectedClass.trim().toUpperCase() &&
        (j.teacherId === currentTeacher?.id || (j.teacherName && j.teacherName === currentTeacher?.name))
      );
      setPertemuanKe(String(prevJournals.length + 1));
    } else {
      setPertemuanKe('1');
    }
  }, [selectedClass, journals, currentTeacher]);

  const handleScheduleSelect = (schedId: string) => {
    setSelectedScheduleId(schedId);
    const found = teacherSchedules.find(s => s.id === schedId);
    if (found) {
      setSelectedClass(found.className);
      setJamKe(found.jamKe || '1 - 2');
      setAlokasiWaktu(found.alokasiWaktu ? found.alokasiWaktu.replace(/[^0-9]/g, '') || '2' : '2');
    }
  };

  const filteredJournals = useMemo(() => {
    let list = Array.isArray(journals) ? journals : [];
    if (startDate) {
      list = list.filter(journal => journal.date && journal.date >= startDate);
    }
    if (endDate) {
      list = list.filter(journal => journal.date && journal.date <= endDate);
    }
    // Sort chronological (oldest to newest) for school logs printable order (No. 1 is earliest date)
    return [...list].sort((a, b) => {
      const timeA = a.date ? new Date(a.date).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
      const timeB = b.date ? new Date(b.date).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
      return (isNaN(timeA) ? 0 : timeA) - (isNaN(timeB) ? 0 : timeB);
    });
  }, [journals, startDate, endDate]);

  // Load journals history
  const fetchJournals = async () => {
    setLoadingJournals(true);
    try {
      const res = await fetch('/api/teaching-journals');
      if (res.ok) {
        const rawData = await res.json();
        const data: TeachingJournal[] = Array.isArray(rawData) ? rawData : [];
        const normalized = data.map((j: any) => ({
          ...j,
          attendance: Array.isArray(j.attendance)
            ? j.attendance
            : Array.isArray(j.attendanceData)
              ? j.attendanceData
              : []
        }));
        setAllJournals(normalized);
        // Filter journals belonging to current teacher (by teacherId, teacherName, or username)
        const cName = currentTeacher?.name ? currentTeacher.name.trim().toLowerCase() : '';
        const cUser = (currentTeacher as any)?.username ? (currentTeacher as any).username.trim().toLowerCase() : '';
        const cId = currentTeacher?.id;
        const filtered = normalized.filter(j => {
          if (cId && j.teacherId === cId) return true;
          if (cName && j.teacherName && j.teacherName.trim().toLowerCase() === cName) return true;
          if (cUser && (j as any).username && (j as any).username.trim().toLowerCase() === cUser) return true;
          return false;
        });
        setJournals(filtered);
      }
    } catch (err) {
      console.error("Gagal mengambil data riwayat jurnal:", err);
    } finally {
      setLoadingJournals(false);
    }
  };

  const handleOpenEditModal = (journal: any) => {
    setEditingJournal(journal);
    setEditTopic(journal.topic || '');
    setEditNotes(journal.notes || '');
    setEditDate(journal.date || '');
    setEditFase(journal.fase || 'D');
    setEditSemester(journal.semester || getSemesterFromDate(journal.date));

    const cleanPertemuan = journal.pertemuanKe ? String(journal.pertemuanKe).replace(/\D/g, '') : '';
    const cleanJam = journal.jamKe ? String(journal.jamKe) : '';
    const cleanAlokasi = journal.alokasiWaktu ? String(journal.alokasiWaktu).replace(/\D/g, '') : '2';

    setEditPertemuanKe(cleanPertemuan);
    setEditJamKe(cleanJam);
    setEditAlokasiWaktu(cleanAlokasi);

    setEditTujuanPembelajaran(journal.tujuanPembelajaran || '');
    setEditPencapaianKktp(journal.pencapaianKktp || 'Tercapai');

    const statusMap: Record<string, { status: string; notes: string }> = {};
    const attList = Array.isArray(journal.attendance) 
      ? journal.attendance 
      : Array.isArray(journal.attendanceData) 
        ? journal.attendanceData 
        : [];
    attList.forEach((att: any) => {
      statusMap[att.studentId] = {
        status: att.status || 'Hadir',
        notes: att.notes || ''
      };
    });
    setEditDailyStatusMap(statusMap);
    setIsEditModalOpen(true);
  };

  const handleUpdateJournal = async () => {
    if (!editingJournal) return;
    if (!editTopic.trim()) {
      alert("Materi KBM / Topik Pembelajaran harus diisi.");
      return;
    }

    setIsSavingEdit(true);
    try {
      const journalClassStudents = students
        .filter(s => s.class && s.class.toLowerCase() === editingJournal.className.toLowerCase())
        .sort((a, b) => a.name.localeCompare(b.name));

      const attendanceList = journalClassStudents.map(student => {
        const studentRecord = editDailyStatusMap[student.id] || { status: 'Hadir', notes: '' };
        return {
          studentId: student.id,
          studentName: student.name,
          status: studentRecord.status,
          notes: studentRecord.notes
        };
      });

      const response = await fetch(`/api/teaching-journals/${editingJournal.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: editTopic.trim(),
          notes: editNotes.trim(),
          date: editDate,
          fase: editFase,
          semester: editSemester,
          alokasiWaktu: editAlokasiWaktu,
          jamKe: editJamKe,
          pertemuanKe: editPertemuanKe,
          tujuanPembelajaran: editTujuanPembelajaran,
          pencapaianKktp: editPencapaianKktp,
          attendance: attendanceList
        })
      });

      if (response.ok) {
        setIsEditModalOpen(false);
        setEditingJournal(null);
        fetchJournals();
        if (onRefresh) onRefresh();
        alert("Jurnal KBM berhasil diperbarui!");
      } else {
        const errData = await response.json();
        alert(errData.error || "Gagal memperbarui Jurnal Pembelajaran.");
      }
    } catch (err) {
      console.error(err);
      alert("Gagal terhubung dengan server.");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDeleteJournalSubject = async (journalId: string) => {
    if (!window.confirm("Apakah Anda yakin ingin menghapus jurnal pembelajaran ini beserta seluruh catatan absensi terkait?")) {
      return;
    }

    try {
      const res = await fetch(`/api/teaching-journals/${journalId}`, { method: 'DELETE' });
      if (res.ok) {
        fetchJournals();
        if (onRefresh) onRefresh();
        alert("Jurnal pembelajaran berhasil dihapus.");
      } else {
        alert("Gagal menghapus jurnal.");
      }
    } catch (err) {
      console.error(err);
      alert("Gagal terhubung dengan server.");
    }
  };

  const fetchNotifications = async () => {
    setLoadingNotifications(true);
    try {
      const res = await fetch('/api/notifications');
      if (res.ok) {
        const data = await res.json();
        setSystemNotifications(data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingNotifications(false);
    }
  };

  const fetchAssessments = async () => {
    setLoadingAssessments(true);
    try {
      const res = await fetch('/api/merdeka-assessments');
      if (res.ok) {
        const data = await res.json();
        setMerdekaAssessments(data);
        hasFetchedAssessmentsRef.current = true;
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingAssessments(false);
    }
  };

  useEffect(() => {
    fetchJournals();
    fetchNotifications();
    fetchAssessments();
    fetchPrincipalWorkPrograms();
    fetchEvaluations();
  }, [currentTeacher?.id]);

  const gradingClassStudents = useMemo(() => {
    if (!selectedGradeClass) return [];
    return students.filter(s => {
      const isMut = !!s.mutationDate || (s.class && (s.class.toLowerCase() === 'mutasi' || s.class.toLowerCase() === 'mutasi keluar'));
      const isLulus = s.class && (s.class.toLowerCase() === 'lulus' || s.class.toLowerCase() === 'lulusan');
      return !isMut && !isLulus && s.class && s.class.trim().toUpperCase() === selectedGradeClass.trim().toUpperCase();
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [students, selectedGradeClass]);

  useEffect(() => {
    // Jangan isi form dengan string kosong sebelum fetchAssessments() selesai pertama kali
    if (!hasFetchedAssessmentsRef.current && merdekaAssessments.length === 0) return;

    const newMap: Record<string, any> = {};

    gradingClassStudents.forEach(s => {
      const match = merdekaAssessments.find(a => 
        a.studentId === s.id && 
        isSameSubject(a.subject, selectedSubject) && 
        (a.semester || '').toLowerCase() === selectedSemesterGrading.toLowerCase() && 
        (a.academicYear || '').toLowerCase() === selectedYearGrading.toLowerCase()
      );
      if (match) {
        newMap[s.id] = {
          tp1Tugas1: match.tp1Tugas1 !== undefined && match.tp1Tugas1 !== null ? String(match.tp1Tugas1) : (match.tp1Grade !== undefined ? String(match.tp1Grade) : ''),
          tp1Uh: match.tp1Uh !== undefined && match.tp1Uh !== null ? String(match.tp1Uh) : '',

          tp2Tugas1: match.tp2Tugas1 !== undefined && match.tp2Tugas1 !== null ? String(match.tp2Tugas1) : (match.tp2Grade !== undefined ? String(match.tp2Grade) : ''),
          tp2Uh: match.tp2Uh !== undefined && match.tp2Uh !== null ? String(match.tp2Uh) : '',

          tp3Tugas1: match.tp3Tugas1 !== undefined && match.tp3Tugas1 !== null ? String(match.tp3Tugas1) : (match.tp3Grade !== undefined ? String(match.tp3Grade) : ''),
          tp3Uh: match.tp3Uh !== undefined && match.tp3Uh !== null ? String(match.tp3Uh) : '',

          tp4Tugas1: match.tp4Tugas1 !== undefined && match.tp4Tugas1 !== null ? String(match.tp4Tugas1) : (match.tp4Grade !== undefined ? String(match.tp4Grade) : ''),
          tp4Uh: match.tp4Uh !== undefined && match.tp4Uh !== null ? String(match.tp4Uh) : '',

          pts: match.nilaiPts !== undefined && match.nilaiPts !== null && Number(match.nilaiPts) > 0 ? String(match.nilaiPts) : '',
          pas: match.nilaiPas !== undefined && match.nilaiPas !== null && Number(match.nilaiPas) > 0 ? String(match.nilaiPas) : '',
          kokurikuler: match.nilaiKokurikuler !== undefined && match.nilaiKokurikuler !== null && Number(match.nilaiKokurikuler) > 0 ? String(match.nilaiKokurikuler) : '',

          nilaiSumatifLM: String(match.nilaiSumatifLM ?? ''),
          nilaiSAS: String(match.nilaiSAS ?? ''),
          deskripsiCapaian: match.deskripsiCapaian ?? ''
        };
      } else {
        newMap[s.id] = {
          tp1Tugas1: '', tp1Uh: '',
          tp2Tugas1: '', tp2Uh: '',
          tp3Tugas1: '', tp3Uh: '',
          tp4Tugas1: '', tp4Uh: '',
          pts: '', pas: '', kokurikuler: '',
          nilaiSumatifLM: '',
          nilaiSAS: '',
          deskripsiCapaian: ''
        };
      }
    });

    const currentScopeKey = `${currentTeacher?.id || 'guru'}_${selectedGradeClass}_${selectedSubject}_${selectedSemesterGrading}_${selectedYearGrading}`;
    const isScopeChange = lastGradingScopeRef.current !== currentScopeKey;

    if (isScopeChange) {
      lastGradingScopeRef.current = currentScopeKey;
      explicitlyClearedFieldsRef.current = {};
      setSelectedGradeStudentIds([]);
      let restoredFromDraft = false;
      try {
        const rawDraft = localStorage.getItem(`draft_grades_subject_${currentScopeKey}`);
        if (rawDraft) {
          const draftObj = JSON.parse(rawDraft);
          if (draftObj && typeof draftObj === 'object') {
            gradingClassStudents.forEach(s => {
              if (draftObj[s.id]) {
                newMap[s.id] = mergeNonEmptyGradeFields(newMap[s.id], draftObj[s.id]);
                dirtyStudentsRef.current.add(s.id);
              }
            });
            restoredFromDraft = dirtyStudentsRef.current.size > 0;
          }
        }
      } catch (e) {
        console.warn("Gagal membaca draft lokal guru:", e);
      }

      if (!restoredFromDraft) {
        dirtyStudentsRef.current.clear();
        setHasUnsavedGrades(false);
        setUnsavedCount(0);
      } else {
        setHasUnsavedGrades(true);
        setUnsavedCount(dirtyStudentsRef.current.size);
      }
      setGradeInputMap(newMap);
    } else {
      // Background sync, SSE, student array update, or background polling:
      // CRITICAL: Protect dirty inputs tanpa membiarkan string kosong lama menimpa nilai DB terbaru (termasuk TP 3)!
      setGradeInputMap(prev => {
        const merged: Record<string, any> = { ...newMap };
        Object.keys(prev).forEach(studId => {
          if (dirtyStudentsRef.current.has(studId) && prev[studId]) {
            const combined = mergeNonEmptyGradeFields(newMap[studId] || {}, prev[studId]);
            const clearedSet = explicitlyClearedFieldsRef.current[studId];
            if (clearedSet && clearedSet.size > 0) {
              clearedSet.forEach(f => { combined[f] = ''; });
            }
            merged[studId] = combined;
          }
        });
        return merged;
      });
    }
  }, [gradingClassStudents, merdekaAssessments, selectedSemesterGrading, selectedYearGrading, selectedSubject, currentTeacher?.id]);

  function matchSubject(sub1: string, sub2: string): boolean {
    return isSameSubject(sub1, sub2);
  }

  // Download Template Excel Penilaian Format Terbaru (.xlsx)
  const handleDownloadExcelTemplate = async () => {
    try {
      const safeClass = (selectedGradeClass || 'Kelas').replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeSubj = (selectedSubject || 'Mapel').replace(/[^a-zA-Z0-9_-]/g, '_');
      const filename = `Template_Penilaian_${safeClass}_${safeSubj}.xlsx`;

      await downloadGradeTemplateExcel({
        students: gradingClassStudents.map((st) => ({
          nis: String(st.nis || st.id || ''),
          name: st.name || ''
        })),
        filename
      });
      setFeedback({ type: 'success', text: `📥 Berhasil mengunduh template Excel (.xlsx) resmi untuk Kelas ${selectedGradeClass}!` });
    } catch (err: any) {
      console.error("Gagal mengunduh template Excel (.xlsx):", err);
      setFeedback({ type: 'error', text: `Gagal membuat file template Excel (.xlsx): ${err?.message || err}` });
    }
  };

  // Export Excel Rapi Penilaian Format Terbaru (.xlsx)
  const handleExportExcelRapi = async () => {
    try {
      const calcTp = (t: any, uh: any) => {
        const n1 = t !== '' && t !== null && t !== undefined && !isNaN(Number(t)) ? Number(t) : null;
        const n3 = uh !== '' && uh !== null && uh !== undefined && !isNaN(Number(uh)) ? Number(uh) : null;
        if (n1 === null && n3 === null) return null;
        if (n1 !== null && n3 !== null) return Math.round((n1 * 0.7) + (n3 * 0.3));
        if (n1 !== null) return Math.round(n1);
        if (n3 !== null) return Math.round(n3);
        return null;
      };

      const rows = gradingClassStudents.map((st) => {
        const inputState = gradeInputMap[st.id] || {
          tp1Tugas1: '', tp1Tugas2: '', tp1Uh: '',
          tp2Tugas1: '', tp2Tugas2: '', tp2Uh: '',
          tp3Tugas1: '', tp3Tugas2: '', tp3Uh: '',
          tp4Tugas1: '', tp4Tugas2: '', tp4Uh: ''
        };

        const tp1 = calcTp(inputState.tp1Tugas1, inputState.tp1Uh);
        const tp2 = calcTp(inputState.tp2Tugas1, inputState.tp2Uh);
        const tp3 = calcTp(inputState.tp3Tugas1, inputState.tp3Uh);
        const tp4 = calcTp(inputState.tp4Tugas1, inputState.tp4Uh);

        const validTps = [tp1, tp2, tp3, tp4].filter((x): x is number => x !== null);
        const avgTp = validTps.length > 0 ? Math.round(validTps.reduce((a, b) => a + b, 0) / validTps.length) : null;

        const matchedAssessment = merdekaAssessments.find(a =>
          a.studentId === st.id &&
          isSameSubject(a.subject, selectedSubject) &&
          a.semester === selectedSemesterGrading &&
          a.academicYear === selectedYearGrading
        );

        const kokuVal = (inputState as any).kokurikuler ? Number((inputState as any).kokurikuler) : (matchedAssessment?.nilaiKokurikuler ?? 0);
        const ptsVal = (inputState as any).pts ? Number((inputState as any).pts) : (matchedAssessment?.nilaiPts ?? 0);
        const pasVal = (inputState as any).pas ? Number((inputState as any).pas) : (matchedAssessment?.nilaiPas ?? 0);

        const finalMapel = avgTp !== null
          ? Math.round(((avgTp * 3) + kokuVal + ptsVal + pasVal) / 6)
          : null;

        return {
          nis: String(st.nis || st.id || ''),
          name: st.name || '',
          tp1Tugas1: inputState.tp1Tugas1 || '',
          tp1Uh: inputState.tp1Uh || '',
          tp2Tugas1: inputState.tp2Tugas1 || '',
          tp2Uh: inputState.tp2Uh || '',
          tp3Tugas1: inputState.tp3Tugas1 || '',
          tp3Uh: inputState.tp3Uh || '',
          tp4Tugas1: inputState.tp4Tugas1 || '',
          tp4Uh: inputState.tp4Uh || '',
          avgTp,
          kokurikuler: kokuVal || '',
          pts: ptsVal || '',
          pas: pasVal || '',
          finalMapel
        };
      });

      const safeClass = (selectedGradeClass || 'Kelas').replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeSubj = (selectedSubject || 'Mapel').replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeSem = (selectedSemesterGrading || 'Ganjil').replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeYear = (selectedYearGrading || '2026-2027').replace(/[^a-zA-Z0-9_-]/g, '-');
      const filename = `Export_Nilai_Rapi_${safeClass}_${safeSubj}_${safeSem}_${safeYear}.xlsx`;

      await downloadGradeExportExcel({
        title: 'REKAP NILAI PENILAIAN KURIKULUM MERDEKA',
        schoolName: schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN",
        className: selectedGradeClass || '-',
        subjectName: selectedSubject || '-',
        semester: selectedSemesterGrading,
        academicYear: selectedYearGrading,
        teacherLabel: 'Guru Mapel',
        teacherName: currentTeacher?.name || '',
        rows,
        filename
      });

      setFeedback({ type: 'success', text: `📊 Data nilai berhasil diexport ke file Excel (.xlsx): ${filename}` });
    } catch (err: any) {
      console.error("Gagal export nilai Excel (.xlsx):", err);
      setFeedback({ type: 'error', text: `Gagal mengekspor file Excel (.xlsx): ${err?.message || err}` });
    }
  };

  const processSubjectExcelMatrix = (matrix: any[][]) => {
    if (!matrix || matrix.length === 0) {
      setExcelParseError("Tidak ada data dalam berkas atau teks yang diinput.");
      setExcelParsedPreview([]);
      return;
    }

    // 1. Detect header row by scanning for keywords: nis, no, nama, tp
    let headerIndex = -1;
    for (let r = 0; r < Math.min(matrix.length, 10); r++) {
      const rowStr = matrix[r].map(c => String(c ?? '').toLowerCase()).join(" ");
      if ((rowStr.includes("nis") || rowStr.includes("nama")) && (rowStr.includes("tp") || rowStr.includes("nilai") || rowStr.includes("pts") || rowStr.includes("no"))) {
        headerIndex = r;
        break;
      }
    }

    const headerMap = headerIndex !== -1 ? detectGradeHeaderMap(matrix[headerIndex]) : null;
    const rowsToProcess = headerIndex !== -1 ? matrix.slice(headerIndex + 1) : matrix;
    const parsedData: any[] = [];

    rowsToProcess.forEach((rawRow) => {
      const cells = rawRow.map(c => String(c ?? '').trim().replace(/^["']|["']$/g, ''));
      if (cells.length < 2 || cells.every(c => c === '')) return;

      // Skip header row if repeated
      if (
        cells[0].toLowerCase().includes("nis") || 
        cells[0].toLowerCase().includes("no") || 
        cells[1]?.toLowerCase().includes("nama") || 
        cells[1]?.toLowerCase().includes("nis")
      ) {
        return;
      }

      // Check if first column is sequence No (1, 2, 3...)
      let shift = 0;
      if (!isNaN(Number(cells[0])) && Number(cells[0]) < 1000 && (cells[1] || '').length >= 2) {
        shift = 1;
      }

      const rawNis = (headerMap?.nis !== undefined ? cells[headerMap.nis] : cells[shift]) || "";
      const nameInput = (headerMap?.name !== undefined ? cells[headerMap.name] : cells[shift + 1]) || "";

      if (!rawNis && !nameInput) return;

      // Clean string for matching
      const cleanRawNis = rawNis.replace(/[^a-zA-Z0-9]/g, '');
      const cleanNameInput = nameInput.toLowerCase().trim();

      const matched = gradingClassStudents.find(s => {
        const sNis = String(s.nis || '').replace(/[^a-zA-Z0-9]/g, '');
        const sId = String(s.id || '').replace(/[^a-zA-Z0-9]/g, '');
        const sName = (s.name || '').toLowerCase().trim();

        if (cleanRawNis && (sNis === cleanRawNis || sId === cleanRawNis)) return true;
        if (cleanNameInput && (sName === cleanNameInput || sName.includes(cleanNameInput) || cleanNameInput.includes(sName))) return true;
        return false;
      }) || students.find(s => {
        const sNis = String(s.nis || '').replace(/[^a-zA-Z0-9]/g, '');
        const sId = String(s.id || '').replace(/[^a-zA-Z0-9]/g, '');
        const sName = (s.name || '').toLowerCase().trim();

        if (cleanRawNis && (sNis === cleanRawNis || sId === cleanRawNis)) return true;
        if (cleanNameInput && (sName === cleanNameInput || sName.includes(cleanNameInput) || cleanNameInput.includes(sName))) return true;
        return false;
      });

      const extracted = extractGradeFieldsFromRow(cells, shift, headerMap);

      parsedData.push({
        studentId: matched?.id,
        studentName: matched ? matched.name : (nameInput || "Siswa Tidak Ditemukan"),
        nis: matched?.nis || rawNis || "-",
        className: matched?.class || selectedGradeClass || "-",
        matched: !!matched,
        ...extracted
      });
    });

    const verifiedMatches = parsedData.filter(d => d.matched);
    if (parsedData.length === 0) {
      setExcelParseError("Tidak ada baris data valid yang terdeteksi.");
      setExcelParsedPreview([]);
    } else if (verifiedMatches.length === 0) {
      setExcelParseError("Gagal mencocokkan data baris dengan siswa terdaftar. Pastikan NIS atau Nama sesuai.");
      setExcelParsedPreview(parsedData);
    } else {
      setExcelParsedPreview(parsedData);
      setExcelParseError(null);
    }
  };

  const handleImportExcelData = () => {
    if (!excelPasteContent.trim()) {
      setExcelParseError("Silakan tempel data dari Excel atau unggah file terlebih dahulu.");
      return;
    }

    try {
      const rows = excelPasteContent.split(/\r?\n/).filter(r => r.trim().length > 0);
      const delimiter = rows[0]?.includes('\t') ? '\t' : (rows[0]?.includes(';') ? ';' : ',');
      const matrix = rows.map(row => row.split(delimiter));
      processSubjectExcelMatrix(matrix);
    } catch (err: any) {
      setExcelParseError("Kesalahan saat memproses data: " + err.message);
    }
  };

  const applyExcelImportToState = async () => {
    setIsApplyingExcelImport(true);
    const updatedMap = { ...gradeInputMap };
    const importBatchData: any[] = [];
    const importedStudentIds: string[] = [];
    let importCount = 0;
    let replacedFieldCount = 0;
    let preservedFieldCount = 0;

    excelParsedPreview.forEach(item => {
      if (item.matched && item.studentId) {
        const hasAnyImportedValue = [
          item.tp1Tugas1, item.tp1Uh,
          item.tp2Tugas1, item.tp2Uh,
          item.tp3Tugas1, item.tp3Uh,
          item.tp4Tugas1, item.tp4Uh,
          item.kokurikuler, item.pts, item.pas
        ].some(isImportedGradeFilled);

        if (!hasAnyImportedValue) return;

        const existingState = updatedMap[item.studentId] || ({} as any);
        const existingDb = merdekaAssessments.find(a =>
          a.studentId === item.studentId &&
          isSameSubject(a.subject, selectedSubject) &&
          (a.semester || '').toLowerCase() === selectedSemesterGrading.toLowerCase() &&
          (a.academicYear || '').toLowerCase() === selectedYearGrading.toLowerCase()
        );
        const studentObj = gradingClassStudents.find(s => s.id === item.studentId) || students.find(s => s.id === item.studentId);

        const existingVal = (stateVal: any, dbVal: any, dbFallback?: any) => {
          if (stateVal !== undefined && stateVal !== null && String(stateVal).trim() !== '') return String(stateVal);
          if (dbVal !== undefined && dbVal !== null && String(dbVal).trim() !== '') return String(dbVal);
          if (dbFallback !== undefined && dbFallback !== null && String(dbFallback).trim() !== '') return String(dbFallback);
          return '';
        };

        const mergeTracked = (imported: any, fallback: string) => {
          const result = pickImportedGradeValue(imported, fallback);
          if (isImportedGradeFilled(imported)) {
            if (result !== fallback) replacedFieldCount++;
          } else if (fallback !== '') {
            preservedFieldCount++;
          }
          return result;
        };

        const mergedEntry = {
          ...existingState,
          tp1Tugas1: mergeTracked(item.tp1Tugas1, existingVal(existingState.tp1Tugas1, existingDb?.tp1Tugas1, existingDb?.tp1Grade)),
          tp1Uh: mergeTracked(item.tp1Uh, existingVal(existingState.tp1Uh, existingDb?.tp1Uh)),

          tp2Tugas1: mergeTracked(item.tp2Tugas1, existingVal(existingState.tp2Tugas1, existingDb?.tp2Tugas1, existingDb?.tp2Grade)),
          tp2Uh: mergeTracked(item.tp2Uh, existingVal(existingState.tp2Uh, existingDb?.tp2Uh)),

          tp3Tugas1: mergeTracked(item.tp3Tugas1, existingVal(existingState.tp3Tugas1, existingDb?.tp3Tugas1, existingDb?.tp3Grade)),
          tp3Uh: mergeTracked(item.tp3Uh, existingVal(existingState.tp3Uh, existingDb?.tp3Uh)),

          tp4Tugas1: mergeTracked(item.tp4Tugas1, existingVal(existingState.tp4Tugas1, existingDb?.tp4Tugas1, existingDb?.tp4Grade)),
          tp4Uh: mergeTracked(item.tp4Uh, existingVal(existingState.tp4Uh, existingDb?.tp4Uh)),

          kokurikuler: mergeTracked(item.kokurikuler, existingVal(existingState.kokurikuler, existingDb?.nilaiKokurikuler && Number(existingDb.nilaiKokurikuler) > 0 ? existingDb.nilaiKokurikuler : '')),
          pts: mergeTracked(item.pts, existingVal(existingState.pts, existingDb?.nilaiPts && Number(existingDb.nilaiPts) > 0 ? existingDb.nilaiPts : '')),
          pas: mergeTracked(item.pas, existingVal(existingState.pas, existingDb?.nilaiPas && Number(existingDb.nilaiPas) > 0 ? existingDb.nilaiPas : ''))
        };

        updatedMap[item.studentId] = mergedEntry;
        importedStudentIds.push(item.studentId);
        importCount++;

        importBatchData.push({
          studentId: item.studentId,
          studentName: studentObj?.name || item.studentName,
          className: studentObj?.class || selectedGradeClass,
          subject: selectedSubject,
          teacherName: currentTeacher.name,
          teacherId: currentTeacher.username || currentTeacher.id,
          semester: selectedSemesterGrading,
          academicYear: selectedYearGrading,
          preserveExistingOnEmpty: true,
          tp1Id: tp1Id || undefined,
          tp1Name: tp1InputName,
          tp1Tugas1: mergedEntry.tp1Tugas1,
          tp1Uh: mergedEntry.tp1Uh,
          tp2Id: tp2Id || undefined,
          tp2Name: tp2InputName || undefined,
          tp2Tugas1: mergedEntry.tp2Tugas1,
          tp2Uh: mergedEntry.tp2Uh,
          tp3Id: tp3Id || undefined,
          tp3Name: tp3InputName || undefined,
          tp3Tugas1: mergedEntry.tp3Tugas1,
          tp3Uh: mergedEntry.tp3Uh,
          tp4Id: tp4Id || undefined,
          tp4Name: tp4InputName || undefined,
          tp4Tugas1: mergedEntry.tp4Tugas1,
          tp4Uh: mergedEntry.tp4Uh,
          nilaiPts: mergedEntry.pts !== '' ? Number(mergedEntry.pts) : undefined,
          nilaiPas: mergedEntry.pas !== '' ? Number(mergedEntry.pas) : undefined,
          nilaiKokurikuler: mergedEntry.kokurikuler !== '' ? Number(mergedEntry.kokurikuler) : undefined
        });
      }
    });

    setGradeInputMap(updatedMap);

    let savedToServer = false;
    if (importBatchData.length > 0) {
      try {
        const res = await fetch('/api/merdeka-assessments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(importBatchData)
        });
        if (res.ok) {
          savedToServer = true;
          importedStudentIds.forEach(id => dirtyStudentsRef.current.delete(id));
          const remainingDirty = dirtyStudentsRef.current.size;
          setHasUnsavedGrades(remainingDirty > 0);
          setUnsavedCount(remainingDirty);
          try {
            if (remainingDirty === 0) {
              localStorage.removeItem(`draft_grades_subject_${lastGradingScopeRef.current}`);
            } else {
              localStorage.setItem(`draft_grades_subject_${lastGradingScopeRef.current}`, JSON.stringify(updatedMap));
            }
          } catch (e) {}
          fetchAssessments();
          onRefresh();
        }
      } catch (err) {
        console.warn('Gagal auto-save import nilai ke server:', err);
      }
    }

    if (!savedToServer) {
      importedStudentIds.forEach(id => dirtyStudentsRef.current.add(id));
      setHasUnsavedGrades(true);
      setUnsavedCount(dirtyStudentsRef.current.size);
      try {
        localStorage.setItem(`draft_grades_subject_${lastGradingScopeRef.current}`, JSON.stringify(updatedMap));
      } catch (e) {}
    }

    setIsApplyingExcelImport(false);
    setShowExcelModal(false);
    setExcelPasteContent('');
    setExcelParsedPreview([]);
    setFeedback({
      type: 'success',
      text: savedToServer
        ? `🎉 Berhasil mengimpor & menyimpan nilai untuk ${importCount} siswa (${replacedFieldCount} nilai baru/berubah diterapkan, ${preservedFieldCount} nilai lama tetap dipertahankan karena kosong di Excel).`
        : `🎉 Nilai import untuk ${importCount} siswa diterapkan ke tabel (${replacedFieldCount} diperbarui, ${preservedFieldCount} dipertahankan). Klik tombol Simpan untuk menyimpan ke database.`
    });
  };

  const toggleSelectGradeStudent = (studentId: string) => {
    setSelectedGradeStudentIds(prev =>
      prev.includes(studentId) ? prev.filter(id => id !== studentId) : [...prev, studentId]
    );
  };

  const toggleSelectAllGradeStudents = () => {
    const allIds = gradingClassStudents.map(s => s.id);
    if (allIds.length > 0 && selectedGradeStudentIds.length === allIds.length) {
      setSelectedGradeStudentIds([]);
    } else {
      setSelectedGradeStudentIds(allIds);
    }
  };

  const clearStudentGradesLocally = (studentIds: string[]) => {
    const idSet = new Set(studentIds);
    setGradeInputMap(prev => {
      const next = { ...prev };
      studentIds.forEach(id => {
        next[id] = {
          tp1Tugas1: '', tp1Uh: '',
          tp2Tugas1: '', tp2Uh: '',
          tp3Tugas1: '', tp3Uh: '',
          tp4Tugas1: '', tp4Uh: '',
          kokurikuler: '', pts: '', pas: ''
        };
        dirtyStudentsRef.current.delete(id);
      });
      try {
        if (dirtyStudentsRef.current.size === 0) {
          localStorage.removeItem(`draft_grades_subject_${lastGradingScopeRef.current}`);
        } else {
          localStorage.setItem(`draft_grades_subject_${lastGradingScopeRef.current}`, JSON.stringify(next));
        }
      } catch (e) {}
      return next;
    });
    setHasUnsavedGrades(dirtyStudentsRef.current.size > 0);
    setUnsavedCount(dirtyStudentsRef.current.size);
    setSelectedGradeStudentIds(prev => prev.filter(id => !idSet.has(id)));
  };

  const handleDeleteSingleStudentGrade = async (student: Student, matchedAss?: any) => {
    if (!window.confirm(`Hapus seluruh nilai penilaian untuk ${student.name} pada mapel ${selectedSubject} (${selectedSemesterGrading} ${selectedYearGrading})?`)) {
      return;
    }
    setIsDeletingGrades(true);
    try {
      if (matchedAss?.id) {
        const res = await fetch(`/api/merdeka-assessments/${encodeURIComponent(matchedAss.id)}`, {
          method: 'DELETE'
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          setFeedback({ type: 'error', text: errData.error || 'Gagal menghapus nilai dari database.' });
          return;
        }
      }
      clearStudentGradesLocally([student.id]);
      setFeedback({ type: 'success', text: `🗑️ Nilai penilaian ${student.name} (${selectedSubject}) berhasil dihapus.` });
      fetchAssessments();
      onRefresh();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Terjadi kesalahan saat menghapus nilai.' });
    } finally {
      setIsDeletingGrades(false);
    }
  };

  const handleDeleteSelectedStudentGrades = async () => {
    if (selectedGradeStudentIds.length === 0) return;
    if (!window.confirm(`Hapus data penilaian untuk ${selectedGradeStudentIds.length} siswa terpilih pada mapel ${selectedSubject} (${selectedSemesterGrading} ${selectedYearGrading})?\nData yang dihapus akan dihilangkan dari database.`)) {
      return;
    }

    setIsDeletingGrades(true);
    try {
      const savedIds = selectedGradeStudentIds
        .map(studentId => {
          const found = merdekaAssessments.find(a =>
            a.studentId === studentId &&
            isSameSubject(a.subject, selectedSubject) &&
            (a.semester || '').toLowerCase() === selectedSemesterGrading.toLowerCase() &&
            (a.academicYear || '').toLowerCase() === selectedYearGrading.toLowerCase()
          );
          return found?.id;
        })
        .filter((id): id is string => Boolean(id));

      if (savedIds.length > 0) {
        const res = await fetch('/api/merdeka-assessments/batch-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: savedIds })
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          setFeedback({ type: 'error', text: errData.error || 'Gagal menghapus nilai terpilih dari database.' });
          return;
        }
      }

      const deletedCount = selectedGradeStudentIds.length;
      clearStudentGradesLocally(selectedGradeStudentIds);
      setFeedback({ type: 'success', text: `🗑️ Berhasil menghapus nilai penilaian untuk ${deletedCount} siswa terpilih (${selectedSubject}).` });
      fetchAssessments();
      onRefresh();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Terjadi kesalahan saat menghapus nilai terpilih.' });
    } finally {
      setIsDeletingGrades(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setExcelParseError(null);
    try {
      const fileName = file.name.toLowerCase();
      let matrix: any[][] = [];

      if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array', cellDates: false, raw: false });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' }) as any[][];
      } else {
        const text = await file.text();
        setExcelPasteContent(text);
        const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
        const delimiter = lines[0]?.includes('\t') ? '\t' : (lines[0]?.includes(';') ? ';' : ',');
        matrix = lines.map(line => line.split(delimiter));
      }

      processSubjectExcelMatrix(matrix);
    } catch (err: any) {
      console.error("Error reading uploaded file:", err);
      setExcelParseError("Gagal membaca berkas Excel: " + (err.message || err));
    } finally {
      e.target.value = '';
    }
  };

  // Class students roster
  const classStudents = useMemo(() => {
    if (!selectedClass) return [];
    return students.filter(s => {
      const isMut = !!s.mutationDate || (s.class && (s.class.toLowerCase() === 'mutasi' || s.class.toLowerCase() === 'mutasi keluar'));
      const isLulus = s.class && (s.class.toLowerCase() === 'lulus' || s.class.toLowerCase() === 'lulusan');
      return !isMut && !isLulus && s.class && s.class.trim().toUpperCase() === selectedClass.trim().toUpperCase();
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [students, selectedClass]);

  // Pre-fill attendance statuses when selecting a class or changing date, getting default from wali kelas daily attendance
  useEffect(() => {
    if (classStudents.length > 0) {
      const initialMap: Record<string, { status: 'Hadir' | 'Sakit' | 'Izin' | 'Alpa' | 'Terlambat'; notes: string }> = {};
      const normDate = (selectedDate || '').substring(0, 10);
      classStudents.forEach(s => {
        const matchingLog = attendanceLogs.find(log => 
          (log.studentId === s.id || (s.nis && log.studentId === s.nis)) &&
          ((log.date || '').substring(0, 10) === normDate)
        );
        initialMap[s.id] = { 
          status: matchingLog ? matchingLog.status : 'Hadir', 
          notes: matchingLog && matchingLog.notes ? matchingLog.notes : ''
        };
      });
      setDailyStatusMap(initialMap);
    }
  }, [selectedClass, selectedDate, students, attendanceLogs, classStudents]);

  // Status statistics for selected daily map
  const currentDailyStats = useMemo(() => {
    const values = Object.values(dailyStatusMap) as Array<{ status: 'Hadir' | 'Sakit' | 'Izin' | 'Alpa' | 'Terlambat'; notes: string }>;
    return {
      total: classStudents.length,
      hadir: values.filter(v => v.status === 'Hadir').length,
      terlambat: values.filter(v => v.status === 'Terlambat').length,
      sakit: values.filter(v => v.status === 'Sakit').length,
      izin: values.filter(v => v.status === 'Izin').length,
      alpa: values.filter(v => v.status === 'Alpa').length,
    };
  }, [dailyStatusMap, classStudents]);

  // Handler to adjust status for a specific student
  const handleStatusChange = (studentId: string, status: 'Hadir' | 'Sakit' | 'Izin' | 'Alpa' | 'Terlambat') => {
    setDailyStatusMap(prev => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        status
      }
    }));
  };

  // Handler to adjust note for a specific student
  const handleNoteChange = (studentId: string, notes: string) => {
    setDailyStatusMap(prev => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        notes
      }
    }));
  };

  // Helper keyword shortcut "Hadirkan Semua"
  const markAllHadir = () => {
    setDailyStatusMap(prev => {
      const nextMap = { ...prev };
      classStudents.forEach(s => {
        nextMap[s.id] = { ...nextMap[s.id], status: 'Hadir' };
      });
      return nextMap;
    });
  };

  const handleSaveJournal = async () => {
    setFeedback(null);

    if (!selectedClass) {
      setFeedback({ type: 'error', text: 'Mohon pilih kelas bimbingan terlebih dahulu.' });
      return;
    }

    if (!topic.trim()) {
      setFeedback({ type: 'error', text: 'Materi KBM / Topik Pembelajaran harus diisi.' });
      return;
    }

    setIsSaving(true);

    try {
      // Build the list of student attendances
      const attendanceList: SubjectAttendanceEntry[] = classStudents.map(student => {
        const studentRecord = dailyStatusMap[student.id] || { status: 'Hadir', notes: '' };
        return {
          studentId: student.id,
          studentName: student.name,
          status: studentRecord.status,
          notes: studentRecord.notes
        };
      });

      const response = await fetch('/api/teaching-journals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teacherId: currentTeacher.id,
          teacherName: currentTeacher.name,
          teacherType: 'subject_teacher',
          subject: currentTeacher.subject,
          className: selectedClass,
          date: selectedDate,
          topic: topic.trim(),
          notes: notes.trim(),
          fase,
          semester,
          alokasiWaktu,
          jamKe,
          pertemuanKe,
          tujuanPembelajaran,
          pencapaianKktp,
          attendance: attendanceList
        })
      });

      if (response.ok) {
        setTopic('');
        setNotes('');
        setPertemuanKe('');
        setTujuanPembelajaran('');
        setFeedback({ type: 'success', text: 'Jurnal KBM & Absensi berhasil disinkronkan!' });
        setShowSuccessCheck(true);
        fetchJournals();
        onRefresh();
      } else {
        const errData = await response.json();
        setFeedback({ type: 'error', text: errData.error || 'Gagal menyimpan Jurnal Pembelajaran.' });
      }
    } catch (err) {
      console.error(err);
      setFeedback({ type: 'error', text: 'Gagal terhubung dengan server.' });
    } finally {
      setIsSaving(false);
    }
  };

  // Filter student rows in rendering
  const filteredStudents = useMemo(() => {
    if (!searchQuery.trim()) return classStudents;
    const q = searchQuery.toLowerCase();
    return classStudents.filter(s => 
      s.name.toLowerCase().includes(q) || 
      (s.nis && s.nis.includes(q))
    );
  }, [classStudents, searchQuery]);

  if (!currentTeacher) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-sm">
        <Loader2 className="w-8 h-8 text-indigo-600 animate-spin mb-3" />
        <h3 className="font-extrabold text-sm text-slate-800">Menyinkronkan Profil Guru Mapel...</h3>
        <p className="text-xs text-slate-500 mt-1 max-w-sm">Mohon tunggu sebentar, profil dan jadwal mengajar Anda sedang dimuat dari server.</p>
        <button
          onClick={onLogout}
          className="mt-4 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all"
        >
          Kembali ke Halaman Masuk
        </button>
      </div>
    );
  }

  return (
    <div id="subject-teacher-panel-container" className="flex flex-col gap-6 pb-24 md:pb-0">
      
      {/* Header Info Area */}
      <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4 text-left">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 rounded-full bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shadow-inner">
            <ClipboardCheck size={28} className="stroke-[2]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-slate-900 font-extrabold text-lg leading-tight tracking-tight">
                {currentTeacher.name}
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-100 text-indigo-800 text-[10px] font-extrabold uppercase">
                Guru Mapel
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-3">
              <span>Mata Pelajaran: <strong className="text-slate-700 font-bold">{currentTeacher.subject}</strong></span>
              <span className="w-1.5 h-1.5 rounded-full bg-slate-350 bg-slate-400" />
              <span>SMP Ma'arif NU Pandaan</span>
            </p>
          </div>
        </div>

        <button
          onClick={onLogout}
          className="px-4 py-2 bg-slate-50 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-250 border border-slate-200 rounded-xl text-xs font-extrabold text-slate-600 tracking-wider transition-all cursor-pointer flex items-center gap-1.5 shadow-sm"
        >
          <LogOut size={13} className="stroke-[2.5]" />
          <span>KELUAR</span>
        </button>
      </div>

      {/* Unduh Aplikasi Mobile Banner */}
      <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-left">
        <div className="flex items-center gap-3">
          <Smartphone size={20} className="text-indigo-600 shrink-0" />
          <div>
            <h4 className="text-xs font-extrabold text-slate-850 uppercase tracking-wide">Aplikasi Mobile Resmi SMP Ma'arif</h4>
            <p className="text-[10px] text-slate-500 leading-normal">Unduh aplikasi mobile resmi sekolah untuk mengakses sistem akademik & kesiswaan langsung dari smartphone Anda.</p>
          </div>
        </div>
        <div className="flex gap-2 items-center shrink-0">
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
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer select-none group ${
              schoolIdentity?.apkUrl 
                ? "bg-emerald-50 hover:bg-emerald-100 hover:border-emerald-300 text-emerald-800 border-emerald-250 shadow-3xs" 
                : "bg-slate-100 text-slate-400 border-slate-200 opacity-60"
            }`}
          >
            <Smartphone size={14} className={`${schoolIdentity?.apkUrl ? "text-emerald-500 drop-shadow-[0_0_4px_rgba(16,185,129,0.4)] group-hover:scale-110" : "text-emerald-300/60"} transition-transform stroke-[2.5]`} />
            <span>Android APK</span>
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
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer select-none group ${
              schoolIdentity?.iosUrl 
                ? "bg-sky-50 hover:bg-sky-100 hover:border-sky-300 text-sky-800 border-sky-250 shadow-3xs" 
                : "bg-slate-100 text-slate-400 border-slate-200 opacity-60"
            }`}
          >
            <Apple size={14} className={`${schoolIdentity?.iosUrl ? "text-sky-500 drop-shadow-[0_0_4px_rgba(14,165,233,0.4)] group-hover:scale-110" : "text-sky-300/60"} transition-transform stroke-[2.5]`} />
            <span>iOS Apple</span>
          </a>
        </div>
      </div>

      {/* Navigation Subtabs */}
      <div className="flex flex-wrap border-b border-slate-200 gap-1.5 px-1.5 bg-slate-50/50 p-1.5 rounded-2xl border w-full max-w-full select-none">
        <button
          onClick={() => { setActiveSubTab('create'); setFeedback(null); }}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider cursor-pointer transition-all flex items-center gap-2 ${
            activeSubTab === 'create'
              ? 'bg-white text-slate-900 border border-slate-150 shadow-xs font-black'
              : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
          }`}
        >
          <Save size={13} />
          <span>Isi Jurnal & Absensi</span>
        </button>
        <button
          onClick={() => { setActiveSubTab('jadwal'); setFeedback(null); }}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider cursor-pointer transition-all flex items-center gap-2 ${
            activeSubTab === 'jadwal'
              ? 'bg-indigo-600 text-white border border-indigo-600 shadow-sm font-black'
              : 'text-indigo-600 bg-indigo-50/60 hover:bg-indigo-100/60'
          }`}
        >
          <Calendar size={13} />
          <span>Jadwal Mengajar</span>
        </button>
        <button
          onClick={() => { setActiveSubTab('history'); setFeedback(null); }}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider cursor-pointer transition-all flex items-center gap-2 ${
            activeSubTab === 'history'
              ? 'bg-white text-slate-900 border border-slate-150 shadow-xs font-black'
              : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
          }`}
        >
          <History size={13} />
          <span>Riwayat Jurnal ({journals.length})</span>
        </button>
        <button
          onClick={() => { setActiveSubTab('notifications'); setFeedback(null); }}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider cursor-pointer transition-all flex items-center gap-2 ${
            activeSubTab === 'notifications'
              ? 'bg-white text-slate-900 border border-slate-150 shadow-xs font-black'
              : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
          }`}
        >
          <div className="relative">
            <Bell size={13} />
            {systemNotifications.length > 0 && (
              <span className="absolute -top-1.5 -right-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-rose-500 text-[8px] font-black text-white leading-none">
                {systemNotifications.length}
              </span>
            )}
          </div>
          <span>Notifikasi ({systemNotifications.length})</span>
        </button>
        <button
          onClick={() => { setActiveSubTab('penilaian'); setFeedback(null); }}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider cursor-pointer transition-all flex items-center gap-2 ${
            activeSubTab === 'penilaian'
              ? 'bg-indigo-600 text-white border border-indigo-600 shadow-sm font-black'
              : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
          }`}
        >
          <BookOpen size={13} />
          <span>Penilaian Merdeka</span>
        </button>
        <button
          onClick={() => { setActiveSubTab('ujian_online'); setFeedback(null); }}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider cursor-pointer transition-all flex items-center gap-2 ${
            activeSubTab === 'ujian_online'
              ? 'bg-[#185abd] text-white border border-[#185abd] shadow-sm font-black'
              : 'text-[#185abd] bg-blue-50/70 hover:bg-blue-100/70'
          }`}
        >
          <FileText size={13} />
          <span>Buat Soal Ujian (CBT)</span>
        </button>
        <button
          onClick={() => { setActiveSubTab('pkg'); setFeedback(null); }}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider cursor-pointer transition-all flex items-center gap-2 ${
            activeSubTab === 'pkg'
              ? 'bg-amber-600 text-white border border-amber-600 shadow-sm font-black'
              : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
          }`}
        >
          <ShieldCheck size={13} />
          <span>Kinerja (PKG)</span>
        </button>
        <button
          onClick={() => { setActiveSubTab('profile'); setFeedback(null); }}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider cursor-pointer transition-all flex items-center gap-2 ${
            activeSubTab === 'profile'
              ? 'bg-white text-slate-900 border border-slate-150 shadow-xs font-black'
              : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
          }`}
        >
          <User size={13} />
          <span>Profil</span>
        </button>
      </div>

      {feedback && (
        <div className={`p-4 border rounded-2xl text-xs font-semibold flex items-start gap-2 text-left shadow-xs ${
          feedback.type === 'success' 
            ? 'bg-emerald-50 text-emerald-800 border-emerald-100' 
            : 'bg-rose-50 text-rose-800 border-rose-100'
        }`}>
          {feedback.type === 'success' ? (
            <CheckCircle2 size={16} className="mt-0.5 text-emerald-600 flex-shrink-0" />
          ) : (
            <ErrorIcon size={16} className="mt-0.5 text-rose-600 flex-shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* View: Isi Jurnal & Absensi */}
      {activeSubTab === 'create' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          
          {/* Left Column: Journal form details */}
          <div className="lg:col-span-4 flex flex-col gap-6 text-left">
            <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-xs flex flex-col gap-4">
              <h3 className="font-extrabold text-slate-900 text-sm flex items-center justify-between border-b border-slate-100 pb-3">
                <span className="flex items-center gap-1.5">
                  <FileText size={16} className="text-indigo-600" />
                  <span>Jurnal Pembelajaran (KBM)</span>
                </span>
                {teacherSchedules.length > 0 && (
                  <span className="text-[10px] font-black text-indigo-700 bg-indigo-50 border border-indigo-150 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <Sparkles size={11} className="text-indigo-600" /> Waka Kurikulum
                  </span>
                )}
              </h3>

              {/* Sesi Jadwal dari Waka Kurikulum (jika tersedia) */}
              {teacherSchedules.length > 0 && (
                <div className="flex flex-col gap-1.5 bg-indigo-50/60 p-3 rounded-2xl border border-indigo-100">
                  <label className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                    <Calendar size={13} className="text-indigo-600" />
                    <span>Jadwal Mengajar (Waka Kurikulum)</span>
                  </label>
                  <select
                    value={selectedScheduleId}
                    onChange={(e) => handleScheduleSelect(e.target.value)}
                    className="px-3 py-2 border border-indigo-200 rounded-xl font-extrabold text-indigo-950 text-xs bg-white focus:outline-none focus:border-indigo-600 cursor-pointer shadow-2xs"
                  >
                    {teacherSchedules.map(s => (
                      <option key={s.id} value={s.id}>
                        [{s.day}] Kelas {s.className} - Jam {s.jamKe} ({s.subject})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* 1. KELAS */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-black text-slate-650 flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <span>Kelas</span>
                    <span className="text-red-500 font-bold">*</span>
                  </span>
                  <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <Sparkles size={10} /> Otomatis (Dapat Diubah)
                  </span>
                </label>
                <select
                  value={selectedClass}
                  onChange={(e) => setSelectedClass(e.target.value)}
                  className="px-3.5 py-2.5 border border-slate-200 bg-white text-slate-800 font-extrabold rounded-xl text-xs focus:outline-none focus:border-indigo-600 shadow-2xs cursor-pointer"
                >
                  {availableClasses.map(c => (
                    <option key={c} value={c}>Kelas {c}</option>
                  ))}
                  {!availableClasses.includes(selectedClass) && selectedClass && (
                    <option value={selectedClass}>Kelas {selectedClass}</option>
                  )}
                </select>
              </div>

              {/* Tanggal Pembelajaran */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-black text-slate-650 flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <span>Tanggal Pembelajaran</span>
                    <span className="text-red-500 font-bold">*</span>
                  </span>
                  <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <Sparkles size={10} /> Otomatis (Dapat Diubah)
                  </span>
                </label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="px-3.5 py-2.5 border border-slate-200 bg-white text-slate-800 font-extrabold rounded-xl text-xs focus:outline-none focus:border-indigo-600 shadow-2xs cursor-pointer"
                />
              </div>

              {/* Fase & Semester */}
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-black text-slate-650 flex items-center justify-between">
                    <span>Fase</span>
                    <span className="text-[9px] text-indigo-600 font-bold">Otomatis</span>
                  </label>
                  <select
                    value={fase}
                    onChange={(e) => setFase(e.target.value)}
                    className="px-3 py-2 border border-slate-200 bg-white text-slate-800 font-extrabold rounded-xl text-xs focus:outline-none focus:border-indigo-600 shadow-2xs cursor-pointer"
                  >
                    <option value="A">Fase A</option>
                    <option value="B">Fase B</option>
                    <option value="C">Fase C</option>
                    <option value="D">Fase D</option>
                    <option value="E">Fase E</option>
                    <option value="F">Fase F</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-black text-slate-650 flex items-center justify-between">
                    <span>Semester</span>
                    <span className="text-[9px] text-indigo-600 font-bold">Otomatis</span>
                  </label>
                  <select
                    value={semester}
                    onChange={(e) => setSemester(e.target.value)}
                    className="px-3 py-2 border border-slate-200 bg-white text-slate-800 font-extrabold rounded-xl text-xs focus:outline-none focus:border-indigo-600 shadow-2xs cursor-pointer"
                  >
                    <option value="1">Semester 1 (Ganjil)</option>
                    <option value="2">Semester 2 (Genap)</option>
                    <option value="Ganjil">Semester Ganjil</option>
                    <option value="Genap">Semester Genap</option>
                  </select>
                </div>
              </div>

              {/* 2. PERTEMUAN KE, 3. JAM KE, 4. ALOKASI JP */}
              <div className="grid grid-cols-3 gap-2">
                <div className="flex flex-col gap-1.5 col-span-1">
                  <label className="text-[10px] font-black text-slate-650 flex items-center justify-between">
                    <span>Pertemuan</span>
                    <span className="text-[9px] text-indigo-600 font-bold">Otomatis</span>
                  </label>
                  <input
                    type="text"
                    value={pertemuanKe}
                    onChange={(e) => setPertemuanKe(e.target.value)}
                    placeholder="1"
                    className="px-2.5 py-2 border border-slate-200 bg-white text-slate-800 font-black rounded-xl text-xs text-center focus:outline-none focus:border-indigo-600 shadow-2xs"
                  />
                </div>

                <div className="flex flex-col gap-1.5 col-span-1">
                  <label className="text-[10px] font-black text-slate-650 flex items-center justify-between">
                    <span>Jam Ke</span>
                    <span className="text-[9px] text-indigo-600 font-bold">Otomatis</span>
                  </label>
                  <input
                    type="text"
                    value={jamKe}
                    onChange={(e) => setJamKe(e.target.value)}
                    placeholder="Jam 1 - 2"
                    className="px-2.5 py-2 border border-slate-200 bg-white text-slate-800 font-black rounded-xl text-xs text-center focus:outline-none focus:border-indigo-600 shadow-2xs"
                  />
                </div>

                <div className="flex flex-col gap-1.5 col-span-1">
                  <label className="text-[10px] font-black text-slate-650 flex items-center justify-between">
                    <span>Alokasi</span>
                    <span className="text-[9px] text-indigo-600 font-bold">Otomatis</span>
                  </label>
                  <input
                    type="text"
                    value={alokasiWaktu}
                    onChange={(e) => setAlokasiWaktu(e.target.value)}
                    placeholder="2"
                    className="px-2.5 py-2 border border-slate-200 bg-white text-slate-800 font-black rounded-xl text-xs text-center focus:outline-none focus:border-indigo-600 shadow-2xs"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-black text-slate-650 flex items-center gap-1">
                  <span>Tujuan Pembelajaran</span>
                </label>
                <textarea
                  placeholder="Kemampuan minimal yang dicapai setelah pembelajaran..."
                  rows={2}
                  value={tujuanPembelajaran}
                  onChange={(e) => setTujuanPembelajaran(e.target.value)}
                  className="px-3.5 py-2.5 border border-slate-200 rounded-xl font-semibold text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-800 text-xs bg-white resize-none"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-black text-slate-650 flex items-center gap-1">
                  <span>Materi / Topik Pembelajaran</span>
                  <span className="text-red-500 font-bold">*</span>
                </label>
                <textarea
                  required
                  placeholder="Contoh: Operasi Aljabar, Persamaan Linier, Past Tense..."
                  rows={2}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="px-3.5 py-2.5 border border-slate-200 rounded-xl font-semibold text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-800 text-xs bg-white resize-none"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-black text-slate-650">Pencapaian KKTP</label>
                <input
                  type="text"
                  placeholder="misal: Tercapai, Belum Tercapai..."
                  value={pencapaianKktp}
                  onChange={(e) => setPencapaianKktp(e.target.value)}
                  className="px-3.5 py-2.5 border border-slate-200 rounded-xl font-bold text-slate-800 text-xs bg-white focus:outline-none focus:border-slate-800"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-black text-indigo-750 flex items-center gap-1 bg-indigo-50/50 p-2 border border-indigo-100 rounded-lg w-fit">
                  <span>Catatan Khusus KBM / Agenda (Terhubung ke Rekap Wali Kelas)</span>
                </label>
                <textarea
                  placeholder="Tulis hambatan, tugas, catatan khusus di kelas, atau materi tambahan hari ini yang akan otomatis sinkron ke asisten rekap wali kelas..."
                  rows={4}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="px-3.5 py-2.5 border border-slate-200 rounded-xl font-semibold text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-800 text-xs bg-white resize-none shadow-xs"
                />
              </div>

              <button
                onClick={handleSaveJournal}
                disabled={isSaving || classStudents.length === 0}
                className="w-full mt-2 py-3 bg-indigo-600 hover:bg-indigo-750 disabled:bg-slate-100 disabled:text-slate-400 disabled:border-slate-150 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer shadow-md shadow-indigo-100 border border-indigo-700 flex items-center justify-center gap-2 ml-0"
              >
                {isSaving ? (
                  <>
                    <Loader2 size={13} className="animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : (
                  <>
                    <Save size={13} />
                    <span>Simpan Jurnal & Absensi</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right Column: Attendance mapping of selected class roster */}
          <div className="lg:col-span-8 flex flex-col gap-4 text-left">
            <div className="bg-white border border-slate-200 rounded-3xl shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between flex-wrap gap-4">
                <div>
                  <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                    <Users size={16} className="text-emerald-500" />
                    Daftar Absensi Mapel Kelas {selectedClass}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Silakan input kehadiran pelajaran untuk {classStudents.length} siswa hari ini.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={markAllHadir}
                    disabled={classStudents.length === 0}
                    type="button"
                    className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-150 disabled:bg-slate-50 disabled:text-slate-400 text-emerald-800 font-extrabold text-[10px] uppercase tracking-wider rounded-lg transition-all cursor-pointer shadow-2xs flex items-center gap-1"
                  >
                    <Check size={12} className="stroke-[3px]" />
                    Set Hadir Semua
                  </button>
                </div>
              </div>

              {/* Attendance Quick Stats Panel */}
              <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/50 grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="bg-white border border-slate-150 rounded-xl p-2.5 flex flex-col items-center">
                  <span className="text-[9px] font-black text-slate-400 uppercase">Hadir</span>
                  <span className="text-sm font-black text-slate-800 mt-0.5">{currentDailyStats.hadir}</span>
                </div>
                <div className="bg-white border border-slate-150 rounded-xl p-2.5 flex flex-col items-center">
                  <span className="text-[9px] font-black text-slate-400 uppercase text-amber-550 text-amber-600">Terlambat</span>
                  <span className="text-sm font-black text-amber-650 mt-0.5">{currentDailyStats.terlambat}</span>
                </div>
                <div className="bg-white border border-slate-150 rounded-xl p-2.5 flex flex-col items-center">
                  <span className="text-[9px] font-black text-slate-400 uppercase text-sky-500">Sakit</span>
                  <span className="text-sm font-black text-sky-650 mt-0.5">{currentDailyStats.sakit}</span>
                </div>
                <div className="bg-white border border-slate-150 rounded-xl p-2.5 flex flex-col items-center">
                  <span className="text-[9px] font-black text-slate-400 uppercase text-indigo-550 text-indigo-600">Izin</span>
                  <span className="text-sm font-black text-indigo-650 mt-0.5">{currentDailyStats.izin}</span>
                </div>
                <div className="bg-white border border-slate-150 rounded-xl p-2.5 flex flex-col items-center col-span-2 sm:col-span-1">
                  <span className="text-[9px] font-black text-slate-400 uppercase text-rose-500">Alpa</span>
                  <span className="text-sm font-black text-rose-650 mt-0.5">{currentDailyStats.alpa}</span>
                </div>
              </div>

              {/* Student Search and Roster Table */}
              <div className="p-4 border-b border-slate-100 bg-white">
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Cari nama siswa atau NIS..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:border-slate-800 text-xs font-semibold text-slate-800"
                  />
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
                    <Search size={13} />
                  </div>
                </div>
              </div>

              {/* Desktop Roster Table View (hidden on mobile) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-150">
                  <thead className="bg-slate-50/50">
                    <tr className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                      <th className="px-5 py-3 text-left w-12">No</th>
                      <th className="px-5 py-3 text-left">Nama Siswa</th>
                      <th className="px-5 py-3 text-center">Status Presensi Pelajaran</th>
                      <th className="px-5 py-3 text-left">Keterangan Khusus / Catatan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white text-xs">
                    {filteredStudents.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-5 py-10 text-center text-slate-400 font-semibold font-sans">
                          {classStudents.length === 0 
                            ? 'Tidak ada data siswa untuk kelas ini.' 
                            : 'Tidak ada siswa yang cocok dengan pencarian.'
                          }
                        </td>
                      </tr>
                    ) : (
                      filteredStudents.map((student, idx) => {
                        const studentRecord = dailyStatusMap[student.id] || { status: 'Hadir', notes: '' };
                        return (
                          <tr key={student.id} className="hover:bg-slate-50/40 transition-all">
                            <td className="px-5 py-3.5 font-bold text-slate-400 font-sans">{idx + 1}</td>
                            <td className="px-5 py-3.5">
                              <div className="flex flex-col">
                                <span className="font-extrabold text-slate-900 leading-tight">{student.name}</span>
                                <span className="text-[10px] font-sans font-bold text-slate-450 text-slate-400 mt-1">NIS: {student.nis}</span>
                              </div>
                            </td>
                            <td className="px-5 py-3.5 text-center">
                              <div className="flex items-center justify-center gap-1 bg-slate-50 border border-slate-150 p-1 rounded-xl w-fit mx-auto self-center">
                                {(['Hadir', 'Terlambat', 'Sakit', 'Izin', 'Alpa'] as const).map(status => {
                                  let bgClass = 'hover:bg-white text-slate-600';
                                  if (studentRecord.status === status) {
                                    if (status === 'Hadir') bgClass = 'bg-emerald-600 text-white shadow-xs';
                                    else if (status === 'Terlambat') bgClass = 'bg-amber-500 text-white shadow-xs';
                                    else if (status === 'Sakit') bgClass = 'bg-sky-500 text-white shadow-xs';
                                    else if (status === 'Izin') bgClass = 'bg-indigo-600 text-white shadow-xs';
                                    else if (status === 'Alpa') bgClass = 'bg-rose-500 text-white shadow-xs';
                                  }
                                  return (
                                    <button
                                      key={status}
                                      onClick={() => handleStatusChange(student.id, status)}
                                      type="button"
                                      className={`px-2 py-1.5 rounded-lg text-[9.5px] font-black uppercase tracking-wider transition-all cursor-pointer ${bgClass}`}
                                    >
                                      {status === 'Alpa' ? 'Alpa' : status}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                            <td className="px-5 py-3.5">
                              <input
                                type="text"
                                placeholder={
                                  studentRecord.status === 'Sakit' ? 'Sakit apa (cth: Demam)...' :
                                  studentRecord.status === 'Izin' ? 'Izin apa (cth: Acara keluarga)...' :
                                  studentRecord.status === 'Terlambat' ? 'Cth: Terlambat 15 menit...' :
                                  'Catatan kecil (opsional)...'
                                }
                                value={studentRecord.notes}
                                onChange={(e) => handleNoteChange(student.id, e.target.value)}
                                className="w-full px-2.5 py-1.5 border border-slate-200 focus:outline-none focus:border-slate-800 rounded-lg font-medium text-[11px] text-slate-700 placeholder-slate-400"
                              />
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Touch-Friendly Card List View (hidden on desktop) */}
              <div className="block md:hidden flex flex-col gap-3 p-3 bg-slate-50/50">
                {filteredStudents.length === 0 ? (
                  <div className="py-12 text-center text-slate-400 font-bold font-sans text-xs bg-white border border-slate-200 rounded-2xl">
                    {classStudents.length === 0 
                      ? 'Tidak ada data siswa untuk kelas ini.' 
                      : 'Tidak ada siswa yang cocok dengan pencarian.'
                    }
                  </div>
                ) : (
                  filteredStudents.map((student, idx) => {
                    const studentRecord = dailyStatusMap[student.id] || { status: 'Hadir', notes: '' };
                    
                    // Dynamic color badge helper for active status text on mobile card
                    const statusPillColors = {
                      'Hadir': 'bg-emerald-50 text-emerald-700 border-emerald-200',
                      'Terlambat': 'bg-amber-50 text-amber-700 border-amber-200',
                      'Sakit': 'bg-sky-50 text-sky-700 border-sky-200',
                      'Izin': 'bg-indigo-50 text-indigo-700 border-indigo-200',
                      'Alpa': 'bg-rose-50 text-rose-700 border-rose-200'
                    };

                    return (
                      <div key={`mob-subject-att-${student.id}`} className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-3xs flex flex-col gap-3.5 relative">
                        {/* Card Header */}
                        <div className="flex justify-between items-start gap-2">
                          <div className="flex flex-col text-left">
                            <span className="font-extrabold text-slate-900 text-[13px] leading-tight">{student.name}</span>
                            <span className="text-[10px] text-slate-400 font-semibold font-mono mt-0.5">NIS: {student.nis}</span>
                          </div>
                          <span className="font-extrabold text-[9px] text-slate-400 font-mono bg-slate-50 border border-slate-150 rounded px-1.5 py-0.5">
                            #{idx + 1}
                          </span>
                        </div>

                        {/* Attendance Buttons selection on Mobile */}
                        <div className="flex flex-col gap-1.5 text-left">
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Status Presensi:</span>
                            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${statusPillColors[studentRecord.status]}`}>
                              {studentRecord.status}
                            </span>
                          </div>
                          
                          <div className="grid grid-cols-5 gap-1 bg-slate-50 p-1 border border-slate-200 rounded-lg">
                            {(['Hadir', 'Terlambat', 'Sakit', 'Izin', 'Alpa'] as const).map(status => {
                              let bgClass = 'bg-white text-slate-600 hover:bg-slate-100 border-slate-200 font-bold';
                              if (studentRecord.status === status) {
                                if (status === 'Hadir') bgClass = 'bg-emerald-600 text-white border-emerald-600 shadow-xs';
                                else if (status === 'Terlambat') bgClass = 'bg-amber-500 text-white border-amber-500 shadow-xs';
                                else if (status === 'Sakit') bgClass = 'bg-sky-500 text-white border-sky-500 shadow-xs';
                                else if (status === 'Izin') bgClass = 'bg-indigo-600 text-white border-indigo-600 shadow-xs';
                                else if (status === 'Alpa') bgClass = 'bg-rose-500 text-white border-rose-500 shadow-xs';
                              }
                              const shortLabel = status === 'Hadir' ? 'H' : status === 'Terlambat' ? 'T' : status === 'Sakit' ? 'S' : status === 'Izin' ? 'I' : 'A';
                              return (
                                <button
                                  key={status}
                                  translate="no"
                                  onClick={() => handleStatusChange(student.id, status)}
                                  type="button"
                                  className={`notranslate py-2 px-0.5 border text-xs font-black uppercase tracking-wider rounded-md text-center cursor-pointer transition-all ${bgClass}`}
                                  title={status}
                                >
                                  {shortLabel}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Notes input on Mobile */}
                        <div className="flex flex-col gap-1.5 text-left">
                          <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Catatan Jam Mapel:</span>
                          <input
                            type="text"
                            placeholder={
                              studentRecord.status === 'Sakit' ? 'Sakit apa (cth: Demam)...' :
                              studentRecord.status === 'Izin' ? 'Izin apa (cth: Acara keluarga)...' :
                              studentRecord.status === 'Terlambat' ? 'Cth: Terlambat 15 menit...' :
                              'Catatan kecil (opsional)...'
                            }
                            value={studentRecord.notes}
                            onChange={(e) => handleNoteChange(student.id, e.target.value)}
                            className="w-full px-3 py-2 border border-slate-200 focus:outline-none focus:border-slate-800 rounded-lg text-xs font-semibold text-slate-700 bg-white placeholder:text-slate-300"
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* View: Buat Soal Ujian Online (CBT) */}
      {activeSubTab === 'ujian_online' && (
        <div className="w-full min-w-0 text-left">
          <OnlineExamWordEditor
            creatorId={currentTeacher.id}
            creatorName={currentTeacher.name}
            creatorRole="Guru Mapel"
            curriculumSubjects={[]}
            allowedSubjectNames={allowedSubjects}
            defaultClassName={selectedClass || allowedClasses[0]}
            availableClasses={allowedClasses}
            onRefreshData={() => {
              fetchAssessments();
              if (onRefresh) onRefresh();
            }}
          />
        </div>
      )}

      {activeSubTab === 'jadwal' && (
        <div className="w-full text-left">
          <ScheduleView
            role="subject_teacher"
            userTeacherId={currentTeacher.id}
            userTeacherName={currentTeacher.name}
            schedules={classSchedules}
            onRefreshSchedule={onRefresh}
            availableClasses={Array.from(new Set(students.map(s => s.class))).filter(Boolean).sort()}
            subjectTeachers={subjectTeachers}
            homerooms={homerooms}
            academicYear={schoolIdentity?.activeAcademicYear || '2026/2027'}
          />
        </div>
      )}

      {/* View: Riwayat Jurnal */}
      {activeSubTab === 'history' && (
        <div className="bg-white border border-slate-200 rounded-3xl shadow-sm text-left overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between flex-wrap gap-4">
            <div>
              <h3 className="font-extrabold text-slate-900 text-sm">Riwayat Jurnal KBM & Presensi Mapel</h3>
              <p className="text-xs text-slate-500 mt-1">Daftar jurnal pembelajaran yang pernah diisi oleh Bapak/Ibu guru.</p>
            </div>
          </div>

          {!loadingJournals && journals.length > 0 && (
            <div className="p-5 border-b border-slate-100 bg-slate-50/20 flex flex-col md:flex-row gap-4 items-end justify-between select-none">
              <div className="flex gap-4 flex-wrap w-full md:w-auto">
                <div className="flex flex-col gap-1.5 min-w-[140px]">
                  <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Tanggal Mulai</span>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="px-3 py-1.5 border border-slate-200 rounded-xl font-bold text-slate-800 text-xs bg-white focus:outline-none focus:border-slate-800"
                  />
                </div>

                <div className="flex flex-col gap-1.5 min-w-[140px]">
                  <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Tanggal Selesai</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="px-3 py-1.5 border border-slate-200 rounded-xl font-bold text-slate-800 text-xs bg-white focus:outline-none focus:border-slate-800"
                  />
                </div>

                {(startDate || endDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate('');
                      setEndDate('');
                    }}
                    className="px-3.5 py-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-100 text-rose-600 font-extrabold rounded-xl text-xs uppercase cursor-pointer transition-all self-end"
                  >
                    Reset Filter
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  if (filteredJournals.length === 0) {
                    alert("Tidak ada jurnal pembelajaran dalam rentang waktu yang dipilih untuk dicetak.");
                    return;
                  }
                  setShowCollectivePrintModal(true);
                }}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shadow-sm self-start md:self-end"
              >
                <Printer size={13} />
                <span>Cetak Jurnal Kolektif ({filteredJournals.length})</span>
              </button>
            </div>
          )}

          {loadingJournals ? (
            <div className="py-20 flex flex-col items-center justify-center text-slate-450 text-slate-400">
              <Loader2 className="animate-spin text-slate-500 mb-2" size={24} />
              <span className="text-xs font-semibold">Memuat riwayat jurnal...</span>
            </div>
          ) : journals.length === 0 ? (
            <div className="py-20 text-center text-slate-400 font-semibold text-xs">
              Belum ada riwayat pengisian Jurnal Pembelajaran untuk mata pelajaran ini.
            </div>
          ) : filteredJournals.length === 0 ? (
            <div className="py-20 text-center text-slate-400 font-semibold text-xs">
              Tidak ada jurnal pembelajaran yang cocok dalam rentang waktu yang dipilih.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {[...filteredJournals].reverse().map((journal) => {
                const attList = Array.isArray(journal.attendance) 
                  ? journal.attendance 
                  : Array.isArray((journal as any).attendanceData) 
                    ? (journal as any).attendanceData 
                    : [];
                const totalSiswa = attList.length;
                const hadirCount = attList.filter((a: any) => a.status === 'Hadir').length;
                const terlambatCount = attList.filter((a: any) => a.status === 'Terlambat').length;
                const sakitCount = attList.filter((a: any) => a.status === 'Sakit').length;
                const izinCount = attList.filter((a: any) => a.status === 'Izin').length;
                const alpaCount = attList.filter((a: any) => a.status === 'Alpa').length;

                const formattedDate = (() => {
                  if (!journal.date) return '-';
                  try {
                    const d = new Date(journal.date);
                    return isNaN(d.getTime()) ? journal.date : d.toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' });
                  } catch {
                    return journal.date;
                  }
                })();

                return (
                  <div key={journal.id} className="p-5 hover:bg-slate-50/40 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex flex-col gap-3 max-w-2xl">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-120 font-black text-[10px] text-indigo-700 uppercase tracking-wider">
                          Mata Pelajaran {journal.subject}
                        </span>
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-100 font-black text-[10px] text-emerald-800 uppercase tracking-widest font-sans">
                          {journal.className}
                        </span>
                        <span className="text-xs text-slate-400 font-semibold flex items-center gap-1 font-sans">
                          <Calendar size={12} />
                          {formattedDate}
                        </span>
                      </div>

                      <div className="flex flex-col gap-1">
                        <h4 className="font-extrabold text-slate-950 text-sm">
                          {journal.topic}
                        </h4>
                        {journal.notes && (
                          <p className="text-slate-500 text-[11px] leading-relaxed italic bg-slate-50 border border-slate-100 rounded-xl p-2.5 mt-1.5">
                            " {journal.notes} "
                          </p>
                        )}
                      </div>

                      {/* Attendances mini bar stats */}
                      <div className="flex gap-4 items-center flex-wrap pt-0.5 text-[10.5px] font-bold text-slate-500">
                        <span className="flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-emerald-500" />
                          Hadir: <strong className="text-slate-800 font-extrabold">{hadirCount}</strong>
                        </span>
                        <span className="flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-amber-500" />
                          Terlambat: <strong className="text-slate-800 font-extrabold">{terlambatCount}</strong>
                        </span>
                        <span className="flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-sky-500" />
                          Sakit: <strong className="text-slate-800 font-extrabold">{sakitCount}</strong>
                        </span>
                        <span className="flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-indigo-550 bg-indigo-600" />
                          Izin: <strong className="text-slate-800 font-extrabold">{izinCount}</strong>
                        </span>
                        <span className="flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-rose-500" />
                          Alpa: <strong className="text-rose-600 font-extrabold">{alpaCount}</strong>
                        </span>
                        <span className="text-[10px] uppercase font-black text-slate-400 border-l border-slate-250 pl-2">
                          Total: {totalSiswa} Siswa
                        </span>
                      </div>

                      {/* Display of non-present student names */}
                      {(() => {
                        const nonPresent = attList.filter((a: any) => a.status !== 'Hadir' && a.status !== 'Terlambat');
                        if (nonPresent.length > 0) {
                          return (
                            <div className="mt-2 text-xs text-slate-700 leading-relaxed bg-rose-50/20 border border-slate-150 rounded-xl p-2.5 max-w-xl">
                              <span className="font-extrabold text-slate-800 text-[10px] uppercase tracking-wider block mb-1">Daftar Siswa Tidak Hadir:</span>
                              <div className="flex flex-wrap gap-1.5">
                                {nonPresent.map((a: any, i: number) => (
                                  <span key={i} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${
                                    a.status === 'Sakit' ? 'bg-amber-50 text-amber-850 border-amber-100' :
                                    a.status === 'Izin' ? 'bg-sky-50 text-sky-850 border-sky-100' :
                                    'bg-rose-50 text-rose-850 border-rose-100'
                                  }`}>
                                    {a.studentName} ({a.status}{a.notes ? `: ${a.notes}` : ''})
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        } else {
                          return (
                            <div className="mt-2 text-[10.5px] font-extrabold text-emerald-700 bg-emerald-50/40 border border-emerald-100 rounded-lg p-1.5 w-fit px-2.5">
                              ✓ Nihil (Semua siswa hadir)
                            </div>
                          );
                        }
                      })()}
                    </div>

                    <div className="flex gap-2 flex-wrap h-fit self-start md:self-center pr-1 select-none">
                      <button
                        onClick={() => setHistoryDetailJournal(journal)}
                        className="px-3.5 py-2 bg-slate-100 hover:bg-slate-205 border border-slate-202 text-slate-700 font-black text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer flex items-center gap-1 shadow-xs"
                      >
                        <span>Rincian</span>
                        <ChevronRight size={13} strokeWidth={2.5} />
                      </button>
                      <button
                        onClick={() => handleOpenEditModal(journal)}
                        className="px-3 py-2 bg-amber-55 hover:bg-amber-100 border border-amber-202 text-amber-800 font-black text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer flex items-center gap-1 shadow-xs"
                      >
                        <Edit size={13} className="text-amber-600" />
                        <span>Edit</span>
                      </button>
                      <button
                        onClick={() => handleDeleteJournalSubject(journal.id)}
                        className="p-2 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 rounded-xl transition-all flex items-center shadow-xs cursor-pointer"
                        title="Hapus Jurnal"
                      >
                        <Trash2 size={13} />
                      </button>
                      <button
                        onClick={() => setSelectedJournalToPrint(journal)}
                        className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 border border-indigo-120 text-indigo-700 font-black text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shadow-xs"
                        title="Cetak Jurnal (PDF)"
                      >
                        <Printer size={13} />
                        <span>Cetak</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* View: Notifikasi dan Pengumuman Sekolah */}
      {activeSubTab === 'notifications' && (
        <div className="bg-white border border-slate-200 rounded-3xl shadow-sm text-left overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between flex-wrap gap-4 select-none">
            <div>
              <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                <Bell size={16} className="text-indigo-600 animate-bounce" />
                Pemberitahuan & Pengumuman Sekolah
              </h3>
              <p className="text-xs text-slate-500 mt-1">Daftar pemberitahuan, edaran, dan pengumuman resmi dari pihak sekolah.</p>
            </div>
            
            <div className="relative w-full max-w-xs">
              <input
                type="text"
                placeholder="Cari pengumuman..."
                value={notifSearch}
                onChange={(e) => setNotifSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-xl focus:outline-none focus:border-indigo-600 text-xs font-semibold text-slate-800 bg-white"
              />
              <div className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400">
                <Search size={13} />
              </div>
            </div>
          </div>

          {/* Category Filter Bar */}
          <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2 overflow-x-auto scrollbar-none select-none">
            {(() => {
              const counts = getCategoryCounts(systemNotifications, notifSearch);
              return CATEGORY_TABS.map((tab) => {
                const count = counts[tab.id] || 0;
                const isActive = activeNotifCategory === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveNotifCategory(tab.id)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                      isActive ? tab.activeClass : tab.inactiveClass
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.2 text-[10px] rounded-full font-black ${
                        isActive ? 'bg-white/20 text-white' : tab.badgeBg
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              });
            })()}
          </div>

          {loadingNotifications ? (
            <div className="py-20 flex flex-col items-center justify-center text-slate-400 font-semibold font-sans">
              <Loader2 className="animate-spin text-slate-500 mb-2" size={24} />
              <span className="text-xs">Memuat pengumuman...</span>
            </div>
          ) : systemNotifications.length === 0 ? (
            <div className="py-20 text-center text-slate-400 font-semibold text-xs flex flex-col items-center justify-center gap-2">
              <Bell size={24} className="text-slate-300 stroke-[1.5]" />
              <span>Belum ada pengumuman atau notifikasi resmi saat ini.</span>
            </div>
          ) : (
            (() => {
              const filtered = filterNotificationsByCategory(systemNotifications, activeNotifCategory, notifSearch);

              if (filtered.length === 0) {
                return (
                  <div className="py-20 text-center text-slate-400 font-semibold text-xs flex flex-col items-center justify-center gap-2">
                    <Bell size={24} className="text-slate-300 stroke-[1.5]" />
                    <span>Tidak ada pengumuman yang sesuai dengan kategori atau pencarian Anda.</span>
                  </div>
                );
              }
              return (
                <div className="divide-y divide-slate-150 bg-white leading-relaxed">
                  {filtered.map((notif) => {
                    const category = getNotificationCategory(notif);
                    let badgeClass = 'bg-slate-100 text-slate-700 border-slate-200';
                    let labelText = 'Admin & Pengumuman';

                    if (category === 'kbm') {
                      badgeClass = 'bg-sky-100 text-sky-800 border-sky-200';
                      labelText = 'KBM & Akademik';
                    } else if (category === 'pembayaran') {
                      badgeClass = 'bg-emerald-100 text-emerald-800 border-emerald-200';
                      labelText = 'Pembayaran & Keuangan';
                    } else if (category === 'bk') {
                      badgeClass = 'bg-purple-100 text-purple-800 border-purple-200';
                      labelText = 'BK & Konseling';
                    }

                    return (
                      <div key={notif.id} className="p-5 hover:bg-slate-50/50 transition-all flex gap-4">
                        <div className="h-10 w-10 shrink-0 rounded-xl bg-slate-50 border border-slate-150 flex items-center justify-center text-slate-500 shadow-inner">
                          <Bell size={18} className="text-indigo-600" />
                        </div>
                        <div className="flex-grow">
                          <div className="flex items-center gap-2 flex-wrap mb-1.5 select-none">
                            <span className={`px-2 py-0.5 rounded-md border text-[9px] font-black uppercase tracking-wider ${badgeClass}`}>
                              {labelText}
                            </span>
                            <span className="text-[10px] text-slate-400 font-semibold font-mono">
                              {new Date(notif.createdAt).toLocaleDateString('id-ID', { hour: 'numeric', minute: 'numeric', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                            </span>
                          </div>
                          <h4 className="font-extrabold text-slate-900 text-xs text-left">
                            {notif.title}
                          </h4>
                          <p className="text-slate-600 text-[11px] leading-relaxed mt-1 font-medium whitespace-pre-line text-left">
                            {notif.message}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()
          )}
        </div>
      )}

      {/* View: Evaluasi Kinerja (PKG) */}
      {activeSubTab === 'pkg' && (
        <div className="flex flex-col gap-6 text-left animate-fade-in mb-12">
          {/* Header Card */}
          <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-amber-500 to-indigo-600" />
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-4 border-b border-slate-100">
              <div>
                <span className="text-[10px] font-black uppercase text-amber-600 tracking-wider">Laporan Hasil Kinerja</span>
                <h2 className="font-extrabold text-lg text-slate-900 mt-1 flex items-center gap-2">
                  🎖️ Penilaian Kinerja Guru (PKG) Saya
                </h2>
                <p className="text-slate-500 text-[11px] mt-0.5">
                  Hasil evaluasi dan penilaian kuantitatif kompetensi pendidik terintegrasi yang dirilis secara resmi oleh Kepala Sekolah.
                </p>
              </div>
            </div>

            {loadingEvaluations ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-slate-400">
                <Loader2 className="animate-spin text-indigo-600" size={32} />
                <span className="text-xs font-bold font-sans">Menjaring data penilaian resmi...</span>
              </div>
            ) : evaluations.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center text-center p-6 border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/50 mt-6 gap-3">
                <span className="text-4xl text-slate-300">📭</span>
                <div>
                  <h4 className="font-bold text-slate-800 text-sm">Belum Ada Penilaian PKG</h4>
                  <p className="text-slate-500 text-xs mt-1 max-w-md">
                    Kepala Sekolah belum menerbitkan atau mensinkronkan penilaian kinerja (PKG) berkala untuk akun pendidik Anda.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-6 mt-6">
                {evaluations.map((ev) => {
                  const avgScore = Math.round((Number(ev.pedagogicScore) + Number(ev.professionalScore) + Number(ev.personalScore) + Number(ev.socialScore)) / 4);
                  return (
                    <div key={ev.id} className="bg-slate-50 border border-slate-200 rounded-2xl p-6 flex flex-col gap-6 hover:shadow-md transition-all">
                      {/* Top Header of evaluation */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
                        <div>
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-extrabold text-[9px] uppercase tracking-wider">
                            TA: {ev.academicYear}
                          </span>
                          <h3 className="font-extrabold text-sm text-slate-900 mt-1.5">
                            Lembar PKG - {ev.teacherName}
                          </h3>
                          <span className="block text-[10px] text-slate-500 mt-0.5">
                            Penilai: {schoolIdentity?.principal || ev.evaluatorName} (Kepala Sekolah) &bull; Synchronized: {ev.date}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handlePrintPkg(ev)}
                          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer w-fit"
                        >
                          <Printer size={13} />
                          Cetak Laporan Resmi
                        </button>
                      </div>

                      {/* Score metrics grid */}
                      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                        <div className="bg-white border border-slate-200 p-4 rounded-xl text-center flex flex-col justify-center shadow-xs">
                          <span className="text-[10px] font-extrabold uppercase text-slate-400 tracking-wider">Pedagogik</span>
                          <span className="text-2xl font-black text-indigo-600 mt-1 font-mono">{ev.pedagogicScore}</span>
                          <span className="text-[9px] text-slate-500 mt-1">KKM: 80</span>
                        </div>
                        <div className="bg-white border border-slate-200 p-4 rounded-xl text-center flex flex-col justify-center shadow-xs">
                          <span className="text-[10px] font-extrabold uppercase text-slate-400 tracking-wider">Profesional</span>
                          <span className="text-2xl font-black text-indigo-600 mt-1 font-mono">{ev.professionalScore}</span>
                          <span className="text-[9px] text-slate-500 mt-1">KKM: 80</span>
                        </div>
                        <div className="bg-white border border-slate-200 p-4 rounded-xl text-center flex flex-col justify-center shadow-xs">
                          <span className="text-[10px] font-extrabold uppercase text-slate-400 tracking-wider">Kepribadian</span>
                          <span className="text-2xl font-black text-indigo-600 mt-1 font-mono">{ev.personalScore}</span>
                          <span className="text-[9px] text-slate-500 mt-1">KKM: 80</span>
                        </div>
                        <div className="bg-white border border-slate-200 p-4 rounded-xl text-center flex flex-col justify-center shadow-xs">
                          <span className="text-[10px] font-extrabold uppercase text-slate-400 tracking-wider">Sosial</span>
                          <span className="text-2xl font-black text-indigo-600 mt-1 font-mono">{ev.socialScore}</span>
                          <span className="text-[9px] text-slate-500 mt-1">KKM: 80</span>
                        </div>
                        <div className="col-span-2 md:col-span-1 bg-amber-500/10 border-2 border-amber-500/20 p-4 rounded-xl text-center flex flex-col justify-center shadow-xs">
                          <span className="text-[10px] font-extrabold uppercase text-amber-700 tracking-wider">Rata-Rata</span>
                          <span className="text-2xl font-black text-emerald-700 mt-1 font-mono">{avgScore}</span>
                          <span className="text-[9px] text-emerald-700 font-extrabold mt-1">
                            {avgScore >= 85 ? 'AMAT BAIK' : 'BAIK'}
                          </span>
                        </div>
                      </div>

                      {/* Notes / Recommendations area */}
                      {ev.notes && (
                        <div className="bg-white border border-slate-200 p-4 rounded-xl text-left">
                          <span className="block text-[10px] font-extrabold text-slate-400 uppercase tracking-wider mb-2">
                            Catatan Khusus &amp; Rekomendasi Kepala Sekolah
                          </span>
                          <p className="text-xs text-slate-700 font-bold italic leading-relaxed font-sans">
                            "{ev.notes}"
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* View: Profil Guru Mapel */}
      {activeSubTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start text-left">
          {/* Left Column: Teacher Identity Info */}
          <div className="lg:col-span-4 flex flex-col gap-6 w-full">
            <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm flex flex-col items-center text-center relative overflow-hidden">
              <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-blue-500 via-indigo-500 to-indigo-600" />
              
              <div className="h-20 w-20 rounded-full bg-gradient-to-br from-indigo-500 to-indigo-700 text-white flex items-center justify-center font-black text-2xl shadow-lg border-2 border-white mb-4 shadow-indigo-100 select-none">
                {currentTeacher.name.split(' ').map((n, i) => i < 2 ? n[0] : '').join('').toUpperCase()}
              </div>

              <h3 className="font-black text-slate-900 text-base subpixel-antialiased tracking-tight">
                {currentTeacher.name}
              </h3>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-100 text-indigo-800 text-[10px] font-black uppercase mt-1 select-none">
                Guru Mata Pelajaran
              </span>

              <p className="text-slate-400 text-xs font-semibold mt-1 font-sans">
                {schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}
              </p>

              <div className="w-full border-t border-slate-100 my-4 pt-4 flex flex-col gap-2.5 text-xs text-slate-600">
                <div className="flex justify-between items-center bg-slate-50/50 p-2.5 rounded-xl border border-slate-100">
                  <span className="text-slate-400 font-bold">Mata Pelajaran</span>
                  <span className="font-black text-slate-900">{currentTeacher.subject}</span>
                </div>
                <div className="flex justify-between items-center bg-slate-50/50 p-2.5 rounded-xl border border-slate-100">
                  <span className="text-slate-400 font-bold">Username Akun</span>
                  <span className="font-black text-slate-900">{currentTeacher.username}</span>
                </div>
                <div className="flex justify-between items-center bg-slate-50/50 p-2.5 rounded-xl border border-slate-100">
                  <span className="text-slate-400 font-bold">Total Rekap KBM</span>
                  <span className="font-black text-slate-900 text-indigo-650">{journals.length} Kali</span>
                </div>
              </div>

              {currentTeacher.skUrl && (
                <a
                  href={currentTeacher.skUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full mb-3 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all flex items-center justify-center gap-2 shadow-xs"
                >
                  <Download size={13} />
                  <span>Unduh SK Penugasan 📋</span>
                </a>
              )}

              <button
                type="button"
                onClick={onLogout}
                className="w-full mt-2 py-2.5 bg-rose-50 hover:bg-rose-105 hover:bg-rose-50 text-rose-700 font-bold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 border border-rose-100 select-none"
              >
                <LogOut size={13} className="stroke-[2.5]" />
                <span>Keluar Sesi Guru</span>
              </button>
            </div>
          </div>

          {/* Right Column: Detailed School Identity & Stat details */}
          <div className="lg:col-span-8 flex flex-col gap-6 w-full">
            <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs flex flex-col gap-5">
              <h3 className="font-extrabold text-slate-950 text-sm border-b border-slate-100 pb-3 flex items-center gap-2 select-none">
                <ShieldCheck size={16} className="text-indigo-600 animate-pulse" />
                <span>Data Verifikasi Sekolah & Lembaga</span>
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-sans">
                <div className="flex flex-col gap-1 bg-slate-50/50 p-3 rounded-xl border border-slate-100">
                  <span className="text-[10px] font-black text-slate-400 uppercase">Nama Institusi</span>
                  <span className="font-extrabold text-slate-800">{schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}</span>
                </div>

                <div className="flex flex-col gap-1 bg-slate-50/50 p-3 rounded-xl border border-slate-100">
                  <span className="text-[10px] font-black text-slate-400 uppercase">Kepala Sekolah</span>
                  <span className="font-extrabold text-slate-800">{schoolIdentity?.principal || "H. Achmad Fauzi, M.Pd"}</span>
                </div>

                <div className="flex flex-col gap-1 bg-slate-50/50 p-3 rounded-xl border border-slate-100">
                  <span className="text-[10px] font-black text-slate-400 uppercase">Akreditasi Sekolah</span>
                  <span className="font-extrabold text-slate-800">{schoolIdentity?.accreditation || "Terakreditasi A"}</span>
                </div>

                <div className="flex flex-col gap-1 bg-slate-50/50 p-3 rounded-xl border border-slate-100">
                  <span className="text-[10px] font-black text-slate-400 uppercase">Alamat Lengkap</span>
                  <span className="font-extrabold text-slate-800">{schoolIdentity?.address || "Pasuruan, Jawa Timur"}</span>
                </div>
              </div>

              <div className="mt-2 bg-indigo-50/30 border border-indigo-100/50 rounded-2xl p-4 flex gap-4">
                <div className="h-10 w-10 shrink-0 rounded-xl bg-indigo-100 flex items-center justify-center text-indigo-700">
                  <Sparkles size={18} />
                </div>
                <div>
                  <h4 className="font-extrabold text-indigo-950 text-[12px]">Pusat Kinerja Pembelajaran Guru Mapel</h4>
                  <p className="text-slate-500 text-[11px] leading-relaxed mt-1">
                    Seluruh rekapitulasi pengisian jurnal agenda pembelajaran dinilai berkala oleh kepala sekolah demi peningkatan standar KKTP {schoolIdentity?.name || "SMP Ma'arif NU Pandaan"}.
                  </p>
                </div>
              </div>
            </div>

            {/* Program Kerja Kepala Sekolah Card */}
            <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm flex flex-col gap-5">
              <div>
                <div className="flex justify-between items-center">
                  <h3 className="text-slate-900 font-extrabold text-sm flex items-center gap-2">
                    <span className="p-1.5 rounded-lg bg-teal-50 text-teal-700">📢</span> Program Kerja Kepala Sekolah
                  </h3>
                  <span className="text-[9px] uppercase font-bold text-slate-400 font-mono tracking-wider">
                    Instruksi Resmi Pendidik
                  </span>
                </div>
                <p className="text-xs text-slate-550 text-slate-500 mt-1">
                  Daftar kebijakan dan rancangan program strategis yang diturunkan oleh Kepala Sekolah ({schoolIdentity?.principal || "H. Achmad Fauzi, M.Pd"}) demi koordinasi pendidik.
                </p>
              </div>

              <div className="flex flex-col gap-3.5 max-h-[400px] overflow-y-auto pr-1">
                {loadingWorkPrograms ? (
                  <div className="flex flex-col items-center justify-center p-12 text-slate-400 text-xs font-semibold">
                    <Loader2 size={16} className="animate-spin text-indigo-500 mb-2" />
                    Memuat program kerja Kepala Sekolah...
                  </div>
                ) : workPrograms.filter(p => p.syncWithStaff).length === 0 ? (
                  <div className="p-12 text-center text-slate-400 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50 text-xs italic">
                    Saat ini belum ada program kerja strategis yang dipublikasikan oleh Kepala Sekolah.
                  </div>
                ) : (
                  workPrograms.filter(p => p.syncWithStaff).map(p => {
                    const statusBgs = {
                      planned: 'bg-blue-50 text-blue-700 border-blue-100',
                      active: 'bg-emerald-50 text-emerald-700 border-emerald-100 animate-pulse',
                      completed: 'bg-slate-100 text-slate-600 border-slate-200'
                    };
                    const statusLabels = {
                      planned: 'Direncanakan',
                      active: 'Berjalan Aktif',
                      completed: 'Selesai'
                    };

                    return (
                      <div key={p.id} className="p-4 border border-slate-150 rounded-xl bg-slate-50/50 flex flex-col gap-2 shadow-xxs">
                        <div className="flex justify-between items-start gap-4">
                          <h4 className="font-extrabold text-slate-850 text-slate-800 text-xs leading-tight">{p.title}</h4>
                          <span className={`px-2 py-0.5 border text-[9px] font-black uppercase rounded-md shrink-0 ${statusBgs[p.status] || ''}`}>
                            {statusLabels[p.status] || p.status}
                          </span>
                        </div>
                        <p className="text-slate-600 text-[11px] leading-relaxed whitespace-pre-line">{p.description}</p>
                        <div className="flex items-center gap-1.5 text-[9.5px] text-slate-400 font-bold border-t border-slate-200/50 pt-2 mt-1">
                          <span>📅 Batas Pelaksanaan: <span className="text-slate-705 font-mono">{p.targetDate}</span></span>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* View: Penilaian Kurikulum Merdeka */}
      {activeSubTab === 'penilaian' && (
        <div className="flex flex-col gap-6 text-left animate-fade-in mb-12">
          {/* Sub Navigation Bar: Input Penilaian Siswa vs Bank TP Bersama */}
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3 flex-wrap">
            <button
              type="button"
              onClick={() => setPenilaianSubTab('input_nilai')}
              className={`px-4 py-2.5 rounded-2xl text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer ${
                penilaianSubTab === 'input_nilai'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25'
                  : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
              }`}
            >
              <ClipboardCheck size={15} />
              <span>Input Penilaian Siswa</span>
            </button>

            <button
              type="button"
              onClick={() => setPenilaianSubTab('bank_tp')}
              className={`px-4 py-2.5 rounded-2xl text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer ${
                penilaianSubTab === 'bank_tp'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25'
                  : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
              }`}
            >
              <BookOpen size={15} />
              <span>Bank TP Bersama (Kurikulum Merdeka)</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                penilaianSubTab === 'bank_tp' ? 'bg-indigo-700 text-indigo-100' : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
              }`}>
                Tersinkron Otomatis
              </span>
            </button>
          </div>

          {/* VIEW 1: BANK TP BERSAMA */}
          {penilaianSubTab === 'bank_tp' && (
            <SharedTpBankView
              isWaka={false}
              currentUser={{
                id: currentTeacher.id,
                name: currentTeacher.name,
                role: currentTeacher.role || `Guru ${selectedSubject}`
              }}
              initialSubject={selectedSubject}
              initialGradeLevel={activeGradingGrade}
              initialSemester={selectedSemesterGrading}
              initialAcademicYear={selectedYearGrading}
              activeClass={selectedGradeClass}
              onUseTp={(tp, slot) => {
                handleSelectSharedTp(tp, slot);
                setPenilaianSubTab('input_nilai');
              }}
              embedded={true}
            />
          )}

          {/* VIEW 2: INPUT PENILAIAN SISWA */}
          {penilaianSubTab === 'input_nilai' && (
            <div className="flex flex-col gap-6">
              {/* Header & Filter Card */}
          <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-emerald-500 to-indigo-600" />
            
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-4 border-b border-slate-100">
              <div>
                <span className="text-[10px] font-black uppercase text-indigo-600 tracking-wider">Modul Guru Mata Pelajaran</span>
                <h2 className="font-extrabold text-lg text-slate-900 mt-1 flex items-center gap-2">
                  <Sparkles size={18} className="text-amber-500" />
                  Penilaian Rapor Kurikulum Merdeka ({selectedSubject})
                </h2>
                <p className="text-slate-500 text-[11px] mt-0.5">
                  Isi kriteria ketercapaian tujuan pembelajaran (KKTP), formatif harian, sumatif materi, dan SAS untuk nilai rapor akhir otomatis.
                </p>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setExcelPasteContent('');
                    setExcelParseError(null);
                    setExcelParsedPreview([]);
                    setShowExcelModal(true);
                  }}
                  className="px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-extrabold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <FileText size={14} className="text-emerald-600" />
                  Import dari MS Excel
                </button>

                <button
                  type="button"
                  onClick={handleDownloadExcelTemplate}
                  className="px-3 py-2 rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-800 font-extrabold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Download size={14} className="text-teal-600" />
                  Unduh Template Excel
                </button>

                <button
                  type="button"
                  onClick={handleExportExcelRapi}
                  className="px-3 py-2 rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-extrabold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <FileText size={14} className="text-indigo-600" />
                  Export Excel Rapi
                </button>

                <button
                  type="button"
                  onClick={() => setShowPrintGradePdfModal(true)}
                  className="px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-extrabold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Printer size={14} className="text-amber-600" />
                  Cetak PDF Rapor
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const updated = { ...gradeInputMap };
                    gradingClassStudents.forEach(s => {
                      dirtyStudentsRef.current.add(s.id);
                      if (!updated[s.id]?.tp1Tugas1 && !updated[s.id]?.tp1Uh) {
                        updated[s.id] = {
                          tp1Tugas1: String(Math.floor(Math.random() * 11) + 85),
                          tp1Uh: String(Math.floor(Math.random() * 11) + 84),

                          tp2Tugas1: String(Math.floor(Math.random() * 11) + 80),
                          tp2Uh: String(Math.floor(Math.random() * 11) + 83),

                          tp3Tugas1: String(Math.floor(Math.random() * 11) + 86),
                          tp3Uh: String(Math.floor(Math.random() * 11) + 85),

                          tp4Tugas1: String(Math.floor(Math.random() * 11) + 87),
                          tp4Uh: String(Math.floor(Math.random() * 11) + 88),

                          kokurikuler: String(Math.floor(Math.random() * 11) + 85),
                          pts: String(Math.floor(Math.random() * 11) + 82),
                          pas: String(Math.floor(Math.random() * 11) + 86)
                        };
                      }
                    });
                    setGradeInputMap(updated);
                    setHasUnsavedGrades(true);
                    setUnsavedCount(dirtyStudentsRef.current.size);
                    try {
                      localStorage.setItem(`draft_grades_subject_${lastGradingScopeRef.current}`, JSON.stringify(updated));
                    } catch (e) {}
                    setFeedback({ type: 'success', text: "Berhasil mengisi contoh nilai lengkap (TP1-TP4 Tugas & UH, Kokurikuler, PTS, PAS) untuk demo!" });
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles size={13} className="text-slate-500" />
                  Isi Contoh Nilai
                </button>
              </div>
            </div>

            {/* Filter Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[10px] font-black uppercase text-indigo-600 tracking-wider">Mata Pelajaran</label>
                  <span className="text-[9px] font-bold text-indigo-500 bg-indigo-50 px-1.5 py-0.5 rounded">Jadwal Mengajar</span>
                </div>
                <select
                  value={selectedSubject}
                  onChange={(e) => setSelectedSubject(e.target.value)}
                  className="w-full bg-indigo-50/50 border border-indigo-200 hover:border-indigo-300 focus:border-indigo-600 focus:bg-white rounded-xl px-3 py-2 text-xs font-black text-indigo-900 transition-colors cursor-pointer"
                >
                  {allowedSubjects.map(subj => (
                    <option key={subj} value={subj}>{subj}</option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[10px] font-black uppercase text-slate-400 tracking-wider">Pilih Kelas</label>
                  <span className="text-[9px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded">Kelas Diajar ({allowedClasses.length})</span>
                </div>
                <select
                  value={selectedGradeClass}
                  onChange={(e) => setSelectedGradeClass(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 hover:border-slate-300 focus:border-indigo-600 focus:bg-white rounded-xl px-3 py-2 text-xs font-black text-slate-800 transition-colors cursor-pointer"
                >
                  {allowedClasses.length === 0 ? (
                    <option value="">Tidak ada kelas di jadwal</option>
                  ) : (
                    allowedClasses.map(c => (
                      <option key={c} value={c}>Kelas {c}</option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 tracking-wider mb-1.5">Semester</label>
                <select
                  value={selectedSemesterGrading}
                  onChange={(e) => setSelectedSemesterGrading(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 hover:border-slate-300 focus:border-indigo-600 focus:bg-white rounded-xl px-3 py-2 text-xs font-bold text-slate-800 transition-colors cursor-pointer"
                >
                  <option value="Ganjil">Semester Ganjil</option>
                  <option value="Genap">Semester Genap</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 tracking-wider mb-1.5">Tahun Ajaran</label>
                <select
                  value={selectedYearGrading}
                  onChange={(e) => setSelectedYearGrading(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 hover:border-slate-300 focus:border-indigo-600 focus:bg-white rounded-xl px-3 py-2 text-xs font-bold text-slate-800 transition-colors cursor-pointer"
                >
                  {Array.from(new Set([
                    ...(schoolIdentity?.activeAcademicYear ? [schoolIdentity.activeAcademicYear] : []),
                    '2025/2026',
                    '2024/2025',
                    '2023/2024'
                  ])).map(year => (
                    <option key={year} value={year}>{year}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* TP Config / Kriteria Ketercapaian Card */}
          <div className="bg-slate-50 border border-slate-200 rounded-3xl p-6 shadow-xs text-left">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-indigo-600 animate-pulse" />
                <div>
                  <h3 className="font-extrabold text-xs uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <span>Deskripsi Tujuan Pembelajaran (TP) yang Diujikan</span>
                    <span className="text-indigo-600 font-black">({selectedSubject})</span>
                  </h3>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Judul TP terhubung langsung ke Jurnal Pembelajaran yang telah Anda isi. Gunakan dropdown/pencarian atau ketik manual.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
                {/* Keterangan Pengedit / Pengisi */}
                {(tpEditedBy || tpFilledBy) && (
                  <div className="flex items-center gap-1.5 bg-indigo-50 border border-indigo-200/70 px-3 py-1.5 rounded-xl text-indigo-900 text-[10.5px] font-semibold">
                    <User size={12} className="text-indigo-600 shrink-0" />
                    <span>
                      {tpEditedBy ? (
                        <>Terakhir diedit oleh <strong className="font-extrabold text-indigo-950">{tpEditedBy}</strong></>
                      ) : (
                        <>Diisi oleh <strong className="font-extrabold text-indigo-950">{tpFilledBy}</strong></>
                      )}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSaveTpDescriptions}
                  disabled={isSavingTp}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-extrabold text-[10.5px] transition-all cursor-pointer flex items-center gap-1.5 shadow-xs whitespace-nowrap"
                  title={`Simpan Deskripsi TP untuk seluruh kelas tingkat ini`}
                >
                  {isSavingTp ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                  <span>Simpan Deskripsi TP ({selectedSubject})</span>
                </button>

                {/* Quick Auto-fill TP Button from Teaching Journals */}
                <button
                  type="button"
                  onClick={handleAutoFillAllTpsFromJournals}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-extrabold text-[10.5px] transition-all cursor-pointer flex items-center gap-1.5 shadow-xs whitespace-nowrap"
                  title="Ambil otomatis 4 TP dari jurnal pembelajaran terawal untuk mapel dan kelas ini"
                >
                  <Sparkles size={13} className="text-amber-300" />
                  <span>Link Otomatis dari Jurnal</span>
                </button>
              </div>
            </div>

            {/* Quick Auto-matching Shared TP Selector */}
            <SharedTpQuickSelector
              selectedSubject={selectedSubject}
              selectedClass={selectedGradeClass}
              semester={selectedSemesterGrading}
              academicYear={selectedYearGrading}
              tp1Id={tp1Id}
              tp2Id={tp2Id}
              tp3Id={tp3Id}
              tp4Id={tp4Id}
              tp1Name={tp1InputName}
              tp2Name={tp2InputName}
              tp3Name={tp3InputName}
              tp4Name={tp4InputName}
              onSelectTp={handleSelectSharedTp}
              onOpenFullBank={() => setPenilaianSubTab('bank_tp')}
              onOpenAddTpModal={() => setPenilaianSubTab('bank_tp')}
            />
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                <TpJournalSelector
                  label="Tujuan Pembelajaran 1 (TP-1)"
                  tpNumber={1}
                  value={tp1InputName}
                  onChange={setTp1InputName}
                  journals={allJournals.length > 0 ? allJournals : journals}
                  selectedSubject={selectedSubject}
                  selectedClass={selectedGradeClass}
                  required={true}
                  placeholder="Uraian TP-1..."
                  filledBy={tpFilledBy}
                  filledAt={tpFilledAt}
                  editedBy={tpEditedBy}
                  editedAt={tpEditedAt}
                  editedByRole={tpEditedByRole}
                  linkedTpId={tp1Id}
                />
              </div>

              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                <TpJournalSelector
                  label="Tujuan Pembelajaran 2 (TP-2) - Opsional"
                  tpNumber={2}
                  value={tp2InputName}
                  onChange={setTp2InputName}
                  journals={allJournals.length > 0 ? allJournals : journals}
                  selectedSubject={selectedSubject}
                  selectedClass={selectedGradeClass}
                  placeholder="Uraian TP-2 (opsional)..."
                  filledBy={tpFilledBy}
                  filledAt={tpFilledAt}
                  editedBy={tpEditedBy}
                  editedAt={tpEditedAt}
                  editedByRole={tpEditedByRole}
                  linkedTpId={tp2Id}
                />
              </div>

              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                <TpJournalSelector
                  label="Tujuan Pembelajaran 3 (TP-3) - Opsional"
                  tpNumber={3}
                  value={tp3InputName}
                  onChange={setTp3InputName}
                  journals={allJournals.length > 0 ? allJournals : journals}
                  selectedSubject={selectedSubject}
                  selectedClass={selectedGradeClass}
                  placeholder="Uraian TP-3 (opsional)..."
                  filledBy={tpFilledBy}
                  filledAt={tpFilledAt}
                  editedBy={tpEditedBy}
                  editedAt={tpEditedAt}
                  editedByRole={tpEditedByRole}
                  linkedTpId={tp3Id}
                />
              </div>

              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                <TpJournalSelector
                  label="Tujuan Pembelajaran 4 (TP-4) - Opsional"
                  tpNumber={4}
                  value={tp4InputName}
                  onChange={setTp4InputName}
                  journals={allJournals.length > 0 ? allJournals : journals}
                  selectedSubject={selectedSubject}
                  selectedClass={selectedGradeClass}
                  placeholder="Uraian TP-4 (opsional)..."
                  filledBy={tpFilledBy}
                  filledAt={tpFilledAt}
                  editedBy={tpEditedBy}
                  editedAt={tpEditedAt}
                  editedByRole={tpEditedByRole}
                  linkedTpId={tp4Id}
                />
              </div>
            </div>
          </div>

          {/* Anti-Wipe Protection Banner & Unsaved Changes Alert */}
          <div className="mb-1">
            {hasUnsavedGrades ? (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3.5 bg-amber-50 border-2 border-amber-300 text-amber-950 rounded-2xl text-xs font-semibold shadow-sm animate-fade-in">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-amber-200/80 flex items-center justify-center shrink-0">
                    <AlertTriangle size={18} className="text-amber-700" />
                  </div>
                  <div>
                    <div className="font-extrabold text-amber-900 text-xs flex items-center gap-2">
                      <span>Perhatian: Ada {unsavedCount} Nilai Siswa Sedang Diisi Manual</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-200 text-amber-900 uppercase">
                        Draft Aman Anti-Wipe
                      </span>
                    </div>
                    <div className="text-[11px] text-amber-800 mt-0.5 font-normal">
                      Nilai tersimpan lokal pada peramban Anda dan dilindungi dari refresh / sinkronisasi otomatis latar belakang. Klik tombol di kanan untuk menyimpan ke database.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (loadingAssessments) return;
                    setIsSaving(true);
                    try {
                      const batchData = gradingClassStudents.map(s => {
                        const inputState = gradeInputMap[s.id] || {
                          tp1Tugas1: '', tp1Uh: '',
                          tp2Tugas1: '', tp2Uh: '',
                          tp3Tugas1: '', tp3Uh: '',
                          tp4Tugas1: '', tp4Uh: ''
                        };

                        const matched = merdekaAssessments.find(a =>
                          a.studentId === s.id &&
                          isSameSubject(a.subject, selectedSubject) &&
                          (a.semester || '').toLowerCase() === selectedSemesterGrading.toLowerCase() &&
                          (a.academicYear || '').toLowerCase() === selectedYearGrading.toLowerCase()
                        );

                        return {
                          studentId: s.id,
                          studentName: s.name,
                          className: s.class || selectedGradeClass,
                          subject: selectedSubject,
                          teacherName: currentTeacher.name,
                          teacherId: currentTeacher.username || currentTeacher.id,
                          semester: selectedSemesterGrading,
                          academicYear: selectedYearGrading,
                          preserveExistingOnEmpty: true,
                          explicitlyClearedFields: Array.from(explicitlyClearedFieldsRef.current[s.id] || []),
                          tp1Id: tp1Id || undefined,
                          tp1Name: tp1InputName,
                          tp1Tugas1: inputState.tp1Tugas1,
                          tp1Uh: inputState.tp1Uh,

                          tp2Id: tp2Id || undefined,
                          tp2Name: tp2InputName || undefined,
                          tp2Tugas1: inputState.tp2Tugas1,
                          tp2Uh: inputState.tp2Uh,

                          tp3Id: tp3Id || undefined,
                          tp3Name: tp3InputName || undefined,
                          tp3Tugas1: inputState.tp3Tugas1,
                          tp3Uh: inputState.tp3Uh,

                          tp4Id: tp4Id || undefined,
                          tp4Name: tp4InputName || undefined,
                          tp4Tugas1: (inputState as any).tp4Tugas1,
                          tp4Uh: (inputState as any).tp4Uh,

                          nilaiPts: (inputState as any).pts !== undefined && (inputState as any).pts !== '' ? Number((inputState as any).pts) : (matched?.nilaiPts !== undefined ? Number(matched.nilaiPts) : undefined),
                          nilaiPas: (inputState as any).pas !== undefined && (inputState as any).pas !== '' ? Number((inputState as any).pas) : (matched?.nilaiPas !== undefined ? Number(matched.nilaiPas) : undefined),
                          nilaiKokurikuler: (inputState as any).kokurikuler !== undefined && (inputState as any).kokurikuler !== '' && Number((inputState as any).kokurikuler) > 0 ? Number((inputState as any).kokurikuler) : (matched?.nilaiKokurikuler !== undefined && Number(matched.nilaiKokurikuler) > 0 ? Number(matched.nilaiKokurikuler) : undefined)
                        };
                      });

                      const res = await fetch('/api/merdeka-assessments', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(batchData)
                      });

                      if (res.ok) {
                        dirtyStudentsRef.current.clear();
                        explicitlyClearedFieldsRef.current = {};
                        setHasUnsavedGrades(false);
                        setUnsavedCount(0);
                        try {
                          localStorage.removeItem(`draft_grades_subject_${lastGradingScopeRef.current}`);
                        } catch (e) {}

                        setFeedback({ type: 'success', text: `Seluruh penilaian Kurikulum Merdeka dan deskripsi TP untuk Kelas ${selectedGradeClass} berhasil disimpan langsung ke basis data MySQL!` });
                        setGradeSuccessSummary({
                          className: selectedGradeClass,
                          subject: selectedSubject,
                          count: batchData.length
                        });
                        setShowGradeSuccessModal(true);
                        fetchAssessments();
                        handleSaveTpDescriptions();
                        onRefresh();
                      } else {
                        setFeedback({ type: 'error', text: 'Gagal memproses penyimpanan penilaian ke MySQL.' });
                      }
                    } catch (err: any) {
                      setFeedback({ type: 'error', text: err.message || 'Terjadi kesalahan sistem.' });
                    } finally {
                      setIsSaving(false);
                    }
                  }}
                  disabled={isSaving || loadingAssessments || gradingClassStudents.length === 0}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs rounded-xl transition-all shadow-md shadow-amber-600/20 cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                  <span>Simpan Sekarang ({unsavedCount} Siswa)</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-emerald-50/80 border border-emerald-200 rounded-2xl text-emerald-900 text-xs font-medium">
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                  <span className="text-[11px]">
                    <strong>Status Penilaian:</strong> Seluruh nilai tersimpan di database. Sistem proteksi background sync aktif melindungi ketikan Anda saat pengisian manual.
                  </span>
                </div>
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md uppercase">
                  Anti-Wipe Aktif
                </span>
              </div>
            )}
          </div>

          {/* Bulk Selection Delete Bar */}
          {selectedGradeStudentIds.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-rose-50 border border-rose-200 rounded-2xl text-xs">
              <div className="flex items-center gap-2 font-extrabold text-rose-900">
                <Trash2 size={15} className="text-rose-600" />
                <span>{selectedGradeStudentIds.length} siswa dipilih untuk penghapusan nilai</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedGradeStudentIds([])}
                  disabled={isDeletingGrades}
                  className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl font-bold text-xs cursor-pointer transition-all"
                >
                  Batal Pilih
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSelectedStudentGrades}
                  disabled={isDeletingGrades}
                  className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl font-extrabold text-xs cursor-pointer transition-all flex items-center gap-1.5 shadow-sm"
                >
                  {isDeletingGrades ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                  <span>Hapus Nilai Terpilih ({selectedGradeStudentIds.length})</span>
                </button>
              </div>
            </div>
          )}

          {/* Student Grading Grid Table */}
          <div className="bg-white border border-slate-200 rounded-3xl shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs select-none">
                <thead>
                  <tr className="bg-slate-900 text-white font-extrabold uppercase tracking-wider text-[10px] text-center">
                    <th className="py-3 px-2 w-10 text-center rounded-tl-3xl sticky left-0 z-20 bg-slate-900" rowSpan={2}>
                      <input
                        type="checkbox"
                        checked={gradingClassStudents.length > 0 && selectedGradeStudentIds.length === gradingClassStudents.length}
                        onChange={toggleSelectAllGradeStudents}
                        title="Pilih semua siswa"
                        className="w-3.5 h-3.5 rounded accent-rose-500 cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-2 w-10 text-center sticky left-10 z-20 bg-slate-900" rowSpan={2}>No</th>
                    <th className="py-3 px-3 text-left min-w-[150px] w-48 sticky left-20 z-20 bg-slate-900 shadow-[3px_0_5px_-2px_rgba(0,0,0,0.3)] border-r border-slate-700" rowSpan={2}>Nama Siswa [NIS]</th>
                    
                    <th className="py-2 px-2 bg-indigo-950 text-indigo-200 border-x border-indigo-900" colSpan={2}>TP 1</th>
                    <th className="py-2 px-2 bg-indigo-950 text-indigo-200 border-x border-indigo-900" colSpan={2}>TP 2</th>
                    <th className="py-2 px-2 bg-indigo-950 text-indigo-200 border-x border-indigo-900" colSpan={2}>TP 3</th>
                    <th className="py-2 px-2 bg-indigo-950 text-indigo-200 border-x border-indigo-900" colSpan={2}>TP 4</th>

                    <th className="py-3 px-2 w-16 bg-blue-900 text-blue-200 font-black" rowSpan={2}>Rata2 TP</th>
                    <th className="py-3 px-2 w-16 bg-violet-900 text-violet-200 font-black" rowSpan={2}>Kokurikuler</th>
                    <th className="py-3 px-2 w-16 bg-amber-900 text-amber-200 font-black" rowSpan={2}>PTS</th>
                    <th className="py-3 px-2 w-16 bg-amber-950 text-amber-200 font-black" rowSpan={2}>PAS</th>
                    <th className="py-3 px-2 w-24 bg-emerald-950 text-emerald-300 font-black" rowSpan={2}>Nilai Akhir Mapel</th>
                    <th className="py-3 px-2 w-14 bg-slate-900 text-rose-300 font-black rounded-tr-3xl" rowSpan={2}>Hapus</th>
                  </tr>
                  <tr className="bg-slate-800 text-slate-300 font-bold text-[9px] uppercase tracking-wider text-center">
                    <th className="py-1.5 px-1 bg-slate-800">Tugas</th>
                    <th className="py-1.5 px-1 bg-indigo-900 text-indigo-200 font-black">UH</th>

                    <th className="py-1.5 px-1 bg-slate-800">Tugas</th>
                    <th className="py-1.5 px-1 bg-indigo-900 text-indigo-200 font-black">UH</th>

                    <th className="py-1.5 px-1 bg-slate-800">Tugas</th>
                    <th className="py-1.5 px-1 bg-indigo-900 text-indigo-200 font-black">UH</th>

                    <th className="py-1.5 px-1 bg-slate-800">Tugas</th>
                    <th className="py-1.5 px-1 bg-indigo-900 text-indigo-200 font-black">UH</th>
                  </tr>
                </thead>
                <tbody>
                  {gradingClassStudents.length === 0 ? (
                    <tr>
                      <td colSpan={17} className="py-20 text-center text-slate-400 font-semibold text-xs">
                        Tidak ada data siswa ditemukan untuk kelas {selectedGradeClass}.
                      </td>
                    </tr>
                  ) : (
                    gradingClassStudents.map((s, idx) => {
                      const inputState = gradeInputMap[s.id] || {
                        tp1Tugas1: '', tp1Tugas2: '', tp1Uh: '',
                        tp2Tugas1: '', tp2Tugas2: '', tp2Uh: '',
                        tp3Tugas1: '', tp3Tugas2: '', tp3Uh: ''
                      };

                      // Get matched assessment to display Kokurikuler, PTS, PAS
                      const matchedAss = merdekaAssessments.find(a =>
                        a.studentId === s.id &&
                        isSameSubject(a.subject, selectedSubject) &&
                        (a.semester || '').toLowerCase() === selectedSemesterGrading.toLowerCase() &&
                        (a.academicYear || '').toLowerCase() === selectedYearGrading.toLowerCase()
                      );

                      const parseVal = (v: any) => {
                        if (v === undefined || v === null || v === "") return null;
                        const n = Number(v);
                        return isNaN(n) ? null : n;
                      };

                      const calcTpScore = (tVal: any, uhVal: any) => {
                        const t = parseVal(tVal);
                        const u = parseVal(uhVal);
                        if (t === null && u === null) return null;
                        if (t !== null && u !== null) return Math.round((t * 0.7) + (u * 0.3));
                        if (t !== null) return Math.round(t);
                        if (u !== null) return Math.round(u);
                        return null;
                      };

                      const tp1Score = calcTpScore(inputState.tp1Tugas1, inputState.tp1Uh);
                      const tp2Score = calcTpScore(inputState.tp2Tugas1, inputState.tp2Uh);
                      const tp3Score = calcTpScore(inputState.tp3Tugas1, inputState.tp3Uh);
                      const tp4Score = calcTpScore((inputState as any).tp4Tugas1, (inputState as any).tp4Uh);

                      const validTps = [tp1Score, tp2Score, tp3Score, tp4Score].filter((x): x is number => x !== null);
                      const avgTp = validTps.length > 0 ? Math.round(validTps.reduce((a, b) => a + b, 0) / validTps.length) : 0;

                      const kokurikulerVal = (inputState as any).kokurikuler !== undefined && (inputState as any).kokurikuler !== '' ? Number((inputState as any).kokurikuler) : (matchedAss?.nilaiKokurikuler ?? 0);
                      const ptsVal = (inputState as any).pts !== undefined && (inputState as any).pts !== '' ? Number((inputState as any).pts) : (matchedAss?.nilaiPts ?? 0);
                      const pasVal = (inputState as any).pas !== undefined && (inputState as any).pas !== '' ? Number((inputState as any).pas) : (matchedAss?.nilaiPas ?? 0);

                      // NILAI AKHIR TIAP MAPEL = ((Nilai Rata-rata TP dikali 3) + Nilai Kokurikuler + PTS + PAS) / 6
                      const finalMapelScore = Math.round(((avgTp * 3) + kokurikulerVal + ptsVal + pasVal) / 6);

                      const handleGradeChange = (field: string, val: string) => {
                        let cleanIdx = val;
                        if (val !== '') {
                          const numVal = parseInt(val);
                          if (isNaN(numVal)) cleanIdx = '';
                          else cleanIdx = String(Math.min(100, Math.max(0, numVal)));
                        }
                        if (!explicitlyClearedFieldsRef.current[s.id]) {
                          explicitlyClearedFieldsRef.current[s.id] = new Set<string>();
                        }
                        if (cleanIdx === '') {
                          explicitlyClearedFieldsRef.current[s.id].add(field);
                        } else {
                          explicitlyClearedFieldsRef.current[s.id].delete(field);
                        }
                        dirtyStudentsRef.current.add(s.id);
                        setHasUnsavedGrades(true);
                        setUnsavedCount(dirtyStudentsRef.current.size);
                        setGradeInputMap(prev => {
                          const updatedStudent = {
                            ...(prev[s.id] || {
                              tp1Tugas1: '', tp1Tugas2: '', tp1Uh: '',
                              tp2Tugas1: '', tp2Tugas2: '', tp2Uh: '',
                              tp3Tugas1: '', tp3Tugas2: '', tp3Uh: '',
                              tp4Tugas1: '', tp4Tugas2: '', tp4Uh: ''
                            }),
                            [field]: cleanIdx
                          };
                          const nextMap = {
                            ...prev,
                            [s.id]: updatedStudent
                          };
                          try {
                            localStorage.setItem(`draft_grades_subject_${lastGradingScopeRef.current}`, JSON.stringify(nextMap));
                          } catch (e) {}
                          return nextMap;
                        });
                      };

                      const isSelectedRow = selectedGradeStudentIds.includes(s.id);
                      const hasAnyGradeData = Boolean(
                        matchedAss?.id ||
                        inputState.tp1Tugas1 || inputState.tp1Uh ||
                        inputState.tp2Tugas1 || inputState.tp2Uh ||
                        inputState.tp3Tugas1 || inputState.tp3Uh ||
                        (inputState as any).tp4Tugas1 || (inputState as any).tp4Uh ||
                        (inputState as any).kokurikuler || (inputState as any).pts || (inputState as any).pas
                      );

                      return (
                        <tr key={s.id} className={`border-b border-slate-100 hover:bg-slate-50/50 transition-colors text-[11px] group ${isSelectedRow ? 'bg-rose-50/50' : ''}`}>
                          <td className={`py-2.5 px-2 text-center sticky left-0 z-10 ${isSelectedRow ? 'bg-rose-50' : 'bg-white group-hover:bg-slate-50'}`}>
                            <input
                              type="checkbox"
                              checked={isSelectedRow}
                              onChange={() => toggleSelectGradeStudent(s.id)}
                              title={`Pilih ${s.name}`}
                              className="w-3.5 h-3.5 rounded accent-rose-600 cursor-pointer"
                            />
                          </td>
                          <td className={`py-2.5 px-2 text-center text-slate-400 font-bold sticky left-10 z-10 ${isSelectedRow ? 'bg-rose-50' : 'bg-white group-hover:bg-slate-50'}`}>{idx + 1}</td>
                          <td className={`py-2.5 px-3 text-left sticky left-20 z-10 shadow-[3px_0_5px_-2px_rgba(0,0,0,0.08)] border-r border-slate-200 min-w-[150px] max-w-[180px] ${isSelectedRow ? 'bg-rose-50' : 'bg-white group-hover:bg-slate-50'}`}>
                            <div className="font-extrabold text-slate-800 truncate" title={s.name}>{s.name}</div>
                            <div className="text-[9px] text-slate-400 font-mono">NIS: {s.nis}</div>
                          </td>
                          
                          {/* TP 1 Inputs */}
                          <td className="py-2 px-1 text-center">
                            <input
                              type="text" maxLength={3} value={inputState.tp1Tugas1 || ''}
                              onChange={(e) => handleGradeChange('tp1Tugas1', e.target.value)}
                              className="w-10 text-center border border-slate-200 rounded py-0.5 font-bold text-slate-800 bg-white focus:border-indigo-600 focus:outline-none" placeholder="-"
                            />
                          </td>
                          <td className="py-2 px-1 text-center bg-indigo-50/30">
                            <input
                              type="text" maxLength={3} value={inputState.tp1Uh || ''}
                              onChange={(e) => handleGradeChange('tp1Uh', e.target.value)}
                              className="w-10 text-center border border-indigo-200 rounded py-0.5 font-black text-indigo-900 bg-indigo-50/50 focus:border-indigo-600 focus:outline-none" placeholder="-"
                            />
                          </td>

                          {/* TP 2 Inputs */}
                          <td className="py-2 px-1 text-center">
                            <input
                              type="text" maxLength={3} value={inputState.tp2Tugas1 || ''}
                              onChange={(e) => handleGradeChange('tp2Tugas1', e.target.value)}
                              className="w-10 text-center border border-slate-200 rounded py-0.5 font-bold text-slate-800 bg-white focus:border-indigo-600 focus:outline-none" placeholder="-"
                            />
                          </td>
                          <td className="py-2 px-1 text-center bg-indigo-50/30">
                            <input
                              type="text" maxLength={3} value={inputState.tp2Uh || ''}
                              onChange={(e) => handleGradeChange('tp2Uh', e.target.value)}
                              className="w-10 text-center border border-indigo-200 rounded py-0.5 font-black text-indigo-900 bg-indigo-50/50 focus:border-indigo-600 focus:outline-none" placeholder="-"
                            />
                          </td>

                          {/* TP 3 Inputs */}
                          <td className="py-2 px-1 text-center">
                            <input
                              type="text" maxLength={3} value={inputState.tp3Tugas1 || ''}
                              onChange={(e) => handleGradeChange('tp3Tugas1', e.target.value)}
                              className="w-10 text-center border border-slate-200 rounded py-0.5 font-bold text-slate-800 bg-white focus:border-indigo-600 focus:outline-none" placeholder="-"
                            />
                          </td>
                          <td className="py-2 px-1 text-center bg-indigo-50/30">
                            <input
                              type="text" maxLength={3} value={inputState.tp3Uh || ''}
                              onChange={(e) => handleGradeChange('tp3Uh', e.target.value)}
                              className="w-10 text-center border border-indigo-200 rounded py-0.5 font-black text-indigo-900 bg-indigo-50/50 focus:border-indigo-600 focus:outline-none" placeholder="-"
                            />
                          </td>

                          {/* TP 4 Inputs */}
                          <td className="py-2 px-1 text-center">
                            <input
                              type="text" maxLength={3} value={(inputState as any).tp4Tugas1 || ''}
                              onChange={(e) => handleGradeChange('tp4Tugas1', e.target.value)}
                              className="w-10 text-center border border-slate-200 rounded py-0.5 font-bold text-slate-800 bg-white focus:border-indigo-600 focus:outline-none" placeholder="-"
                            />
                          </td>
                          <td className="py-2 px-1 text-center bg-indigo-50/30">
                            <input
                              type="text" maxLength={3} value={(inputState as any).tp4Uh || ''}
                              onChange={(e) => handleGradeChange('tp4Uh', e.target.value)}
                              className="w-10 text-center border border-indigo-200 rounded py-0.5 font-black text-indigo-900 bg-indigo-50/50 focus:border-indigo-600 focus:outline-none" placeholder="-"
                            />
                          </td>

                          {/* Computed Rata-rata TP */}
                          <td className="py-2 px-2 text-center font-black text-blue-700 bg-blue-50/30">
                            {avgTp || "-"}
                          </td>

                          {/* Kokurikuler (Wali Kelas) */}
                          <td className="py-2 px-2 text-center font-black text-violet-700 bg-violet-50/30" title="Diinput oleh Wali Kelas">
                            {kokurikulerVal || "-"}
                          </td>

                          {/* PTS & PAS (Waka Kurikulum) */}
                          <td className="py-2 px-2 text-center font-black text-amber-700 bg-amber-50/20" title="Diimport Waka Kurikulum">
                            {ptsVal || "-"}
                          </td>
                          <td className="py-2 px-2 text-center font-black text-amber-800 bg-amber-50/30" title="Diimport Waka Kurikulum">
                            {pasVal || "-"}
                          </td>

                          {/* NILAI AKHIR MAPEL */}
                          <td className="py-2 px-2 text-center font-black text-slate-900 bg-emerald-50 text-sm">
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-extrabold">
                              {finalMapelScore || "-"}
                            </span>
                          </td>

                          {/* HAPUS 1 NILAI */}
                          <td className="py-2 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteSingleStudentGrade(s, matchedAss)}
                              disabled={isDeletingGrades || !hasAnyGradeData}
                              title={hasAnyGradeData ? `Hapus nilai ${s.name}` : 'Belum ada nilai untuk dihapus'}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-100 disabled:text-slate-300 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-not-allowed"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Bottom Form Actions */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
              <span className="text-[10px] font-semibold text-slate-500">
                Formula: Nilai Akhir TP = (Tugas × 70%) + (UH × 30%) | Nilai Akhir Mapel = ((Rata2 TP × 3) + Kokurikuler + PTS + PAS) / 6
              </span>
              <button
                type="button"
                onClick={async () => {
                  if (loadingAssessments) return;
                  setIsSaving(true);
                  try {
                    const batchData = gradingClassStudents.map(s => {
                      const inputState = gradeInputMap[s.id] || {
                        tp1Tugas1: '', tp1Uh: '',
                        tp2Tugas1: '', tp2Uh: '',
                        tp3Tugas1: '', tp3Uh: '',
                        tp4Tugas1: '', tp4Uh: ''
                      };

                      const matched = merdekaAssessments.find(a =>
                        a.studentId === s.id &&
                        isSameSubject(a.subject, selectedSubject) &&
                        (a.semester || '').toLowerCase() === selectedSemesterGrading.toLowerCase() &&
                        (a.academicYear || '').toLowerCase() === selectedYearGrading.toLowerCase()
                      );

                      return {
                        studentId: s.id,
                        studentName: s.name,
                        className: s.class || selectedGradeClass,
                        subject: selectedSubject,
                        teacherName: currentTeacher.name,
                        teacherId: currentTeacher.username || currentTeacher.id,
                        semester: selectedSemesterGrading,
                        academicYear: selectedYearGrading,
                        preserveExistingOnEmpty: true,
                        explicitlyClearedFields: Array.from(explicitlyClearedFieldsRef.current[s.id] || []),
                        tp1Id: tp1Id || undefined,
                        tp1Name: tp1InputName,
                        tp1Tugas1: inputState.tp1Tugas1,
                        tp1Uh: inputState.tp1Uh,

                        tp2Id: tp2Id || undefined,
                        tp2Name: tp2InputName || undefined,
                        tp2Tugas1: inputState.tp2Tugas1,
                        tp2Uh: inputState.tp2Uh,

                        tp3Id: tp3Id || undefined,
                        tp3Name: tp3InputName || undefined,
                        tp3Tugas1: inputState.tp3Tugas1,
                        tp3Uh: inputState.tp3Uh,

                        tp4Id: tp4Id || undefined,
                        tp4Name: tp4InputName || undefined,
                        tp4Tugas1: (inputState as any).tp4Tugas1,
                        tp4Uh: (inputState as any).tp4Uh,

                        nilaiPts: (inputState as any).pts !== undefined && (inputState as any).pts !== '' ? Number((inputState as any).pts) : (matched?.nilaiPts !== undefined ? Number(matched.nilaiPts) : undefined),
                        nilaiPas: (inputState as any).pas !== undefined && (inputState as any).pas !== '' ? Number((inputState as any).pas) : (matched?.nilaiPas !== undefined ? Number(matched.nilaiPas) : undefined),
                        nilaiKokurikuler: (inputState as any).kokurikuler !== undefined && (inputState as any).kokurikuler !== '' && Number((inputState as any).kokurikuler) > 0 ? Number((inputState as any).kokurikuler) : (matched?.nilaiKokurikuler !== undefined && Number(matched.nilaiKokurikuler) > 0 ? Number(matched.nilaiKokurikuler) : undefined)
                      };
                    });

                    const res = await fetch('/api/merdeka-assessments', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify(batchData)
                    });

                    if (res.ok) {
                      dirtyStudentsRef.current.clear();
                      explicitlyClearedFieldsRef.current = {};
                      setHasUnsavedGrades(false);
                      setUnsavedCount(0);
                      try {
                        localStorage.removeItem(`draft_grades_subject_${lastGradingScopeRef.current}`);
                      } catch (e) {}

                      setFeedback({ type: 'success', text: `Seluruh penilaian Kurikulum Merdeka dan deskripsi TP untuk Kelas ${selectedGradeClass} berhasil disimpan langsung ke basis data MySQL!` });
                      setGradeSuccessSummary({
                        className: selectedGradeClass,
                        subject: selectedSubject,
                        count: batchData.length
                      });
                      setShowGradeSuccessModal(true);
                      fetchAssessments();
                      handleSaveTpDescriptions();
                      onRefresh();
                    } else {
                      setFeedback({ type: 'error', text: 'Gagal memproses penyimpanan penilaian ke MySQL.' });
                    }
                  } catch (err: any) {
                    setFeedback({ type: 'error', text: err.message || 'Terjadi kesalahan sistem.' });
                  } finally {
                    setIsSaving(false);
                  }
                }}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs tracking-wider rounded-xl cursor-pointer transition-all flex items-center gap-2 shadow-md shadow-indigo-100 disabled:opacity-50"
                disabled={isSaving || loadingAssessments || gradingClassStudents.length === 0}
              >
                {isSaving ? (
                  <>
                    <Loader2 size={13} className="animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : (
                  <>
                    <Save size={13} />
                    <span>SIMPAN DATA PENILAIAN</span>
                  </>
                )}
              </button>
            </div>
          </div>
            </div>
          )}
        </div>
      )}

      {/* Rincian Absensi History Modal popup */}
      <AnimatePresence>
        {historyDetailJournal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-md no-print p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl overflow-hidden shadow-2xl border border-slate-150 flex flex-col max-w-2xl w-full text-left relative"
            >
              <div className="px-6 py-4 bg-slate-900 text-white flex justify-between items-center">
                <div>
                  <h4 className="font-extrabold text-sm uppercase text-amber-400 tracking-wider">
                    Rincian Kehadiran Pelajaran
                  </h4>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    Mata Pelajaran: {historyDetailJournal.subject} | Kelas {historyDetailJournal.className}
                  </p>
                </div>
                <button
                  onClick={() => setHistoryDetailJournal(null)}
                  className="p-1.5 hover:bg-slate-800/80 rounded-lg text-slate-300 hover:text-white transition-all cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>

              {/* Topic header info */}
              <div className="p-6 border-b border-slate-100 bg-slate-50/50">
                <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider block">Materi Pembelajaran</span>
                <p className="font-extrabold text-slate-900 text-sm mt-1 leading-relaxed">
                  {historyDetailJournal.topic}
                </p>
                <div className="flex gap-4 items-center text-[11px] font-semibold text-slate-500 mt-3 border-t border-slate-150 pt-3">
                  <span>Tanggal: <strong className="text-slate-800">{(() => {
                    if (!historyDetailJournal.date) return '-';
                    try {
                      const d = new Date(historyDetailJournal.date);
                      return isNaN(d.getTime()) ? historyDetailJournal.date : d.toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' });
                    } catch {
                      return historyDetailJournal.date;
                    }
                  })()}</strong></span>
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                  <span>Total Absensi: <strong className="text-slate-800">{
                    (Array.isArray(historyDetailJournal.attendance) 
                      ? historyDetailJournal.attendance 
                      : Array.isArray((historyDetailJournal as any).attendanceData) 
                        ? (historyDetailJournal as any).attendanceData 
                        : []
                    ).length
                  } Siswa</strong></span>
                </div>
              </div>

              {/* Rekap Absensi (Cukup Rekap Saja) */}
              <div className="p-6 bg-slate-50 border-b border-slate-100 flex flex-col gap-4">
                <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider block">REKAPITULASI PRESENSI KBM</span>
                {(() => {
                  const detailAtt = Array.isArray(historyDetailJournal.attendance) 
                    ? historyDetailJournal.attendance 
                    : Array.isArray((historyDetailJournal as any).attendanceData) 
                      ? (historyDetailJournal as any).attendanceData 
                      : [];
                  const hadir = detailAtt.filter((a: any) => a.status === 'Hadir' || a.status === 'Terlambat').length;
                  const sakit = detailAtt.filter((a: any) => a.status === 'Sakit').length;
                  const izin = detailAtt.filter((a: any) => a.status === 'Izin').length;
                  const alpa = detailAtt.filter((a: any) => a.status === 'Alpa').length;
                  const nonPresent = detailAtt.filter((a: any) => a.status !== 'Hadir' && a.status !== 'Terlambat');

                  return (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="bg-emerald-50 border border-emerald-150 rounded-2xl p-3 text-center">
                          <span className="block text-[10px] font-bold text-emerald-800 uppercase">Hadir</span>
                          <span className="block text-xl font-extrabold text-emerald-900 mt-1">{hadir}</span>
                        </div>
                        <div className="bg-sky-50 border border-sky-150 rounded-2xl p-3 text-center">
                          <span className="block text-[10px] font-bold text-sky-800 uppercase">Sakit</span>
                          <span className="block text-xl font-extrabold text-sky-900 mt-1">{sakit}</span>
                        </div>
                        <div className="bg-indigo-50 border border-indigo-150 rounded-2xl p-3 text-center">
                          <span className="block text-[10px] font-bold text-indigo-800 uppercase">Izin</span>
                          <span className="block text-xl font-extrabold text-indigo-900 mt-1">{izin}</span>
                        </div>
                        <div className="bg-rose-50 border border-rose-150 rounded-2xl p-3 text-center">
                          <span className="block text-[10px] font-bold text-rose-800 uppercase">Alpa</span>
                          <span className="block text-xl font-extrabold text-rose-900 mt-1">{alpa}</span>
                        </div>
                      </div>

                      {/* List of non-present students */}
                      {nonPresent.length > 0 ? (
                        <div className="bg-white border border-slate-150 rounded-xl p-3 text-xs leading-relaxed text-slate-700">
                          <span className="font-extrabold text-slate-800 block mb-1">Rincian Siswa Tidak Hadir / Keterangan Khusus KBM:</span>
                          <div className="flex flex-col gap-1">
                            {nonPresent.map((a: any, i: number) => (
                              <div key={i} className="flex justify-between border-b border-dashed border-slate-100 pb-1">
                                <span>{a.studentName}</span>
                                <span className="font-bold uppercase tracking-wider text-[10px]">
                                  {a.status === 'Sakit' ? 'Sakit' : a.status === 'Izin' ? 'Izin' : 'Alpa'}
                                  {a.notes ? ` (${a.notes})` : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="bg-emerald-50/40 border border-emerald-100 rounded-xl p-3 text-xs text-center text-emerald-800 font-semibold select-none">
                          Semua siswa hadir (Nihil Absensi).
                        </div>
                      )}
                    </>
                  );
                })()}

                {historyDetailJournal.notes && (
                  <div className="bg-amber-50 border border-amber-200/60 p-3.5 rounded-xl text-xs text-amber-900 font-medium leading-relaxed">
                    <strong className="text-amber-800 font-extrabold block mb-1">Catatan Khusus Pembelajaran KBM:</strong>
                    &ldquo;{historyDetailJournal.notes}&rdquo;
                  </div>
                )}
              </div>

              <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-between items-center flex-wrap gap-2 select-none">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedJournalToPrint(historyDetailJournal);
                    setHistoryDetailJournal(null);
                  }}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shadow-sm"
                >
                  <Printer size={13} />
                  <span>Cetak PDF / Print</span>
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryDetailJournal(null)}
                  className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer shadow-sm border border-slate-950"
                >
                  Tutup Rincian
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Jurnal KBM & Presensi Modal */}
      <AnimatePresence>
        {isEditModalOpen && editingJournal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-md no-print p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 15 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 15 }}
              className="bg-slate-50 w-full max-w-6xl rounded-3xl overflow-hidden shadow-2xl flex flex-col my-8 max-h-[90vh]"
            >
              {/* Header */}
              <div className="px-6 py-4 border-b border-slate-200 bg-white flex items-center justify-between">
                <div className="text-left animate-fade-in">
                  <span className="px-2 py-0.5 bg-amber-100 text-amber-850 font-extrabold text-[9px] rounded-full uppercase tracking-wider">
                    Mode Edit Jurnal KBM Mapel
                  </span>
                  <h3 className="font-extrabold text-slate-950 text-base mt-0.5">
                    Edit Jurnal & Presensi Kelas {editingJournal.className}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditModalOpen(false);
                    setEditingJournal(null);
                  }}
                  className="p-1 px-2.5 text-slate-400 hover:text-slate-800 font-bold transition-all hover:bg-slate-100 rounded-lg cursor-pointer text-xs"
                >
                  Batal
                </button>
              </div>

              {/* Form Content Scrollable */}
              <div className="flex-1 overflow-y-auto p-6 flex flex-col lg:grid lg:grid-cols-12 gap-6">
                
                {/* Left side: Meta details */}
                <div className="lg:col-span-4 flex flex-col gap-4 text-left">
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col gap-3.5 shadow-2xs">
                    <h4 className="font-bold text-slate-900 text-xs border-b border-slate-100 pb-2 flex items-center gap-1.5 font-sans font-black">
                      <FileText size={14} className="text-amber-600" />
                      Detail KBM / Pelajaran
                    </h4>

                    {/* Subject/Class Info (Readonly) */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-black text-slate-400 uppercase">Mata Pelajaran & Kelas</label>
                      <div className="px-3 py-2 bg-slate-50 border border-slate-150 rounded-xl font-extrabold text-xs text-slate-700">
                        {editingJournal.subject} - Kelas {editingJournal.className}
                      </div>
                    </div>

                    {/* Tanggal KBM */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase">Tanggal KBM</label>
                      <input
                        type="date"
                        value={editDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditDate(val);
                          setEditSemester(getSemesterFromDate(val));
                        }}
                        className="px-3 py-2 border border-slate-200 focus:outline-none focus:border-slate-800 rounded-xl font-bold text-xs text-slate-800 bg-white"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      {/* Fase */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase">Fase</label>
                        <select
                          value={editFase}
                          onChange={(e) => setEditFase(e.target.value)}
                          className="px-2 py-1.5 border border-slate-200 rounded-xl font-bold text-xs text-slate-850 bg-white cursor-pointer"
                        >
                          <option value="A">Fase A (Kls 1-2)</option>
                          <option value="B">Fase B (Kls 3-4)</option>
                          <option value="C">Fase C (Kls 5-6)</option>
                          <option value="D">Fase D (Kls 7-9)</option>
                          <option value="E">Fase E (Kls 10)</option>
                          <option value="F">Fase F (Kls 11-12)</option>
                        </select>
                      </div>

                      {/* Semester */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase">Semester</label>
                        <select
                          value={editSemester}
                          onChange={(e) => setEditSemester(e.target.value)}
                          className="px-2 py-1.5 border border-slate-200 rounded-xl font-bold text-xs text-slate-850 bg-white cursor-pointer"
                        >
                          <option value="Ganjil">Ganjil</option>
                          <option value="Genap">Genap</option>
                        </select>
                      </div>
                              <div className="grid grid-cols-3 gap-2">
                      {/* Jam Ke */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase">Jam Ke</label>
                        <input
                          type="text"
                          value={editJamKe}
                          onChange={(e) => setEditJamKe(e.target.value)}
                          placeholder="e.g. 1"
                          className="px-2 py-1.5 border border-slate-200 focus:outline-none focus:border-slate-800 rounded-xl font-bold text-xs text-slate-800 text-center bg-white"
                        />
                      </div>

                      {/* Pertemuan Ke */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase">Pertemuan Ke</label>
                        <select
                          value={editPertemuanKe}
                          onChange={(e) => setEditPertemuanKe(e.target.value)}
                          className="px-2 py-1.5 border border-slate-200 rounded-xl font-bold text-xs text-slate-800 bg-white cursor-pointer"
                        >
                          <option value="">Pilih</option>
                          {Array.from({ length: 100 }, (_, i) => i + 1).map((num) => (
                            <option key={num} value={String(num)}>{num}</option>
                          ))}
                        </select>
                      </div>

                      {/* Alokasi Waktu */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase">Alokasi Waktu (JP)</label>
                        <select
                          value={editAlokasiWaktu}
                          onChange={(e) => setEditAlokasiWaktu(e.target.value)}
                          className="px-2 py-1.5 border border-slate-200 rounded-xl font-bold text-xs text-slate-800 bg-white cursor-pointer"
                        >
                          <option value="">Pilih</option>
                          {Array.from({ length: 100 }, (_, i) => i + 1).map((num) => (
                            <option key={num} value={String(num)}>{num} JP</option>
                          ))}
                        </select>
                      </div>
                    </div>             </div>

                    {/* Materi KBM / Topik Pembelajaran */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase">Materi KBM / Topik</label>
                      <input
                        type="text"
                        value={editTopic}
                        onChange={(e) => setEditTopic(e.target.value)}
                        placeholder="e.g. Aljabar Linier & Matriks"
                        className="px-3 py-2 border border-slate-200 focus:outline-none focus:border-slate-800 rounded-xl font-semibold text-xs text-slate-850 bg-white"
                      />
                    </div>

                    {/* Tujuan Pembelajaran */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase">Tujuan Pembelajaran</label>
                      <textarea
                        value={editTujuanPembelajaran}
                        onChange={(e) => setEditTujuanPembelajaran(e.target.value)}
                        placeholder="Siswa dapat mendeskripsikan dan menyelesaikan..."
                        rows={2}
                        className="px-3 py-2 border border-slate-200 focus:outline-none focus:border-slate-800 rounded-xl font-semibold text-xs text-slate-850 resize-none font-sans bg-white"
                      />
                    </div>

                    {/* Pencapaian KKTP */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase">Pecapaian KKTP</label>
                      <select
                        value={editPencapaianKktp}
                        onChange={(e) => setEditPencapaianKktp(e.target.value)}
                        className="px-2 py-1.5 border border-slate-200 rounded-xl font-bold text-xs text-slate-800 bg-white cursor-pointer"
                      >
                        <option value="Tercapai">Tercapai</option>
                        <option value="Sebagian Tercapai">Sebagian Tercapai</option>
                        <option value="Belum Tercapai">Belum Tercapai</option>
                      </select>
                    </div>

                    {/* Catatan KBM Tambahan */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase">Catatan Tambahan</label>
                      <textarea
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Hambatan, penugasan, atau rekap khusus..."
                        rows={2}
                        className="px-3 py-2 border border-slate-200 focus:outline-none focus:border-slate-800 rounded-xl font-semibold text-xs text-slate-850 resize-none font-sans bg-white"
                      />
                    </div>

                    {/* Update Action Button */}
                    <button
                      type="button"
                      onClick={handleUpdateJournal}
                      disabled={isSavingEdit}
                      className="w-full mt-2 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:bg-slate-100 disabled:text-slate-400 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer shadow-md shadow-amber-50 border border-amber-700 flex items-center justify-center gap-1.5"
                    >
                      {isSavingEdit ? (
                        <>
                          <Loader2 size={13} className="animate-spin" />
                          <span>Menyimpan Perubahan...</span>
                        </>
                      ) : (
                        <>
                          <Save size={13} />
                          <span>Perbarui Jurnal & Absensi</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Right side: Student list for attendance */}
                <div className="lg:col-span-8 flex flex-col gap-4 text-left">
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex-1 flex flex-col">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4 select-none flex-wrap gap-2">
                      <div>
                        <h4 className="font-extrabold text-slate-950 text-xs flex items-center gap-1.5 font-sans font-black">
                          <Users size={14} className="text-amber-600" />
                          Presensi KBM Siswa (Kelas {editingJournal.className})
                        </h4>
                        <p className="text-[10px] text-slate-450 mt-0.5 font-medium">Ubah status kehadiran siswa untuk jam pelajaran ini.</p>
                      </div>

                      {/* Quick Bulk actions */}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const newMap: Record<string, { status: string; notes: string }> = {};
                            students
                              .filter(s => s.class && s.class.toLowerCase() === editingJournal.className.toLowerCase())
                              .forEach(s => {
                                newMap[s.id] = { status: 'Hadir', notes: '' };
                              });
                            setEditDailyStatusMap(newMap);
                          }}
                          className="px-2 py-1 text-[10px] font-bold bg-slate-50 text-slate-600 border border-slate-200 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 rounded-lg cursor-pointer transition-all animate-fade-in"
                        >
                          Hadir Semua
                        </button>
                      </div>
                    </div>

                    {/* Scrollable list/table of students */}
                    <div className="flex-1 overflow-y-auto max-h-[50vh] pr-1">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {students
                          .filter(s => s.class && s.class.toLowerCase() === editingJournal.className.toLowerCase())
                          .sort((a, b) => a.name.localeCompare(b.name))
                          .map((student, idx) => {
                            const currentRecord = editDailyStatusMap[student.id] || { status: 'Hadir', notes: '' };
                            return (
                              <div
                                key={student.id}
                                className={`p-3 border rounded-xl transition-all flex flex-col gap-2 bg-slate-50/30 ${
                                  currentRecord.status === 'Hadir' ? 'border-slate-200 focus-within:border-slate-500' :
                                  currentRecord.status === 'Terlambat' ? 'border-amber-250 bg-amber-50/10' :
                                  currentRecord.status === 'Sakit' ? 'border-yellow-250 bg-yellow-50/10' :
                                  currentRecord.status === 'Izin' ? 'border-blue-250 bg-blue-50/10' :
                                  'border-rose-250 bg-rose-50/10'
                                }`}
                              >
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-2">
                                    <span className="w-5 h-5 rounded-full bg-slate-200 text-slate-800 font-extrabold text-[10px] flex items-center justify-center select-none font-mono font-black">
                                      {idx + 1}
                                    </span>
                                    <div className="text-left">
                                      <p className="font-extrabold text-xs text-slate-900 leading-tight font-black">
                                        {student.name}
                                      </p>
                                      <p className="text-[10px] text-slate-400 font-bold font-mono uppercase font-black">
                                        NISN: {student.nisn || student.id}
                                      </p>
                                    </div>
                                  </div>
                                </div>

                                {/* Status Radio Buttons */}
                                <div className="grid grid-cols-5 gap-1 select-none">
                                  {(['Hadir', 'Terlambat', 'Sakit', 'Izin', 'Alpa'] as const).map(st => (
                                    <button
                                      key={st}
                                      type="button"
                                      onClick={() => {
                                        setEditDailyStatusMap(prev => ({
                                          ...prev,
                                          [student.id]: {
                                            ...prev[student.id],
                                            status: st
                                          }
                                        }));
                                      }}
                                      className={`py-1 text-[10px] font-extrabold rounded-lg border transition-all text-center cursor-pointer font-black ${
                                        currentRecord.status === st
                                          ? st === 'Hadir' ? 'bg-emerald-600 border-emerald-700 text-white shadow-xs' :
                                            st === 'Terlambat' ? 'bg-amber-500 border-amber-600 text-white shadow-xs' :
                                            st === 'Sakit' ? 'bg-yellow-500 border-yellow-600 text-white shadow-xs' :
                                            st === 'Izin' ? 'bg-blue-600 border-blue-700 text-white shadow-xs' :
                                            'bg-rose-600 border-rose-700 text-white shadow-xs'
                                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                      }`}
                                    >
                                      {st}
                                    </button>
                                  ))}
                                </div>

                                {/* Attendance Notes */}
                                <input
                                  type="text"
                                  placeholder="Keterangan (misal: Surat Sakit, telat 10m)..."
                                  value={currentRecord.notes || ''}
                                  onChange={(e) => {
                                    setEditDailyStatusMap(prev => ({
                                      ...prev,
                                      [student.id]: {
                                        ...prev[student.id],
                                        notes: e.target.value
                                      }
                                    }));
                                  }}
                                  className="px-2.5 py-1.5 border border-slate-200 focus:outline-none focus:border-slate-800 rounded-lg text-[10.5px] font-semibold text-slate-700 bg-white"
                                />
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  </div>
                </div>

              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Visual Checklist / Success Animation Modal */}
      <AnimatePresence>
        {showSuccessCheck && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-md no-print p-4">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              transition={{ type: 'spring', damping: 25, stiffness: 350 }}
              className="bg-white rounded-3xl p-6 shadow-2xl border border-slate-150 flex flex-col items-center max-w-sm w-full text-center relative overflow-hidden"
            >
              {/* Subtle green pattern background */}
              <div className="absolute top-0 inset-x-0 h-2 bg-gradient-to-r from-emerald-400 via-teal-500 to-indigo-600" />
              <div className="absolute -right-12 -top-12 w-32 h-32 bg-emerald-50 rounded-full opacity-40 pointer-events-none" />
              <div className="absolute -left-12 -bottom-12 w-32 h-32 bg-slate-50 rounded-full opacity-40 pointer-events-none" />

              {/* Draw-in animated SVG checkmark */}
              <div className="w-20 h-20 rounded-full bg-emerald-50/80 border border-emerald-100 flex items-center justify-center mb-5 mt-2 shadow-inner">
                <svg className="w-11 h-11 text-emerald-600" viewBox="0 0 52 52" fill="none" stroke="currentColor">
                  <motion.circle 
                    cx="26" 
                    cy="26" 
                    r="23" 
                    strokeWidth="3.5" 
                    stroke="currentColor" 
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.5, ease: "easeInOut" }}
                  />
                  <motion.path 
                    d="M16 27l7 7 15-15" 
                    strokeWidth="4.5" 
                    strokeLinecap="round" 
                    strokeLinejoin="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.4, delay: 0.4, ease: "easeOut" }}
                  />
                </svg>
              </div>

              <h3 className="font-extrabold text-slate-950 text-base subpixel-antialiased tracking-tight">
                Jurnal KBM Berhasil Disimpan!
              </h3>
              <p className="text-slate-500 text-[11px] leading-relaxed mt-2 px-1">
                Jurnal pembelajaran dan rekap absensi KBM mapel <span className="font-extrabold text-slate-800">{currentTeacher.subject}</span> di <span className="font-extrabold text-slate-800">Kelas {selectedClass}</span> tanggal <span className="font-bold text-slate-800">{new Date(selectedDate).toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' })}</span> telah disimpan & disinkronkan.
              </p>

              {/* Micro stats review */}
              <div className="mt-5 w-full bg-slate-50/80 border border-slate-100 rounded-2xl p-3.5 flex flex-col gap-2 relative z-10 text-xs">
                <div className="flex justify-between items-center text-slate-650">
                  <span className="font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    Hadir / Terlambat
                  </span>
                  <span className="font-black text-slate-900 font-sans">
                    {currentDailyStats.hadir + currentDailyStats.terlambat} Murid
                  </span>
                </div>
                <div className="flex justify-between items-center text-slate-650">
                  <span className="font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-sky-500" />
                    Sakit / Izin
                  </span>
                  <span className="font-black text-slate-900 font-sans">
                    {currentDailyStats.sakit + currentDailyStats.izin} Murid
                  </span>
                </div>
                <div className="flex justify-between items-center text-slate-650">
                  <span className="font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-500" />
                    Tanpa Keterangan
                  </span>
                  <span className="font-black text-rose-650 font-sans">
                    {currentDailyStats.alpa} Murid
                  </span>
                </div>
                <div className="border-t border-slate-200/60 my-0.5 pt-1.5 flex justify-between items-center text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                  <span>Total Partisipan</span>
                  <span className="font-black font-sans">{currentDailyStats.total} Anak</span>
                </div>
              </div>

              <motion.button
                whileTap={{ scale: 0.97 }}
                onClick={() => setShowSuccessCheck(false)}
                className="mt-6 w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer shadow-md border border-slate-950 flex items-center justify-center gap-2 relative z-10"
              >
                <Check size={14} className="stroke-[3px]" />
                Selesai & Tutup
              </motion.button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL VISUALISASI KHUSUS SIMPAN NILAI (BERBEDA DARI ABSENSI) */}
      <AnimatePresence>
        {showGradeSuccessModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-md no-print p-4">
            <motion.div
              initial={{ scale: 0.85, opacity: 0, y: 15 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.85, opacity: 0, y: 15 }}
              transition={{ type: 'spring', damping: 24, stiffness: 320 }}
              className="bg-white rounded-3xl p-6 sm:p-7 shadow-2xl border border-indigo-100 flex flex-col items-center max-w-sm w-full text-center relative overflow-hidden"
            >
              {/* Vibrant Indigo-Purple Gradient Bar */}
              <div className="absolute top-0 inset-x-0 h-2.5 bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600" />
              <div className="absolute -right-10 -top-10 w-36 h-36 bg-indigo-100 rounded-full opacity-50 blur-xl pointer-events-none" />
              <div className="absolute -left-10 -bottom-10 w-36 h-36 bg-violet-100 rounded-full opacity-50 blur-xl pointer-events-none" />

              {/* Distinct Badge & Animated Icon: Indigo Ring with Award/Sparkles */}
              <div className="relative mb-4 mt-2">
                <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-200 rotate-3">
                  <motion.div
                    initial={{ rotate: -25, scale: 0.5 }}
                    animate={{ rotate: -3, scale: 1 }}
                    transition={{ type: 'spring', damping: 15, stiffness: 200, delay: 0.1 }}
                  >
                    <Award size={40} className="text-white drop-shadow-sm" />
                  </motion.div>
                </div>
                {/* Floating MySQL Live Badge */}
                <motion.div 
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ delay: 0.35, type: 'spring' }}
                  className="absolute -bottom-2 -right-2 px-2 py-0.5 bg-emerald-600 text-white text-[9px] font-black uppercase tracking-wider rounded-full shadow-sm flex items-center gap-1 border border-white"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />
                  MySQL
                </motion.div>
              </div>

              {/* Title & Distinct Content */}
              <h3 className="font-black text-slate-900 text-lg subpixel-antialiased tracking-tight">
                Nilai Berhasil Tersimpan!
              </h3>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-indigo-50 border border-indigo-100/80 rounded-full text-[10px] font-bold text-indigo-700 mt-2">
                <Sparkles size={11} className="text-indigo-600" />
                <span>Langsung ke Database MySQL</span>
              </div>

              <p className="text-slate-600 text-xs leading-relaxed mt-2.5 px-1">
                Data penilaian mata pelajaran <strong className="text-slate-900">{gradeSuccessSummary?.subject || selectedSubject}</strong> untuk <strong className="text-slate-900">Kelas {gradeSuccessSummary?.className || selectedGradeClass}</strong> telah berhasil diperbarui dan dikunci secara permanen.
              </p>

              {/* Detail Ringkasan Nilai */}
              <div className="mt-4 w-full bg-gradient-to-b from-slate-50 to-indigo-50/30 border border-slate-200/80 rounded-2xl p-3.5 flex flex-col gap-2 relative z-10 text-xs">
                <div className="flex justify-between items-center text-slate-600">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Users size={13} className="text-indigo-600" />
                    Murid Ternilai
                  </span>
                  <span className="font-black text-slate-900 font-sans">
                    {gradeSuccessSummary?.count || gradingClassStudents.length} Siswa
                  </span>
                </div>
                <div className="flex justify-between items-center text-slate-600">
                  <span className="font-semibold flex items-center gap-1.5">
                    <BookOpen size={13} className="text-violet-600" />
                    Format Kurikulum
                  </span>
                  <span className="font-black text-indigo-700 font-sans">
                    Kurikulum Merdeka
                  </span>
                </div>
                <div className="border-t border-slate-200/80 my-0.5 pt-1.5 flex justify-between items-center text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                  <span>Status Penyimpanan</span>
                  <span className="font-black text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 size={11} />
                    MySQL Database OK
                  </span>
                </div>
              </div>

              {/* Action Button with Distinct Violet/Indigo Theme */}
              <motion.button
                whileTap={{ scale: 0.97 }}
                onClick={() => setShowGradeSuccessModal(false)}
                className="mt-5 w-full py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer shadow-md shadow-indigo-200 flex items-center justify-center gap-2 relative z-10"
              >
                <Check size={14} className="stroke-[3px]" />
                Lanjutkan
              </motion.button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL PRINT OUT JURNAL INDIVIDUAL (SUBJECT TEACHER) */}
      <AnimatePresence>
        {selectedJournalToPrint && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs no-print p-4 overflow-y-auto">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl p-6 shadow-2xl border border-slate-200 max-w-4xl w-full text-slate-900 flex flex-col gap-4 relative my-8"
            >
              <div className="flex justify-between items-center pb-3 border-b border-slate-100 flex-wrap gap-2 select-none">
                <div className="flex items-center gap-2">
                  <Printer size={18} className="text-indigo-600" />
                  <span className="font-extrabold text-slate-800 text-sm">Pratinjau PDF Jurnal Pembelajaran KBM</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs uppercase tracking-wider rounded-lg border border-indigo-700 cursor-pointer shadow-xs transition-colors flex items-center gap-1.5"
                  >
                    <Printer size={13} />
                    <span>Cetak Jurnal (PDF)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedJournalToPrint(null)}
                    className="px-3 py-1 border border-slate-200 hover:bg-slate-100 text-slate-605 font-bold rounded-lg text-xs uppercase cursor-pointer transition-all"
                  >
                    Tutup
                  </button>
                </div>
              </div>

              {/* Core report print canvas section */}
              <div className="overflow-y-auto pr-1 max-h-[70vh]">
                <div id="print-report-section" className="bg-white text-slate-950 p-6 rounded-lg font-sans border border-slate-150 flex flex-col gap-6 text-[11px] leading-relaxed relative text-left">
                  
                  {/* Official School Header - Kop Surat */}
                  {schoolIdentity?.letterhead ? (
                    <div className="w-full border-b-4 border-double border-slate-900 pb-2 flex flex-col items-center text-left select-none">
                      <img 
                        src={schoolIdentity.letterhead} 
                        className="w-full h-auto block" 
                        alt="Kop Surat" 
                        referrerPolicy="no-referrer"
                      />
                      <div className="w-full text-right font-mono mt-1 text-[8px] text-slate-400 flex justify-between items-center">
                        <span className="text-[9px] font-black text-slate-800">DOKUMEN JURNAL PEMBELAJARAN (KBM)</span>
                        <span>Diunduh: {new Date().toLocaleDateString('id-ID')}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="border-b-4 border-double border-slate-900 pb-3 flex justify-between items-center gap-4 text-left">
                      <div className="flex items-center gap-3">
                        {schoolIdentity?.logo && (
                          <img 
                            src={schoolIdentity.logo} 
                            className="w-12 h-12 object-contain" 
                            alt="Logo" 
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <div className="flex flex-col gap-0.5 text-left font-sans">
                          <span className="text-sm font-black uppercase tracking-wider text-slate-900">{schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}</span>
                          <span className="text-[10px] text-slate-500 uppercase tracking-widest font-bold leading-none block">{schoolIdentity?.subheading || "Lembaga Pendidikan Maarif Nahdlatul Ulama"}</span>
                          <span className="text-[9px] text-slate-400 block font-semibold mt-1">{schoolIdentity?.accreditation || "Terakreditasi A"} &bull; {schoolIdentity?.address || "Pasuruan, Jawa Timur, Indonesia"}</span>
                        </div>
                      </div>
                      <div className="text-right flex flex-col gap-0.5 font-mono shrink-0">
                        <span className="text-xs font-black text-slate-800">DOKUMEN RESMI</span>
                        <span className="text-[8px] text-slate-400 block mt-1">Dihasilkan: {new Date().toLocaleDateString('id-ID')}</span>
                      </div>
                    </div>
                  )}

                  {/* Title of Document */}
                  <div className="text-center my-1 text-slate-900">
                    <h2 className="text-base font-extrabold uppercase tracking-widest text-slate-950 font-sans">
                      JURNAL MENGAJAR GURU
                    </h2>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 font-mono mt-0.5">
                      TAHUN PELAJARAN {(schoolIdentity?.activeAcademicYear || '2026/2027').replace('/', ' / ')}
                    </h3>
                  </div>

                  {/* Meta Information Field */}
                  <div className="grid grid-cols-2 gap-x-8 text-[11px] border border-slate-300 p-4 rounded-xl bg-slate-50/10 font-sans select-none text-slate-900">
                    <div className="flex flex-col gap-1.5">
                      <div className="grid grid-cols-[110px_10px_1fr]">
                        <span className="font-semibold text-slate-500">Mata Pelajaran</span>
                        <span>:</span>
                        <span className="font-black text-slate-1000">{selectedJournalToPrint.subject}</span>
                      </div>
                      <div className="grid grid-cols-[110px_10px_1fr]">
                        <span className="font-semibold text-slate-500">Kelas/Semester</span>
                        <span>:</span>
                        <span className="font-black text-slate-1000">Kelas {selectedJournalToPrint.className} / {selectedJournalToPrint.semester || getSemesterFromDate(selectedJournalToPrint.date)}</span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="grid grid-cols-[110px_10px_1fr]">
                        <span className="font-semibold text-slate-500">Fase</span>
                        <span>:</span>
                        <span className="font-black text-slate-1000">{selectedJournalToPrint.fase || "D"}</span>
                      </div>
                      <div className="grid grid-cols-[110px_10px_1fr]">
                        <span className="font-semibold text-slate-500">Alokasi Waktu</span>
                        <span>:</span>
                        <span className="font-black text-slate-1000">{selectedJournalToPrint.alokasiWaktu || "2 JP"}</span>
                      </div>
                    </div>
                  </div>

                  {/* Indonesian Printed Reference Jurnal Mengajar Guru Table */}
                  <div className="w-full">
                    <table className="w-full border-collapse border border-slate-900 text-[10px] text-slate-950">
                      <thead>
                        <tr className="bg-slate-100 font-bold uppercase tracking-wider text-slate-900 text-center select-none">
                          <th className="border border-slate-900 px-2 py-3 text-[10px]" style={{ width: '12%', border: '1px solid #000' }}>Hari / Tanggal</th>
                          <th className="border border-slate-900 px-1 py-3 text-[9px]" style={{ width: '6%', border: '1px solid #000' }}>Jam Ke</th>
                          <th className="border border-slate-900 px-1 py-3 text-[9px]" style={{ width: '6%', border: '1px solid #000' }}>JP</th>
                          <th className="border border-slate-900 px-1 py-3 text-[9px]" style={{ width: '7%', border: '1px solid #000' }}>Pertemuan Ke</th>
                          <th className="border border-slate-900 px-2.5 py-3 text-[10px]" style={{ width: '23%', border: '1px solid #000' }}>Tujuan Pembelajaran</th>
                          <th className="border border-slate-900 px-2.5 py-3 text-[10px]" style={{ width: '23%', border: '1px solid #000' }}>Materi Pembelajaran</th>
                          <th className="border border-slate-900 px-1.5 py-3 text-[9px]" style={{ width: '8%', border: '1px solid #000' }}>Pencapaian KKTP</th>
                          <th className="border border-slate-900 px-1.5 py-3 text-[10px]" style={{ width: '15%', border: '1px solid #000' }}>Rekap Presensi KBM</th>
                          <th className="border border-slate-900 px-2 py-3 text-[10px]" style={{ width: '10%', border: '1px solid #000' }}>Keterangan</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="align-top">
                          <td className="border border-slate-900 text-center px-1.5 py-2.5 font-bold" style={{ border: '1px solid #000' }}>
                            {(() => {
                              if (!selectedJournalToPrint.date) return '-';
                              try {
                                const d = new Date(selectedJournalToPrint.date);
                                return isNaN(d.getTime()) ? selectedJournalToPrint.date : d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
                              } catch {
                                return selectedJournalToPrint.date;
                              }
                            })()}
                          </td>
                          <td className="border border-slate-900 text-center px-1 py-2.5 font-mono" style={{ border: '1px solid #000' }}>
                            {selectedJournalToPrint.jamKe || "-"}
                          </td>
                          <td className="border border-slate-900 text-center px-1 py-2.5 font-mono" style={{ border: '1px solid #000' }}>
                            {selectedJournalToPrint.alokasiWaktu || "-"}
                          </td>
                          <td className="border border-slate-900 text-center px-1 py-2.5 font-mono" style={{ border: '1px solid #000' }}>
                            {selectedJournalToPrint.pertemuanKe || "-"}
                          </td>
                          <td className="border border-slate-900 px-2.5 py-2.5 text-justify leading-relaxed whitespace-pre-wrap" style={{ border: '1px solid #000' }}>
                            {selectedJournalToPrint.tujuanPembelajaran || "Siswa memahami materi pokok bahasan baru."}
                          </td>
                          <td className="border border-slate-900 px-2.5 py-2.5 text-justify leading-relaxed font-extrabold text-slate-900" style={{ border: '1px solid #000' }}>
                            {selectedJournalToPrint.topic}
                          </td>
                          <td className="border border-slate-900 text-center px-1.5 py-2.5 font-bold" style={{ border: '1px solid #000' }}>
                            {selectedJournalToPrint.pencapaianKktp || "Tercapai"}
                          </td>
                          
                          {/* Absensi sub-table renderer reconstituted as a recap summary */}
                          <td className="border border-slate-900 px-2 py-2.5 text-center font-mono" style={{ border: '1px solid #000' }}>
                            {(() => {
                              const printAtt = Array.isArray(selectedJournalToPrint.attendance) 
                                ? selectedJournalToPrint.attendance 
                                : Array.isArray((selectedJournalToPrint as any).attendanceData) 
                                  ? (selectedJournalToPrint as any).attendanceData 
                                  : [];
                              const total = printAtt.length;
                              const h = printAtt.filter((a: any) => a.status === 'Hadir' || a.status === 'Terlambat').length;
                              const s = printAtt.filter((a: any) => a.status === 'Sakit').length;
                              const i = printAtt.filter((a: any) => a.status === 'Izin').length;
                              const a = printAtt.filter((a: any) => a.status === 'Alpa').length;

                              return (
                                <div className="text-[8px] leading-tight flex flex-col items-center">
                                  <span className="font-bold">Total: {total}</span>
                                  <span className="text-emerald-750 font-bold">H: {h}</span>
                                  {s > 0 && <span className="text-amber-600 font-medium">S: {s}</span>}
                                  {i > 0 && <span className="text-blue-600 font-medium">I: {i}</span>}
                                  {a > 0 && <span className="text-rose-600 font-bold">A: {a}</span>}
                                </div>
                              );
                            })()}
                          </td>

                          <td className="border border-slate-900 px-2 py-2.5 text-justify text-[9px] text-slate-600 italic leading-relaxed" style={{ border: '1px solid #000' }}>
                            {selectedJournalToPrint.notes || "-"}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Signatures section */}
                  <div className="grid grid-cols-2 gap-8 mt-12 mb-4 text-center">
                    <div className="flex flex-col items-center">
                      <span className="text-[10px] text-slate-500">Mengetahui,</span>
                      <span className="text-xs font-bold text-slate-800 mt-0.5">Kepala Sekolah {schoolIdentity?.name || "SMP Maarif NU Pandaan"}</span>
                      <div className="h-16" />
                      <span className="text-xs font-bold text-slate-900 border-b border-slate-900 pb-0.5 min-w-[180px]">{schoolIdentity?.principal || "H. Achmad Fauzi, M.Pd"}</span>
                      <span className="text-[8px] text-slate-400 font-mono mt-0.5">KEPALA SEKOLAH</span>
                    </div>

                    <div className="flex flex-col items-center">
                      <span className="text-[10px] text-slate-500">Tanda Tangan,</span>
                      <span className="text-xs font-bold text-slate-800 mt-0.5">Guru Mata Pelajaran</span>
                      <div className="h-16" />
                      <span className="text-xs font-bold text-slate-900 border-b border-slate-900 pb-0.5 min-w-[180px]">{selectedJournalToPrint.teacherName}</span>
                      <span className="text-[8px] text-slate-400 font-mono mt-0.5">GURU MATA PELAJARAN</span>
                    </div>
                  </div>

                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL IMPORT EXCEL PENILAIAN */}
      <AnimatePresence>
        {showExcelModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-md no-print p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl overflow-hidden shadow-2xl border border-slate-150 flex flex-col max-w-4xl w-full text-left relative"
            >
              {/* Modal Header */}
              <div className="px-6 py-4 bg-emerald-700 text-white flex justify-between items-center select-none">
                <div>
                  <h4 className="font-extrabold text-sm uppercase text-white tracking-wider flex items-center gap-2">
                    <FileText size={16} />
                    Import Nilai Kurikulum Merdeka dari MS Excel
                  </h4>
                  <p className="text-[11px] text-emerald-100 mt-0.5">
                    Memetakan data baris spreadsheet secara pintar berdasar NIS atau Nama Siswa.
                  </p>
                </div>
                <button
                  onClick={() => setShowExcelModal(false)}
                  className="p-1.5 hover:bg-emerald-800 rounded-lg text-emerald-100 hover:text-white transition-all cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>

              {/* Modal Content */}
              <div className="p-6 overflow-y-auto max-h-[75vh] flex flex-col gap-4">
                {/* Instructions */}
                <div className="bg-emerald-50 border border-emerald-150 rounded-2xl p-4 text-[11px] leading-relaxed text-emerald-900 flex flex-col gap-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-200/60 pb-2">
                    <div>
                      <span className="font-black text-xs block">Panduan Penggunaan Template Excel (Format Terbaru):</span>
                      <p className="text-[10px] text-emerald-700 mt-0.5">Mendukung format terbaru Kurikulum Merdeka (TP1-TP4 Tugas, UH, Kokurikuler, PTS, PAS)</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadExcelTemplate}
                      className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs rounded-xl shadow-xs transition-colors flex items-center gap-1.5 shrink-0 self-start sm:self-auto cursor-pointer"
                    >
                      <Download size={13} />
                      <span>Unduh Template Excel Baru</span>
                    </button>
                  </div>

                  <ol className="list-decimal pl-4 flex flex-col gap-1">
                    <li>Gunakan software <strong>MS Excel</strong> atau <strong>Google Sheets</strong>.</li>
                    <li>
                      Urutan kolom format terbaru:
                      <div className="py-1.5 px-2.5 border border-emerald-200 bg-emerald-100/50 rounded-lg font-mono text-[9px] mt-1 text-slate-800 overflow-x-auto">
                        No | NIS | Nama | TP1_Tugas | TP1_UH | TP2_Tugas | TP2_UH | TP3_Tugas | TP3_UH | TP4_Tugas | TP4_UH | Kokurikuler | PTS | PAS
                      </div>
                    </li>
                    <li>Sistem mendeteksi siswa secara cerdas berdasarkan <strong>NIS</strong> atau <strong>Nama Lengkap</strong> yang sesuai di kelas terpilih.</li>
                    <li>Cukup blok tabel nilai di Excel Anda, tekan <strong>Ctrl+C</strong> (salin), lalu tekan <strong>Ctrl+V</strong> (tempel) di kotak teks di bawah ini.</li>
                    <li><strong>Mode Aman (Anti-Timpa):</strong> Kolom yang dikosongkan pada file import <strong>tidak akan menghapus</strong> nilai yang sudah terinput sebelumnya (hanya kolom yang terisi angka yang akan diperbarui).</li>
                  </ol>
                </div>

                {/* Upload or Area Input */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Metode Tempel Data (Copy-Paste) atau Unggah Berkas (.xlsx, .xls, .csv)</span>
                    <label className="text-xs text-indigo-600 hover:text-indigo-800 font-bold cursor-pointer">
                      <span>📁 Unggah Berkas Excel / CSV</span>
                      <input
                        type="file"
                        accept=".xlsx,.xls,.csv,.tsv,.txt"
                        className="hidden"
                        onChange={handleFileUpload}
                      />
                    </label>
                  </div>
                  <textarea
                    rows={8}
                    value={excelPasteContent}
                    onChange={(e) => setExcelPasteContent(e.target.value)}
                    placeholder="No&#9;NIS&#9;Nama Siswa&#9;TP1_Tugas&#9;TP1_UH&#9;TP2_Tugas&#9;TP2_UH&#9;TP3_Tugas&#9;TP3_UH&#9;TP4_Tugas&#9;TP4_UH&#9;Kokurikuler&#9;PTS&#9;PAS&#10;1&#9;24001&#9;Achmad Fauzi&#9;85&#9;80&#9;90&#9;85&#9;88&#9;82&#9;90&#9;86&#9;85&#9;80&#9;85"
                    className="w-full border border-slate-200 focus:border-indigo-600 focus:outline-none rounded-xl p-3 font-mono text-xs bg-slate-50/50 leading-relaxed"
                  />
                </div>

                {excelParseError && (
                  <div className="p-3 bg-rose-50 border border-rose-150 text-rose-800 rounded-xl text-xs font-semibold flex items-center gap-2">
                    <AlertCircle size={14} className="text-rose-600 shrink-0" />
                    <span>{excelParseError}</span>
                  </div>
                )}

                {/* Parse Action Button */}
                <div className="flex justify-start">
                  <button
                    type="button"
                    onClick={handleImportExcelData}
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs tracking-wider rounded-xl transition-all cursor-pointer"
                  >
                    PROSES & COCOKKAN DATA EXCEL
                  </button>
                </div>

                {/* Matches Preview */}
                {excelParsedPreview.length > 0 && (
                  <div className="border border-slate-200 rounded-2xl overflow-hidden mt-2">
                    <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex justify-between items-center">
                      <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Hasil Pemetaan Siswa ({excelParsedPreview.filter(p=>p.matched).length} matched)</span>
                    </div>
                    <div className="max-h-[220px] overflow-y-auto">
                      <table className="w-full text-[11px] border-collapse text-left">
                        <thead>
                          <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                            <th className="py-2 px-3">NIS</th>
                            <th className="py-2 px-3">Nama Input</th>
                            <th className="py-2 px-2 text-center" title="Tugas / UH">TP1 (T/UH)</th>
                            <th className="py-2 px-2 text-center" title="Tugas / UH">TP2 (T/UH)</th>
                            <th className="py-2 px-2 text-center" title="Tugas / UH">TP3 (T/UH)</th>
                            <th className="py-2 px-2 text-center" title="Tugas / UH">TP4 (T/UH)</th>
                            <th className="py-2 px-2 text-center">PTS/ASTS</th>
                            <th className="py-2 px-2 text-center">PAS/SAS</th>
                            <th className="py-2 px-3 text-right">Status Match</th>
                          </tr>
                        </thead>
                        <tbody>
                          {excelParsedPreview.map((item, idx) => (
                            <tr key={idx} className={`border-b border-slate-100 ${item.matched ? 'bg-emerald-50/30' : 'bg-rose-50/30'}`}>
                              <td className="py-1.5 px-3 font-mono">{item.nis || "-"}</td>
                              <td className="py-1.5 px-3 font-bold text-slate-800">{item.studentName}</td>
                              <td className="py-1.5 px-2 text-center font-mono font-bold text-indigo-900">
                                {item.tp1Tugas1 || item.tp1Uh ? `${item.tp1Tugas1 || '-'}/${item.tp1Uh || '-'}` : '-'}
                              </td>
                              <td className="py-1.5 px-2 text-center font-mono font-bold text-indigo-900">
                                {item.tp2Tugas1 || item.tp2Uh ? `${item.tp2Tugas1 || '-'}/${item.tp2Uh || '-'}` : '-'}
                              </td>
                              <td className="py-1.5 px-2 text-center font-mono font-bold text-indigo-900">
                                {item.tp3Tugas1 || item.tp3Uh ? `${item.tp3Tugas1 || '-'}/${item.tp3Uh || '-'}` : '-'}
                              </td>
                              <td className="py-1.5 px-2 text-center font-mono font-bold text-indigo-900">
                                {item.tp4Tugas1 || item.tp4Uh ? `${item.tp4Tugas1 || '-'}/${item.tp4Uh || '-'}` : '-'}
                              </td>
                              <td className="py-1.5 px-2 text-center font-mono font-bold text-amber-800">{item.pts || "-"}</td>
                              <td className="py-1.5 px-2 text-center font-mono font-bold text-amber-800">{item.pas || "-"}</td>
                              <td className="py-1.5 px-3 text-right">
                                {item.matched ? (
                                  <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-800 font-black text-[9px] rounded-md uppercase">Terdaftar</span>
                                ) : (
                                  <span className="px-1.5 py-0.5 bg-rose-100 text-rose-800 font-black text-[9px] rounded-md uppercase">Tidak Cocok</span>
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

              {/* Modal Footer */}
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-150 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowExcelModal(false)}
                  className="px-4 py-2 border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl font-bold text-xs cursor-pointer transition-all"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isApplyingExcelImport || excelParsedPreview.filter(p => p.matched).length === 0}
                  onClick={applyExcelImportToState}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-xs tracking-wider rounded-xl cursor-pointer transition-all flex items-center gap-1.5"
                >
                  {isApplyingExcelImport ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                  <span>{isApplyingExcelImport ? 'MENYIMPAN IMPORT...' : 'TERAPKAN & SIMPAN NILAI'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL PRINT OUT JURNAL KOLEKTIF / BUKU JOURNAL MENGAJAR GURU */}
      <AnimatePresence>
        {showCollectivePrintModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs no-print p-4 overflow-y-auto">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl p-6 shadow-2xl border border-slate-200 max-w-5xl w-full text-slate-900 flex flex-col gap-4 relative my-8"
            >
              <div className="flex justify-between items-center pb-3 border-b border-slate-100 flex-wrap gap-2 select-none">
                <div className="flex items-center gap-2">
                  <Printer size={18} className="text-indigo-600" />
                  <span className="font-extrabold text-slate-800 text-sm">Pratinjau Buku Jurnal Mengajar Guru (Kolektif)</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs uppercase tracking-wider rounded-lg border border-indigo-700 cursor-pointer shadow-xs transition-colors flex items-center gap-1.5"
                  >
                    <Printer size={13} />
                    <span>Cetak Jurnal (PDF)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCollectivePrintModal(false)}
                    className="px-3 py-1 border border-slate-200 hover:bg-slate-100 text-slate-650 font-bold rounded-lg text-xs uppercase cursor-pointer transition-all"
                  >
                    Tutup
                  </button>
                </div>
              </div>

              {/* Core report print canvas section */}
              <div className="overflow-y-auto pr-1 max-h-[70vh]">
                <div id="print-report-section" className="bg-white text-slate-950 p-6 rounded-lg font-sans border border-slate-150 flex flex-col gap-6 text-[11px] leading-relaxed relative text-left">
                  
                  {/* Official School Header - Kop Surat */}
                  {schoolIdentity?.letterhead ? (
                    <div className="w-full border-b-4 border-double border-slate-900 pb-2 flex flex-col items-center text-left select-none">
                      <img 
                        src={schoolIdentity.letterhead} 
                        className="w-full h-auto block" 
                        alt="Kop Surat" 
                        referrerPolicy="no-referrer"
                      />
                      <div className="w-full text-right font-mono mt-1 text-[8px] text-slate-400 flex justify-between items-center">
                        <span className="text-[9px] font-black text-slate-800">BUKU JURNAL MENGAJAR GURU (KOLEKTIF)</span>
                        <span>Diunduh: {new Date().toLocaleDateString('id-ID')}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="border-b-4 border-double border-slate-900 pb-3 flex justify-between items-center gap-4 text-left">
                      <div className="flex items-center gap-3">
                        {schoolIdentity?.logo && (
                          <img 
                            src={schoolIdentity.logo} 
                            className="w-12 h-12 object-contain" 
                            alt="Logo" 
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <div className="flex flex-col gap-0.5 text-left font-sans">
                          <span className="text-sm font-black uppercase tracking-wider text-slate-900">{schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}</span>
                          <span className="text-[10px] text-slate-500 uppercase tracking-widest font-bold leading-none block">{schoolIdentity?.subheading || "Lembaga Pendidikan Maarif Nahdlatul Ulama"}</span>
                          <span className="text-[9px] text-slate-400 block font-semibold mt-1">{schoolIdentity?.accreditation || "Terakreditasi A"} &bull; {schoolIdentity?.address || "Pasuruan, Jawa Timur, Indonesia"}</span>
                        </div>
                      </div>
                      <div className="text-right flex flex-col gap-0.5 font-mono shrink-0">
                        <span className="text-xs font-black text-slate-800">LOG MENGAJAR RESMI</span>
                        <span className="text-[8px] text-slate-400 block mt-1">Dihasilkan: {new Date().toLocaleDateString('id-ID')}</span>
                      </div>
                    </div>
                  )}

                  {/* Title of Document */}
                  <div className="text-center my-1 text-slate-900">
                    <h2 className="text-base font-extrabold uppercase tracking-widest text-slate-950 font-sans">
                      JURNAL MENGAJAR GURU
                    </h2>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 font-mono mt-0.5">
                      TAHUN PELAJARAN {(schoolIdentity?.activeAcademicYear || '2026/2027').replace('/', ' / ')}
                    </h3>
                    <p className="text-[9px] text-slate-500 font-semibold font-sans mt-0.5">
                      {startDate && endDate ? (
                        <span>Rentang Waktu: {new Date(startDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })} s.d. {new Date(endDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                      ) : startDate ? (
                        <span>Mulai Dari: {new Date(startDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                      ) : endDate ? (
                        <span>Hingga: {new Date(endDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                      ) : (
                        <span>Semua Riwayat Pembelajaran</span>
                      )}
                    </p>
                  </div>

                  {/* Meta Information Field */}
                  <div className="grid grid-cols-2 gap-x-8 text-[11px] border border-slate-300 p-4 rounded-xl bg-slate-50/10 font-sans select-none text-slate-900">
                    <div className="flex flex-col gap-1.5">
                      <div className="grid grid-cols-[110px_10px_1fr]">
                        <span className="font-semibold text-slate-500">Nama Guru</span>
                        <span>:</span>
                        <span className="font-black text-slate-1000">{currentTeacher.name}</span>
                      </div>
                      <div className="grid grid-cols-[110px_10px_1fr]">
                        <span className="font-semibold text-slate-500">Mata Pelajaran</span>
                        <span>:</span>
                        <span className="font-black text-slate-1000">{currentTeacher.subject}</span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="grid grid-cols-[110px_10px_1fr]">
                        <span className="font-semibold text-slate-500">Kelas</span>
                        <span>:</span>
                        <span className="font-black text-slate-1000">
                          {Array.from(new Set(filteredJournals.map(j => j.className))).sort().join(', ') || "-"}
                        </span>
                      </div>
                      <div className="grid grid-cols-[110px_10px_1fr]">
                        <span className="font-semibold text-slate-500">Jumlah Pertemuan</span>
                        <span>:</span>
                        <span className="font-black text-slate-1000">{filteredJournals.length} Pertemuan</span>
                      </div>
                    </div>
                  </div>

                  {/* Jurnal Mengajar Table (Sequential records in one table) */}
                  <div className="w-full">
                    <table className="w-full border-collapse border border-slate-900 text-[10px] text-slate-950">
                      <thead>
                        <tr className="bg-slate-100 font-bold uppercase tracking-wider text-slate-900 text-center select-none">
                          <th className="border border-slate-900 px-1 py-3 text-[9px]" style={{ width: '4%', border: '1px solid #000' }}>No</th>
                          <th className="border border-slate-900 px-2 py-3 text-[10px]" style={{ width: '12%', border: '1px solid #000' }}>Hari / Tanggal / Kelas</th>
                          <th className="border border-slate-900 px-1 py-3 text-[9px]" style={{ width: '5%', border: '1px solid #000' }}>Jam Ke</th>
                          <th className="border border-slate-900 px-1 py-3 text-[9px]" style={{ width: '5%', border: '1px solid #000' }}>JP</th>
                          <th className="border border-slate-900 px-1 py-3 text-[9px]" style={{ width: '6%', border: '1px solid #000' }}>Pertemuan Ke</th>
                          <th className="border border-slate-900 px-2.5 py-3 text-[10px]" style={{ width: '22%', border: '1px solid #000' }}>Tujuan Pembelajaran</th>
                          <th className="border border-slate-900 px-2.5 py-3 text-[10px]" style={{ width: '22%', border: '1px solid #000' }}>Materi Pembelajaran</th>
                          <th className="border border-slate-900 px-1.5 py-3 text-[9px]" style={{ width: '7%', border: '1px solid #000' }}>Pencapaian KKTP</th>
                          <th className="border border-slate-900 px-1.5 py-3 text-[10px]" style={{ width: '10%', border: '1px solid #000' }}>Rekap Presensi KBM</th>
                          <th className="border border-slate-900 px-2 py-3 text-[10px]" style={{ width: '7%', border: '1px solid #000' }}>Keterangan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredJournals.map((journalToPrint, index) => (
                          <tr key={journalToPrint.id || index} className="align-top">
                            <td className="border border-slate-900 text-center px-1 py-2.5 font-bold" style={{ border: '1px solid #000' }}>
                              {index + 1}
                            </td>
                            <td className="border border-slate-900 text-center px-1.5 py-2.5 font-bold" style={{ border: '1px solid #000' }}>
                              <div>{(() => {
                                if (!journalToPrint.date) return '-';
                                try {
                                  const d = new Date(journalToPrint.date);
                                  return isNaN(d.getTime()) ? journalToPrint.date : d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
                                } catch {
                                  return journalToPrint.date;
                                }
                              })()}</div>
                              <div className="text-[9px] bg-slate-100 rounded px-1 py-0.5 mt-1 text-slate-705 select-none inline-block font-sans font-black uppercase">{journalToPrint.className}</div>
                            </td>
                            <td className="border border-slate-900 text-center px-1 py-2.5 font-mono" style={{ border: '1px solid #000' }}>
                              {journalToPrint.jamKe || "-"}
                            </td>
                            <td className="border border-slate-900 text-center px-1 py-2.5 font-mono" style={{ border: '1px solid #000' }}>
                              {journalToPrint.alokasiWaktu || "-"}
                            </td>
                            <td className="border border-slate-900 text-center px-1 py-2.5 font-mono" style={{ border: '1px solid #000' }}>
                              {journalToPrint.pertemuanKe || "-"}
                            </td>
                            <td className="border border-slate-900 px-2.5 py-2.5 text-justify leading-relaxed whitespace-pre-wrap" style={{ border: '1px solid #000' }}>
                              {journalToPrint.tujuanPembelajaran || "Siswa memahami materi pokok bahasan baru."}
                            </td>
                            <td className="border border-slate-900 px-2.5 py-2.5 text-justify leading-relaxed font-extrabold text-slate-900" style={{ border: '1px solid #000' }}>
                              {journalToPrint.topic}
                            </td>
                            <td className="border border-slate-900 text-center px-1.5 py-2.5 font-bold" style={{ border: '1px solid #000' }}>
                              {journalToPrint.pencapaianKktp || "Tercapai"}
                            </td>
                            
                            {/* Absensi sub-table renderer reconstituted as a recap summary */}
                            <td className="border border-slate-900 px-2 py-2.5 text-center font-mono" style={{ border: '1px solid #000' }}>
                              {(() => {
                                const collAtt = Array.isArray(journalToPrint.attendance) 
                                  ? journalToPrint.attendance 
                                  : Array.isArray((journalToPrint as any).attendanceData) 
                                    ? (journalToPrint as any).attendanceData 
                                    : [];
                                const total = collAtt.length;
                                const h = collAtt.filter((a: any) => a.status === 'Hadir' || a.status === 'Terlambat').length;
                                const s = collAtt.filter((a: any) => a.status === 'Sakit').length;
                                const i = collAtt.filter((a: any) => a.status === 'Izin').length;
                                const a = collAtt.filter((a: any) => a.status === 'Alpa').length;
                                const absentList = collAtt.filter((st: any) => st.status === 'Sakit' || st.status === 'Izin' || st.status === 'Alpa');

                                return (
                                  <div className="text-[8px] leading-tight flex flex-col items-center">
                                    <span className="font-bold">Total: {total}</span>
                                    <span className="text-emerald-750 font-bold">H: {h}</span>
                                    {s > 0 && <span className="text-amber-600 font-medium">S: {s}</span>}
                                    {i > 0 && <span className="text-blue-600 font-medium">I: {i}</span>}
                                    {a > 0 && <span className="text-rose-600 font-black">A: {a}</span>}
                                    {absentList.length > 0 && (
                                      <div className="text-[7.5px] leading-tight text-slate-500 mt-1 pb-0.5 font-sans border-t border-slate-200/40 pt-1 text-center font-normal">
                                        {absentList
                                          .map((st: any) => `${st.studentName} (${st.status.substring(0, 1)})`)
                                          .join(', ')
                                        }
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </td>

                            <td className="border border-slate-900 px-2 py-2.5 text-justify text-[9px] text-slate-600 italic leading-relaxed" style={{ border: '1px solid #000' }}>
                              {journalToPrint.notes || "-"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Signatures section */}
                  <div className="grid grid-cols-2 gap-8 mt-12 mb-4 text-center">
                    <div className="flex flex-col items-center">
                      <span className="text-[10px] text-slate-500">Mengetahui,</span>
                      <span className="text-xs font-bold text-slate-800 mt-0.5">Kepala Sekolah {schoolIdentity?.name || "SMP Maarif NU Pandaan"}</span>
                      <div className="h-16" />
                      <span className="text-xs font-bold text-slate-900 border-b border-slate-900 pb-0.5 min-w-[180px]">{schoolIdentity?.principal || "H. Achmad Fauzi, M.Pd"}</span>
                      <span className="text-[8px] text-slate-400 font-mono mt-0.5">KEPALA SEKOLAH</span>
                    </div>

                    <div className="flex flex-col items-center">
                      <span className="text-[10px] text-slate-500">Tanda Tangan,</span>
                      <span className="text-xs font-bold text-slate-800 mt-0.5">Guru Mata Pelajaran</span>
                      <div className="h-16" />
                      <span className="text-xs font-bold text-slate-900 border-b border-slate-900 pb-0.5 min-w-[180px]">{currentTeacher.name}</span>
                      <span className="text-[8px] text-slate-400 font-mono mt-0.5">GURU MATA PELAJARAN</span>
                    </div>
                  </div>

                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ================= PERSISTENT BOTTOM NAVIGATION BAR (Selaras di Semua Akun) ================= */}
      <div className="fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 shadow-[0_-4px_12px_rgba(0,0,0,0.05)] px-4 py-2 flex md:hidden justify-around items-center h-16 no-print select-none">
        {/* Menu 1 (Home - paling kiri) */}
        <button
          type="button"
          onClick={() => {
            setActiveSubTab('create');
            setFeedback(null);
            setShowMoreMenu(false);
          }}
          className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
        >
          <div className={`p-1.5 rounded-xl transition-colors ${activeSubTab === 'create' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
            <Home size={20} className={activeSubTab === 'create' ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
          </div>
          <span className={`text-[9.5px] leading-none ${activeSubTab === 'create' ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Home</span>
        </button>

        {/* Menu 2 (Riwayat Jurnal) */}
        <button
          type="button"
          onClick={() => {
            setActiveSubTab('history');
            setFeedback(null);
            setShowMoreMenu(false);
          }}
          className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
        >
          <div className={`p-1.5 rounded-xl transition-colors ${activeSubTab === 'history' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
            <History size={20} className={activeSubTab === 'history' ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
          </div>
          <span className={`text-[9.5px] leading-none ${activeSubTab === 'history' ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Riwayat</span>
        </button>

        {/* Menu 3 (Notifikasi) */}
        <button
          type="button"
          onClick={() => {
            setActiveSubTab('notifications');
            setFeedback(null);
            setShowMoreMenu(false);
          }}
          className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
        >
          <div className={`p-1.5 rounded-xl transition-colors ${activeSubTab === 'notifications' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
            <div className="relative">
              <Bell size={20} className={activeSubTab === 'notifications' ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
              {systemNotifications.length > 0 && (
                <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-rose-500 text-[8px] font-black text-white leading-none">
                  {systemNotifications.length}
                </span>
              )}
            </div>
          </div>
          <span className={`text-[9.5px] leading-none ${activeSubTab === 'notifications' ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Notifikasi</span>
        </button>

        {/* Menu 4 (Penilaian Merdeka) */}
        <button
          type="button"
          onClick={() => {
            setActiveSubTab('penilaian');
            setFeedback(null);
            setShowMoreMenu(false);
          }}
          className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
        >
          <div className={`p-1.5 rounded-xl transition-colors ${activeSubTab === 'penilaian' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
            <BookOpen size={20} className={activeSubTab === 'penilaian' ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
          </div>
          <span className={`text-[9.5px] leading-none ${activeSubTab === 'penilaian' ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Nilai</span>
        </button>

        {/* Menu 5 (Lainnya - 4 kotak, paling kanan) */}
        <button
          type="button"
          onClick={() => setShowMoreMenu(prev => !prev)}
          className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
        >
          <div className={`p-1.5 rounded-xl transition-colors ${(activeSubTab === 'profile' || activeSubTab === 'jadwal' || showMoreMenu) ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
            <LayoutGrid size={20} className={(activeSubTab === 'profile' || activeSubTab === 'jadwal' || showMoreMenu) ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
          </div>
          <span className={`text-[9.5px] leading-none ${(activeSubTab === 'profile' || activeSubTab === 'jadwal' || showMoreMenu) ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Lainnya</span>
        </button>
      </div>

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
              className="fixed bottom-16 left-0 right-0 z-40 bg-white border-t border-slate-200 rounded-t-3xl p-5 shadow-2xl text-left flex flex-col gap-2 max-h-[85vh] overflow-y-auto pb-8"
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
                {/* 1. Jadwal */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('jadwal');
                    setFeedback(null);
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-500 to-blue-600 shadow-md shadow-indigo-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    🗓️
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Jadwal Pelajaran
                  </span>
                </button>

                {/* Buat Soal Ujian Online (MS Word) */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('ujian_online');
                    setFeedback(null);
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 shadow-md shadow-blue-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    📝
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Buat Soal Ujian (MS Word)
                  </span>
                </button>

                {/* 2. Profil */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('profile');
                    setFeedback(null);
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 shadow-md shadow-sky-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    👤
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Profil Saya
                  </span>
                </button>

                {/* 3. PKG */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('pkg');
                    setFeedback(null);
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 shadow-md shadow-amber-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    🎖️
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Evaluasi PKG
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
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 shadow-md shadow-emerald-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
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

                {/* 6. Keluar */}
                <button
                  type="button"
                  onClick={() => {
                    onLogout();
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-rose-500 to-red-600 shadow-md shadow-rose-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    🚪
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
      {/* MODAL CETAK PDF RAPOR PENILAIAN */}
      <AnimatePresence>
        {showPrintGradePdfModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-md p-4 no-print overflow-y-auto">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-5xl w-full text-slate-900 overflow-hidden flex flex-col my-auto"
            >
              {/* Modal Actions Header - hidden during print */}
              <div className="px-6 py-4 bg-slate-900 text-white flex justify-between items-center no-print select-none">
                <div className="flex items-center gap-2">
                  <Printer size={18} className="text-amber-400" />
                  <span className="font-extrabold text-sm uppercase">Cetak PDF / Print Rapor Penilaian</span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs rounded-xl flex items-center gap-1.5 cursor-pointer shadow-md transition-all"
                  >
                    <Printer size={14} />
                    <span>Cetak PDF Sekarang</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPrintGradePdfModal(false)}
                    className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-300 hover:text-white cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {/* Printable Paper Document Container */}
              <div className="p-8 text-slate-900 bg-white" id="print-penilaian-document">
                {/* Kop Surat Sekolah */}
                <div className="flex items-center justify-between border-b-4 border-double border-slate-800 pb-4 mb-4">
                  <div className="w-16 h-16 flex items-center justify-center shrink-0">
                    {schoolIdentity?.logo ? (
                      <img src={schoolIdentity.logo} alt="Logo Sekolah" className="max-h-16 object-contain" />
                    ) : (
                      <div className="w-14 h-14 rounded-full bg-slate-800 text-white flex items-center justify-center font-black text-xl">
                        S
                      </div>
                    )}
                  </div>
                  <div className="text-center flex-1 px-4">
                    <h1 className="text-lg font-black uppercase tracking-wider text-slate-900">{schoolIdentity?.name || "PEMERINTAH KABUPATEN / MADRASAH"}</h1>
                    <p className="text-xs font-bold text-slate-700">{schoolIdentity?.subheading || "LAPORAN HASIL EVALUASI PEMBELAJARAN KURIKULUM MERDEKA"}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">{schoolIdentity?.address || "Jl. Pendidikan No. 1"} | Telp: {schoolIdentity?.phone || "(021) 1234567"}</p>
                  </div>
                  <div className="w-16 h-16 flex items-center justify-center shrink-0">
                    {schoolIdentity?.logo2 ? (
                      <img src={schoolIdentity.logo2} alt="Logo 2" className="max-h-16 object-contain" />
                    ) : (
                      <div className="w-14 h-14 rounded-full bg-indigo-900 text-white flex items-center justify-center font-black text-xs">
                        {schoolIdentity?.accreditation ? `AKREDITASI ${schoolIdentity.accreditation}` : "MERDEKA"}
                      </div>
                    )}
                  </div>
                </div>

                {/* Title */}
                <div className="text-center mb-6">
                  <h2 className="text-base font-black uppercase text-slate-900 underline underline-offset-4 decoration-2">
                    REKAPITULASI PENILAIAN RAPOR KURIKULUM MERDEKA
                  </h2>
                  <p className="text-xs font-bold text-slate-600 mt-1">
                    Format Penilaian Capaian Pembelajaran Terbaru
                  </p>
                </div>

                {/* Metadata Grid */}
                <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs font-medium text-slate-800 mb-6 bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <div><span className="font-bold text-slate-500">Mata Pelajaran:</span> <strong className="text-slate-900">{selectedSubject}</strong></div>
                  <div><span className="font-bold text-slate-500">Kelas:</span> <strong className="text-slate-900">{selectedGradeClass}</strong></div>
                  <div><span className="font-bold text-slate-500">Semester:</span> <strong className="text-slate-900">{selectedSemesterGrading}</strong></div>
                  <div><span className="font-bold text-slate-500">Tahun Ajaran:</span> <strong className="text-slate-900">{selectedYearGrading}</strong></div>
                  <div><span className="font-bold text-slate-500">Guru Pengampu:</span> <strong className="text-slate-900">{currentTeacher.name}</strong></div>
                  <div><span className="font-bold text-slate-500">Tanggal Cetak:</span> <strong className="text-slate-900">{new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</strong></div>
                </div>

                {/* Grade Table */}
                <div className="overflow-x-auto mb-8">
                  <table className="w-full text-left text-[10px] border-collapse border border-slate-800">
                    <thead>
                      <tr className="bg-slate-100 text-slate-900 font-black uppercase text-center border-b border-slate-800">
                        <th className="p-1.5 border border-slate-800 w-8 sticky left-0 z-20 bg-slate-100" rowSpan={2}>No</th>
                        <th className="p-1.5 border border-slate-800 text-left min-w-[140px] sticky left-8 z-20 bg-slate-100 shadow-[3px_0_5px_-2px_rgba(0,0,0,0.2)]" rowSpan={2}>NIS / Nama Siswa</th>
                        <th className="p-1 border border-slate-800" colSpan={3}>TP 1</th>
                        <th className="p-1 border border-slate-800" colSpan={3}>TP 2</th>
                        <th className="p-1 border border-slate-800" colSpan={3}>TP 3</th>
                        <th className="p-1 border border-slate-800" colSpan={3}>TP 4</th>
                        <th className="p-1.5 border border-slate-800 w-12" rowSpan={2}>Rata TP</th>
                        <th className="p-1.5 border border-slate-800 w-12" rowSpan={2}>Kokur.</th>
                        <th className="p-1.5 border border-slate-800 w-10" rowSpan={2}>PTS</th>
                        <th className="p-1.5 border border-slate-800 w-10" rowSpan={2}>PAS</th>
                        <th className="p-1.5 border border-slate-800 w-12 font-black bg-slate-200" rowSpan={2}>NA Mapel</th>
                      </tr>
                      <tr className="bg-slate-50 text-slate-700 font-bold text-[9px] text-center border-b border-slate-800">
                        <th className="p-1 border border-slate-800 w-8">Tugas</th><th className="p-1 border border-slate-800 w-8">UH</th>
                        <th className="p-1 border border-slate-800 w-8">Tugas</th><th className="p-1 border border-slate-800 w-8">UH</th>
                        <th className="p-1 border border-slate-800 w-8">Tugas</th><th className="p-1 border border-slate-800 w-8">UH</th>
                        <th className="p-1 border border-slate-800 w-8">Tugas</th><th className="p-1 border border-slate-800 w-8">UH</th>
                      </tr>
                    </thead>
                    <tbody>
                      {gradingClassStudents.map((st, idx) => {
                        const inputState = gradeInputMap[st.id] || {
                          tp1Tugas1: '', tp1Tugas2: '', tp1Uh: '',
                          tp2Tugas1: '', tp2Tugas2: '', tp2Uh: '',
                          tp3Tugas1: '', tp3Tugas2: '', tp3Uh: '',
                          tp4Tugas1: '', tp4Tugas2: '', tp4Uh: ''
                        };

                        const calcTp = (t1: any, uh: any) => {
                          const n1 = t1 !== '' && !isNaN(Number(t1)) ? Number(t1) : null;
                          const n3 = uh !== '' && !isNaN(Number(uh)) ? Number(uh) : null;
                          if (n1 === null && n3 === null) return null;
                          if (n1 !== null && n3 !== null) return Math.round((n1 * 0.7) + (n3 * 0.3));
                          if (n1 !== null) return Math.round(n1);
                          if (n3 !== null) return Math.round(n3);
                          return null;
                        };

                        const tp1 = calcTp(inputState.tp1Tugas1, inputState.tp1Uh);
                        const tp2 = calcTp(inputState.tp2Tugas1, inputState.tp2Uh);
                        const tp3 = calcTp(inputState.tp3Tugas1, inputState.tp3Uh);
                        const tp4 = calcTp(inputState.tp4Tugas1, inputState.tp4Uh);

                        const validTps = [tp1, tp2, tp3, tp4].filter((x): x is number => x !== null);
                        const avgTp = validTps.length > 0 ? Math.round(validTps.reduce((a, b) => a + b, 0) / validTps.length) : null;

                        const matchedAssessment = merdekaAssessments.find(a =>
                          a.studentId === st.id &&
                          isSameSubject(a.subject, selectedSubject) &&
                          a.semester === selectedSemesterGrading &&
                          a.academicYear === selectedYearGrading
                        );

                        const kokuVal = (inputState as any).kokurikuler ? Number((inputState as any).kokurikuler) : (matchedAssessment?.nilaiKokurikuler ?? 0);
                        const ptsVal = (inputState as any).pts ? Number((inputState as any).pts) : (matchedAssessment?.nilaiPts ?? 0);
                        const pasVal = (inputState as any).pas ? Number((inputState as any).pas) : (matchedAssessment?.nilaiPas ?? 0);

                        const finalMapel = avgTp !== null
                          ? Math.round(((avgTp * 3) + kokuVal + ptsVal + pasVal) / 6)
                          : null;

                        return (
                          <tr key={st.id} className="border-b border-slate-300 hover:bg-slate-50 text-center group">
                            <td className="p-1 border border-slate-300 font-mono text-slate-500 sticky left-0 z-10 bg-white group-hover:bg-slate-50">{idx + 1}</td>
                            <td className="p-1 border border-slate-300 text-left sticky left-8 z-10 bg-white group-hover:bg-slate-50 shadow-[3px_0_5px_-2px_rgba(0,0,0,0.08)] min-w-[140px] max-w-[180px]">
                              <div className="font-bold text-slate-900 truncate" title={st.name}>{st.name}</div>
                              <div className="text-[9px] font-mono text-slate-500">{st.nis || st.id}</div>
                            </td>
                            <td className="p-1 border border-slate-300">{inputState.tp1Tugas1 || "-"}</td>
                            <td className="p-1 border border-slate-300 font-bold">{inputState.tp1Uh || "-"}</td>

                            <td className="p-1 border border-slate-300">{inputState.tp2Tugas1 || "-"}</td>
                            <td className="p-1 border border-slate-300 font-bold">{inputState.tp2Uh || "-"}</td>

                            <td className="p-1 border border-slate-300">{inputState.tp3Tugas1 || "-"}</td>
                            <td className="p-1 border border-slate-300 font-bold">{inputState.tp3Uh || "-"}</td>

                            <td className="p-1 border border-slate-300">{inputState.tp4Tugas1 || "-"}</td>
                            <td className="p-1 border border-slate-300 font-bold">{inputState.tp4Uh || "-"}</td>

                            <td className="p-1 border border-slate-300 font-bold text-indigo-900 bg-indigo-50/30">{avgTp !== null ? avgTp : "-"}</td>
                            <td className="p-1 border border-slate-300 font-bold text-purple-900">{kokuVal || "-"}</td>
                            <td className="p-1 border border-slate-300">{ptsVal || "-"}</td>
                            <td className="p-1 border border-slate-300">{pasVal || "-"}</td>
                            <td className="p-1 border border-slate-300 font-black text-slate-900 bg-slate-100 text-xs">{finalMapel !== null ? finalMapel : "-"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Signatures */}
                <div className="grid grid-cols-2 gap-8 text-xs font-semibold text-slate-800 text-center pt-6">
                  <div>
                    <p>Mengetahui,</p>
                    <p className="font-bold">Kepala Sekolah</p>
                    <div className="h-16 flex items-center justify-center my-1">
                      {schoolIdentity?.principalSignature ? (
                        <img src={schoolIdentity.principalSignature} alt="TTD Kepala Sekolah" className="max-h-14 object-contain" />
                      ) : (
                        <div className="text-[10px] italic text-slate-400">(Tanda Tangan)</div>
                      )}
                    </div>
                    <p className="font-extrabold underline text-slate-900">{schoolIdentity?.principal || "NUR HASAN, S.Pd., M.Si."}</p>
                    <p className="text-[10px] text-slate-500">NIP. 19780512 200501 1 003</p>
                  </div>

                  <div>
                    <p>Sidoarjo, {new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                    <p className="font-bold">Guru Mata Pelajaran</p>
                    <div className="h-16 flex items-center justify-center my-1">
                      <div className="text-[10px] italic text-slate-400">(Tanda Tangan)</div>
                    </div>
                    <p className="font-extrabold underline text-slate-900">{currentTeacher.name}</p>
                    <p className="text-[10px] text-slate-500">NIP / NIK. {currentTeacher.username || "202401001"}</p>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
