import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ClassSchedule, SchoolIdentity } from '../types';
import {
  Clock,
  Calendar,
  User,
  BookOpen,
  Maximize2,
  Minimize2,
  X,
  Coffee,
  Play,
  RotateCcw,
  Sparkles,
  Bell,
  Layers,
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  Timer,
  Monitor,
  ChevronRight,
  Pause
} from 'lucide-react';

export interface BreakScheduleConfig {
  dayGroup: string;
  startStr: string;      // e.g. '09:40'
  endStr: string;        // e.g. '10:15'
  displayDot: string;    // e.g. '09.40 - 10.15'
  startSeconds: number;  // seconds from 00:00:00
  endSeconds: number;    // seconds from 00:00:00
  returnToKioskSeconds: number; // 1 minute (60s) before endSeconds
  durationMinutes: number;
  afterJamKe: number;    // break happens after which jamKe
}

export const BREAK_SCHEDULE_SUMMARY = [
  { days: 'Senin - Kamis', time: '09.40 - 10.15', duration: '35 Menit', note: 'Setelah Jam Ke-4' },
  { days: "Jum'at", time: '08.45 - 09.15', duration: '30 Menit', note: 'Setelah Jam Ke-3' },
  { days: 'Sabtu', time: '09.30 - 10.00', duration: '30 Menit', note: 'Istirahat Kegiatan Sabtu' }
];

export function timeStringToSeconds(timeStr?: string): number | null {
  if (!timeStr) return null;
  const normalized = timeStr.trim().replace(/\./g, ':');
  const parts = normalized.split(':').map(n => parseInt(n, 10));
  if (parts.length < 2 || isNaN(parts[0]) || isNaN(parts[1])) return null;
  const h = parts[0];
  const m = parts[1];
  const s = parts[2] && !isNaN(parts[2]) ? parts[2] : 0;
  return h * 3600 + m * 60 + s;
}

export function getBreakConfigForDay(dayName: string): BreakScheduleConfig | null {
  const d = (dayName || '').trim().toLowerCase();
  if (['senin', 'selasa', 'rabu', 'kamis'].includes(d)) {
    const startSeconds = 9 * 3600 + 40 * 60; // 09:40:00
    const endSeconds = 10 * 3600 + 15 * 60;  // 10:15:00
    return {
      dayGroup: 'Senin - Kamis',
      startStr: '09:40',
      endStr: '10:15',
      displayDot: '09.40 - 10.15',
      startSeconds,
      endSeconds,
      returnToKioskSeconds: endSeconds - 60, // 10:14:00 (1 menit sebelum jam masuk)
      durationMinutes: 35,
      afterJamKe: 4
    };
  }
  if (d === 'jumat' || d === "jum'at") {
    const startSeconds = 8 * 3600 + 45 * 60; // 08:45:00
    const endSeconds = 9 * 3600 + 15 * 60;   // 09:15:00
    return {
      dayGroup: "Jum'at",
      startStr: '08:45',
      endStr: '09:15',
      displayDot: '08.45 - 09.15',
      startSeconds,
      endSeconds,
      returnToKioskSeconds: endSeconds - 60, // 09:14:00 (1 menit sebelum jam masuk)
      durationMinutes: 30,
      afterJamKe: 3
    };
  }
  if (d === 'sabtu') {
    const startSeconds = 9 * 3600 + 30 * 60; // 09:30:00
    const endSeconds = 10 * 3600 + 0 * 60;   // 10:00:00
    return {
      dayGroup: 'Sabtu',
      startStr: '09:30',
      endStr: '10:00',
      displayDot: '09.30 - 10.00',
      startSeconds,
      endSeconds,
      returnToKioskSeconds: endSeconds - 60, // 09:59:00 (1 menit sebelum jam masuk)
      durationMinutes: 30,
      afterJamKe: 3
    };
  }
  return null;
}

/**
 * Fallback/default start & end time for a schedule item if startTime/endTime are missing
 * or if Senin schedule needs alignment with break times.
 */
