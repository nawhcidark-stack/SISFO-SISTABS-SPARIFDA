import React, { useState, useEffect, useRef, useMemo, Suspense, lazy } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Student, SppBill, SavingsTransaction, RealtimeNotification, SchoolIdentity, HomeroomTeacher, AttendanceLog, SubjectTeacher, TeachingJournal, MiscBill, MerdekaAssessment, ClassSchedule } from './types';
import Login from './components/Login';

// Code-split heavy panels with React.lazy to drastically accelerate initial page load
const StudentPanel = lazy(() => import('./components/StudentPanel'));
const AdminPanel = lazy(() => import('./components/AdminPanel'));
const HomeroomPanel = lazy(() => import('./components/HomeroomPanel'));
const SubjectTeacherPanel = lazy(() => import('./components/SubjectTeacherPanel'));
const TreasurerPanel = lazy(() => import('./components/TreasurerPanel'));
const PrincipalPanel = lazy(() => import('./components/PrincipalPanel'));
const WakaSarprasPanel = lazy(() => import('./components/WakaSarprasPanel'));
const CounselorPanel = lazy(() => import('./components/CounselorPanel'));
const WakaKurikulumPanel = lazy(() => import('./components/WakaKurikulumPanel'));
const SpmbLandingPage = lazy(() => import('./components/SpmbLandingPage'));
const GuestBookPublicForm = lazy(() => import('./components/GuestBookPublicForm'));
const ScheduleKioskModal = lazy(() => import('./components/ScheduleKioskModal'));

// Eagerly preload the active user role's panel chunk so there is zero Suspense loading wait on startup
if (typeof window !== 'undefined') {
  try {
    const activeRole = localStorage.getItem('smp_maarif_role');
    const isAuthed = localStorage.getItem('smp_maarif_logged_in') === 'true';
    if (isAuthed) {
      if (activeRole === 'admin') import('./components/AdminPanel');
      else if (activeRole === 'homeroom') import('./components/HomeroomPanel');
      else if (activeRole === 'subject_teacher') import('./components/SubjectTeacherPanel');
      else if (activeRole === 'treasurer') import('./components/TreasurerPanel');
      else if (activeRole === 'principal') import('./components/PrincipalPanel');
      else if (activeRole === 'waka_sarpras') import('./components/WakaSarprasPanel');
      else if (activeRole === 'bk') import('./components/CounselorPanel');
      else if (activeRole === 'waka_kurikulum') import('./components/WakaKurikulumPanel');
      else import('./components/StudentPanel');
    }
  } catch {}
}

import NotificationToast from './components/NotificationToast';
import MidtransPayModal from './components/MidtransPayModal';
import SppPaymentReviewModal from './components/SppPaymentReviewModal';
import PWAInstallButton from './components/PWAInstallButton';
import PushNotificationToggleBanner from './components/PushNotificationToggleBanner';
import { isNotificationForAccount, isFinancialPushNotification, triggerBrowserAndPwaPushNotification } from './utils/pwaPushNotifications';
import { GraduationCap, Bell, Users, Landmark, CreditCard, ShieldCheck, HelpCircle, Activity, ChevronRight, Volume2, LogOut, ClipboardCheck, X, Trash2, ArrowDownLeft, ArrowUpRight, Info, CheckCircle2, AlertTriangle, QrCode, Calendar, BookOpen, ShieldAlert, Megaphone, Loader2 } from 'lucide-react';
import { NotifTabCategory, CATEGORY_TABS, getNotificationCategory, filterNotificationsByCategory, getCategoryCounts } from './utils/notificationUtils';
import AcademicYearDropdown from './components/AcademicYearDropdown';
import {
  getAcademicYearFromMiscBill,
  getStudentClassForYear,
  getAvailableAcademicYears,
  isBillInAcademicYear,
  isTransactionInAcademicYear,
  getPeriodicHomerooms
} from './utils/academicYearUtils';
import {
  getInstantBootSnapshot,
  updateInstantBootSnapshot,
  extractCompactRecentAttendance,
  getIdbCollection,
  setIdbCollection
} from './utils/instantDbCache';

// Helper utility to make fetch requests that strictly bypass any browser, webview or device caching layers
export async function fetchNoCache(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const urlString = typeof input === 'string' ? input : (input instanceof URL ? input.toString() : input.url);
  
  // Only apply query param cache bust to GET/HEAD requests
  const method = init?.method || 'GET';
  let finalUrl = urlString;
  if (method === 'GET' || method === 'HEAD') {
    const separator = urlString.includes('?') ? '&' : '?';
    finalUrl = `${urlString}${separator}_t=${Date.now()}`;
  }
  
  const finalInit: RequestInit = {
    ...(init || {}),
    headers: {
      ...(init?.headers || {}),
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    },
    cache: 'no-store',
  };
  
  return fetch(finalUrl, finalInit);
}

const LiveClockBadge = React.memo(function LiveClockBadge() {
  const [clockText, setClockText] = useState<string>(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB'
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB'
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="bg-blue-950/40 border border-teal-500/30 px-3 py-1 rounded-lg text-right font-mono text-[11px] text-teal-100 flex items-center gap-1.5 shadow-inner">
      <Activity size={10} className="text-teal-300 animate-pulse" />
      <span>{clockText}</span>
    </div>
  );
});

