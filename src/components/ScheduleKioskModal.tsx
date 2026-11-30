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

  // Simulation / Interactive Controls so user can test KBM, Break ("ISTIRAHAT"), 1-Minute Before Entry, and KBM Ended anytime
  const [simMode, setSimMode] = useState<'live' | 'kbm' | 'break_full' | 'one_min_before_entry' | 'kbm_ended'>('live');
  const [simDay, setSimDay] = useState<string>(() => {
    const initialWib = getWibDateTimeParts(new Date());
    return initialWib.dayName === 'Minggu' ? 'Senin' : initialWib.dayName;
  });
  const [simTimeSeconds, setSimTimeSeconds] = useState<number>(8 * 3600 + 45 * 60); // default 08:45:00
  const [isSimRunning, setIsSimRunning] = useState<boolean>(true);
  const [overrideEndedScreen, setOverrideEndedScreen] = useState<boolean>(false);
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
  const activatePreset = (mode: 'live' | 'kbm' | 'break_full' | 'one_min_before_entry' | 'kbm_ended', targetDay?: string) => {
    const dayToUse = targetDay || simDay || 'Senin';
    setSimDay(dayToUse);
    setSimMode(mode);
    setIsSimRunning(true);
    setOverrideEndedScreen(false);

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
    } else if (mode === 'kbm_ended') {
      // Set time after KBM has ended for the day
      if (dayToUse === 'Jumat') {
        setSimTimeSeconds(10 * 3600 + 35 * 60); // 10:35:00 WIB
      } else if (dayToUse === 'Sabtu') {
        setSimTimeSeconds(11 * 3600 + 0 * 60);  // 11:00:00 WIB
      } else {
        setSimTimeSeconds(12 * 3600 + 30 * 60); // 12:30:00 WIB
      }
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
    const set = new Set<string>();
    if (availableClasses && availableClasses.length > 0) {
      availableClasses.forEach(c => {
        if (c) set.add(c.trim().toUpperCase());
      });
    }
    schedules.forEach(s => {
      if (s.className) set.add(s.className.trim().toUpperCase());
    });
    const arr = Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return arr.length > 0
      ? arr
      : [
          '7-A', '7-B', '7-C', '7-D', '7-E', '7-F', '7-G',
          '8-A', '8-B', '8-C', '8-D', '8-E', '8-F',
          '9-A', '9-B', '9-C', '9-D', '9-E', '9-F', '9-G'
        ];
  }, [availableClasses, schedules]);

  // Schedules for the effective day
  const daySchedulesEnriched = useMemo(() => {
    const targetDayLower = effectiveDayName.toLowerCase();
    return schedules
      .filter(s => (s.day || '').trim().toLowerCase() === targetDayLower)
      .map(sch => {
        const bounds = resolveScheduleTimeBounds(sch);
        const cur = effectiveSecondsOfDay;

        const isActiveNow =
          !breakState.isBreakWindow &&
          cur >= bounds.startSec &&
          cur < bounds.endSec;

        const isUpcomingNext =
          bounds.startSec > cur &&
          bounds.startSec - cur <= 5400;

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
    return allClassesList.map(cls => {
      const clsSchedules = daySchedulesEnriched
        .filter(s => s.className.trim().toUpperCase() === cls.trim().toUpperCase())
        .sort((a, b) => a.startSec - b.startSec);

      // 1. Currently active schedule
      const activeSession = clsSchedules.find(s => s.isActiveNow) || null;

      // 2. Next session starting at or after current time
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
  }, [allClassesList, daySchedulesEnriched, effectiveSecondsOfDay]);

  // Separate into 3 rows:
  // Baris 1 : Kelas 7
  // Baris 2 : Kelas 8
  // Baris 3 : Kelas 9
  const gradeRows = useMemo(() => {
    const row7 = classKioskCards.filter(c => c.className.startsWith('7'));
    const row8 = classKioskCards.filter(c => c.className.startsWith('8'));
    const row9 = classKioskCards.filter(c => c.className.startsWith('9'));
    return [
      {
        rowLabel: 'Kelas 7',
        shortLabel: 'KELAS 7',
        badgeColor: 'from-indigo-600 to-blue-600 border-indigo-400/50 text-white',
        rowAccent: 'border-indigo-500/30 bg-indigo-950/15',
        cards: row7
      },
      {
        rowLabel: 'Kelas 8',
        shortLabel: 'KELAS 8',
        badgeColor: 'from-emerald-600 to-teal-600 border-emerald-400/50 text-white',
        rowAccent: 'border-emerald-500/30 bg-emerald-950/15',
        cards: row8
      },
      {
        rowLabel: 'Kelas 9',
        shortLabel: 'KELAS 9',
        badgeColor: 'from-purple-600 to-indigo-600 border-purple-400/50 text-white',
        rowAccent: 'border-purple-500/30 bg-purple-950/15',
        cards: row9
      }
    ];
  }, [classKioskCards]);

  // Global active Jam Ke summary for top banner
  const globalActiveJamSummary = useMemo(() => {
    if (breakState.isOneMinuteBeforeEntry && breakConfig) {
      const upcomingAfterBreak = daySchedulesEnriched.find(
        s => Math.abs(s.startSec - breakConfig.endSeconds) <= 300
      );
      return {
        jamKeLabel: upcomingAfterBreak ? `PERSIAPAN JAM KE-${upcomingAfterBreak.jamKe}` : 'PERSIAPAN MASUK',
        timeRangeLabel: upcomingAfterBreak ? `${upcomingAfterBreak.startStr} - ${upcomingAfterBreak.endStr} WIB` : `Mulai ${breakConfig.endStr} WIB`,
        durationLabel: upcomingAfterBreak ? `${upcomingAfterBreak.durationMinutes} Menit (${upcomingAfterBreak.alokasiWaktu || '2 JP'})` : 'Siap Masuk Kelas',
        countdownSeconds: breakState.remainingBreakSeconds,
        statusLabel: '1 MENIT SEBELUM MASUK'
      };
    }

    const firstActive = daySchedulesEnriched.find(s => s.isActiveNow);
    if (firstActive) {
      return {
        jamKeLabel: `JAM KE-${firstActive.jamKe}`,
        timeRangeLabel: `${firstActive.startStr} - ${firstActive.endStr} WIB`,
        durationLabel: `${firstActive.durationMinutes} Menit (${firstActive.alokasiWaktu || '2 JP'})`,
        countdownSeconds: firstActive.remainingSeconds,
        statusLabel: 'KBM SEDANG AKTIF'
      };
    }

    const nextUpcoming = daySchedulesEnriched
      .filter(s => s.startSec > effectiveSecondsOfDay)
      .sort((a, b) => a.startSec - b.startSec)[0];

    if (nextUpcoming) {
      return {
        jamKeLabel: `BERIKUTNYA JAM KE-${nextUpcoming.jamKe}`,
        timeRangeLabel: `${nextUpcoming.startStr} - ${nextUpcoming.endStr} WIB`,
        durationLabel: `${nextUpcoming.durationMinutes} Menit (${nextUpcoming.alokasiWaktu || '2 JP'})`,
        countdownSeconds: Math.max(0, nextUpcoming.startSec - effectiveSecondsOfDay),
        statusLabel: 'MENUNGGU JAM BERIKUTNYA'
      };
    }

    return {
      jamKeLabel: 'SELESAI KBM',
      timeRangeLabel: 'KBM Hari Ini Telah Berakhir',
      durationLabel: '-',
      countdownSeconds: 0,
      statusLabel: 'KBM HARI INI SELESAI'
    };
  }, [breakState, breakConfig, daySchedulesEnriched, effectiveSecondsOfDay]);

  // Evaluate whether KBM has ended for the day
  const kbmEndInfo = useMemo(() => {
    const maxEndSec = daySchedulesEnriched.reduce((max, s) => Math.max(max, s.endSec), 0);
    const hrs = Math.floor(maxEndSec / 3600);
    const mins = Math.floor((maxEndSec % 3600) / 60);
    const latestEndTimeStr = maxEndSec > 0
      ? `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')} WIB`
      : '12:15 WIB';

    const isAfterLastClass =
      simMode === 'kbm_ended' ||
      (maxEndSec > 0 && effectiveSecondsOfDay >= maxEndSec && !breakState.isBreakWindow);

    const shouldShowFullThankYouScreen = isAfterLastClass && !overrideEndedScreen;

    return {
      isAfterLastClass,
      shouldShowFullThankYouScreen,
      latestEndTimeStr
    };
  }, [daySchedulesEnriched, simMode, effectiveSecondsOfDay, breakState.isBreakWindow, overrideEndedScreen]);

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
      className="fixed inset-0 z-[9999] h-screen w-screen bg-slate-950 text-white flex flex-col overflow-hidden select-none"
    >
      {/* COMPACT TOP HEADER + SUMMARY BAR (1 Screen No-Scroll) */}
      <div className="bg-slate-900/95 border-b border-slate-800 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* School & KIOSK Title + Hari/Tanggal/WIB */}
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400 shrink-0">
            <Monitor size={17} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 font-black text-[9px] uppercase tracking-wider flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                KIOSK JADWAL AKTIF (WIB)
              </span>
              <span className="text-[10px] font-extrabold text-indigo-300 bg-indigo-950/80 border border-indigo-800/60 px-1.5 py-0.5 rounded">
                T.A {academicYear}
              </span>
              <span className="text-xs font-black text-white hidden xl:inline">
                {schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN"}
              </span>
            </div>
          </div>

          {/* HARI, TANGGAL & JAM WIB PILL */}
          <div className="flex items-center gap-2.5 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1">
            <div className="flex items-center gap-1.5">
              <Calendar size={14} className="text-indigo-400" />
              <span className="text-xs sm:text-sm font-black text-white uppercase">
                {effectiveDisplayDay}, {formattedFullDate}
              </span>
            </div>
            <span className="text-slate-700">|</span>
            <div className="font-mono text-sm sm:text-base font-black text-emerald-400 flex items-center gap-1">
              <Clock size={14} className="text-emerald-400 animate-pulse" />
              <span>{formattedClockWIB}</span>
            </div>
          </div>

          {/* JAM KE-, DURASI & HITUNG MUNDUR GLOBAL PILL */}
          <div className="hidden lg:flex items-center gap-2.5 bg-indigo-950/60 border border-indigo-500/40 rounded-xl px-3 py-1">
            <div>
              <span className="text-[9px] font-black uppercase text-indigo-300 block leading-none">SESI AKTIF</span>
              <span className="text-xs font-black text-white">{globalActiveJamSummary.jamKeLabel} ({globalActiveJamSummary.timeRangeLabel})</span>
            </div>
            <span className="text-slate-700">|</span>
            <div>
              <span className="text-[9px] font-black uppercase text-amber-300 block leading-none">DURASI</span>
              <span className="text-xs font-black text-amber-200">{globalActiveJamSummary.durationLabel}</span>
            </div>
            <span className="text-slate-700">|</span>
            <div className="bg-slate-950/90 border border-emerald-500/40 rounded-lg px-2 py-0.5 text-center">
              <span className="text-[8px] font-black uppercase text-emerald-300 block leading-none">HITUNG MUNDUR</span>
              <span className="font-mono text-sm font-black text-emerald-400">
                {formatCountdownHMS(globalActiveJamSummary.countdownSeconds)}
              </span>
            </div>
          </div>
        </div>

        {/* Simulation, Break Info & Action Controls */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Break Schedule Badge */}
          {breakConfig && (
            <div className="hidden 2xl:flex items-center gap-1.5 bg-amber-500/15 border border-amber-500/30 text-amber-300 px-2.5 py-1 rounded-xl text-[10px] font-black">
              <Coffee size={12} />
              <span>Istirahat {effectiveDisplayDay}: {breakConfig.displayDot} WIB</span>
            </div>
          )}

          {/* Mode Simulation Selector */}
          <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-0.5 gap-0.5">
            <button
              type="button"
              onClick={() => setSimMode('live')}
              className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer flex items-center gap-1 ${
                simMode === 'live'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
              title="Waktu Real-Time WIB"
            >
              <Clock size={11} />
              <span>Live WIB</span>
            </button>

            <button
              type="button"
              onClick={() => activatePreset('kbm')}
              className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer flex items-center gap-1 ${
                simMode === 'kbm'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
              title="Simulasi Jam KBM Aktif"
            >
              <Play size={11} />
              <span>KBM</span>
            </button>

            <button
              type="button"
              onClick={() => activatePreset('break_full')}
              className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer flex items-center gap-1 ${
                simMode === 'break_full'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
              title="Simulasi Saat Jam Istirahat (Full Teks ISTIRAHAT)"
            >
              <Coffee size={11} />
              <span>Istirahat</span>
            </button>

            <button
              type="button"
              onClick={() => activatePreset('one_min_before_entry')}
              className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer flex items-center gap-1 ${
                simMode === 'one_min_before_entry'
                  ? 'bg-teal-500 text-slate-950'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
              title="Simulasi 1 Menit Sebelum Jam Masuk"
            >
              <Bell size={11} />
              <span>-1 Mnt Masuk</span>
            </button>

            <button
              type="button"
              onClick={() => activatePreset('kbm_ended')}
              className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer flex items-center gap-1 ${
                simMode === 'kbm_ended' || kbmEndInfo.shouldShowFullThankYouScreen
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
              title="Tampilan Full Screen Saat KBM Berakhir (Ucapan Terima Kasih & Do'a Guru)"
            >
              <Sparkles size={11} />
              <span>Selesai KBM</span>
            </button>
          </div>

          {/* Day selector */}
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
            className="bg-slate-800 border border-slate-700 text-white text-[11px] font-extrabold rounded-xl px-2.5 py-1.5 focus:outline-none focus:border-indigo-500 cursor-pointer"
            title="Pilih Hari Jadwal"
          >
            {['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'].map(d => (
              <option key={d} value={d}>{d === 'Jumat' ? "Jum'at" : d}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleCopyKioskLink}
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-xl text-[10px] font-extrabold transition-all cursor-pointer flex items-center gap-1"
            title="Salin Link Layar KIOSK"
          >
            {copiedLink ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
            <span className="hidden sm:inline">{copiedLink ? 'Tersalin' : 'Link'}</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-[10px] font-extrabold transition-all cursor-pointer flex items-center gap-1"
            title="Mode Layar Penuh (Fullscreen)"
          >
            {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            <span className="hidden sm:inline">{isFullscreen ? 'Exit' : 'Fullscreen'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
              }
              onClose();
            }}
            className="p-1.5 bg-rose-600/20 hover:bg-rose-600 border border-rose-500/40 text-rose-300 hover:text-white rounded-xl transition-all cursor-pointer"
            title={isStandalonePage ? 'Kembali ke Portal Utama' : 'Tutup Layar KIOSK'}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* FULL SCREEN "ISTIRAHAT" MODE (Active during break until 1 min before entry) */}
      {/* ===================================================================== */}
      {breakState.isFullIstirahatScreen && breakConfig ? (
        <div className="flex-1 flex flex-col items-center justify-center relative overflow-hidden p-6 bg-gradient-to-br from-slate-950 via-amber-950/40 to-slate-950">
          <div className="absolute w-[550px] h-[550px] rounded-full bg-amber-500/10 blur-3xl pointer-events-none animate-pulse" />
          <div className="relative z-10 max-w-5xl w-full text-center space-y-6">
            <div className="inline-flex flex-wrap items-center justify-center gap-4 px-6 py-2.5 rounded-2xl bg-slate-900/90 border border-amber-500/40 shadow-2xl">
              <div className="flex items-center gap-2 text-amber-300 font-black text-base sm:text-xl uppercase tracking-wider">
                <Calendar size={20} className="text-amber-400" />
                <span>HARI {effectiveDisplayDay.toUpperCase()}, {formattedFullDate.toUpperCase()}</span>
              </div>
              <span className="text-slate-600">|</span>
              <div className="flex items-center gap-2 font-mono text-lg sm:text-2xl font-black text-white">
                <Clock size={20} className="text-emerald-400 animate-pulse" />
                <span>{formattedClockWIB}</span>
              </div>
            </div>

            {/* FULL GIANT TEXT: "ISTIRAHAT" */}
            <div className="py-8 px-6 rounded-3xl bg-slate-900/70 border-2 border-amber-500/50 shadow-[0_0_80px_rgba(245,158,11,0.2)] space-y-5">
              <div className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs sm:text-sm font-black uppercase tracking-widest">
                <Coffee size={16} />
                <span>WAKTU ISTIRAHAT SEKOLAH ({breakConfig.dayGroup.toUpperCase()}: {breakConfig.displayDot} WIB)</span>
              </div>

              <h2 className="text-6xl sm:text-8xl md:text-9xl font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-amber-400 to-orange-300 drop-shadow-[0_10px_25px_rgba(245,158,11,0.35)]">
                ISTIRAHAT
              </h2>

              <p className="text-sm sm:text-base text-amber-100/90 font-bold max-w-2xl mx-auto">
                Seluruh kegiatan belajar mengajar sedang jeda istirahat ({breakConfig.durationMinutes} Menit).
                Layar otomatis kembali ke tampilan utama KIOSK <strong className="text-amber-300 underline">1 menit sebelum jam masuk</strong> ({breakConfig.endStr} WIB).
              </p>

              <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl mx-auto">
                <div className="bg-slate-950/90 border border-amber-500/40 rounded-2xl p-3.5">
                  <div className="text-[10px] font-black uppercase tracking-wider text-amber-400">
                    Hitung Mundur Sisa Waktu Istirahat
                  </div>
                  <div className="font-mono text-3xl sm:text-4xl font-black text-white mt-1">
                    {formatCountdownHMS(breakState.remainingBreakSeconds)}
                  </div>
                  <div className="text-[10px] text-slate-400 font-semibold mt-0.5">
                    Jam Masuk Kembali: Pukul {breakConfig.endStr} WIB
                  </div>
                </div>

                <div className="bg-slate-950/90 border border-teal-500/40 rounded-2xl p-3.5">
                  <div className="text-[10px] font-black uppercase tracking-wider text-teal-300">
                    Kembali ke Layar Utama KIOSK Dalam
                  </div>
                  <div className="font-mono text-3xl sm:text-4xl font-black text-teal-400 mt-1">
                    {formatCountdownHMS(breakState.secondsUntilReturnToMain)}
                  </div>
                  <div className="text-[10px] text-slate-400 font-semibold mt-0.5">
                    Otomatis kembali 1 menit sebelum pukul {breakConfig.endStr} WIB
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-left">
              {BREAK_SCHEDULE_SUMMARY.map((item) => (
                <div
                  key={item.days}
                  className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3 flex items-center justify-between"
                >
                  <div>
                    <div className="text-[10px] font-black uppercase tracking-wider text-amber-400">{item.days}</div>
                    <div className="text-xs sm:text-sm font-black text-white mt-0.5">{item.time} WIB</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-extrabold">
                    {item.duration}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : kbmEndInfo.shouldShowFullThankYouScreen ? (
        /* ===================================================================== */
        /* FULL SCREEN KBM BERAKHIR: UCAPAN TERIMA KASIH & DO'A UNTUK GURU       */
        /* SEKOLAH INSPIRATIF SMP MA'ARIF NU PANDAAN                             */
        /* ===================================================================== */
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center relative overflow-hidden p-6 sm:p-10 bg-gradient-to-br from-slate-950 via-emerald-950/45 to-indigo-950/50">
          {/* Ambient Decorative Glows */}
          <div className="absolute -top-24 -left-24 w-[500px] h-[500px] rounded-full bg-emerald-500/10 blur-3xl pointer-events-none animate-pulse" />
          <div className="absolute -bottom-24 -right-24 w-[500px] h-[500px] rounded-full bg-indigo-500/10 blur-3xl pointer-events-none" />

          <div className="relative z-10 max-w-6xl w-full text-center space-y-5">
            {/* Top Day, Date & Live WIB Clock Pill */}
            <div className="inline-flex flex-wrap items-center justify-center gap-4 px-6 py-2.5 rounded-2xl bg-slate-900/90 border border-emerald-500/40 shadow-2xl">
              <div className="flex items-center gap-2 text-emerald-300 font-black text-sm sm:text-lg uppercase tracking-wider">
                <Calendar size={19} className="text-emerald-400" />
                <span>HARI {effectiveDisplayDay.toUpperCase()}, {formattedFullDate.toUpperCase()}</span>
              </div>
              <span className="text-slate-600">|</span>
              <div className="flex items-center gap-2 font-mono text-base sm:text-xl font-black text-white">
                <Clock size={19} className="text-emerald-400 animate-pulse" />
                <span>{formattedClockWIB}</span>
              </div>
              <span className="text-slate-600">|</span>
              <span className="px-3 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-black uppercase tracking-wider">
                KBM Berakhir ({kbmEndInfo.latestEndTimeStr})
              </span>
            </div>

            {/* MAIN FULL SCREEN APPRECIATION & DO'A CARD */}
            <div className="py-7 sm:py-9 px-6 sm:px-10 rounded-3xl bg-slate-900/80 border-2 border-emerald-500/50 shadow-[0_0_90px_rgba(16,185,129,0.2)] space-y-5">
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs sm:text-sm font-black uppercase tracking-widest">
                <Sparkles size={16} className="text-amber-300 animate-pulse" />
                <span>SELURUH RANGKAIAN KBM HARI INI TELAH SELESAI DENGAN LANCAR</span>
              </div>

              <div className="space-y-2">
                <h2 className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-emerald-200 via-white to-amber-200 leading-tight uppercase">
                  TERIMA KASIH BAPAK &amp; IBU GURU
                </h2>
                <h3 className="text-xl sm:text-3xl lg:text-4xl font-black tracking-wide text-amber-300 uppercase drop-shadow">
                  SEKOLAH INSPIRATIF SMP MA&apos;ARIF NU PANDAAN
                </h3>
              </div>

              {/* Appreciation Message */}
              <p className="text-sm sm:text-base lg:text-lg text-slate-200 font-bold max-w-4xl mx-auto leading-relaxed">
                Terima kasih yang sebesar-besarnya atas dedikasi, keikhlasan, kesabaran, dan ketulusan Bapak &amp; Ibu Guru dalam mendidik, membimbing, serta menginspirasi siswa-siswi <strong className="text-emerald-300">Sekolah Inspiratif SMP Ma&apos;arif NU Pandaan</strong> pada hari ini.
              </p>

              {/* Dedicated Do'a Box */}
              <div className="bg-slate-950/90 border border-emerald-500/40 rounded-2xl p-5 sm:p-6 max-w-4xl mx-auto space-y-3 shadow-inner">
                <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 text-xs font-black uppercase tracking-widest">
                  <span>🤲 DO&apos;A UNTUK GURU SEKOLAH INSPIRATIF SMP MA&apos;ARIF NU PANDAAN</span>
                </div>

                <p className="text-sm sm:text-base lg:text-lg font-extrabold text-emerald-100 leading-relaxed italic">
                  &ldquo;Ya Allah, limpahkanlah keberkahan, kesehatan, keselamatan, dan kemuliaan kepada seluruh Bapak &amp; Ibu Guru Sekolah Inspiratif SMP Ma&apos;arif NU Pandaan beserta keluarga. Catatlah setiap langkah pengabdian, tetes keringat, dan setiap huruf ilmu yang diajarkan hari ini sebagai amal jariyah yang pahalanya terus mengalir tiada terputus. Jadikanlah ilmu yang diberikan sebagai ilmu yang bermanfaat, membawa keberkahan di dunia hingga akhirat. Aamiin Ya Rabbal &lsquo;Alamiin.&rdquo;
                </p>

                <div className="pt-1 text-xs sm:text-sm font-black text-amber-300 tracking-wide uppercase">
                  Jazakumullahu Khairan Katsiran • Barakallahu Fiikum wa Fii &lsquo;Ilmikum
                </div>
              </div>

              {/* Quick Toggle to view schedule table if needed */}
              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setOverrideEndedScreen(true)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-extrabold transition-all cursor-pointer flex items-center gap-2"
                >
                  <Layers size={14} className="text-indigo-400" />
                  <span>Lihat Tabel Jadwal Kelas (7, 8, 9)</span>
                </button>
                <button
                  type="button"
                  onClick={() => activatePreset('kbm')}
                  className="px-4 py-2 rounded-xl bg-indigo-600/30 hover:bg-indigo-600/50 border border-indigo-400/40 text-indigo-200 text-xs font-extrabold transition-all cursor-pointer flex items-center gap-2"
                >
                  <Play size={14} />
                  <span>Simulasikan Saat Jam KBM Aktif</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ===================================================================== */
        /* MAIN KIOSK 1-SCREEN ZERO-SCROLL VIEW:                                 */
        /* Kelas 7, Kelas 8, Kelas 9                                             */
        /* ===================================================================== */
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden px-3 py-2 gap-2">
          {/* 1-Minute Before Entry Alert Strip (when automatically returned from ISTIRAHAT screen) */}
          {breakState.isOneMinuteBeforeEntry && breakConfig && (
            <div className="bg-gradient-to-r from-teal-900/90 via-emerald-900/90 to-teal-900/90 border border-teal-400 rounded-xl px-4 py-1.5 flex items-center justify-between gap-3 shadow-md animate-pulse shrink-0">
              <div className="flex items-center gap-2.5">
                <Bell size={16} className="text-teal-300 shrink-0" />
                <span className="text-xs font-black text-white">
                  PERSIAPAN MASUK KELAS (1 MENIT SEBELUM JAM MASUK {breakConfig.endStr} WIB) — Layar otomatis kembali dari mode Istirahat.
                </span>
              </div>
              <div className="font-mono text-sm font-black text-teal-200 bg-slate-950/80 px-2.5 py-0.5 rounded-lg border border-teal-400/40 shrink-0">
                Masuk Dalam: {formatCountdownHMS(breakState.remainingBreakSeconds)}
              </div>
            </div>
          )}

          {/* 3 DEDICATED GRADE ROWS: BARIS 1 (KELAS 7), BARIS 2 (KELAS 8), BARIS 3 (KELAS 9) */}
          <div className="flex-1 min-h-0 grid grid-rows-3 gap-2 overflow-hidden">
            {gradeRows.map((row) => (
              <div
                key={row.rowLabel}
                className={`min-h-0 h-full rounded-2xl border ${row.rowAccent} p-2 flex items-stretch gap-2 overflow-hidden`}
              >
                {/* Left Vertical Row Header: Kelas 7 / Kelas 8 / Kelas 9 */}
                <div
                  className={`w-24 sm:w-28 shrink-0 rounded-xl bg-gradient-to-b ${row.badgeColor} border p-2 flex flex-col items-center justify-center text-center shadow-md`}
                >
                  <span className="text-sm sm:text-base font-black tracking-tight leading-tight">
                    {row.shortLabel}
                  </span>
                  <span className="mt-1.5 px-2 py-0.5 rounded-full bg-slate-950/40 text-[9px] font-extrabold">
                    {row.cards.filter(c => c.activeSession).length}/{row.cards.length} Aktif
                  </span>
                </div>

                {/* Horizontal Equal-Width Class Cards for this Grade Row (No Scroll) */}
                <div
                  className="flex-1 min-w-0 min-h-0 grid gap-2 h-full"
                  style={{
                    gridTemplateColumns: `repeat(${Math.max(1, row.cards.length)}, minmax(0, 1fr))`
                  }}
                >
                  {row.cards.map(({ className, activeSession, nextSession }) => {
                    const displaySession = activeSession || nextSession;
                    const isLiveActive = Boolean(activeSession);

                    return (
                      <div
                        key={className}
                        className={`h-full min-h-0 min-w-0 rounded-xl border p-2 flex flex-col justify-between relative overflow-hidden transition-all ${
                          isLiveActive
                            ? 'bg-slate-900/95 border-indigo-500/60 shadow-sm'
                            : breakState.isOneMinuteBeforeEntry && nextSession
                            ? 'bg-slate-900/95 border-teal-500/60'
                            : 'bg-slate-900/70 border-slate-800'
                        }`}
                      >
                        {/* Top: Kelas & Jam Ke- */}
                        <div className="flex items-center justify-between gap-1 border-b border-slate-800/90 pb-1 shrink-0">
                          <span className={`px-2 py-0.5 rounded-lg font-black text-xs sm:text-sm tracking-tight ${
                            isLiveActive
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-800 text-slate-200'
                          }`}>
                            {className}
                          </span>

                          {displaySession ? (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-black truncate ${
                              isLiveActive
                                ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                                : 'bg-amber-500/20 border border-amber-400/40 text-amber-300'
                            }`}>
                              Jam Ke-{displaySession.jamKe}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-slate-800/70 text-slate-500 text-[9px] font-bold">
                              Selesai
                            </span>
                          )}
                        </div>

                        {/* Middle: Mata Pelajaran, Guru Pengajar (UPPER & Besar), & Jam Mengajar (Rata Tengah) */}
                        {displaySession ? (
                          <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center py-1 px-1 space-y-1 overflow-hidden">
                            <div
                              className="w-full font-black text-xs sm:text-sm text-white leading-tight line-clamp-1 text-center"
                              title={displaySession.subject}
                            >
                              {displaySession.subject}
                            </div>

                            <div
                              className="w-full font-black text-xs sm:text-sm xl:text-[15px] text-indigo-200 uppercase tracking-tight leading-tight line-clamp-2 text-center"
                              title={displaySession.teacherName?.toUpperCase()}
                            >
                              {displaySession.teacherName?.toUpperCase()}
                            </div>

                            <div className="w-full text-[10px] sm:text-[11px] font-bold text-slate-300 flex items-center justify-center gap-1 text-center truncate">
                              <Clock size={10} className="text-emerald-400 shrink-0" />
                              <span>{displaySession.startStr} - {displaySession.endStr} WIB</span>
                            </div>
                          </div>
                        ) : (
                          <div className="flex-1 min-h-0 flex items-center justify-center text-center text-[10px] text-slate-500 font-bold">
                            Tidak ada KBM aktif
                          </div>
                        )}

                        {/* Bottom: Durasi Jam Mengajar & Hitung Mundur Jam Mengajar */}
                        {displaySession ? (
                          <div className="pt-1 border-t border-slate-800/90 shrink-0 space-y-1">
                            <div className="flex items-center justify-between gap-1 text-[10px]">
                              <div className="truncate">
                                <span className="text-[8px] font-black uppercase text-slate-400 block leading-none">
                                  DURASI
                                </span>
                                <span className="font-extrabold text-amber-300 text-[10px] sm:text-[11px]">
                                  {displaySession.durationMinutes}m ({displaySession.alokasiWaktu || '2 JP'})
                                </span>
                              </div>

                              <div className="text-right shrink-0">
                                <span className="text-[8px] font-black uppercase text-slate-400 block leading-none">
                                  {isLiveActive ? 'MUNDUR' : 'MULAI'}
                                </span>
                                <span className={`font-mono font-black text-[11px] sm:text-xs ${
                                  isLiveActive ? 'text-emerald-400' : 'text-teal-300'
                                }`}>
                                  {isLiveActive
                                    ? formatCountdownHMS(displaySession.remainingSeconds)
                                    : formatCountdownHMS(Math.max(0, displaySession.startSec - effectiveSecondsOfDay))}
                                </span>
                              </div>
                            </div>

                            {/* Thin Progress Bar */}
                            <div className="w-full h-1 bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${
                                  isLiveActive
                                    ? 'bg-gradient-to-r from-indigo-500 to-emerald-400'
                                    : 'bg-amber-500/40'
                                }`}
                                style={{ width: `${isLiveActive ? displaySession.progressPercent : 100}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="pt-1 border-t border-slate-800/50 text-[9px] text-slate-600 font-bold text-center shrink-0">
                            -
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* COMPACT BOTTOM FOOTER: JADWAL JAM ISTIRAHAT RESMI */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
            <div className="flex items-center gap-2 font-black text-amber-300">
              <Coffee size={13} />
              <span>JADWAL JAM ISTIRAHAT (WIB):</span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {BREAK_SCHEDULE_SUMMARY.map(b => (
                <span key={b.days} className="text-slate-300 font-bold">
                  <strong className="text-amber-300">{b.days}:</strong> <span className="font-mono text-white">{b.time}</span> ({b.duration})
                </span>
              ))}
            </div>
            <div className="text-[10px] text-slate-400 font-semibold hidden xl:block">
              Saat istirahat tampilan Full <strong className="text-amber-300">&quot;ISTIRAHAT&quot;</strong> & kembali otomatis 1 menit sebelum jam masuk.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