export function resolveScheduleTimeBounds(sch: ClassSchedule): {
  startStr: string;
  endStr: string;
  startSec: number;
  endSec: number;
  durationMinutes: number;
} {
  const dayLower = (sch.day || '').trim().toLowerCase();
  const rawStart = (sch.startTime || '').trim().replace(/\./g, ':');
  const rawEnd = (sch.endTime || '').trim().replace(/\./g, ':');

  // Parse jamKe range
  const cleanedJam = String(sch.jamKe || '1').replace(/[^0-9-]/g, '');
  let jStart = 1;
  let jEnd = 1;
  if (cleanedJam.includes('-')) {
    const parts = cleanedJam.split('-').map(p => parseInt(p, 10)).filter(n => !isNaN(n));
    if (parts.length >= 2) {
      jStart = Math.min(parts[0], parts[1]);
      jEnd = Math.max(parts[0], parts[1]);
    } else if (parts.length === 1) {
      jStart = parts[0];
      jEnd = parts[0];
    }
  } else {
    const n = parseInt(cleanedJam, 10);
    if (!isNaN(n)) {
      jStart = n;
      jEnd = n;
    }
  }

  // Standard slot table aligned with requested break times:
  // Senin-Kamis: Jam 1-4 (07:00 - 09:40), Istirahat (09:40 - 10:15), Jam 5-7 (10:15 - 12:15)
  // Jumat: Jam 1-3 (07:00 - 08:45), Istirahat (08:45 - 09:15), Jam 4-5 (09:15 - 10:25)
  // Sabtu: Jam 1-3 (07:00 - 09:30), Istirahat (09:30 - 10:00), Jam 4-5 (10:00 - 10:50)
  const getSlotStartEnd = (day: string, jamNum: number): { s: string; e: string } => {
    if (day === 'jumat' || day === "jum'at") {
      const map: Record<number, { s: string; e: string }> = {
        0: { s: '06:30', e: '07:00' },
        1: { s: '07:00', e: '07:35' },
        2: { s: '07:35', e: '08:10' },
        3: { s: '08:10', e: '08:45' },
        4: { s: '09:15', e: '09:50' },
        5: { s: '09:50', e: '10:25' },
        6: { s: '10:25', e: '11:00' },
      };
      return map[jamNum] || { s: '07:00', e: '08:45' };
    }
    if (day === 'sabtu') {
      const map: Record<number, { s: string; e: string }> = {
        0: { s: '06:30', e: '07:00' },
        1: { s: '07:00', e: '07:50' },
        2: { s: '07:50', e: '08:40' },
        3: { s: '08:40', e: '09:30' },
        4: { s: '10:00', e: '10:25' },
        5: { s: '10:25', e: '10:50' },
      };
      return map[jamNum] || { s: '07:00', e: '10:50' };
    }
    // Senin - Kamis
    const map: Record<number, { s: string; e: string }> = {
      0: { s: '06:30', e: '07:00' },
      1: { s: '07:00', e: '07:40' },
      2: { s: '07:40', e: '08:20' },
      3: { s: '08:20', e: '09:00' },
      4: { s: '09:00', e: '09:40' },
      5: { s: '10:15', e: '10:55' },
      6: { s: '10:55', e: '11:35' },
      7: { s: '11:35', e: '12:15' },
      8: { s: '12:15', e: '12:55' },
      9: { s: '12:55', e: '13:35' },
      10: { s: '13:35', e: '14:15' }
    };
    return map[jamNum] || { s: '07:00', e: '08:20' };
  };

  let startStr = rawStart || getSlotStartEnd(dayLower, jStart).s;
  let endStr = rawEnd || getSlotStartEnd(dayLower, jEnd).e;

  // Normalize Senin legacy CSV times (07:15-09:55 / 10:30-12:30) so break 09:40 - 10:15 is strictly respected
  if (['senin', 'selasa', 'rabu', 'kamis'].includes(dayLower)) {
    if (jEnd === 4 && (endStr === '09:55' || endStr === '09:45')) {
      endStr = '09:40';
    }
    if (jStart <= 4 && startStr === '08:35' && jStart === 3) {
      startStr = '08:20';
    }
    if (jStart === 1 && startStr === '07:15') {
      startStr = '07:00';
    }
    if (jEnd === 1 && endStr === '07:55') {
      endStr = '07:40';
    }
    if (jStart === 2 && startStr === '07:55') {
      startStr = '07:40';
    }
    if (jEnd === 2 && endStr === '08:35') {
      endStr = '08:20';
    }
    if (jStart === 5 && startStr === '10:30') {
      startStr = '10:15';
    }
    if (jEnd === 5 && endStr === '11:10') {
      endStr = '10:55';
    }
    if (jStart === 6 && startStr === '11:10') {
      startStr = '10:55';
    }
    if (jEnd === 6 && endStr === '11:50') {
      endStr = '11:35';
    }
    if (jStart === 7 && startStr === '11:50') {
      startStr = '11:35';
    }
    if (jEnd === 7 && endStr === '12:30') {
      endStr = '12:15';
    }
  }

  const startSec = timeStringToSeconds(startStr) ?? 7 * 3600;
  const endSec = timeStringToSeconds(endStr) ?? 8 * 3600 + 20 * 60;
  const durationMinutes = Math.max(1, Math.round((endSec - startSec) / 60));

  return {
    startStr,
    endStr,
    startSec,
    endSec,
    durationMinutes
  };
}

export function formatCountdownHMS(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface ScheduleKioskModalProps {
  isOpen: boolean;
  onClose: () => void;
  schedules: ClassSchedule[];
  availableClasses: string[];
  schoolIdentity?: SchoolIdentity;
  academicYear?: string;
  isStandalonePage?: boolean;
}

const WIB_WEEKDAY_MAP: Record<string, string> = {
  minggu: 'Minggu',
  senin: 'Senin',
  selasa: 'Selasa',
  rabu: 'Rabu',
  kamis: 'Kamis',
  jumat: 'Jumat',
  "jum'at": 'Jumat',
  sabtu: 'Sabtu'
};

export function getWibDateTimeParts(date: Date = new Date()): {
  dayName: string;
  fullDateText: string;
  hours: number;
  minutes: number;
  seconds: number;
  secondsOfDay: number;
} {
  try {
    const parts = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).formatToParts(date);

    const map: Record<string, string> = {};
    parts.forEach(p => {
      map[p.type] = p.value;
    });

    const rawWeekday = (map.weekday || 'Senin').trim().toLowerCase();
    const dayName = WIB_WEEKDAY_MAP[rawWeekday] || 'Senin';
    const fullDateText = `${map.day || ''} ${map.month || ''} ${map.year || ''}`.trim();
    const hours = parseInt(map.hour || '0', 10) % 24;
    const minutes = parseInt(map.minute || '0', 10);
    const seconds = parseInt(map.second || '0', 10);

    return {
      dayName,
      fullDateText,
      hours,
      minutes,
      seconds,
      secondsOfDay: hours * 3600 + minutes * 60 + seconds
    };
  } catch {
    // Fallback explicit UTC+7 offset calculation
    const utcMs = date.getTime() + date.getTimezoneOffset() * 60000;
    const wibDate = new Date(utcMs + 7 * 3600000);
    const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const months = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];
    const hours = wibDate.getHours();
    const minutes = wibDate.getMinutes();
    const seconds = wibDate.getSeconds();
    return {
      dayName: days[wibDate.getDay()] || 'Senin',
      fullDateText: `${wibDate.getDate()} ${months[wibDate.getMonth()]} ${wibDate.getFullYear()}`,
      hours,
      minutes,
      seconds,
      secondsOfDay: hours * 3600 + minutes * 60 + seconds
    };
  }
}