export default function App() {
  // Authed state persistence
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    return localStorage.getItem('smp_maarif_logged_in') === 'true';
  });
  const [role, setRole] = useState<'student' | 'admin' | 'homeroom' | 'subject_teacher' | 'treasurer' | 'principal' | 'waka_sarpras' | 'bk' | 'waka_kurikulum'>(() => {
    return (localStorage.getItem('smp_maarif_role') as any) || 'student';
  });
  const [loggedStudentId, setLoggedStudentId] = useState<string | null>(() => {
    return localStorage.getItem('smp_maarif_student_id');
  });
  const [loggedHomeroom, setLoggedHomeroom] = useState<HomeroomTeacher | null>(() => {
    try {
      const raw = localStorage.getItem('smp_maarif_logged_homeroom');
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      console.error('Gagal memuat data wali kelas dari cache, memulihkan status...', e);
      localStorage.removeItem('smp_maarif_logged_homeroom');
      return null;
    }
  });
  const [loggedSubjectTeacher, setLoggedSubjectTeacher] = useState<SubjectTeacher | null>(() => {
    try {
      const raw = localStorage.getItem('smp_maarif_logged_subject_teacher');
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      console.error('Gagal memuat data guru mapel dari cache, memulihkan status...', e);
      localStorage.removeItem('smp_maarif_logged_subject_teacher');
      return null;
    }
  });

  const [isSpmbView, setIsSpmbView] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    const params = new URLSearchParams(window.location.search);
    return path.startsWith('/spmb') || path === '/daftar' || hash.startsWith('#spmb') || params.get('page') === 'spmb';
  });

  const [isGuestBookView, setIsGuestBookView] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    const params = new URLSearchParams(window.location.search);
    return path.startsWith('/bukutamu') || path.startsWith('/buku-tamu') || path.startsWith('/tamu') || hash.startsWith('#bukutamu') || hash.startsWith('#buku-tamu') || params.get('page') === 'bukutamu' || params.get('page') === 'buku-tamu' || params.get('buku_tamu') === '1' || params.get('bukutamu') === 'true';
  });

  const [isScheduleKioskView, setIsScheduleKioskView] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    const params = new URLSearchParams(window.location.search);
    return path.startsWith('/kiosk-jadwal') || path.startsWith('/kiosk') || hash.startsWith('#kiosk-jadwal') || params.get('page') === 'kiosk-jadwal' || params.get('kiosk') === 'jadwal';
  });

  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname.toLowerCase();
      const hash = window.location.hash.toLowerCase();
      const params = new URLSearchParams(window.location.search);
      setIsSpmbView(path.startsWith('/spmb') || path === '/daftar' || hash.startsWith('#spmb') || params.get('page') === 'spmb');
      setIsGuestBookView(path.startsWith('/bukutamu') || path.startsWith('/buku-tamu') || path.startsWith('/tamu') || hash.startsWith('#bukutamu') || hash.startsWith('#buku-tamu') || params.get('page') === 'bukutamu' || params.get('page') === 'buku-tamu' || params.get('buku_tamu') === '1' || params.get('bukutamu') === 'true');
      setIsScheduleKioskView(path.startsWith('/kiosk-jadwal') || path.startsWith('/kiosk') || hash.startsWith('#kiosk-jadwal') || params.get('page') === 'kiosk-jadwal' || params.get('kiosk') === 'jadwal');
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handlePopState);
    };
  }, []);

  // School data states (hydrated synchronously at 0ms from instant boot cache)
  const [studentsList, setStudentsList] = useState<Student[]>(() => {
    const snap = getInstantBootSnapshot();
    return Array.isArray(snap.students) ? snap.students : [];
  });
  const [miscBillsList, setMiscBillsList] = useState<MiscBill[]>([]);
  const [currentStudent, setCurrentStudent] = useState<Student | null>(() => {
    const snap = getInstantBootSnapshot();
    const list = Array.isArray(snap.students) ? snap.students : [];
    if (list.length === 0) return null;
    const savedId = typeof window !== 'undefined' ? localStorage.getItem('smp_maarif_student_id') : null;
    if (savedId) {
      const found = list.find(s => s.id === savedId || s.nis === savedId);
      if (found) return found;
    }
    return list[0] || null;
  });

  const currentStudentRef = useRef<Student | null>(null);
  useEffect(() => {
    currentStudentRef.current = currentStudent;
  }, [currentStudent]);

  const roleRef = useRef(role);
  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  const [studentBills, setStudentBills] = useState<SppBill[]>([]);
  const [studentTransactions, setStudentTransactions] = useState<SavingsTransaction[]>([]);
  const [globalNotifications, setGlobalNotifications] = useState<RealtimeNotification[]>(() => {
    const snap = getInstantBootSnapshot();
    return Array.isArray(snap.notifications) ? snap.notifications : [];
  });
  const [activeToasts, setActiveToasts] = useState<RealtimeNotification[]>([]);
  const [readNotifIds, setReadNotifIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('school_read_notif_ids');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [isNotifHistoryOpen, setIsNotifHistoryOpen] = useState<boolean>(false);

  useEffect(() => {
    if (isNotifHistoryOpen && globalNotifications.length > 0) {
      const allIds = globalNotifications.map(n => n.id);
      setReadNotifIds(prev => {
        const merged = Array.from(new Set([...prev, ...allIds]));
        localStorage.setItem('school_read_notif_ids', JSON.stringify(merged));
        return merged;
      });
    }
  }, [isNotifHistoryOpen, globalNotifications]);
  const [notifSearchQuery, setNotifSearchQuery] = useState<string>('');
  const [activeNotifCategory, setActiveNotifCategory] = useState<NotifTabCategory>('semua');
  const [attendanceList, setAttendanceList] = useState<AttendanceLog[]>(() => {
    const snap = getInstantBootSnapshot();
    return Array.isArray(snap.recentAttendance) ? snap.recentAttendance : [];
  });
  const [homeroomsList, setHomeroomsList] = useState<HomeroomTeacher[]>(() => {
    const snap = getInstantBootSnapshot();
    return Array.isArray(snap.homerooms) ? snap.homerooms : [];
  });
  const [subjectTeachersList, setSubjectTeachersList] = useState<SubjectTeacher[]>(() => {
    const snap = getInstantBootSnapshot();
    return Array.isArray(snap.subjectTeachers) ? snap.subjectTeachers : [];
  });
  const [merdekaAssessmentsList, setMerdekaAssessmentsList] = useState<MerdekaAssessment[]>([]);
  const [schedulesList, setSchedulesList] = useState<ClassSchedule[]>(() => {
    const snap = getInstantBootSnapshot();
    return Array.isArray(snap.schedules) ? snap.schedules : [];
  });
  
  // School Identity state
  const [schoolIdentity, setSchoolIdentity] = useState<SchoolIdentity>(() => {
    const snap = getInstantBootSnapshot();
    return snap.schoolIdentity || {
      name: "SMP MA'ARIF NU PANDAAN",
      subheading: "LP MA'ARIF NU CABANG PASURUAN",
      accreditation: "Terakreditasi A",
      address: "Jl. Dr. Sutomo No. 1, Pandaan, Pasuruan, Jawa Timur",
      phone: "(0343) 631234",
      principal: "H. Ahmad Fuad, S.Pd, M.PdI",
      treasurer: "Bendahara Sekolah NU",
      logo: "",
      logo2: "",
      letterhead: ""
    };
  });

  // Academic Year State & Switcher
  const [selectedAcademicYear, setSelectedAcademicYear] = useState<string>(() => {
    try {
      return localStorage.getItem('smp_selected_academic_year') || '2026/2027';
    } catch {
      return '2026/2027';
    }
  });

  const handleSelectAcademicYear = (year: string) => {
    setSelectedAcademicYear(year);
    try {
      localStorage.setItem('smp_selected_academic_year', year);
    } catch (e) {
      console.error("Failed to save selected academic year to localStorage", e);
    }
  };

  // Keep selected year synchronized if school identity has activeAcademicYear and no preference was saved yet
  useEffect(() => {
    if (schoolIdentity?.activeAcademicYear && !localStorage.getItem('smp_selected_academic_year')) {
      setSelectedAcademicYear(schoolIdentity.activeAcademicYear);
    }
  }, [schoolIdentity?.activeAcademicYear]);

  const availableAcademicYears = useMemo(() => {
    return getAvailableAcademicYears(
      studentBills,
      merdekaAssessmentsList,
      schedulesList,
      schoolIdentity.activeAcademicYear || '2026/2027'
    );
  }, [studentBills, merdekaAssessmentsList, schedulesList, schoolIdentity.activeAcademicYear]);

  // Periodic Students (each student's displayed class matches their class in selectedAcademicYear)
  const periodicStudentsList = useMemo(() => {
    return studentsList.map(s => {
      const historicalClass = getStudentClassForYear(s, selectedAcademicYear, schoolIdentity.activeAcademicYear || '2026/2027');
      return {
        ...s,
        class: historicalClass || s.class
      };
    });
  }, [studentsList, selectedAcademicYear, schoolIdentity.activeAcademicYear]);

  // Periodic SPP Bills (filtered to selected academic year)
  const periodicBills = useMemo(() => {
    return studentBills.filter(b => isBillInAcademicYear(b, selectedAcademicYear));
  }, [studentBills, selectedAcademicYear]);

  // Periodic Misc Bills
  const periodicMiscBills = useMemo(() => {
    return miscBillsList.filter(m => {
      const mAy = getAcademicYearFromMiscBill(m);
      return mAy === selectedAcademicYear;
    });
  }, [miscBillsList, selectedAcademicYear]);

  // Periodic Savings Transactions (filtered to selected academic year)
  const periodicTransactions = useMemo(() => {
    return studentTransactions.filter(t => isTransactionInAcademicYear(t, selectedAcademicYear));
  }, [studentTransactions, selectedAcademicYear]);

  // Periodic Assessments
  const periodicAssessments = useMemo(() => {
    return merdekaAssessmentsList.filter(a => a.academicYear === selectedAcademicYear);
  }, [merdekaAssessmentsList, selectedAcademicYear]);

  // Periodic Homerooms
  const periodicHomerooms = useMemo(() => {
    return getPeriodicHomerooms(
      homeroomsList,
      subjectTeachersList,
      selectedAcademicYear,
      schoolIdentity.activeAcademicYear || '2026/2027'
    );
  }, [homeroomsList, subjectTeachersList, selectedAcademicYear, schoolIdentity.activeAcademicYear]);

  // Periodic Schedules
  const periodicSchedules = useMemo(() => {
    const activeAy = schoolIdentity.activeAcademicYear || '2026/2027';
    const targetAy = selectedAcademicYear || activeAy;
    const directMatches = schedulesList.filter(s => !s.academicYear || s.academicYear === targetAy);
    if (directMatches.length > 0) {
      return directMatches;
    }
    // Resilient fallback: if no explicit schedule tagged for targetAy, show base schedules so classes never see blank schedule
    return schedulesList;
  }, [schedulesList, selectedAcademicYear, schoolIdentity.activeAcademicYear]);

  const isHistoricalView = selectedAcademicYear !== (schoolIdentity.activeAcademicYear || '2026/2027');
  
  // Midtrans Payment Handler states
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [payToken, setPayToken] = useState<string | null>(null);
  const [payOrderId, setPayOrderId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payItemName, setPayItemName] = useState<string>('');
  const [payIsSimulated, setPayIsSimulated] = useState<boolean>(true);

  const isPayModalOpenRef = useRef(false);
  useEffect(() => {
    isPayModalOpenRef.current = isPayModalOpen;
  }, [isPayModalOpen]);

  const handlePaymentSuccessRef = useRef<() => void>(() => {});
  
  // States to persist student details on the successful transaction page
  const [payStudentName, setPayStudentName] = useState<string>('');
  const [payStudentNis, setPayStudentNis] = useState<string>('');
  const [payStudentClass, setPayStudentClass] = useState<string>('');

  // Payment review modal states
  const [sppReviewBill, setSppReviewBill] = useState<SppBill | null>(null);
  const [savingsReviewAmount, setSavingsReviewAmount] = useState<number | null>(null);
  const [savingsReviewStudentId, setSavingsReviewStudentId] = useState<string | null>(null);
  const [isSppReviewOpen, setIsSppReviewOpen] = useState(false);

  // Admin Auto Receipt print after successful Midtrans Transaction
  const [adminSppBillToPrintCandidate, setAdminSppBillToPrintCandidate] = useState<string | null>(null);
  const [adminSppBillToPrint, setAdminSppBillToPrint] = useState<string | null>(null);
  const [adminSavingsToPrintCandidate, setAdminSavingsToPrintCandidate] = useState<{ studentId: string; orderId: string; amount: number } | null>(null);
  const [adminSavingsToPrint, setAdminSavingsToPrint] = useState<{ studentId: string; orderId: string; amount: number } | null>(null);

  // System indicators
  const [sysStatus, setSysStatus] = useState<{ merchantId: string; clientKey: string; hasServerKey: boolean; isProduction: boolean; isDisabled?: boolean; adminFee?: number; systemMaintenanceFee?: number; chargeFeesToUser?: boolean; hasPin?: boolean } | null>(() => {
    const snap = getInstantBootSnapshot();
    return snap.sysStatus || null;
  });
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // Non-blocking IndexedDB hydration on mount + idle background persistence
  useEffect(() => {
    let active = true;
    Promise.all([
      getIdbCollection<SchoolIdentity>('schoolIdentity'),
      getIdbCollection<SppBill[]>('bills'),
      getIdbCollection<MiscBill[]>('miscBills'),
      getIdbCollection<SavingsTransaction[]>('transactions'),
      getIdbCollection<AttendanceLog[]>('attendance'),
      getIdbCollection<MerdekaAssessment[]>('merdekaAssessments')
    ]).then(([idbIdentity, idbBills, idbMisc, idbTxs, idbAtt, idbMa]) => {
      if (!active) return;
      if (idbIdentity && typeof idbIdentity === 'object') {
        setSchoolIdentity(prev => ({ ...idbIdentity, ...prev, logo: prev.logo || idbIdentity.logo, logo2: prev.logo2 || idbIdentity.logo2, letterhead: prev.letterhead || idbIdentity.letterhead }));
      }
      if (Array.isArray(idbBills) && idbBills.length > 0) {
        setStudentBills(prev => (prev.length === 0 ? idbBills : prev));
      }
      if (Array.isArray(idbMisc) && idbMisc.length > 0) {
        setMiscBillsList(prev => (prev.length === 0 ? idbMisc : prev));
      }
      if (Array.isArray(idbTxs) && idbTxs.length > 0) {
        setStudentTransactions(prev => (prev.length === 0 ? idbTxs : prev));
      }
      if (Array.isArray(idbAtt) && idbAtt.length > 0) {
        setAttendanceList(prev => (prev.length <= 1200 && idbAtt.length > prev.length ? idbAtt : prev));
      }
      if (Array.isArray(idbMa) && idbMa.length > 0) {
        setMerdekaAssessmentsList(prev => (prev.length === 0 ? idbMa : prev));
      }
    }).catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (studentsList.length > 0) {
      updateInstantBootSnapshot({ students: studentsList });
    }
  }, [studentsList]);

  useEffect(() => {
    if (homeroomsList.length > 0) {
      updateInstantBootSnapshot({ homerooms: homeroomsList });
    }
  }, [homeroomsList]);

  useEffect(() => {
    if (subjectTeachersList.length > 0) {
      updateInstantBootSnapshot({ subjectTeachers: subjectTeachersList });
    }
  }, [subjectTeachersList]);

  useEffect(() => {
    if (schedulesList.length > 0) {
      updateInstantBootSnapshot({ schedules: schedulesList });
    }
  }, [schedulesList]);

  useEffect(() => {
    if (schoolIdentity && schoolIdentity.name) {
      updateInstantBootSnapshot({ schoolIdentity });
      setIdbCollection('schoolIdentity', schoolIdentity);
    }
  }, [schoolIdentity]);

  useEffect(() => {
    if (sysStatus) {
      updateInstantBootSnapshot({ sysStatus });
    }
  }, [sysStatus]);

  useEffect(() => {
    if (globalNotifications.length > 0) {
      updateInstantBootSnapshot({ notifications: globalNotifications });
    }
  }, [globalNotifications]);

  useEffect(() => {
    if (attendanceList.length > 0) {
      updateInstantBootSnapshot({ recentAttendance: extractCompactRecentAttendance(attendanceList) });
      if (attendanceList.length > 1200) {
        setIdbCollection('attendance', attendanceList);
      }
    }
  }, [attendanceList]);

  useEffect(() => {
    if (studentBills.length > 0) {
      setIdbCollection('bills', studentBills);
    }
  }, [studentBills]);

  useEffect(() => {
    if (miscBillsList.length > 0) {
      setIdbCollection('miscBills', miscBillsList);
    }
  }, [miscBillsList]);

  useEffect(() => {
    if (studentTransactions.length > 0) {
      setIdbCollection('transactions', studentTransactions);
    }
  }, [studentTransactions]);

  useEffect(() => {
    if (merdekaAssessmentsList.length > 0) {
      setIdbCollection('merdekaAssessments', merdekaAssessmentsList);
    }
  }, [merdekaAssessmentsList]);
  const [timeStr, setTimeStr] = useState<string>('');

  // Audio trigger for sound feedback of real-time events
  const [playNotificationSound, setPlayNotificationSound] = useState(true);
  const [showPaymentSuccessScreen, setShowPaymentSuccessScreen] = useState<boolean>(false);
  const [successCountdown, setSuccessCountdown] = useState<number>(5);
  const [isFromRedirect, setIsFromRedirect] = useState<boolean>(false);

  // States for scanning QR item lookup
  const [scannedItem, setScannedItem] = useState<any | null>(null);
  const [isScanningActive, setIsScanningActive] = useState<boolean>(false);
  const [scanErrorMsg, setScanErrorMsg] = useState<string | null>(null);

  // States for physical student QR card scan
  const [scannedStudentNis, setScannedStudentNis] = useState<string | null>(null);
  const [scannedStudentAt, setScannedStudentAt] = useState<number | null>(null);

  // Dynamic Browser Title & Favicon Synchronization with the uploaded School Identity
  useEffect(() => {
    if (schoolIdentity) {
      const faviconUrl = schoolIdentity.favicon || schoolIdentity.logo;
      if (faviconUrl) {
        const link = document.querySelector("link[rel*='icon']") as HTMLLinkElement || document.createElement('link');
        link.type = 'image/png';
        link.rel = 'icon';
        link.href = faviconUrl;
        document.getElementsByTagName('head')[0].appendChild(link);
      }
      if (schoolIdentity.name) {
        document.title = `${schoolIdentity.name} - Portal Administrasi`;
      }
    }
  }, [schoolIdentity?.favicon, schoolIdentity?.logo, schoolIdentity?.name]);

  useEffect(() => {
    let buffer = "";
    let lastKeyTime = Date.now();

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // Ignore complex control buttons or keys
      if (e.key.length > 1 && e.key !== 'Enter' && e.key !== 'Backspace') {
        return;
      }

      const now = Date.now();
      const diff = now - lastKeyTime;
      lastKeyTime = now;

      // Reset buffer if delay is too long (above 1 second between keystrokes indicates separate inputs)
      if (diff > 1200) {
        buffer = "";
      }

      if (e.key === 'Backspace') {
        buffer = buffer.slice(0, -1);
        return;
      }

      if (e.key === 'Enter') {
        const cleanCode = buffer.trim();
        if (cleanCode.length >= 2) {
          const matchedStudent = studentsList.find(s => 
            (s.nis && s.nis.toLowerCase() === cleanCode.toLowerCase()) || 
            (s.id && s.id === cleanCode)
          );
          if (matchedStudent) {
            e.preventDefault();
            e.stopPropagation();
            buffer = "";
            setScannedStudentNis(matchedStudent.nis);
            setScannedStudentAt(Date.now());
            
            // Trigger confirmation beep sound!
            triggerBeep();

            // Push a beautiful floating dynamic toast notification
            const scanNotif: RealtimeNotification = {
              id: 'qr-scan-toast-' + Date.now(),
              title: 'Kartu QR Terdeteksi 🔍',
              message: `Menampilkan profil ${matchedStudent.name} (Kelas ${matchedStudent.class}).`,
              type: 'success',
              createdAt: new Date().toISOString()
            };
            setActiveToasts(prev => {
              // Flush other previous QR scan toasts to keep it clean, then add
              const cleanPrevs = prev.filter(t => !t.id.startsWith('qr-scan-toast-'));
              return [scanNotif, ...cleanPrevs];
            });

            // Blur active elements to remove keyboard focus from text fields
            if (document.activeElement instanceof HTMLElement) {
              document.activeElement.blur();
            }
          }
        }
        buffer = "";
      } else {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
    };
  }, [studentsList, playNotificationSound]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('scan');
    const orderId = params.get('order_id');

    if (code) {
      // Clear "?scan=X" from browser URL dynamically without full page reload
      const newUrl = window.location.origin + window.location.pathname;
      window.history.replaceState({}, document.title, newUrl);
      
      setIsLoading(true);
      fetch(`/api/sarpras/items/by-code/${encodeURIComponent(code)}`)
        .then(res => {
          if (!res.ok) throw new Error("Barang tidak terdaftar atau bermasalah.");
          return res.json();
        })
        .then(item => {
          setScannedItem(item);
          setIsScanningActive(true);
          setScanErrorMsg(null);
        })
        .catch(() => {
          setScannedItem(null);
          setScanErrorMsg(`Aset/Barang dengan kode QR "${code}" tidak terdaftar di sistem inventaris SMP Ma'arif NU Pandaan.`);
          setIsScanningActive(true);
        })
        .finally(() => {
          setIsLoading(false);
        });
    }

    if (orderId) {
      // Keep the browser path as '/pembayaran-sukses' if they came from it, but clear query strings
      const isRedirectPath = window.location.pathname === '/pembayaran-sukses';
      const newUrl = window.location.origin + (isRedirectPath ? '/pembayaran-sukses' : window.location.pathname);
      window.history.replaceState({}, document.title, newUrl);

      // Khusus transaksi SPMB (Token & Daftar Ulang): arahkan langsung ke portal SPMB untuk verifikasi status riil
      if (orderId.startsWith('SPMB-TOKEN-') || orderId.startsWith('SPMB-REREG-') || orderId.startsWith('SPMB-')) {
        const tokens = orderId.split('-');
        const candidateNisn = tokens.length >= 3 ? tokens[2] : '';
        if (candidateNisn) {
          localStorage.setItem('spmb_last_nisn', candidateNisn);
        }
        setIsSpmbView(true);
        return;
      }

      setIsLoading(true);
      fetch('/api/simulate-payment-success', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, paymentType: 'Midtrans Redirect' })
      })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          let targetStudentId = '';
          if (data.student && data.student.id) {
            targetStudentId = data.student.id;
          } else if (data.bill && data.bill.studentId) {
            targetStudentId = data.bill.studentId;
          } else if (data.transaction && data.transaction.studentId) {
            targetStudentId = data.transaction.studentId;
          } else if (orderId.startsWith('SAV-')) {
            const middle = orderId.slice(4);
            const lastHyphenIndex = middle.lastIndexOf("-");
            targetStudentId = lastHyphenIndex === -1 ? middle : middle.slice(0, lastHyphenIndex);
          }

          if (targetStudentId) {
            localStorage.setItem('smp_maarif_logged_in', 'true');
            localStorage.setItem('smp_maarif_role', 'student');
            localStorage.setItem('smp_maarif_student_id', targetStudentId);
            setIsLoggedIn(true);
            setRole('student');
            setLoggedStudentId(targetStudentId);
            fetchStudentFullData(targetStudentId, false);
          }

          // Populate the successful payment invoice display states
          setPayOrderId(orderId);
          if (data.type === 'spp' && data.bill) {
            setPayAmount(data.bill.amount);
            setPayItemName(`SPP Bulan ${data.bill.month} ${data.bill.year}`);
          } else if (data.type === 'savings' && data.transaction) {
            setPayAmount(data.transaction.amount);
            setPayItemName('Simpanan Tabungan Mandiri');
          } else if (orderId.startsWith('SAV-')) {
            // fallback if transaction is already success and parsed differently
            const amountStr = orderId.split('-').pop() || '50000';
            const parsedNum = parseInt(amountStr, 10);
            setPayAmount(isNaN(parsedNum) ? 50000 : parsedNum);
            setPayItemName('Simpanan Tabungan Mandiri');
          }

          if (data.student) {
            setPayStudentName(data.student.name);
            setPayStudentNis(data.student.nis);
            setPayStudentClass(data.student.class);
          }

          // Explicitly trigger persistent show of the success screen
          setIsFromRedirect(true);
          setShowPaymentSuccessScreen(true);

          // Show elegant toast and sound beep
          const successNotif: RealtimeNotification = {
            id: 'pay-success-toast-' + Date.now(),
            title: 'Pembayaran Terkonfirmasi ✓',
            message: orderId.startsWith('SAV-')
              ? `Top up tabungan dengan order ID ${orderId} sukses terverifikasi!`
              : `Pembayaran SPP dengan order ID ${orderId} lunas terverifikasi!`,
            type: 'success',
            createdAt: new Date().toISOString()
          };
          setActiveToasts(prev => [successNotif, ...prev]);
          triggerBeep();
        }
      })
      .catch(err => {
        console.error("Gagal melakukan sinkronisasi pembayaran via redirect:", err);
      })
      .finally(() => {
        setIsLoading(false);
      });
    } else if (window.location.pathname === '/pembayaran-sukses') {
      // If we are on /pembayaran-sukses but no orderId is in url parameters, check if there is general session success
      const storeId = localStorage.getItem('smp_maarif_student_id');
      if (storeId) {
        localStorage.setItem('smp_maarif_logged_in', 'true');
        localStorage.setItem('smp_maarif_role', 'student');
        setIsLoggedIn(true);
        setRole('student');
        setLoggedStudentId(storeId);
        fetchStudentFullData(storeId, false);
      }
    }
  }, []);

  useEffect(() => {
    let interval: any;
    // Disable automatic countdown close if we are on the dedicated redirect success page!
    if (showPaymentSuccessScreen && !isFromRedirect) {
      setSuccessCountdown(5);
      interval = setInterval(() => {
        setSuccessCountdown((prev) => {
          if (prev <= 1) {
            clearInterval(interval);
            setShowPaymentSuccessScreen(false);
            setPayOrderId(null);
            setPayStudentName('');
            setPayStudentNis('');
            setPayStudentClass('');
            if (role === 'student' && currentStudent) {
              fetchStudentFullData(currentStudent.id, false);
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [showPaymentSuccessScreen, role, currentStudent, isFromRedirect]);

  // Sound generator
  const triggerBeep = () => {
    if (!playNotificationSound) return;
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5 chord note
      osc.connect(gain);
      gain.connect(ctx.destination);
      
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.12, ctx.currentTime + 0.1);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.8);
      
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.9);
    } catch (e) {
      console.log('AudioContext blocked/not allowed by browser security policies until page gesture.');
    }
  };

  // 1. Instant cached hydration + single-roundtrip /api/bootstrap background revalidation
  const initSystemData = async (silent: boolean = false) => {
    try {
      const isUserLoggedIn = localStorage.getItem('smp_maarif_logged_in') === 'true';
      const userRole = (localStorage.getItem('smp_maarif_role') as any) || 'student';
      const storedStudentId = localStorage.getItem('smp_maarif_student_id') || '';

      // Single fast round-trip bootstrap request
      const bootRes = await fetchNoCache(
        `/api/bootstrap?role=${encodeURIComponent(userRole)}&studentId=${encodeURIComponent(storedStudentId)}`
      );

      if (bootRes.ok) {
        const bootData = await bootRes.json();
        if (bootData.schoolIdentity) {
          setSchoolIdentity(bootData.schoolIdentity);
        }
        if (Array.isArray(bootData.students)) {
          setStudentsList(bootData.students);
        }
        if (Array.isArray(bootData.homerooms)) {
          setHomeroomsList(prev =>
            JSON.stringify(prev) === JSON.stringify(bootData.homerooms) ? prev : bootData.homerooms
          );
        }
        if (Array.isArray(bootData.subjectTeachers)) {
          setSubjectTeachersList(prev =>
            JSON.stringify(prev) === JSON.stringify(bootData.subjectTeachers) ? prev : bootData.subjectTeachers
          );
        }
        if (Array.isArray(bootData.schedules)) {
          setSchedulesList(bootData.schedules);
        }
        if (Array.isArray(bootData.miscBills)) {
          setMiscBillsList(bootData.miscBills);
        }
        if (bootData.midtransConfig) {
          setSysStatus(bootData.midtransConfig);
        }
        if (Array.isArray(bootData.notifications)) {
          setGlobalNotifications(bootData.notifications);
        }
        if (isUserLoggedIn) {
          if (bootData.currentStudent) {
            setCurrentStudent(bootData.currentStudent);
          }
          if (Array.isArray(bootData.bills)) {
            setStudentBills(bootData.bills);
          }
          if (Array.isArray(bootData.transactions)) {
            setStudentTransactions(
              [...bootData.transactions].sort(
                (a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
              )
            );
          }
        }
        setIsLoading(false);

        if (isUserLoggedIn) {
          // Stream full attendance and assessments in parallel without blocking UI
          Promise.allSettled([fetchAttendance(), fetchMerdekaAssessments()]);
        }
        return;
      }

      // Fallback if /api/bootstrap is unavailable
      if (!silent && studentsList.length === 0) {
        setIsLoading(true);
      }

      const identityPromise = fetchNoCache('/api/school-identity').then(async (res) => {
        if (res.ok) {
          const sData = await res.json();
          if (sData.success && sData.schoolIdentity) {
            setSchoolIdentity(sData.schoolIdentity);
          }
        }
      }).catch(e => console.error("Gagal memuat identitas sekolah", e));

      if (!isUserLoggedIn) {
        await identityPromise;
        setIsLoading(false);
        return;
      }

      const studentPromise = fetchNoCache('/api/students').then(async (res) => {
        if (res.ok) {
          const stdData = await res.json();
          setStudentsList(stdData);
          const targetId = storedStudentId || (stdData.length > 0 ? stdData[0].id : '');
          if (targetId) {
            fetchStudentFullData(targetId, userRole === 'admin' || userRole === 'homeroom', false);
          }
        }
      }).catch(e => console.error("Gagal memuat data siswa", e));

      await Promise.allSettled([identityPromise, studentPromise]);
      setIsLoading(false);

      Promise.allSettled([
        fetchAttendance(),
        fetchHomerooms(),
        fetchSubjectTeachers(),
        fetchMerdekaAssessments(),
        fetchSchedules(),
        fetchMiscBills()
      ]);

    } catch (err) {
      console.error('Failed to boot initial data', err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchAttendance = async () => {
    try {
      const attRes = await fetchNoCache('/api/attendance');
      if (attRes.ok) {
        const attData = await attRes.json();
        setAttendanceList(attData);
      }
    } catch (e) {
      console.error("Gagal memuat absensi", e);
    }
  };

  const fetchHomerooms = async () => {
    try {
      const hrRes = await fetchNoCache('/api/homerooms?fresh=true');
      if (hrRes.ok) {
        const hrData = await hrRes.json();
        setHomeroomsList(prev => {
          if (JSON.stringify(prev) === JSON.stringify(hrData)) return prev;
          return hrData;
        });
      }
    } catch (e) {
      console.error("Gagal memuat wali kelas", e);
    }
  };

  const fetchSubjectTeachers = async () => {
    try {
      const stRes = await fetchNoCache('/api/subject-teachers?fresh=true');
      if (stRes.ok) {
        const stData = await stRes.json();
        setSubjectTeachersList(prev => {
          if (JSON.stringify(prev) === JSON.stringify(stData)) return prev;
          return stData;
        });
      }
    } catch (e) {
      console.error("Gagal memuat guru mapel", e);
    }
  };

  const fetchMerdekaAssessments = async () => {
    try {
      const maRes = await fetchNoCache('/api/merdeka-assessments');
      if (maRes.ok) {
        const maData = await maRes.json();
        setMerdekaAssessmentsList(prev => {
          if (JSON.stringify(prev) === JSON.stringify(maData)) return prev;
          return maData;
        });
      }
    } catch (e) {
      console.error("Gagal memuat penilaian merdeka", e);
    }
  };

  const fetchSchedules = async () => {
    try {
      const res = await fetchNoCache('/api/curriculum/schedules');
      if (res.ok) {
        const data = await res.json();
        setSchedulesList(data);
      }
    } catch (err) {
      console.error("Gagal memuat jadwal pelajaran:", err);
    }
  };

  const fetchMiscBills = async () => {
    try {
      const res = await fetchNoCache('/api/misc-bills');
      if (res.ok) {
        const data = await res.json();
        setMiscBillsList(data);
      }
    } catch (err) {
      console.error("Gagal memuat tagihan lain-lain:", err);
    }
  };

  // Auxiliary loader to fetch a specific student profile's bills and history
  const fetchStudentFullData = async (studentId: string, isAdminOverride?: boolean, showFullLoader: boolean = false) => {
    try {
      if (showFullLoader) {
        setIsLoading(true);
      }
      const checkIsAdmin = isAdminOverride !== undefined ? isAdminOverride : (role === 'admin' || role === 'homeroom');

      if (checkIsAdmin) {
        // Fetch all student bills and total transactions for admin bookkeeping roster in parallel
        const [bRes, tRes] = await Promise.all([
          fetchNoCache('/api/admin/all-bills'),
          fetchNoCache('/api/admin/all-transactions'),
          fetchMiscBills()
        ]);
        if (bRes && bRes.ok && tRes && tRes.ok) {
          const bData = await bRes.json();
          const tData = await tRes.json();
          setStudentBills(bData);
          setStudentTransactions(tData.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
        }

        // Also fetch profile of active student selector if they exist
        if (studentId) {
          const sRes = await fetchNoCache(`/api/students/${studentId}`);
          if (sRes.ok) {
            const sData = await sRes.json();
            setCurrentStudent(sData.student);
          }
        }
      } else {
        const [res] = await Promise.all([
          fetchNoCache(`/api/students/${studentId}`),
          fetchMiscBills()
        ]);
        if (res.ok) {
          const data = await res.json();
          setCurrentStudent(data.student);
          setStudentBills(data.bills);
          // Sort transactions freshest first
          setStudentTransactions(data.transactions.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
        }
      }
      if (showFullLoader) {
        setIsLoading(false);
      }
    } catch (err) {
      console.error('Failed to load student details', err);
      if (showFullLoader) {
        setIsLoading(false);
      }
    }
  };

  const lastLocalAdminPaymentAtRef = useRef<number>(0);
  const financialRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sseRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fast financial-only refresh for payment operations
  const refreshFinancialData = async () => {
    try {
      const checkIsAdmin = roleRef.current === 'admin' || roleRef.current === 'homeroom';
      const targetId = currentStudentRef.current?.id || loggedStudentId || (studentsList.length > 0 ? studentsList[0].id : '');
      await Promise.allSettled([
        fetchNoCache('/api/students').then(async (res) => {
          if (res.ok) {
            const stdData = await res.json();
            setStudentsList(stdData);
          }
        }),
        fetchStudentFullData(targetId, checkIsAdmin, false)
      ]);
    } catch (e) {
      console.error('Failed to refresh financial data', e);
    }
  };

  const scheduleFinancialRefresh = (delayMs: number = 3000) => {
    if (financialRefreshTimerRef.current) {
      clearTimeout(financialRefreshTimerRef.current);
    }
    financialRefreshTimerRef.current = setTimeout(() => {
      financialRefreshTimerRef.current = null;
      refreshFinancialData();
    }, delayMs);
  };

  useEffect(() => {
    const handleAdminLocalPayment = (e: Event) => {
      lastLocalAdminPaymentAtRef.current = Date.now();
      const customEvt = e as CustomEvent;
      const detail = customEvt.detail || {};
      const nowIso = detail.paidAt || new Date().toISOString();

      if (Array.isArray(detail.sppBillIds) && detail.sppBillIds.length > 0) {
        const idSet = new Set(detail.sppBillIds);
        setStudentBills(prev =>
          prev.map(b =>
            idSet.has(b.id)
              ? {
                  ...b,
                  status: 'paid',
                  paidAt: nowIso,
                  paymentMethod: detail.paymentMethod || 'Manual Teller (Kolektif)',
                  orderId: detail.orderId || b.orderId
                }
              : b
          )
        );
      }

      if (Array.isArray(detail.miscBillIds) && detail.miscBillIds.length > 0) {
        const idSet = new Set(detail.miscBillIds);
        setMiscBillsList(prev =>
          prev.map(m =>
            idSet.has(m.id)
              ? {
                  ...m,
                  status: 'paid',
                  paidAmount: Number(m.amount || 0),
                  paidAt: nowIso,
                  paymentMethod: detail.paymentMethod || 'Manual Teller (Sekolah)',
                  orderId: detail.orderId || m.orderId
                }
              : m
          )
        );
      }

      if (Array.isArray(detail.miscInstallments) && detail.miscInstallments.length > 0) {
        const instByBillId = new Map<string, any>();
        const savingsDeductionByStudent = new Map<string, number>();
        const withdrawalTxs: SavingsTransaction[] = [];

        detail.miscInstallments.forEach((inst: any, idx: number) => {
          const amt = Math.round(Number(inst?.amount || 0));
          if (inst?.billId && amt > 0) {
            instByBillId.set(inst.billId, { ...inst, amount: amt });
            if (inst.paymentSource === 'savings' && inst.studentId) {
              savingsDeductionByStudent.set(
                inst.studentId,
                (savingsDeductionByStudent.get(inst.studentId) || 0) + amt
              );
              withdrawalTxs.push({
                id: detail.orderId ? `${detail.orderId}-inst-sav-${idx}` : `sav-inst-${Date.now()}-${idx}`,
                studentId: inst.studentId,
                type: 'withdrawal',
                amount: amt,
                status: 'success',
                createdAt: nowIso,
                paymentMethod: 'Potong Tabungan (Kolektif)',
                notes: inst.note ? `Cicilan ${inst.billTitle || 'Lain-lain'} (${inst.note})` : `Cicilan ${inst.billTitle || 'Lain-lain'}`
              });
            }
          }
        });

        if (instByBillId.size > 0) {
          setMiscBillsList(prev =>
            prev.map(m => {
              const entry = instByBillId.get(m.id);
              if (!entry) return m;
              const prevPaid = Math.max(0, Number(m.paidAmount || 0));
              const totalAmt = Math.max(0, Number(m.amount || 0));
              const nextPaid = Math.min(totalAmt, prevPaid + entry.amount);
              const isNowPaid = nextPaid >= totalAmt;
              const method = entry.paymentSource === 'savings'
                ? 'Potong Tabungan (Kolektif)'
                : (detail.paymentMethod || 'Manual Teller (Kolektif)');
              const prevInsts = Array.isArray(m.installments) ? m.installments : [];
              return {
                ...m,
                paidAmount: nextPaid,
                status: isNowPaid ? 'paid' : 'unpaid',
                paidAt: nowIso,
                paymentMethod: method,
                orderId: isNowPaid ? (detail.orderId || m.orderId) : undefined,
                installments: [
                  ...prevInsts,
                  {
                    id: `inst-opt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    amount: entry.amount,
                    paidAt: nowIso,
                    paymentMethod: method,
                    orderId: detail.orderId,
                    note: entry.note
                  }
                ]
              };
            })
          );
        }

        if (savingsDeductionByStudent.size > 0) {
          setStudentsList(prev =>
            prev.map(s =>
              savingsDeductionByStudent.has(s.id)
                ? { ...s, savingsBalance: Math.max(0, (s.savingsBalance || 0) - (savingsDeductionByStudent.get(s.id) || 0)) }
                : s
            )
          );
        }
        if (withdrawalTxs.length > 0) {
          setStudentTransactions(prev => [...withdrawalTxs, ...prev]);
        }
      }

      if (Array.isArray(detail.savingsDeposits) && detail.savingsDeposits.length > 0) {
        const balanceDeltaByStudent = new Map<string, number>();
        const newTxs: SavingsTransaction[] = [];
        detail.savingsDeposits.forEach((dep: any, idx: number) => {
          const amt = Number(dep.amount) || 0;
          if (dep.studentId && amt > 0) {
            balanceDeltaByStudent.set(dep.studentId, (balanceDeltaByStudent.get(dep.studentId) || 0) + amt);
            newTxs.push({
              id: detail.orderId ? `${detail.orderId}-sav-${idx}` : `sav-${Date.now()}-${idx}`,
              studentId: dep.studentId,
              type: 'deposit',
              amount: amt,
              status: 'success',
              createdAt: nowIso,
              paymentMethod: detail.paymentMethod || 'Manual Teller (Kolektif)',
              notes: dep.notes || 'Setoran Tabungan'
            });
          }
        });
        if (balanceDeltaByStudent.size > 0) {
          setStudentsList(prev =>
            prev.map(s =>
              balanceDeltaByStudent.has(s.id)
                ? { ...s, savingsBalance: (s.savingsBalance || 0) + (balanceDeltaByStudent.get(s.id) || 0) }
                : s
            )
          );
        }
        if (newTxs.length > 0) {
          setStudentTransactions(prev => [...newTxs, ...prev]);
        }
      }

      scheduleFinancialRefresh(3500);
    };

    window.addEventListener('admin-local-payment', handleAdminLocalPayment);
    return () => window.removeEventListener('admin-local-payment', handleAdminLocalPayment);
  }, []);

  // Reload current views without blocking UI or duplicating requests
  const handleReload = () => {
    initSystemData(true);
  };

  const handleLoginSuccess = (
    userRole: 'student' | 'admin' | 'homeroom' | 'subject_teacher' | 'treasurer' | 'principal' | 'waka_sarpras' | 'bk' | 'waka_kurikulum', 
    student: Student | null, 
    homeroom: HomeroomTeacher | null,
    subjectTeacher?: SubjectTeacher | null
  ) => {
    setIsLoggedIn(true);
    setRole(userRole);
    localStorage.setItem('smp_maarif_logged_in', 'true');
    localStorage.setItem('smp_maarif_role', userRole);
    
    if (userRole === 'student' && student) {
      setLoggedStudentId(student.id);
      localStorage.setItem('smp_maarif_student_id', student.id);
      setCurrentStudent(student);
      fetchStudentFullData(student.id, false);
      setLoggedHomeroom(null);
      localStorage.removeItem('smp_maarif_logged_homeroom');
      setLoggedSubjectTeacher(null);
      localStorage.removeItem('smp_maarif_logged_subject_teacher');
    } else if (userRole === 'homeroom' && homeroom) {
      setLoggedHomeroom(homeroom);
      localStorage.setItem('smp_maarif_logged_homeroom', JSON.stringify(homeroom));
      setLoggedStudentId(null);
      localStorage.removeItem('smp_maarif_student_id');
      fetchStudentFullData('', true);

      // Link assigned subject profile if available
      let targetSt = subjectTeacher;
      if (!targetSt && homeroom.subject) {
        targetSt = subjectTeachersList.find(st => st.username.toLowerCase() === homeroom.username.toLowerCase()) || {
          id: `st-sync-${homeroom.id}`,
          username: homeroom.username,
          name: homeroom.name,
          subject: homeroom.subject,
          subjectId: homeroom.subjectId,
          className: homeroom.className,
          password: homeroom.password
        };
      }
      if (targetSt) {
        setLoggedSubjectTeacher(targetSt);
        localStorage.setItem('smp_maarif_logged_subject_teacher', JSON.stringify(targetSt));
      } else {
        setLoggedSubjectTeacher(null);
        localStorage.removeItem('smp_maarif_logged_subject_teacher');
      }
    } else if (userRole === 'subject_teacher' && subjectTeacher) {
      setLoggedSubjectTeacher(subjectTeacher);
      localStorage.setItem('smp_maarif_logged_subject_teacher', JSON.stringify(subjectTeacher));
      setLoggedStudentId(null);
      localStorage.removeItem('smp_maarif_student_id');
      fetchStudentFullData('', true);

      // Check if this subject teacher is also a homeroom teacher
      const matchedHr = homeroomsList.find(h => h.username.toLowerCase() === subjectTeacher.username.toLowerCase()) || null;
      if (matchedHr) {
        setLoggedHomeroom(matchedHr);
        localStorage.setItem('smp_maarif_logged_homeroom', JSON.stringify(matchedHr));
      } else {
        setLoggedHomeroom(null);
        localStorage.removeItem('smp_maarif_logged_homeroom');
      }
    } else {
      setLoggedStudentId(null);
      localStorage.removeItem('smp_maarif_student_id');
      setLoggedHomeroom(null);
      localStorage.removeItem('smp_maarif_logged_homeroom');
      setLoggedSubjectTeacher(null);
      localStorage.removeItem('smp_maarif_logged_subject_teacher');
      if (userRole === 'waka_kurikulum' || userRole === 'admin' || userRole === 'principal') {
        fetchMerdekaAssessments();
      }
      if (studentsList.length > 0) {
        fetchStudentFullData(studentsList[0].id, true);
      } else {
        fetchStudentFullData('', true);
      }
    }
  };

  const handleLogout = () => {
    setIsLoggedIn(false);
    setLoggedStudentId(null);
    setCurrentStudent(null);
    setLoggedHomeroom(null);
    setLoggedSubjectTeacher(null);
    localStorage.removeItem('smp_maarif_logged_in');
    localStorage.removeItem('smp_maarif_role');
    localStorage.removeItem('smp_maarif_student_id');
    localStorage.removeItem('smp_maarif_logged_homeroom');
    localStorage.removeItem('smp_maarif_logged_subject_teacher');
  };

  // 2. Real-time notifications listener using Server-Sent Events (SSE)
  useEffect(() => {
    initSystemData();

    // Setup native browser EventSource
    const sse = new EventSource('/api/notifications/stream');

    sse.onopen = () => {
      console.log('SSE Real-time notification stream connected successfully!');
    };

    sse.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'heartbeat') return; // skip system check

        // Parse notification
        const rawNotification: RealtimeNotification = data;
        
        const currentRole = roleRef.current;
        const activeStud = currentStudentRef.current;

        // Strictly filter notification by account:
        // - Student A ONLY receives Student A's Lunas/Tabungan/BK notifications + Broadcast Tagihan Terbit
        // - Student A NEVER receives Student B's Lunas/Tabungan notifications
        if (!isNotificationForAccount(rawNotification, currentRole, activeStud)) {
          return;
        }

        // Push to top of notifications array
        setGlobalNotifications(prev => [rawNotification, ...prev]);
        
        // Push to active dynamic toasts for temporary floating displays
        setActiveToasts(prev => [rawNotification, ...prev]);

        // Auto-dismiss floating toast after 4 seconds
        setTimeout(() => {
          setActiveToasts(prev => prev.filter(t => t.id !== rawNotification.id));
        }, 4000);
        
        // Play notification ding chime!
        triggerBeep();

        // Trigger native Browser & Installed PWA Push Notification (especially for SPP, Tabungan, Pembayaran Lain-lain: Tagihan Terbit & Lunas)
        if (isFinancialPushNotification(rawNotification) || currentRole === 'student') {
          triggerBrowserAndPwaPushNotification(rawNotification, {
            schoolLogo: schoolIdentity?.logo
          }).catch(() => {});
        }

        // If Midtrans payment modal is open and we receive a success notification, auto-close it after a short delay
        if (isPayModalOpenRef.current && rawNotification.type === 'payment') {
          if (!activeStud || rawNotification.studentId === activeStud.id) {
            console.log('Detected real-time payment success notification via SSE! Auto-closing Midtrans modal...');
            setTimeout(() => {
              if (handlePaymentSuccessRef.current) {
                handlePaymentSuccessRef.current();
              }
            }, 1500);
          }
        }

        // Bidirectional reactive sync: If the transaction belongs to our currently selected student profile,
        // we automatically trigger an API query to sync the screen with the new funds or paid bills!
        const relatedToActiveStud = activeStud && (rawNotification.studentId === undefined || rawNotification.studentId === activeStud.id);
        
        // Update general catalog (student balances/bills might have shifted)
        const isFinancialNotif =
          rawNotification.id.startsWith('notif-spp') ||
          rawNotification.id.startsWith('notif-misc') ||
          rawNotification.id.startsWith('notif-sav') ||
          rawNotification.id.startsWith('notif-cart') ||
          rawNotification.type === 'payment';

        // If this financial notification came from an admin payment processed locally within the last 6 seconds,
        // skip the immediate heavy re-download of all 10,000+ bills so the receipt print modal stays instant and smooth.
        if (currentRole === 'admin' && isFinancialNotif && Date.now() - lastLocalAdminPaymentAtRef.current < 6000) {
          return;
        }

        // Debounce SSE background re-sync so bursts of notifications do not trigger multiple parallel downloads
        if (sseRefreshTimerRef.current) {
          clearTimeout(sseRefreshTimerRef.current);
        }
        sseRefreshTimerRef.current = setTimeout(() => {
          sseRefreshTimerRef.current = null;
          fetch('/api/students')
            .then(res => res.json())
            .then(dataList => {
              setStudentsList(prev => {
                if (JSON.stringify(prev) === JSON.stringify(dataList)) return prev;
                return dataList;
              });
              const freshActiveStud = currentStudentRef.current;
              if (freshActiveStud) {
                const freshActive = dataList.find((s: any) => s.id === freshActiveStud.id);
                if (freshActive) {
                  fetchStudentFullData(freshActive.id);
                }
              }
            })
            .catch(() => {});

          fetchMiscBills();

          if (!isFinancialNotif) {
            fetchSchedules();
            fetchMerdekaAssessments();
            fetchAttendance();
            fetchHomerooms();
            fetchSubjectTeachers();
          }
        }, currentRole === 'admin' ? 1800 : 300);

      } catch (err) {
        console.error('Error handling push SSE message', err);
      }
    };

    sse.onerror = (err) => {
      console.error('SSE connection lost. Reconnecting in background...', err);
    };

    // Window focus re-synchronization: When returning from public web or another tab, automatically refresh state
    const onWindowFocus = () => {
      fetchHomerooms();
      fetchSubjectTeachers();
      fetchAttendance();
    };
    window.addEventListener('focus', onWindowFocus);

    // Continuous background client poll (every 30s) to keep dev and public perfectly synchronized
    const liveClientSyncInterval = setInterval(() => {
      fetchHomerooms();
      fetchSubjectTeachers();
    }, 30000);

    return () => {
      sse.close();
      if (sseRefreshTimerRef.current) clearTimeout(sseRefreshTimerRef.current);
      if (financialRefreshTimerRef.current) clearTimeout(financialRefreshTimerRef.current);
      window.removeEventListener('focus', onWindowFocus);
      clearInterval(liveClientSyncInterval);
    };
  }, []);

  // Dismiss dynamic toast alert manually
  const handleDismissToast = (id: string) => {
    setActiveToasts(prev => prev.filter(n => n.id !== id));
  };

  // Delete individual notification from history log
  const handleDeleteHistoryNotification = (id: string) => {
    setGlobalNotifications(prev => prev.filter(n => n.id !== id));
  };

  // Clear all notification history logs
  const handleClearAllHistory = () => {
    setGlobalNotifications([]);
  };

  // Modern relative/formatted timestamp helper for logs
  const formatNotifTime = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      const now = new Date();
      const isToday = d.toDateString() === now.toDateString();
      const yesterday = new Date();
      yesterday.setDate(now.getDate() - 1);
      const isYesterday = d.toDateString() === yesterday.toDateString();
      
      const timeStr = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';
      if (isToday) {
        return `Hari ini, ${timeStr}`;
      } else if (isYesterday) {
        return `Kemarin, ${timeStr}`;
      } else {
        return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) + `, ${timeStr}`;
      }
    } catch (e) {
      return dateStr;
    }
  };

  // 3. SPP Payment Initializer (Opens Review Modal First)
  const handlePaySpp = async (bill: SppBill) => {
    setSppReviewBill(bill);
    setIsSppReviewOpen(true);
  };

  // Actual checkout execution after review approval
  const executePaySppSnap = async (bill: SppBill) => {
    try {
      setIsLoading(true);
      const res = await fetch('/api/pay-spp-snap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ billId: bill.id, origin: window.location.origin })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Gagal memanggil API Pembayaran SPP.');
      }

      const payData = await res.json();
      setPayToken(payData.token);
      setPayOrderId(payData.orderId);
      setPayAmount(payData.totalAmount || bill.amount);
      setPayItemName(`SPP Bulanan - ${bill.month} ${bill.year}`);
      setPayIsSimulated(payData.isSimulated);

      const targetStudent = studentsList.find(s => s.id === bill.studentId) || currentStudent;
      setPayStudentName(targetStudent?.name || "Siswa");
      setPayStudentNis(targetStudent?.nis || "-");
      setPayStudentClass(targetStudent?.class || "-");
      
      setIsLoading(false);
      setIsPayModalOpen(true);

      if (role === 'admin') {
        setAdminSppBillToPrintCandidate(bill.id);
      }
    } catch (err: any) {
      console.error(err);
      alert(err.message || 'Maaf, sistem tidak bisa menyiapkan invoice Midtrans saat ini. Coba lagi.');
      setIsLoading(false);
    }
  };

  const handlePayMiscSnap = async (bill: MiscBill, installmentAmount?: number) => {
    try {
      setIsLoading(true);
      const remaining = Math.max(0, Number(bill.amount || 0) - Number(bill.paidAmount || 0));
      const requestedAmount = installmentAmount !== undefined && installmentAmount > 0 ? Math.round(installmentAmount) : undefined;
      const res = await fetch('/api/pay-misc-snap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billId: bill.id,
          installmentAmount: requestedAmount,
          origin: window.location.origin
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Gagal memanggil API Pembayaran Lain-lain.');
      }

      const payData = await res.json();
      const finalAmount = Number(payData.totalAmount) || requestedAmount || remaining || bill.amount;
      const isPartial = bill.allowInstallment && (finalAmount < bill.amount || Number(bill.paidAmount || 0) > 0);
      setPayToken(payData.token);
      setPayOrderId(payData.orderId);
      setPayAmount(finalAmount);
      setPayItemName(isPartial ? `Cicilan ${bill.title}` : bill.title);
      setPayIsSimulated(payData.isSimulated);

      const targetStudent = studentsList.find(s => s.id === bill.studentId) || currentStudent;
      setPayStudentName(targetStudent?.name || "Siswa");
      setPayStudentNis(targetStudent?.nis || "-");
      setPayStudentClass(targetStudent?.class || "-");
      
      setIsLoading(false);
      setIsPayModalOpen(true);
    } catch (err: any) {
      console.error(err);
      alert(err.message || 'Maaf, sistem tidak bisa menyiapkan invoice Midtrans saat ini. Coba lagi.');
      setIsLoading(false);
    }
  };

  const handlePayCartSnap = async (billIds: string[]) => {
    try {
      setIsLoading(true);
      const res = await fetch('/api/pay-cart-snap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ billIds, studentId: currentStudent?.id, origin: window.location.origin })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Gagal memanggil API Pembayaran Keranjang.');
      }

      const payData = await res.json();
      setPayToken(payData.token);
      setPayOrderId(payData.orderId);
      setPayAmount(Number(payData.totalAmount) || 0);
      setPayItemName(payData.itemCount ? `Pembayaran Keranjang (${payData.itemCount} Item)` : 'Pembayaran Keranjang');
      setPayIsSimulated(payData.isSimulated || false);

      const targetStudent = currentStudent;
      setPayStudentName(targetStudent?.name || "Siswa");
      setPayStudentNis(targetStudent?.nis || "-");
      setPayStudentClass(targetStudent?.class || "-");
      
      setIsLoading(false);
      setIsPayModalOpen(true);
    } catch (err: any) {
      console.error(err);
      alert(err.message || 'Maaf, sistem tidak bisa menyiapkan invoice Midtrans saat ini. Coba lagi.');
      setIsLoading(false);
    }
  };

  // 4. Tabungan Deposit Initializer (Opens Review Modal First)
  const handleDepositSavings = async (amount: number, studentId?: string) => {
    const sId = studentId || currentStudent?.id;
    if (!sId) return;
    setSavingsReviewAmount(amount);
    setSavingsReviewStudentId(sId);
    setIsSppReviewOpen(true);
  };

  // Actual savings checkout execution after review approval
  const executeDepositSavingsSnap = async (amount: number, sId: string) => {
    const targetStudent = sId === currentStudent?.id ? currentStudent : studentsList.find(s => s.id === sId) || null;
    if (!targetStudent) return;
    try {
      setIsLoading(true);
      const res = await fetch('/api/deposit-savings-snap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: sId,
          amount,
          origin: window.location.origin
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Gagal memanggil API Buku Tabungan.');
      }

      const payData = await res.json();
      setPayToken(payData.token);
      setPayOrderId(payData.orderId);
      setPayAmount(payData.totalAmount || amount);
      setPayItemName(`Setoran Tabungan - ${targetStudent.name}`);
      setPayIsSimulated(payData.isSimulated);

      setPayStudentName(targetStudent.name || "Siswa");
      setPayStudentNis(targetStudent.nis || "-");
      setPayStudentClass(targetStudent.class || "-");

      setIsLoading(false);
      setIsPayModalOpen(true);

      if (role === 'admin') {
        setAdminSavingsToPrintCandidate({ studentId: sId, orderId: payData.orderId, amount });
      }
    } catch (err: any) {
      console.error(err);
      alert(err.message || 'Gagal memicu setoran online Midtrans.');
      setIsLoading(false);
    }
  };

  // 5. Simulated Withdrawal request from client-side (requests/submits pending withdrawal)
  const handleWithdrawSavings = async (amount: number, notes: string): Promise<boolean> => {
    if (!currentStudent) return false;
    try {
      const res = await fetch('/api/student/withdraw-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: currentStudent.id,
          amount,
          notes
        })
      });
      if (res.ok) {
        initSystemData();
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Administrative confirm/approve or reject pending student withdrawal request
  const handleConfirmWithdrawal = async (transactionId: string, action: 'approve' | 'reject'): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/savings-confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionId, action })
      });
      if (res.ok) {
        initSystemData();
        return true;
      } else {
        const errData = await res.json();
        alert(errData.error || 'Gagal memproses pengajuan.');
        return false;
      }
    } catch (err) {
      console.error(err);
      alert('Gagal menghubungi server.');
      return false;
    }
  };

  // Administrative Bulk Savings Withdrawal
  const handleBulkWithdrawSavings = async (
    targetOrGrade: any,
    amountParam?: number,
    notesParam?: string,
    allowDebtParam?: boolean
  ): Promise<any> => {
    try {
      let body: any = {};
      if (typeof targetOrGrade === 'object' && targetOrGrade !== null) {
        body = targetOrGrade;
      } else {
        body = {
          grade: targetOrGrade,
          amount: amountParam,
          notes: notesParam,
          allowDebt: allowDebtParam ?? true
        };
      }

      const res = await fetch('/api/admin/savings-bulk-withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (res.ok) {
        initSystemData();
        return data;
      } else {
        alert(data.error || 'Gagal memproses penarikan massal.');
        return null;
      }
    } catch (err) {
      console.error(err);
      alert('Gagal menghubungi server.');
      return null;
    }
  };

  // Change Student Password handler
  const handleChangePassword = async (studentId: string, oldPassword?: string, newPassword?: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetch('/api/students/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId, oldPassword, newPassword })
      });
      if (res.ok) {
        // Reload all data to synchronize password dynamically in-memory
        initSystemData();
        return { success: true };
      } else {
        const errData = await res.json();
        return { success: false, error: errData.error || 'Gagal mengubah sandi.' };
      }
    } catch (err) {
      console.error(err);
      return { success: false, error: 'Kesalahan jaringan server.' };
    }
  };

  // Admin Manual SPP Verification (Cash clearance)
  const handlePaySppManual = async (billId: string): Promise<any> => {
    try {
      lastLocalAdminPaymentAtRef.current = Date.now();
      const nowIso = new Date().toISOString();
      const tempOrderId = `ORD-MANUAL-${Date.now()}`;
      setStudentBills(prev =>
        prev.map(b =>
          b.id === billId
            ? { ...b, status: 'paid', paidAt: nowIso, paymentMethod: 'Manual Teller (Sekolah)', orderId: b.orderId || tempOrderId }
            : b
        )
      );
      const res = await fetch('/api/admin/pay-spp-manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ billId })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.bill) {
          setStudentBills(prev => prev.map(b => b.id === billId ? data.bill : b));
        }
        scheduleFinancialRefresh(3500);
        return data.bill || true;
      }
      scheduleFinancialRefresh(500);
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  };

  // Admin Cancel/Void Manual SPP
  const handleCancelSppManual = async (billId: string): Promise<any> => {
    try {
      lastLocalAdminPaymentAtRef.current = Date.now();
      const res = await fetch('/api/admin/cancel-spp-manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ billId })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.bill) {
          setStudentBills(prev => prev.map(b => b.id === billId ? data.bill : b));
        }
        scheduleFinancialRefresh(2500);
        return { success: true, bill: data.bill };
      } else {
        const errData = await res.json();
        return { success: false, error: errData.error || 'Gagal membatalkan pembayaran SPP.' };
      }
    } catch (err) {
      console.error(err);
      return { success: false, error: 'Kesalahan jaringan server.' };
    }
  };

  // Admin Manual Savings ledger deposit/withdrawal
  const handleSavingsManual = async (studentId: string, type: 'deposit' | 'withdrawal', amount: number, notes: string): Promise<any> => {
    try {
      lastLocalAdminPaymentAtRef.current = Date.now();
      const res = await fetch('/api/admin/savings-manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId,
          type,
          amount,
          notes
        })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.student) {
          setStudentsList(prev => prev.map(s => s.id === studentId ? data.student : s));
        }
        if (data.transaction) {
          setStudentTransactions(prev => [data.transaction, ...prev]);
        }
        scheduleFinancialRefresh(3500);
        return data.transaction || true;
      }
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  };

  // Admin broadcast trigger
  const handleBroadcastNotification = async (title: string, message: string, type: 'info' | 'success' | 'warning' | 'payment', category?: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/notifications/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          message,
          type,
          category
        })
      });
      return res.ok;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Create Student
  const handleCreateStudent = async (studentData: { nis: string; name: string; class: string; email: string; phone: string; initialSavings: number; gender?: string; customSppRate?: number }): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/students', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(studentData)
      });
      if (res.ok) {
        initSystemData();
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Update Student
  const handleUpdateStudent = async (
    id: string,
    studentData: {
      nis: string;
      name: string;
      class: string;
      email: string;
      phone: string;
      password?: string;
      gender?: string;
      mutationDate?: string;
      mutationReason?: string;
      mutationDestination?: string;
      customSppRate?: number | null;
    }
  ): Promise<boolean> => {
    try {
      const res = await fetch(`/api/admin/students/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(studentData)
      });
      if (res.ok) {
        initSystemData();
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Delete Student
  const handleDeleteStudent = async (id: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/admin/students/${id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        // Automatically select another student if deleted student was the active checkout selector
        const nextStudents = studentsList.filter(s => s.id !== id);
        if (nextStudents.length > 0) {
          localStorage.setItem('smp_maarif_student_id', nextStudents[0].id);
        } else {
          localStorage.removeItem('smp_maarif_student_id');
        }
        initSystemData();
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Batch Import Students Kolektif
  const handleImportStudents = async (
    list: Array<{
      nis: string;
      name: string;
      class: string;
      email: string;
      phone: string;
      initialSavings?: number;
      gender?: string;
      password?: string;
    }>,
  ): Promise<{ success: boolean; addedCount: number; updatedCount: number }> => {
    try {
      const res = await fetch('/api/admin/students/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentsList: list })
      });
      if (res.ok) {
        const data = await res.json();
        initSystemData();
        return { success: true, addedCount: data.addedCount || 0, updatedCount: data.updatedCount || 0 };
      }
      return { success: false, addedCount: 0, updatedCount: 0 };
    } catch (err) {
      console.error(err);
      return { success: false, addedCount: 0, updatedCount: 0 };
    }
  };

  // Batalkan Import Kolektif Siswa Terakhir
  const handleUndoLastImport = async (): Promise<{ success: boolean; message: string }> => {
    try {
      const res = await fetch('/api/admin/students/undo-last-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();
      if (res.ok && data.success) {
        initSystemData();
        return { success: true, message: data.message || 'Import kolektif berhasil dibatalkan.' };
      }
      return { success: false, message: data.error || 'Gagal membatalkan import data.' };
    } catch (err: any) {
      console.error(err);
      return { success: false, message: err?.message || 'Terjadi kesalahan koneksi saat membatalkan import.' };
    }
  };

  // Batch Import Teachers (Wali Kelas & Guru Mapel)
  const handleImportTeachers = async (
    homerooms: Array<{ username: string; name: string; className: string; password?: string }>,
    subjectTeachers: Array<{ username: string; name: string; subject: string; password?: string }>
  ): Promise<{ success: boolean; homeroomsAdded: number; homeroomsUpdated: number; subjectsAdded: number; subjectsUpdated: number }> => {
    try {
      const res = await fetch('/api/admin/teachers/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ homerooms, subjectTeachers })
      });
      if (res.ok) {
        const data = await res.json();
        setHomeroomsList(data.homeroomsList || []);
        setSubjectTeachersList(data.subjectTeachersList || []);
        initSystemData();
        return {
          success: true,
          homeroomsAdded: data.summary?.homeroomsAdded || 0,
          homeroomsUpdated: data.summary?.homeroomsUpdated || 0,
          subjectsAdded: data.summary?.subjectsAdded || 0,
          subjectsUpdated: data.summary?.subjectsUpdated || 0
        };
      }
      return { success: false, homeroomsAdded: 0, homeroomsUpdated: 0, subjectsAdded: 0, subjectsUpdated: 0 };
    } catch (err) {
      console.error(err);
      return { success: false, homeroomsAdded: 0, homeroomsUpdated: 0, subjectsAdded: 0, subjectsUpdated: 0 };
    }
  };

  // Create Homeroom Teacher CRUD
  const handleCreateHomeroom = async (homeroomData: {
    username: string;
    name: string;
    className: string;
    password?: string;
    skUrl?: string;
    subject?: string;
    subjectId?: string;
    subjects?: string[];
  }): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/homerooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(homeroomData)
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setHomeroomsList(data.homeroomTeachers || []);
          return true;
        }
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Update Homeroom Teacher CRUD
  const handleUpdateHomeroom = async (
    id: string,
    homeroomData: {
      username?: string;
      name?: string;
      className?: string;
      password?: string;
      skUrl?: string;
      subject?: string;
      subjectId?: string;
      subjects?: string[];
    }
  ): Promise<boolean> => {
    try {
      const res = await fetch(`/api/admin/homerooms/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(homeroomData)
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setHomeroomsList(data.homeroomTeachers || []);
          return true;
        }
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Delete Homeroom Teacher CRUD
  const handleDeleteHomeroom = async (id: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/admin/homerooms/${id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setHomeroomsList(data.homeroomTeachers || []);
          return true;
        }
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Create Subject Teacher CRUD
  const handleCreateSubjectTeacher = async (stData: { username: string; name: string; subject: string; password?: string }): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/subject-teachers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(stData)
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setSubjectTeachersList(data.subjectTeachers || []);
          return true;
        }
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Update Subject Teacher CRUD
  const handleUpdateSubjectTeacher = async (id: string, stData: { username?: string; name?: string; subject?: string; password?: string }): Promise<boolean> => {
    try {
      const res = await fetch(`/api/admin/subject-teachers/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(stData)
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setSubjectTeachersList(data.subjectTeachers || []);
          return true;
        }
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Delete Subject Teacher CRUD
  const handleDeleteSubjectTeacher = async (id: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/admin/subject-teachers/${id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setSubjectTeachersList(data.subjectTeachers || []);
          return true;
        }
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Auto-generate Subject Teachers bulk action
  const handleAutoGenerateSubjectTeachers = async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/subject-teachers/auto-generate', {
        method: 'POST'
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setSubjectTeachersList(data.subjectTeachers || []);
          return true;
        }
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Batch save attendance for Class Room
  const handleSaveBatchAttendance = async (logs: { studentId: string; date: string; status: 'Hadir' | 'Sakit' | 'Izin' | 'Alpa' | 'Terlambat'; notes: string }[]): Promise<boolean> => {
    try {
      const res = await fetch('/api/attendance/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ logs })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setAttendanceList(data.attendanceLogs || []);
          return true;
        }
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Success handler once a payment is fully captured
  const handlePaymentSuccess = () => {
    lastLocalAdminPaymentAtRef.current = Date.now();
    setIsPayModalOpen(false);
    setPayToken(null);
    // Keep setPayOrderId intact so the success page has access to the ID. It will be cleared upon dismissal.

    // Create a beautiful success toast notification with checkicon
    const successNotif: RealtimeNotification = {
      id: 'pay-success-toast-' + Date.now(),
      title: 'Pembayaran Berhasil! ✓',
      message: `${payItemName || 'SPP'} sebesar Rp ${payAmount.toLocaleString('id-ID')} lunas terverifikasi.`,
      type: 'success',
      createdAt: new Date().toISOString()
    };
    setActiveToasts(prev => [successNotif, ...prev]);
    triggerBeep();

    // Only show the student countdown digital receipt screen for non-admin roles.
    // For Admin Panel, immediately open AdminPanel's official Receipt Print Preview modal (Standar / Thermal)!
    if (role !== 'admin') {
      setShowPaymentSuccessScreen(true);
    }

    if (role === 'admin' && adminSppBillToPrintCandidate) {
      const paidAtNow = new Date().toISOString();
      setStudentBills(prev =>
        prev.map(b =>
          b.id === adminSppBillToPrintCandidate
            ? { ...b, status: 'paid', paidAt: paidAtNow, paymentMethod: 'Midtrans (Online / QRIS)', orderId: payOrderId || b.orderId }
            : b
        )
      );
      setAdminSppBillToPrint(adminSppBillToPrintCandidate);
      setAdminSppBillToPrintCandidate(null);
    }

    if (role === 'admin' && adminSavingsToPrintCandidate) {
      const { studentId, orderId, amount } = adminSavingsToPrintCandidate;
      setStudentsList(prev =>
        prev.map(s =>
          s.id === studentId
            ? { ...s, savingsBalance: (s.savingsBalance || 0) + Number(amount || 0) }
            : s
        )
      );
      setStudentTransactions(prev => [
        {
          id: orderId || `sav-${Date.now()}`,
          orderId,
          studentId,
          type: 'deposit',
          amount,
          status: 'success',
          paymentMethod: 'Midtrans (Online / QRIS)',
          notes: 'Setoran Tabungan via Midtrans',
          createdAt: new Date().toISOString()
        },
        ...prev
      ]);
      setAdminSavingsToPrint(adminSavingsToPrintCandidate);
      setAdminSavingsToPrintCandidate(null);
    }

    // Refresh records in background without blocking the receipt preview modal
    if (currentStudent) {
      const targetOrderId = payOrderId;
      setTimeout(() => {
        fetch('/api/student/auto-reconcile-retry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId: currentStudent.id, orderId: targetOrderId || undefined })
        }).catch(console.error);
      }, 300);
    }
    scheduleFinancialRefresh(role === 'admin' ? 3500 : 300);
  };

  useEffect(() => {
    handlePaymentSuccessRef.current = handlePaymentSuccess;
  }, [handlePaymentSuccess]);

  const handleUpdateSchoolIdentity = async (updatedData: Partial<SchoolIdentity>): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/set-school-identity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedData)
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.schoolIdentity) {
          setSchoolIdentity(data.schoolIdentity);
          return true;
        }
      } else {
        const errorText = await res.text().catch(() => '');
        console.error('Server error update school identity:', res.status, errorText);
      }
      return false;
    } catch (err) {
      console.error('Network error update school identity:', err);
      return false;
    }
  };

  const activeLoadingLogo = schoolIdentity?.loadingLogo || schoolIdentity?.logo || '/pwa-192x192.png';

  if (isSpmbView) {
    return (
      <Suspense fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50">
          <div className="flex flex-col items-center gap-3">
            <div className="w-16 h-16 rounded-2xl bg-white p-2 shadow-md border border-slate-200 flex items-center justify-center overflow-hidden animate-pulse">
              <img src={activeLoadingLogo} alt="Logo" className="w-full h-full object-contain" />
            </div>
            <Loader2 className="w-6 h-6 text-emerald-600 animate-spin" />
            <p className="text-xs font-bold text-slate-600">Memuat Portal SPMB...</p>
          </div>
        </div>
      }>
        <SpmbLandingPage
          schoolIdentity={schoolIdentity}
          isProduction={sysStatus?.isProduction || false}
          midtransClientKey={sysStatus?.clientKey || ""}
          onBackToLogin={() => {
            setIsSpmbView(false);
            const cleanUrl = window.location.origin + '/';
            window.history.pushState({}, document.title, cleanUrl);
          }}
        />
      </Suspense>
    );
  }

  if (isGuestBookView) {
    return (
      <Suspense fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-900 text-white">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
            <p className="text-xs font-bold text-slate-300">Membuka Formulir Buku Tamu Digital...</p>
          </div>
        </div>
      }>
        <GuestBookPublicForm
          schoolIdentity={schoolIdentity}
        />
      </Suspense>
    );
  }

  if (isScheduleKioskView) {
    return (
      <Suspense fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
            <p className="text-xs font-bold text-slate-300">Membuka Layar KIOSK Jadwal Pelajaran Aktif (WIB)...</p>
          </div>
        </div>
      }>
        <ScheduleKioskModal
          isOpen={true}
          isStandalonePage={true}
          onClose={() => {
            setIsScheduleKioskView(false);
            const cleanUrl = window.location.origin + '/';
            window.history.pushState({}, document.title, cleanUrl);
          }}
          schedules={periodicSchedules}
          availableClasses={Array.from(new Set(periodicHomerooms.map(h => h.className).filter(Boolean)))}
          schoolIdentity={schoolIdentity}
          academicYear={selectedAcademicYear}
        />
      </Suspense>
    );
  }

  return (
    <div id="application-container" className="min-h-screen flex flex-col bg-slate-50 antialiased font-sans">
      
      {/* Toast Alert Engine (Listens globally to active SSE events) */}
      <NotificationToast
        notifications={activeToasts}
        onDismiss={handleDismissToast}
      />

      {/* Drawer Riwayat Notifikasi */}
      <AnimatePresence>
        {isNotifHistoryOpen && (
          <div className="fixed inset-0 z-50 flex justify-end no-print" id="notification-history-modal">
            {/* Backdrop Overlay */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsNotifHistoryOpen(false)}
              className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs cursor-pointer"
            />
            
            {/* Slide-out Panel */}
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 26, stiffness: 220 }}
              className="relative w-full max-w-md bg-white h-full shadow-2xl flex flex-col border-l border-slate-200"
            >
              {/* Header */}
              <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                <div className="flex items-center gap-2">
                  <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
                    <Bell size={18} className="animate-bounce" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-800 text-sm">Riwayat Notifikasi</h3>
                    <p className="text-[10px] text-slate-400 font-medium">Update real-time aktivitas sekolah</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsNotifHistoryOpen(false)}
                  className="p-1.5 hover:bg-slate-100 text-slate-400 hover:text-slate-600 rounded-lg transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Toolbar & Filter */}
              <div className="p-4 border-b border-slate-100 flex flex-col gap-2.5 bg-white">
                <PushNotificationToggleBanner
                  variant="card"
                  accountName={role === 'student' ? currentStudent?.name : undefined}
                  studentId={role === 'student' ? currentStudent?.id : undefined}
                  schoolLogo={schoolIdentity?.logo}
                />

                <div className="relative">
                  <input
                    type="text"
                    placeholder="Cari notifikasi..."
                    value={notifSearchQuery}
                    onChange={(e) => setNotifSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-lg text-xs focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-505 font-medium"
                  />
                  <div className="absolute left-2.5 top-2.5 text-slate-400">
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                  </div>
                </div>

                {/* Category Filter Tabs */}
                {(() => {
                  const roleFilteredNotifs = globalNotifications.filter(n =>
                    isNotificationForAccount(n, role, currentStudent)
                  );

                  const counts = getCategoryCounts(roleFilteredNotifs, notifSearchQuery);

                  return (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none select-none">
                      {CATEGORY_TABS.map((tab) => {
                        const count = counts[tab.id] || 0;
                        const isActive = activeNotifCategory === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveNotifCategory(tab.id)}
                            className={`px-2.5 py-1 rounded-xl border text-[10.5px] font-extrabold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                              isActive ? tab.activeClass : tab.inactiveClass
                            }`}
                          >
                            <span>{tab.shortLabel}</span>
                            <span
                              className={`px-1.5 py-0.2 text-[9px] rounded-full font-black ${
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

                {globalNotifications.length > 0 && (
                  <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-50">
                    <span className="text-slate-500 font-semibold">Total: {
                      (() => {
                        const roleFilteredNotifs = globalNotifications.filter(n =>
                          isNotificationForAccount(n, role, currentStudent)
                        );
                        return filterNotificationsByCategory(roleFilteredNotifs, activeNotifCategory, notifSearchQuery).length;
                      })()
                    } pesan</span>
                    <button
                      onClick={handleClearAllHistory}
                      className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-800 font-bold transition-colors cursor-pointer uppercase tracking-wider text-[9px]"
                    >
                      <Trash2 size={11} /> Hapus Semua
                    </button>
                  </div>
                )}
              </div>

              {/* Message Feed */}
              <div className="flex-grow overflow-y-auto p-4 flex flex-col gap-3 min-h-0">
                {(() => {
                  const roleFilteredNotifs = globalNotifications.filter(n =>
                    isNotificationForAccount(n, role, currentStudent)
                  );

                  const filtered = filterNotificationsByCategory(roleFilteredNotifs, activeNotifCategory, notifSearchQuery);

                  if (filtered.length === 0) {
                    return (
                      <div className="flex flex-col items-center justify-center text-center py-20 px-6 gap-3">
                        <div className="w-12 h-12 rounded-full bg-slate-50 flex items-center justify-center border border-slate-100 text-slate-350">
                          <Bell size={20} className="text-slate-400" />
                        </div>
                        <div>
                          <h4 className="font-bold text-slate-700 text-xs">Belum Ada Notifikasi Pada Kategori Ini</h4>
                          <p className="text-[11px] text-slate-400 mt-1 leading-relaxed max-w-[240px] mx-auto">
                            {notifSearchQuery ? 'Tidak menemukan notifikasi dengan kata kunci tersebut.' : 'Semua kuitansi pelunasan, mutasi pinjaman/tabungan, KBM, BK, dan siaran pengumuman akan tercatat di sini.'}
                          </p>
                        </div>
                      </div>
                    );
                  }

                  return filtered.map((notif) => {
                    const category = getNotificationCategory(notif);
                    let badgePillClass = 'bg-slate-100 text-slate-700 border-slate-200';
                    let categoryLabel = 'Admin / Lainnya';

                    if (category === 'kbm') {
                      badgePillClass = 'bg-sky-100 text-sky-800 border-sky-200';
                      categoryLabel = 'KBM & Akademik';
                    } else if (category === 'pembayaran') {
                      badgePillClass = 'bg-emerald-100 text-emerald-800 border-emerald-200';
                      categoryLabel = 'Pembayaran & Keuangan';
                    } else if (category === 'bk') {
                      badgePillClass = 'bg-purple-100 text-purple-800 border-purple-200';
                      categoryLabel = 'BK & Konseling';
                    } else {
                      badgePillClass = 'bg-indigo-100 text-indigo-800 border-indigo-200';
                      categoryLabel = 'Admin & Pengumuman';
                    }

                    let IconComp = Info;
                    let iconColor = 'bg-blue-50 text-blue-700 border-blue-100';
                    
                    if (notif.type === 'success') {
                      IconComp = CheckCircle2;
                      iconColor = 'bg-emerald-50 text-emerald-700 border-emerald-100';
                    } else if (notif.type === 'warning') {
                      IconComp = AlertTriangle;
                      iconColor = 'bg-amber-50 text-amber-700 border-amber-100';
                    } else if (notif.type === 'payment') {
                      IconComp = CreditCard;
                      iconColor = 'bg-teal-50 text-teal-700 border-teal-100';
                    }

                    return (
                      <motion.div
                        key={notif.id}
                        layoutId={`notif-card-${notif.id}`}
                        className="p-3 bg-slate-50 border border-slate-200/60 rounded-xl hover:bg-slate-100/50 transition-all flex gap-3 relative group"
                      >
                        <div className={`p-1.5 rounded-lg border h-fit self-start shrink-0 ${iconColor}`}>
                          <IconComp size={15} />
                        </div>
                        <div className="flex-grow min-w-0 pr-4">
                          <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                            <span className={`px-2 py-0.2 rounded-md border text-[8.5px] font-black uppercase tracking-wider ${badgePillClass}`}>
                              {categoryLabel}
                            </span>
                            <span className="text-[9.5px] font-mono text-slate-500 font-bold ml-auto">
                              {formatNotifTime(notif.createdAt)}
                            </span>
                          </div>
                          <h4 className="font-extrabold text-xs text-slate-950 leading-tight">
                            {notif.title}
                          </h4>
                          <p className="text-xs text-slate-800 mt-1.5 leading-relaxed break-words font-medium">
                            {notif.message || (notif as any).pesan || (notif as any).notes || "Pemberitahuan resmi dari pihak sekolah."}
                          </p>
                        </div>
                        <button
                          onClick={() => handleDeleteHistoryNotification(notif.id)}
                          className="absolute right-2 top-2 p-1 text-slate-400 hover:text-rose-600 rounded-md hover:bg-slate-100 opacity-0 group-hover:opacity-100 transition-all cursor-pointer"
                          title="Hapus"
                        >
                          <X size={12} />
                        </button>
                      </motion.div>
                    );
                  });
                })()}
              </div>

              {/* Footer */}
              <div className="p-3 border-t border-slate-100 text-center text-[10px] text-slate-400 bg-slate-50/50 font-medium">
                Sistem Informasi SMP Maarif NU Pandaan
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* QR Scanned Item Details Modal Overlay */}
      <AnimatePresence>
        {isScanningActive && (
          <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden flex flex-col"
            >
              <div className="p-4.5 bg-indigo-600 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-white/10 rounded-lg text-white">
                    <QrCode size={18} />
                  </div>
                  <h3 className="font-extrabold text-xs tracking-wider uppercase">Spesifikasi Detail Aset</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsScanningActive(false)}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer transition-colors"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-6 flex flex-col text-left">
                {scanErrorMsg ? (
                  <div className="flex flex-col items-center text-center py-6 gap-3">
                    <div className="w-12 h-12 rounded-full bg-rose-50 flex items-center justify-center text-rose-500 border border-rose-100">
                      <AlertTriangle size={24} />
                    </div>
                    <p className="text-xs font-bold text-slate-700 max-w-sm">{scanErrorMsg}</p>
                    <button
                      type="button"
                      onClick={() => setIsScanningActive(false)}
                      className="mt-2 px-5 py-2 bg-indigo-600 text-white text-xs font-bold rounded-xl hover:bg-indigo-700 cursor-pointer"
                    >
                      Tutup
                    </button>
                  </div>
                ) : scannedItem ? (
                  <div className="flex flex-col gap-4">
                    <div className="border-b border-slate-100 pb-3">
                      <span className="text-[10px] font-black uppercase text-indigo-600 tracking-widest block mb-0.5">Identitas Barang</span>
                      <h4 className="text-base font-extrabold text-slate-900 leading-tight">{scannedItem.name}</h4>
                      <p className="text-xs font-mono font-bold text-slate-400 mt-1 uppercase">🌐 {scannedItem.code}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 text-xs">
                      <div>
                        <span className="text-[9.5px] font-bold text-slate-400 uppercase block mb-0.5">Kategori</span>
                        <span className="font-extrabold text-slate-800">{scannedItem.category || "Umum"}</span>
                      </div>
                      <div>
                        <span className="text-[9.5px] font-bold text-slate-400 uppercase block mb-0.5">Tahun Beli</span>
                        <span className="font-mono font-extrabold text-indigo-700 inline-block px-1.5 py-0.5 bg-indigo-50 rounded">
                          📅 {scannedItem.purchaseYear || "-"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[9.5px] font-bold text-slate-400 uppercase block mb-0.5">Lokasi Fisik</span>
                        <span className="font-extrabold text-slate-800">📍 {scannedItem.location || "Gudang Utama"}</span>
                      </div>
                      <div>
                        <span className="text-[9.5px] font-bold text-slate-400 uppercase block mb-0.5">Kondisi Fisik</span>
                        <span className={`inline-block px-2 py-0.5 rounded-full font-black text-[9px] uppercase tracking-wider ${
                          scannedItem.condition === 'Baik' 
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' 
                            : scannedItem.condition === 'Rusak Ringan'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-rose-50 text-rose-800 border border-rose-250'
                        }`}>
                          {scannedItem.condition || "Baik"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[9.5px] font-bold text-slate-400 uppercase block mb-0.5">Stok Inventaris</span>
                        <div className="font-mono font-black text-slate-800 text-sm">
                          {scannedItem.availableQty} <span className="text-slate-400 text-xs font-bold font-sans">unit / {scannedItem.totalQty} total</span>
                        </div>
                      </div>
                      <div>
                        <span className="text-[9.5px] font-bold text-slate-400 uppercase block mb-0.5">Estimasi Harga Unit</span>
                        <span className="font-mono font-extrabold text-slate-800">
                          Rp {(scannedItem.price || 0).toLocaleString('id-ID')}
                        </span>
                      </div>
                    </div>

                    <div className="mt-2 p-3 bg-slate-50 border border-slate-100 rounded-xl flex items-start gap-2 text-[10.5px] text-slate-500 font-medium pb-4">
                      <CheckCircle2 size={14} className="text-emerald-500 shrink-0 mt-0.5" />
                      <span>Scan QR Berhasil. Data resmi terverifikasi dari Unit Sarana Prasarana (Sarpras) SMP Ma'arif NU Pandaan.</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsScanningActive(false)}
                      className="mt-2 w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-black rounded-xl tracking-wider uppercase cursor-pointer transition-colors shadow-sm"
                    >
                      Selesai
                    </button>
                  </div>
                ) : null}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Midtrans Snap Popup Orchestration (Supports both mock sandbox and real token inputs) */}
      <MidtransPayModal
        isOpen={isPayModalOpen}
        token={payToken}
        orderId={payOrderId}
        amount={payAmount}
        itemName={payItemName}
        isProduction={sysStatus?.isProduction || false}
        clientKey={sysStatus?.clientKey || ""}
        onSuccess={handlePaymentSuccess}
        onClose={() => {
          setIsPayModalOpen(false);
          const closedOrderId = payOrderId;
          const targetStudentId = currentStudent?.id;
          setPayToken(null);
          setPayOrderId(null);
          if (targetStudentId) {
            fetch('/api/student/auto-reconcile-retry', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ studentId: targetStudentId, orderId: closedOrderId || undefined })
            }).catch(console.error);
            fetchStudentFullData(targetStudentId);
          }
        }}
      />

      {/* Spp online payment review step before Snap checkout */}
      <SppPaymentReviewModal
        isOpen={isSppReviewOpen}
        bill={sppReviewBill}
        depositAmount={savingsReviewAmount}
        studentName={
          sppReviewBill
            ? (studentsList.find(s => s.id === sppReviewBill.studentId) || currentStudent)?.name || "Siswa"
            : savingsReviewStudentId
            ? (studentsList.find(s => s.id === savingsReviewStudentId) || currentStudent)?.name || "Siswa"
            : "Siswa"
        }
        studentNis={
          sppReviewBill
            ? (studentsList.find(s => s.id === sppReviewBill.studentId) || currentStudent)?.nis || "-"
            : savingsReviewStudentId
            ? (studentsList.find(s => s.id === savingsReviewStudentId) || currentStudent)?.nis || "-"
            : "-"
        }
        studentClass={
          sppReviewBill
            ? (studentsList.find(s => s.id === sppReviewBill.studentId) || currentStudent)?.class || "-"
            : savingsReviewStudentId
            ? (studentsList.find(s => s.id === savingsReviewStudentId) || currentStudent)?.class || "-"
            : "-"
        }
        midtransStatus={sysStatus}
        onCancel={() => {
          setIsSppReviewOpen(false);
          setSppReviewBill(null);
          setSavingsReviewAmount(null);
          setSavingsReviewStudentId(null);
        }}
        onConfirm={() => {
          setIsSppReviewOpen(false);
          if (sppReviewBill) {
            executePaySppSnap(sppReviewBill);
          } else if (savingsReviewAmount && savingsReviewStudentId) {
            executeDepositSavingsSnap(savingsReviewAmount, savingsReviewStudentId);
          }
          setSppReviewBill(null);
          setSavingsReviewAmount(null);
          setSavingsReviewStudentId(null);
        }}
      />

      {/* Payment Success Verification Checklist Modal & Redirect Screen */}
      <AnimatePresence>
        {showPaymentSuccessScreen && (
          <div className="fixed inset-0 bg-slate-100 z-250 overflow-y-auto flex flex-col items-center justify-start py-8 px-4 md:px-6">
            
            {/* Screen layout Header, hidden in Print */}
            <div className="w-full max-w-lg text-center mb-6 print:hidden">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-xs font-bold shadow-3xs animate-pulse">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                <span>Sistem Pembayaran Online Terintegrasi</span>
              </div>
            </div>

            {/* Core Card wrapper that prints beautifully */}
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 20 }}
              id="print-receipt-section"
              className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-lg p-6 md:p-8 flex flex-col relative select-text print:border-none print:shadow-none print:p-0"
            >
              {/* Receipt Visual Header with School Deco */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b-2 border-dashed border-slate-200 pb-5 sm:pb-6 gap-4">
                <div className="flex items-center gap-3">
                  <div className="p-1.5 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-center h-12 w-12 overflow-hidden relative">
                    {schoolIdentity.logo ? (
                      <img 
                        src={schoolIdentity.logo} 
                        className="w-full h-full object-contain" 
                        alt="Logo Sekolah" 
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <GraduationCap size={28} className="text-slate-700" />
                    )}
                  </div>
                  <div className="text-left">
                    <h1 className="font-black text-[13px] md:text-[14px] text-slate-850 uppercase tracking-tight leading-tight">
                      {schoolIdentity.name || "SMP MA'ARIF NU PANDAAN"}
                    </h1>
                    <span className="text-[9px] text-slate-450 block font-bold leading-none mt-0.5">UNIT BENDAHARA &amp; KEUANGAN SEKOLAH</span>
                  </div>
                </div>
                <div className="text-left sm:text-right flex-shrink-0">
                  <span className="bg-slate-100 text-slate-600 border border-slate-200 px-2.5 py-1 rounded-lg text-[9px] font-black tracking-wider uppercase inline-block font-mono">
                    KUITANSI DIGITAL
                  </span>
                </div>
              </div>

              {/* Status Badge, decorated on screen, sleek on print */}
              <div className="flex flex-col items-center text-center my-6">
                <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center border border-emerald-100 shadow-sm animate-bounce shrink-0 print:hidden mb-3">
                  <CheckCircle2 size={32} className="stroke-[2.5]" />
                </div>
                <h2 className="text-xl font-black text-slate-905 tracking-tight leading-none uppercase">
                  Transaksi Berhasil!
                </h2>
                <div className="hidden print:block text-xs font-bold text-emerald-700 uppercase tracking-widest mt-1">
                  ✓ STATUS: LUNAS TERVERIFIKASI
                </div>
                <p className="text-[11px] text-slate-500 font-medium mt-2 max-w-[360px] print:text-slate-700">
                  Pembayaran Anda telah sukses divalidasi dan diupdate ke dalam database keuangan sekolah secara real-time.
                </p>
              </div>

              {/* Receipt Grid Body */}
              <div className="bg-slate-50/60 border border-slate-150 rounded-2xl p-4 md:p-5 flex flex-col gap-3.5 text-xs text-slate-700 print:bg-white print:border-slate-500 print:p-2">
                <div className="flex justify-between items-start border-b border-slate-100 pb-2.5 print:border-slate-300">
                  <span className="text-slate-400 font-bold uppercase text-[9px] tracking-wide">ID Transaksi / Order ID:</span>
                  <span className="font-mono font-black text-slate-850 text-right uppercase select-all tracking-wider text-[11px]">
                    {payOrderId || 'ORD-MIDTRANS-' + Date.now().toString().slice(-6)}
                  </span>
                </div>

                <div className="flex justify-between items-start border-b border-slate-100 pb-2.5 print:border-slate-300">
                  <span className="text-slate-400 font-bold uppercase text-[9px] tracking-wide">Waktu Pembayaran:</span>
                  <span className="font-semibold text-slate-850 text-right">
                    {new Date().toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}, {timeStr || new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB'}
                  </span>
                </div>

                <div className="flex justify-between items-start border-b border-slate-100 pb-2.5 print:border-slate-300">
                  <span className="text-slate-400 font-bold uppercase text-[9px] tracking-wide">Nama Siswa:</span>
                  <span className="font-black text-slate-850 text-right text-[11px] uppercase">{payStudentName || currentStudent?.name || "Siswa"}</span>
                </div>

                <div className="grid grid-cols-2 gap-4 border-b border-slate-100 pb-2.5 print:border-slate-300">
                  <div className="flex flex-col text-left">
                    <span className="text-slate-400 font-bold uppercase text-[9px] tracking-wide">NIS Siswa:</span>
                    <span className="font-bold text-slate-800 font-mono mt-0.5">{payStudentNis || currentStudent?.nis || "-"}</span>
                  </div>
                  <div className="flex flex-col items-end text-right">
                    <span className="text-slate-400 font-bold uppercase text-[9px] tracking-wide">Kelas:</span>
                    <span className="font-bold text-slate-800 mt-0.5">{payStudentClass || currentStudent?.class || "-"}</span>
                  </div>
                </div>

                <div className="flex justify-between items-start border-b border-slate-100 pb-2.5 print:border-slate-300">
                  <span className="text-slate-400 font-bold uppercase text-[9px] tracking-wide">Jenis Uraian / Item:</span>
                  <span className="font-extrabold text-slate-800 text-right">{payItemName || 'SPP Bulanan'}</span>
                </div>

                <div className="flex justify-between items-start border-b border-slate-100 pb-2.5 print:border-slate-300">
                  <span className="text-slate-400 font-bold uppercase text-[9px] tracking-wide">Metode Keuangan:</span>
                  <span className="font-bold text-slate-800 text-right">Midtrans Snap Online Gateway</span>
                </div>

                <div className="flex justify-between items-center pt-2">
                  <span className="text-slate-500 font-black uppercase text-[10px] tracking-wider">Total Pembayaran:</span>
                  <span className="font-black text-base md:text-lg text-emerald-600 print:text-black">
                    Rp {payAmount.toLocaleString('id-ID')}
                  </span>
                </div>
              </div>

              {/* Digital QR Integrity Visual */}
              <div className="my-5 flex items-center gap-3.5 p-3.5 bg-slate-50/50 rounded-xl border border-dashed border-slate-250 print:border-slate-400 print:bg-white text-left">
                <div className="p-1 bg-white rounded-lg border border-slate-200 shrink-0">
                  <QrCode size={40} className="text-slate-800 animate-pulse" />
                </div>
                <div>
                  <h4 className="text-[10px] font-black text-slate-800 uppercase tracking-wide">Tanda Terima Elektronik Sah</h4>
                  <p className="text-[9.5px] text-slate-405 leading-relaxed mt-0.5 print:text-slate-600">
                    Sertifikat token digital resmi diverifikasi oleh Midtrans Sandbox &amp; Sistem Keuangan SMP Ma'arif NU Pandaan.
                  </p>
                </div>
              </div>

              {/* Verified Checklist Process Stack on Screen, simplified */}
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 py-2.5 bg-slate-50/20 border-t border-b border-slate-150 text-[10px] text-slate-500 font-bold tracking-tight print:hidden">
                <span className="flex items-center gap-1 text-emerald-700">✓ Midtrans Diproses</span>
                <span className="flex items-center gap-1 text-emerald-700">✓ Dana Lunas</span>
                <span className="flex items-center gap-1 text-emerald-700">✓ Sistem Terupdate</span>
                <span className="flex items-center gap-1 text-emerald-700">✓ Kuitansi Digital Siap</span>
              </div>

              {/* Foot lock for the printed receipt page */}
              <div className="mt-6 pt-4 border-t border-dashed border-slate-250 text-center flex flex-col items-center gap-1">
                <span className="text-[8px] text-slate-400 font-semibold tracking-wider uppercase font-mono">
                  {schoolIdentity.name || "SMP MA'ARIF NU PANDAAN"} &bull; LAPORAN TRANSAKSI AKTIF
                </span>
                <p className="text-[7.5px] text-slate-400 leading-normal max-w-[360px] print:text-slate-600">
                  Bukti Pembayaran Kuitansi Digital ini sah secara hukum dan diterbitkan secara elektronik oleh platform SIPAS (Sistem Informasi Spp &amp; Tabungan Siswa) Sekolah.
                </p>
              </div>

              {/* Screen action controls, strictly hidden in print */}
              <div className="flex flex-col gap-2.5 mt-6 print:hidden">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      window.print();
                    }}
                    className="py-2.5 px-4 bg-white border border-slate-250 hover:border-slate-800 text-slate-700 hover:text-slate-900 font-extrabold text-xs rounded-xl shadow-2xs transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-printer"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5"/><rect x="6" y="14" width="12" height="8" rx="1"/></svg>
                    <span>Cetak Kuitansi</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowPaymentSuccessScreen(false);
                      setPayOrderId(null);
                      setPayStudentName('');
                      setPayStudentNis('');
                      setPayStudentClass('');
                      if (role === 'student' && currentStudent) {
                        fetchStudentFullData(currentStudent.id, false);
                      }
                      if (isFromRedirect) {
                        const cleanUrl = window.location.origin + '/';
                        window.history.replaceState({}, document.title, cleanUrl);
                        setIsFromRedirect(false);
                      }
                    }}
                    className="py-2.5 px-4 bg-slate-900 hover:bg-slate-850 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl shadow-xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <span>Ke Halaman Utama</span>
                    <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-arrow-right"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
                  </button>
                </div>

                {!isFromRedirect ? (
                  <>
                    <div className="w-full bg-slate-100 rounded-full h-1 mt-1.5 overflow-hidden relative">
                      <motion.div 
                        initial={{ width: "100%" }}
                        animate={{ width: "0%" }}
                        transition={{ duration: 5, ease: "linear" }}
                        className="absolute top-0 bottom-0 left-0 bg-emerald-500"
                      />
                    </div>
                    
                    <p className="text-[10px] text-slate-400 font-semibold text-center mt-1">
                      {role === 'student' ? (
                        `Kembali ke panel utama dalam ${successCountdown} detik...`
                      ) : (
                        `Menutup kuitansi digital dalam ${successCountdown} detik...`
                      )}
                    </p>
                  </>
                ) : (
                  <p className="text-[10px] text-slate-500 font-bold text-center mt-2 bg-emerald-50/65 border border-emerald-150 px-3 py-1 rounded-xl">
                    📌 Mode Tinjau Kuitansi Terverifikasi &amp; Siap Diunduh/Dicetak
                  </p>
                )}
              </div>

            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Top Header Branding */}
      <header className="bg-gradient-to-r from-blue-700 via-teal-600 to-emerald-600 border-b-4 border-emerald-400 shadow-lg text-white sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          
          {/* Logo & School Name */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 shrink-0">
              <div className="p-1.5 bg-white rounded-xl shadow-md border border-slate-200 flex items-center justify-center text-slate-800 self-center h-10 w-10 overflow-hidden">
                {schoolIdentity.logo ? (
                  <img 
                    src={schoolIdentity.logo} 
                    className="w-full h-full object-contain" 
                    alt="Logo Sekolah" 
                    referrerPolicy="no-referrer"
                    id="header-school-logo"
                  />
                ) : (
                  <GraduationCap size={24} className="stroke-[2.5]" />
                )}
              </div>
              {schoolIdentity.logo2 && (
                <div className="p-1.5 bg-white rounded-xl shadow-md border border-slate-200 flex items-center justify-center text-slate-800 self-center h-10 w-10 overflow-hidden">
                  <img 
                    src={schoolIdentity.logo2} 
                    className="w-full h-full object-contain" 
                    alt="Logo Sekolah Kedua" 
                    referrerPolicy="no-referrer"
                    id="header-school-logo-2"
                  />
                </div>
              )}
            </div>
            <div>
              <h1 className="text-sm font-black tracking-tight uppercase leading-none text-yellow-300">
                {schoolIdentity.subheading || "Lembaga Pendidikan Maarif NU"}
              </h1>
              <h2 className="text-base font-bold tracking-tight text-white mt-0.5">
                {schoolIdentity.name || "SMP MA'ARIF NU PANDAAN"}
              </h2>
              <span className="text-[10px] text-emerald-100 block font-medium">
                Sistem Portal Administrasi &bull; {schoolIdentity.accreditation || "Terakreditasi A"}
              </span>
            </div>
          </div>

          {/* Time indicator and Toggle Sound */}
          <div className="flex items-center gap-2.5 sm:gap-3 self-end sm:self-center flex-wrap">
            {/* PWA Install Button */}
            <PWAInstallButton variant="pill" label="Pasang Aplikasi" />

            {/* Browser & PWA Push Notification Toggle */}
            <PushNotificationToggleBanner
              variant="header"
              accountName={role === 'student' ? currentStudent?.name : undefined}
              studentId={role === 'student' ? currentStudent?.id : undefined}
              schoolLogo={schoolIdentity?.logo}
            />

            {/* Live UTC time converted to WIB */}
            <LiveClockBadge />

            {/* Toggle audio */}
            <button
              onClick={() => {
                setPlayNotificationSound(!playNotificationSound);
                triggerBeep();
              }}
              className={`p-1.5 rounded-lg border transition-all text-xs flex items-center gap-1 cursor-pointer font-bold ${
                playNotificationSound 
                  ? 'bg-emerald-800 border-emerald-700 text-yellow-300 hover:bg-emerald-750' 
                  : 'bg-emerald-950 border-emerald-900 text-emerald-500'
              }`}
              title={playNotificationSound ? "Matikan Suara Beep" : "Aktifkan Suara Beep"}
            >
              <Volume2 size={13} />
              <span className="text-[9px] uppercase tracking-wider">{playNotificationSound ? 'ON' : 'OFF'}</span>
            </button>
          </div>

        </div>
      </header>

      {/* Role Selector sub-nav bar / Auth Session status bar */}
      {isLoggedIn && (
        <div className="bg-white border-b border-slate-200 py-3 shadow-inner">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            
            <div className="flex items-center gap-4">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Peran Sesi Aktif:</span>
              {role === 'student' ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 text-emerald-800 border border-emerald-150 rounded-lg text-xs font-bold shadow-sm">
                  <GraduationCap size={13} className="text-emerald-700 font-bold" />
                  <span>Wali Murid / Siswa: {currentStudent?.name || 'Siswa'}</span>
                </div>
              ) : role === 'homeroom' ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-50 text-amber-850 border border-amber-150 rounded-lg text-xs font-bold shadow-sm">
                  <ClipboardCheck size={13} className="text-amber-700" />
                  <span>Wali Kelas: {loggedHomeroom?.name || 'Wali Kelas'} (Kelas {loggedHomeroom?.className}){loggedHomeroom?.subject ? ` • Mapel: ${loggedHomeroom.subject}` : ''}</span>
                </div>
              ) : role === 'subject_teacher' ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-teal-50 text-teal-850 border border-teal-150 rounded-lg text-xs font-extrabold shadow-sm">
                  <ClipboardCheck size={13} className="text-teal-700" />
                  <span>Guru Mapel: {loggedSubjectTeacher?.name || 'Guru Mapel'} ({loggedSubjectTeacher?.subject})</span>
                </div>
              ) : role === 'treasurer' ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-rose-50 text-rose-850 border border-rose-150 rounded-lg text-xs font-bold shadow-sm animate-pulse">
                  <ShieldCheck size={13} className="text-rose-700" />
                  <span>Bendahara: {schoolIdentity.treasurer}</span>
                </div>
              ) : role === 'principal' ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-violet-50 text-violet-850 border border-violet-155 border-slate-200 rounded-lg text-xs font-bold shadow-sm">
                  <ShieldCheck size={13} className="text-indigo-700" />
                  <span>Kepala Sekolah: {schoolIdentity.principal}</span>
                </div>
              ) : role === 'bk' ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-50 text-indigo-850 border border-indigo-150 rounded-lg text-xs font-bold shadow-sm">
                  <ShieldCheck size={13} className="text-indigo-700" />
                  <span>Guru BK</span>
                </div>
              ) : role === 'waka_kurikulum' ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-purple-50 text-purple-900 border border-purple-150 rounded-lg text-xs font-bold shadow-sm">
                  <ShieldCheck size={13} className="text-purple-700" />
                  <span>Waka Kurikulum</span>
                </div>
              ) : role === 'waka_sarpras' ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-sky-50 text-sky-900 border border-sky-150 rounded-lg text-xs font-bold shadow-sm">
                  <ShieldCheck size={13} className="text-sky-700" />
                  <span>Waka Sarpras</span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-50 text-indigo-850 border border-indigo-150 rounded-lg text-xs font-bold shadow-sm animate-pulse">
                  <ShieldCheck size={13} className="text-indigo-700" />
                  <span>Staf Administrasi (Teller)</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3.5 font-sans">
              <AcademicYearDropdown
                selectedYear={selectedAcademicYear}
                activeYear={schoolIdentity.activeAcademicYear || '2026/2027'}
                availableYears={availableAcademicYears}
                onSelectYear={handleSelectAcademicYear}
              />

              <div className="w-px h-4 bg-slate-200" />

              <div className="flex items-center gap-1 text-[11px] text-emerald-850 font-bold">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                <span>Kanal Real-time Aktif</span>
              </div>
              
              <div className={`w-px h-4 bg-slate-200 ${role === 'student' ? 'hidden lg:block' : ''}`} />

              {/* Tombol Lonceng untuk History Notif */}
              <button
                id="btn-trigger-notification-log"
                onClick={() => {
                  setIsNotifHistoryOpen(true);
                  const accountNotifs = globalNotifications.filter(n => isNotificationForAccount(n, role, currentStudent));
                  if (accountNotifs.length > 0) {
                    const allIds = accountNotifs.map(n => n.id);
                    setReadNotifIds(prev => {
                      const merged = Array.from(new Set([...prev, ...allIds]));
                      localStorage.setItem('school_read_notif_ids', JSON.stringify(merged));
                      return merged;
                    });
                  }
                }}
                className={`relative items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-250 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-slate-700 hover:text-indigo-700 text-[11px] font-bold rounded-lg transition-all cursor-pointer shadow-xs whitespace-nowrap ${role === 'student' ? 'hidden lg:flex' : 'flex'}`}
                title="Lihat Riwayat Notifikasi Sekolah"
              >
                <span className="relative flex h-4 w-4 items-center justify-center shrink-0">
                  <Bell size={13} className="animate-pulse text-indigo-600" />
                  {globalNotifications.filter(n => isNotificationForAccount(n, role, currentStudent) && !readNotifIds.includes(n.id)).length > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-rose-650 bg-rose-600 text-[8px] font-extrabold text-white leading-none animate-pulse">
                      {globalNotifications.filter(n => isNotificationForAccount(n, role, currentStudent) && !readNotifIds.includes(n.id)).length}
                    </span>
                  )}
                </span>
                <span className="hidden xs:inline">Riwayat Notifikasi</span>
              </button>

              <div className="w-px h-4 bg-slate-200" />

              <button
                id="btn-logout-portal"
                onClick={handleLogout}
                className="flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 hover:border-rose-200 bg-white hover:bg-rose-50/50 text-slate-600 hover:text-rose-700 text-[11px] font-bold rounded-lg transition-all cursor-pointer shadow-xs"
              >
                <LogOut size={12} />
                <span>Keluar Sesi</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Historical Archive Banner */}
      {isLoggedIn && isHistoricalView && (
        <div className="bg-amber-500/10 border-b border-amber-300/60 text-amber-950 px-4 sm:px-6 py-2.5 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 shadow-xs">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
            <span>
              <strong>Mode Arsip / Histori:</strong> Menampilkan data periodik Tahun Ajaran <strong>{selectedAcademicYear}</strong>. Anggota kelas, wali kelas, tagihan pembayaran &amp; tabungan difilter sesuai periode tahun tersebut.
            </span>
          </div>
          <button
            onClick={() => handleSelectAcademicYear(schoolIdentity.activeAcademicYear || '2026/2027')}
            className="px-3 py-1 bg-amber-200 hover:bg-amber-300 text-amber-950 font-extrabold rounded-lg text-[11px] transition-all cursor-pointer shadow-3xs shrink-0 flex items-center gap-1.5"
          >
            <span>Kembali ke Tahun Aktif ({schoolIdentity.activeAcademicYear || '2026/2027'})</span>
          </button>
        </div>
      )}

      {/* Core Stage Frame */}
      <main className="flex-grow max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <Suspense fallback={
          <div className="flex flex-col items-center justify-center min-h-[380px] p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-sm">
            <div className="w-16 h-16 rounded-2xl bg-slate-50 p-2 shadow-inner border border-slate-200 flex items-center justify-center overflow-hidden animate-pulse mb-3">
              <img src={activeLoadingLogo} alt="Logo" className="w-full h-full object-contain" />
            </div>
            <Loader2 className="w-7 h-7 text-emerald-600 animate-spin mb-2" />
            <h3 className="font-extrabold text-sm text-slate-800">Menyiapkan Panel...</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm">Memuat modul antarmuka sesuai hak akses sesi Anda.</p>
          </div>
        }>
        {!isLoggedIn ? (
          <Login
            students={studentsList}
            onLoginSuccess={handleLoginSuccess}
            schoolIdentity={schoolIdentity}
            onOpenSpmb={() => {
              setIsSpmbView(true);
              window.history.pushState({}, 'SPMB', '/spmb');
            }}
          />
        ) : role === 'student' ? (
          <StudentPanel
            students={periodicStudentsList}
            currentStudent={periodicStudentsList.find(s => s.id === currentStudent?.id) || currentStudent}
            bills={periodicBills}
            transactions={periodicTransactions}
            isLoading={isLoading}
            onSelectStudent={(id) => fetchStudentFullData(id)}
            onPaySpp={handlePaySpp}
            onDepositSavings={handleDepositSavings}
            onWithdrawSavings={handleWithdrawSavings}
            onRefresh={handleReload}
            onChangePassword={handleChangePassword}
            onUpdateStudent={handleUpdateStudent}
            isLoginLocked={true}
            schoolIdentity={schoolIdentity}
            attendanceLogs={attendanceList.filter(l => l.studentId === currentStudent?.id)}
            notifications={globalNotifications.filter(n => isNotificationForAccount(n, 'student', currentStudent))}
            onLogout={handleLogout}
            midtransStatus={sysStatus}
            miscBills={periodicMiscBills}
            onPayMiscSnap={handlePayMiscSnap}
            onPayCartSnap={handlePayCartSnap}
            classSchedules={periodicSchedules}
            subjectTeachers={subjectTeachersList}
            homerooms={periodicHomerooms}
            merdekaAssessments={periodicAssessments}
            globalAcademicYear={selectedAcademicYear}
            onSelectAcademicYear={handleSelectAcademicYear}
          />
        ) : role === 'homeroom' ? (
          (periodicHomerooms.find(h => h.id === loggedHomeroom?.id) || loggedHomeroom) ? (
            <HomeroomPanel
              currentTeacher={periodicHomerooms.find(h => h.id === loggedHomeroom?.id) || loggedHomeroom!}
              students={periodicStudentsList}
              attendanceLogs={attendanceList}
              bills={periodicBills}
              schoolIdentity={schoolIdentity}
              onLogout={handleLogout}
              onSaveBatchAttendance={handleSaveBatchAttendance}
              onRefresh={handleReload}
              isLoading={isLoading}
              onUpdateStudent={handleUpdateStudent}
              scannedStudentNis={scannedStudentNis}
              scannedStudentAt={scannedStudentAt}
              miscBills={periodicMiscBills}
              classSchedules={periodicSchedules}
              subjectTeachers={subjectTeachersList}
              homerooms={periodicHomerooms}
              transactions={periodicTransactions}
              selectedAcademicYear={selectedAcademicYear}
              onSelectAcademicYear={handleSelectAcademicYear}
            />
          ) : (
            <div className="flex flex-col items-center justify-center min-h-[400px] p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-sm">
              <div className="w-8 h-8 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin mb-3"></div>
              <h3 className="font-extrabold text-sm text-slate-800">Menyinkronkan Akun Wali Kelas...</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">Mohon tunggu sebentar, sistem sedang memverifikasi profil kelas Anda dari server.</p>
              <button
                onClick={handleLogout}
                className="mt-4 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                Kembali ke Halaman Masuk
              </button>
            </div>
          )
        ) : role === 'subject_teacher' ? (
          (subjectTeachersList.find(st => st.id === loggedSubjectTeacher?.id) || loggedSubjectTeacher) ? (
            <SubjectTeacherPanel
              currentTeacher={subjectTeachersList.find(st => st.id === loggedSubjectTeacher?.id) || loggedSubjectTeacher!}
              students={periodicStudentsList}
              attendanceLogs={attendanceList}
              schoolIdentity={schoolIdentity}
              onLogout={handleLogout}
              onRefresh={handleReload}
              isLoading={isLoading}
              classSchedules={periodicSchedules}
              subjectTeachers={subjectTeachersList}
              homerooms={periodicHomerooms}
            />
          ) : (
            <div className="flex flex-col items-center justify-center min-h-[400px] p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-sm">
              <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mb-3"></div>
              <h3 className="font-extrabold text-sm text-slate-800">Menyinkronkan Profil Guru Mapel...</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">Mohon tunggu sebentar, profil dan jadwal mengajar Anda sedang dimuat dari server.</p>
              <button
                onClick={handleLogout}
                className="mt-4 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                Kembali ke Halaman Masuk
              </button>
            </div>
          )
        ) : role === 'treasurer' ? (
          <TreasurerPanel
            schoolIdentity={schoolIdentity}
            students={periodicStudentsList}
            homerooms={periodicHomerooms}
            subjectTeachers={subjectTeachersList}
            onLogout={handleLogout}
            onRefresh={handleReload}
          />
        ) : role === 'principal' ? (
          <PrincipalPanel
            students={periodicStudentsList}
            bills={periodicBills}
            attendanceLogs={attendanceList}
            homerooms={periodicHomerooms}
            subjectTeachers={subjectTeachersList}
            schoolIdentity={schoolIdentity}
            onUpdateSchoolIdentity={handleUpdateSchoolIdentity}
            onLogout={handleLogout}
            onRefresh={handleReload}
            isLoading={isLoading}
            classSchedules={periodicSchedules}
          />
        ) : role === 'waka_sarpras' ? (
          <WakaSarprasPanel
            schoolIdentity={schoolIdentity}
            onLogout={handleLogout}
            homerooms={periodicHomerooms}
            subjectTeachers={subjectTeachersList}
          />
        ) : role === 'bk' ? (
          <CounselorPanel
            schoolIdentity={schoolIdentity}
            onLogout={handleLogout}
            onRefresh={handleReload}
            onUpdateStudent={handleUpdateStudent}
            classSchedules={periodicSchedules}
            subjectTeachers={subjectTeachersList}
            homerooms={periodicHomerooms}
            students={periodicStudentsList}
            attendanceLogs={attendanceList}
          />
        ) : role === 'waka_kurikulum' ? (
          <WakaKurikulumPanel
            students={periodicStudentsList}
            subjectTeachers={subjectTeachersList}
            homerooms={periodicHomerooms}
            merdekaAssessments={periodicAssessments}
            classSchedules={periodicSchedules}
            schoolIdentity={schoolIdentity}
            attendanceLogs={attendanceList}
            onRefreshData={handleReload}
            globalAcademicYear={selectedAcademicYear}
            onSelectAcademicYear={handleSelectAcademicYear}
          />
        ) : (
          <AdminPanel
            students={periodicStudentsList}
            bills={periodicBills}
            transactions={periodicTransactions}
            isLoading={isLoading}
            midtransStatus={sysStatus}
            scannedStudentNis={scannedStudentNis}
            scannedStudentAt={scannedStudentAt}
            onPaySppManual={handlePaySppManual}
            onCancelSppManual={handleCancelSppManual}
            onPaySppViaMidtrans={handlePaySpp}
            adminSppBillToPrint={adminSppBillToPrint}
            onClearAdminSppBillToPrint={() => setAdminSppBillToPrint(null)}
            onDepositSavingsViaMidtrans={handleDepositSavings}
            adminSavingsToPrint={adminSavingsToPrint}
            onClearAdminSavingsToPrint={() => setAdminSavingsToPrint(null)}
            onSavingsManual={handleSavingsManual}
            onConfirmWithdrawal={handleConfirmWithdrawal}
            onBulkWithdrawSavings={handleBulkWithdrawSavings}
            onBroadcastNotification={handleBroadcastNotification}
            onRefresh={handleReload}
            onCreateStudent={handleCreateStudent}
            onUpdateStudent={handleUpdateStudent}
            onDeleteStudent={handleDeleteStudent}
            onImportStudents={handleImportStudents}
            onUndoLastImport={handleUndoLastImport}
            onImportTeachers={handleImportTeachers}
            schoolIdentity={schoolIdentity}
            onUpdateSchoolIdentity={handleUpdateSchoolIdentity}
            homerooms={periodicHomerooms}
            onCreateHomeroom={handleCreateHomeroom}
            onUpdateHomeroom={handleUpdateHomeroom}
            onDeleteHomeroom={handleDeleteHomeroom}
            subjectTeachers={subjectTeachersList}
            onCreateSubjectTeacher={handleCreateSubjectTeacher}
            onUpdateSubjectTeacher={handleUpdateSubjectTeacher}
            onDeleteSubjectTeacher={handleDeleteSubjectTeacher}
            onAutoGenerateSubjectTeachers={handleAutoGenerateSubjectTeachers}
            onLogout={handleLogout}
            attendanceLogs={attendanceList}
            miscBills={periodicMiscBills}
            classSchedules={periodicSchedules}
            selectedAcademicYear={selectedAcademicYear}
            onSelectAcademicYear={handleSelectAcademicYear}
            availableAcademicYears={availableAcademicYears}
          />
        )}
        </Suspense>
      </main>

      {/* Bottom Footer block */}
      <footer className="hidden lg:block bg-slate-900 text-slate-400 border-t border-slate-800 py-6 text-center text-xs mt-auto">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="m-0 text-slate-500">
            &copy; 2026 LP Ma'arif NU Pandaan. Hak Cipta Dilindungi Undang-Undang.
          </p>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="flex items-center gap-1 text-slate-500">
              <ShieldCheck size={12} /> Terverifikasi Midtrans Sandbox Secure API
            </span>
          </div>
        </div>
      </footer>

    </div>
  );
}