export default function ScheduleKioskModal({
  isOpen,
  onClose,
  schedules,
  availableClasses,
  schoolIdentity,
  academicYear = '2026/2027',
  isStandalonePage = false
}: ScheduleKioskModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [now, setNow] = useState<Date>(() => new Date());

  const wibNow = useMemo(() => getWibDateTimeParts(now), [now]);

  // Simulation / Interactive Controls so user can test KBM, Break ("ISTIRAHAT"), and 1-Minute Before Entry anytime
  const [simMode, setSimMode] = useState<'live' | 'kbm' | 'break_full' | 'one_min_before_entry'>('live');
  const [simDay, setSimDay] = useState<string>(() => {
    const initialWib = getWibDateTimeParts(new Date());
    return initialWib.dayName === 'Minggu' ? 'Senin' : initialWib.dayName;
  });
  const [simTimeSeconds, setSimTimeSeconds] = useState<number>(8 * 3600 + 45 * 60); // default 08:45:00
  const [isSimRunning, setIsSimRunning] = useState<boolean>(true);

  // Filter Class or Auto-Carousel
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('ALL');
  const [autoRotatePage, setAutoRotatePage] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(0);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  // Real-time 1 second ticker (strictly synced to WIB)
  useEffect(() => {
    if (!isOpen) return;
    const interval = setInterval(() => {
      setNow(new Date());
      if (simMode !== 'live' && isSimRunning) {
        setSimTimeSeconds(prev => (prev + 1) % 86400);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [isOpen, simMode, isSimRunning]);

  // Listen to Fullscreen API changes
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        const target = containerRef.current || document.documentElement;
        if (target.requestFullscreen) {
          await target.requestFullscreen();
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        }
      }
    } catch {
      // Ignore browser fullscreen permission restrictions in nested iframes
    }
  };

  // Switch simulation presets
  const activatePreset = (mode: 'live' | 'kbm' | 'break_full' | 'one_min_before_entry', targetDay?: string) => {
    const dayToUse = targetDay || simDay || 'Senin';
    setSimDay(dayToUse);
    setSimMode(mode);
    setIsSimRunning(true);

    const breakCfg = getBreakConfigForDay(dayToUse);
    if (mode === 'kbm') {
      // Set time in the middle of morning class before break
      if (dayToUse === 'Jumat') {
        setSimTimeSeconds(7 * 3600 + 50 * 60); // 07:50:00 WIB
      } else if (dayToUse === 'Sabtu') {
        setSimTimeSeconds(8 * 3600 + 15 * 60); // 08:15:00 WIB
      } else {
        setSimTimeSeconds(8 * 3600 + 40 * 60); // 08:40:00 WIB (Jam Ke 3-4)
      }
    } else if (mode === 'break_full' && breakCfg) {
      // Set time 5 minutes after break starts
      setSimTimeSeconds(breakCfg.startSeconds + 5 * 60);
    } else if (mode === 'one_min_before_entry' && breakCfg) {
      // Set time 55 seconds before break ends (within the 1-minute before entry window!)
      setSimTimeSeconds(breakCfg.endSeconds - 55);
    }
  };

  // Effective Day, Date Text, and Current Seconds from Midnight (strictly WIB / Asia/Jakarta)
  const effectiveDayName = useMemo(() => {
    if (simMode === 'live') {
      return wibNow.dayName;
    }
    return simDay;
  }, [simMode, wibNow.dayName, simDay]);

  const effectiveDisplayDay = useMemo(() => {
    return effectiveDayName === 'Jumat' ? "Jum'at" : effectiveDayName;
  }, [effectiveDayName]);

  const effectiveSecondsOfDay = useMemo(() => {
    if (simMode === 'live') {
      return wibNow.secondsOfDay;
    }
    return simTimeSeconds;
  }, [simMode, wibNow.secondsOfDay, simTimeSeconds]);

  const formattedClockWIB = useMemo(() => {
    const hrs = Math.floor(effectiveSecondsOfDay / 3600);
    const mins = Math.floor((effectiveSecondsOfDay % 3600) / 60);
    const secs = effectiveSecondsOfDay % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')} WIB`;
  }, [effectiveSecondsOfDay]);

  const formattedFullDate = useMemo(() => {
    return wibNow.fullDateText;
  }, [wibNow.fullDateText]);

  // Break status evaluation
  const breakConfig = useMemo(() => getBreakConfigForDay(effectiveDayName), [effectiveDayName]);

  const breakState = useMemo(() => {
    if (!breakConfig) {
      return {
        isBreakWindow: false,
        isFullIstirahatScreen: false,
        isOneMinuteBeforeEntry: false,
        remainingBreakSeconds: 0,
        secondsUntilReturnToMain: 0
      };
    }

    const cur = effectiveSecondsOfDay;
    const isBreakWindow = cur >= breakConfig.startSeconds && cur < breakConfig.endSeconds;
    const remainingBreakSeconds = isBreakWindow ? (breakConfig.endSeconds - cur) : 0;

    // Crucial Requirement:
    // "Saat Jam Istirahat tampilan Full teks: "ISTIRAHAT" 1 menit sebelum Jam masuk layar kembali ke tampilan utama layar KIOSK."
    // Meaning:
    // - From breakStart up to (breakEnd - 60s): show Full screen text "ISTIRAHAT"
    // - During the last 60 seconds before breakEnd ([breakEnd - 60s, breakEnd)): return to main KIOSK screen!
    const isFullIstirahatScreen = cur >= breakConfig.startSeconds && cur < breakConfig.returnToKioskSeconds;
    const isOneMinuteBeforeEntry = cur >= breakConfig.returnToKioskSeconds && cur < breakConfig.endSeconds;
    const secondsUntilReturnToMain = isFullIstirahatScreen ? (breakConfig.returnToKioskSeconds - cur) : 0;

    return {
      isBreakWindow,
      isFullIstirahatScreen,
      isOneMinuteBeforeEntry,
      remainingBreakSeconds,
      secondsUntilReturnToMain
    };
  }, [breakConfig, effectiveSecondsOfDay]);

  // Compute all classes sorted
  const allClassesList = useMemo(() => {
    if (availableClasses && availableClasses.length > 0) {
      return [...availableClasses].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    }
    const set = new Set<string>();
    schedules.forEach(s => {
      if (s.className) set.add(s.className.trim().toUpperCase());
    });
    const arr = Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return arr.length > 0 ? arr : ['7-A', '7-B', '7-C', '7-D', '7-E', '7-F', '7-G'];
  }, [availableClasses, schedules]);

  // Schedules for the effective day
  const daySchedulesEnriched = useMemo(() => {
    const targetDayLower = effectiveDayName.toLowerCase();
    return schedules
      .filter(s => (s.day || '').trim().toLowerCase() === targetDayLower)
      .map(sch => {
        const bounds = resolveScheduleTimeBounds(sch);
        const cur = effectiveSecondsOfDay;

        // Check if Saturday Kokurikuler spans across the Saturday break (09:30 - 10:00)
        const isActiveNow =
          !breakState.isBreakWindow &&
          cur >= bounds.startSec &&
          cur < bounds.endSec;

        const isUpcomingNext =
          bounds.startSec > cur &&
          bounds.startSec - cur <= 5400; // within next 90 mins

        const remainingSeconds = isActiveNow ? Math.max(0, bounds.endSec - cur) : 0;
        const elapsedSeconds = isActiveNow ? Math.max(0, cur - bounds.startSec) : 0;
        const totalDurationSeconds = Math.max(60, bounds.endSec - bounds.startSec);
        const progressPercent = isActiveNow
          ? Math.min(100, Math.max(0, Math.round((elapsedSeconds / totalDurationSeconds) * 100)))
          : 0;

        return {
          ...sch,
          ...bounds,
          isActiveNow,
          isUpcomingNext,
          remainingSeconds,
          elapsedSeconds,
          progressPercent
        };
      });
  }, [schedules, effectiveDayName, effectiveSecondsOfDay, breakState.isBreakWindow]);

  // Per-class active / next session cards for the main KIOSK screen
  const classKioskCards = useMemo(() => {
    const targetClasses = selectedClassFilter === 'ALL'
      ? allClassesList
      : allClassesList.filter(c => c === selectedClassFilter);

    return targetClasses.map(cls => {
      const clsSchedules = daySchedulesEnriched
        .filter(s => s.className.trim().toUpperCase() === cls.trim().toUpperCase())
        .sort((a, b) => a.startSec - b.startSec);

      // 1. Currently active schedule
      const activeSession = clsSchedules.find(s => s.isActiveNow) || null;

      // 2. If in the 1-minute before entry window (or between sessions), find the next session starting at or after current time
      const nextSession = clsSchedules.find(s => s.startSec >= effectiveSecondsOfDay) ||
        clsSchedules.find(s => s.endSec > effectiveSecondsOfDay) ||
        null;

      return {
        className: cls,
        activeSession,
        nextSession,
        allDaySessions: clsSchedules
      };
    });
  }, [allClassesList, selectedClassFilter, daySchedulesEnriched, effectiveSecondsOfDay]);

  // Auto-carousel pagination if enabled
  const CARDS_PER_PAGE = 9;
  const totalPages = Math.max(1, Math.ceil(classKioskCards.length / CARDS_PER_PAGE));

  useEffect(() => {
    if (!autoRotatePage || totalPages <= 1) {
      setCurrentPage(0);
      return;
    }
    const timer = setInterval(() => {
      setCurrentPage(prev => (prev + 1) % totalPages);
    }, 8000);
    return () => clearInterval(timer);
  }, [autoRotatePage, totalPages]);

  const displayedClassCards = useMemo(() => {
    if (!autoRotatePage || selectedClassFilter !== 'ALL') return classKioskCards;
    const start = currentPage * CARDS_PER_PAGE;
    return classKioskCards.slice(start, start + CARDS_PER_PAGE);
  }, [classKioskCards, autoRotatePage, selectedClassFilter, currentPage]);

  // Global active Jam Ke summary for top banner
  const globalActiveJamSummary = useMemo(() => {
    if (breakState.isOneMinuteBeforeEntry && breakConfig) {
      const upcomingAfterBreak = daySchedulesEnriched.find(
        s => Math.abs(s.startSec - breakConfig.endSeconds) <= 300
      );
      return {
        jamKeLabel: upcomingAfterBreak ? `PERSIAPAN JAM KE-${upcomingAfterBreak.jamKe}` : 'PERSIAPAN MASUK KELAS',
        timeRangeLabel: upcomingAfterBreak ? `${upcomingAfterBreak.startStr} - ${upcomingAfterBreak.endStr} WIB` : `Mulai ${breakConfig.endStr} WIB`,
        durationLabel: upcomingAfterBreak ? `${upcomingAfterBreak.durationMinutes} Menit (${upcomingAfterBreak.alokasiWaktu || '2 JP'})` : 'Siap Masuk Kelas',
        countdownSeconds: breakState.remainingBreakSeconds,
        statusLabel: '1 MENIT SEBELUM JAM MASUK — PERSIAPAN KBM'
      };
    }

    const firstActive = daySchedulesEnriched.find(s => s.isActiveNow);
    if (firstActive) {
      return {
        jamKeLabel: `JAM KE-${firstActive.jamKe}`,
        timeRangeLabel: `${firstActive.startStr} - ${firstActive.endStr} WIB`,
        durationLabel: `${firstActive.durationMinutes} Menit (${firstActive.alokasiWaktu || '2 JP'})`,
        countdownSeconds: firstActive.remainingSeconds,
        statusLabel: 'KEGIATAN BELAJAR MENGAJAR (KBM) AKTIF'
      };
    }

    const nextUpcoming = daySchedulesEnriched
      .filter(s => s.startSec > effectiveSecondsOfDay)
      .sort((a, b) => a.startSec - b.startSec)[0];

    if (nextUpcoming) {
      return {
        jamKeLabel: `MENUNGGU JAM KE-${nextUpcoming.jamKe}`,
        timeRangeLabel: `${nextUpcoming.startStr} - ${nextUpcoming.endStr} WIB`,
        durationLabel: `${nextUpcoming.durationMinutes} Menit (${nextUpcoming.alokasiWaktu || '2 JP'})`,
        countdownSeconds: Math.max(0, nextUpcoming.startSec - effectiveSecondsOfDay),
        statusLabel: 'MENUNGGU JAM PELAJARAN BERIKUTNYA'
      };
    }

    return {
      jamKeLabel: 'SELESAI KBM',
      timeRangeLabel: 'Di Luar Jam KBM',
      durationLabel: '-',
      countdownSeconds: 0,
      statusLabel: 'KEGIATAN BELAJAR MENGAJAR HARI INI SELESAI'
    };
  }, [breakState, breakConfig, daySchedulesEnriched, effectiveSecondsOfDay]);

  const handleCopyKioskLink = () => {
    const url = `${window.location.origin}/?page=kiosk-jadwal`;
    navigator.clipboard.writeText(url).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }).catch(() => {});
  };

  if (!isOpen) return null;

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[9999] bg-slate-950 text-white flex flex-col overflow-hidden select-none"
    >
      {/* TOP KIOSK CONTROL & IDENTITY HEADER */}
      <div className="bg-slate-900/95 border-b border-slate-800 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400 shadow-inner">
            <Monitor size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 font-black text-[10px] uppercase tracking-widest flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                LAYAR KIOSK JADWAL PELAJARAN AKTIF
              </span>
              <span className="text-[11px] font-extrabold text-indigo-300 bg-indigo-950/80 border border-indigo-800/60 px-2 py-0.5 rounded-md">
                T.A {academicYear}
              </span>
            </div>
            <h1 className="text-sm sm:text-base font-black tracking-tight text-white mt-0.5">
              {schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"} — Monitoring Waktu & Jadwal KBM Real-Time
            </h1>
          </div>
        </div>

        {/* Simulation & Interactive Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Mode Simulation Selector */}
          <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-1 gap-1">
            <button
              type="button"
              onClick={() => setSimMode('live')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer flex items-center gap-1.5 ${
                simMode === 'live'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
              title="Gunakan waktu jam sistem saat ini (Real-Time WIB)"
            >
              <Clock size={12} />
              <span>Live WIB</span>
            </button>

            <button
              type="button"
              onClick={() => activatePreset('kbm')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer flex items-center gap-1.5 ${
                simMode === 'kbm'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
              title="Simulasikan saat Jam Pelajaran (KBM) sedang berlangsung"
            >
              <Play size={12} />
              <span>Simulasi KBM</span>
            </button>

            <button
              type="button"
              onClick={() => activatePreset('break_full')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer flex items-center gap-1.5 ${
                simMode === 'break_full'
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
              title="Simulasikan saat Jam Istirahat (Tampilan Full Teks ISTIRAHAT)"
            >
              <Coffee size={12} />
              <span>Simulasi Istirahat</span>
            </button>

            <button
              type="button"
              onClick={() => activatePreset('one_min_before_entry')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer flex items-center gap-1.5 ${
                simMode === 'one_min_before_entry'
                  ? 'bg-teal-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
              title="Simulasikan 1 Menit Sebelum Jam Masuk (Otomatis kembali dari layar ISTIRAHAT ke tampilan utama KIOSK)"
            >
              <Bell size={12} />
              <span>1 Menit Sblm Masuk</span>
            </button>
          </div>

          {/* Day selector when in simulation or quick check */}
          <select
            value={effectiveDayName}
            onChange={(e) => {
              const newDay = e.target.value;
              setSimDay(newDay);
              if (simMode === 'live') {
                activatePreset('kbm', newDay);
              } else {
                activatePreset(simMode, newDay);
              }
            }}
            className="bg-slate-800 border border-slate-700 text-white text-xs font-extrabold rounded-xl px-3 py-2 focus:outline-none focus:border-indigo-500 cursor-pointer"
            title="Pilih Hari Jadwal"
          >
            {['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'].map(d => (
              <option key={d} value={d}>Hari: {d === 'Jumat' ? "Jum'at" : d}</option>
            ))}
          </select>

          {/* Class Filter */}
          <select
            value={selectedClassFilter}
            onChange={(e) => setSelectedClassFilter(e.target.value)}
            className="bg-slate-800 border border-slate-700 text-white text-xs font-extrabold rounded-xl px-3 py-2 focus:outline-none focus:border-indigo-500 cursor-pointer"
            title="Filter Tampilan Kelas"
          >
            <option value="ALL">Semua Kelas ({allClassesList.length} Rombel)</option>
            {allClassesList.map(cls => (
              <option key={cls} value={cls}>Fokus Kelas {cls}</option>
            ))}
          </select>

          {selectedClassFilter === 'ALL' && allClassesList.length > CARDS_PER_PAGE && (
            <button
              type="button"
              onClick={() => setAutoRotatePage(prev => !prev)}
              className={`px-3 py-2 rounded-xl text-xs font-extrabold border transition-all cursor-pointer flex items-center gap-1.5 ${
                autoRotatePage
                  ? 'bg-indigo-600/30 border-indigo-400 text-indigo-200'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
              }`}
              title="Putar halaman daftar kelas otomatis setiap 8 detik"
            >
              <RotateCcw size={13} className={autoRotatePage ? 'animate-spin' : ''} />
              <span>{autoRotatePage ? `Auto-Slide (${currentPage + 1}/${totalPages})` : 'Tampil Semua'}</span>
            </button>
          )}

          {/* Copy Standalone KIOSK Link */}
          <button
            type="button"
            onClick={handleCopyKioskLink}
            className="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-xl text-xs font-extrabold transition-all cursor-pointer flex items-center gap-1.5"
            title="Salin Link Langsung Layar KIOSK Jadwal Pelajaran"
          >
            {copiedLink ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            <span>{copiedLink ? 'Link Tersalin!' : 'Salin Link KIOSK'}</span>
          </button>

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-extrabold transition-all cursor-pointer flex items-center gap-1.5 shadow-md"
            title="Mode Layar Penuh (Fullscreen)"
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            <span>{isFullscreen ? 'Keluar Fullscreen' : 'Fullscreen'}</span>
          </button>

          {/* Close Kiosk */}
          <button
            type="button"
            onClick={() => {
              if (document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
              }
              onClose();
            }}
            className="p-2 bg-rose-600/20 hover:bg-rose-600 border border-rose-500/40 text-rose-300 hover:text-white rounded-xl transition-all cursor-pointer"
            title={isStandalonePage ? 'Kembali ke Portal Utama' : 'Tutup Layar KIOSK'}
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* FULL SCREEN "ISTIRAHAT" MODE (Active during break until 1 min before entry) */}
      {/* ===================================================================== */}
      {breakState.isFullIstirahatScreen && breakConfig ? (
        <div className="flex-1 flex flex-col items-center justify-center relative overflow-hidden p-6 sm:p-12 bg-gradient-to-br from-slate-950 via-amber-950/40 to-slate-950">
          {/* Ambient glowing circles */}
          <div className="absolute w-[600px] h-[600px] rounded-full bg-amber-500/10 blur-3xl pointer-events-none animate-pulse" />
          <div className="absolute w-[400px] h-[400px] rounded-full bg-orange-500/10 blur-3xl pointer-events-none" />

          <div className="relative z-10 max-w-5xl w-full text-center space-y-8">
            {/* Top Day, Date & Digital Clock Pill */}
            <div className="inline-flex flex-wrap items-center justify-center gap-4 px-6 py-3 rounded-2xl bg-slate-900/90 border border-amber-500/40 shadow-2xl">
              <div className="flex items-center gap-2 text-amber-300 font-black text-base sm:text-xl uppercase tracking-wider">
                <Calendar size={22} className="text-amber-400" />
                <span>HARI {effectiveDisplayDay.toUpperCase()}, {formattedFullDate.toUpperCase()}</span>
              </div>
              <span className="text-slate-600">|</span>
              <div className="flex items-center gap-2 font-mono text-lg sm:text-2xl font-black text-white">
                <Clock size={22} className="text-emerald-400 animate-pulse" />
                <span>{formattedClockWIB}</span>
              </div>
            </div>

            {/* FULL GIANT TEXT: "ISTIRAHAT" */}
            <div className="py-8 sm:py-12 px-6 rounded-3xl bg-slate-900/70 border-2 border-amber-500/50 shadow-[0_0_80px_rgba(245,158,11,0.2)] space-y-6">
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs sm:text-sm font-black uppercase tracking-widest">
                <Coffee size={18} />
                <span>WAKTU ISTIRAHAT SEKOLAH ({breakConfig.dayGroup.toUpperCase()}: {breakConfig.displayDot} WIB)</span>
              </div>

              <h2 className="text-6xl sm:text-8xl md:text-9xl font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-amber-400 to-orange-300 drop-shadow-[0_10px_25px_rgba(245,158,11,0.35)]">
                ISTIRAHAT
              </h2>

              <p className="text-sm sm:text-lg text-amber-100/90 font-bold max-w-2xl mx-auto">
                Seluruh kegiatan belajar mengajar sedang jeda istirahat ({breakConfig.durationMinutes} Menit).
                Layar akan otomatis kembali ke tampilan utama KIOSK <strong className="text-amber-300 underline">1 menit sebelum jam masuk</strong> ({breakConfig.endStr} WIB).
              </p>

              {/* Countdown boxes */}
              <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl mx-auto">
                <div className="bg-slate-950/90 border border-amber-500/40 rounded-2xl p-4">
                  <div className="text-[11px] font-black uppercase tracking-wider text-amber-400">
                    Hitung Mundur Sisa Waktu Istirahat
                  </div>
                  <div className="font-mono text-3xl sm:text-5xl font-black text-white mt-1">
                    {formatCountdownHMS(breakState.remainingBreakSeconds)}
                  </div>
                  <div className="text-[11px] text-slate-400 font-semibold mt-1">
                    Jam Masuk Kembali: Pukul {breakConfig.endStr} WIB
                  </div>
                </div>

                <div className="bg-slate-950/90 border border-teal-500/40 rounded-2xl p-4">
                  <div className="text-[11px] font-black uppercase tracking-wider text-teal-300">
                    Kembali ke Layar Utama KIOSK Dalam
                  </div>
                  <div className="font-mono text-3xl sm:text-5xl font-black text-teal-400 mt-1">
                    {formatCountdownHMS(breakState.secondsUntilReturnToMain)}
                  </div>
                  <div className="text-[11px] text-slate-400 font-semibold mt-1">
                    Otomatis kembali 1 menit sebelum pukul {breakConfig.endStr} WIB
                  </div>
                </div>
              </div>
            </div>

            {/* Schedule of All Break Times Footer */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
              {BREAK_SCHEDULE_SUMMARY.map((item) => (
                <div
                  key={item.days}
                  className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between"
                >
                  <div>
                    <div className="text-[10px] font-black uppercase tracking-wider text-amber-400">{item.days}</div>
                    <div className="text-sm font-black text-white mt-0.5">{item.time} WIB</div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-extrabold">
                    {item.duration}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* ===================================================================== */
        /* MAIN KIOSK SCHEDULE VIEW (KBM Active & 1 Minute Before Entry Return)  */
        /* ===================================================================== */
        <div className="flex-1 flex flex-col overflow-hidden p-4 sm:p-6 gap-4">
          {/* 1-Minute Before Entry Alert Banner (when automatically returned from ISTIRAHAT screen) */}
          {breakState.isOneMinuteBeforeEntry && breakConfig && (
            <div className="bg-gradient-to-r from-teal-900/90 via-emerald-900/90 to-teal-900/90 border-2 border-teal-400 rounded-2xl px-5 py-3 flex flex-wrap items-center justify-between gap-4 shadow-lg animate-pulse shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-teal-400 text-slate-950 flex items-center justify-center font-black">
                  <Bell size={22} />
                </div>
                <div>
                  <div className="text-xs font-black uppercase tracking-widest text-teal-200">
                    PERSIAPAN MASUK KELAS — 1 MENIT SEBELUM JAM MASUK ({breakConfig.endStr} WIB)
                  </div>
                  <div className="text-sm sm:text-base font-extrabold text-white">
                    Waktu Istirahat Segera Berakhir! Layar KIOSK telah kembali ke tampilan utama jadwal pelajaran berikutnya.
                  </div>
                </div>
              </div>
              <div className="bg-slate-950/90 border border-teal-400/50 px-4 py-2 rounded-xl text-right">
                <div className="text-[10px] font-black uppercase text-teal-300">Masuk Kelas Dalam</div>
                <div className="font-mono text-2xl font-black text-white">
                  {formatCountdownHMS(breakState.remainingBreakSeconds)}
                </div>
              </div>
            </div>
          )}

          {/* TOP SUMMARY HERO METRICS: Hari, Tanggal, Jam Ke-, Durasi, Hitung Mundur, & Jadwal Istirahat */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 shrink-0">
            {/* Box 1: HARI & TANGGAL + JAM DIGITAL (4 cols) */}
            <div className="lg:col-span-4 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between relative overflow-hidden">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-indigo-400 block">
                    HARI & TANGGAL AKTIF
                  </span>
                  <div className="text-2xl sm:text-3xl font-black text-white tracking-tight mt-0.5 uppercase">
                    HARI {effectiveDisplayDay}
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-slate-300 mt-0.5">
                    {formattedFullDate}
                  </div>
                </div>
                <div className="bg-indigo-950/80 border border-indigo-500/40 rounded-xl px-3.5 py-2 text-right">
                  <span className="text-[10px] font-black uppercase tracking-wider text-indigo-300 block">
                    WAKTU SEKARANG
                  </span>
                  <span className="font-mono text-lg sm:text-xl font-black text-emerald-400">
                    {formattedClockWIB}
                  </span>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
                <span className="text-slate-400 font-bold">Status Layar:</span>
                <span className="font-extrabold text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 size={13} />
                  {globalActiveJamSummary.statusLabel}
                </span>
              </div>
            </div>

            {/* Box 2: JAM KE-, DURASI JAM MENGAJAR & HITUNG MUNDUR (5 cols) */}
            <div className="lg:col-span-5 bg-gradient-to-br from-indigo-950/90 via-slate-900 to-slate-900 border border-indigo-500/40 rounded-2xl p-4 flex flex-col justify-between">
              <div className="grid grid-cols-3 gap-3 items-center">
                {/* Jam Ke- */}
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-indigo-300 block">
                    SESI / JAM PELAJARAN
                  </span>
                  <div className="text-xl sm:text-2xl font-black text-white mt-0.5">
                    {globalActiveJamSummary.jamKeLabel}
                  </div>
                  <div className="text-xs font-bold text-indigo-200 mt-0.5 flex items-center gap-1">
                    <Clock size={12} />
                    <span>{globalActiveJamSummary.timeRangeLabel}</span>
                  </div>
                </div>

                {/* Durasi Jam Mengajar */}
                <div className="border-l border-slate-800 pl-3">
                  <span className="text-[10px] font-black uppercase tracking-widest text-amber-300 block">
                    DURASI JAM MENGAJAR
                  </span>
                  <div className="text-lg sm:text-xl font-black text-amber-200 mt-0.5">
                    {globalActiveJamSummary.durationLabel}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-400 mt-0.5">
                    Alokasi Waktu Standar KBM
                  </div>
                </div>

                {/* Hitung Mundur Jam Mengajar */}
                <div className="bg-slate-950/90 border border-indigo-500/40 rounded-xl p-2.5 text-center">
                  <span className="text-[9px] font-black uppercase tracking-widest text-emerald-300 block">
                    HITUNG MUNDUR JAM MENGAJAR
                  </span>
                  <div className="font-mono text-2xl sm:text-3xl font-black text-emerald-400 mt-0.5">
                    {formatCountdownHMS(globalActiveJamSummary.countdownSeconds)}
                  </div>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
                <span className="text-slate-300 font-bold">
                  Total Rombel Aktif: <strong className="text-white">{classKioskCards.filter(c => c.activeSession).length}</strong> dari <strong className="text-white">{classKioskCards.length}</strong> Kelas
                </span>
                {simMode !== 'live' && (
                  <button
                    type="button"
                    onClick={() => setIsSimRunning(prev => !prev)}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    {isSimRunning ? <Pause size={11} /> : <Play size={11} />}
                    <span>{isSimRunning ? 'Jeda Timer Simulasi' : 'Lanjutkan Timer'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Box 3: JADWAL JAM ISTIRAHAT RESMI (3 cols) */}
            <div className="lg:col-span-3 bg-slate-900/90 border border-amber-500/30 rounded-2xl p-4 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-widest text-amber-400 flex items-center gap-1.5">
                  <Coffee size={13} />
                  JADWAL JAM ISTIRAHAT
                </span>
                {breakConfig && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-black text-[10px]">
                    Hari Ini: {breakConfig.displayDot}
                  </span>
                )}
              </div>

              <div className="space-y-1.5 my-2">
                {BREAK_SCHEDULE_SUMMARY.map(b => {
                  const isTodayGroup = breakConfig?.dayGroup === b.days;
                  return (
                    <div
                      key={b.days}
                      className={`flex items-center justify-between px-2.5 py-1 rounded-lg text-xs ${
                        isTodayGroup
                          ? 'bg-amber-500/20 border border-amber-400/40 text-amber-200 font-black'
                          : 'bg-slate-950/60 text-slate-300 font-bold'
                      }`}
                    >
                      <span>{b.days}</span>
                      <span className="font-mono">{b.time} WIB</span>
                    </div>
                  );
                })}
              </div>

              <div className="text-[10px] text-slate-400 font-semibold leading-tight">
                Saat istirahat: layar Full <strong className="text-amber-300">"ISTIRAHAT"</strong> & kembali otomatis 1 menit sebelum masuk.
              </div>
            </div>
          </div>

          {/* INTERACTIVE CLASS SCHEDULE GRID (Menampilkan: Kelas, Jam Ke-, Guru Pengajar, Mapel, Durasi, Hitung Mundur) */}
          <div className="flex-1 overflow-y-auto pr-1">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {displayedClassCards.map(({ className, activeSession, nextSession, allDaySessions }) => {
                const displaySession = activeSession || nextSession;
                const isLiveActive = Boolean(activeSession);

                return (
                  <div
                    key={className}
                    className={`rounded-2xl border p-4 transition-all flex flex-col justify-between relative overflow-hidden ${
                      isLiveActive
                        ? 'bg-slate-900/95 border-indigo-500/50 shadow-lg shadow-indigo-950/30'
                        : breakState.isOneMinuteBeforeEntry && nextSession
                        ? 'bg-slate-900/95 border-teal-500/50 shadow-lg shadow-teal-950/30'
                        : 'bg-slate-900/60 border-slate-800/90'
                    }`}
                  >
                    {/* Top Row: KELAS & JAM KE- */}
                    <div>
                      <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
                        <div className="flex items-center gap-2.5">
                          <div className={`px-3 py-1.5 rounded-xl font-black text-base tracking-tight ${
                            isLiveActive
                              ? 'bg-indigo-600 text-white shadow-sm'
                              : 'bg-slate-800 text-slate-200'
                          }`}>
                            KELAS {className}
                          </div>
                          {displaySession && (
                            <div>
                              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-black ${
                                isLiveActive
                                  ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                                  : 'bg-amber-500/20 border border-amber-400/40 text-amber-300'
                              }`}>
                                JAM KE-{displaySession.jamKe}
                              </span>
                              <div className="text-[11px] font-bold text-slate-400 mt-0.5">
                                Pukul {displaySession.startStr} - {displaySession.endStr} WIB
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Status Badge */}
                        <div>
                          {isLiveActive ? (
                            <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-black uppercase tracking-wider flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                              SEDANG KBM
                            </span>
                          ) : breakState.isOneMinuteBeforeEntry && displaySession ? (
                            <span className="px-2.5 py-1 rounded-full bg-teal-500/20 border border-teal-400/40 text-teal-300 text-[10px] font-black uppercase tracking-wider">
                              MASUK 1 MNT LAGI
                            </span>
                          ) : displaySession ? (
                            <span className="px-2.5 py-1 rounded-full bg-slate-800 text-slate-400 text-[10px] font-extrabold uppercase">
                              BERIKUTNYA
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full bg-slate-800/60 text-slate-500 text-[10px] font-bold uppercase">
                              SELESAI
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Middle Row: MATA PELAJARAN & GURU PENGAJAR */}
                      {displaySession ? (
                        <div className="py-3 space-y-2.5">
                          <div>
                            <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                              <BookOpen size={11} className="text-indigo-400" />
                              <span>MATA PELAJARAN</span>
                            </div>
                            <div className="text-base sm:text-lg font-black text-white leading-snug mt-0.5">
                              {displaySession.subject}
                            </div>
                          </div>

                          <div className="bg-slate-950/70 border border-slate-800/90 rounded-xl p-2.5 flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 shrink-0">
                              <User size={16} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-[10px] font-black uppercase tracking-wider text-indigo-300">
                                GURU PENGAJAR
                              </div>
                              <div className="text-xs sm:text-sm font-extrabold text-white truncate" title={displaySession.teacherName}>
                                {displaySession.teacherName}
                              </div>
                            </div>
                          </div>

                          {/* Bottom Metrics inside Card: DURASI JAM MENGAJAR & HITUNG MUNDUR JAM MENGAJAR */}
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2.5">
                              <div className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                                DURASI JAM MENGAJAR
                              </div>
                              <div className="text-xs sm:text-sm font-black text-amber-300 mt-0.5">
                                {displaySession.durationMinutes} Menit ({displaySession.alokasiWaktu || '2 JP'})
                              </div>
                            </div>

                            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2.5">
                              <div className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                                {isLiveActive ? 'HITUNG MUNDUR KBM' : 'MULAI DALAM'}
                              </div>
                              <div className={`font-mono text-sm sm:text-base font-black mt-0.5 ${
                                isLiveActive ? 'text-emerald-400' : 'text-teal-300'
                              }`}>
                                {isLiveActive
                                  ? formatCountdownHMS(displaySession.remainingSeconds)
                                  : formatCountdownHMS(Math.max(0, displaySession.startSec - effectiveSecondsOfDay))}
                              </div>
                            </div>
                          </div>

                          {/* Progress bar when active */}
                          {isLiveActive && (
                            <div className="space-y-1 pt-1">
                              <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                                <span>Progres Waktu Mengajar</span>
                                <span className="text-emerald-400 font-black">{displaySession.progressPercent}%</span>
                              </div>
                              <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 rounded-full transition-all duration-500"
                                  style={{ width: `${displaySession.progressPercent}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="py-6 text-center text-slate-500 text-xs font-bold">
                          Tidak ada sesi pelajaran aktif untuk Kelas {className} pada waktu ini.
                        </div>
                      )}
                    </div>

                    {/* Mini Timeline of Today's Schedule + Break Pill for this Class */}
                    <div className="pt-2.5 border-t border-slate-800/80 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      {allDaySessions.map((sess, idx) => {
                        const isCurr = activeSession?.id === sess.id;
                        const [, jEnd] = sess.jamKe.includes('-')
                          ? sess.jamKe.split('-').map(n => parseInt(n, 10))
                          : [parseInt(sess.jamKe, 10), parseInt(sess.jamKe, 10)];
                        const showBreakAfter = breakConfig && jEnd === breakConfig.afterJamKe;

                        return (
                          <React.Fragment key={sess.id || idx}>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-extrabold whitespace-nowrap ${
                                isCurr
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-slate-800/90 text-slate-400'
                              }`}
                              title={`Jam Ke-${sess.jamKe}: ${sess.subject} (${sess.teacherName}) [${sess.startStr}-${sess.endStr}]`}
                            >
                              J{sess.jamKe}: {sess.subject}
                            </span>
                            {showBreakAfter && (
                              <span
                                className="px-2 py-0.5 rounded text-[10px] font-black bg-amber-500/20 border border-amber-500/40 text-amber-300 whitespace-nowrap"
                                title={`Jam Istirahat (${breakConfig.displayDot} WIB)`}
                              >
                                ☕ Istirahat ({breakConfig.displayDot})
                              </span>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
