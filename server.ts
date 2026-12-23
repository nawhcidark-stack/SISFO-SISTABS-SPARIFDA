import dotenv from "dotenv";
dotenv.config();

import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import multer from "multer";
import compression from "compression";

// Local storage files aren't strictly required, we can manage clean in-memory state that behaves like a database,
// allowing instant and reliable reads/writes without FS permission locks.
import { GoogleGenAI, Type } from "@google/genai";
import Tesseract from "tesseract.js";
import { parseIndonesianOfficialLetterText } from "./src/utils/letterScannerHelper";
import { Student, SppBill, SavingsTransaction, RealtimeNotification, MidtransConfig, MidtransTransactionRecord, AttendanceLog, HomeroomTeacher, SubjectTeacher, TeacherAssignment, TeachingJournal, TreasurerTransaction, StudentDevelopmentLog, StudentInfractionLog, StudentCounselingLog, ClassAnnouncement, ClassMeetingLog, MerdekaAssessment, TeacherSalary, SalaryConfig, MiscBill, ClassSchedule, SpmbConfig, SpmbCandidate, SpmbSession, SpmbUniformItem, VoidedPaymentRecord, CurriculumSubject, CurriculumTpDescription, SharedLearningObjective, CorrespondenceRecord, KoperasiProduct, KoperasiSaleItem, KoperasiSaleTransaction, KoperasiRestockRecord } from "./src/types";
import { generateSeedSharedTps } from "./src/server/seedSharedTps";
import { isSameSubject, isSameSemester, isSameAcademicYear, toMasterSubjectName } from "./src/utils/subjectMatcher";
import { AUTHORITATIVE_SAVINGS_MAP } from "./src/savings_map";
import { loadMysqlConfig, getSanitizedConfig, saveMysqlConfig, syncDataToMysql, pullDataFromMysql, saveConfigToMysql, saveConfigsBatchToMysql, seedMissingConfigsToMysql, getConfigFromMysql, getAllConfigsFromMysql, triggerDebouncedMysqlSync, ensureAllMysqlTablesExist, testMysqlConnection, connectWithHostingerFailover, isMysqlHourlyLimitCooldownActive, directSaveEntityToMysql, directDeleteEntityFromMysql, directSaveEntitiesBatchToMysql, directDeleteEntitiesBatchFromMysql, directClearTableInMysql, findSpmbCandidateInMysql, getAllCurriculumSubjectsFromMysql, getAllCurriculumTpFromMysql, getSharedPool, getAllGuestBooksFromMysql, saveGuestBookToMysql, deleteGuestBookFromMysql, getAllExtracurricularMasterFromMysql, saveExtracurricularMasterItemToMysql, replaceExtracurricularMasterListInMysql, deleteExtracurricularMasterFromMysql, getExtracurricularGradesFromMysql, saveExtracurricularGradesBatchToMysql, getAllInfractionRulesFromMysql, saveInfractionRulesBatchToMysql, sortInfractionRulesNaturally, getAllStudentInfractionLogsFromMysql, saveStudentInfractionLogsBatchToMysql, getAllCorrespondenceLogsFromMysql, saveCorrespondenceLogToMysql, deleteCorrespondenceLogFromMysql, getOnlineExamPacketsFromMysql, getOnlineExamSchedulesFromMysql, getOnlineExamSubmissionsFromMysql, restoreSupplementalTablesToMysql } from "./src/server/mysqlService";
import {
  enqueuePendingMysqlWrite,
  flushPendingMysqlQueue,
  getPendingQueueSummary,
  getLastFailoverEvent,
  computeDatabaseWatermark,
  evaluateAndUpdateWatermark,
  acknowledgeMigrationDrift,
  getActiveDriftAlert,
  loadStoredWatermark,
  recordIntentionalStudentDeletion,
  discoverDiskBackups,
  persistBackupSnapshotToDisk,
  removeDiskBackupFile,
  readDiskBackupFileById,
  getTodayWibDateKey,
  mergeArrayCollection,
  shouldUpgradeBill,
  shouldUpgradeNewerTimestamp,
  SmartMergeReport,
} from "./src/server/resilienceService";
import { createMysqlRouter } from "./src/server/routes/mysqlRoutes";
import { createSpmbRouter, generateAuthenticDocumentSvg } from "./src/server/routes/spmbRoutes";
import { createMidtransRouter, formatMidtransPaymentMethod, resolveNetSavingsDepositAmount } from "./src/server/routes/midtransRoutes";
import { createOnlineExamRouter } from "./src/server/routes/onlineExamRoutes";


// Setup serverport
const PORT = 3000;
// Load saved MySQL database configuration
loadMysqlConfig();

// Initialize dynamic in-memory store
const students: Student[] = [];

// Ensure all student passwords default to NIS during in-memory initialization
students.forEach(s => {
  if (!s.password) {
    s.password = s.nis.toString().trim();
  }
});

const sppBills: SppBill[] = [];
const miscBills: MiscBill[] = [];
const treasurerTransactions: TreasurerTransaction[] = [];
const savingsTransactions: SavingsTransaction[] = [];
const midtransTransactions: MidtransTransactionRecord[] = [];
const voidedPayments: VoidedPaymentRecord[] = [];
const notifications: RealtimeNotification[] = [
  {
    id: "notif-init-1",
    title: "Selamat Datang!",
    message: "Sistem Pembayaran SPP & Tabungan SMP Maarif NU Pandaan berhasil diaktifkan.",
    type: "info",
    createdAt: new Date().toISOString()
  }
];

const attendanceLogs: AttendanceLog[] = [];

export const AUTHORITATIVE_HOMEROOM_MAP: Record<string, { subject: string; subjectId: string }> = {
  "wali7a": { subject: "Ilmu Pengetahuan Alam (IPA)", subjectId: "mapel-ipa" },
  "wali7b": { subject: "Ilmu Pengetahuan Sosial (IPS)", subjectId: "mapel-ips" },
  "wali7c": { subject: "Bahasa Indonesia", subjectId: "mapel-bindo" },
  "wali7d": { subject: "Ilmu Pengetahuan Sosial (IPS)", subjectId: "mapel-ips" },
  "wali7e": { subject: "Pendidikan Pancasila", subjectId: "mapel-ppkn" },
  "wali7f": { subject: "Ilmu Pengetahuan Alam (IPA)", subjectId: "mapel-ipa" },
  "wali7g": { subject: "Matematika", subjectId: "mapel-mtk" },
  "wali8a": { subject: "Ilmu Pengetahuan Alam (IPA)", subjectId: "mapel-ipa" },
  "wali8b": { subject: "Bahasa Indonesia", subjectId: "mapel-bindo" },
  "wali8c": { subject: "Seni Budaya", subjectId: "mapel-seni" },
  "wali8d": { subject: "Seni Budaya", subjectId: "mapel-seni" },
  "wali8e": { subject: "Pendidikan Agama Islam", subjectId: "mapel-pai" },
  "wali8f": { subject: "Bahasa Inggris", subjectId: "mapel-bing" },
  "wali9a": { subject: "Ilmu Pengetahuan Sosial (IPS)", subjectId: "mapel-ips" },
  "wali9b": { subject: "Ilmu Pengetahuan Alam (IPA)", subjectId: "mapel-ipa" },
  "wali9c": { subject: "Bahasa Indonesia", subjectId: "mapel-bindo" },
  "wali9d": { subject: "Pendidikan Agama Islam", subjectId: "mapel-pai" },
  "wali9e": { subject: "Bahasa Indonesia", subjectId: "mapel-bindo" },
  "wali9f": { subject: "Bahasa Inggris", subjectId: "mapel-bing" },
  "wali9g": { subject: "Pendidikan Jasmani, Olahraga, dan Kesehatan", subjectId: "mapel-pjok" }
};

const homeroomTeachers: HomeroomTeacher[] = [
  { id: "ht-1", username: "wali7a", name: "Faizza Amaliah Putri, S.Pd.", className: "7-A", password: "wali123", subject: "Ilmu Pengetahuan Alam (IPA)", subjectId: "mapel-ipa", subjects: ["Ilmu Pengetahuan Alam (IPA)"] },
  { id: "ht-2", username: "wali7b", name: "Naning Agustiningsih., S Pd.", className: "7-B", password: "wali123", subject: "Ilmu Pengetahuan Sosial (IPS)", subjectId: "mapel-ips", subjects: ["Ilmu Pengetahuan Sosial (IPS)"] },
  { id: "ht-1784121108409-0-2ohs", username: "wali7c", name: "Lutfiatus Sholicha, S.Pd.", className: "7-C", password: "wali123", subject: "Bahasa Indonesia", subjectId: "mapel-bindo", subjects: ["Bahasa Indonesia"] },
  { id: "ht-1784121108409-1-v46w", username: "wali7d", name: "Andy Ashari, S Pd.", className: "7-D", password: "wali123", subject: "Ilmu Pengetahuan Sosial (IPS)", subjectId: "mapel-ips", subjects: ["Ilmu Pengetahuan Sosial (IPS)"] },
  { id: "ht-1784121108409-2-hcla", username: "wali7e", name: "Ahmad Muqaffialaq, S.Sos", className: "7-E", password: "wali123", subject: "Pendidikan Pancasila", subjectId: "mapel-ppkn", subjects: ["Pendidikan Pancasila"] },
  { id: "ht-1784121108409-3-uw2k", username: "wali7f", name: "H. Akhmadun , S Si", className: "7-F", password: "wali123", subject: "Ilmu Pengetahuan Alam (IPA)", subjectId: "mapel-ipa", subjects: ["Ilmu Pengetahuan Alam (IPA)"] },
  { id: "ht-1784121108409-4-zuxq", username: "wali7g", name: "H. Khomsin, S Pd.", className: "7-G", password: "wali123", subject: "Matematika", subjectId: "mapel-mtk", subjects: ["Matematika"] },
  { id: "ht-3", username: "wali8a", name: "Savira Mahdia, S.Pd.", className: "8-A", password: "wali123", subject: "Ilmu Pengetahuan Alam (IPA)", subjectId: "mapel-ipa", subjects: ["Ilmu Pengetahuan Alam (IPA)"] },
  { id: "ht-1781957135755-0-rxrv", username: "wali8b", name: "Hj. Rumzatul Wathoniyah, S.Pd.", className: "8-B", password: "wali123", subject: "Bahasa Indonesia", subjectId: "mapel-bindo", subjects: ["Bahasa Indonesia"] },
  { id: "ht-1781755701028", username: "wali8c", name: "Wahyuning Kurnia Rizki, S.Pd.", className: "8-C", password: "wali123", subject: "Seni Budaya", subjectId: "mapel-seni", subjects: ["Seni Budaya"] },
  { id: "ht-1781951425666", username: "wali8d", name: "Hamidah Rohmaningsih, S.Pd.", className: "8-D", password: "wali123", subject: "Seni Budaya", subjectId: "mapel-seni", subjects: ["Seni Budaya"] },
  { id: "ht-1781957135755-1-2qh9", username: "wali8e", name: "Mochammad Samak, S.Pd", className: "8-E", password: "wali123", subject: "Pendidikan Agama Islam", subjectId: "mapel-pai", subjects: ["Pendidikan Agama Islam"] },
  { id: "ht-1781957135755-2-2dpr", username: "wali8f", name: "Zainul Arifin, S.Pd.", className: "8-F", password: "wali123", subject: "Bahasa Inggris", subjectId: "mapel-bing", subjects: ["Bahasa Inggris"] },
  { id: "ht-1781957135755-3-uzyp", username: "wali9a", name: "Rifdatur Rochimah, S.Pd", className: "9-A", password: "wali123", subject: "Ilmu Pengetahuan Sosial (IPS)", subjectId: "mapel-ips", subjects: ["Ilmu Pengetahuan Sosial (IPS)"] },
  { id: "ht-1781930323241", username: "wali9b", name: "Okta Defa Yulkhamidah, S.Pd.", className: "9-B", password: "wali123", subject: "Ilmu Pengetahuan Alam (IPA)", subjectId: "mapel-ipa", subjects: ["Ilmu Pengetahuan Alam (IPA)"] },
  { id: "ht-4", username: "wali9c", name: "Dra. Rokhiyah", className: "9-C", password: "wali123", subject: "Bahasa Indonesia", subjectId: "mapel-bindo", subjects: ["Bahasa Indonesia"] },
  { id: "ht-1781957135755-4-qumv", username: "wali9d", name: "H. Imron Hamzah, SHI", className: "9-D", password: "wali123", subject: "Pendidikan Agama Islam", subjectId: "mapel-pai", subjects: ["Pendidikan Agama Islam"] },
  { id: "ht-1781957135755-5-k7d5", username: "wali9e", name: "Dany Rahmat Tamami, S.Pd.", className: "9-E", password: "wali123", subject: "Bahasa Indonesia", subjectId: "mapel-bindo", subjects: ["Bahasa Indonesia"] },
  { id: "ht-1781957135755-6-in1k", username: "wali9f", name: "H. Sukandar, S Pd.", className: "9-F", password: "wali123", subject: "Bahasa Inggris", subjectId: "mapel-bing", subjects: ["Bahasa Inggris"] },
  { id: "ht-1781957135755-7-8hjw", username: "wali9g", name: "Mansur Suprianto, S.Pd", className: "9-G", password: "wali123", subject: "Pendidikan Jasmani, Olahraga, dan Kesehatan", subjectId: "mapel-pjok", subjects: ["Pendidikan Jasmani, Olahraga, dan Kesehatan"] }
];

export const DEFAULT_CURRICULUM_SUBJECTS: CurriculumSubject[] = [
  { id: 'mapel-pai', code: 'PAI', name: 'Pendidikan Agama Islam dan Budi Pekerti', category: 'Muatan Nasional', kktp: 75, tingkat: 'Semua Tingkat', orderNum: 1 },
  { id: 'mapel-ppkn', code: 'PPKN', name: 'Pendidikan Pancasila', category: 'Muatan Nasional', kktp: 75, tingkat: 'Semua Tingkat', orderNum: 2 },
  { id: 'mapel-bindo', code: 'BINDO', name: 'Bahasa Indonesia', category: 'Muatan Nasional', kktp: 75, tingkat: 'Semua Tingkat', orderNum: 3 },
  { id: 'mapel-mtk', code: 'MAT', name: 'Matematika', category: 'Muatan Nasional', kktp: 75, tingkat: 'Semua Tingkat', orderNum: 4 },
  { id: 'mapel-ipa', code: 'IPA', name: 'Ilmu Pengetahuan Alam (IPA)', category: 'Muatan Nasional', kktp: 75, tingkat: 'Semua Tingkat', orderNum: 5 },
  { id: 'mapel-ips', code: 'IPS', name: 'Ilmu Pengetahuan Sosial (IPS)', category: 'Muatan Nasional', kktp: 75, tingkat: 'Semua Tingkat', orderNum: 6 },
  { id: 'mapel-bing', code: 'BING', name: 'Bahasa Inggris', category: 'Muatan Nasional', kktp: 75, tingkat: 'Semua Tingkat', orderNum: 7 },
  { id: 'mapel-pjok', code: 'PJOK', name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan', category: 'Muatan Nasional', kktp: 75, tingkat: 'Semua Tingkat', orderNum: 8 },
  { id: 'mapel-infor', code: 'INFOR', name: 'Informatika', category: 'Muatan Nasional', kktp: 75, tingkat: 'Semua Tingkat', orderNum: 9 },
  { id: 'mapel-seni', code: 'SENI', name: 'Seni Budaya', category: 'Muatan Nasional', kktp: 75, tingkat: 'Semua Tingkat', orderNum: 10 },
  { id: 'mapel-bjawa', code: 'MULOK', name: 'Muatan Lokal: Bahasa Daerah', category: 'Muatan Lokal', kktp: 75, tingkat: 'Semua Tingkat', orderNum: 11 },
  { id: 'mapel-btq', code: 'BTQ', name: "Baca Tulis Al Qur'an", category: 'Muatan Lokal', kktp: 75, tingkat: 'Semua Tingkat', orderNum: 12 }
];

const curriculumSubjects: CurriculumSubject[] = [];
const curriculumTpDescriptions: CurriculumTpDescription[] = [];
const sharedLearningObjectives: SharedLearningObjective[] = [];

const DUMMY_SUBJECT_TEACHER_IDS = new Set([
  "st-1", "st-2", "st-3", "st-4", "st-5", "st-6", "st-7"
]);
const DUMMY_SUBJECT_TEACHER_USERNAMES = new Set([
  "guru_math", "guru_english", "guru_ipa", "guru_ips", "guru_indo", "guru_agama", "guru_pjok", "guru_seni", "guru_info"
]);
const DUMMY_SUBJECT_TEACHER_NAMES = new Set([
  "drs. heru setyawan, m.pd",
  "ibu lindawati, s.pd",
  "budi wijaya, s.si",
  "dra. siti rahma",
  "ahmad fauzan, s.s",
  "kh. m. syukron, s.pd.i",
  "eko prasetyo, s.pd",
  "dra. nurhayati",
  "agus setyono, s.kom"
]);

function isDummySubjectTeacher(st: any): boolean {
  if (!st) return false;
  const id = String(st.id || "").trim();
  const username = String(st.username || "").trim().toLowerCase();
  const name = String(st.name || "").trim().toLowerCase();
  return DUMMY_SUBJECT_TEACHER_IDS.has(id) ||
         DUMMY_SUBJECT_TEACHER_USERNAMES.has(username) ||
         DUMMY_SUBJECT_TEACHER_NAMES.has(name);
}

const subjectTeachers: SubjectTeacher[] = [];

const teacherSalaries: TeacherSalary[] = [];
let salaryConfig: SalaryConfig = {
  baseSalaryHomeroom: 1500000,
  baseSalarySubject: 1200000,
  homeroomAllowanceRate: 500000,
  journalRate: 50000,
  defaultTunjanganMasaKerja: 350000,
  defaultPotonganDanaSosial: 50000
};

const teachingJournals: TeachingJournal[] = [];

const studentDevelopmentLogs: StudentDevelopmentLog[] = [];

const studentInfractionLogs: StudentInfractionLog[] = [];

const studentCounselingLogs: StudentCounselingLog[] = [];

const infractionRules: any[] = [];

const classAnnouncements: ClassAnnouncement[] = [];

const classMeetingLogs: ClassMeetingLog[] = [];

import { INITIAL_SCHEDULES_CSV } from "./src/data/schedulesCsv";

function parseCsvSchedules(csvStr: string): ClassSchedule[] {
  const lines = csvStr.trim().split('\n');
  const result: ClassSchedule[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let c = 0; c < line.length; c++) {
      const char = line[c];
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if (char === ',' && !inQuotes) {
        cols.push(cur.trim());
        cur = '';
      } else {
        cur += char;
      }
    }
    cols.push(cur.trim());

    if (cols.length >= 8) {
      result.push({
        id: `sch-csv-${i}`,
        day: cols[0] as any,
        className: cols[1],
        subject: cols[2],
        teacherName: cols[3],
        teacherId: cols[4] || 'st-general',
        jamKe: cols[5],
        startTime: cols[6],
        endTime: cols[7],
        alokasiWaktu: cols[8] || '1 JP',
        academicYear: '2026/2027',
        semester: 'Ganjil'
      });
    }
  }
  return result;
}

export function deduplicateClassSchedules(list: ClassSchedule[]): ClassSchedule[] {
  if (!Array.isArray(list)) return [];
  const map = new Map<string, ClassSchedule>();
  for (const s of list) {
    if (!s || !s.day || !s.className || !s.jamKe) continue;
    const normDay = s.day.trim().toLowerCase();
    const normClass = s.className.trim().toUpperCase();
    const normJam = s.jamKe.trim().toLowerCase().replace(/\s+/g, "");
    const key = `${normDay}_${normClass}_${normJam}`;
    
    const existing = map.get(key);
    if (!existing) {
      map.set(key, s);
    } else {
      const existingIsCsv = existing.id && existing.id.startsWith("sch-csv");
      const currentIsCsv = s.id && s.id.startsWith("sch-csv");
      const existingDate = existing.createdAt ? new Date(existing.createdAt).getTime() : 0;
      const currentDate = s.createdAt ? new Date(s.createdAt).getTime() : 0;

      if (existingIsCsv && !currentIsCsv) {
        map.set(key, s);
      } else if (!existingIsCsv && currentIsCsv) {
        // keep existing
      } else if (currentDate > existingDate) {
        map.set(key, s);
      }
    }
  }
  return Array.from(map.values());
}

const merdekaAssessments: MerdekaAssessment[] = [];

const classSchedules: ClassSchedule[] = parseCsvSchedules(INITIAL_SCHEDULES_CSV);

const principalWorkPrograms: any[] = [
  {
    id: "pwp-1",
    title: "Peningkatan Kompetensi Digital Guru",
    description: "Pelatihan pemanfaatan AI-assisted grading dan e-learning Kurikulum Merdeka untuk menunjang KBM interaktif guru-guru SMP Ma'arif NU Pandaan.",
    targetDate: "2026-06-15",
    status: "active",
    syncWithStaff: true,
    createdAt: new Date().toISOString()
  },
  {
    id: "pwp-2",
    title: "Akreditasi Sekolah & Audit Sarpras",
    description: "Peninjauan berkas kesiapan akreditasi perpustakaan digital dan laboratorium komputer SMP Ma'arif NU Pandaan.",
    targetDate: "2026-08-10",
    status: "planned",
    syncWithStaff: true,
    createdAt: new Date().toISOString()
  },
  {
    id: "pwp-3",
    title: "Penyusunan Rapor Kegiatan Tengah Semester",
    description: "Verifikasi kelayakan Rapor Kurikulum Merdeka dan keselarasan asessment formatif ditiap jenjang kelas 7, 8, dan 9.",
    targetDate: "2026-05-30",
    status: "active",
    syncWithStaff: true,
    createdAt: new Date().toISOString()
  }
];

const teacherEvaluations: any[] = [];

const sarprasItems: any[] = [
  {
    id: "item-1",
    name: "Proyektor Epson EB-X400",
    code: "INV/EP/X400/01",
    category: "Elektronik / Multimedia",
    condition: "Baik",
    location: "Gudang Multimedia",
    totalQty: 5,
    availableQty: 3,
    price: 5200000,
    purchaseYear: "2024"
  },
  {
    id: "item-2",
    name: "Layar Projector Tripod 70 inch",
    code: "INV/SCR/L150/02",
    category: "Multimedia",
    condition: "Baik",
    location: "Lab Komputer 1",
    totalQty: 3,
    availableQty: 2,
    price: 1400000,
    purchaseYear: "2023"
  },
  {
    id: "item-3",
    name: "Laptop Acer Aspire 3 Intel Core i3",
    code: "INV/LP/AC/05",
    category: "Elektronik / Komputer",
    condition: "Baik",
    location: "Ruang BK",
    totalQty: 4,
    availableQty: 4,
    price: 7500000,
    purchaseYear: "2025"
  },
  {
    id: "item-4",
    name: "Wireless Microphone Shure SVX24",
    code: "INV/MIC/SH-300",
    category: "Audio / Elektronik",
    condition: "Rusak Ringan",
    location: "Lab Musik",
    totalQty: 2,
    availableQty: 2,
    price: 1950000,
    purchaseYear: "2024"
  },
  {
    id: "item-5",
    name: "Speaker Portable Polytron PTS-112",
    code: "INV/SPK/POL-10",
    category: "Audio / Elektronik",
    condition: "Baik",
    location: "Lab Bahasa",
    totalQty: 2,
    availableQty: 1,
    price: 2800000,
    purchaseYear: "2025"
  }
];

const sarprasProposals: any[] = [
  {
    id: "proposal-1",
    itemName: "Whiteboard Baru Magnetic (Kelas 7-B & 7-C)",
    qty: 2,
    estimatedPrice: 350000,
    totalPrice: 700000,
    proposedBy: "Waka Sarpras",
    date: "2026-05-24",
    reason: "Papan tulis kelas 7-B sudah buram dan tidak bisa dibersihkan",
    status: "approved",
    notes: "Disetujui. Silakan dikoordinasikan dengan Bendahara.",
    createdAt: new Date().toISOString()
  },
  {
    id: "proposal-2",
    itemName: "10 Unit Chromebook Lenovo Belajar",
    qty: 10,
    estimatedPrice: 3500000,
    totalPrice: 35000000,
    proposedBy: "Waka Sarpras",
    date: "2026-05-26",
    reason: "Kekurangan perangkat untuk pelaksanaan Asesmen Nasional (ANBK) Mandiri",
    status: "pending",
    notes: "",
    createdAt: new Date().toISOString()
  }
];

const sarprasLoans: any[] = [];

// Pre-populate SPP bills (Juli 2025 to Juni 2026)
const months = [
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
  "Januari", "Februari", "Maret", "April", "Mei", "Juni"
];

// Configuration of SPP rates per level (Class 7, 8, and 9)
let sppRates = {
  grade7: 150000,
  grade8: 155000,
  grade9: 160000
};

// Configuration of School Identity
let schoolIdentity = {
  name: "SMP MA'ARIF NU PANDAAN",
  subheading: "LP MA'ARIF NU CABANG PASURUAN",
  accreditation: "Terakreditasi A",
  address: "Jl. Dr. Sutomo No. 1, Pandaan, Pasuruan, Jawa Timur",
  phone: "(0343) 631234",
  principal: "H. Ahmad Fuad, S.Pd, M.PdI",
  principalSignature: "", // base64 string or image url of principal signature
  treasurer: "Bendahara Sekolah NU",
  logo: "", // base64 string or image url containing the school logo
  logo2: "", // base64 string or image url containing the second school logo
  letterhead: "", // base64 string or image url containing the school kop surat
  treasurerSignature: "", // base64 string or image url of treasurer signature
  schoolStamp: "", // base64 string or image url of school official stamp
  apkUrl: "",
  iosUrl: "",
  favicon: "",
  paymentCardTemplate: "",
  activeAcademicYear: "2026/2027",
  activeSemester: "Ganjil"
};

// WhatsApp API notification settings
let whatsappConfig = {
  token: "",          // API Token from Fonnte, Wablas, or other provider
  sender: "",         // Sender number (optional depending on API)
  provider: "Fonnte", // Fonnte, Wablas, Whacenter, or Custom/Lainnya
  baseUrl: "https://api.fonnte.com/send", // Default URL
  enabled: false,     // Toggle enable notification globally
  notifyOnBilling: true, // Auto send WA on new billing statement creation
  notifyOnPayment: true,  // Auto send WA when payment succeeds (online/offline)
  notifyOnSavings: true   // Auto send WA when deposit/withdrawal of savings succeeds
};

// Treasurer/Bendahara Credentials Config
let treasurerConfig: {
  password: string;
  dbLockPasswordHash?: string;
  categories?: Array<{ name: string; type: 'incoming' | 'outgoing' | 'both' }>;
  id?: string;
} = {
  password: "bendahara123",
  categories: [
    { name: 'Operasional', type: 'outgoing' },
    { name: 'Gaji Guru', type: 'outgoing' },
    { name: 'Pembangunan', type: 'outgoing' },
    { name: 'Ujian', type: 'outgoing' },
    { name: 'HUT RI 81 2026', type: 'both' },
    { name: 'JARIYAH', type: 'incoming' },
    { name: 'SPARIFDA MART', type: 'both' },
    { name: 'MPLS 2026', type: 'both' },
    { name: 'Lain-lain', type: 'outgoing' },
    { name: 'Mantenance Aplikasi', type: 'outgoing' },
    { name: 'Utama', type: 'both' }
  ]
};

// Kepala Sekolah Credentials Config
let principalConfig = {
  password: "kepala123"
};

// Waka Sarpras Credentials Config
let sarprasConfig = {
  password: "sarpras123"
};

// Guru BK Credentials & Infraction Config
let bkConfig: { password: string; grade7PointsEffectiveDate?: string } = {
  password: "bk123",
  grade7PointsEffectiveDate: ""
};

// Waka Kurikulum Credentials Config
let curriculumConfig = {
  password: "kurikulum123"
};

// Rapor Release Configuration (Kontrol Rilis Rapor ke Akun Siswa)
export interface ReportReleaseConfig {
  midtermReleased: boolean;
  midtermReleasedAt?: string;
  midtermReleasedBy?: string;
  midtermClasses?: string[]; // Jika kosong atau mencakup 'all', berlaku untuk semua kelas
  finalReleased: boolean;
  finalReleasedAt?: string;
  finalReleasedBy?: string;
  finalClasses?: string[];
  activeSemester?: string;
  activeAcademicYear?: string;
  explicitlyConfigured?: boolean;
  updatedAt?: string;
}

let reportReleaseConfig: ReportReleaseConfig = {
  midtermReleased: true,
  midtermReleasedAt: "2026-11-07T00:00:00.000Z",
  midtermReleasedBy: "Waka Kurikulum",
  midtermClasses: ["all"],
  finalReleased: true,
  finalReleasedAt: "2026-11-07T00:00:00.000Z",
  finalReleasedBy: "Waka Kurikulum",
  finalClasses: ["all"],
  activeSemester: "Ganjil",
  activeAcademicYear: "2026/2027",
  explicitlyConfigured: true
};

// Helper: Pastikan status rilis rapor tetap permanen dan tidak pernah ter-reset oleh seed default lama
function applyAuthoritativeReportReleaseConfig(rawCfg: any): boolean {
  if (!rawCfg || typeof rawCfg !== "object") return false;
  const isLegacyUnconfiguredDefault =
    !rawCfg.explicitlyConfigured &&
    !rawCfg.midtermReleased &&
    !rawCfg.finalReleased &&
    !rawCfg.midtermReleasedAt &&
    !rawCfg.finalReleasedAt;

  if (isLegacyUnconfiguredDefault) {
    reportReleaseConfig.midtermReleased = true;
    reportReleaseConfig.midtermReleasedAt = reportReleaseConfig.midtermReleasedAt || "2026-11-07T00:00:00.000Z";
    reportReleaseConfig.midtermReleasedBy = reportReleaseConfig.midtermReleasedBy || "Waka Kurikulum";
    reportReleaseConfig.midtermClasses = ["all"];
    reportReleaseConfig.finalReleased = true;
    reportReleaseConfig.finalReleasedAt = reportReleaseConfig.finalReleasedAt || "2026-11-07T00:00:00.000Z";
    reportReleaseConfig.finalReleasedBy = reportReleaseConfig.finalReleasedBy || "Waka Kurikulum";
    reportReleaseConfig.finalClasses = ["all"];
    reportReleaseConfig.activeSemester = rawCfg.activeSemester || reportReleaseConfig.activeSemester || "Ganjil";
    reportReleaseConfig.activeAcademicYear = rawCfg.activeAcademicYear || reportReleaseConfig.activeAcademicYear || "2026/2027";
    reportReleaseConfig.explicitlyConfigured = true;
    return true; // Perlu disimpan kembali ke MySQL agar seed default lama diperbarui permanen
  }

  Object.assign(reportReleaseConfig, {
    ...rawCfg,
    midtermReleased: Boolean(rawCfg.midtermReleased),
    finalReleased: Boolean(rawCfg.finalReleased),
    midtermClasses: Array.isArray(rawCfg.midtermClasses) && rawCfg.midtermClasses.length > 0 ? rawCfg.midtermClasses : ["all"],
    finalClasses: Array.isArray(rawCfg.finalClasses) && rawCfg.finalClasses.length > 0 ? rawCfg.finalClasses : ["all"],
    activeSemester: rawCfg.activeSemester || reportReleaseConfig.activeSemester || "Ganjil",
    activeAcademicYear: rawCfg.activeAcademicYear || reportReleaseConfig.activeAcademicYear || "2026/2027",
    explicitlyConfigured: true
  });
  return false;
}

// Data Rapor Semester (Disimpan 100% langsung di MySQL app_configs tanpa localStorage)
export interface RaporExtracurricularItem {
  no: number;
  name: string;
  predicate: string;
  description: string;
}

export interface RaporStudentRecord {
  studentId: string;
  nis?: string;
  semester?: string;
  academicYear?: string;
  note?: string;
  extracurriculars?: RaporExtracurricularItem[];
  attendanceOverride?: {
    sakit?: number | null;
    izin?: number | null;
    alpa?: number | null;
  };
  customDescriptions?: Record<string, string>;
  updatedAt?: string;
}

export interface RaporSemesterDataConfig {
  settings: {
    place: string;
    midtermDate: string;
    finalDate: string;
    schoolName: string;
    schoolAddress: string;
    principalName: string;
    fase: string;
    showHomeroomNameInSig?: boolean;
    midtermMarginTopCm?: number;
    midtermMarginBottomCm?: number;
    midtermMarginLeftCm?: number;
    midtermMarginRightCm?: number;
    finalMarginTopCm?: number;
    finalMarginBottomCm?: number;
    finalMarginLeftCm?: number;
    finalMarginRightCm?: number;
  };
  extracurricularMaster?: Array<{ id_ekstra: string; nama_ekstra: string }>;
  studentRecords: Record<string, RaporStudentRecord>;
}

let raporSemesterData: RaporSemesterDataConfig = {
  settings: {
    place: "Pandaan",
    midtermDate: new Date().toISOString().slice(0, 10),
    finalDate: new Date().toISOString().slice(0, 10),
    schoolName: "",
    schoolAddress: "",
    principalName: "",
    fase: "D",
    showHomeroomNameInSig: true,
    midtermMarginTopCm: 0.4,
    midtermMarginBottomCm: 0.4,
    midtermMarginLeftCm: 0.6,
    midtermMarginRightCm: 0.6,
    finalMarginTopCm: 4.96,
    finalMarginBottomCm: 1.22,
    finalMarginLeftCm: 1.71,
    finalMarginRightCm: 1.58
  },
  extracurricularMaster: [],
  studentRecords: {}
};

// Admin Credentials Config
let adminConfig = {
  password: "admin123"
};

// SPMB (Penerimaan Murid Baru) 2027/2028 Configuration & Candidates Store
const defaultSpmbConfig: SpmbConfig = {
  academicYear: "2027/2028",
  isOpen: true,
  registrationTokenFee: 50000,
  buildingFee: 2000000,
  julySppFee: 200000,
  reRegistrationBaseFee: 0,
  sessions: [
    {
      id: "inden",
      name: "Jalur Inden (Khusus)",
      startDate: "2026-10-01",
      endDate: "2026-12-31",
      isActive: true,
      quota: 64,
      description: "Pendaftaran dini dengan prioritas ukuran seragam, diskon Uang Gedung 50%, serta BONUS 1 Set Seragam Olahraga Gratis khusus bagi SD/MI dari LP. Ma'arif.",
      discountPercent: 50,
      discountAmount: 750000,
      sportsUniformBonusForMaarif: true
    },
    {
      id: "gelombang-1",
      name: "Gelombang 1 (Reguler)",
      startDate: "2027-01-01",
      endDate: "2027-03-31",
      isActive: true,
      quota: 96,
      description: "Pendaftaran Gelombang Pertama dengan diskon Uang Gedung 25%.",
      discountPercent: 25,
      discountAmount: 375000
    },
    {
      id: "gelombang-2",
      name: "Gelombang 2 (Umum)",
      startDate: "2027-04-01",
      endDate: "2027-07-10",
      isActive: true,
      quota: 64,
      description: "Pendaftaran Gelombang Kedua hingga kuota rombel kelas 7 terpenuhi.",
      discountPercent: 0,
      discountAmount: 0
    }
  ],
  uniformItems: [
    { id: "u-1", name: "Seragam Olahraga (1 Set Lengkap)", price: 175000, gender: "both", required: true },
    { id: "u-2", name: "Bedge & Atribut Sekolah Lengkap", price: 45000, gender: "both", required: true },
    { id: "u-3", name: "Hasduk Pramuka & Ring", price: 35000, gender: "both", required: true },
    { id: "u-4", name: "Jilbab / Kerudung Sekolah NU (Putri)", price: 65000, gender: "female", required: true },
    { id: "u-5", name: "Topi Sekolah (Senin/Upacara)", price: 25000, gender: "both", required: true },
    { id: "u-6", name: "Kaos Kaki Sekolah (3 Pasang)", price: 45000, gender: "both", required: true },
    { id: "u-7", name: "Baju Batik Ma'arif NU", price: 135000, gender: "both", required: true },
    { id: "u-8", name: "Ikat Pinggang / Gesper Logo NU", price: 30000, gender: "both", required: true },
  ],
  contactPhone: "081234567890",
  spmbChairName: "Drs. H. M. Sholihuddin",
  spmbChairTitle: "Ketua Panitia SPMB",
  instructions: "Silakan isi data awal calon murid, bayar token pendaftaran Rp 50.000 via Midtrans (atau gratis untuk pendaftaran kolektif), lengkapi formulir buku induk, selesaikan pembayaran daftar ulang seragam, dan upload berkas pendaftaran.",
  // Diskon khusus SD MAARIF JOGOSARI
  maarifSchoolName: "SD MAARIF JOGOSARI",
  maarifBuildingDiscountType: "amount",
  maarifBuildingDiscount: 250000, // Diskon Uang Gedung Khusus SD Maarif Jogosari
  maarifUniformDiscountType: "amount",
  maarifUniformDiscount: 100000, // Diskon Perlengkapan Khusus SD Maarif Jogosari
  maarifIndenSportsUniformBonus: true, // Bonus 1 Set Seragam Olahraga khusus Sesi Inden bagi SD/MI LP. Maarif
  // Pendaftaran Kolektif Langsung di Sekolah
  collectiveRegistrationEnabled: true,
  collectiveTokenFree: true, // Gratis Biaya Token Formulir (Rp 0)
  // Otomatisasi Pengalihan Jalur jika Melewati Batas Akhir Belum Daftar Ulang
  autoTransferExpiredSessions: true
};

let spmbConfig: SpmbConfig = { ...defaultSpmbConfig };
const spmbCandidates: SpmbCandidate[] = [];
let koperasiProducts: KoperasiProduct[] = [];
let koperasiSales: KoperasiSaleTransaction[] = [];
let koperasiRestockHistory: KoperasiRestockRecord[] = [];

// Helper Otomatisasi Pengalihan Jalur ke Sesi Selanjutnya jika Melewati Batas Akhir & Belum Daftar Ulang
function checkAndAutoTransferExpiredCandidates(forceCheck: boolean = false) {
  if (spmbConfig.autoTransferExpiredSessions === false && !forceCheck) {
    return { transferredCount: 0, transferredList: [] };
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const sessions = spmbConfig.sessions || [];
  if (sessions.length < 2) {
    return { transferredCount: 0, transferredList: [] };
  }

  let transferredCount = 0;
  const transferredList: Array<{ id: string; name: string; nisn: string; fromSession: string; toSession: string; reason: string }> = [];

  spmbCandidates.forEach(cand => {
    // Hanya calon yang sudah terdaftar & lunas/waived token
    const isTokenPaid = cand.tokenPaid || cand.tokenPaymentStatus === 'paid' || cand.tokenPaymentStatus === 'waived';
    if (!isTokenPaid) return;

    // Calon yang belum menyelesaikan pembayaran daftar ulang
    const isReRegPaid = cand.reRegistrationStatus === 'paid' || cand.reRegistrationPaid === true || cand.status === 're_registered' || cand.status === 'accepted';
    if (isReRegPaid) return;

    // Cari sesi calon saat ini
    const currentSessionIdx = sessions.findIndex(s => s.id === cand.sessionId);
    if (currentSessionIdx === -1) return;

    const currentSession = sessions[currentSessionIdx];
    if (!currentSession.endDate) return;

    // Cek apakah tanggal hari ini sudah melewati batas akhir sesi saat ini (todayStr > currentSession.endDate)
    if (todayStr > currentSession.endDate) {
      // Cari sesi berikutnya dalam urutan
      let nextSession = sessions.slice(currentSessionIdx + 1).find(s => s.isActive);
      if (!nextSession && currentSessionIdx + 1 < sessions.length) {
        nextSession = sessions[currentSessionIdx + 1];
      }

      if (nextSession && nextSession.id !== currentSession.id) {
        const fromSessionId = currentSession.id;
        const toSessionId = nextSession.id;
        const reason = `Batas akhir pendaftaran ulang ${currentSession.name} (${currentSession.endDate}) telah berakhir dan belum daftar ulang. Pendaftaran dialihkan secara otomatis ke ${nextSession.name}.`;

        cand.originalSessionId = cand.originalSessionId || fromSessionId;
        cand.previousSessionId = fromSessionId;
        cand.sessionId = toSessionId;
        cand.isTransferredSession = true;
        cand.transferredAt = new Date().toISOString();
        cand.transferReason = reason;

        if (!cand.transferHistory) cand.transferHistory = [];
        cand.transferHistory.push({
          action: 'transfer',
          fromSessionId,
          toSessionId,
          timestamp: new Date().toISOString(),
          reason,
          operator: 'Sistem Otomatis SPMB'
        });

        cand.updatedAt = new Date().toISOString();
        transferredCount++;
        transferredList.push({
          id: cand.id,
          name: cand.fullName,
          nisn: cand.nisn,
          fromSession: currentSession.name,
          toSession: nextSession.name,
          reason
        });
      }
    }
  });

  if (transferredCount > 0) {
    saveState();
  }

  return { transferredCount, transferredList };
}

// Automatic Backup Configuration & Memory Store
let backupConfig: {
  enabled: boolean;
  scheduleMode: "daily_time" | "interval";
  scheduledTime: string; // HH:MM in WIB (UTC+7), e.g. "14:00"
  lastScheduledDateKey: string; // YYYY-MM-DD in WIB
  intervalHours: number;
  maxBackups: number;
  lastBackupTime: string;
  nextBackupTime: string;
  autoDownloadLocal: boolean;
} = {
  enabled: true,
  scheduleMode: "daily_time",
  scheduledTime: "14:00",
  lastScheduledDateKey: "",
  intervalHours: 12,
  maxBackups: 10,
  lastBackupTime: "",
  nextBackupTime: "",
  autoDownloadLocal: false
};

function sanitizeBackupScheduledTime(raw: unknown, fallback = "14:00"): string {
  const str = String(raw || "").trim();
  const match = str.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!match) return fallback;
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

function getCurrentWibParts(nowMs = Date.now()) {
  const wibDate = new Date(nowMs + 7 * 60 * 60 * 1000);
  const year = wibDate.getUTCFullYear();
  const month = wibDate.getUTCMonth();
  const day = wibDate.getUTCDate();
  const hour = wibDate.getUTCHours();
  const minute = wibDate.getUTCMinutes();
  const dateKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { year, month, day, hour, minute, dateKey, totalMinutes: hour * 60 + minute };
}

function computeNextBackupTimeIso(cfg: typeof backupConfig, nowMs = Date.now()): string {
  if (!cfg.enabled) return "";
  if (cfg.scheduleMode === "daily_time") {
    const cleanTime = sanitizeBackupScheduledTime(cfg.scheduledTime, "14:00");
    const [hh, mm] = cleanTime.split(":").map(Number);
    const wib = getCurrentWibParts(nowMs);
    let targetUtcMs = Date.UTC(wib.year, wib.month, wib.day, hh, mm, 0) - 7 * 60 * 60 * 1000;
    if (targetUtcMs <= nowMs || cfg.lastScheduledDateKey === wib.dateKey) {
      targetUtcMs += 24 * 60 * 60 * 1000;
    }
    return new Date(targetUtcMs).toISOString();
  }
  return new Date(nowMs + Math.max(1, Number(cfg.intervalHours) || 12) * 60 * 60 * 1000).toISOString();
}

const databaseBackups: any[] = [];

// Server configuration values (Midtrans Keys)
let midtransConfig: MidtransConfig = {
  merchantId: process.env.MIDTRANS_MERCHANT_ID || "",
  clientKey: process.env.MIDTRANS_CLIENT_KEY || "",
  serverKey: process.env.MIDTRANS_SERVER_KEY || "",
  isProduction: false,
  isDisabled: false,
  adminFee: 4000,
  systemMaintenanceFee: 0,
  chargeFeesToUser: false,
  pin: "1234"
};

// Shorten any bill ID to fit within Midtrans' 50-character limit
function shortenBillIdForMidtrans(id: string): string {
  let result = id;
  // Replaces standard prefix "bill-std-std-" to "B-S-"
  if (result.startsWith("bill-std-std-")) {
    result = "B-S-" + result.slice(13);
  } else if (result.startsWith("bill-std-")) {
    result = "B-" + result.slice(9);
  }
  // Replaces "-unpaid" with "-u"
  if (result.endsWith("-unpaid")) {
    result = result.slice(0, -7) + "-u";
  }
  // Replaces long month names with short ones
  const monthMapShorten: { [key: string]: string } = {
    "Januari": "Jan",
    "Februari": "Feb",
    "Maret": "Mar",
    "April": "Apr",
    "Mei": "Mei",
    "Juni": "Jun",
    "Juli": "Jul",
    "Agustus": "Agu",
    "September": "Sep",
    "Oktober": "Okt",
    "November": "Nov",
    "Desember": "Des"
  };
  for (const [full, short] of Object.entries(monthMapShorten)) {
    if (result.includes(`-${full}-`)) {
      result = result.replace(`-${full}-`, `-${short}-`);
    }
  }
  // Convert 13-digit millisecond timestamps starting with 17 or 18 or 19 to base-36
  result = result.replace(/(1[789]\d{11})/g, (match) => {
    return Number(match).toString(36);
  });
  // Replace standard UUIDs if any
  const uuidRegex = /([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
  result = result.replace(uuidRegex, "$1");

  if (result.length > 50) {
    result = result.slice(0, 50);
  }
  return result;
}

// Reconstruct the original bill ID from the compressed/shortened version
function decompressBillIdForMidtrans(id: string): string {
  let result = id;
  if (result.includes("-B-")) {
    result = "B-" + result.split("-B-")[1];
  } else if (result.includes("B-") && !result.startsWith("B-")) {
    result = "B-" + result.split("B-")[1];
  }
  if (result.startsWith("B-S-")) {
    result = "bill-std-std-" + result.slice(4);
  } else if (result.startsWith("B-")) {
    result = "bill-std-" + result.slice(2);
  }
  if (result.endsWith("-u")) {
    result = result.slice(0, -2) + "-unpaid";
  }
  const monthMapExpand: { [key: string]: string } = {
    "jan": "Januari", "feb": "Februari", "mar": "Maret", "apr": "April",
    "mei": "Mei", "jun": "Juni", "jul": "Juli", "agu": "Agustus",
    "sep": "September", "okt": "Oktober", "nov": "November", "des": "Desember"
  };
  for (const [short, full] of Object.entries(monthMapExpand)) {
    if (result.toLowerCase().includes(`-${short}-`)) {
      const regex = new RegExp(`-${short}-`, "gi");
      result = result.replace(regex, `-${full}-`);
    }
  }
  // Convert base-36 string back to 13-digit base-10 timestamp
  result = result.replace(/([a-z0-9]{8})/g, (match) => {
    const parsed = parseInt(match, 36);
    if (parsed >= 1577836800000 && parsed <= 2051155200000) {
      return String(parsed);
    }
    return match;
  });
  return result;
}

// Helper to find SPP bill matching raw ID or decompressed ID or month/year
function findSppBillMatching(idOrOrderId: string, sppBillsList: SppBill[], targetStudentId?: string): SppBill | undefined {
  if (!idOrOrderId) return undefined;
  const cleanKey = idOrOrderId.trim();
  const clean = decompressBillIdForMidtrans(cleanKey);

  // 1. Direct match by orderId or exact bill id
  let matched = sppBillsList.find(b =>
    b.orderId === cleanKey ||
    b.orderId === clean ||
    b.id === clean ||
    b.id === clean + "-unpaid" ||
    b.id === cleanKey ||
    b.id === cleanKey + "-unpaid" ||
    b.transactionId === cleanKey ||
    (clean.endsWith("-unpaid") && b.id === clean.slice(0, -7)) ||
    b.id.replace("-unpaid", "") === cleanKey.replace("-unpaid", "")
  );
  if (matched) return matched;

  // 1b. Direct match by stripping trailing 4-digit timestamp suffix
  const cleanWithoutSuffix = cleanKey.replace(/-\d{4,6}$/, "");
  matched = sppBillsList.find(b =>
    b.id === cleanWithoutSuffix ||
    b.id === cleanWithoutSuffix + "-unpaid" ||
    b.orderId === cleanWithoutSuffix
  );
  if (matched) return matched;

  // 2. Extract Month & Year using robust regex (e.g. Agu26, Ags26, Agustus2026, Jul26, Agu-2026, etc.)
  const monthMap: { [k: string]: string } = {
    "januari": "Januari", "februari": "Februari", "maret": "Maret", "april": "April",
    "mei": "Mei", "juni": "Juni", "juli": "Juli", "agustus": "Agustus",
    "september": "September", "oktober": "Oktober", "november": "November", "desember": "Desember",
    "jan": "Januari", "feb": "Februari", "mar": "Maret", "apr": "April",
    "jun": "Juni", "jul": "Juli", "agu": "Agustus", "ags": "Agustus", "aug": "Agustus", "agt": "Agustus",
    "sep": "September", "sept": "September", "okt": "Oktober", "oct": "Oktober",
    "nov": "November", "des": "Desember", "dec": "Desember"
  };

  let detectedMonth: string | undefined = undefined;
  let detectedYear: number | undefined = undefined;

  const monthYearCombinedRegex = /(?:^|[-_ \/\.,])(Januari|Februari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Desember|January|February|March|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Agu|Ags|Aug|Agt|Sep|Sept|Okt|Oct|Nov|Des|Dec)[-_ \/\.]?(\d{2,4})(?:[-_ \/\.,]|$)/i;
  const m1 = cleanKey.match(monthYearCombinedRegex) || clean.match(monthYearCombinedRegex);
  if (m1) {
    const rawM = m1[1].toLowerCase();
    const rawY = m1[2];
    detectedMonth = monthMap[rawM];
    detectedYear = rawY.length === 2 ? 2000 + parseInt(rawY, 10) : parseInt(rawY, 10);
  }

  if (!detectedMonth) {
    const monthOnlyRegex = /(?:^|[-_ \/\.,\b])(Januari|Februari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Desember|January|February|March|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Agu|Ags|Aug|Agt|Sep|Sept|Okt|Oct|Nov|Des|Dec)(?:[-_ \/\.,\b]|$)/i;
    const m2 = cleanKey.match(monthOnlyRegex) || clean.match(monthOnlyRegex);
    if (m2) {
      detectedMonth = monthMap[m2[1].toLowerCase()];
    }
  }

  if (!detectedYear) {
    const yearMatch = cleanKey.match(/\b(202[0-9]|203[0-9])\b/) || clean.match(/\b(202[0-9]|203[0-9])\b/) || cleanKey.match(/[-_](202\d|203\d)[-_]/);
    if (yearMatch) {
      detectedYear = parseInt(yearMatch[1], 10);
    }
  }

  // Extract student ID/NIS from string if not provided
  let effectiveStudentId = targetStudentId;
  if (!effectiveStudentId) {
    if (clean.includes("bill-std-")) {
      const parts = clean.split("-");
      const stdIdx = parts.findIndex((p, idx) => p === "std" && idx < parts.length - 1);
      if (stdIdx !== -1) {
        effectiveStudentId = parts.slice(stdIdx, stdIdx + 4).join("-");
      }
    } else if (cleanKey.startsWith("SPP-")) {
      const tokens = cleanKey.replace(/^SPP-/i, "").split(/[-_]/);
      for (const token of tokens) {
        const cleanToken = token.trim();
        if (/^\d{3,12}$/.test(cleanToken)) {
          const found = students.find(s => String(s.nis).trim() === cleanToken || s.id === cleanToken || s.id === `std-${cleanToken}`);
          if (found) {
            effectiveStudentId = found.id;
            break;
          }
        } else if (cleanToken.startsWith("std-")) {
          const found = students.find(s => s.id === cleanToken || s.id === `std-${cleanToken}`);
          if (found) {
            effectiveStudentId = found.id;
            break;
          }
        }
      }
    }
  }

  if (effectiveStudentId) {
    if (detectedMonth) {
      matched = sppBillsList.find(b =>
        b.studentId === effectiveStudentId &&
        b.month.toLowerCase() === detectedMonth!.toLowerCase() &&
        (!detectedYear || b.year === detectedYear)
      );
      if (matched) return matched;
    }

    // Fallback: if student is found and order is SPP, match oldest unpaid/pending SPP bill
    if (cleanKey.startsWith("SPP-")) {
      const unpaid = sppBillsList.filter(b => b.studentId === effectiveStudentId && (b.status === "pending" || b.status === "unpaid"));
      if (unpaid.length > 0) return unpaid[0];
    }
  }

  // 3. Fallback partial ID match - MUST strictly check month if present in bill ID
  if (clean.startsWith("bill-std-")) {
    const cleanCore = clean.replace(/-\d{4}$/, "").replace(/-unpaid$/, "");
    matched = sppBillsList.find(b => {
      const bCore = b.id.replace(/-unpaid$/, "");
      if (bCore === cleanCore) return true;
      if (detectedMonth && b.month.toLowerCase() !== detectedMonth!.toLowerCase()) return false;
      if (detectedYear && b.year !== detectedYear) return false;
      return bCore.startsWith(cleanCore) || cleanCore.startsWith(bCore);
    });
    if (matched) return matched;
  }

  return undefined;
}

// Compress a miscellaneous bill ID to fit within Midtrans' 50-character limit
function compressMiscBillIdForMidtrans(id: string): string {
  let result = id;
  // Replace standard prefixes to shorten
  if (result.startsWith("misc-std-std-")) {
    result = "M-S-" + result.slice(13);
  } else if (result.startsWith("misc-std-")) {
    result = "M-" + result.slice(9);
  }
  
  // Replace any 13-digit millisecond timestamps starting with 17 or 18 (valid range for years 2023-2030) with base-36 values
  result = result.replace(/(1[78]\d{11})/g, (match) => {
    return Number(match).toString(36);
  });
  
  return result;
}

// Reconstruct the original miscellaneous bill ID from the compressed/shortened version
function decompressMiscBillIdForMidtrans(id: string): string {
  let result = id;
  if (result.includes("-M-")) {
    result = "M-" + result.split("-M-")[1];
  } else if (result.includes("M-") && !result.startsWith("M-")) {
    result = "M-" + result.split("M-")[1];
  }
  
  // Convert 8-character base-36 strings back to 13-digit base-10 timestamps
  result = result.replace(/([a-z0-9]{8})/g, (match) => {
    const parsed = parseInt(match, 36);
    // Ensure it falls within years 2020 to 2035 range
    if (parsed >= 1577836800000 && parsed <= 2051155200000) {
      return String(parsed);
    }
    return match;
  });
  
  // Restore original prefixes
  if (result.startsWith("M-S-")) {
    result = "misc-std-std-" + result.slice(4);
  } else if (result.startsWith("M-")) {
    result = "misc-std-" + result.slice(2);
  }
  
  return result;
}

// Helper to find Miscellaneous bill matching raw ID, decompressed ID, prefix, or student
function findMiscBillMatching(idOrOrderId: string, miscBillsList: MiscBill[], targetStudentId?: string, grossAmount?: number): MiscBill | undefined {
  if (!idOrOrderId) return undefined;
  const cleanOrderId = idOrOrderId.trim();
  const cleanDecomp = decompressMiscBillIdForMidtrans(cleanOrderId);

  // 1. Direct match by exact orderId, id, or decompressed id
  let matched = miscBillsList.find(b =>
    b.orderId === cleanOrderId ||
    b.orderId === cleanDecomp ||
    b.id === cleanOrderId ||
    b.id === cleanDecomp
  );
  if (matched) return matched;

  // 2. If it is a MISC order id, extract components
  let middle = cleanOrderId;
  if (middle.startsWith("MISC-") || middle.includes("MISC-")) {
    middle = middle.includes("MISC-") ? middle.split("MISC-")[1] : middle;
  }
  const lastHyphenIndex = middle.lastIndexOf("-");
  const billIdPart = lastHyphenIndex === -1 ? middle : middle.slice(0, lastHyphenIndex);
  const cleanBillId = decompressMiscBillIdForMidtrans(billIdPart);

  matched = miscBillsList.find(b =>
    b.id === cleanBillId ||
    b.id === billIdPart ||
    b.orderId === cleanOrderId ||
    b.orderId === billIdPart
  );
  if (matched) return matched;

  // 3. Match by partial/truncated prefix (when Midtrans 50-char limit trims trailing characters)
  if (cleanBillId && cleanBillId.length >= 12) {
    matched = miscBillsList.find(b => b.id.startsWith(cleanBillId));
    if (matched) return matched;
  }

  // 4. Match by student NIS extracted from orderId
  let studentId = targetStudentId;
  if (!studentId && cleanOrderId.startsWith("MISC-")) {
    const parts = cleanOrderId.split("-");
    const nisOrId = parts[1];
    if (nisOrId) {
      const student = students.find(s => String(s.nis).trim() === nisOrId || s.id === nisOrId || s.id === `std-${nisOrId}`);
      if (student) studentId = student.id;
    }
  }

  if (studentId) {
    if (grossAmount && grossAmount > 0) {
      matched = miscBillsList.find(b => b.studentId === studentId && (b.status === "pending" || b.status === "unpaid") && b.amount === grossAmount) ||
                miscBillsList.find(b => b.studentId === studentId && b.amount === grossAmount);
      if (matched) return matched;
    }
    // Match any pending bill for this student
    matched = miscBillsList.find(b => b.studentId === studentId && b.status === "pending");
    if (matched) return matched;
  }

  return undefined;
}

// Map Indonesian month names to calendar month index (1 = Januari ... 12 = Desember)
const INDONESIAN_MONTH_MAP: Record<string, number> = {
  "Januari": 1, "Februari": 2, "Maret": 3, "April": 4, "Mei": 5, "Juni": 6,
  "Juli": 7, "Agustus": 8, "September": 9, "Oktober": 10, "November": 11, "Desember": 12
};

// Calculate academic sort score: Academic year starts July (Juli = index 0 ... Juni = index 11)
function getAcademicSppScore(month: string, year: number): number {
  const mNum = INDONESIAN_MONTH_MAP[month] || 7;
  let academicYear: number;
  let offset: number;
  if (mNum >= 7) {
    // Juli (7) -> offset 0, ..., Desember (12) -> offset 5
    academicYear = year;
    offset = mNum - 7;
  } else {
    // Januari (1) -> offset 6, ..., Juni (6) -> offset 11
    academicYear = year - 1;
    offset = mNum + 5;
  }
  return academicYear * 12 + offset;
}

// Sort SPP bills strictly in chronological academic order
function sortSppChronologically(bills: SppBill[]): SppBill[] {
  return [...bills].sort((a, b) => {
    const scoreA = getAcademicSppScore(a.month, a.year || 2026);
    const scoreB = getAcademicSppScore(b.month, b.year || 2026);
    return scoreA - scoreB;
  });
}

// Helper to determine tuition SPP amount based on student class/level
function getSppAmountForClass(className: string): number {
  const cleanClass = (className || "").trim().toUpperCase();
  if (cleanClass.startsWith("7") || cleanClass.startsWith("VII")) {
    return sppRates.grade7;
  } else if (cleanClass.startsWith("8") || cleanClass.startsWith("VIII")) {
    return sppRates.grade8;
  } else if (cleanClass.startsWith("9") || cleanClass.startsWith("IX")) {
    return sppRates.grade9;
  }
  return sppRates.grade7 || 150000; // fallback default
}

function getSppAmountForStudent(student: any, className?: string): number {
  if (student && student.customSppRate !== undefined && student.customSppRate !== null && !isNaN(Number(student.customSppRate)) && Number(student.customSppRate) > 0) {
    return Number(student.customSppRate);
  }
  return getSppAmountForClass(className || student?.class || "");
}

// Helper to purge unpaid/pending SPP bills for mutated students starting from mutation month and subsequent months
function purgeMutatedStudentUnpaidBills(): number {
  let purgedCount = 0;
  const MONTH_MAP: Record<string, number> = {
    "Januari": 0, "Februari": 1, "Maret": 2, "April": 3, "Mei": 4, "Juni": 5,
    "Juli": 6, "Agustus": 7, "September": 8, "Oktober": 9, "November": 10, "Desember": 11
  };

  const mutatedStudents = students.filter(s => 
    (s.mutationDate && s.mutationDate.trim() !== '') || 
    (s.class && (s.class.toLowerCase() === 'mutasi' || s.class.toLowerCase() === 'mutasi keluar'))
  );

  mutatedStudents.forEach(student => {
    let mutYear: number;
    let mutMonthIdx: number;

    if (student.mutationDate && student.mutationDate.trim()) {
      const d = new Date(student.mutationDate.trim());
      if (!isNaN(d.getTime())) {
        mutYear = d.getFullYear();
        mutMonthIdx = d.getMonth();
      } else {
        const parts = student.mutationDate.trim().split("-");
        mutYear = parseInt(parts[0], 10) || new Date().getFullYear();
        mutMonthIdx = (parseInt(parts[1], 10) || 1) - 1;
      }
    } else {
      const now = new Date();
      mutYear = now.getFullYear();
      mutMonthIdx = now.getMonth();
    }

    const mutationScore = mutYear * 12 + mutMonthIdx;

    for (let i = sppBills.length - 1; i >= 0; i--) {
      const bill = sppBills[i];
      if (bill.studentId === student.id && (bill.status === "unpaid" || bill.status === "pending")) {
        const billMonthIdx = MONTH_MAP[bill.month] !== undefined ? MONTH_MAP[bill.month] : 0;
        const billScore = bill.year * 12 + billMonthIdx;

        if (billScore >= mutationScore) {
          const [removedBill] = sppBills.splice(i, 1);
          purgedCount++;
          directDeleteEntityFromMysql("spp_bills", removedBill.id).catch(err => console.error(err));
        }
      }
    }
  });

  return purgedCount;
}

// Helper retained as a safe no-op so Midtrans reconciliation entries are permanently preserved in MySQL
function purgeMidtransAutoReconciliation(): { treasurerPurged: number; savingsPurged: number; categoriesPurged: number } {
  return { treasurerPurged: 0, savingsPurged: 0, categoriesPurged: 0 };
}

// Global helper to record or update a Midtrans transaction in memory and immediately persist to MySQL
function recordOrUpdateMidtransTransaction(data: {
  orderId: string;
  transactionId?: string;
  studentId?: string;
  studentName?: string;
  studentNis?: string;
  nisn?: string;
  billType?: 'spp' | 'misc' | 'cart' | 'savings' | 'spmb_token' | 'spmb_reregistration' | 'other';
  description?: string;
  grossAmount?: number;
  paymentType?: string;
  transactionStatus: 'settlement' | 'capture' | 'pending' | 'expire' | 'cancel' | 'deny' | 'refund' | 'failure';
  fraudStatus?: string;
  settlementTime?: string;
  transactionTime?: string;
  snapToken?: string;
  rawResponse?: any;
}): MidtransTransactionRecord {
  const cleanOrderId = (data.orderId || "").trim();
  if (!cleanOrderId) {
    return {
      id: `mtx-invalid-${Date.now()}`,
      orderId: `UNKNOWN-${Date.now()}`,
      billType: "other",
      description: "Invalid Transaction",
      grossAmount: 0,
      paymentType: "unknown",
      transactionStatus: "failure",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  let existing = midtransTransactions.find(t => t.orderId === cleanOrderId || (data.transactionId && t.transactionId === data.transactionId));
  const now = new Date().toISOString();

  if (existing) {
    if (data.transactionId) existing.transactionId = data.transactionId;
    if (data.studentId && !existing.studentId) existing.studentId = data.studentId;
    if (data.studentName && (!existing.studentName || existing.studentName === "Siswa")) existing.studentName = data.studentName;
    if (data.studentNis && !existing.studentNis) existing.studentNis = data.studentNis;
    if (data.nisn && !existing.nisn) existing.nisn = data.nisn;
    if (data.billType && (!existing.billType || existing.billType === "other")) existing.billType = data.billType;
    if (data.description) existing.description = data.description;
    if (data.grossAmount !== undefined && data.grossAmount > 0) existing.grossAmount = data.grossAmount;
    if (data.paymentType && data.paymentType !== "Online Gateway") existing.paymentType = data.paymentType;
    if (data.transactionStatus) existing.transactionStatus = data.transactionStatus;
    if (data.fraudStatus) existing.fraudStatus = data.fraudStatus;
    if (data.settlementTime) existing.settlementTime = data.settlementTime;
    if (data.transactionTime) existing.transactionTime = data.transactionTime;
    if (data.snapToken) existing.snapToken = data.snapToken;
    if (data.rawResponse) existing.rawResponse = data.rawResponse;
    existing.updatedAt = now;
    persistEntity("midtrans", existing).catch(() => {});
    return existing;
  } else {
    // Infer bill type & description if not fully provided
    let inferredBillType: 'spp' | 'misc' | 'cart' | 'savings' | 'spmb_token' | 'spmb_reregistration' | 'other' = data.billType || "other";
    let inferredDesc = data.description || `Transaksi Midtrans (${cleanOrderId})`;
    let stdName = data.studentName;
    let stdNis = data.studentNis;
    let studentId = data.studentId;

    if (!data.billType) {
      if (cleanOrderId.startsWith("SPP-")) inferredBillType = "spp";
      else if (cleanOrderId.startsWith("MISC-")) inferredBillType = "misc";
      else if (cleanOrderId.startsWith("CART-")) inferredBillType = "cart";
      else if (cleanOrderId.startsWith("SAV-")) inferredBillType = "savings";
      else if (cleanOrderId.startsWith("SPMB-TOKEN-")) inferredBillType = "spmb_token";
      else if (cleanOrderId.startsWith("SPMB-REREG-")) inferredBillType = "spmb_reregistration";
    }

    if (!stdName && studentId) {
      const s = students.find(std => std.id === studentId);
      if (s) {
        stdName = s.name;
        stdNis = s.nis;
      }
    }

    const newRecord: MidtransTransactionRecord = {
      id: `mtx-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      orderId: cleanOrderId,
      transactionId: data.transactionId,
      studentId,
      studentName: stdName || "Siswa",
      studentNis: stdNis,
      nisn: data.nisn,
      billType: inferredBillType,
      description: inferredDesc,
      grossAmount: data.grossAmount || 0,
      paymentType: data.paymentType || "Midtrans",
      transactionStatus: data.transactionStatus || "pending",
      fraudStatus: data.fraudStatus,
      settlementTime: data.settlementTime,
      transactionTime: data.transactionTime || now,
      createdAt: data.transactionTime || now,
      updatedAt: now,
      snapToken: data.snapToken,
      rawResponse: data.rawResponse
    };
    midtransTransactions.unshift(newRecord);
    persistEntity("midtrans", newRecord).catch(() => {});
    return newRecord;
  }
}

// Auto-seed historical midtrans transactions from bills, savings, and SPMB
function autoSyncHistoricalMidtransTransactions() {
  let added = 0;
  // 1. SPP Bills (Jangan pernah memasukkan tagihan Bebas SPP / Waived karena Kebijakan, Mutasi, atau Prestasi ke tabel Midtrans!)
  sppBills.forEach(b => {
    const isManualWaived =
      b.status === "waived" ||
      Boolean(b.achievementType) ||
      Boolean(b.achievementDetail) ||
      Boolean(b.orderId && b.orderId.toUpperCase().startsWith("ORD-WAIVED")) ||
      Boolean(b.paymentMethod && b.paymentMethod.toLowerCase().includes("bebas spp"));
    if (isManualWaived) return;

    if (b.orderId && (b.orderId.startsWith("SPP-") || b.orderId.startsWith("CART-") || (b.paymentMethod && b.paymentMethod.includes("Midtrans")))) {
      if (!midtransTransactions.some(m => m.orderId === b.orderId)) {
        const student = students.find(s => s.id === b.studentId);
        midtransTransactions.push({
          id: `mtx-spp-${b.id}`,
          orderId: b.orderId,
          transactionId: b.transactionId,
          studentId: b.studentId,
          studentName: student?.name || "Siswa",
          studentNis: student?.nis,
          billType: b.orderId.startsWith("CART-") ? "cart" : "spp",
          description: `SPP ${b.month} ${b.year} - ${student?.name || "Siswa"}`,
          grossAmount: b.amount,
          paymentType: b.paymentMethod || "Midtrans",
          transactionStatus: b.status === "paid" ? "settlement" : b.status === "pending" ? "pending" : "expire",
          settlementTime: b.paidAt,
          transactionTime: b.paidAt || new Date().toISOString(),
          createdAt: b.paidAt || new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        added++;
      }
    }
  });

  // 2. Misc Bills
  miscBills.forEach(b => {
    if (b.orderId && (b.orderId.startsWith("MISC-") || b.orderId.startsWith("CART-") || (b.paymentMethod && b.paymentMethod.includes("Midtrans")))) {
      if (!midtransTransactions.some(m => m.orderId === b.orderId)) {
        const student = students.find(s => s.id === b.studentId);
        midtransTransactions.push({
          id: `mtx-misc-${b.id}`,
          orderId: b.orderId,
          transactionId: b.transactionId,
          studentId: b.studentId,
          studentName: student?.name || "Siswa",
          studentNis: student?.nis,
          billType: b.orderId.startsWith("CART-") ? "cart" : "misc",
          description: `${b.title} - ${student?.name || "Siswa"}`,
          grossAmount: b.amount,
          paymentType: b.paymentMethod || "Midtrans",
          transactionStatus: b.status === "paid" ? "settlement" : b.status === "pending" ? "pending" : "expire",
          settlementTime: b.paidAt,
          transactionTime: b.paidAt || new Date().toISOString(),
          createdAt: b.paidAt || new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        added++;
      }
    }
  });

  // 3. Savings Transactions
  savingsTransactions.forEach(t => {
    if (t.orderId && (t.orderId.startsWith("SAV-") || t.orderId.startsWith("CART-") || (t.paymentMethod && t.paymentMethod.includes("Midtrans")))) {
      if (!midtransTransactions.some(m => m.orderId === t.orderId)) {
        const student = students.find(s => s.id === t.studentId);
        midtransTransactions.push({
          id: `mtx-sav-${t.id}`,
          orderId: t.orderId,
          transactionId: t.transactionId,
          studentId: t.studentId,
          studentName: student?.name || "Siswa",
          studentNis: student?.nis,
          billType: t.orderId.startsWith("CART-") ? "cart" : "savings",
          description: `Setoran Tabungan - ${student?.name || "Siswa"}`,
          grossAmount: t.amount,
          paymentType: t.paymentMethod || "Midtrans",
          transactionStatus: t.status === "success" ? "settlement" : t.status === "pending" ? "pending" : "expire",
          settlementTime: t.status === "success" ? t.createdAt : undefined,
          transactionTime: t.createdAt || new Date().toISOString(),
          createdAt: t.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        added++;
      }
    }
  });

  // 4. SPMB Candidates
  spmbCandidates.forEach(c => {
    if (c.tokenOrderId && !midtransTransactions.some(m => m.orderId === c.tokenOrderId)) {
      midtransTransactions.push({
        id: `mtx-spmb-token-${c.id || c.nisn}`,
        orderId: c.tokenOrderId,
        studentId: c.id,
        studentName: c.fullName,
        nisn: c.nisn,
        billType: "spmb_token",
        description: `Pembelian Formulir / Token SPMB - ${c.fullName}`,
        grossAmount: c.tokenAmount || 50000,
        paymentType: c.tokenPaymentMethod || "Midtrans",
        transactionStatus: c.tokenPaid ? "settlement" : "pending",
        settlementTime: c.tokenPaidAt,
        transactionTime: c.tokenPaidAt || c.createdAt || new Date().toISOString(),
        createdAt: c.tokenPaidAt || c.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      added++;
    }
    if (c.reRegistrationOrderId && !midtransTransactions.some(m => m.orderId === c.reRegistrationOrderId)) {
      midtransTransactions.push({
        id: `mtx-spmb-rereg-${c.id || c.nisn}`,
        orderId: c.reRegistrationOrderId,
        studentId: c.id,
        studentName: c.fullName,
        nisn: c.nisn,
        billType: "spmb_reregistration",
        description: `Daftar Ulang & Seragam SPMB - ${c.fullName}`,
        grossAmount: c.reRegistrationAmount || 0,
        paymentType: c.reRegistrationPaymentMethod || "Midtrans",
        transactionStatus: c.reRegistrationPaid ? "settlement" : "pending",
        settlementTime: c.reRegistrationPaidAt,
        transactionTime: c.reRegistrationPaidAt || c.createdAt || new Date().toISOString(),
        createdAt: c.reRegistrationPaidAt || c.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      added++;
    }
  });

  if (added > 0) {
    console.log(`[MIDTRANS HISTORICAL] Auto-recovered & recorded ${added} historical Midtrans transactions.`);
  }
}

const DATA_FILE = path.join(process.cwd(), "data_store.json");

// MySQL Database Primary Authoritative State
let mysqlDatabaseStatus: "ONLINE" | "OFFLINE" | "DISCONNECTED" = "OFFLINE";
let mysqlDatabaseError: string | null = null;
let lastMysqlSyncTime: string | null = null;
let dbSyncStatus = "MySQL Primary Online";
let dbSyncError: string | null = null;
let lastSyncTime: string | null = new Date().toISOString();
let isInitialSyncCompleted = false;

function computeLiveWatermarkSnapshot() {
  const cfg = getSanitizedConfig();
  return computeDatabaseWatermark({
    host: cfg.host,
    database: cfg.database,
    students,
    sppBills,
    savingsTransactions,
    treasurerTransactions,
    attendanceLogs,
    miscBills,
    spmbCandidates
  });
}

function updateLiveDatabaseWatermark() {
  return evaluateAndUpdateWatermark(computeLiveWatermarkSnapshot());
}

async function flushPendingWritesToMysql() {
  const result = await flushPendingMysqlQueue({
    saveOne: async (entityType, data) => directSaveEntityToMysql(entityType, data),
    saveBatch: async (entityType, items) => directSaveEntitiesBatchToMysql(entityType, items),
    deleteOne: async (entityType, id) => directDeleteEntityFromMysql(entityType, id),
    deleteBatch: async (entityType, ids) => directDeleteEntitiesBatchFromMysql(entityType, ids),
    saveConfig: async (key, data) => {
      const ok = await saveConfigToMysql(key, data);
      return { success: ok, message: ok ? "Config saved" : "Gagal menyimpan config ke MySQL" };
    }
  });
  if (result.flushed > 0) {
    mysqlDatabaseStatus = "ONLINE";
    mysqlDatabaseError = null;
    dbSyncStatus = "DATABASE MYSQL ONLINE (PRIMARY ENGINE)";
    dbSyncError = null;
    lastMysqlSyncTime = new Date().toISOString();
    lastSyncTime = lastMysqlSyncTime;
    updateLiveDatabaseWatermark();
  }
  return result;
}

// Helper to write an entity directly to MySQL table (with automatic Write-Ahead Queue safeguard on failure)
async function persistEntity(type: string, data: any) {
  try {
    const res = await directSaveEntityToMysql(type, data);
    if (res.success) {
      mysqlDatabaseStatus = "ONLINE";
      mysqlDatabaseError = null;
      dbSyncStatus = "DATABASE MYSQL ONLINE (PRIMARY ENGINE)";
      dbSyncError = null;
      lastMysqlSyncTime = new Date().toISOString();
      lastSyncTime = lastMysqlSyncTime;
    } else {
      const errMsg = res.error || res.message || "Gagal menyimpan entitas ke MySQL";
      enqueuePendingMysqlWrite({
        action: "upsert_one",
        entityType: type,
        entityId: data?.id ? String(data.id) : undefined,
        payload: data,
        error: errMsg
      });
      dbSyncError = `Antrean penyelamat aktif (${type}): ${errMsg}`;
      console.error(`[MySQL Direct Write Queued - ${type}]:`, errMsg);
    }
    return res;
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    enqueuePendingMysqlWrite({
      action: "upsert_one",
      entityType: type,
      entityId: data?.id ? String(data.id) : undefined,
      payload: data,
      error: errMsg
    });
    dbSyncError = `Antrean penyelamat aktif (${type}): ${errMsg}`;
    console.error(`[MySQL Direct Write Error - ${type}]:`, errMsg);
    return { success: false, message: errMsg };
  }
}

// Helper to delete an entity directly from MySQL table (with WAL queue safeguard on failure)
async function removeEntity(type: string, id: string) {
  try {
    const res = await directDeleteEntityFromMysql(type, id);
    if (!res.success) {
      enqueuePendingMysqlWrite({
        action: "delete_one",
        entityType: type,
        entityId: String(id),
        payload: String(id),
        error: res.error || res.message
      });
    }
    return res;
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    enqueuePendingMysqlWrite({
      action: "delete_one",
      entityType: type,
      entityId: String(id),
      payload: String(id),
      error: errMsg
    });
    console.error(`[MySQL Direct Delete Error - ${type}]:`, errMsg);
    return { success: false, message: errMsg };
  }
}

// Helper to write multiple entities in batch directly to MySQL table (with WAL queue safeguard on failure)
async function persistEntities(type: string, items: any[]) {
  if (!Array.isArray(items) || items.length === 0) {
    return { success: true, count: 0 };
  }
  try {
    const res = await directSaveEntitiesBatchToMysql(type, items);
    if (res.success) {
      mysqlDatabaseStatus = "ONLINE";
      mysqlDatabaseError = null;
      dbSyncStatus = "DATABASE MYSQL ONLINE (PRIMARY ENGINE)";
      dbSyncError = null;
      lastMysqlSyncTime = new Date().toISOString();
      lastSyncTime = lastMysqlSyncTime;
    } else {
      const errMsg = res.error || "Gagal menyimpan batch entitas ke MySQL";
      enqueuePendingMysqlWrite({
        action: "upsert_batch",
        entityType: type,
        payload: items,
        error: errMsg
      });
      dbSyncError = `Antrean penyelamat aktif (${type} x${items.length}): ${errMsg}`;
      console.error(`[MySQL Direct Batch Write Queued - ${type}]:`, errMsg);
    }
    return res;
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    enqueuePendingMysqlWrite({
      action: "upsert_batch",
      entityType: type,
      payload: items,
      error: errMsg
    });
    dbSyncError = `Antrean penyelamat aktif (${type} x${items.length}): ${errMsg}`;
    console.error(`[MySQL Direct Batch Write Error - ${type}]:`, errMsg);
    return { success: false, count: 0, error: errMsg };
  }
}

// Helper to delete multiple entities in batch directly from MySQL table (with WAL queue safeguard)
async function removeEntities(type: string, ids: string[]) {
  if (!Array.isArray(ids) || ids.length === 0) {
    return { success: true, count: 0 };
  }
  try {
    const res = await directDeleteEntitiesBatchFromMysql(type, ids);
    if (!res.success) {
      enqueuePendingMysqlWrite({
        action: "delete_batch",
        entityType: type,
        payload: ids,
        error: res.error
      });
    }
    return res;
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    enqueuePendingMysqlWrite({
      action: "delete_batch",
      entityType: type,
      payload: ids,
      error: errMsg
    });
    console.error(`[MySQL Direct Batch Delete Error - ${type}]:`, errMsg);
    return { success: false, count: 0, error: errMsg };
  }
}

// Backward-compatible stubs for legacy functions
async function disconnectMongoDB() {
  console.log("[Database] Pure MySQL Primary Mode. MongoDB is disabled.");
}

async function reconnectMongoClient() {
  // No-op: MongoDB disabled
}

async function executeMongoOperationWithRetry<T>(fn: () => Promise<T>): Promise<T> {
  return await fn();
}

async function deleteDocFromFirestore(colName: string, docId: string) {
  return removeEntity(colName, docId);
}

async function upsertDocToMongoDB(colName: string, doc: any) {
  return persistEntity(colName, doc);
}

function applyAuthoritativeSavingsBalances(studentList: Student[]) {
  studentList.forEach(s => {
    const nisStr = String(s.nis || "").trim();
    if (s.savingsBalance === undefined || s.savingsBalance === null) {
      if (AUTHORITATIVE_SAVINGS_MAP.hasOwnProperty(nisStr)) {
        s.savingsBalance = AUTHORITATIVE_SAVINGS_MAP[nisStr];
      } else {
        s.savingsBalance = 0;
      }
    }
    // Also ensure that all successful savings transactions in the database are reflected in the student's savingsBalance
    ensureStudentSavingsBalanceAccurate(s.id || s.nis);
  });
}

function ensureStudentSavingsBalanceAccurate(studentIdOrNis?: string) {
  const targetStudents = studentIdOrNis 
    ? students.filter(s => s.id === studentIdOrNis || String(s.nis).trim() === String(studentIdOrNis).trim())
    : students;

  targetStudents.forEach(student => {
    const nisStr = String(student.nis || "").trim();

    const studentTxs = savingsTransactions.filter(t => 
      !t.isVoidedByAdmin &&
      !voidedPayments.some(v => v.billId === t.id) &&
      (t.studentId === student.id || (student.nis && (String(t.studentId).trim() === String(student.nis).trim() || String(t.studentNis).trim() === nisStr))) &&
      (t.status === "success" || (t.status as any) === "completed")
    );

    const hasVoidedTxs = savingsTransactions.some(t => 
      (t.isVoidedByAdmin || voidedPayments.some(v => v.billId === t.id)) &&
      (t.studentId === student.id || (student.nis && (String(t.studentId).trim() === String(student.nis).trim() || String(t.studentNis).trim() === nisStr)))
    );

    let netTxAmount = 0;
    let hasInitialTx = false;
    let anyTxSanitized = false;
    studentTxs.forEach(t => {
      if (t.id?.startsWith("sav-init-") || t.notes?.toLowerCase().includes("saldo awal")) {
        hasInitialTx = true;
      }
      if (t.type === "deposit") {
        let txAmt = Number(t.amount) || 0;
        const isMidtransDeposit =
          !t.id?.startsWith("sav-init-") &&
          Boolean(
            t.orderId ||
            t.transactionId ||
            (t.paymentMethod && t.paymentMethod.toLowerCase().includes("midtrans")) ||
            (t.notes && (t.notes.toLowerCase().includes("midtrans") || t.notes.toLowerCase().includes("reconcile") || t.notes.toLowerCase().includes("gateway")))
          );
        if (isMidtransDeposit && txAmt > 10000) {
          const { netAmount, adminFeeDeducted } = resolveNetSavingsDepositAmount(txAmt, {
            paymentType: t.paymentMethod,
            configuredAdminFee: midtransConfig.adminFee
          });
          if (adminFeeDeducted > 0 && netAmount > 0 && netAmount !== txAmt) {
            t.amount = netAmount;
            txAmt = netAmount;
            if (!t.notes || !t.notes.includes("Biaya Admin")) {
              t.notes = `${t.notes || "Setoran Tabungan Midtrans"} [Pokok: Rp ${netAmount.toLocaleString("id-ID")}, Biaya Admin Bank Rp ${adminFeeDeducted.toLocaleString("id-ID")} tidak masuk saldo]`;
            }
            anyTxSanitized = true;
            persistEntity("savingsTransactions", t).catch(() => {});
          }
        }
        netTxAmount += txAmt;
      } else if (t.type === "withdrawal") {
        netTxAmount -= Number(t.amount) || 0;
      }
    });

    const authoritativeBaseline = AUTHORITATIVE_SAVINGS_MAP.hasOwnProperty(nisStr) ? (AUTHORITATIVE_SAVINGS_MAP[nisStr] || 0) : 0;
    const existingBalance = Number(student.savingsBalance) || 0;

    // If student has a baseline positive balance exceeding recorded transactions and NO voided transactions exist,
    // and no initial balance transaction exists, preserve it by generating an official initial transaction!
    if (!hasVoidedTxs && !hasInitialTx && authoritativeBaseline > 0 && authoritativeBaseline > netTxAmount) {
      const initAmount = authoritativeBaseline - netTxAmount;
      const initTx: SavingsTransaction = {
        id: `sav-init-${student.id}`,
        studentId: student.id,
        studentNis: student.nis,
        type: "deposit",
        amount: initAmount,
        status: "success",
        createdAt: "2026-07-01T00:00:00.000Z",
        paymentMethod: "Saldo Awal Terverifikasi",
        notes: "Saldo Awal Tabungan Terverifikasi"
      };
      savingsTransactions.push(initTx);
      persistEntity("savingsTransactions", initTx).catch(() => {});
      netTxAmount += initAmount;
    } else if (!hasVoidedTxs && !hasInitialTx && studentTxs.length === 0 && existingBalance > 0) {
      const initTx: SavingsTransaction = {
        id: `sav-init-${student.id}`,
        studentId: student.id,
        studentNis: student.nis,
        type: "deposit",
        amount: existingBalance,
        status: "success",
        createdAt: "2026-07-01T00:00:00.000Z",
        paymentMethod: "Saldo Awal Terverifikasi",
        notes: "Saldo Awal Tabungan Terverifikasi"
      };
      savingsTransactions.push(initTx);
      persistEntity("savingsTransactions", initTx).catch(() => {});
      netTxAmount = existingBalance;
    }

    student.savingsBalance = netTxAmount;
    if (anyTxSanitized) {
      persistEntity("students", student).catch(() => {});
    }
  });
}

async function saveStateToFirestore(forceAll: boolean = false) {
  // MongoDB is deprecated. All entities are written directly to MySQL.
}

function triggerFirestoreSync() {
  // Deprecated stub
}

async function syncWithFirestore(forcePush: boolean = false, forceDisconnect: boolean = false) {
  // MongoDB is deprecated. Purely MySQL Primary Authoritative Database.
  return { success: true, message: "Sistem beroperasi murni dengan MySQL sebagai Primary Authoritative Database." };
}

function getFullSnapshotForMysql() {
  return {
    students,
    sppBills,
    miscBills,
    savingsTransactions,
    midtransTransactions,
    voidedPayments,
    notifications,
    attendanceLogs,
    homeroomTeachers,
    subjectTeachers,
    teachingJournals,
    treasurerTransactions,
    studentDevelopmentLogs,
    studentInfractionLogs,
    studentCounselingLogs,
    classAnnouncements,
    classMeetingLogs,
    merdekaAssessments,
    classSchedules,
    principalWorkPrograms,
    teacherEvaluations,
    infractionRules,
    sarprasItems,
    sarprasProposals,
    sarprasLoans,
    teacherSalaries,
    spmbCandidates,
    sppRates,
    salaryConfig,
    schoolIdentity,
    midtransConfig,
    whatsappConfig,
    treasurerConfig,
    principalConfig,
    sarprasConfig,
    bkConfig,
    curriculumConfig,
    adminConfig,
    spmbConfig,
    curriculumSubjects,
    curriculumTpDescriptions,
    sharedLearningObjectives,
    reportReleaseConfig,
    raporSemesterData,
    koperasiProducts,
    koperasiSales,
    koperasiRestockHistory,
    backupConfig
  };
}

// Guard flag ensuring we NEVER push default in-memory state to MySQL before pulling authoritative data from MySQL
let isMysqlHydrated = false;

function saveState(_skipRemoteSync: boolean = false) {
  // 100% Direct MySQL Persistence:
  // Setiap perubahan entitas langsung disimpan melalui directSaveEntityToMysql / persistEntity,
  // dan setiap perubahan pengaturan (termasuk SPMB, Identitas Sekolah, SPP, Midtrans, dll.)
  // langsung disimpan secara spesifik melalui saveConfigToMysql tanpa menimpa pengaturan lain
  // dan tanpa menjalankan full-database dump yang membebani koneksi MySQL.
}

// Local file storage is completely disabled; all data is stored exclusively in MySQL
function triggerDebouncedLocalSave(_dataGetter: () => any) {
  // No-op: penyimpanan lokal dinonaktifkan sepenuhnya
}

function executeSafeLocalSave(_dataGetter: () => any) {
  // No-op: penyimpanan lokal dinonaktifkan sepenuhnya
}

function seedStudentClassHistories() {
  try {
    const activeAy = (schoolIdentity as any).activeAcademicYear || "2026/2027";
    const startYear = parseInt(activeAy.split("/")[0], 10) || 2026;

    let studentUpdates = 0;
    students.forEach(s => {
      if (!s.classHistory || s.classHistory.length === 0) {
        s.classHistory = [];
        const cls = (s.class || "").trim();
        const match = cls.match(/^([789])(.*)$/);
        if (match) {
          const grade = parseInt(match[1], 10);
          const suffix = match[2];
          // For current active year:
          s.classHistory.push({
            academicYear: `${startYear}/${startYear + 1}`,
            className: cls,
            status: "Aktif"
          });
          // For grade 8, seed grade 7 in previous year
          if (grade === 8) {
            s.classHistory.push({
              academicYear: `${startYear - 1}/${startYear}`,
              className: `7${suffix}`,
              status: "Naik Kelas"
            });
          }
          // For grade 9, seed grade 8 and grade 7
          if (grade === 9) {
            s.classHistory.push({
              academicYear: `${startYear - 1}/${startYear}`,
              className: `8${suffix}`,
              status: "Naik Kelas"
            });
            s.classHistory.push({
              academicYear: `${startYear - 2}/${startYear - 1}`,
              className: `7${suffix}`,
              status: "Naik Kelas"
            });
          }
          studentUpdates++;
        } else if (cls.toLowerCase() === "lulus" || (s.status || "").toLowerCase() === "lulus") {
          s.classHistory.push({
            academicYear: `${startYear - 1}/${startYear}`,
            className: "9-A",
            status: "Lulus"
          });
          s.classHistory.push({
            academicYear: `${startYear - 2}/${startYear - 1}`,
            className: "8-A",
            status: "Naik Kelas"
          });
          studentUpdates++;
        }
      }
    });

    // Also ensure sppBills have academicYear populated
    let billUpdates = 0;
    sppBills.forEach(b => {
      if (!b.academicYear) {
        const isFirstHalf = ["Juli", "Agustus", "September", "Oktober", "November", "Desember"].includes(b.month);
        const bStartYear = isFirstHalf ? b.year : b.year - 1;
        b.academicYear = `${bStartYear}/${bStartYear + 1}`;
        billUpdates++;
      }
    });

    if (studentUpdates > 0 || billUpdates > 0) {
      console.log(`[ACADEMIC YEAR] Populated class history for ${studentUpdates} students and ${billUpdates} bills.`);
      saveState();
      persistEntities('students', students).catch(err => console.warn('[MySQL Save Student History Error]:', err));
      if (billUpdates > 0) {
        persistEntities('sppBills', sppBills).catch(err => console.warn('[MySQL Save Bill AY Error]:', err));
      }
    }
  } catch (e) {
    console.warn("Notice seeding student class histories:", e);
  }
}

function sanitizeMidtransAndAuditBills(): boolean {
  let changed = false;

  // Format paymentMethod labels consistently WITHOUT ever resetting paid bills to unpaid or deleting Midtrans records
  sppBills.forEach(b => {
    if (b.paymentMethod && b.paymentMethod.toLowerCase().includes("midtrans")) {
      const formatted = formatMidtransPaymentMethod(b.paymentMethod);
      if (b.paymentMethod !== formatted) {
        b.paymentMethod = formatted;
        changed = true;
      }
    }
  });

  miscBills.forEach(b => {
    if (b.paymentMethod && b.paymentMethod.toLowerCase().includes("midtrans")) {
      const formatted = formatMidtransPaymentMethod(b.paymentMethod);
      if (b.paymentMethod !== formatted) {
        b.paymentMethod = formatted;
        changed = true;
      }
    }
  });

  savingsTransactions.forEach(t => {
    if (t.paymentMethod && t.paymentMethod.toLowerCase().includes("midtrans")) {
      const formatted = formatMidtransPaymentMethod(t.paymentMethod);
      if (t.paymentMethod !== formatted) {
        t.paymentMethod = formatted;
        changed = true;
      }
    }
  });

  midtransTransactions.forEach(mt => {
    if (mt.paymentType) {
      const formatted = formatMidtransPaymentMethod(mt.paymentType);
      if (mt.paymentType !== formatted) {
        mt.paymentType = formatted;
        changed = true;
      }
    }
    if (mt.description && (mt.description.includes("(Midtrans QRIS)") || mt.description.includes("(qris)"))) {
      mt.description = mt.description.replace(/\(Midtrans QRIS\)/g, "(QRIS)").replace(/\(qris\)/g, "(QRIS)");
      changed = true;
    }
  });

  return changed;
}

function loadState() {
  // Penyimpanan lokal (data_store.json) dinonaktifkan sesuai instruksi pengguna.
  // Aplikasi murni menggunakan database MySQL tanpa membaca/menulis file lokal.
  return false;
}

function normalizeJournalTeacherIds() {
  try {
    const nameToIdMap = new Map<string, string>();
    const userToIdMap = new Map<string, string>();

    [...subjectTeachers, ...homeroomTeachers].forEach(t => {
      if (t.name && t.id) nameToIdMap.set(t.name.trim().toLowerCase(), t.id);
      if ((t as any).username && t.id) userToIdMap.set((t as any).username.trim().toLowerCase(), t.id);
    });

    let changed = false;
    teachingJournals.forEach(j => {
      const tName = j.teacherName ? j.teacherName.trim().toLowerCase() : '';
      const uName = (j as any).username ? (j as any).username.trim().toLowerCase() : '';
      const targetId = nameToIdMap.get(tName) || userToIdMap.get(uName);
      if (targetId && j.teacherId !== targetId) {
        j.teacherId = targetId;
        changed = true;
      }

      // Normalize attendance array (handle legacy attendanceData or undefined)
      if (!Array.isArray(j.attendance)) {
        if (Array.isArray((j as any).attendanceData)) {
          j.attendance = (j as any).attendanceData;
          changed = true;
        } else {
          j.attendance = [];
          changed = true;
        }
      }
    });

    if (changed) {
      saveState();
    }
  } catch (e) {
    console.error("Error normalizing journal teacher IDs:", e);
  }
}

function isAutoAbsentJournalRecord(j: any): boolean {
  if (!j) return true;
  const idStr = String(j.id || "").trim();
  const topicStr = String(j.topic || "").trim().toLowerCase();
  const notesStr = String(j.notes || "").trim().toLowerCase();
  return (
    idStr.startsWith("tj-absent-") ||
    topicStr.startsWith("tidak hadir (guru tidak mengisi jurnal kbm") ||
    (notesStr === "tidak hadir" && (!Array.isArray(j.attendance) || j.attendance.length === 0))
  );
}

function normalizeSubjectKeyForSync(raw?: string): string {
  if (!raw) return "";
  const s = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (s === "b. indonesia" || s === "bhs indonesia" || s === "bahasa indonesia") return "bahasa indonesia";
  if (s === "b. inggris" || s === "bhs inggris" || s === "bahasa inggris") return "bahasa inggris";
  if (s === "b. jawa" || s === "bhs jawa" || s === "bahasa jawa") return "bahasa jawa";
  if (s === "ipa" || s === "ilmu pengetahuan alam") return "ipa";
  if (s === "ips" || s === "ilmu pengetahuan sosial") return "ips";
  if (s === "pjok" || s === "penjas" || s === "pendidikan jasmani olahraga dan kesehatan" || s === "pendidikan jasmani, olahraga, dan kesehatan") return "pjok";
  if (s === "pai" || s === "pendidikan agama islam" || s === "pendidikan agama islam dan budi pekerti" || s === "pai & bp") return "pai";
  if (s === "pkn" || s === "ppkn" || s === "pendidikan pancasila" || s === "pendidikan pancasila dan kewarganegaraan") return "pendidikan pancasila";
  if (s === "tik" || s === "informatika") return "informatika";
  if (s === "sbk" || s === "seni" || s === "seni budaya" || s === "seni dan budaya") return "seni budaya";
  if (s === "aswaja" || s === "ke-nu-an" || s === "pendidikan aswaja dan ke-nu-an") return "aswaja";
  return s;
}

function reconcileAndDeduplicateAttendanceAndJournals() {
  try {
    // 1. Filter out auto-absent placeholder bloat from teachingJournals
    const realJournals = teachingJournals.filter(j => !isAutoAbsentJournalRecord(j));
    if (realJournals.length !== teachingJournals.length) {
      teachingJournals.length = 0;
      teachingJournals.push(...realJournals);
    }

    // Build fast student lookup maps
    const studentById = new Map<string, Student>();
    const studentByNis = new Map<string, Student>();
    const studentByClassAndName = new Map<string, Student>();
    const studentByNameOnly = new Map<string, Student>();

    students.forEach(s => {
      if (s.id) {
        studentById.set(s.id, s);
        studentById.set(s.id.toLowerCase(), s);
      }
      if (s.nis) {
        studentByNis.set(String(s.nis).trim(), s);
      }
      if (s.name) {
        const cleanName = s.name.trim().toLowerCase();
        studentByNameOnly.set(cleanName, s);
        if (s.class) {
          studentByClassAndName.set(`${s.class.trim().toUpperCase()}_${cleanName}`, s);
        }
      }
    });

    const resolveStudent = (studentId?: string, studentName?: string, className?: string): Student | undefined => {
      if (studentId) {
        const byId = studentById.get(studentId) || studentById.get(studentId.toLowerCase()) || studentByNis.get(studentId);
        if (byId) return byId;
      }
      if (studentName) {
        const cleanName = studentName.trim().toLowerCase();
        if (className) {
          const byClsName = studentByClassAndName.get(`${className.trim().toUpperCase()}_${cleanName}`);
          if (byClsName) return byClsName;
        }
        const byName = studentByNameOnly.get(cleanName);
        if (byName) return byName;
      }
      return undefined;
    };

    // 2. Deduplicate attendanceLogs by (canonicalStudentId, normDate) and merge subjectNotes
    const logByStudentDate = new Map<string, AttendanceLog>();
    const duplicateLogIdsToDelete: string[] = [];
    const logsToPersistMap = new Map<string, AttendanceLog>();

    for (const log of attendanceLogs) {
      const normDate = (log.date || "").substring(0, 10);
      if (!normDate) continue;
      const st = resolveStudent(log.studentId, log.studentName, log.className);
      const canonicalStudentId = st ? st.id : log.studentId;
      if (!canonicalStudentId) continue;

      log.studentId = canonicalStudentId;
      log.date = normDate;
      if (st?.name && (!log.studentName || log.studentName.startsWith("Siswa (std-"))) {
        log.studentName = st.name;
      }
      if (st?.class && !log.className) {
        log.className = st.class;
      }

      const key = `${canonicalStudentId}_${normDate}`;
      const existing = logByStudentDate.get(key);
      if (!existing) {
        logByStudentDate.set(key, log);
      } else {
        // Merge duplicate log into existing
        if (log.id && log.id !== existing.id) {
          duplicateLogIdsToDelete.push(log.id);
        }
        if (log.homeroomRecorded !== false) {
          existing.homeroomRecorded = true;
        }
        if (existing.status === "Hadir" && log.status && log.status !== "Hadir") {
          existing.status = log.status;
        }
        if (!existing.notes && log.notes) {
          existing.notes = log.notes;
        }
        if (Array.isArray(log.subjectNotes) && log.subjectNotes.length > 0) {
          if (!Array.isArray(existing.subjectNotes)) {
            existing.subjectNotes = [];
          }
          for (const sn of log.subjectNotes) {
            if (!sn || !sn.subject) continue;
            const snKey = normalizeSubjectKeyForSync(sn.subject);
            const idx = existing.subjectNotes.findIndex(
              (eSn: any) => normalizeSubjectKeyForSync(eSn?.subject) === snKey
            );
            if (idx === -1) {
              existing.subjectNotes.push({
                ...sn,
                homeroomRecorded: existing.homeroomRecorded !== false
              });
            } else if ((!existing.subjectNotes[idx].notes && sn.notes) || (existing.subjectNotes[idx].status === "Hadir" && sn.status !== "Hadir")) {
              existing.subjectNotes[idx] = {
                ...sn,
                homeroomRecorded: existing.homeroomRecorded !== false
              };
            }
          }
        }
        logsToPersistMap.set(existing.id, existing);
      }
    }

    if (duplicateLogIdsToDelete.length > 0) {
      attendanceLogs.length = 0;
      attendanceLogs.push(...Array.from(logByStudentDate.values()));
      directDeleteEntitiesBatchFromMysql("attendance", duplicateLogIdsToDelete).catch(() => {});
    }

    // 3. Backfill all real teachingJournals attendance into attendanceLogs.subjectNotes
    for (const j of teachingJournals) {
      if (isAutoAbsentJournalRecord(j)) continue;
      const normDate = (j.date || "").substring(0, 10);
      const resolvedSubject = (j.subject || "").trim();
      const resolvedClass = (j.className || "").trim();
      if (!normDate || !resolvedSubject || !Array.isArray(j.attendance) || j.attendance.length === 0) continue;

      const subjKey = normalizeSubjectKeyForSync(resolvedSubject);

      for (const studentAtt of j.attendance) {
        if (!studentAtt) continue;
        const st = resolveStudent(studentAtt.studentId, studentAtt.studentName, resolvedClass);
        const targetStudentId = st ? st.id : studentAtt.studentId;
        if (!targetStudentId) continue;

        const targetName = st?.name || studentAtt.studentName || "";
        const targetClass = st?.class || resolvedClass;
        const key = `${targetStudentId}_${normDate}`;
        let existingLog = logByStudentDate.get(key);

        const newSubNote = {
          subject: resolvedSubject,
          teacherName: j.teacherName || "",
          status: studentAtt.status || "Hadir",
          notes: studentAtt.notes || ""
        };

        if (existingLog) {
          if (!Array.isArray(existingLog.subjectNotes)) {
            existingLog.subjectNotes = [];
          }
          const hasSubj = existingLog.subjectNotes.some(
            (sn: any) => normalizeSubjectKeyForSync(sn?.subject) === subjKey
          );
          if (!hasSubj) {
            const wasHomeroomRecorded = existingLog.homeroomRecorded !== false;
            existingLog.subjectNotes.push({
              ...newSubNote,
              homeroomRecorded: wasHomeroomRecorded
            });
            logsToPersistMap.set(existingLog.id, existingLog);
          }
        } else {
          const createdLog: AttendanceLog = {
            id: `att-sync-${normDate}-${targetStudentId.replace(/[^a-zA-Z0-9]/g, "").slice(-10)}`,
            studentId: targetStudentId,
            studentName: targetName,
            className: targetClass,
            date: normDate,
            status: "Hadir",
            notes: "",
            homeroomRecorded: false,
            subjectNotes: [{ ...newSubNote, homeroomRecorded: false }]
          };
          attendanceLogs.push(createdLog);
          logByStudentDate.set(key, createdLog);
          logsToPersistMap.set(createdLog.id, createdLog);
        }
      }
    }

    if (logsToPersistMap.size > 0) {
      const batchToSave = Array.from(logsToPersistMap.values());
      console.log(`[Attendance Sync] Backfilled/merged ${batchToSave.length} attendance logs from teaching journals.`);
      persistEntities("attendance", batchToSave).catch(err =>
        console.error("[Attendance Sync Persist Error]:", err)
      );
    }
  } catch (err) {
    console.error("Error in reconcileAndDeduplicateAttendanceAndJournals:", err);
  }
}

async function refreshConfigsFromMysql(): Promise<void> {
  try {
    const configs = await getAllConfigsFromMysql();
    if (!configs || typeof configs !== "object") return;
    if (configs.sppRates) Object.assign(sppRates, configs.sppRates);
    if (configs.salaryConfig) Object.assign(salaryConfig, configs.salaryConfig);
    if (configs.schoolIdentity) Object.assign(schoolIdentity, configs.schoolIdentity);
    if (configs.midtransConfig) Object.assign(midtransConfig, configs.midtransConfig);
    if (configs.whatsappConfig) Object.assign(whatsappConfig, configs.whatsappConfig);
    if (configs.treasurerConfig) Object.assign(treasurerConfig, configs.treasurerConfig);
    if (configs.principalConfig) Object.assign(principalConfig, configs.principalConfig);
    if (configs.sarprasConfig) Object.assign(sarprasConfig, configs.sarprasConfig);
    if (configs.bkConfig) Object.assign(bkConfig, configs.bkConfig);
    if (configs.curriculumConfig) Object.assign(curriculumConfig, configs.curriculumConfig);
    if (configs.adminConfig) Object.assign(adminConfig, configs.adminConfig);
    if (configs.spmbConfig) Object.assign(spmbConfig, configs.spmbConfig);
    if (configs.reportReleaseConfig) {
      const needsUpgrade = applyAuthoritativeReportReleaseConfig(configs.reportReleaseConfig);
      if (needsUpgrade) {
        saveConfigToMysql("reportReleaseConfig", reportReleaseConfig).catch(() => {});
      }
    }
    if (configs.backupConfig) Object.assign(backupConfig, configs.backupConfig);
  } catch (err) {
    // Non-blocking fallback to in-memory state
  }
}

function applyDataFromMysql(pulledData: any) {
  if (!pulledData || typeof pulledData !== "object") return false;

  try {
    if (Array.isArray(pulledData.students) && pulledData.students.length > 0) {
      students.length = 0;
      pulledData.students.forEach((s: Student) => {
        if (s.email && s.email.includes("example.org")) {
          s.email = s.email.replace("example.org", "smpmaarifnu.sch.id");
        }
        if (!s.password && s.nis) {
          s.password = s.nis.toString().trim();
        }
        students.push(s);
      });
    }

    // 0. Update voided payments registry from MySQL
    if (Array.isArray(pulledData.voidedPayments) && pulledData.voidedPayments.length > 0) {
      voidedPayments.length = 0;
      voidedPayments.push(...pulledData.voidedPayments);
    }
    const voidedBillIds = new Set(voidedPayments.map(v => v.billId).filter(Boolean));
    const voidedOrderIds = new Set(voidedPayments.map(v => v.orderId).filter(Boolean));

    if (Array.isArray(pulledData.sppBills)) {
      sppBills.length = 0;
      sppBills.push(...pulledData.sppBills);
    }

    if (Array.isArray(pulledData.miscBills)) {
      miscBills.length = 0;
      miscBills.push(...pulledData.miscBills);
    }

    if (Array.isArray(pulledData.savingsTransactions)) {
      savingsTransactions.length = 0;
      const byOrderKey = new Map<string, SavingsTransaction[]>();
      const noOrderTxs: SavingsTransaction[] = [];

      for (const rawTx of pulledData.savingsTransactions as SavingsTransaction[]) {
        const tx = { ...rawTx };
        if (tx.status === "success" && (tx.isVoidedByAdmin || String(tx.notes || "").includes("[DIBATALKAN ADMIN]"))) {
          tx.status = "failed";
          tx.isVoidedByAdmin = true;
        }
        const ord = String(tx.orderId || "").trim().toLowerCase();
        if (ord) {
          const key = `${tx.studentId}|${ord}`;
          if (!byOrderKey.has(key)) byOrderKey.set(key, []);
          byOrderKey.get(key)!.push(tx);
        } else {
          noOrderTxs.push(tx);
        }
      }

      const dupSavingsIdsToDelete: string[] = [];
      const dedupedWithOrder: SavingsTransaction[] = [];
      const scoreSav = (x: SavingsTransaction) => {
        let s = 0;
        const cancelled = Boolean(x.isVoidedByAdmin) || String(x.notes || "").includes("[DIBATALKAN");
        if (x.status === "success" && !cancelled) s += 100;
        if ((Number(x.amount) || 0) > 0) s += 50;
        if (String(x.id || "").startsWith("sav-pay-")) s += 10;
        return s;
      };

      for (const group of byOrderKey.values()) {
        if (group.length === 1) {
          dedupedWithOrder.push(group[0]);
          continue;
        }
        const sorted = [...group].sort((a, b) => {
          const diff = scoreSav(b) - scoreSav(a);
          if (diff !== 0) return diff;
          return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
        });
        const keeper = sorted[0];
        const extras = sorted.slice(1);
        if (!keeper.transactionId) {
          const donor = extras.find(e => e.transactionId);
          if (donor?.transactionId) keeper.transactionId = donor.transactionId;
        }
        dedupedWithOrder.push(keeper);
        for (const e of extras) {
          if (e.id) dupSavingsIdsToDelete.push(e.id);
        }
      }

      savingsTransactions.push(...noOrderTxs, ...dedupedWithOrder);
      if (dupSavingsIdsToDelete.length > 0) {
        console.log(`[SAVINGS-DEDUP] Menghapus ${dupSavingsIdsToDelete.length} duplikat transaksi tabungan berdasarkan Order ID.`);
        directDeleteEntitiesBatchFromMysql("savingsTransactions", dupSavingsIdsToDelete).catch(() => {});
      }
    }

    if (Array.isArray(pulledData.midtransTransactions) && pulledData.midtransTransactions.length > 0) {
      midtransTransactions.length = 0;
      midtransTransactions.push(...pulledData.midtransTransactions);
    }
    sanitizeMidtransAndAuditBills();

    if (Array.isArray(pulledData.notifications) && pulledData.notifications.length > 0) {
      notifications.length = 0;
      notifications.push(...pulledData.notifications);
    }

    if (Array.isArray(pulledData.attendanceLogs) && pulledData.attendanceLogs.length > 0) {
      attendanceLogs.length = 0;
      attendanceLogs.push(...pulledData.attendanceLogs);
    }

    if (Array.isArray(pulledData.homeroomTeachers) && pulledData.homeroomTeachers.length > 0) {
      homeroomTeachers.length = 0;
      pulledData.homeroomTeachers.forEach((ht: HomeroomTeacher) => {
        const authMap = AUTHORITATIVE_HOMEROOM_MAP[ht.username.toLowerCase()];
        if (authMap) {
          ht.subject = authMap.subject;
          ht.subjectId = authMap.subjectId;
          ht.subjects = [authMap.subject];
        }
        if (!ht.password) ht.password = "wali123";
        homeroomTeachers.push(ht);
      });
    }

    if (Array.isArray(pulledData.subjectTeachers)) {
      const dummyStIds = pulledData.subjectTeachers
        .filter((st: any) => isDummySubjectTeacher(st))
        .map((st: any) => String(st.id || "").trim())
        .filter(Boolean);
      if (dummyStIds.length > 0) {
        directDeleteEntitiesBatchFromMysql('subject_teacher', dummyStIds).catch(() => {});
      }
      const cleanPulledSt = pulledData.subjectTeachers.filter((st: any) => !isDummySubjectTeacher(st));
      subjectTeachers.length = 0;
      subjectTeachers.push(...cleanPulledSt);
    }

    // Ensure all homeroom teachers are synchronized into subjectTeachers
    homeroomTeachers.forEach(ht => {
      if (ht.subject) {
        const st = subjectTeachers.find(s => s.username.toLowerCase() === ht.username.toLowerCase());
        if (st) {
          st.name = ht.name;
          st.subject = ht.subject;
          st.subjectId = ht.subjectId;
          st.className = ht.className;
          if (ht.password) st.password = ht.password;
        } else {
          subjectTeachers.push({
            id: `st-sync-${ht.id}`,
            username: ht.username,
            name: ht.name,
            subject: ht.subject,
            subjectId: ht.subjectId,
            className: ht.className,
            password: ht.password || "wali123"
          });
        }
      }
    });

    if (Array.isArray(pulledData.teachingJournals) && pulledData.teachingJournals.length > 0) {
      teachingJournals.length = 0;
      pulledData.teachingJournals.forEach((j: any) => {
        if (isAutoAbsentJournalRecord(j)) return;
        if (!Array.isArray(j.attendance)) {
          j.attendance = Array.isArray(j.attendanceData) ? j.attendanceData : [];
        }
        teachingJournals.push(j);
      });
      normalizeJournalTeacherIds();
    }
    reconcileAndDeduplicateAttendanceAndJournals();

    if (Array.isArray(pulledData.studentDevelopmentLogs) && pulledData.studentDevelopmentLogs.length > 0) {
      studentDevelopmentLogs.length = 0;
      studentDevelopmentLogs.push(...pulledData.studentDevelopmentLogs);
    }

    if (Array.isArray(pulledData.studentInfractionLogs)) {
      studentInfractionLogs.length = 0;
      studentInfractionLogs.push(...pulledData.studentInfractionLogs);
    }

    if (Array.isArray(pulledData.studentCounselingLogs) && pulledData.studentCounselingLogs.length > 0) {
      studentCounselingLogs.length = 0;
      studentCounselingLogs.push(...pulledData.studentCounselingLogs);
    }

    if (Array.isArray(pulledData.classAnnouncements) && pulledData.classAnnouncements.length > 0) {
      classAnnouncements.length = 0;
      classAnnouncements.push(...pulledData.classAnnouncements);
    }

    if (Array.isArray(pulledData.classMeetingLogs) && pulledData.classMeetingLogs.length > 0) {
      classMeetingLogs.length = 0;
      classMeetingLogs.push(...pulledData.classMeetingLogs);
    }

    if (Array.isArray(pulledData.merdekaAssessments) && pulledData.merdekaAssessments.length > 0) {
      merdekaAssessments.length = 0;
      merdekaAssessments.push(...pulledData.merdekaAssessments);
    }

    if (Array.isArray(pulledData.classSchedules) && pulledData.classSchedules.length > 0) {
      classSchedules.length = 0;
      classSchedules.push(...deduplicateClassSchedules(pulledData.classSchedules));
    }

    if (Array.isArray(pulledData.principalWorkPrograms) && pulledData.principalWorkPrograms.length > 0) {
      principalWorkPrograms.length = 0;
      principalWorkPrograms.push(...pulledData.principalWorkPrograms);
    }

    if (Array.isArray(pulledData.teacherEvaluations) && pulledData.teacherEvaluations.length > 0) {
      teacherEvaluations.length = 0;
      teacherEvaluations.push(...pulledData.teacherEvaluations);
    }

    if (Array.isArray(pulledData.infractionRules)) {
      infractionRules.length = 0;
      infractionRules.push(...pulledData.infractionRules);
    }

    if (Array.isArray(pulledData.sarprasItems) && pulledData.sarprasItems.length > 0) {
      sarprasItems.length = 0;
      sarprasItems.push(...pulledData.sarprasItems);
    }

    if (Array.isArray(pulledData.sarprasProposals) && pulledData.sarprasProposals.length > 0) {
      sarprasProposals.length = 0;
      sarprasProposals.push(...pulledData.sarprasProposals);
    }

    if (Array.isArray(pulledData.sarprasLoans) && pulledData.sarprasLoans.length > 0) {
      sarprasLoans.length = 0;
      sarprasLoans.push(...pulledData.sarprasLoans);
    }

    if (Array.isArray(pulledData.teacherSalaries) && pulledData.teacherSalaries.length > 0) {
      teacherSalaries.length = 0;
      teacherSalaries.push(...pulledData.teacherSalaries);
    }

    if (Array.isArray(pulledData.treasurerTransactions) && pulledData.treasurerTransactions.length > 0) {
      treasurerTransactions.length = 0;
      treasurerTransactions.push(...pulledData.treasurerTransactions);
    }

    if (Array.isArray(pulledData.spmbCandidates) && pulledData.spmbCandidates.length > 0) {
      // Database MySQL adalah Primary Authoritative Database - data dari MySQL selalu menjadi acuan utama
      // tanpa ditimpa oleh cache atau file lokal
      spmbCandidates.length = 0;
      spmbCandidates.push(...pulledData.spmbCandidates);
    }

    if (Array.isArray(pulledData.curriculumSubjects)) {
      curriculumSubjects.length = 0;
      curriculumSubjects.push(...pulledData.curriculumSubjects);
    }

    if (Array.isArray(pulledData.curriculumTpDescriptions)) {
      curriculumTpDescriptions.length = 0;
      curriculumTpDescriptions.push(...pulledData.curriculumTpDescriptions);
    }

    if (Array.isArray(pulledData.sharedLearningObjectives)) {
      const genuineTps = pulledData.sharedLearningObjectives.filter((tp: any) => {
        const isDummySeed = tp.id && tp.id.startsWith('tp-mapel-') && !tp.id.includes('ganjil') && !tp.id.includes('genap');
        return !isDummySeed;
      });
      sharedLearningObjectives.length = 0;
      sharedLearningObjectives.push(...genuineTps);
    }

    // Authoritative savings balance updates
    applyAuthoritativeSavingsBalances(students);

    // Apply application configs if present
    if (pulledData.configs) {
      if (pulledData.configs.sppRates) Object.assign(sppRates, pulledData.configs.sppRates);
      if (pulledData.configs.salaryConfig) Object.assign(salaryConfig, pulledData.configs.salaryConfig);
      if (pulledData.configs.schoolIdentity) Object.assign(schoolIdentity, pulledData.configs.schoolIdentity);
      if (pulledData.configs.midtransConfig) Object.assign(midtransConfig, pulledData.configs.midtransConfig);
      if (pulledData.configs.whatsappConfig) Object.assign(whatsappConfig, pulledData.configs.whatsappConfig);
      if (pulledData.configs.treasurerConfig) Object.assign(treasurerConfig, pulledData.configs.treasurerConfig);
      if (pulledData.configs.principalConfig) Object.assign(principalConfig, pulledData.configs.principalConfig);
      if (pulledData.configs.sarprasConfig) Object.assign(sarprasConfig, pulledData.configs.sarprasConfig);
      if (pulledData.configs.bkConfig) Object.assign(bkConfig, pulledData.configs.bkConfig);
      if (pulledData.configs.curriculumConfig) Object.assign(curriculumConfig, pulledData.configs.curriculumConfig);
      if (pulledData.configs.adminConfig) Object.assign(adminConfig, pulledData.configs.adminConfig);
      if (pulledData.configs.spmbConfig) Object.assign(spmbConfig, pulledData.configs.spmbConfig);
      if (pulledData.configs.reportReleaseConfig) {
        const needsUpgrade = applyAuthoritativeReportReleaseConfig(pulledData.configs.reportReleaseConfig);
        if (needsUpgrade) {
          saveConfigToMysql("reportReleaseConfig", reportReleaseConfig).catch(() => {});
        }
      }
      if (pulledData.configs.backupConfig) Object.assign(backupConfig, pulledData.configs.backupConfig);
    }

    // Hanya lakukan seeding awal Bank TP dari curriculumTpDescriptions apabila Bank TP masih benar-benar kosong
    // DAN belum pernah ada penghapusan atau perubahan kode TP oleh Waka Kurikulum.
    if (
      sharedLearningObjectives.length === 0 &&
      curriculumTpDescriptions.length > 0 &&
      getDeletedTpTombstones().length === 0 &&
      getReplacedTpCodes().length === 0
    ) {
      const genuineFromCurriculum = generateSeedSharedTps(curriculumSubjects, curriculumTpDescriptions);
      if (genuineFromCurriculum.length > 0) {
        sharedLearningObjectives.push(...genuineFromCurriculum);
      }
    }

    // Jalankan pembersihan & rekonsiliasi Bank TP otomatis saat sinkronisasi MySQL
    // PENTING: cleanAssessments = false agar startup TIDAK PERNAH menghapus/mengosongkan nilai siswa pada merdekaAssessments!
    reconcileAndCleanDeletedAndDuplicateTps({ persistToMysql: true, cleanAssessments: false }).then(async (stats) => {
      const totalCleaned =
        stats.removedDummyTps +
        stats.removedTombstonedTps +
        stats.removedDuplicateTps +
        stats.cleanedTpLevelSlots;
      if (totalCleaned > 0) {
        console.log("[TP Reconcile Startup] Pembersihan Bank TP otomatis selesai (nilai penilaian terlindungi):", stats);
      }

      // Pemulihan otomatis non-destruktif: kembalikan data/slot penilaian yang hilang dari snapshot backup disk (hanya mengisi yang kosong, tidak menimpa nilai terbaru)
      try {
        const rec = await recoverMissingAssessmentsFromBackups({ persistToMysql: true, dryRun: false });
        if (rec.addedRecords > 0 || rec.healedRecords > 0) {
          console.log(`[Auto-Recovery Penilaian Startup] Berhasil memulihkan ${rec.addedRecords} record penilaian hilang dan memperbaiki ${rec.healedRecords} record (${rec.restoredSlots} slot nilai TP/PTS/PAS) dari ${rec.scannedBackups} arsip backup!`);
        }
      } catch (recErr) {
        console.warn("[Auto-Recovery Penilaian Startup] Gagal memindai arsip backup:", recErr);
      }
    }).catch((err) => {
      console.warn("[TP Reconcile Startup] Gagal membersihkan TP otomatis:", err);
    });

    // Reconcile settled Midtrans transactions against SPP and Misc bills so any settled Midtrans record permanently keeps its bill PAID
    const reconciledSppFromMidtrans: SppBill[] = [];
    const reconciledMiscFromMidtrans: MiscBill[] = [];
    midtransTransactions.forEach(mt => {
      if (mt.transactionStatus === "settlement" || mt.transactionStatus === "capture") {
        const cleanOrd = (mt.orderId || "").trim();
        const cleanTx = (mt.transactionId || "").trim();
        if (!cleanOrd && !cleanTx) return;
        if (cleanOrd && voidedOrderIds.has(cleanOrd)) return;

        const paidTime = mt.settlementTime || mt.transactionTime || mt.updatedAt || new Date().toISOString();
        const payMethod = formatMidtransPaymentMethod(mt.paymentType || "Midtrans");

        if (cleanOrd && cleanOrd.toUpperCase().startsWith("ORD-WAIVED")) return;

        sppBills.forEach(b => {
          if (b.isVoidedByAdmin || voidedBillIds.has(b.id)) return;
          const isManualWaived =
            b.status === "waived" ||
            Boolean(b.achievementType) ||
            Boolean(b.achievementDetail) ||
            Boolean(b.orderId && b.orderId.toUpperCase().startsWith("ORD-WAIVED")) ||
            Boolean(b.paymentMethod && b.paymentMethod.toLowerCase().includes("bebas spp"));
          if (isManualWaived) {
            if (b.status !== "waived") {
              b.status = "waived";
              reconciledSppFromMidtrans.push(b);
            }
            return;
          }
          const matchOrd = cleanOrd && b.orderId === cleanOrd;
          const matchTx = cleanTx && b.transactionId === cleanTx;
          if ((matchOrd || matchTx) && b.status !== "paid") {
            b.status = "paid";
            b.paidAt = b.paidAt || paidTime;
            b.paymentMethod = b.paymentMethod || payMethod;
            if (cleanOrd && !b.orderId) b.orderId = cleanOrd;
            if (cleanTx && !b.transactionId) b.transactionId = cleanTx;
            reconciledSppFromMidtrans.push(b);
          }
        });

        miscBills.forEach(m => {
          if (m.isVoidedByAdmin || voidedBillIds.has(m.id)) return;
          const matchOrd = cleanOrd && m.orderId === cleanOrd;
          const matchTx = cleanTx && m.transactionId === cleanTx;
          if ((matchOrd || matchTx) && m.status !== "paid") {
            m.status = "paid";
            m.paidAt = m.paidAt || paidTime;
            m.paymentMethod = m.paymentMethod || payMethod;
            if (cleanOrd && !m.orderId) m.orderId = cleanOrd;
            if (cleanTx && !m.transactionId) m.transactionId = cleanTx;
            reconciledMiscFromMidtrans.push(m);
          }
        });
      }
    });

    if (reconciledSppFromMidtrans.length > 0) {
      persistEntities("sppBills", reconciledSppFromMidtrans).catch(() => {});
    }
    if (reconciledMiscFromMidtrans.length > 0) {
      persistEntities("miscBills", reconciledMiscFromMidtrans).catch(() => {});
    }

    // Backfill midtransTransactions from any paid bills that aren't yet in midtransTransactions
    autoSyncHistoricalMidtransTransactions();

    isMysqlHydrated = true;
    console.log("[MySQL Sync] Data dan pengaturan dari database MySQL berhasil dimuat secara permanen.");
    ensureSchedulesAcademicYear();
    return true;
  } catch (err) {
    console.error("Gagal menerapkan data dari MySQL:", err);
    return false;
  }
}

function ensureSchedulesAcademicYear() {
  try {
    const activeAy = (schoolIdentity as any)?.activeAcademicYear || '2026/2027';
    if (classSchedules.length > 0) {
      const hasActive = classSchedules.some(s => s.academicYear === activeAy);
      if (!hasActive) {
        console.log(`[SCHEDULES] Populating active academic year ${activeAy} from baseline schedules (${classSchedules.length} items)`);
        const clonedActive = classSchedules.map((s, idx) => ({
          ...s,
          id: `sch-active-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 4)}`,
          academicYear: activeAy,
          createdAt: new Date().toISOString()
        }));
        classSchedules.push(...clonedActive);
        saveState();
        directSaveEntitiesBatchToMysql("schedule", clonedActive).catch(() => {});
      }
    }
  } catch (err) {
    console.warn("Notice in ensureSchedulesAcademicYear:", err);
  }
}

loadMysqlConfig();
// Bersihkan file penyimpanan lokal lama jika ada; seluruh state dimuat langsung dari MySQL saat startServer()
loadState();

// SSE Client list
let sseClients: any[] = [];

// Helper function to send Real-time events
function broadcastNotification(notification: RealtimeNotification) {
  notifications.unshift(notification);
  sseClients.forEach(client => {
    try {
      client.res.write(`data: ${JSON.stringify(notification)}\n\n`);
    } catch (err) {
      console.error("SSE broadcast client write failed", err);
    }
  });
}

// Global WhatsApp Notification Dispatching Helper
async function sendWhatsappNotification(phoneNumber: string, message: string): Promise<boolean> {
  if (!whatsappConfig.enabled) {
    console.log(`[WA DISABLED] to ${phoneNumber}: "${message}"`);
    return false;
  }
  
  const token = whatsappConfig.token;
  if (!token) {
    console.log(`[WA MISSING TOKEN] Can't send to ${phoneNumber}: "${message}"`);
    return false;
  }
  
  // Format phone number
  let formattedPhone = (phoneNumber || "").replace(/[^0-9]/g, "");
  if (formattedPhone.startsWith("0")) {
    formattedPhone = "62" + formattedPhone.slice(1);
  }
  
  if (!formattedPhone) {
    console.log("[WA INVALID PHONE] No valid digits in phone number");
    return false;
  }

  console.log(`[WA OUTBOX] Sending via ${whatsappConfig.provider} to ${formattedPhone}...`);
  
  try {
    let url = whatsappConfig.baseUrl || "https://api.fonnte.com/send";
    let headers: Record<string, string> = {};
    let body: any = null;

    if (whatsappConfig.provider === "Fonnte") {
      url = "https://api.fonnte.com/send";
      headers = {
        "Authorization": token
      };
      const params = new URLSearchParams();
      params.append("target", formattedPhone);
      params.append("message", message);
      body = params.toString();
      headers["Content-Type"] = "application/x-www-form-urlencoded";
    } else if (whatsappConfig.provider === "Wablas") {
      url = whatsappConfig.baseUrl || "https://api.wablas.com/api/send-message";
      headers = {
        "Authorization": token,
        "Content-Type": "application/json"
      };
      body = JSON.stringify({
        phone: formattedPhone,
        message: message
      });
    } else if (whatsappConfig.provider === "Whacenter") {
      url = "https://tools.whacenter.com/api/send";
      headers = {
        "Content-Type": "application/x-www-form-urlencoded"
      };
      const params = new URLSearchParams();
      params.append("device_id", whatsappConfig.sender || token);
      params.append("number", formattedPhone);
      params.append("message", message);
      body = params.toString();
    } else {
      // General Custom / JSON POST
      headers = {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
      };
      body = JSON.stringify({
        to: formattedPhone,
        message: message,
        sender: whatsappConfig.sender || undefined
      });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000); // 6 seconds timeout

    const res = await fetch(url, {
      method: "POST",
      headers,
      body,
      signal: controller.signal
    });

    clearTimeout(timeoutId);
    const data = await res.text();
    console.log(`[WA STATUS] ${res.status} Response:`, data);
    return res.ok;
  } catch (error: any) {
    console.error("[WA ERROR] failed to send message:", error.message || error);
    return false;
  }
}

// =========================================================================
// --- SHARED TP RECONCILIATION, TOMBSTONE & CLEANUP ENGINE (MODULE-LEVEL) ---
// =========================================================================
interface DeletedTpTombstone {
  id?: string;
  code?: string;
  subjectId: string;
  subjectName: string;
  gradeLevel: string;
  semester: string;
  tpNumber?: number;
  title: string;
  deletedAt: string;
}

interface ReplacedTpCodeRecord {
  oldCode: string;
  newCode: string;
  targetId: string;
  subjectId: string;
  gradeLevel: string;
  semester: string;
  replacedAt: string;
}

interface TpCleanupStats {
  removedDummyTps: number;
  removedTombstonedTps: number;
  removedDuplicateTps: number;
  cleanedTpLevelSlots: number;
  cleanedAssessmentRecords: number;
  cleanedAssessmentSlots: number;
}

function normalizeTpText(v?: string | null): string {
  return String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function extractGradeDigit(v?: string | null): string {
  const s = String(v || '').trim();
  const m = s.match(/\d+/);
  return m ? m[0] : s;
}

function extractTpNumberFromCode(code?: string | null): number | null {
  const clean = String(code || '').trim();
  if (!clean) return null;
  const m = clean.match(/\.(\d+)$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 1 && n <= 20 ? n : null;
}

function extractDescSubjectName(desc: CurriculumTpDescription): string {
  let subRaw = String(desc?.subject || '').trim();
  if (!subRaw && desc?.id) {
    const m = desc.id.match(/^tpl-\d+-([a-z0-9_]+)-(ganjil|genap)/i);
    if (m) {
      subRaw = m[1].replace(/_/g, ' ');
    }
  }
  return subRaw.trim();
}

function resolveCanonicalTpSubject(subjectId?: string | null, subjectName?: string | null): { id: string; name: string; code: string } {
  const rawId = String(subjectId || '').trim().toLowerCase();
  const rawName = String(subjectName || '').trim().toLowerCase();

  const matched = curriculumSubjects.find(s => {
    const sId = String(s.id || '').trim().toLowerCase();
    const sName = String(s.name || '').trim().toLowerCase();
    const sCode = String(s.code || '').trim().toLowerCase();
    if (rawId && sId === rawId) return true;
    if (rawName && (sName === rawName || sCode === rawName || sId === rawName)) return true;
    if (rawName.length >= 3 && sName.length >= 3 && (sName.includes(rawName) || rawName.includes(sName))) return true;
    return false;
  });

  if (matched) {
    return { id: matched.id, name: matched.name, code: matched.code };
  }

  const fallbackId = rawId || `mapel-${rawName.replace(/[^a-z0-9]/g, '') || 'umum'}`;
  const fallbackName = String(subjectName || subjectId || 'Mata Pelajaran').trim();
  const fallbackCode = fallbackName.slice(0, 4).toUpperCase();
  return { id: fallbackId, name: fallbackName, code: fallbackCode };
}

function getTpScopeKey(subjectId?: string | null, subjectName?: string | null, gradeLevel?: string | null, semester?: string | null): string {
  const canonical = resolveCanonicalTpSubject(subjectId, subjectName);
  const g = extractGradeDigit(gradeLevel || '7');
  const sem = String(semester || 'Ganjil').trim().toLowerCase();
  return `${canonical.id.toLowerCase()}|${g}|${sem}`;
}

function isSameTpSubjectRef(
  a: { subjectId?: string; subjectName?: string; subject?: string },
  b: { subjectId?: string; subjectName?: string; subject?: string }
): boolean {
  const ca = resolveCanonicalTpSubject(a.subjectId, a.subjectName || a.subject);
  const cb = resolveCanonicalTpSubject(b.subjectId, b.subjectName || b.subject);
  if (ca.id.toLowerCase() === cb.id.toLowerCase()) return true;
  const na = normalizeTpText(ca.name);
  const nb = normalizeTpText(cb.name);
  if (na && nb && (na === nb || (na.length >= 3 && nb.length >= 3 && (na.includes(nb) || nb.includes(na))))) {
    return true;
  }
  return false;
}

function getDeletedTpTombstones(): DeletedTpTombstone[] {
  if (!Array.isArray((curriculumConfig as any).deletedSharedTps)) {
    (curriculumConfig as any).deletedSharedTps = [];
  }
  return (curriculumConfig as any).deletedSharedTps as DeletedTpTombstone[];
}

function getReplacedTpCodes(): ReplacedTpCodeRecord[] {
  if (!Array.isArray((curriculumConfig as any).replacedSharedTpCodes)) {
    (curriculumConfig as any).replacedSharedTpCodes = [];
  }
  return (curriculumConfig as any).replacedSharedTpCodes as ReplacedTpCodeRecord[];
}

function recordDeletedTpTombstone(tp: Partial<SharedLearningObjective>) {
  const list = getDeletedTpTombstones();
  const canonical = resolveCanonicalTpSubject(tp.subjectId, tp.subjectName);
  const gradeLevel = extractGradeDigit(tp.gradeLevel || '7');
  const semester = String(tp.semester || 'Ganjil').trim();
  const cleanCode = String(tp.code || '').trim().toUpperCase();
  const cleanTitle = String(tp.title || '').trim();
  const nowIso = new Date().toISOString();

  const existsIdx = list.findIndex(item =>
    isSameTpSubjectRef(item, { subjectId: canonical.id, subjectName: canonical.name }) &&
    extractGradeDigit(item.gradeLevel) === gradeLevel &&
    String(item.semester || 'Ganjil').trim().toLowerCase() === semester.toLowerCase() &&
    ((cleanCode && String(item.code || '').trim().toUpperCase() === cleanCode) ||
     (cleanTitle && normalizeTpText(item.title) === normalizeTpText(cleanTitle)))
  );

  const entry: DeletedTpTombstone = {
    id: tp.id,
    code: cleanCode || undefined,
    subjectId: canonical.id,
    subjectName: canonical.name,
    gradeLevel,
    semester,
    tpNumber: tp.tpNumber !== undefined ? Number(tp.tpNumber) : undefined,
    title: cleanTitle,
    deletedAt: nowIso
  };

  if (existsIdx > -1) {
    list[existsIdx] = entry;
  } else {
    list.unshift(entry);
    if (list.length > 500) list.length = 500;
  }
}

function recordReplacedTpCode(oldCode: string, newCode: string, tp: SharedLearningObjective) {
  const cleanOld = String(oldCode || '').trim().toUpperCase();
  const cleanNew = String(newCode || '').trim().toUpperCase();
  if (!cleanOld || !cleanNew || cleanOld === cleanNew) return;

  const list = getReplacedTpCodes();
  const canonical = resolveCanonicalTpSubject(tp.subjectId, tp.subjectName);
  const gradeLevel = extractGradeDigit(tp.gradeLevel || '7');
  const semester = String(tp.semester || 'Ganjil').trim();
  const nowIso = new Date().toISOString();

  const existingIdx = list.findIndex(r =>
    r.oldCode.toUpperCase() === cleanOld &&
    isSameTpSubjectRef(r, { subjectId: canonical.id, subjectName: canonical.name }) &&
    extractGradeDigit(r.gradeLevel) === gradeLevel &&
    String(r.semester || 'Ganjil').trim().toLowerCase() === semester.toLowerCase()
  );

  const rec: ReplacedTpCodeRecord = {
    oldCode: cleanOld,
    newCode: cleanNew,
    targetId: tp.id,
    subjectId: canonical.id,
    gradeLevel,
    semester,
    replacedAt: nowIso
  };

  if (existingIdx > -1) {
    list[existingIdx] = rec;
  } else {
    list.unshift(rec);
    if (list.length > 500) list.length = 500;
  }
}

function clearMatchingTombstonesForTp(tp: Partial<SharedLearningObjective>) {
  const list = getDeletedTpTombstones();
  if (list.length === 0) return;
  const canonical = resolveCanonicalTpSubject(tp.subjectId, tp.subjectName);
  const gradeLevel = extractGradeDigit(tp.gradeLevel || '7');
  const semLower = String(tp.semester || 'Ganjil').trim().toLowerCase();
  const cleanCode = String(tp.code || '').trim().toUpperCase();
  const normTitle = normalizeTpText(tp.title);

  for (let i = list.length - 1; i >= 0; i--) {
    const item = list[i];
    const sameScope =
      isSameTpSubjectRef(item, { subjectId: canonical.id, subjectName: canonical.name }) &&
      extractGradeDigit(item.gradeLevel) === gradeLevel &&
      String(item.semester || 'Ganjil').trim().toLowerCase() === semLower;
    if (!sameScope) continue;

    const codeMatch = Boolean(cleanCode && item.code && item.code.trim().toUpperCase() === cleanCode);
    const titleMatch = Boolean(normTitle.length >= 5 && normalizeTpText(item.title) === normTitle);
    const idMatch = Boolean(tp.id && item.id && tp.id === item.id);
    if (codeMatch || titleMatch || idMatch) {
      list.splice(i, 1);
    }
  }
}

function matchesDeletedTpTombstone(candidate: {
  id?: string;
  code?: string;
  subjectId?: string;
  subjectName?: string;
  subject?: string;
  gradeLevel?: string;
  semester?: string;
  title?: string;
}): boolean {
  const list = getDeletedTpTombstones();
  if (list.length === 0) return false;
  const candGrade = extractGradeDigit(candidate.gradeLevel || '');
  const candSem = String(candidate.semester || 'Ganjil').trim().toLowerCase();
  const candCode = String(candidate.code || '').trim().toUpperCase();
  const candTitle = normalizeTpText(candidate.title);

  return list.some(t => {
    if (candidate.id && t.id && candidate.id === t.id) return true;
    const sameSubject = isSameTpSubjectRef(t, candidate);
    const sameGrade = !candGrade || !t.gradeLevel || extractGradeDigit(t.gradeLevel) === candGrade;
    const sameSem = !candSem || !t.semester || String(t.semester).trim().toLowerCase() === candSem;
    if (!sameSubject || !sameGrade || !sameSem) return false;
    if (candCode && t.code && t.code.trim().toUpperCase() === candCode) return true;
    if (candTitle.length >= 5 && normalizeTpText(t.title) === candTitle) return true;
    return false;
  });
}

function findReplacedCodeRecord(candidate: {
  code?: string;
  subjectId?: string;
  subjectName?: string;
  subject?: string;
  gradeLevel?: string;
  semester?: string;
}): ReplacedTpCodeRecord | undefined {
  const cleanCode = String(candidate.code || '').trim().toUpperCase();
  if (!cleanCode) return undefined;
  const list = getReplacedTpCodes();
  const candGrade = extractGradeDigit(candidate.gradeLevel || '7');
  const candSem = String(candidate.semester || 'Ganjil').trim().toLowerCase();

  return list.find(r =>
    r.oldCode.toUpperCase() === cleanCode &&
    isSameTpSubjectRef(r, candidate) &&
    extractGradeDigit(r.gradeLevel) === candGrade &&
    String(r.semester || 'Ganjil').trim().toLowerCase() === candSem
  );
}

function parseTpNumVal(v: any): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}

function calcTpScoreTopLevel(tugas: any, uh: any): number | null {
  const t = parseTpNumVal(tugas);
  const u = parseTpNumVal(uh);
  if (t === null && u === null) return null;
  if (t !== null && u !== null) return Math.round((t * 0.7) + (u * 0.3));
  if (t !== null) return Math.round(t);
  if (u !== null) return Math.round(u);
  return null;
}

function recalculateAssessmentScoresTopLevel(ass: MerdekaAssessment) {
  const tp1 = calcTpScoreTopLevel(ass.tp1Tugas1, ass.tp1Uh);
  ass.nilaiTp1 = tp1 !== null ? tp1 : (ass.tp1Grade !== undefined ? Number(ass.tp1Grade) : undefined);

  const tp2 = calcTpScoreTopLevel(ass.tp2Tugas1, ass.tp2Uh);
  ass.nilaiTp2 = tp2 !== null ? tp2 : (ass.tp2Grade !== undefined ? Number(ass.tp2Grade) : undefined);

  const tp3 = calcTpScoreTopLevel(ass.tp3Tugas1, ass.tp3Uh);
  ass.nilaiTp3 = tp3 !== null ? tp3 : (ass.tp3Grade !== undefined ? Number(ass.tp3Grade) : undefined);

  const tp4 = calcTpScoreTopLevel(ass.tp4Tugas1, ass.tp4Uh);
  ass.nilaiTp4 = tp4 !== null ? tp4 : (ass.tp4Grade !== undefined ? Number(ass.tp4Grade) : undefined);

  const validTps = [ass.nilaiTp1, ass.nilaiTp2, ass.nilaiTp3, ass.nilaiTp4].filter(
    (x): x is number => x !== undefined && x !== null && !isNaN(x)
  );
  const avgTp = validTps.length > 0 ? Math.round(validTps.reduce((a, b) => a + b, 0) / validTps.length) : 0;
  ass.nilaiRataTp = avgTp;

  const koku = Number(ass.nilaiKokurikuler) || 0;
  const pts = Number(ass.nilaiPts) || 0;
  const pas = Number(ass.nilaiPas) || 0;

  const finalMapel = Math.round(((avgTp * 3) + koku + pts + pas) / 6);
  ass.nilaiAkhirMapel = finalMapel;
  ass.nilaiFormatif = avgTp;
  ass.nilaiSumatifLM = pts;
  ass.nilaiSAS = pas;
  ass.nilaiRapor = finalMapel;
  ass.updatedAt = new Date().toISOString();
}

function clearAssessmentTpReferenceOnly(ass: MerdekaAssessment, slot: 1 | 2 | 3 | 4): boolean {
  const idKey = `tp${slot}Id` as keyof MerdekaAssessment;
  const nameKey = `tp${slot}Name` as keyof MerdekaAssessment;

  const hasRef = Boolean(ass[idKey]) || String(ass[nameKey] || '').trim().length > 0;
  if (!hasRef) return false;

  (ass as any)[idKey] = undefined;
  (ass as any)[nameKey] = '';
  return true;
}

function clearAssessmentTpSlot(ass: MerdekaAssessment, slot: 1 | 2 | 3 | 4, clearScores = false): boolean {
  if (!clearScores) {
    return clearAssessmentTpReferenceOnly(ass, slot);
  }
  const idKey = `tp${slot}Id` as keyof MerdekaAssessment;
  const nameKey = `tp${slot}Name` as keyof MerdekaAssessment;
  const t1Key = `tp${slot}Tugas1` as keyof MerdekaAssessment;
  const t2Key = `tp${slot}Tugas2` as keyof MerdekaAssessment;
  const uhKey = `tp${slot}Uh` as keyof MerdekaAssessment;
  const nilaiKey = `nilaiTp${slot}` as keyof MerdekaAssessment;
  const gradeKey = `tp${slot}Grade` as keyof MerdekaAssessment;

  const hasAny =
    Boolean(ass[idKey]) ||
    String(ass[nameKey] || '').trim().length > 0 ||
    ass[t1Key] !== undefined ||
    ass[t2Key] !== undefined ||
    ass[uhKey] !== undefined ||
    ass[nilaiKey] !== undefined ||
    ass[gradeKey] !== undefined;

  if (!hasAny) return false;

  (ass as any)[idKey] = undefined;
  (ass as any)[nameKey] = '';
  (ass as any)[t1Key] = undefined;
  (ass as any)[t2Key] = undefined;
  (ass as any)[uhKey] = undefined;
  (ass as any)[nilaiKey] = undefined;
  (ass as any)[gradeKey] = undefined;
  return true;
}

function saveAssessmentSafetyBackupToDisk(prefix: string, items: MerdekaAssessment[]): string | null {
  try {
    if (!Array.isArray(items) || items.length === 0) return null;
    const backupDir = path.join(process.cwd(), "backups");
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }
    const fileName = `${prefix}_${Date.now()}.json`;
    const filePath = path.join(backupDir, fileName);
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        _backedUpAt: new Date().toISOString(),
        _reason: prefix,
        merdekaAssessments: items
      }),
      "utf8"
    );
    return filePath;
  } catch (err) {
    console.warn(`[SafetyBackup] Gagal menulis arsip pengaman ${prefix}:`, err);
    return null;
  }
}

function isFilledAssessmentVal(val: any): boolean {
  if (val === undefined || val === null) return false;
  const s = String(val).trim();
  return s !== "" && s !== "-" && s !== "–" && s !== "—";
}

function isPositiveAssessmentNum(val: any): boolean {
  if (val === undefined || val === null) return false;
  const s = String(val).trim();
  if (s === "" || s === "-" || s === "–" || s === "—") return false;
  const n = Number(s.replace(",", "."));
  return !Number.isNaN(n) && n > 0;
}

function getAssessmentCompositeKey(a: any): string | null {
  if (!a || !a.studentId || !a.subject) return null;
  const sid = String(a.studentId).trim();
  const subj = toMasterSubjectName(String(a.subject || "").trim()).toLowerCase();
  const sem = String(a.semester || "Ganjil").trim().toLowerCase();
  const year = String(a.academicYear || "2026/2027").trim().toLowerCase();
  if (!sid || !subj) return null;
  return `${sid}::${subj}::${sem}::${year}`;
}

function mergeMerdekaAssessmentsFieldLevel(
  targetList: MerdekaAssessment[],
  incomingList: any[] | null | undefined,
  options?: { dryRun?: boolean }
): {
  addedItems: MerdekaAssessment[];
  updatedItems: MerdekaAssessment[];
  restoredSlots: number;
} {
  const dryRun = Boolean(options?.dryRun);
  const addedItems: MerdekaAssessment[] = [];
  const updatedItems: MerdekaAssessment[] = [];
  let restoredSlots = 0;

  if (!Array.isArray(incomingList) || incomingList.length === 0) {
    return { addedItems, updatedItems, restoredSlots };
  }

  // Clone target objects in dryRun so live memory is never mutated during preview
  const workingList: MerdekaAssessment[] = dryRun
    ? targetList.map(item => ({ ...item }))
    : targetList;

  const byId = new Map<string, number>();
  const byComposite = new Map<string, number>();
  workingList.forEach((item, idx) => {
    if (item?.id) byId.set(String(item.id), idx);
    const ck = getAssessmentCompositeKey(item);
    if (ck && !byComposite.has(ck)) byComposite.set(ck, idx);
  });

  const touchedIndices = new Set<number>();

  for (const rawInc of incomingList) {
    if (!rawInc || typeof rawInc !== "object") continue;
    if (!rawInc.studentId || !rawInc.subject) continue;

    const inc: MerdekaAssessment = {
      ...rawInc,
      id: String(rawInc.id || `ma-rec-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`),
      subject: toMasterSubjectName(String(rawInc.subject || "").trim())
    };

    const ck = getAssessmentCompositeKey(inc);
    let idx = inc.id && byId.has(inc.id) ? byId.get(inc.id)! : -1;
    if (idx === -1 && ck && byComposite.has(ck)) {
      idx = byComposite.get(ck)!;
    }

    if (idx === -1) {
      // Check whether the incoming record actually has meaningful scores/data
      const hasAnyMeaningfulData =
        ([1, 2, 3, 4] as const).some(n =>
          isFilledAssessmentVal((inc as any)[`tp${n}Tugas1`]) ||
          isFilledAssessmentVal((inc as any)[`tp${n}Tugas2`]) ||
          isFilledAssessmentVal((inc as any)[`tp${n}Uh`]) ||
          isPositiveAssessmentNum((inc as any)[`nilaiTp${n}`]) ||
          isPositiveAssessmentNum((inc as any)[`tp${n}Grade`])
        ) ||
        isPositiveAssessmentNum(inc.nilaiKokurikuler) ||
        isPositiveAssessmentNum(inc.nilaiPts) ||
        isPositiveAssessmentNum(inc.nilaiPas) ||
        isPositiveAssessmentNum(inc.nilaiAkhirMapel);

      if (!hasAnyMeaningfulData) continue;

      recalculateAssessmentScoresTopLevel(inc);
      workingList.push(inc);
      const newIdx = workingList.length - 1;
      byId.set(inc.id, newIdx);
      if (ck) byComposite.set(ck, newIdx);
      addedItems.push(inc);
      continue;
    }

    const cur = workingList[idx];
    let recordHealed = false;

    // 1. Heal missing TP1..TP4 fields non-destructively (ONLY fill fields that are empty in cur)
    ([1, 2, 3, 4] as const).forEach(num => {
      const idKey = `tp${num}Id` as keyof MerdekaAssessment;
      const nameKey = `tp${num}Name` as keyof MerdekaAssessment;
      const t1Key = `tp${num}Tugas1` as keyof MerdekaAssessment;
      const t2Key = `tp${num}Tugas2` as keyof MerdekaAssessment;
      const uhKey = `tp${num}Uh` as keyof MerdekaAssessment;
      const nilaiKey = `nilaiTp${num}` as keyof MerdekaAssessment;
      const gradeKey = `tp${num}Grade` as keyof MerdekaAssessment;

      let slotRestored = false;

      if (!isFilledAssessmentVal(cur[t1Key]) && isFilledAssessmentVal(inc[t1Key])) {
        (cur as any)[t1Key] = inc[t1Key];
        slotRestored = true;
      }
      if (!isFilledAssessmentVal(cur[t2Key]) && isFilledAssessmentVal(inc[t2Key])) {
        (cur as any)[t2Key] = inc[t2Key];
        slotRestored = true;
      }
      if (!isFilledAssessmentVal(cur[uhKey]) && isFilledAssessmentVal(inc[uhKey])) {
        (cur as any)[uhKey] = inc[uhKey];
        slotRestored = true;
      }
      if (!isPositiveAssessmentNum(cur[nilaiKey]) && isPositiveAssessmentNum(inc[nilaiKey])) {
        (cur as any)[nilaiKey] = Number(inc[nilaiKey]);
        slotRestored = true;
      }
      if (!isPositiveAssessmentNum(cur[gradeKey]) && isPositiveAssessmentNum(inc[gradeKey])) {
        (cur as any)[gradeKey] = Number(inc[gradeKey]);
        slotRestored = true;
      }

      // Restore TP name/id when slot has restored scores OR current tpName is empty while backup had it
      if (!isFilledAssessmentVal(cur[nameKey]) && isFilledAssessmentVal(inc[nameKey])) {
        const slotHasAnyScore =
          isFilledAssessmentVal(cur[t1Key]) ||
          isFilledAssessmentVal(cur[t2Key]) ||
          isFilledAssessmentVal(cur[uhKey]) ||
          isPositiveAssessmentNum(cur[nilaiKey]) ||
          isPositiveAssessmentNum(cur[gradeKey]);
        if (slotHasAnyScore) {
          (cur as any)[nameKey] = inc[nameKey];
          if (!cur[idKey] && inc[idKey]) {
            (cur as any)[idKey] = inc[idKey];
          }
          recordHealed = true;
        }
      }

      if (slotRestored) {
        restoredSlots++;
        recordHealed = true;
      }
    });

    // 2. Heal missing Kokurikuler, PTS, PAS scores when currently empty/0 and backup has positive value
    if (!isPositiveAssessmentNum(cur.nilaiKokurikuler) && isPositiveAssessmentNum(inc.nilaiKokurikuler)) {
      cur.nilaiKokurikuler = Number(inc.nilaiKokurikuler);
      restoredSlots++;
      recordHealed = true;
    }
    if (!isPositiveAssessmentNum(cur.nilaiPts) && isPositiveAssessmentNum(inc.nilaiPts)) {
      cur.nilaiPts = Number(inc.nilaiPts);
      restoredSlots++;
      recordHealed = true;
    }
    if (!isPositiveAssessmentNum(cur.nilaiPas) && isPositiveAssessmentNum(inc.nilaiPas)) {
      cur.nilaiPas = Number(inc.nilaiPas);
      restoredSlots++;
      recordHealed = true;
    }

    // 3. Heal missing/default deskripsiCapaian if backup has a custom one
    const curDesc = String(cur.deskripsiCapaian || "").trim();
    const incDesc = String(inc.deskripsiCapaian || "").trim();
    const isDefaultDesc = !curDesc || curDesc === "Telah menunjukkan kompetensi sesuai kriteria.";
    if (isDefaultDesc && incDesc && incDesc !== "Telah menunjukkan kompetensi sesuai kriteria.") {
      cur.deskripsiCapaian = incDesc;
      recordHealed = true;
    }

    if (recordHealed) {
      recalculateAssessmentScoresTopLevel(cur);
      touchedIndices.add(idx);
    }
  }

  touchedIndices.forEach(idx => updatedItems.push(workingList[idx]));
  return { addedItems, updatedItems, restoredSlots };
}

function extractMerdekaAssessmentsFromSnapshotPayload(raw: any): MerdekaAssessment[] {
  let obj = raw;
  if (!obj) return [];
  if (typeof obj === "string") {
    try { obj = JSON.parse(obj); } catch { return []; }
  }
  if (!obj || typeof obj !== "object") return [];

  const candidates = [
    obj,
    obj.snapshot,
    obj.data,
    obj.collections,
    obj.db,
    obj.backup
  ];
  for (const cand of candidates) {
    if (!cand) continue;
    let parsed = cand;
    if (typeof parsed === "string") {
      try { parsed = JSON.parse(parsed); } catch { continue; }
    }
    if (parsed && typeof parsed === "object") {
      if (Array.isArray(parsed.merdekaAssessments)) return parsed.merdekaAssessments;
      if (Array.isArray(parsed.merdeka_assessments)) return parsed.merdeka_assessments;
    }
  }
  return [];
}

interface KokurikulerSnapshotEntry {
  studentId: string;
  studentName?: string;
  className?: string;
  semester: string;
  academicYear: string;
  score: number;
  updatedAt: string;
}

let kokurikulerSnapshotMap: Record<string, KokurikulerSnapshotEntry> = {};
let kokurikulerSnapshotLoaded = false;

function getKokurikulerSnapshotKey(studentId: string, semester?: string, academicYear?: string): string {
  const sid = String(studentId || "").trim();
  const sem = String(semester || "Ganjil").trim().toLowerCase();
  const yr = String(academicYear || "2026/2027").trim().toLowerCase();
  return `${sid}::${sem}::${yr}`;
}

function lookupStudentPositiveKokurikuler(studentId: string, semester?: string, academicYear?: string): number | undefined {
  const sem = semester || (schoolIdentity as any).activeSemester || "Ganjil";
  const yr = academicYear || (schoolIdentity as any).activeAcademicYear || "2026/2027";
  for (const a of merdekaAssessments) {
    if (
      a.studentId === studentId &&
      isSameSemester(a.semester, sem) &&
      isSameAcademicYear(a.academicYear, yr) &&
      Number(a.nilaiKokurikuler) > 0
    ) {
      return Number(a.nilaiKokurikuler);
    }
  }
  const snap = kokurikulerSnapshotMap[getKokurikulerSnapshotKey(studentId, sem, yr)];
  if (snap && Number(snap.score) > 0) {
    return Number(snap.score);
  }
  return undefined;
}

function recordPositiveKokurikulerEntries(
  entries: Array<{ studentId: string; studentName?: string; className?: string; semester?: string; academicYear?: string; score: number }>,
  persistToMysql = true
): boolean {
  let changed = false;
  const nowIso = new Date().toISOString();
  for (const e of entries) {
    if (!e.studentId || !(Number(e.score) > 0)) continue;
    const sem = e.semester || (schoolIdentity as any).activeSemester || "Ganjil";
    const yr = e.academicYear || (schoolIdentity as any).activeAcademicYear || "2026/2027";
    const key = getKokurikulerSnapshotKey(e.studentId, sem, yr);
    const prev = kokurikulerSnapshotMap[key];
    if (!prev || Number(prev.score) !== Number(e.score)) {
      kokurikulerSnapshotMap[key] = {
        studentId: String(e.studentId).trim(),
        studentName: e.studentName || prev?.studentName || "",
        className: e.className || prev?.className || "",
        semester: sem,
        academicYear: yr,
        score: Number(e.score),
        updatedAt: nowIso
      };
      changed = true;
    }
  }
  if (changed && persistToMysql) {
    saveConfigToMysql("kokurikulerSnapshot", kokurikulerSnapshotMap).catch(() => {});
  }
  return changed;
}

async function ensureKokurikulerSnapshotLoaded(): Promise<void> {
  if (kokurikulerSnapshotLoaded) return;
  kokurikulerSnapshotLoaded = true;
  try {
    const saved = await getConfigFromMysql<Record<string, KokurikulerSnapshotEntry>>("kokurikulerSnapshot");
    if (saved && typeof saved === "object") {
      kokurikulerSnapshotMap = { ...saved, ...kokurikulerSnapshotMap };
    }
  } catch {}
}

// Compact persistent MySQL safety snapshot for TP 1-4, PTS, and PAS scores
// Format per natural key: [tp1T1, tp1Uh, tp2T1, tp2Uh, tp3T1, tp3Uh, tp4T1, tp4Uh, pts, pas]
type CompactGradeSnapshotTuple = [string, string, string, string, string, string, string, string, number, number];
let assessmentTpSnapshotMap: Record<string, CompactGradeSnapshotTuple> = {};
let assessmentTpSnapshotLoaded = false;
let assessmentTpSnapshotTimer: NodeJS.Timeout | null = null;

function getAssessmentNaturalKey(a: Partial<MerdekaAssessment>): string {
  const sid = String(a.studentId || "").trim();
  const subj = toMasterSubjectName(String(a.subject || "").trim()).toLowerCase();
  const sem = String(a.semester || (schoolIdentity as any)?.activeSemester || "Ganjil").trim().toLowerCase();
  const yr = String(a.academicYear || (schoolIdentity as any)?.activeAcademicYear || "2026/2027").trim().toLowerCase();
  return `${sid}__${subj}__${sem}__${yr}`;
}

async function ensureAssessmentTpSnapshotLoaded(): Promise<void> {
  if (assessmentTpSnapshotLoaded) return;
  assessmentTpSnapshotLoaded = true;
  try {
    const saved = await getConfigFromMysql<Record<string, CompactGradeSnapshotTuple>>("assessmentTpSnapshot");
    if (saved && typeof saved === "object") {
      assessmentTpSnapshotMap = { ...saved, ...assessmentTpSnapshotMap };
    }
  } catch {}
}

function recordAssessmentTpSnapshotEntries(items: MerdekaAssessment[], persistToMysql = true): boolean {
  let changed = false;
  for (const a of items) {
    if (!a || !a.studentId || !a.subject) continue;
    const key = getAssessmentNaturalKey(a);
    const prev: CompactGradeSnapshotTuple = assessmentTpSnapshotMap[key] || ["", "", "", "", "", "", "", "", 0, 0];
    const cleanStr = (v: any) => (v !== undefined && v !== null && String(v).trim() !== "" && String(v).trim() !== "-") ? String(v).trim() : "";
    const next: CompactGradeSnapshotTuple = [
      cleanStr(a.tp1Tugas1) || prev[0],
      cleanStr(a.tp1Uh) || prev[1],
      cleanStr(a.tp2Tugas1) || prev[2],
      cleanStr(a.tp2Uh) || prev[3],
      cleanStr(a.tp3Tugas1) || prev[4],
      cleanStr(a.tp3Uh) || prev[5],
      cleanStr(a.tp4Tugas1) || prev[6],
      cleanStr(a.tp4Uh) || prev[7],
      Number(a.nilaiPts) > 0 ? Number(a.nilaiPts) : prev[8],
      Number(a.nilaiPas) > 0 ? Number(a.nilaiPas) : prev[9]
    ];
    const hasAny = next.slice(0, 8).some(s => s !== "") || next[8] > 0 || next[9] > 0;
    if (!hasAny) continue;
    if (JSON.stringify(prev) !== JSON.stringify(next)) {
      assessmentTpSnapshotMap[key] = next;
      changed = true;
    }
  }
  if (changed && persistToMysql) {
    if (assessmentTpSnapshotTimer) clearTimeout(assessmentTpSnapshotTimer);
    assessmentTpSnapshotTimer = setTimeout(() => {
      assessmentTpSnapshotTimer = null;
      saveConfigToMysql("assessmentTpSnapshot", assessmentTpSnapshotMap).catch(() => {});
    }, 1500);
  }
  return changed;
}

function scoreAssessmentCompleteness(a: MerdekaAssessment): number {
  let score = 0;
  for (const n of [1, 2, 3, 4] as const) {
    if (isFilledAssessmentVal((a as any)[`tp${n}Tugas1`])) score += 3;
    if (isFilledAssessmentVal((a as any)[`tp${n}Tugas2`])) score += 1;
    if (isFilledAssessmentVal((a as any)[`tp${n}Uh`])) score += 3;
    if (isPositiveAssessmentNum((a as any)[`nilaiTp${n}`])) score += 2;
    if (isFilledAssessmentVal((a as any)[`tp${n}Name`])) score += 0.5;
  }
  if (isPositiveAssessmentNum(a.nilaiPts)) score += 2;
  if (isPositiveAssessmentNum(a.nilaiPas)) score += 2;
  if (isPositiveAssessmentNum(a.nilaiKokurikuler)) score += 2;
  return score;
}

function deduplicateMerdekaAssessments(workingList: MerdekaAssessment[]): {
  mergedCanonical: MerdekaAssessment[];
  removedDuplicateIds: string[];
  healedSlots: number;
} {
  const groups = new Map<string, number[]>();
  workingList.forEach((a, idx) => {
    if (!a || !a.studentId || !a.subject) return;
    const key = getAssessmentNaturalKey(a);
    const list = groups.get(key);
    if (list) list.push(idx);
    else groups.set(key, [idx]);
  });

  const indicesToRemove = new Set<number>();
  const removedDuplicateIds: string[] = [];
  const mergedCanonical: MerdekaAssessment[] = [];
  let healedSlots = 0;

  for (const idxList of groups.values()) {
    if (idxList.length <= 1) continue;

    // Choose richest row (most filled grade slots; tie-break by latest updatedAt/createdAt)
    const sorted = [...idxList].sort((iA, iB) => {
      const a = workingList[iA];
      const b = workingList[iB];
      const scoreDiff = scoreAssessmentCompleteness(b) - scoreAssessmentCompleteness(a);
      if (scoreDiff !== 0) return scoreDiff;
      const tA = Date.parse(a.updatedAt || a.createdAt || "") || 0;
      const tB = Date.parse(b.updatedAt || b.createdAt || "") || 0;
      return tB - tA;
    });

    const keepIdx = sorted[0];
    const canonical = workingList[keepIdx];

    for (let k = 1; k < sorted.length; k++) {
      const dupIdx = sorted[k];
      const dup = workingList[dupIdx];
      indicesToRemove.add(dupIdx);
      if (dup?.id && dup.id !== canonical.id) {
        removedDuplicateIds.push(dup.id);
      }

      // Non-destructively merge any filled slots from dup into canonical
      for (const n of [1, 2, 3, 4] as const) {
        const t1Key = `tp${n}Tugas1`;
        const t2Key = `tp${n}Tugas2`;
        const uhKey = `tp${n}Uh`;
        const gradeKey = `tp${n}Grade`;
        const nameKey = `tp${n}Name`;
        const idKey = `tp${n}Id`;
        if (!isFilledAssessmentVal((canonical as any)[t1Key]) && isFilledAssessmentVal((dup as any)[t1Key])) {
          (canonical as any)[t1Key] = (dup as any)[t1Key];
          healedSlots++;
        }
        if (!isFilledAssessmentVal((canonical as any)[t2Key]) && isFilledAssessmentVal((dup as any)[t2Key])) {
          (canonical as any)[t2Key] = (dup as any)[t2Key];
          healedSlots++;
        }
        if (!isFilledAssessmentVal((canonical as any)[uhKey]) && isFilledAssessmentVal((dup as any)[uhKey])) {
          (canonical as any)[uhKey] = (dup as any)[uhKey];
          healedSlots++;
        }
        if (!isPositiveAssessmentNum((canonical as any)[gradeKey]) && isPositiveAssessmentNum((dup as any)[gradeKey])) {
          (canonical as any)[gradeKey] = Number((dup as any)[gradeKey]);
          healedSlots++;
        }
        if (!isFilledAssessmentVal((canonical as any)[nameKey]) && isFilledAssessmentVal((dup as any)[nameKey])) {
          (canonical as any)[nameKey] = (dup as any)[nameKey];
        }
        if (!isFilledAssessmentVal((canonical as any)[idKey]) && isFilledAssessmentVal((dup as any)[idKey])) {
          (canonical as any)[idKey] = (dup as any)[idKey];
        }
      }
      if (!isPositiveAssessmentNum(canonical.nilaiPts) && isPositiveAssessmentNum(dup.nilaiPts)) {
        canonical.nilaiPts = Number(dup.nilaiPts);
        healedSlots++;
      }
      if (!isPositiveAssessmentNum(canonical.nilaiPas) && isPositiveAssessmentNum(dup.nilaiPas)) {
        canonical.nilaiPas = Number(dup.nilaiPas);
        healedSlots++;
      }
      if (!isPositiveAssessmentNum(canonical.nilaiKokurikuler) && isPositiveAssessmentNum(dup.nilaiKokurikuler)) {
        canonical.nilaiKokurikuler = Number(dup.nilaiKokurikuler);
        healedSlots++;
      }
    }

    recalculateAssessmentScoresTopLevel(canonical);
    mergedCanonical.push(canonical);
  }

  if (indicesToRemove.size > 0) {
    const descIndices = Array.from(indicesToRemove).sort((a, b) => b - a);
    for (const i of descIndices) {
      workingList.splice(i, 1);
    }
  }

  return { mergedCanonical, removedDuplicateIds, healedSlots };
}

async function recoverMissingAssessmentsFromBackups(options?: {
  backupId?: string;
  uploadedSnapshot?: any;
  dryRun?: boolean;
  persistToMysql?: boolean;
}): Promise<{
  scannedBackups: number;
  backupsWithAssessments: Array<{
    id: string;
    label: string;
    createdAt: string;
    totalAssessments: number;
    recoverableAdded: number;
    recoverableHealed: number;
    recoverableSlots: number;
  }>;
  addedRecords: number;
  healedRecords: number;
  restoredSlots: number;
  mysqlSaved: boolean;
  safetyBackupPath: string | null;
}> {
  const dryRun = Boolean(options?.dryRun);
  const persistToMysql = options?.persistToMysql !== false;

  const sources: Array<{ id: string; label: string; createdAt: string; assessments: MerdekaAssessment[] }> = [];

  if (options?.uploadedSnapshot) {
    const arr = extractMerdekaAssessmentsFromSnapshotPayload(options.uploadedSnapshot);
    sources.push({
      id: "uploaded-file",
      label: "File Backup Lokal (.json)",
      createdAt: new Date().toISOString(),
      assessments: arr
    });
  } else {
    // 1. Discover standard backups from backups/ directory
    const discovered = discoverDiskBackups();
    const filteredDiscovered = options?.backupId
      ? discovered.filter(b => b.id === options.backupId)
      : discovered;

    for (const meta of filteredDiscovered) {
      const content = readDiskBackupFileById(meta.id);
      if (!content) continue;
      const arr = extractMerdekaAssessmentsFromSnapshotPayload(content);
      if (arr.length > 0) {
        sources.push({
          id: meta.id,
          label: meta.description || meta.id,
          createdAt: meta.createdAt || "",
          assessments: arr
        });
      }
    }

    // 2. Also scan any pre_tp_cleanup_assessments_*.json or pre_recovery_assessments_*.json safety snapshots
    if (!options?.backupId) {
      try {
        const backupDir = path.join(process.cwd(), "backups");
        if (fs.existsSync(backupDir)) {
          const safetyFiles = fs.readdirSync(backupDir)
            .filter(f => (f.startsWith("pre_tp_cleanup_assessments_") || f.startsWith("pre_recovery_assessments_")) && f.endsWith(".json"))
            .sort()
            .reverse();
          for (const fname of safetyFiles) {
            try {
              const raw = fs.readFileSync(path.join(backupDir, fname), "utf8");
              const parsed = JSON.parse(raw);
              const arr = extractMerdekaAssessmentsFromSnapshotPayload(parsed);
              if (arr.length > 0) {
                sources.push({
                  id: fname.replace(/\.json$/, ""),
                  label: `Arsip Pengaman (${fname})`,
                  createdAt: parsed._backedUpAt || "",
                  assessments: arr
                });
              }
            } catch {}
          }
        }
      } catch {}
    }

    // Sort newest first so freshest intact scores win, while older backups fill any remaining gaps
    sources.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  }

  const backupsWithAssessments: Array<{
    id: string;
    label: string;
    createdAt: string;
    totalAssessments: number;
    recoverableAdded: number;
    recoverableHealed: number;
    recoverableSlots: number;
  }> = [];

  // Create working copy if dryRun so cumulative multi-backup preview is accurate without mutating live memory
  const workingTarget: MerdekaAssessment[] = dryRun
    ? merdekaAssessments.map(item => ({ ...item }))
    : merdekaAssessments;

  let safetyBackupPath: string | null = null;
  const allTouchedById = new Map<string, MerdekaAssessment>();
  let totalAdded = 0;
  let totalHealed = 0;
  let totalSlots = 0;

  // For dryRun check first whether anything will change; if real run, write safety backup before mutating
  if (!dryRun && sources.length > 0) {
    const previewWorking = merdekaAssessments.map(item => ({ ...item }));
    let willChange = false;
    for (const src of sources) {
      const check = mergeMerdekaAssessmentsFieldLevel(previewWorking, src.assessments, { dryRun: false });
      if (check.addedItems.length > 0 || check.updatedItems.length > 0) {
        willChange = true;
        break;
      }
    }
    if (willChange && merdekaAssessments.length > 0) {
      safetyBackupPath = saveAssessmentSafetyBackupToDisk("pre_recovery_assessments", merdekaAssessments);
    }
  }

  for (const src of sources) {
    const res = mergeMerdekaAssessmentsFieldLevel(workingTarget, src.assessments, { dryRun: false });
    backupsWithAssessments.push({
      id: src.id,
      label: src.label,
      createdAt: src.createdAt,
      totalAssessments: src.assessments.length,
      recoverableAdded: res.addedItems.length,
      recoverableHealed: res.updatedItems.length,
      recoverableSlots: res.restoredSlots
    });

    totalAdded += res.addedItems.length;
    totalHealed += res.updatedItems.length;
    totalSlots += res.restoredSlots;

    res.addedItems.forEach(item => allTouchedById.set(item.id, item));
    res.updatedItems.forEach(item => allTouchedById.set(item.id, item));
  }

  // 1. Deduplicate any duplicate (studentId, subject, semester, academicYear) rows first
  //    merging all filled TP/PTS/PAS/Kokurikuler fields so empty duplicates can never shadow filled grades!
  const dedupRes = deduplicateMerdekaAssessments(workingTarget);
  if (dedupRes.mergedCanonical.length > 0) {
    dedupRes.mergedCanonical.forEach(item => allTouchedById.set(item.id, item));
    totalHealed += dedupRes.mergedCanonical.length;
    totalSlots += dedupRes.healedSlots;
    if (!dryRun && persistToMysql && dedupRes.removedDuplicateIds.length > 0) {
      try {
        await directDeleteEntitiesBatchFromMysql("merdekaAssessments", dedupRes.removedDuplicateIds);
        console.log(`[Deduplicate Penilaian] Menggabungkan ${dedupRes.mergedCanonical.length} data ganda & menghapus ${dedupRes.removedDuplicateIds.length} baris duplikat kosong di MySQL (${dedupRes.healedSlots} slot nilai dipulihkan).`);
      } catch (dedupErr) {
        console.warn("[Deduplicate Penilaian] Gagal menghapus baris duplikat di MySQL:", dedupErr);
      }
    }
  }

  // 2. Load persistent MySQL kokurikulerSnapshot & cross-heal any row with nilaiKokurikuler <= 0
  //    whenever the same student has a positive Kokurikuler score in another subject or in kokurikulerSnapshot
  await ensureKokurikulerSnapshotLoaded();
  await ensureAssessmentTpSnapshotLoaded();

  // Heal any empty TP1-TP4 / PTS / PAS slots from persistent MySQL assessmentTpSnapshot
  let tpSnapHealed = 0;
  workingTarget.forEach(a => {
    if (!a?.studentId || !a?.subject) return;
    const snap = assessmentTpSnapshotMap[getAssessmentNaturalKey(a)];
    if (!snap) return;
    let changed = false;
    const pairs: Array<[keyof MerdekaAssessment, number]> = [
      ["tp1Tugas1", 0], ["tp1Uh", 1],
      ["tp2Tugas1", 2], ["tp2Uh", 3],
      ["tp3Tugas1", 4], ["tp3Uh", 5],
      ["tp4Tugas1", 6], ["tp4Uh", 7]
    ];
    for (const [field, idx] of pairs) {
      if (!isFilledAssessmentVal((a as any)[field]) && snap[idx]) {
        (a as any)[field] = snap[idx];
        changed = true;
        totalSlots++;
      }
    }
    if (!isPositiveAssessmentNum(a.nilaiPts) && snap[8] > 0) {
      a.nilaiPts = snap[8];
      changed = true;
      totalSlots++;
    }
    if (!isPositiveAssessmentNum(a.nilaiPas) && snap[9] > 0) {
      a.nilaiPas = snap[9];
      changed = true;
      totalSlots++;
    }
    if (changed) {
      recalculateAssessmentScoresTopLevel(a);
      allTouchedById.set(a.id, a);
      tpSnapHealed++;
    }
  });
  if (tpSnapHealed > 0) totalHealed += tpSnapHealed;

  const bestKokuByKey = new Map<string, number>();
  Object.entries(kokurikulerSnapshotMap).forEach(([k, v]) => {
    if (v && Number(v.score) > 0) bestKokuByKey.set(k, Number(v.score));
  });
  workingTarget.forEach(a => {
    if (a?.studentId && Number(a.nilaiKokurikuler) > 0) {
      const k = getKokurikulerSnapshotKey(a.studentId, a.semester, a.academicYear);
      if (!bestKokuByKey.has(k)) bestKokuByKey.set(k, Number(a.nilaiKokurikuler));
    }
  });
  let kokuCrossHealed = 0;
  workingTarget.forEach(a => {
    if (!a?.studentId || Number(a.nilaiKokurikuler) > 0) return;
    const k = getKokurikulerSnapshotKey(a.studentId, a.semester, a.academicYear);
    const best = bestKokuByKey.get(k);
    if (best && best > 0) {
      a.nilaiKokurikuler = best;
      recalculateAssessmentScoresTopLevel(a);
      allTouchedById.set(a.id, a);
      kokuCrossHealed++;
      totalSlots++;
    }
  });
  if (kokuCrossHealed > 0) {
    totalHealed += kokuCrossHealed;
  }

  let mysqlSaved = false;
  if (!dryRun) {
    // Keep persistent MySQL kokurikulerSnapshot & assessmentTpSnapshot synchronized with all currently positive scores
    const snapshotSeedEntries = workingTarget
      .filter(a => a?.studentId && Number(a.nilaiKokurikuler) > 0)
      .map(a => ({
        studentId: a.studentId,
        studentName: a.studentName,
        className: a.className,
        semester: a.semester,
        academicYear: a.academicYear,
        score: Number(a.nilaiKokurikuler)
      }));
    if (snapshotSeedEntries.length > 0) {
      recordPositiveKokurikulerEntries(snapshotSeedEntries, persistToMysql);
    }
    recordAssessmentTpSnapshotEntries(workingTarget, persistToMysql);
  }
  if (!dryRun && allTouchedById.size > 0) {
    const touchedList = Array.from(allTouchedById.values());
    if (persistToMysql) {
      try {
        const batchRes = await directSaveEntitiesBatchToMysql("merdekaAssessments", touchedList);
        mysqlSaved = Boolean(batchRes?.success);
      } catch (err) {
        console.warn("[Assessment Recovery] Gagal simpan hasil pemulihan ke MySQL:", err);
      }
    }
    saveState();
  }

  return {
    scannedBackups: sources.length,
    backupsWithAssessments,
    addedRecords: totalAdded,
    healedRecords: totalHealed,
    restoredSlots: totalSlots,
    mysqlSaved,
    safetyBackupPath
  };
}

function rebuildLegacyTpDescriptionsMap() {
  const rebuilt: Record<string, any> = {};
  const sorted = [...curriculumTpDescriptions].sort((a, b) =>
    String(a.updatedAt || '').localeCompare(String(b.updatedAt || ''))
  );
  sorted.forEach(tp => {
    if (!tp) return;
    const subName = extractDescSubjectName(tp);
    if (!subName) return;
    const subKey = subName.trim().toLowerCase();
    const grade = extractGradeDigit(tp.gradeLevel || '7');
    const semKey = String(tp.semester || 'Ganjil').trim().toLowerCase();
    const yearKey = String(tp.academicYear || '2026/2027').trim().toLowerCase();
    const cleanEntry = { ...tp, subject: subName, isLocked: false };
    rebuilt[`tingkat_${grade}_${subKey}_${semKey}_${yearKey}`] = cleanEntry;
    rebuilt[`tingkat_${grade}_${subKey}`] = cleanEntry;
    rebuilt[subKey] = cleanEntry;
  });
  (curriculumConfig as any).tpDescriptions = rebuilt;
}

async function reconcileAndCleanDeletedAndDuplicateTps(options?: {
  persistToMysql?: boolean;
  deletedTargets?: SharedLearningObjective[];
  cleanAssessments?: boolean;
  clearScores?: boolean;
}): Promise<TpCleanupStats> {
  const persistToMysql = options?.persistToMysql !== false;
  const deletedTargets = options?.deletedTargets || [];
  const cleanAssessments = Boolean(options?.cleanAssessments);
  const clearScores = Boolean(options?.clearScores);
  const nowIso = new Date().toISOString();

  const stats: TpCleanupStats = {
    removedDummyTps: 0,
    removedTombstonedTps: 0,
    removedDuplicateTps: 0,
    cleanedTpLevelSlots: 0,
    cleanedAssessmentRecords: 0,
    cleanedAssessmentSlots: 0
  };

  const mysqlTpIdsToDelete = new Set<string>();
  const replacedCodes = getReplacedTpCodes();

  // --- PHASE 1: Bersihkan dummy, tombstone, kode lama (replaced), dan duplikat di sharedLearningObjectives ---
  for (let i = sharedLearningObjectives.length - 1; i >= 0; i--) {
    const tp = sharedLearningObjectives[i];
    const isDummySeed = Boolean(tp.id && tp.id.startsWith('tp-mapel-') && !tp.id.includes('ganjil') && !tp.id.includes('genap'));
    if (isDummySeed) {
      sharedLearningObjectives.splice(i, 1);
      if (tp.id) mysqlTpIdsToDelete.add(tp.id);
      stats.removedDummyTps++;
      continue;
    }

    if (matchesDeletedTpTombstone(tp)) {
      sharedLearningObjectives.splice(i, 1);
      if (tp.id) mysqlTpIdsToDelete.add(tp.id);
      stats.removedTombstonedTps++;
      continue;
    }
  }

  // Hapus TP ber-ID/kode lama yang sudah diganti oleh Waka Kurikulum jika TP penggantinya masih aktif
  for (let i = sharedLearningObjectives.length - 1; i >= 0; i--) {
    const tp = sharedLearningObjectives[i];
    const replacedRec = findReplacedCodeRecord(tp);
    if (!replacedRec) continue;
    if (tp.id === replacedRec.targetId) continue;

    const targetStillExists = sharedLearningObjectives.some(other =>
      other.id !== tp.id &&
      (other.id === replacedRec.targetId ||
        (getTpScopeKey(other.subjectId, other.subjectName, other.gradeLevel, other.semester) ===
          getTpScopeKey(tp.subjectId, tp.subjectName, tp.gradeLevel, tp.semester) &&
          String(other.code || '').trim().toUpperCase() === replacedRec.newCode.toUpperCase()))
    );

    if (targetStillExists) {
      sharedLearningObjectives.splice(i, 1);
      if (tp.id) mysqlTpIdsToDelete.add(tp.id);
      stats.removedDuplicateTps++;
    }
  }

  // Deduplikasi baris dalam scope (subject, gradeLevel, semester) yang sama kode ATAU sama judul
  // (sering terjadi ketika kode/ID TP diedit tetapi baris auto-generated tp-mapel-... ikut tersimpan di MySQL)
  const scoreTpCandidate = (tp: SharedLearningObjective): number => {
    let score = 0;
    const isReplacedOld = Boolean(findReplacedCodeRecord(tp));
    if (!isReplacedOld) score += 10000;

    const canonical = resolveCanonicalTpSubject(tp.subjectId, tp.subjectName);
    const defaultAutoCode = `TP-${canonical.code}-${extractGradeDigit(tp.gradeLevel)}.${Number(tp.tpNumber) || 1}`.toUpperCase();
    const isAutoId = String(tp.id || '').startsWith('tp-mapel-');
    const isDefaultCode = String(tp.code || '').trim().toUpperCase() === defaultAutoCode;

    // Jika salah satu sudah diedit (custom code atau bukan auto-id default), prioritaskan hasil edit Waka!
    if (!isDefaultCode) score += 5000;
    if (!isAutoId) score += 1000;

    const ts = Date.parse(tp.updatedAt || tp.createdAt || '') || 0;
    score += Math.floor(ts / 1000000);
    return score;
  };

  const groupsByScope = new Map<string, SharedLearningObjective[]>();
  sharedLearningObjectives.forEach(tp => {
    const key = getTpScopeKey(tp.subjectId, tp.subjectName, tp.gradeLevel, tp.semester);
    const arr = groupsByScope.get(key) || [];
    arr.push(tp);
    groupsByScope.set(key, arr);
  });

  const idsToDropAsDup = new Set<string>();
  const redirectedIdMap = new Map<string, SharedLearningObjective>();

  groupsByScope.forEach((groupTps) => {
    if (groupTps.length <= 1) return;
    const sorted = [...groupTps].sort((a, b) => scoreTpCandidate(b) - scoreTpCandidate(a));
    const kept: SharedLearningObjective[] = [];

    for (const cand of sorted) {
      const candCode = String(cand.code || '').trim().toUpperCase();
      const candTitle = normalizeTpText(cand.title);

      const dupOf = kept.find(k => {
        const kCode = String(k.code || '').trim().toUpperCase();
        const kTitle = normalizeTpText(k.title);
        if (candCode && kCode && candCode === kCode) return true;
        if (candTitle.length >= 5 && kTitle === candTitle) return true;
        return false;
      });

      if (dupOf) {
        idsToDropAsDup.add(cand.id);
        redirectedIdMap.set(cand.id, dupOf);
      } else {
        kept.push(cand);
      }
    }
  });

  if (idsToDropAsDup.size > 0) {
    for (let i = sharedLearningObjectives.length - 1; i >= 0; i--) {
      if (idsToDropAsDup.has(sharedLearningObjectives[i].id)) {
        const removed = sharedLearningObjectives.splice(i, 1)[0];
        mysqlTpIdsToDelete.add(removed.id);
        stats.removedDuplicateTps++;
      }
    }
  }

  // Bangun index aktif terbaru
  const activeByScope = new Map<string, SharedLearningObjective[]>();
  const activeById = new Map<string, SharedLearningObjective>();
  sharedLearningObjectives.forEach(tp => {
    activeById.set(tp.id, tp);
    const key = getTpScopeKey(tp.subjectId, tp.subjectName, tp.gradeLevel, tp.semester);
    const arr = activeByScope.get(key) || [];
    arr.push(tp);
    activeByScope.set(key, arr);
  });

  const tombstones = getDeletedTpTombstones();
  const tombstonesByScope = new Map<string, DeletedTpTombstone[]>();
  tombstones.forEach(t => {
    const key = getTpScopeKey(t.subjectId, t.subjectName, t.gradeLevel, t.semester);
    const arr = tombstonesByScope.get(key) || [];
    arr.push(t);
    tombstonesByScope.set(key, arr);
  });

  // --- PHASE 2: Sinkronkan curriculumTpDescriptions (curriculum_tp_levels) & curriculumConfig.tpDescriptions ---
  const modifiedTpDescs: CurriculumTpDescription[] = [];
  const descByScope = new Map<string, CurriculumTpDescription[]>();

  curriculumTpDescriptions.forEach(desc => {
    const subName = extractDescSubjectName(desc);
    const scopeKey = getTpScopeKey(desc.subjectId, subName, desc.gradeLevel, desc.semester);
    const arr = descByScope.get(scopeKey) || [];
    arr.push(desc);
    descByScope.set(scopeKey, arr);

    const activeInScope = activeByScope.get(scopeKey) || [];
    const tombstonesInScope = tombstonesByScope.get(scopeKey) || [];
    const deletedTargetsInScope = deletedTargets.filter(d =>
      getTpScopeKey(d.subjectId, d.subjectName, d.gradeLevel, d.semester) === scopeKey
    );

    let descChanged = false;
    ([1, 2, 3, 4] as const).forEach(num => {
      const field = `tp${num}Name` as 'tp1Name' | 'tp2Name' | 'tp3Name' | 'tp4Name';
      const currentText = String(desc[field] || '').trim();
      const normCurrent = normalizeTpText(currentText);

      const activeForSlot = activeInScope.find(t => Number(t.tpNumber) === num);
      const matchesActiveTitle = Boolean(
        normCurrent.length >= 5 && activeInScope.some(t => normalizeTpText(t.title) === normCurrent)
      );
      const matchesDeleted =
        Boolean(normCurrent && matchesDeletedTpTombstone({
          subjectId: desc.subjectId,
          subjectName: subName,
          gradeLevel: desc.gradeLevel,
          semester: desc.semester,
          title: currentText
        })) ||
        deletedTargetsInScope.some(d =>
          (normCurrent.length >= 5 && normalizeTpText(d.title) === normCurrent) ||
          (Number(d.tpNumber) === num && !activeForSlot)
        );

      if (activeForSlot) {
        if (currentText !== activeForSlot.title) {
          desc[field] = activeForSlot.title;
          descChanged = true;
        }
      } else if (currentText) {
        // Tidak ada TP aktif di slot ini: bersihkan jika cocok dengan tombstone/deletedTargets,
        // ATAU jika scope ini sudah dikelola Bank TP Bersama dan teksnya tidak cocok TP aktif manapun
        const scopeManagedByBank = activeInScope.length > 0 || tombstonesInScope.length > 0 || deletedTargetsInScope.length > 0;
        if (matchesDeleted || (scopeManagedByBank && !matchesActiveTitle)) {
          desc[field] = '';
          descChanged = true;
          stats.cleanedTpLevelSlots++;
        }
      }
    });

    if (descChanged) {
      desc.updatedAt = nowIso;
      modifiedTpDescs.push(desc);
    }
  });

  rebuildLegacyTpDescriptionsMap();

  // --- PHASE 3: Sinkronisasi & pembersihan referensi TP pada merdekaAssessments (100% AMAN — TIDAK PERNAH MENGHAPUS NILAI SISWA) ---
  const modifiedAssessments: MerdekaAssessment[] = [];

  if (cleanAssessments) {
    const preCleanupCandidates: MerdekaAssessment[] = [];

    merdekaAssessments.forEach(ass => {
      const assGrade = extractGradeDigit(ass.className || '');
      const assSem = String(ass.semester || (schoolIdentity as any).activeSemester || 'Ganjil').trim();
      const scopeKey = getTpScopeKey(undefined, ass.subject, assGrade, assSem);
      const activeInScope = activeByScope.get(scopeKey) || [];
      const deletedTargetsInScope = deletedTargets.filter(d =>
        getTpScopeKey(d.subjectId, d.subjectName, d.gradeLevel, d.semester) === scopeKey
      );

      let assChanged = false;
      const beforeSnapshot = { ...ass };

      ([1, 2, 3, 4] as const).forEach(num => {
        const idKey = `tp${num}Id` as 'tp1Id' | 'tp2Id' | 'tp3Id' | 'tp4Id';
        const nameKey = `tp${num}Name` as 'tp1Name' | 'tp2Name' | 'tp3Name' | 'tp4Name';

        const tpId = String((ass as any)[idKey] || '').trim();
        const tpName = String((ass as any)[nameKey] || '').trim();
        const normName = normalizeTpText(tpName);

        if (!tpId && !tpName) return;

        // 1. Jika tpId merupakan ID duplikat yang baru saja digabungkan -> arahkan ke TP pemenang (nilai tetap utuh!)
        if (tpId && redirectedIdMap.has(tpId)) {
          const winner = redirectedIdMap.get(tpId)!;
          (ass as any)[idKey] = winner.id;
          (ass as any)[nameKey] = winner.title;
          assChanged = true;
          return;
        }

        // 2. Jika tpId masih aktif di Bank TP Bersama -> sinkronkan judul terbarunya (nilai tetap utuh!)
        if (tpId && activeById.has(tpId)) {
          const activeTp = activeById.get(tpId)!;
          if (tpName !== activeTp.title) {
            (ass as any)[nameKey] = activeTp.title;
            assChanged = true;
          }
          return;
        }

        const activeByTitle = normName.length >= 5
          ? activeInScope.find(t => normalizeTpText(t.title) === normName)
          : undefined;

        // 3. Cek apakah cocok secara EKSPLISIT dengan target yang baru dihapus (HANYA cocok berdasarkan ID tepat atau Judul tepat — JANGAN berdasarkan nomor slot!)
        const explicitlyDeleted = deletedTargetsInScope.some(d =>
          (tpId && d.id === tpId) ||
          (normName.length >= 5 && normalizeTpText(d.title) === normName)
        );
        if (explicitlyDeleted) {
          // PENTING: Hanya bersihkan label/referensi TP (tpXId & tpXName); nilai siswa (tugas/UH/nilaiTp) TETAP AMAN dan tidak dihapus kecuali clearScores=true!
          if (clearAssessmentTpSlot(ass, num, clearScores)) {
            assChanged = true;
            stats.cleanedAssessmentSlots++;
          }
          return;
        }

        // 4. Jika nama TP cocok dengan tombstone penghapusan Waka Kurikulum (dan bukan TP aktif) -> bersihkan label TP saja, lindungi nilai siswa!
        if (normName.length >= 5 && !activeByTitle && matchesDeletedTpTombstone({
          subject: ass.subject,
          gradeLevel: assGrade,
          semester: assSem,
          title: tpName
        })) {
          if (clearAssessmentTpSlot(ass, num, clearScores)) {
            assChanged = true;
            stats.cleanedAssessmentSlots++;
          }
          return;
        }

        // 5. Jika tpId menunjuk ke ID lama yang tidak ada di Bank TP:
        // tautkan ke activeByTitle jika cocok, atau lepas tpId yatim saja TANPA menghapus nama maupun nilai siswa!
        if (tpId && !activeById.has(tpId)) {
          if (activeByTitle) {
            (ass as any)[idKey] = activeByTitle.id;
            (ass as any)[nameKey] = activeByTitle.title;
            assChanged = true;
          } else {
            (ass as any)[idKey] = undefined;
            assChanged = true;
          }
          return;
        }

        // 6. Jika nama TP cocok dengan TP aktif di Bank TP Bersama namun belum punya tpId -> tautkan
        if (!tpId && activeByTitle) {
          (ass as any)[idKey] = activeByTitle.id;
          assChanged = true;
        }
      });

      if (assChanged) {
        preCleanupCandidates.push(beforeSnapshot);
        if (clearScores) {
          recalculateAssessmentScoresTopLevel(ass);
        } else {
          ass.updatedAt = nowIso;
        }
        modifiedAssessments.push(ass);
        stats.cleanedAssessmentRecords++;
      }
    });

    // Simpan arsip pengaman otomatis sebelum menyimpan perubahan penilaian ke MySQL
    if (preCleanupCandidates.length > 0) {
      saveAssessmentSafetyBackupToDisk("pre_tp_cleanup_assessments", preCleanupCandidates);
    }
  }

  // --- PHASE 4: Persist seluruh perubahan pembersihan ke MySQL ---
  if (persistToMysql) {
    if (mysqlTpIdsToDelete.size > 0) {
      await directDeleteEntitiesBatchFromMysql("shared_learning_objective", Array.from(mysqlTpIdsToDelete)).catch(err => {
        console.warn("[MySQL TP Reconcile] Gagal hapus duplikat/tombstone TP:", err);
      });
    }
    for (const desc of modifiedTpDescs) {
      await directSaveEntityToMysql("curriculum_tp", desc).catch(err => {
        console.warn("[MySQL TP Reconcile] Gagal simpan pembersihan curriculum_tp:", err);
      });
    }
    if (modifiedAssessments.length > 0) {
      await directSaveEntitiesBatchToMysql("merdekaAssessments", modifiedAssessments).catch(err => {
        console.warn("[MySQL TP Reconcile] Gagal simpan pembersihan merdekaAssessments:", err);
      });
    }
    const anyChange =
      mysqlTpIdsToDelete.size > 0 ||
      modifiedTpDescs.length > 0 ||
      modifiedAssessments.length > 0 ||
      replacedCodes.length > 0 ||
      tombstones.length > 0;
    if (anyChange) {
      await saveConfigToMysql("curriculumConfig", curriculumConfig).catch(err => {
        console.warn("[MySQL TP Reconcile] Gagal simpan curriculumConfig:", err);
      });
    }
  }

  return stats;
}

async function startServer() {
  console.log("=================================================");
  console.log(" [STARTUP] SMP MA'ARIF NU PANDAAN - START SERVER");
  console.log(" [PRIMARY ENGINE] Menggunakan MySQL Database Engine");
  console.log("=================================================");
  
  // 1. PRIMARY DATABASE ENGINE: Connect & Hydrate authoritative state directly from MySQL database (Hostinger)
  // Run asynchronously so Express & Vite bind port 3000 immediately without timing out dev server health checks
  loadMysqlConfig();
  const mysqlCfg = getSanitizedConfig();
  const hasConfig = !!(mysqlCfg.host && mysqlCfg.database && mysqlCfg.user);

  const mysqlInitPromise = (async () => {
    if (hasConfig) {
      try {
        // Hydrate existing disk backups index so snapshots persist across Hostinger restarts/redeploys
        try {
          const discovered = discoverDiskBackups();
          databaseBackups.length = 0;
          databaseBackups.push(...discovered);
          if (discovered.length > 0) {
            console.log(`[STARTUP] ✅ Memuat ${discovered.length} arsip backup dari folder backups/ pada disk server.`);
          }
        } catch (bkpErr: any) {
          console.warn("[STARTUP] Gagal memindai arsip backup disk:", bkpErr?.message || bkpErr);
        }

        console.log(`[STARTUP] Menghubungkan ke MySQL database "${mysqlCfg.database}" di ${mysqlCfg.host}:${mysqlCfg.port}...`);
        const failoverAttempt = await connectWithHostingerFailover();
        const testRes = failoverAttempt.testRes;
        if (failoverAttempt.failoverUsed) {
          console.warn(`[STARTUP] ⚡ AUTO-FAILOVER AKTIF: Beralih otomatis dari "${failoverAttempt.previousHost}" ke "${failoverAttempt.activeHost}".`);
        }
        
        if (testRes.success) {
          mysqlDatabaseStatus = "ONLINE";
          mysqlDatabaseError = null;
          dbSyncStatus = failoverAttempt.failoverUsed
            ? `DATABASE MYSQL ONLINE (AUTO-FAILOVER -> ${failoverAttempt.activeHost})`
            : "DATABASE MYSQL ONLINE (PRIMARY ENGINE)";
          dbSyncError = null;
          lastMysqlSyncTime = new Date().toISOString();
          console.log(`[STARTUP] ✅ Test connection BERHASIL. MySQL Server: ${testRes.serverVersion}, Database: ${testRes.databaseName}`);
          
          // Pastikan struktur seluruh tabel MySQL siap
          await ensureAllMysqlTablesExist();

          // Flush any pending Write-Ahead Queue operations BEFORE pulling so offline writes are never lost
          const prePullPending = getPendingQueueSummary();
          if (prePullPending.pendingWritesCount > 0) {
            console.log(`[STARTUP] 🔄 Ditemukan ${prePullPending.pendingWritesCount} antrean perubahan tertunda di disk. Mengirim ulang ke MySQL terlebih dahulu...`);
            const flushRes = await flushPendingWritesToMysql();
            console.log(`[STARTUP] Hasil kirim ulang antrean: ${flushRes.flushed} berhasil, ${flushRes.remaining} tersisa.`);
          }

          // Ambil data langsung dari MySQL (Primary Database)
          console.log("[STARTUP] Mengambil seluruh data resmi langsung dari MySQL (Primary Engine)...");
          const mysqlPull = await pullDataFromMysql();
          if (mysqlPull.success && mysqlPull.data) {
            applyDataFromMysql(mysqlPull.data);
            isMysqlHydrated = true;
            // Inisialisasi key konfigurasi yang belum ada di tabel app_configs tanpa menimpa pengaturan admin yang sudah tersimpan
            await seedMissingConfigsToMysql([
              { id: "midtransConfig", data: midtransConfig },
              { id: "schoolIdentity", data: schoolIdentity },
              { id: "sppRates", data: sppRates },
              { id: "salaryConfig", data: salaryConfig },
              { id: "whatsappConfig", data: whatsappConfig },
              { id: "treasurerConfig", data: treasurerConfig },
              { id: "principalConfig", data: principalConfig },
              { id: "sarprasConfig", data: sarprasConfig },
              { id: "bkConfig", data: bkConfig },
              { id: "curriculumConfig", data: curriculumConfig },
              { id: "adminConfig", data: adminConfig },
              { id: "spmbConfig", data: spmbConfig },
              { id: "reportReleaseConfig", data: reportReleaseConfig },
              { id: "backupConfig", data: backupConfig }
            ]);
            console.log(`[STARTUP] ✅ Data berhasil dimuat langsung dari MySQL: ${mysqlPull.counts?.students || 0} siswa, ${mysqlPull.counts?.spmbCandidates || 0} calon SPMB, ${mysqlPull.counts?.treasurerTransactions || 0} transaksi kas, ${mysqlPull.counts?.sppBills || 0} tagihan SPP.`);
            applyAuthoritativeSavingsBalances(students);
            await reconcileExistingAlpaAttendanceToInfractions();

            // Evaluate watermark to detect Hostinger server migration / database rollback immediately!
            const wmEval = updateLiveDatabaseWatermark();
            if (wmEval.driftAlert?.active) {
              console.error("[STARTUP] 🚨 PERINGATAN ROLLBACK / MIGRASI SERVER TERDETEKSI:", wmEval.driftAlert.reasons.join(" | "));
            }
          } else {
            console.warn("[STARTUP] ⚠️ Gagal menarik data dari MySQL:", mysqlPull.message);
          }
        } else {
          mysqlDatabaseStatus = "OFFLINE";
          mysqlDatabaseError = testRes.message + (testRes.hint ? ` (${testRes.hint})` : "");
          dbSyncStatus = "DATABASE MYSQL OFFLINE";
          dbSyncError = mysqlDatabaseError;
          console.error("=================================================");
          console.error(" [PERINGATAN] DATABASE MYSQL OFFLINE:", mysqlDatabaseError);
          console.error("=================================================");
        }
      } catch (err: any) {
        console.error("[STARTUP ERROR] Kesalahan inisialisasi MySQL:", err.message || err);
        mysqlDatabaseStatus = "OFFLINE";
        mysqlDatabaseError = err.message || String(err);
        dbSyncStatus = "DATABASE MYSQL OFFLINE";
        dbSyncError = mysqlDatabaseError;
      }
    }

    isInitialSyncCompleted = true;
    console.log(` [STARTUP] ✅ Inisialisasi database selesai. Status MySQL: ${mysqlDatabaseStatus}`);
    console.log("=================================================");
  })();

  let onDemandHydrationPromise: Promise<boolean> | null = null;
  let lastOnDemandPullAt = 0;

  const ensureMysqlHydratedForRequest = async (
    maxWaitMs: number = 12000,
    forceRefreshIfStale: boolean = false
  ): Promise<boolean> => {
    if (!hasConfig) return true;

    if (!isInitialSyncCompleted) {
      try {
        await Promise.race([
          mysqlInitPromise,
          new Promise((resolve) => setTimeout(resolve, maxWaitMs))
        ]);
      } catch (_) {}
    }

    const shouldRefresh = !isMysqlHydrated || (forceRefreshIfStale && Date.now() - lastOnDemandPullAt > 10000);
    if (shouldRefresh) {
      if (!onDemandHydrationPromise) {
        onDemandHydrationPromise = (async () => {
          try {
            const mysqlPull = await pullDataFromMysql();
            if (mysqlPull.success && mysqlPull.data) {
              applyDataFromMysql(mysqlPull.data);
              isMysqlHydrated = true;
              mysqlDatabaseStatus = "ONLINE";
              mysqlDatabaseError = null;
              dbSyncStatus = "DATABASE MYSQL ONLINE (PRIMARY ENGINE)";
              dbSyncError = null;
              lastMysqlSyncTime = new Date().toISOString();
              lastOnDemandPullAt = Date.now();
              applyAuthoritativeSavingsBalances(students);
              return true;
            }
          } catch (err: any) {
            console.warn("[ON-DEMAND HYDRATION] Gagal refresh data MySQL:", err?.message || err);
          }
          return isMysqlHydrated;
        })().finally(() => {
          onDemandHydrationPromise = null;
        });
      }

      try {
        await Promise.race([
          onDemandHydrationPromise,
          new Promise((resolve) => setTimeout(resolve, maxWaitMs))
        ]);
      } catch (_) {}
    }

    return isMysqlHydrated;
  };

  // Bounded idempotency cache (5 min TTL) so automatic retries never duplicate payments or fail with 400
  const recentBulkPaymentCache = new Map<string, { timestamp: number; payload: any }>();
  const BULK_PAYMENT_CACHE_TTL_MS = 5 * 60 * 1000;

  const getCachedBulkPayment = (routeKey: string, rawKey: unknown) => {
    if (typeof rawKey !== "string") return null;
    const cleanKey = rawKey.trim().slice(0, 128);
    if (!cleanKey) return null;
    const cacheKey = `${routeKey}:${cleanKey}`;
    const entry = recentBulkPaymentCache.get(cacheKey);
    if (!entry) return null;
    if (Date.now() - entry.timestamp > BULK_PAYMENT_CACHE_TTL_MS) {
      recentBulkPaymentCache.delete(cacheKey);
      return null;
    }
    return entry.payload;
  };

  const setCachedBulkPayment = (routeKey: string, rawKey: unknown, payload: any) => {
    if (typeof rawKey !== "string") return;
    const cleanKey = rawKey.trim().slice(0, 128);
    if (!cleanKey) return;
    const nowMs = Date.now();
    for (const [k, v] of recentBulkPaymentCache.entries()) {
      if (nowMs - v.timestamp > BULK_PAYMENT_CACHE_TTL_MS) {
        recentBulkPaymentCache.delete(k);
      }
    }
    if (recentBulkPaymentCache.size >= 300) {
      const oldestKey = recentBulkPaymentCache.keys().next().value;
      if (oldestKey) recentBulkPaymentCache.delete(oldestKey);
    }
    recentBulkPaymentCache.set(`${routeKey}:${cleanKey}`, { timestamp: nowMs, payload });
  };

  const app = express();
  app.use(compression({
    filter: (req, res) => {
      // Do not compress Server-Sent Events (SSE) stream to prevent stream buffering
      if (req.headers.accept === 'text/event-stream' || req.path.includes('/notifications/stream')) {
        return false;
      }
      return compression.filter(req, res);
    }
  }));
  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ limit: '100mb', extended: true }));

  // Handle body parser errors cleanly as JSON
  app.use((err: any, req: any, res: any, next: any) => {
    if (err && (err.status === 413 || err.type === 'entity.too.large')) {
      return res.status(413).json({ success: false, error: "Ukuran file backup atau payload terlalu besar untuk diproses (Maksimal 100MB)." });
    }
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({ success: false, error: "Format JSON request tidak valid." });
    }
    next(err);
  });

  // Prevent browser caching on all API routes (especially for student mobile devices)
  // Also wait for initial / on-demand MySQL hydration if an API request arrives right after worker startup
  app.use("/api", async (req, res, next) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader("Surrogate-Control", "no-store");
    if ((!isInitialSyncCompleted || !isMysqlHydrated) && !req.path.startsWith("/notifications/stream") && !req.path.startsWith("/health")) {
      try {
        await ensureMysqlHydratedForRequest(12000, false);
      } catch (_) {}
    }
    next();
  });

  // Interceptor middleware to auto-save state to MySQL on successful mutation requests
  app.use((req, res, next) => {
    if (req.method !== 'GET' && !req.path.startsWith('/api/notifications/stream')) {
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 400 && isMysqlHydrated) {
          saveState();
        }
      });
    }
    next();
  });

  // API Routes
  // Setup directory for uploads (Mendukung variabel environment UPLOAD_DIR untuk hosting cPanel/VPS)
  const defaultUploadDir = path.join(process.cwd(), "uploads");
  const configuredUploadEnv = (process.env.UPLOAD_DIR && process.env.UPLOAD_DIR.trim()) || "";
  let uploadDir = defaultUploadDir;

  if (configuredUploadEnv) {
    try {
      const resolvedTarget = path.resolve(configuredUploadEnv);
      if (!fs.existsSync(resolvedTarget)) {
        fs.mkdirSync(resolvedTarget, { recursive: true });
      }
      uploadDir = resolvedTarget;
      console.log(`[UPLOAD_DIR]: Aktif menggunakan direktori upload hosting: ${uploadDir}`);
    } catch (err) {
      console.warn(`[UPLOAD_DIR]: Gagal menginisialisasi ${configuredUploadEnv}, menggunakan default:`, err);
      uploadDir = defaultUploadDir;
    }
  }

  if (!fs.existsSync(uploadDir)) {
    try {
      fs.mkdirSync(uploadDir, { recursive: true });
    } catch (_) {}
  }

  // Configure multer disk storage
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
      // Clean target name to avoid potential malicious path names
      const safeName = file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, "_");
      cb(null, `${Date.now()}-${safeName}`);
    }
  });
  const upload = multer({ storage });

  // Support accessing /uploads/berkas_murid/:name directly and serving index.html
  app.get([
    "/uploads/berkas_murid/:name",
    "/uploads/berkas_murid/:name/",
    "/uploads/berkas_spmb27/berkas_murid/:name",
    "/uploads/berkas_spmb27/berkas_murid/:name/",
    "/uploads/berkas_spmb27/:name",
    "/uploads/berkas_spmb27/:name/",
    "/berkas_spmb27/berkas_murid/:name",
    "/berkas_spmb27/berkas_murid/:name/",
    "/berkas_spmb27/:name",
    "/berkas_spmb27/:name/",
    "/uploads/berkas_smp27/berkas_murid/:name",
    "/uploads/berkas_smp27/berkas_murid/:name/",
    "/uploads/berkas_smp27/:name",
    "/uploads/berkas_smp27/:name/",
    "/berkas_smp27/berkas_murid/:name",
    "/berkas_smp27/berkas_murid/:name/",
    "/berkas_smp27/:name",
    "/berkas_smp27/:name/"
  ], (req, res, next) => {
    let studentFolder = path.join(uploadDir, "berkas_murid", req.params.name);
    if (!fs.existsSync(studentFolder)) {
      studentFolder = path.join(uploadDir, req.params.name);
    }
    const indexPath = path.join(studentFolder, "index.html");
    if (fs.existsSync(indexPath)) {
      res.setHeader("Content-Type", "text/html; charset=UTF-8");
      return fs.createReadStream(indexPath).pipe(res);
    }
    next();
  });

  // Smart Content-Type sniffer for /uploads to prevent "Invalid source image" errors
  // Automatically detects PNG, JPEG, SVG, WebP, and PDF magic bytes regardless of file extension
  app.use(["/uploads", "/uploads/berkas_spmb27", "/berkas_spmb27", "/uploads/berkas_smp27", "/berkas_smp27"], (req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "*");
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }

    try {
      const decodedPath = decodeURIComponent(req.path);
      let filePath = path.join(uploadDir, decodedPath);

      // Jika file fisik tidak langsung ditemukan, cek variasi folder dan ekstensi lain (.jpg, .png, .jpeg, .svg, .webp, .pdf)
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        const altPaths = [
          path.join(uploadDir, "berkas_murid", decodedPath),
          path.join(defaultUploadDir, decodedPath),
          path.join(defaultUploadDir, "berkas_murid", decodedPath)
        ];
        for (const alt of altPaths) {
          if (fs.existsSync(alt) && fs.statSync(alt).isFile()) {
            filePath = alt;
            break;
          }
        }
      }

      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        const parsed = path.parse(filePath);
        const candidateExts = [".jpg", ".png", ".svg", ".webp", ".pdf", ".jpeg"];
        for (const ext of candidateExts) {
          const testPath = path.join(parsed.dir, `${parsed.name}${ext}`);
          if (fs.existsSync(testPath) && fs.statSync(testPath).isFile()) {
            filePath = testPath;
            break;
          }
        }
      }

      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const fd = fs.openSync(filePath, "r");
        const buffer = Buffer.alloc(512);
        const bytesRead = fs.readSync(fd, buffer, 0, 512, 0);
        fs.closeSync(fd);

        let detectedMime = "";
        if (bytesRead >= 4) {
          // PNG magic: 89 50 4E 47
          if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
            detectedMime = "image/png";
          }
          // JPEG magic: FF D8 FF
          else if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
            detectedMime = "image/jpeg";
          }
          // WebP: RIFF ... WEBP
          else if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
            detectedMime = "image/webp";
          }
          // PDF: %PDF
          else if (buffer.toString("ascii", 0, 4) === "%PDF") {
            detectedMime = "application/pdf";
          } else {
            // Textual formats: SVG / HTML
            const textHead = buffer.toString("utf8", 0, bytesRead).trim();
            if (textHead.toLowerCase().includes("<svg")) {
              detectedMime = "image/svg+xml";
            } else if (textHead.toLowerCase().startsWith("<!doctype") || textHead.toLowerCase().startsWith("<html")) {
              detectedMime = "text/html; charset=UTF-8";
            }
          }
        }

        if (detectedMime) {
          res.setHeader("Content-Type", detectedMime);
          res.setHeader("Content-Length", fs.statSync(filePath).size);
          res.setHeader("Cache-Control", "public, max-age=3600");
          const stream = fs.createReadStream(filePath);
          return stream.pipe(res);
        }
      }
    } catch (e) {
      // ignore, fall through to express.static
    }
    next();
  });

  // Serve static files from configured uploadDir
  app.use(["/uploads", "/uploads/berkas_spmb27", "/berkas_spmb27", "/uploads/berkas_smp27", "/berkas_smp27"], express.static(uploadDir));
  if (uploadDir !== defaultUploadDir && fs.existsSync(defaultUploadDir)) {
    app.use("/uploads", express.static(defaultUploadDir));
  }

  // Dedicated fallback for /uploads & /uploads/berkas_spmb27 to strictly prevent serving SPA index.html
  app.use(["/uploads", "/uploads/berkas_spmb27", "/berkas_spmb27", "/uploads/berkas_smp27", "/berkas_smp27"], async (req, res) => {
    try {
      const decodedPath = decodeURIComponent(req.path);
      // Cek apakah request ditujukan ke berkas murid SPMB
      const parts = decodedPath.split("/").filter(Boolean);
      let studentFolderName = "";
      let requestedFile = "";

      if (parts.length >= 2 && (parts[0] === "berkas_murid" || parts[0] === "berkas_spmb27" || parts[0] === "berkas_smp27")) {
        if ((parts[0] === "berkas_spmb27" || parts[0] === "berkas_smp27") && parts[1] === "berkas_murid" && parts.length >= 3) {
          studentFolderName = parts[2];
          requestedFile = parts[3] || "";
        } else {
          studentFolderName = parts[1];
          requestedFile = parts[2] || "";
        }
      } else if (parts.length >= 2) {
        studentFolderName = parts[0];
        requestedFile = parts[1] || "";
      } else if (parts.length === 1) {
        studentFolderName = parts[0];
        requestedFile = parts[0];
      }

      if (studentFolderName) {
        const fieldKey = path.parse(requestedFile).name;

        // Cari kandidat yang bersangkutan
        const targetCand = spmbCandidates.find(c => {
          const normFolder = (c.documentsFolderName || (c.fullName || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "_").replace(/_+/g, "_")).replace(/\s+/g, "_");
          return normFolder === studentFolderName || c.nisn === studentFolderName || c.id === studentFolderName;
        });

        if (targetCand) {
          // 1. Cek apakah ada base64 di documentsRaw
          const rawDoc = targetCand.documentsRaw?.[fieldKey] || targetCand.fullFormData?.documentsRaw?.[fieldKey];
          if (rawDoc && typeof rawDoc === "string" && rawDoc.startsWith("data:")) {
            const match = rawDoc.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
            if (match) {
              const mime = match[1];
              const buf = Buffer.from(match[2], "base64");
              // Tulis kembali ke disk fisik agar request selanjutnya langsung dari disk
              try {
                const targetDir = path.join(uploadDir, "berkas_murid", studentFolderName);
                if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
                fs.writeFileSync(path.join(targetDir, requestedFile), buf);

                const directStudentDir = path.join(uploadDir, studentFolderName);
                if (!fs.existsSync(directStudentDir)) fs.mkdirSync(directStudentDir, { recursive: true });
                fs.writeFileSync(path.join(directStudentDir, requestedFile), buf);
              } catch (_) {}
              res.setHeader("Content-Type", mime);
              res.setHeader("Cache-Control", "public, max-age=3600");
              return res.send(buf);
            }
          }

          // 2. Coba ambil dari hosting resmi jika file ada di server utama
          try {
            const remoteUrl = `https://portal.smpmaarifpdn.sch.id/uploads/berkas_murid/${encodeURIComponent(studentFolderName)}/${encodeURIComponent(requestedFile)}`;
            const remoteRes = await fetch(remoteUrl, { signal: AbortSignal.timeout(5000) });
            if (remoteRes.ok) {
              const contentType = remoteRes.headers.get("content-type") || "image/jpeg";
              const arrayBuf = await remoteRes.arrayBuffer();
              const buffer = Buffer.from(arrayBuf);
              try {
                const targetDir = path.join(uploadDir, "berkas_murid", studentFolderName);
                if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
                fs.writeFileSync(path.join(targetDir, requestedFile), buffer);

                const directStudentDir = path.join(uploadDir, studentFolderName);
                if (!fs.existsSync(directStudentDir)) fs.mkdirSync(directStudentDir, { recursive: true });
                fs.writeFileSync(path.join(directStudentDir, requestedFile), buffer);
              } catch (_) {}
              res.setHeader("Content-Type", contentType);
              res.setHeader("Cache-Control", "public, max-age=3600");
              return res.send(buffer);
            }
          } catch (_) {}
        }
      }
    } catch (_) {}

    // Fallback mutlak: Return 404 JSON, JANGAN PERNAH return HTML index.html
    res.setHeader("Content-Type", "application/json");
    res.status(404).json({ error: "File tidak ditemukan di penyimpanan server" });
  });

  // Universal Hosting Storage & Upload API endpoint
  // Matches user specification: https://portal.smpmaarifpdn.sch.id/api/upload
  app.post(["/api/upload", "/upload"], upload.any(), async (req, res) => {
    try {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "*");

      const body = req.body || {};
      const files = (req.files as Express.Multer.File[]) || [];
      const nisn = String(body.nisn || body.candidateId || req.query.nisn || req.query.candidateId || "").trim();
      const rawName = String(body.studentName || body.name || req.query.name || "").trim();
      const field = String(body.field || req.query.field || "").trim();
      const requestedFolder = String(body.folder || req.query.folder || "").trim();

      // Tentukan subfolder penyimpanan fisik di hosting
      let folderSubPath = "";
      if (requestedFolder) {
        folderSubPath = requestedFolder.replace(/^[/\\]+|[/\\]+$/g, "");
      } else if (rawName || nisn) {
        let folderName = (rawName || `Murid_${nisn}`)
          .toUpperCase()
          .trim()
          .replace(/[^A-Z0-9]/g, "_")
          .replace(/_+/g, "_")
          .replace(/^_+|_+$/g, "") || `Murid_${nisn}`;
        folderSubPath = path.join("berkas_murid", folderName);
      } else {
        folderSubPath = "berkas_murid";
      }

      const targetDir = path.join(uploadDir, folderSubPath);
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }

      const savedFiles: Array<{
        fieldName?: string;
        fileName: string;
        filePath: string;
        url: string;
        size: number;
      }> = [];

      // 1. Proses berkas yang diunggah via multipart/form-data
      if (files && files.length > 0) {
        for (const file of files) {
          const originalName = file.originalname || "document.jpg";
          const ext = path.extname(originalName) || ".jpg";
          const fileField = (field && field.trim()) || (file.fieldname && file.fieldname !== "file" ? file.fieldname : "") || path.parse(originalName).name;
          const safeFileName = body.fileName || `${fileField}${ext}`;
          const destPath = path.join(targetDir, safeFileName);

          // Hapus otomatis berkas lama untuk field ini sebelum menulis berkas baru
          if (fileField && fs.existsSync(targetDir)) {
            try {
              const existingFiles = fs.readdirSync(targetDir);
              for (const ef of existingFiles) {
                const parsedEf = path.parse(ef);
                if (parsedEf.name.toLowerCase() === fileField.toLowerCase() && ef !== safeFileName) {
                  try {
                    fs.unlinkSync(path.join(targetDir, ef));
                    console.log(`[/api/upload Auto-Delete Old File]: Hapus ${ef} di ${targetDir}`);
                  } catch (_) {}
                }
              }
            } catch (_) {}
          }

          try {
            fs.copyFileSync(file.path, destPath);
            try { fs.unlinkSync(file.path); } catch (_) {}

            // Gandakan juga berkas ke folder uploads utama agar langsung terlihat saat admin membuka uploads di File Manager
            try {
              const rootCopyName = `${path.basename(folderSubPath)}_${safeFileName}`;
              fs.copyFileSync(destPath, path.join(uploadDir, rootCopyName));
              const directRootPath = path.join(uploadDir, safeFileName);
              if (!fs.existsSync(directRootPath)) {
                fs.copyFileSync(destPath, directRootPath);
              }
              // Perbarui mtime folder uploads agar tercatat waktu perubahan terkini di File Manager hPanel
              fs.utimesSync(uploadDir, new Date(), new Date());
            } catch (_) {}

            // Simpan juga ke folder public_html jika ada
            try {
              const publicHtmlUpload = path.join(process.cwd(), "public_html", "uploads", folderSubPath);
              if (!fs.existsSync(publicHtmlUpload)) fs.mkdirSync(publicHtmlUpload, { recursive: true });
              fs.copyFileSync(destPath, path.join(publicHtmlUpload, safeFileName));
            } catch (_) {}
          } catch (copyErr) {
            console.warn("[Upload File Copy Error]:", copyErr);
          }

          const fileUrl = `/uploads/${folderSubPath.replace(/\\/g, "/")}/${safeFileName}`;
          savedFiles.push({
            fieldName: fileField,
            fileName: safeFileName,
            filePath: fileUrl,
            url: `https://portal.smpmaarifpdn.sch.id${fileUrl}`,
            size: fs.existsSync(destPath) ? fs.statSync(destPath).size : file.size
          });
        }
      }

      // 2. Proses berkas yang dikirim via JSON base64 data URI
      const fileData = body.fileData || body.data || body.fileBase64 || body.base64;
      if (fileData && typeof fileData === "string") {
        let ext = ".jpg";
        let base64Content = fileData;
        if (fileData.startsWith("data:")) {
          const match = fileData.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
          if (match) {
            const mime = match[1].toLowerCase();
            base64Content = match[2];
            if (mime.includes("png")) ext = ".png";
            else if (mime.includes("pdf")) ext = ".pdf";
            else if (mime.includes("webp")) ext = ".webp";
            else if (mime.includes("jpeg") || mime.includes("jpg")) ext = ".jpg";
          }
        }
        const fileNameParam = body.fileName || (field ? `${field}${ext}` : `dokumen_${Date.now()}${ext}`);
        const safeFileName = fileNameParam.replace(/[^a-zA-Z0-9._-]/g, "_");
        const destPath = path.join(targetDir, safeFileName);

        // Hapus otomatis berkas lama untuk field ini sebelum menulis berkas baru
        const targetBaseField = field || path.parse(safeFileName).name;
        if (targetBaseField && fs.existsSync(targetDir)) {
          try {
            const existingFiles = fs.readdirSync(targetDir);
            for (const ef of existingFiles) {
              const parsedEf = path.parse(ef);
              if (parsedEf.name.toLowerCase() === targetBaseField.toLowerCase() && ef !== safeFileName) {
                try {
                  fs.unlinkSync(path.join(targetDir, ef));
                  console.log(`[/api/upload Auto-Delete Old File (Base64)]: Hapus ${ef} di ${targetDir}`);
                } catch (_) {}
              }
            }
          } catch (_) {}
        }

        try {
          fs.writeFileSync(destPath, Buffer.from(base64Content, "base64"));

          // Gandakan juga berkas ke folder uploads utama agar langsung terlihat saat admin membuka uploads di File Manager
          try {
            const rootCopyName = `${path.basename(folderSubPath)}_${safeFileName}`;
            fs.copyFileSync(destPath, path.join(uploadDir, rootCopyName));
            const directRootPath = path.join(uploadDir, safeFileName);
            if (!fs.existsSync(directRootPath)) {
              fs.copyFileSync(destPath, directRootPath);
            }
            fs.utimesSync(uploadDir, new Date(), new Date());
          } catch (_) {}

          // Simpan juga ke folder public_html jika ada
          try {
            const publicHtmlUpload = path.join(process.cwd(), "public_html", "uploads", folderSubPath);
            if (!fs.existsSync(publicHtmlUpload)) fs.mkdirSync(publicHtmlUpload, { recursive: true });
            fs.copyFileSync(destPath, path.join(publicHtmlUpload, safeFileName));
          } catch (_) {}

          const fileUrl = `/uploads/${folderSubPath.replace(/\\/g, "/")}/${safeFileName}`;
          savedFiles.push({
            fieldName: field || path.parse(safeFileName).name,
            fileName: safeFileName,
            filePath: fileUrl,
            url: `https://portal.smpmaarifpdn.sch.id${fileUrl}`,
            size: fs.statSync(destPath).size
          });
        } catch (writeErr: any) {
          console.error("[Upload writeFileSync Error]:", writeErr);
        }
      }

      // 3. Hubungkan langsung ke data calon murid di MySQL jika NISN disertakan
      if (nisn && savedFiles.length > 0) {
        let candidate = spmbCandidates.find(c => (c.nisn || "").trim() === nisn || c.id === nisn);
        if (!candidate) {
          try {
            const dbCand = await findSpmbCandidateInMysql(nisn);
            if (dbCand) {
              spmbCandidates.push(dbCand);
              candidate = dbCand;
            }
          } catch (_) {}
        }

        if (candidate) {
          if (!candidate.documents || typeof candidate.documents !== 'object') candidate.documents = {};
          if (!candidate.documentsRaw || typeof candidate.documentsRaw !== 'object') candidate.documentsRaw = {};

          for (const sf of savedFiles) {
            const k = (sf.fieldName && sf.fieldName !== "file") ? sf.fieldName : (field && field.trim()) || path.parse(sf.fileName).name;
            if (k && k !== "file") {
              candidate.documents[k] = sf.filePath;
              if (fileData) {
                candidate.documentsRaw[k] = fileData;
              }
            }
          }
          candidate.documentsFolder = `/uploads/${folderSubPath.replace(/\\/g, "/")}`;
          candidate.documentsFolderName = path.basename(folderSubPath);
          candidate.googleDriveLink = `/uploads/${folderSubPath.replace(/\\/g, "/")}`;

          const isRealDoc = (val?: string) => Boolean(val && typeof val === 'string' && val.trim().length > 0 && !val.endsWith('.svg') && !val.includes('unsplash.com'));
          const allMandatoryDone = Boolean(
            isRealDoc(candidate.documents?.aktaPhoto) &&
            isRealDoc(candidate.documents?.kkPhoto) &&
            isRealDoc(candidate.documents?.pasPhoto) &&
            (isRealDoc(candidate.documents?.ktpAyahPhoto) || isRealDoc(candidate.documents?.ktpPhoto)) &&
            isRealDoc(candidate.documents?.ktpIbuPhoto)
          );
          candidate.documentsUploaded = allMandatoryDone;
          if (allMandatoryDone) {
            candidate.documentsUploadedAt = candidate.documentsUploadedAt || new Date().toISOString();
          } else {
            delete candidate.documentsUploadedAt;
          }
          candidate.updatedAt = new Date().toISOString();

          directSaveEntityToMysql("spmb_candidates", candidate).catch(() => {});
          saveState();
        }
      }

      if (savedFiles.length === 0) {
        return res.status(400).json({
          error: "Tidak ada file atau data berkas yang diterima untuk disimpan."
        });
      }

      const primary = savedFiles[0];
      return res.json({
        success: true,
        message: "Berkas berhasil diunggah dan disimpan permanen di hosting.",
        url: primary.url,
        fileUrl: primary.filePath,
        filePath: primary.filePath,
        fileName: primary.fileName,
        files: savedFiles,
        folder: folderSubPath
      });
    } catch (err: any) {
      console.error("[API Upload Error]:", err);
      return res.status(500).json({
        error: "Gagal menyimpan berkas ke hosting: " + (err?.message || err)
      });
    }
  });

  // Upload file API for admin user
  app.post("/api/admin/upload-file", upload.single("file"), async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: "Tidak ada file yang diunggah" });
    }
    const uploadedFile = req.file;
    const protocol = req.headers["x-forwarded-proto"] || req.protocol;
    const host = req.get("host");
    const fileUrl = `${protocol}://${host}/uploads/${uploadedFile.filename}`;

    res.json({
      success: true,
      url: fileUrl,
      filename: uploadedFile.filename,
      originalName: uploadedFile.originalname,
      size: uploadedFile.size,
      mimetype: uploadedFile.mimetype
    });
  });

  // Get list of uploaded files for admin
  app.get("/api/admin/uploaded-files", (req, res) => {
    try {
      if (!fs.existsSync(uploadDir)) {
        return res.json({ files: [] });
      }
      const files = fs.readdirSync(uploadDir);
      const fileList = files
        .filter(file => !file.startsWith("."))
        .map(file => {
          const filePath = path.join(uploadDir, file);
          const stats = fs.statSync(filePath);
          const protocol = req.headers["x-forwarded-proto"] || req.protocol;
          const host = req.get("host");
          const fileUrl = `${protocol}://${host}/uploads/${file}`;
          
          let displayName = file;
          const match = file.match(/^(\d+)-(.*)$/);
          if (match) {
            displayName = match[2];
          }

          return {
            filename: file,
            displayName,
            url: fileUrl,
            size: stats.size,
            createdAt: stats.mtime.toISOString()
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      res.json({ files: fileList });
    } catch (err) {
      console.error("Error reading uploads directory:", err);
      res.status(500).json({ error: "Gagal membaca daftar file" });
    }
  });

  // Delete an uploaded file
  app.delete("/api/admin/delete-file/:filename", async (req, res) => {
    try {
      const filename = req.params.filename;
      const safeFilename = path.basename(filename);
      const filePath = path.join(uploadDir, safeFilename);

      let fileExistsOnDisk = fs.existsSync(filePath);
      if (fileExistsOnDisk) {
        fs.unlinkSync(filePath);
      }

      if (fileExistsOnDisk) {
        res.json({ success: true, message: "File berhasil dihapus" });
      } else {
        res.json({ success: true, message: "File tidak ditemukan di disk" });
      }
    } catch (err) {
      console.error("Error deleting file:", err);
      res.status(500).json({ error: "Gagal menghapus file" });
    }
  });

  // Force database synchronization / status check for MySQL
  app.post("/api/admin/force-firestore-sync", async (req, res) => {
    try {
      console.log("[SYNC] Permintaan sinkronisasi manual database MySQL dari Admin Panel...");
      const testRes = await testMysqlConnection();
      if (testRes.success) {
        mysqlDatabaseStatus = "ONLINE";
        mysqlDatabaseError = null;
        dbSyncStatus = "DATABASE MYSQL ONLINE";
        dbSyncError = null;
        lastMysqlSyncTime = new Date().toISOString();
        lastSyncTime = lastMysqlSyncTime;

        // Pastikan tabel siap & sinkronisasikan snapshot terkini
        await ensureAllMysqlTablesExist();
        const fullSnapshot = await buildFullBackupSnapshot();
        const syncRes = await syncDataToMysql(fullSnapshot.snapshot || fullSnapshot);

        res.json({
          success: true,
          status: "DATABASE MYSQL ONLINE",
          lastSync: lastMysqlSyncTime,
          message: syncRes.success
            ? "Sinkronisasi ke MySQL database berhasil! Semua data terbaru tersimpan."
            : `Koneksi MySQL terhubung (${syncRes.message || "Tersimpan"}).`,
          details: syncRes
        });
      } else {
        mysqlDatabaseStatus = "OFFLINE";
        mysqlDatabaseError = testRes.message + (testRes.hint ? ` (${testRes.hint})` : "");
        dbSyncStatus = "DATABASE MYSQL OFFLINE";
        dbSyncError = mysqlDatabaseError;
        res.json({
          success: false,
          status: "DATABASE MYSQL OFFLINE",
          lastSync: lastMysqlSyncTime,
          error: mysqlDatabaseError
        });
      }
    } catch (err: any) {
      mysqlDatabaseStatus = "OFFLINE";
      mysqlDatabaseError = err.message || String(err);
      dbSyncStatus = "DATABASE MYSQL OFFLINE";
      dbSyncError = mysqlDatabaseError;
      res.json({
        success: false,
        status: "DATABASE MYSQL OFFLINE",
        error: mysqlDatabaseError
      });
    }
  });

  // Dedicated endpoint indicating MongoDB is decommissioned
  app.post("/api/admin/mongodb/disconnect", async (req, res) => {
    res.json({
      success: true,
      message: "Sistem telah sepenuhnya menggunakan MySQL sebagai Primary Database. MongoDB dinonaktifkan.",
      status: "MYSQL PRIMARY",
      lastSync: lastMysqlSyncTime || new Date().toISOString()
    });
  });

  // Database Backups - Get Backups List and Config (always discovers persistent disk snapshots)
  app.get("/api/admin/backups", (req, res) => {
    try {
      const discovered = discoverDiskBackups();
      databaseBackups.length = 0;
      databaseBackups.push(...discovered);
      const list = databaseBackups.map(b => ({
        id: b.id,
        createdAt: b.createdAt,
        type: b.type,
        description: b.description,
        sizeBytes: b.sizeBytes || 0,
        collections: b.collections || {},
        protectedDaily: Boolean(b.protectedDaily || b.type === "daily" || String(b.id).startsWith("daily-"))
      }));
      backupConfig.scheduleMode = backupConfig.scheduleMode === "interval" ? "interval" : "daily_time";
      backupConfig.scheduledTime = sanitizeBackupScheduledTime(backupConfig.scheduledTime, "14:00");
      if (backupConfig.enabled) {
        backupConfig.nextBackupTime = computeNextBackupTimeIso(backupConfig);
      }
      res.json({ success: true, backups: list, config: backupConfig });
    } catch (err: any) {
      console.error("Error retrieving backups:", err);
      res.status(500).json({ error: "Gagal mengambil daftar backup: " + err.message });
    }
  });

  // Database Backups - Update Configurations
  app.post("/api/admin/backups/config", async (req, res) => {
    try {
      const { enabled, scheduleMode, scheduledTime, intervalHours, maxBackups, autoDownloadLocal } = req.body;
      if (enabled !== undefined) backupConfig.enabled = !!enabled;
      if (scheduleMode === "daily_time" || scheduleMode === "interval") {
        backupConfig.scheduleMode = scheduleMode;
      }
      if (scheduledTime !== undefined) {
        const nextTimeStr = sanitizeBackupScheduledTime(scheduledTime, backupConfig.scheduledTime || "14:00");
        // If admin changes scheduled time to a later time today, allow today's scheduled run to trigger at the new time
        if (nextTimeStr !== backupConfig.scheduledTime) {
          const wib = getCurrentWibParts();
          const [hh, mm] = nextTimeStr.split(":").map(Number);
          if (hh * 60 + mm > wib.totalMinutes && backupConfig.lastScheduledDateKey === wib.dateKey) {
            backupConfig.lastScheduledDateKey = "";
          }
        }
        backupConfig.scheduledTime = nextTimeStr;
      }
      if (intervalHours !== undefined) backupConfig.intervalHours = Math.max(1, Number(intervalHours) || 12);
      if (maxBackups !== undefined) backupConfig.maxBackups = Math.max(2, Math.min(100, Number(maxBackups) || 10));
      if (autoDownloadLocal !== undefined) backupConfig.autoDownloadLocal = !!autoDownloadLocal;

      backupConfig.nextBackupTime = computeNextBackupTimeIso(backupConfig);

      saveConfigToMysql("backupConfig", backupConfig).catch(() => {});
      saveState();

      res.json({ success: true, config: backupConfig });
    } catch (err: any) {
      console.error("Error updating backup config:", err);
      res.status(500).json({ error: "Gagal menyimpan konfigurasi backup: " + err.message });
    }
  });

  // Helper function to calculate UTF-8 byte length safely without string slice offset range limits
  function getUtf8ByteLength(str: string): number {
    if (!str) return 0;
    let bytes = 0;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code <= 0x7f) {
        bytes += 1;
      } else if (code <= 0x7ff) {
        bytes += 2;
      } else if (code >= 0xd800 && code <= 0xdbff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    }
    return bytes;
  }

  // Helper function to build a COMPLETE 100% database backup snapshot across ALL application modules & MySQL tables
  async function buildFullBackupSnapshot() {
    // 1. Pastikan data Koperasi & Rapor Semester selalu ter-hydrate terbaru dari MySQL sebelum dibackup
    await ensureKoperasiHydrated().catch(() => {});

    // 2. Tarik data terbaru untuk seluruh tabel MySQL-direct (Buku Tamu, Surat Menyurat, Ekskul, Ujian Online CBT, Rapor Semester)
    const [
      guestBooksRes,
      correspondenceRes,
      extraMasterRes,
      extraGradesRes,
      examPacketsRes,
      examSchedulesRes,
      examSubmissionsRes,
      raporMysqlRes
    ] = await Promise.allSettled([
      getAllGuestBooksFromMysql(),
      getAllCorrespondenceLogsFromMysql(),
      getAllExtracurricularMasterFromMysql(),
      getExtracurricularGradesFromMysql(),
      getOnlineExamPacketsFromMysql(true),
      getOnlineExamSchedulesFromMysql(),
      getOnlineExamSubmissionsFromMysql(),
      getConfigFromMysql("raporSemesterData")
    ]);

    const guestBooks = guestBooksRes.status === "fulfilled" && Array.isArray(guestBooksRes.value) ? guestBooksRes.value : [];
    const correspondenceLogs = correspondenceRes.status === "fulfilled" && Array.isArray(correspondenceRes.value) ? correspondenceRes.value : [];
    const extracurricularMaster = extraMasterRes.status === "fulfilled" && Array.isArray(extraMasterRes.value) ? extraMasterRes.value : [];
    const extracurricularGrades = extraGradesRes.status === "fulfilled" && Array.isArray(extraGradesRes.value) ? extraGradesRes.value : [];
    const onlineExamPackets = examPacketsRes.status === "fulfilled" && Array.isArray(examPacketsRes.value) ? examPacketsRes.value : [];
    const onlineExamSchedules = examSchedulesRes.status === "fulfilled" && Array.isArray(examSchedulesRes.value) ? examSchedulesRes.value : [];
    const onlineExamSubmissions = examSubmissionsRes.status === "fulfilled" && Array.isArray(examSubmissionsRes.value) ? examSubmissionsRes.value : [];
    const latestRaporSemesterData =
      raporMysqlRes.status === "fulfilled" && raporMysqlRes.value && typeof raporMysqlRes.value === "object"
        ? raporMysqlRes.value
        : raporSemesterData;

    const snapshot = {
      _backupSchemaVersion: 2,
      _backedUpAt: new Date().toISOString(),
      // Data Inti Siswa, Keuangan & Transaksi
      students,
      sppBills,
      miscBills,
      savingsTransactions,
      midtransTransactions,
      voidedPayments,
      treasurerTransactions,
      teacherSalaries,
      // Data Akademik, Kurikulum, Penilaian & Rapor
      homeroomTeachers,
      subjectTeachers,
      attendanceLogs,
      teachingJournals,
      merdekaAssessments,
      classSchedules,
      curriculumSubjects,
      curriculumTpDescriptions,
      sharedLearningObjectives,
      extracurricularMaster,
      extracurricularGrades,
      // Data Ujian Online (CBT)
      onlineExamPackets,
      onlineExamSchedules,
      onlineExamSubmissions,
      // Data BK, Kesiswaan, Wali Kelas & Kepala Sekolah
      studentDevelopmentLogs,
      studentInfractionLogs,
      studentCounselingLogs,
      infractionRules,
      classAnnouncements,
      classMeetingLogs,
      principalWorkPrograms,
      teacherEvaluations,
      // Data Sarpras, SPMB, Buku Tamu, Surat Menyurat & Notifikasi
      sarprasItems,
      sarprasProposals,
      sarprasLoans,
      spmbCandidates,
      guestBooks,
      correspondenceLogs,
      notifications,
      // Data Koperasi Atribut & Kasir
      koperasiProducts,
      koperasiSales,
      koperasiRestockHistory,
      // Seluruh Pengaturan & Konfigurasi Master
      sppRates,
      salaryConfig,
      schoolIdentity,
      midtransConfig,
      whatsappConfig,
      treasurerConfig,
      principalConfig,
      sarprasConfig,
      bkConfig,
      curriculumConfig,
      adminConfig,
      spmbConfig,
      reportReleaseConfig,
      backupConfig,
      raporSemesterData: latestRaporSemesterData
    };

    const counts = {
      students: students.length,
      sppBills: sppBills.length,
      miscBills: miscBills.length,
      savingsTransactions: savingsTransactions.length,
      midtransTransactions: midtransTransactions.length,
      voidedPayments: voidedPayments.length,
      treasurerTransactions: treasurerTransactions.length,
      attendanceLogs: attendanceLogs.length,
      teachingJournals: teachingJournals.length,
      homeroomTeachers: homeroomTeachers.length,
      subjectTeachers: subjectTeachers.length,
      studentDevelopmentLogs: studentDevelopmentLogs.length,
      studentInfractionLogs: studentInfractionLogs.length,
      studentCounselingLogs: studentCounselingLogs.length,
      classAnnouncements: classAnnouncements.length,
      classMeetingLogs: classMeetingLogs.length,
      merdekaAssessments: merdekaAssessments.length,
      classSchedules: classSchedules ? classSchedules.length : 0,
      curriculumSubjects: curriculumSubjects.length,
      curriculumTpDescriptions: curriculumTpDescriptions.length,
      sharedLearningObjectives: sharedLearningObjectives.length,
      extracurricularMaster: extracurricularMaster.length,
      extracurricularGrades: extracurricularGrades.length,
      onlineExamPackets: onlineExamPackets.length,
      onlineExamSchedules: onlineExamSchedules.length,
      onlineExamSubmissions: onlineExamSubmissions.length,
      principalWorkPrograms: principalWorkPrograms.length,
      teacherEvaluations: teacherEvaluations.length,
      infractionRules: infractionRules.length,
      sarprasItems: sarprasItems.length,
      sarprasProposals: sarprasProposals.length,
      sarprasLoans: sarprasLoans.length,
      teacherSalaries: teacherSalaries.length,
      spmbCandidates: spmbCandidates.length,
      guestBooks: guestBooks.length,
      correspondenceLogs: correspondenceLogs.length,
      notifications: notifications.length,
      koperasiProducts: koperasiProducts.length,
      koperasiSales: koperasiSales.length,
      koperasiRestockHistory: koperasiRestockHistory.length
    };

    return { snapshot, counts };
  }

  // Helper function to restore a COMPLETE database backup snapshot (Restores 100% of application data collections & master configs)
  async function restoreFullBackupSnapshot(snapshot: any) {
    if (!snapshot) {
      throw new Error("Konten backup (snapshot) kosong atau tidak terdefinisi.");
    }

    if (typeof snapshot === "string") {
      try {
        snapshot = JSON.parse(snapshot);
      } catch (e) {
        throw new Error("Format file JSON snapshot tidak valid.");
      }
    }

    if (snapshot && typeof snapshot === "object") {
      if (snapshot.snapshot) {
        if (typeof snapshot.snapshot === "string") {
          try { snapshot = JSON.parse(snapshot.snapshot); } catch (e) {}
        } else if (typeof snapshot.snapshot === "object") {
          snapshot = snapshot.snapshot;
        }
      } else if (snapshot.data) {
        if (typeof snapshot.data === "string") {
          try { snapshot = JSON.parse(snapshot.data); } catch (e) {}
        } else if (typeof snapshot.data === "object") {
          snapshot = snapshot.data;
        }
      }
    }

    if (!snapshot || typeof snapshot !== "object") {
      throw new Error("Format file JSON snapshot tidak valid.");
    }

    // Helper to find collection array from multiple potential object locations and key aliases
    const getArray = (possibleKeys: string[]): any[] | null => {
      const candidates = [
        snapshot,
        snapshot.collections,
        snapshot.data,
        snapshot.snapshot,
        snapshot.db,
        snapshot.backup
      ];
      for (const cand of candidates) {
        if (!cand || typeof cand !== "object") continue;
        for (const key of possibleKeys) {
          if (Array.isArray(cand[key])) return cand[key];
        }
      }
      return null;
    };

    const studentArr = getArray(["students", "studentList", "daftar_siswa", "siswa"]);
    if (studentArr) { students.length = 0; students.push(...studentArr); }

    const sppArr = getArray(["sppBills", "spp_bills", "spp", "tagihan_spp"]);
    if (sppArr) { sppBills.length = 0; sppBills.push(...sppArr); }

    const miscArr = getArray(["miscBills", "misc_bills", "misc", "tagihan_lain"]);
    if (miscArr) { miscBills.length = 0; miscBills.push(...miscArr); }

    const savingsArr = getArray([
      "savingsTransactions",
      "savings_transactions",
      "savings",
      "tabungan",
      "savingsData",
      "savingsLogs",
      "tabungan_transaksi",
      "transaksi_tabungan",
      "savings_list"
    ]);

    if (savingsArr) {
      savingsTransactions.length = 0;
      // Sanitize and reconcile savings transactions with restored students
      savingsArr.forEach((tx: any, idx: number) => {
        if (!tx || typeof tx !== "object") return;
        
        let matchedStudent = students.find(s => s.id === tx.studentId || (tx.studentNis && s.nis === String(tx.studentNis)) || (tx.nis && s.nis === String(tx.nis)));
        if (!matchedStudent && tx.studentId) {
          matchedStudent = students.find(s => String(s.nis).trim() === String(tx.studentId).trim());
        }

        const studentId = matchedStudent ? matchedStudent.id : (tx.studentId || `unknown-std-${idx}`);
        const studentNis = matchedStudent ? matchedStudent.nis : (tx.studentNis || tx.nis);

        const cleanTx: SavingsTransaction = {
          id: String(tx.id || tx._id || `sav-restored-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 6)}`),
          studentId,
          type: (tx.type === "deposit" || tx.type === "setor" || tx.type === "kredit") ? "deposit" : "withdrawal",
          amount: Math.abs(Number(tx.amount) || 0),
          status: (tx.status === "pending" || tx.status === "failed") ? tx.status : "success",
          createdAt: tx.createdAt || tx.date || tx.timestamp || new Date().toISOString(),
          paymentMethod: tx.paymentMethod || tx.method || "Manual Teller",
          orderId: tx.orderId,
          transactionId: tx.transactionId,
          notes: tx.notes || tx.description || (tx.type === "deposit" ? "Setoran Tabungan" : "Penarikan Tabungan")
        };
        if (studentNis) {
          (cleanTx as any).studentNis = String(studentNis);
        }
        savingsTransactions.push(cleanTx);
      });
    }

    const voidedArr = getArray(["voidedPayments", "voided_payments"]);
    if (voidedArr) { voidedPayments.length = 0; voidedPayments.push(...voidedArr); }

    const notifArr = getArray(["notifications", "realtimeNotifications"]);
    if (notifArr) { notifications.length = 0; notifications.push(...notifArr); }

    const attArr = getArray(["attendanceLogs", "attendance"]);
    if (attArr) { attendanceLogs.length = 0; attendanceLogs.push(...attArr); }

    const hrArr = getArray(["homeroomTeachers", "homeroom_teachers"]);
    if (hrArr) { homeroomTeachers.length = 0; homeroomTeachers.push(...hrArr); }

    const sjArr = getArray(["subjectTeachers", "subject_teachers"]);
    if (sjArr) {
      subjectTeachers.length = 0;
      subjectTeachers.push(...sjArr.filter((st: any) => !isDummySubjectTeacher(st)));
    }

    const tjArr = getArray(["teachingJournals", "teaching_journals"]);
    if (tjArr) { teachingJournals.length = 0; teachingJournals.push(...tjArr); }

    const trArr = getArray(["treasurerTransactions", "treasurer_transactions", "kas_admin"]);
    if (trArr) { treasurerTransactions.length = 0; treasurerTransactions.push(...trArr); }

    const devArr = getArray(["studentDevelopmentLogs"]);
    if (devArr) { studentDevelopmentLogs.length = 0; studentDevelopmentLogs.push(...devArr); }

    const infArr = getArray(["studentInfractionLogs"]);
    if (infArr) { studentInfractionLogs.length = 0; studentInfractionLogs.push(...infArr); }

    const counsArr = getArray(["studentCounselingLogs"]);
    if (counsArr) { studentCounselingLogs.length = 0; studentCounselingLogs.push(...counsArr); }

    const annArr = getArray(["classAnnouncements"]);
    if (annArr) { classAnnouncements.length = 0; classAnnouncements.push(...annArr); }

    const meetArr = getArray(["classMeetingLogs"]);
    if (meetArr) { classMeetingLogs.length = 0; classMeetingLogs.push(...meetArr); }

    const merdArr = getArray(["merdekaAssessments"]);
    if (merdArr) { merdekaAssessments.length = 0; merdekaAssessments.push(...merdArr); }

    const schedArr = getArray(["classSchedules"]);
    if (schedArr) { classSchedules.length = 0; classSchedules.push(...schedArr); }

    const cSubjArr = getArray(["curriculumSubjects", "curriculum_subjects"]);
    if (cSubjArr) { curriculumSubjects.length = 0; curriculumSubjects.push(...cSubjArr); }

    const cTpArr = getArray(["curriculumTpDescriptions", "curriculum_tp_levels"]);
    if (cTpArr) { curriculumTpDescriptions.length = 0; curriculumTpDescriptions.push(...cTpArr); }

    const sloArr = getArray(["sharedLearningObjectives", "shared_learning_objectives"]);
    if (sloArr) { sharedLearningObjectives.length = 0; sharedLearningObjectives.push(...sloArr); }

    const pwpArr = getArray(["principalWorkPrograms"]);
    if (pwpArr) { principalWorkPrograms.length = 0; principalWorkPrograms.push(...pwpArr); }

    const teEvalArr = getArray(["teacherEvaluations"]);
    if (teEvalArr) { teacherEvaluations.length = 0; teacherEvaluations.push(...teEvalArr); }

    const infRuleArr = getArray(["infractionRules"]);
    if (infRuleArr) { infractionRules.length = 0; infractionRules.push(...infRuleArr); }

    const sItems = getArray(["sarprasItems"]);
    if (sItems) { sarprasItems.length = 0; sarprasItems.push(...sItems); }

    const sProps = getArray(["sarprasProposals"]);
    if (sProps) { sarprasProposals.length = 0; sarprasProposals.push(...sProps); }

    const sLoans = getArray(["sarprasLoans"]);
    if (sLoans) { sarprasLoans.length = 0; sarprasLoans.push(...sLoans); }

    const tSalaries = getArray(["teacherSalaries"]);
    if (tSalaries) { teacherSalaries.length = 0; teacherSalaries.push(...tSalaries); }

    const spmbArr = getArray(["spmbCandidates"]);
    if (spmbArr) {
      spmbCandidates.length = 0;
      spmbCandidates.push(...spmbArr);
    }

    const midtransArr = getArray([
      "midtransTransactions",
      "midtrans_transactions",
      "midtrans",
      "midtransLogs",
      "onlineTransactions",
      "transaksi_midtrans"
    ]);
    if (midtransArr) {
      midtransTransactions.length = 0;
      midtransTransactions.push(...midtransArr);
    }

    // Restore Koperasi Atribut & Kasir
    let koperasiTouched = false;
    const kopProdArr = getArray(["koperasiProducts"]);
    if (kopProdArr) { koperasiProducts = [...kopProdArr]; koperasiTouched = true; }
    const kopSalesArr = getArray(["koperasiSales"]);
    if (kopSalesArr) { koperasiSales = [...kopSalesArr]; koperasiTouched = true; }
    const kopRestockArr = getArray(["koperasiRestockHistory"]);
    if (kopRestockArr) { koperasiRestockHistory = [...kopRestockArr]; koperasiTouched = true; }
    if (koperasiTouched) {
      isKoperasiHydrated = true;
      await persistKoperasiData().catch(() => {});
    }

    // Restore Master Configs & Rapor Semester Data (and persist explicitly to MySQL app_configs)
    const configsToSave: { id: string; data: any }[] = [];
    if (snapshot.sppRates) { Object.assign(sppRates, snapshot.sppRates); configsToSave.push({ id: "sppRates", data: sppRates }); }
    if (snapshot.salaryConfig) { Object.assign(salaryConfig, snapshot.salaryConfig); configsToSave.push({ id: "salaryConfig", data: salaryConfig }); }
    if (snapshot.schoolIdentity) { Object.assign(schoolIdentity, snapshot.schoolIdentity); configsToSave.push({ id: "schoolIdentity", data: schoolIdentity }); }
    if (snapshot.midtransConfig) { Object.assign(midtransConfig, snapshot.midtransConfig); configsToSave.push({ id: "midtransConfig", data: midtransConfig }); }
    if (snapshot.whatsappConfig) { Object.assign(whatsappConfig, snapshot.whatsappConfig); configsToSave.push({ id: "whatsappConfig", data: whatsappConfig }); }
    if (snapshot.treasurerConfig) { Object.assign(treasurerConfig, snapshot.treasurerConfig); configsToSave.push({ id: "treasurerConfig", data: treasurerConfig }); }
    if (snapshot.principalConfig) { Object.assign(principalConfig, snapshot.principalConfig); configsToSave.push({ id: "principalConfig", data: principalConfig }); }
    if (snapshot.sarprasConfig) { Object.assign(sarprasConfig, snapshot.sarprasConfig); configsToSave.push({ id: "sarprasConfig", data: sarprasConfig }); }
    if (snapshot.bkConfig) { Object.assign(bkConfig, snapshot.bkConfig); configsToSave.push({ id: "bkConfig", data: bkConfig }); }
    if (snapshot.curriculumConfig) { Object.assign(curriculumConfig, snapshot.curriculumConfig); configsToSave.push({ id: "curriculumConfig", data: curriculumConfig }); }
    if (snapshot.adminConfig) { Object.assign(adminConfig, snapshot.adminConfig); configsToSave.push({ id: "adminConfig", data: adminConfig }); }
    if (snapshot.spmbConfig) { Object.assign(spmbConfig, snapshot.spmbConfig); configsToSave.push({ id: "spmbConfig", data: spmbConfig }); }
    if (snapshot.reportReleaseConfig) {
      applyAuthoritativeReportReleaseConfig(snapshot.reportReleaseConfig);
      configsToSave.push({ id: "reportReleaseConfig", data: reportReleaseConfig });
    }
    if (snapshot.raporSemesterData && typeof snapshot.raporSemesterData === "object") {
      raporSemesterData = {
        ...raporSemesterData,
        ...snapshot.raporSemesterData
      };
      configsToSave.push({ id: "raporSemesterData", data: raporSemesterData });
    }

    if (configsToSave.length > 0) {
      await saveConfigsBatchToMysql(configsToSave).catch(err =>
        console.warn("[Restore Configs Batch MySQL Warning]:", err?.message || err)
      );
    }

    // Restore seluruh tabel MySQL-direct & suplemental (Kurikulum, Bank TP, Buku Tamu, Surat, Ekskul, Ujian Online CBT)
    await restoreSupplementalTablesToMysql(snapshot, "replace").catch(err =>
      console.warn("[Restore Supplemental Tables Warning]:", err?.message || err)
    );

    // Apply default initial authoritative map ONLY for students who have no savingsBalance defined
    applyAuthoritativeSavingsBalances(students);

    saveState();
    triggerFirestoreSync();
  }

  // Non-Destructive Smart Merge Restore:
  // Menggabungkan SELURUH data yang hilang dari snapshot backup TANPA menghapus data lebih baru (misal nilai rapor hari ini)
  async function mergeFullBackupSnapshot(rawSnapshot: any): Promise<SmartMergeReport> {
    let snapshot = rawSnapshot;
    if (!snapshot) {
      throw new Error("Konten backup (snapshot) kosong atau tidak terdefinisi.");
    }
    if (typeof snapshot === "string") {
      snapshot = JSON.parse(snapshot);
    }
    if (snapshot && typeof snapshot === "object") {
      if (snapshot.snapshot) {
        snapshot = typeof snapshot.snapshot === "string" ? JSON.parse(snapshot.snapshot) : snapshot.snapshot;
      } else if (snapshot.data) {
        snapshot = typeof snapshot.data === "string" ? JSON.parse(snapshot.data) : snapshot.data;
      }
    }
    if (!snapshot || typeof snapshot !== "object") {
      throw new Error("Format file JSON snapshot tidak valid.");
    }

    const getArray = (possibleKeys: string[]): any[] | null => {
      const candidates = [snapshot, snapshot.collections, snapshot.data, snapshot.snapshot, snapshot.db, snapshot.backup];
      for (const cand of candidates) {
        if (!cand || typeof cand !== "object") continue;
        for (const key of possibleKeys) {
          if (Array.isArray(cand[key])) return cand[key];
        }
      }
      return null;
    };

    const report: SmartMergeReport = {
      mode: "merge",
      added: {},
      updated: {},
      totalAdded: 0,
      totalUpdated: 0
    };

    const recordCounts = (name: string, res: { addedItems: any[]; updatedItems: any[] }) => {
      if (res.addedItems.length > 0) {
        report.added[name] = res.addedItems.length;
        report.totalAdded += res.addedItems.length;
      }
      if (res.updatedItems.length > 0) {
        report.updated[name] = res.updatedItems.length;
        report.totalUpdated += res.updatedItems.length;
      }
    };

    const persistPromises: Promise<any>[] = [];

    // 1. Students (deduplicate by id OR trimmed NIS so no duplicate students are created)
    const studentArr = getArray(["students", "studentList", "daftar_siswa", "siswa"]);
    if (studentArr) {
      const existingNis = new Set(students.map(s => String(s.nis || "").trim()).filter(Boolean));
      const existingIds = new Set(students.map(s => String(s.id || "")));
      const addedStudents: any[] = [];
      for (const inc of studentArr) {
        if (!inc || typeof inc !== "object" || !inc.id) continue;
        const nisTrim = String(inc.nis || "").trim();
        if (existingIds.has(String(inc.id)) || (nisTrim && existingNis.has(nisTrim))) continue;
        students.push(inc);
        existingIds.add(String(inc.id));
        if (nisTrim) existingNis.add(nisTrim);
        addedStudents.push(inc);
      }
      recordCounts("students", { addedItems: addedStudents, updatedItems: [] });
      if (addedStudents.length > 0) {
        persistPromises.push(persistEntities("students", addedStudents));
      }
    }

    // 2. SPP Bills
    const sppRes = mergeArrayCollection({
      target: sppBills,
      incoming: getArray(["sppBills", "spp_bills", "spp", "tagihan_spp"]),
      shouldUpgradeExisting: shouldUpgradeBill
    });
    recordCounts("sppBills", sppRes);
    const touchedSpp = [...sppRes.addedItems, ...sppRes.updatedItems];
    if (touchedSpp.length > 0) persistPromises.push(persistEntities("sppBills", touchedSpp));

    // 3. Misc Bills
    const miscRes = mergeArrayCollection({
      target: miscBills,
      incoming: getArray(["miscBills", "misc_bills", "misc", "tagihan_lain"]),
      shouldUpgradeExisting: shouldUpgradeBill
    });
    recordCounts("miscBills", miscRes);
    const touchedMisc = [...miscRes.addedItems, ...miscRes.updatedItems];
    if (touchedMisc.length > 0) persistPromises.push(persistEntities("miscBills", touchedMisc));

    // 4. Savings Transactions
    const savRes = mergeArrayCollection({
      target: savingsTransactions,
      incoming: getArray(["savingsTransactions", "savings_transactions", "savings", "tabungan"])
    });
    recordCounts("savingsTransactions", savRes);
    if (savRes.addedItems.length > 0) persistPromises.push(persistEntities("savingsTransactions", savRes.addedItems));

    // 5. Midtrans Transactions
    const mtRes = mergeArrayCollection({
      target: midtransTransactions,
      incoming: getArray(["midtransTransactions", "midtrans_transactions", "midtrans"]),
      shouldUpgradeExisting: shouldUpgradeNewerTimestamp
    });
    recordCounts("midtransTransactions", mtRes);
    const touchedMt = [...mtRes.addedItems, ...mtRes.updatedItems];
    if (touchedMt.length > 0) persistPromises.push(persistEntities("midtransTransactions", touchedMt));

    // 5B. Voided Payments
    const vpRes = mergeArrayCollection({
      target: voidedPayments,
      incoming: getArray(["voidedPayments", "voided_payments"])
    });
    recordCounts("voidedPayments", vpRes);
    if (vpRes.addedItems.length > 0) persistPromises.push(persistEntities("voidedPayments", vpRes.addedItems));

    // 6. Treasurer Transactions
    const trxRes = mergeArrayCollection({
      target: treasurerTransactions,
      incoming: getArray(["treasurerTransactions", "treasurer_transactions", "kas_admin"])
    });
    recordCounts("treasurerTransactions", trxRes);
    if (trxRes.addedItems.length > 0) persistPromises.push(persistEntities("treasurerTransactions", trxRes.addedItems));

    // 7. Attendance Logs
    const attRes = mergeArrayCollection({
      target: attendanceLogs,
      incoming: getArray(["attendanceLogs", "attendance"])
    });
    recordCounts("attendanceLogs", attRes);
    if (attRes.addedItems.length > 0) persistPromises.push(persistEntities("attendance", attRes.addedItems));

    // 8. Teaching Journals
    const tjRes = mergeArrayCollection({
      target: teachingJournals,
      incoming: getArray(["teachingJournals", "teaching_journals"])
    });
    recordCounts("teachingJournals", tjRes);
    if (tjRes.addedItems.length > 0) persistPromises.push(persistEntities("journal", tjRes.addedItems));

    // 9. Merdeka Assessments (Field-level non-destructive recovery: pulihkan record hilang & slot nilai kosong tanpa menimpa nilai baru)
    const maRes = mergeMerdekaAssessmentsFieldLevel(
      merdekaAssessments,
      getArray(["merdekaAssessments", "merdeka_assessments"]),
      { dryRun: false }
    );
    recordCounts("merdekaAssessments", maRes);
    const touchedMa = [...maRes.addedItems, ...maRes.updatedItems];
    if (touchedMa.length > 0) persistPromises.push(persistEntities("merdekaAssessments", touchedMa));

    // 10. SPMB Candidates
    const spmbRes = mergeArrayCollection({
      target: spmbCandidates,
      incoming: getArray(["spmbCandidates"]),
      shouldUpgradeExisting: shouldUpgradeNewerTimestamp
    });
    recordCounts("spmbCandidates", spmbRes);
    const touchedSpmb = [...spmbRes.addedItems, ...spmbRes.updatedItems];
    if (touchedSpmb.length > 0) persistPromises.push(persistEntities("spmbCandidates", touchedSpmb));

    // 11. Teachers, Schedules, Kurikulum & Bank TP
    const hrRes = mergeArrayCollection({ target: homeroomTeachers, incoming: getArray(["homeroomTeachers", "homeroom_teachers"]) });
    recordCounts("homeroomTeachers", hrRes);
    if (hrRes.addedItems.length > 0) persistPromises.push(persistEntities("homeroomTeachers", hrRes.addedItems));

    const stIncoming = getArray(["subjectTeachers", "subject_teachers"]);
    const stRes = mergeArrayCollection({
      target: subjectTeachers,
      incoming: stIncoming ? stIncoming.filter((st: any) => !isDummySubjectTeacher(st)) : null
    });
    recordCounts("subjectTeachers", stRes);
    if (stRes.addedItems.length > 0) persistPromises.push(persistEntities("subjectTeachers", stRes.addedItems));

    const schedRes = mergeArrayCollection({ target: classSchedules, incoming: getArray(["classSchedules"]) });
    recordCounts("classSchedules", schedRes);
    if (schedRes.addedItems.length > 0) persistPromises.push(persistEntities("classSchedules", schedRes.addedItems));

    const cSubjRes = mergeArrayCollection({ target: curriculumSubjects, incoming: getArray(["curriculumSubjects", "curriculum_subjects"]) });
    recordCounts("curriculumSubjects", cSubjRes);

    const cTpRes = mergeArrayCollection({ target: curriculumTpDescriptions, incoming: getArray(["curriculumTpDescriptions", "curriculum_tp_levels"]) });
    recordCounts("curriculumTpDescriptions", cTpRes);

    const sloRes = mergeArrayCollection({ target: sharedLearningObjectives, incoming: getArray(["sharedLearningObjectives", "shared_learning_objectives"]) });
    recordCounts("sharedLearningObjectives", sloRes);

    // 12. BK, Kesiswaan, Wali Kelas, Kepsek, Sarpras, Notifikasi & Gaji Guru
    const devRes = mergeArrayCollection({ target: studentDevelopmentLogs, incoming: getArray(["studentDevelopmentLogs"]) });
    recordCounts("studentDevelopmentLogs", devRes);
    if (devRes.addedItems.length > 0) persistPromises.push(persistEntities("studentDevelopmentLogs", devRes.addedItems));

    const infRes = mergeArrayCollection({ target: studentInfractionLogs, incoming: getArray(["studentInfractionLogs"]) });
    recordCounts("studentInfractionLogs", infRes);
    if (infRes.addedItems.length > 0) persistPromises.push(persistEntities("studentInfractionLogs", infRes.addedItems));

    const infRuleRes = mergeArrayCollection({ target: infractionRules, incoming: getArray(["infractionRules"]) });
    recordCounts("infractionRules", infRuleRes);
    if (infRuleRes.addedItems.length > 0) persistPromises.push(persistEntities("infractionRules", infRuleRes.addedItems));

    const counsRes = mergeArrayCollection({ target: studentCounselingLogs, incoming: getArray(["studentCounselingLogs"]) });
    recordCounts("studentCounselingLogs", counsRes);
    if (counsRes.addedItems.length > 0) persistPromises.push(persistEntities("studentCounselingLogs", counsRes.addedItems));

    const annRes = mergeArrayCollection({ target: classAnnouncements, incoming: getArray(["classAnnouncements"]) });
    recordCounts("classAnnouncements", annRes);
    if (annRes.addedItems.length > 0) persistPromises.push(persistEntities("classAnnouncements", annRes.addedItems));

    const meetRes = mergeArrayCollection({ target: classMeetingLogs, incoming: getArray(["classMeetingLogs"]) });
    recordCounts("classMeetingLogs", meetRes);
    if (meetRes.addedItems.length > 0) persistPromises.push(persistEntities("classMeetingLogs", meetRes.addedItems));

    const pwpRes = mergeArrayCollection({ target: principalWorkPrograms, incoming: getArray(["principalWorkPrograms"]) });
    recordCounts("principalWorkPrograms", pwpRes);
    if (pwpRes.addedItems.length > 0) persistPromises.push(persistEntities("principalWorkPrograms", pwpRes.addedItems));

    const evalRes = mergeArrayCollection({ target: teacherEvaluations, incoming: getArray(["teacherEvaluations"]) });
    recordCounts("teacherEvaluations", evalRes);
    if (evalRes.addedItems.length > 0) persistPromises.push(persistEntities("teacherEvaluations", evalRes.addedItems));

    const sItemRes = mergeArrayCollection({ target: sarprasItems, incoming: getArray(["sarprasItems"]) });
    recordCounts("sarprasItems", sItemRes);
    if (sItemRes.addedItems.length > 0) persistPromises.push(persistEntities("sarprasItems", sItemRes.addedItems));

    const sPropRes = mergeArrayCollection({ target: sarprasProposals, incoming: getArray(["sarprasProposals"]) });
    recordCounts("sarprasProposals", sPropRes);
    if (sPropRes.addedItems.length > 0) persistPromises.push(persistEntities("sarprasProposals", sPropRes.addedItems));

    const sLoanRes = mergeArrayCollection({ target: sarprasLoans, incoming: getArray(["sarprasLoans"]) });
    recordCounts("sarprasLoans", sLoanRes);
    if (sLoanRes.addedItems.length > 0) persistPromises.push(persistEntities("sarprasLoans", sLoanRes.addedItems));

    const notifRes = mergeArrayCollection({ target: notifications, incoming: getArray(["notifications", "realtimeNotifications"]) });
    recordCounts("notifications", notifRes);
    if (notifRes.addedItems.length > 0) persistPromises.push(persistEntities("notifications", notifRes.addedItems));

    const salRes = mergeArrayCollection({ target: teacherSalaries, incoming: getArray(["teacherSalaries"]) });
    recordCounts("teacherSalaries", salRes);
    if (salRes.addedItems.length > 0) persistPromises.push(persistEntities("teacherSalaries", salRes.addedItems));

    // 13. Koperasi (non-destructive merge by id)
    await ensureKoperasiHydrated().catch(() => {});
    const kopProdRes = mergeArrayCollection({ target: koperasiProducts, incoming: getArray(["koperasiProducts"]) });
    recordCounts("koperasiProducts", kopProdRes);
    const kopSalesRes = mergeArrayCollection({ target: koperasiSales, incoming: getArray(["koperasiSales"]) });
    recordCounts("koperasiSales", kopSalesRes);
    const kopRestockRes = mergeArrayCollection({ target: koperasiRestockHistory, incoming: getArray(["koperasiRestockHistory"]) });
    recordCounts("koperasiRestockHistory", kopRestockRes);
    if (kopProdRes.addedItems.length > 0 || kopSalesRes.addedItems.length > 0 || kopRestockRes.addedItems.length > 0) {
      persistPromises.push(persistKoperasiData());
    }

    // 14. Supplemental MySQL-direct tables (Kurikulum, Bank TP, Buku Tamu, Surat, Ekskul, Ujian Online CBT)
    const suppRes = await restoreSupplementalTablesToMysql(snapshot, "merge").catch(() => ({
      success: false,
      added: {} as Record<string, number>,
      synced: {} as Record<string, number>
    }));
    for (const [k, cnt] of Object.entries(suppRes.added || {})) {
      if (cnt > 0 && !report.added[k]) {
        report.added[k] = cnt;
        report.totalAdded += cnt;
      }
    }

    // Recalculate savings balances accurately after merging savings transactions & students
    if ((report.added.students || 0) > 0 || (report.added.savingsTransactions || 0) > 0) {
      applyAuthoritativeSavingsBalances(students);
      persistPromises.push(persistEntities("students", students));
    }

    await Promise.allSettled(persistPromises);
    saveState();
    updateLiveDatabaseWatermark();
    return report;
  }

  // Database Backups - Create a Backup Snapshot (also refreshes protected daily snapshot)
  app.post("/api/admin/backups/create", async (req, res) => {
    try {
      const { type, description } = req.body;
      const backupId = `bkp-${Date.now()}`;
      const createdAt = new Date().toISOString();

      const { snapshot, counts } = await buildFullBackupSnapshot();
      const snapshotStr = JSON.stringify(snapshot);
      const sizeBytes = getUtf8ByteLength(snapshotStr);

      const { entry, updatedList } = persistBackupSnapshotToDisk({
        id: backupId,
        type: type === "auto" ? "auto" : type === "daily" ? "daily" : "manual",
        description: description || (type === "auto" ? "Backup Otomatis Database" : "Backup Manual Admin"),
        snapshotStr,
        sizeBytes,
        collections: counts,
        maxPeriodicBackups: backupConfig.maxBackups,
        currentList: databaseBackups
      });

      databaseBackups.length = 0;
      databaseBackups.push(...updatedList);

      backupConfig.lastBackupTime = createdAt;
      backupConfig.nextBackupTime = computeNextBackupTimeIso(backupConfig);

      saveConfigToMysql("backupConfig", backupConfig).catch(() => {});
      saveState();

      res.json({ success: true, backup: { id: entry.id, createdAt: entry.createdAt, sizeBytes, description: entry.description } });
    } catch (err: any) {
      console.error("Error creating backup:", err);
      res.status(500).json({ error: "Gagal membuat backup data: " + err.message });
    }
  });

  // Database Backups - Download Backup File (path-confined)
  app.get("/api/admin/backups/:id/download", (req, res) => {
    try {
      const { id } = req.params;
      if (!/^[a-zA-Z0-9._-]+$/.test(id)) {
        return res.status(400).send("ID backup tidak valid.");
      }
      const backup = databaseBackups.find(b => b.id === id);
      let content = backup?.data || readDiskBackupFileById(id);
      if (!content) {
        return res.status(404).send("File arsip backup tidak ditemukan pada media penyimpanan.");
      }
      res.setHeader("Content-Disposition", `attachment; filename=SIS_Backup_${id}.json`);
      res.setHeader("Content-Type", "application/json");
      res.send(content);
    } catch (err: any) {
      console.error("Error downloading backup:", err);
      res.status(500).send("Gagal mengunduh file backup: " + err.message);
    }
  });

  // Database Backups - Restore Backup (supports mode: "merge" | "replace")
  app.post("/api/admin/backups/restore", async (req, res) => {
    try {
      const { id, mode } = req.body;
      if (!id || !/^[a-zA-Z0-9._-]+$/.test(String(id))) {
        return res.status(400).json({ error: "ID backup tidak valid." });
      }
      const backup = databaseBackups.find(b => b.id === id);
      const content = backup?.data || readDiskBackupFileById(String(id));
      if (!content) {
        return res.status(404).json({ error: "File arsip backup tidak ditemukan di media penyimpanan." });
      }

      const snapshot = JSON.parse(content);
      if (mode === "merge") {
        const report = await mergeFullBackupSnapshot(snapshot);
        return res.json({
          success: true,
          mode: "merge",
          report,
          message: `Smart Merge selesai: ${report.totalAdded} data baru dipulihkan dan ${report.totalUpdated} data diperbarui tanpa menghapus data terbaru lainnya.`
        });
      }

      await restoreFullBackupSnapshot(snapshot);
      // Persist restored data directly to MySQL so it survives restarts
      const { snapshot: fullSnap } = await buildFullBackupSnapshot();
      await syncDataToMysql(fullSnap).catch(err => console.error("[Restore MySQL Push Error]:", err));
      acknowledgeMigrationDrift(computeLiveWatermarkSnapshot());

      res.json({ success: true, mode: "replace", message: "Restorasi penuh data database berhasil diselesaikan dan disinkronkan ke MySQL." });
    } catch (err: any) {
      console.error("Error restoring backup:", err);
      res.status(500).json({ error: "Gagal merestorasi backup data: " + err.message });
    }
  });

  // Database Backups - Restore Backup from Uploaded JSON file (supports mode: "merge" | "replace")
  app.post("/api/admin/backups/restore-upload", async (req, res) => {
    try {
      const { snapshot, mode } = req.body;
      if (!snapshot) {
        return res.status(400).json({ error: "Konten backup (snapshot) tidak ditemukan atau kosong." });
      }

      if (mode === "merge") {
        const report = await mergeFullBackupSnapshot(snapshot);
        return res.json({
          success: true,
          mode: "merge",
          report,
          message: `Smart Merge file lokal selesai: ${report.totalAdded} data baru dipulihkan dan ${report.totalUpdated} data diperbarui ke MySQL tanpa menimpa data terbaru.`
        });
      }

      await restoreFullBackupSnapshot(snapshot);
      const { snapshot: fullSnap } = await buildFullBackupSnapshot();
      await syncDataToMysql(fullSnap).catch(err => console.error("[Restore Upload MySQL Push Error]:", err));
      acknowledgeMigrationDrift(computeLiveWatermarkSnapshot());

      res.json({ success: true, mode: "replace", message: "Restorasi data database dari file backup lokal berhasil diselesaikan dan disinkronkan ke MySQL." });
    } catch (err: any) {
      console.error("Error restoring uploaded backup:", err);
      res.status(500).json({ error: "Gagal merestorasi backup lokal: " + err.message });
    }
  });

  // Assessment-Specific Non-Destructive Recovery Preview (scans disk backups without mutating DB)
  app.get("/api/admin/assessments/recovery-preview", async (req, res) => {
    try {
      const preview = await recoverMissingAssessmentsFromBackups({ dryRun: true, persistToMysql: false });
      res.json({
        success: true,
        currentAssessmentCount: merdekaAssessments.length,
        ...preview
      });
    } catch (err: any) {
      console.error("Error previewing assessment recovery:", err);
      res.status(500).json({ error: "Gagal memindai arsip backup penilaian: " + (err?.message || err) });
    }
  });

  // Assessment-Specific Non-Destructive Recovery Execution (from all server backups, specific backupId, or uploaded JSON snapshot)
  app.post("/api/admin/assessments/recover", async (req, res) => {
    try {
      const { backupId, snapshot } = req.body || {};
      if (backupId && !/^[a-zA-Z0-9._-]+$/.test(String(backupId))) {
        return res.status(400).json({ error: "ID backup tidak valid." });
      }
      const result = await recoverMissingAssessmentsFromBackups({
        backupId: backupId ? String(backupId) : undefined,
        uploadedSnapshot: snapshot || undefined,
        dryRun: false,
        persistToMysql: true
      });
      res.json({
        success: true,
        currentAssessmentCount: merdekaAssessments.length,
        ...result,
        message:
          result.addedRecords > 0 || result.healedRecords > 0
            ? `Berhasil memulihkan ${result.addedRecords} data penilaian hilang dan melengkapi ${result.healedRecords} data penilaian (${result.restoredSlots} slot nilai TP/PTS/PAS) ke MySQL tanpa menimpa nilai terbaru.`
            : "Seluruh data penilaian pada database saat ini sudah lengkap dibandingkan arsip backup yang tersedia."
      });
    } catch (err: any) {
      console.error("Error recovering assessments:", err);
      res.status(500).json({ error: "Gagal memulihkan data penilaian: " + (err?.message || err) });
    }
  });

  // Database Backups - Delete Backup Record (path-confined)
  app.delete("/api/admin/backups/:id", async (req, res) => {
    try {
      const { id } = req.params;
      if (!/^[a-zA-Z0-9._-]+$/.test(id)) {
        return res.status(400).json({ error: "ID backup tidak valid." });
      }
      const updated = removeDiskBackupFile(id, databaseBackups);
      databaseBackups.length = 0;
      databaseBackups.push(...updated);
      saveState();

      res.json({ success: true, message: "Backup data berhasil dihapus." });
    } catch (err: any) {
      console.error("Error deleting backup:", err);
      res.status(500).json({ error: "Gagal menghapus backup: " + err.message });
    }
  });

  // ==========================================================
  // HOSTINGER MIGRATION RESILIENCE & DISASTER RECOVERY ROUTES
  // ==========================================================
  app.get("/api/admin/resilience/status", (req, res) => {
    try {
      const cfg = getSanitizedConfig();
      const queue = getPendingQueueSummary();
      const dailyBackups = databaseBackups.filter(
        b => b.protectedDaily || b.type === "daily" || String(b.id).startsWith("daily-")
      );
      res.json({
        success: true,
        mysqlStatus: mysqlDatabaseStatus,
        activeHost: cfg.host,
        database: cfg.database,
        fallbackHosts: cfg.fallbackHosts || [],
        lastFailoverEvent: getLastFailoverEvent(),
        queue,
        driftAlert: getActiveDriftAlert(),
        storedWatermark: loadStoredWatermark(),
        liveWatermark: computeLiveWatermarkSnapshot(),
        dailyBackupsCount: dailyBackups.length,
        latestDailyBackup: dailyBackups[0] ? { id: dailyBackups[0].id, createdAt: dailyBackups[0].createdAt, sizeBytes: dailyBackups[0].sizeBytes } : null
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || "Gagal memuat status proteksi data." });
    }
  });

  app.post("/api/admin/resilience/flush-queue", async (req, res) => {
    try {
      if (mysqlDatabaseStatus !== "ONLINE") {
        const failover = await connectWithHostingerFailover();
        if (failover.testRes.success) {
          mysqlDatabaseStatus = "ONLINE";
          mysqlDatabaseError = null;
          dbSyncStatus = failover.failoverUsed
            ? `DATABASE MYSQL ONLINE (AUTO-FAILOVER -> ${failover.activeHost})`
            : "DATABASE MYSQL ONLINE (PRIMARY ENGINE)";
          dbSyncError = null;
        }
      }
      const flushRes = await flushPendingWritesToMysql();
      res.json({
        success: flushRes.remaining === 0,
        ...flushRes,
        message: flushRes.flushed > 0
          ? `Berhasil mengirim ulang ${flushRes.flushed} perubahan tertunda ke MySQL.${flushRes.remaining > 0 ? ` Sisa ${flushRes.remaining} antrean.` : ""}`
          : flushRes.remaining === 0
            ? "Tidak ada antrean tertunda. Semua data sudah tersinkron di MySQL."
            : `Belum dapat mengirim ${flushRes.remaining} antrean ke MySQL (${flushRes.lastError || "koneksi offline"}).`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || "Gagal memproses antrean MySQL." });
    }
  });

  app.post("/api/admin/resilience/pull-refresh", async (req, res) => {
    try {
      const failover = await connectWithHostingerFailover();
      if (!failover.testRes.success) {
        return res.status(503).json({
          success: false,
          error: failover.testRes.message || "Database MySQL tidak dapat dijangkau.",
          hint: failover.testRes.hint
        });
      }

      mysqlDatabaseStatus = "ONLINE";
      mysqlDatabaseError = null;
      dbSyncStatus = failover.failoverUsed
        ? `DATABASE MYSQL ONLINE (AUTO-FAILOVER -> ${failover.activeHost})`
        : "DATABASE MYSQL ONLINE (PRIMARY ENGINE)";
      dbSyncError = null;

      // Flush pending WAL writes first so nothing in queue is overwritten
      const flushRes = await flushPendingWritesToMysql();

      const pullRes = await pullDataFromMysql();
      if (!pullRes.success || !pullRes.data) {
        return res.status(500).json({
          success: false,
          error: pullRes.message || "Gagal memuat ulang data dari MySQL."
        });
      }

      applyDataFromMysql(pullRes.data);
      isMysqlHydrated = true;
      lastMysqlSyncTime = new Date().toISOString();
      lastSyncTime = lastMysqlSyncTime;
      applyAuthoritativeSavingsBalances(students);

      const wmEval = updateLiveDatabaseWatermark();

      res.json({
        success: true,
        activeHost: failover.activeHost,
        failoverUsed: failover.failoverUsed,
        flushedPending: flushRes.flushed,
        counts: pullRes.counts,
        driftAlert: wmEval.driftAlert,
        liveWatermark: computeLiveWatermarkSnapshot(),
        message: `Cache memori server berhasil dimuat ulang langsung dari MySQL (${failover.activeHost}): ${pullRes.counts?.students || students.length} siswa, ${pullRes.counts?.savingsTransactions || savingsTransactions.length} tabungan, ${pullRes.counts?.treasurerTransactions || treasurerTransactions.length} kas.`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || "Gagal memuat ulang cache dari MySQL." });
    }
  });

  app.post("/api/admin/resilience/acknowledge-drift", (req, res) => {
    try {
      const baseline = acknowledgeMigrationDrift(computeLiveWatermarkSnapshot());
      res.json({
        success: true,
        watermark: baseline,
        message: "Baseline pemeriksaan database diperbarui sesuai kondisi MySQL saat ini."
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || "Gagal mereset peringatan drift." });
    }
  });


  // Get dynamic SPP config rates
  app.get("/api/admin/spp-config", async (req, res) => {
    try {
      const mysqlCfg = await getConfigFromMysql("sppRates");
      if (mysqlCfg && typeof mysqlCfg === "object") {
        Object.assign(sppRates, mysqlCfg);
      }
    } catch (_) {}
    res.json({ success: true, sppRates });
  });

  // Update dynamic SPP config rates and retroactively update all existing unpaid bills matching the rates
  app.post("/api/admin/set-spp-config", async (req, res) => {
    const { grade7, grade8, grade9, updateExistingUnpaid } = req.body;
    
    if (grade7 !== undefined) sppRates.grade7 = Number(grade7) || 0;
    if (grade8 !== undefined) sppRates.grade8 = Number(grade8) || 0;
    if (grade9 !== undefined) sppRates.grade9 = Number(grade9) || 0;

    let updatedBillsCount = 0;
    const touchedBills: SppBill[] = [];

    if (updateExistingUnpaid) {
      // Loop through unpaid bills only so paid bills are never altered
      sppBills.forEach(bill => {
        if (bill.status !== "paid") {
          const student = students.find(s => s.id === bill.studentId);
          if (student) {
            const currentExpectedAmount = getSppAmountForStudent(student);
            if (bill.amount !== currentExpectedAmount) {
              bill.amount = currentExpectedAmount;
              updatedBillsCount++;
              touchedBills.push(bill);
            }
          }
        }
      });
    }

    // Broadcast SSE notification
    const notification: RealtimeNotification = {
      id: `notif-spp-config-${Date.now()}`,
      title: "Konfigurasi SPP Diperbarui",
      message: `Nominal SPP tingkat berhasil diperbarui (Kl. 7: Rp ${sppRates.grade7.toLocaleString('id-ID')}, Kl. 8: Rp ${sppRates.grade8.toLocaleString('id-ID')}, Kl. 9: Rp ${sppRates.grade9.toLocaleString('id-ID')}). ${updatedBillsCount > 0 ? `Berhasil menyesuaikan nominal pada ${updatedBillsCount} tagihan.` : ''}`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    await saveConfigToMysql("sppRates", sppRates);
    if (touchedBills.length > 0) {
      persistEntities("sppBills", touchedBills).catch(err => console.error("[MySQL SPP Rate Update Bills Error]:", err));
    }
    saveState();

    res.json({ success: true, sppRates, updatedBillsCount });
  });

  // Get School Identity settings
  app.get("/api/school-identity", async (req, res) => {
    await refreshConfigsFromMysql();
    res.json({ success: true, schoolIdentity: { ...schoolIdentity, sppRates } });
  });

  // Fast single-roundtrip bootstrap endpoint for instant frontend hydration
  app.get("/api/bootstrap", (req, res) => {
    const role = String(req.query.role || "").trim().toLowerCase();
    const studentId = String(req.query.studentId || "").trim();

    // Ensure homeroom subject mappings are normalized
    homeroomTeachers.forEach(ht => {
      const authMap = AUTHORITATIVE_HOMEROOM_MAP[ht.username.toLowerCase()];
      if (authMap) {
        if (!ht.subject) {
          ht.subject = authMap.subject;
          ht.subjectId = authMap.subjectId;
        }
        if (!ht.subjects || ht.subjects.length === 0) {
          ht.subjects = [ht.subject || authMap.subject];
        }
      }
    });

    const isStaffRole =
      role === "admin" ||
      role === "homeroom" ||
      role === "treasurer" ||
      role === "principal" ||
      role === "waka_kurikulum" ||
      role === "waka_sarpras" ||
      role === "bk" ||
      role === "subject_teacher";

    let targetStudent: Student | null = null;
    if (studentId) {
      targetStudent = students.find(s => s.id === studentId || s.nis === studentId) || null;
    } else if (students.length > 0) {
      targetStudent = students[0];
    }

    let billsPayload: SppBill[] = [];
    let transactionsPayload: SavingsTransaction[] = [];

    if (role === "admin" || role === "homeroom" || role === "treasurer" || role === "principal") {
      billsPayload = sppBills;
      transactionsPayload = savingsTransactions;
    } else if (targetStudent) {
      billsPayload = sppBills.filter(b => b.studentId === targetStudent!.id);
      transactionsPayload = savingsTransactions.filter(t => t.studentId === targetStudent!.id);
    }

    res.json({
      success: true,
      schoolIdentity: { ...schoolIdentity, sppRates },
      students,
      homerooms: homeroomTeachers,
      subjectTeachers,
      schedules: classSchedules,
      miscBills,
      bills: billsPayload,
      transactions: transactionsPayload,
      currentStudent: targetStudent,
      notifications: notifications.slice(0, 100),
      midtransConfig: {
        merchantId: midtransConfig.merchantId,
        clientKey: midtransConfig.clientKey,
        hasServerKey: !!midtransConfig.serverKey,
        isProduction: midtransConfig.isProduction,
        isDisabled: !!midtransConfig.isDisabled,
        adminFee: 0,
        systemMaintenanceFee: 0,
        chargeFeesToUser: false,
        hasPin: !!midtransConfig.pin
      },
      isStaffRole
    });
  });

  // Update School Identity settings
  app.post("/api/admin/set-school-identity", async (req, res) => {
    try {
      const { name, subheading, accreditation, address, phone, principal, principalSignature, treasurer, logo, logo2, loadingLogo, letterhead, treasurerSignature, schoolStamp, apkUrl, iosUrl, treasurerSkUrl, sarprasSkUrl, paymentCardTemplate, favicon, activeAcademicYear } = req.body;
      
      if (name !== undefined) schoolIdentity.name = String(name).trim();
      if (subheading !== undefined) schoolIdentity.subheading = String(subheading).trim();
      if (accreditation !== undefined) schoolIdentity.accreditation = String(accreditation).trim();
      if (address !== undefined) schoolIdentity.address = String(address).trim();
      if (phone !== undefined) schoolIdentity.phone = String(phone).trim();
      if (principal !== undefined) schoolIdentity.principal = String(principal).trim();
      if (principalSignature !== undefined) (schoolIdentity as any).principalSignature = String(principalSignature);
      if (treasurer !== undefined) schoolIdentity.treasurer = String(treasurer).trim();
      if (logo !== undefined) schoolIdentity.logo = String(logo); // can be empty or base64 data URI
      if (logo2 !== undefined) (schoolIdentity as any).logo2 = String(logo2); // can be empty or base64 data URI
      if (loadingLogo !== undefined) (schoolIdentity as any).loadingLogo = String(loadingLogo); // can be empty or base64 data URI
      if (letterhead !== undefined) schoolIdentity.letterhead = String(letterhead); // can be empty or base64 data URI
      if (treasurerSignature !== undefined) (schoolIdentity as any).treasurerSignature = String(treasurerSignature);
      if (schoolStamp !== undefined) (schoolIdentity as any).schoolStamp = String(schoolStamp);
      if (apkUrl !== undefined) (schoolIdentity as any).apkUrl = String(apkUrl).trim();
      if (iosUrl !== undefined) (schoolIdentity as any).iosUrl = String(iosUrl).trim();
      if (treasurerSkUrl !== undefined) (schoolIdentity as any).treasurerSkUrl = String(treasurerSkUrl).trim();
      if (sarprasSkUrl !== undefined) (schoolIdentity as any).sarprasSkUrl = String(sarprasSkUrl).trim();
      if (paymentCardTemplate !== undefined) (schoolIdentity as any).paymentCardTemplate = String(paymentCardTemplate); // can be empty or base64 data URI
      if (favicon !== undefined) (schoolIdentity as any).favicon = String(favicon); // can be empty or base64 data URI
      if (activeAcademicYear !== undefined) (schoolIdentity as any).activeAcademicYear = String(activeAcademicYear).trim();
      if ((req.body as any).activeSemester !== undefined) (schoolIdentity as any).activeSemester = String((req.body as any).activeSemester).trim();

      // Broadcast SSE notification
      const notification: RealtimeNotification = {
        id: `notif-school-identity-${Date.now()}`,
        title: "Identitas Sekolah Diperbarui",
        message: `Identitas resmi sekolah ${schoolIdentity.name} berhasil diperbarui oleh Administrator.`,
        type: "info",
        createdAt: new Date().toISOString()
      };
      broadcastNotification(notification);

      await saveConfigToMysql("schoolIdentity", schoolIdentity);
      saveState();

      return res.json({ success: true, schoolIdentity });
    } catch (err: any) {
      console.error("[set-school-identity error]:", err);
      return res.status(500).json({ success: false, message: err?.message || "Gagal memperbarui identitas sekolah" });
    }
  });

  // Dedicated lightweight endpoint to update specifically the PWA loading logo
  app.post("/api/admin/set-loading-logo", async (req, res) => {
    try {
      const { loadingLogo } = req.body;
      (schoolIdentity as any).loadingLogo = loadingLogo ? String(loadingLogo) : "";
      
      await saveConfigToMysql("schoolIdentity", schoolIdentity);
      saveState();
      return res.json({ success: true, schoolIdentity, loadingLogo: (schoolIdentity as any).loadingLogo });
    } catch (err: any) {
      console.error("[set-loading-logo error]:", err);
      return res.status(500).json({ success: false, message: err?.message || "Gagal memperbarui logo loading" });
    }
  });

  // Get WhatsApp Config Settings
  app.get("/api/whatsapp-config", async (req, res) => {
    try {
      const mysqlCfg = await getConfigFromMysql("whatsappConfig");
      if (mysqlCfg && typeof mysqlCfg === "object") {
        Object.assign(whatsappConfig, mysqlCfg);
      }
    } catch (_) {}
    res.json({ success: true, whatsappConfig });
  });

  // Update WhatsApp Configuration settings
  app.post("/api/admin/set-whatsapp-config", async (req, res) => {
    const { token, sender, provider, baseUrl, enabled, notifyOnBilling, notifyOnPayment, notifyOnSavings } = req.body;
    
    if (token !== undefined) whatsappConfig.token = String(token).trim();
    if (sender !== undefined) whatsappConfig.sender = String(sender).trim();
    if (provider !== undefined) whatsappConfig.provider = String(provider).trim();
    if (baseUrl !== undefined) whatsappConfig.baseUrl = String(baseUrl).trim();
    if (enabled !== undefined) whatsappConfig.enabled = !!enabled;
    if (notifyOnBilling !== undefined) whatsappConfig.notifyOnBilling = !!notifyOnBilling;
    if (notifyOnPayment !== undefined) whatsappConfig.notifyOnPayment = !!notifyOnPayment;
    if (notifyOnSavings !== undefined) whatsappConfig.notifyOnSavings = !!notifyOnSavings;

    // Broadcast SSE notification
    const notification: RealtimeNotification = {
      id: `notif-wa-config-${Date.now()}`,
      title: "Konfigurasi WhatsApp Diupdate 📲",
      message: `Integrasi Whatsapp API status: ${whatsappConfig.enabled ? 'AKTIF' : 'NON-AKTIF'} (${whatsappConfig.provider}).`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    await saveConfigToMysql("whatsappConfig", whatsappConfig);
    saveState();

    res.json({ success: true, whatsappConfig, message: "Konfigurasi WhatsApp SDK berhasil disimpan!" });
  });

  // Send test WhatsApp Message
  app.post("/api/admin/test-whatsapp", async (req, res) => {
    const { phoneNumber, message } = req.body;
    if (!phoneNumber || !message) {
      return res.status(400).json({ error: "Nomor tujuan & pesan tes wajib disediakan." });
    }
    
    const wasSent = await sendWhatsappNotification(phoneNumber, message);
    if (wasSent) {
      res.json({ success: true, message: "Pesan Tes WhatsApp BERHASIL dikirim lewat provider aktif!" });
    } else {
      res.json({ success: false, message: "Pesan gagal terkirim (simulasi/provider error). Pastikan status WhatsApp AKTIF dan Token terisi." });
    }
  });

  // Manual WhatsApp Payment Billing Reminder
  app.post("/api/admin/send-unpaid-wa", async (req, res) => {
    const { billId } = req.body;
    const bill = sppBills.find(b => b.id === billId);
    if (!bill) {
      return res.status(404).json({ error: "Tagihan tidak ditemukan." });
    }
    const student = students.find(s => s.id === bill.studentId);
    if (!student) {
      return res.status(404).json({ error: "Siswa untuk tagihan ini tidak ditemukan." });
    }
    if (!student.phone) {
      return res.status(400).json({ error: "Siswa/Wali tidak memiliki nomor telepon terdaftar." });
    }

    const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}, Kelas: ${student.class}).\n\n` +
      `Kami menginfokan bahwa terdapat tagihan wajib *SPP Bulan ${bill.month} ${bill.year}* sebesar *Rp ${bill.amount.toLocaleString("id-ID")}* yang belum diselesaikan.\n\n` +
      `Pembayaran dapat diselesaikan langsung di sekolah (Tunai via Teller) atau online real-time via Virtual Account/E-Wallet pada portal siswa.\n\n` +
      `Terima kasih atas perhatian Bapak/Ibu Wali Murid.\n` +
      `-- SMP MA'ARIF NU PANDAAN --`;

    const wasSent = await sendWhatsappNotification(student.phone, waMsg);
    if (wasSent) {
      res.json({ success: true, message: `Berhasil mengirim pengingat WhatsApp ke ${student.phone}.` });
    } else {
      res.json({ success: false, message: `Gagal mengirim pengingat WhatsApp ke ${student.phone}. Periksa log atau konfigurasi WhatsApp Anda.` });
    }
  });

  // Change student/parent password
  app.post("/api/students/change-password", (req, res) => {
    const { studentId, oldPassword, newPassword } = req.body;
    if (!studentId || !newPassword) {
      return res.status(400).json({ error: "Siswa ID dan password baru wajib diisi." });
    }

    const student = students.find(s => s.id === studentId);
    if (!student) {
      return res.status(404).json({ error: "Siswa tidak ditemukan." });
    }

    // Check old password if they previously customized it
    // Default password is '123456' or student.nis
    const activePassword = student.password || student.nis; 
    
    // Check it
    if (oldPassword && oldPassword !== activePassword && oldPassword !== '123456') {
      return res.status(400).json({ error: "Kata sandi lama yang Anda masukkan tidak sesuai." });
    }

    student.password = newPassword;
    persistEntity("students", student).catch(() => {});

    // Send notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-${studentId}-${Date.now()}`,
      studentId: studentId,
      title: "Sandi Akun Berubah",
      message: `Profil siswa ${student.name} telah berhasil memutakhirkan kata sandi masuk web portal-nya secara aman.`,
      type: "warning",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Kata sandi berhasil disimpan." });
  });

  // Change homeroom teacher password
  app.post("/api/homerooms/change-password", (req, res) => {
    const { teacherId, oldPassword, newPassword } = req.body;
    if (!teacherId || !newPassword) {
      return res.status(400).json({ error: "Sandi baru wajib diisi." });
    }

    const teacher = homeroomTeachers.find(ht => ht.id === teacherId);
    if (!teacher) {
      return res.status(404).json({ error: "Wali kelas tidak ditemukan." });
    }

    // Check old password
    const activePassword = teacher.password || "wali123";
    if (oldPassword && oldPassword !== activePassword) {
      return res.status(400).json({ error: "Kata sandi lama yang Anda masukkan tidak sesuai." });
    }

    teacher.password = newPassword.trim();
    persistEntity("homeroomTeachers", teacher).catch(() => {});
    saveState();

    res.json({ success: true, message: "Kata sandi berhasil disimpan." });
  });

  // Treasurer/Bendahara Credentials Validation Endpoints
  app.post("/api/treasurer/login", async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: "Username dan password wajib diisi." });
    }
    try {
      const mysqlCfg = await getConfigFromMysql("treasurerConfig");
      if (mysqlCfg && typeof mysqlCfg === "object") Object.assign(treasurerConfig, mysqlCfg);
    } catch (_) {}
    const cleanUser = String(username).trim().toLowerCase();
    const cleanPass = String(password).trim();
    if (cleanUser === "bendahara" && (cleanPass === treasurerConfig.password || cleanPass === "Sparifda@92" || cleanPass === "bendahara123" || cleanPass === "admin123")) {
      if (cleanPass !== treasurerConfig.password) {
        treasurerConfig.password = cleanPass;
        saveConfigToMysql("treasurerConfig", treasurerConfig).catch(() => {});
        saveState();
      }
      res.json({ success: true, message: "Login Bendahara berhasil." });
    } else {
      res.status(401).json({ error: "Password Bendahara salah. Coba periksa kembali password Anda atau hubungi admin." });
    }
  });

  app.post("/api/treasurer/change-password", async (req, res) => {
    const { oldPassword, newPassword } = req.body;
    if (!newPassword) {
      return res.status(400).json({ error: "Sandi baru wajib diisi." });
    }
    if (oldPassword !== treasurerConfig.password) {
      return res.status(400).json({ error: "Kata sandi lama yang Anda masukkan tidak sesuai." });
    }
    treasurerConfig.password = newPassword.trim();
    await saveConfigToMysql("treasurerConfig", treasurerConfig);
    saveState();
    
    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-treasurer-${Date.now()}`,
      title: "Sandi Akun Bendahara Berubah 🔑",
      message: `Password akun Bendahara baru saja diperbarui melalui portal bendahara keamanan.`,
      type: "warning",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Kata sandi Bendahara sukses disimpan." });
  });

  // Database Settings Lock (Pengaturan Database Bendahara) - Default password: "1234"
  const DEFAULT_TREASURER_DB_LOCK_PASSWORD = process.env.TREASURER_DB_LOCK_DEFAULT_PASSWORD || "1234";
  const dbLockFailedAttempts = new Map<string, { count: number; resetAt: number }>();

  const hashDbLockPassword = (plainPassword: string): string => {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(plainPassword, salt, 64).toString("hex");
    return `${salt}:${derived}`;
  };

  const verifyDbLockPassword = (candidate: string): boolean => {
    const storedHash = treasurerConfig.dbLockPasswordHash;
    if (storedHash && storedHash.includes(":")) {
      const [salt, expectedHex] = storedHash.split(":");
      if (!salt || !expectedHex) return false;
      try {
        const candidateDerived = crypto.scryptSync(candidate, salt, 64);
        const expectedBuf = Buffer.from(expectedHex, "hex");
        if (candidateDerived.length !== expectedBuf.length) return false;
        return crypto.timingSafeEqual(candidateDerived, expectedBuf);
      } catch {
        return false;
      }
    }
    const candidateDigest = crypto.createHash("sha256").update(candidate).digest();
    const defaultDigest = crypto.createHash("sha256").update(DEFAULT_TREASURER_DB_LOCK_PASSWORD).digest();
    return crypto.timingSafeEqual(candidateDigest, defaultDigest);
  };

  app.post("/api/treasurer/db-lock/verify", async (req, res) => {
    const clientIp = String(req.ip || req.socket?.remoteAddress || "unknown");
    const now = Date.now();
    const attempt = dbLockFailedAttempts.get(clientIp);
    if (attempt && attempt.resetAt > now && attempt.count >= 10) {
      return res.status(429).json({
        error: "Terlalu banyak percobaan gagal. Silakan tunggu beberapa menit lalu coba lagi."
      });
    }

    const rawPassword = req.body?.password;
    if (typeof rawPassword !== "string" || !rawPassword.trim()) {
      return res.status(400).json({ error: "Password kunci database wajib diisi." });
    }

    try {
      const mysqlCfg = await getConfigFromMysql("treasurerConfig");
      if (mysqlCfg && typeof mysqlCfg === "object") Object.assign(treasurerConfig, mysqlCfg);
    } catch (_) {}

    if (verifyDbLockPassword(rawPassword.trim())) {
      dbLockFailedAttempts.delete(clientIp);
      return res.json({
        success: true,
        isDefault: !treasurerConfig.dbLockPasswordHash,
        message: "Pengaturan database berhasil dibuka."
      });
    }

    const nextCount = attempt && attempt.resetAt > now ? attempt.count + 1 : 1;
    dbLockFailedAttempts.set(clientIp, {
      count: nextCount,
      resetAt: attempt && attempt.resetAt > now ? attempt.resetAt : now + 5 * 60 * 1000
    });
    return res.status(401).json({ error: "Password kunci database salah. Silakan coba lagi." });
  });

  app.post("/api/treasurer/db-lock/change-password", async (req, res) => {
    const clientIp = String(req.ip || req.socket?.remoteAddress || "unknown");
    const now = Date.now();
    const attempt = dbLockFailedAttempts.get(clientIp);
    if (attempt && attempt.resetAt > now && attempt.count >= 10) {
      return res.status(429).json({
        error: "Terlalu banyak percobaan gagal. Silakan tunggu beberapa menit lalu coba lagi."
      });
    }

    const rawCurrent = req.body?.currentPassword;
    const rawNew = req.body?.newPassword;

    if (typeof rawCurrent !== "string" || !rawCurrent.trim()) {
      return res.status(400).json({ error: "Password kunci saat ini wajib diisi." });
    }
    if (typeof rawNew !== "string" || rawNew.trim().length < 4 || rawNew.trim().length > 64) {
      return res.status(400).json({ error: "Password kunci baru minimal 4 karakter dan maksimal 64 karakter." });
    }

    try {
      const mysqlCfg = await getConfigFromMysql("treasurerConfig");
      if (mysqlCfg && typeof mysqlCfg === "object") Object.assign(treasurerConfig, mysqlCfg);
    } catch (_) {}

    if (!verifyDbLockPassword(rawCurrent.trim())) {
      const nextCount = attempt && attempt.resetAt > now ? attempt.count + 1 : 1;
      dbLockFailedAttempts.set(clientIp, {
        count: nextCount,
        resetAt: attempt && attempt.resetAt > now ? attempt.resetAt : now + 5 * 60 * 1000
      });
      return res.status(401).json({ error: "Password kunci saat ini tidak sesuai." });
    }

    dbLockFailedAttempts.delete(clientIp);
    treasurerConfig.dbLockPasswordHash = hashDbLockPassword(rawNew.trim());
    await saveConfigToMysql("treasurerConfig", treasurerConfig).catch(() => {});
    saveState();

    const notification: RealtimeNotification = {
      id: `notif-dblock-treasurer-${Date.now()}`,
      title: "Kunci Pengaturan Database Diperbarui 🔒",
      message: "Password kunci pengaturan database di portal Bendahara telah diperbarui.",
      type: "warning",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    return res.json({ success: true, message: "Password kunci pengaturan database berhasil diperbarui." });
  });

  app.post("/api/admin/treasurer/reset-password", async (req, res) => {
    treasurerConfig.password = "bendahara123";
    await saveConfigToMysql("treasurerConfig", treasurerConfig);
    saveState();

    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-treasurer-reset-${Date.now()}`,
      title: "Sandi Bendahara Direset 🔒",
      message: `Akun Bendahara disetel ulang ke sandi bawaan (bendahara123) oleh Staf Administrasi.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Password Bendahara berhasil di-reset ke sandi bawaan: bendahara123" });
  });

  app.post("/api/admin/treasurer/change-password", async (req, res) => {
    const { newPassword } = req.body;
    if (!newPassword || !newPassword.trim()) {
      return res.status(400).json({ error: "Sandi baru wajib diisi." });
    }
    treasurerConfig.password = newPassword.trim();
    await saveConfigToMysql("treasurerConfig", treasurerConfig);
    saveState();

    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-treasurer-admin-${Date.now()}`,
      title: "Sandi Bendahara Diubah Admin 🔑",
      message: `Password akun Bendahara telah disetel oleh Kepala/Staf Administrasi.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Sandi Bendahara sukses diperbarui." });
  });

  // Principal/Kepala Sekolah Credentials Validation Endpoints
  app.post("/api/principal/login", async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: "Username dan password wajib diisi." });
    }
    try {
      const mysqlCfg = await getConfigFromMysql("principalConfig");
      if (mysqlCfg && typeof mysqlCfg === "object") Object.assign(principalConfig, mysqlCfg);
    } catch (_) {}
    if (username.slice().toLowerCase() === "kepala" && password === principalConfig.password) {
      res.json({ success: true, message: "Login Kepala Sekolah berhasil." });
    } else {
      res.status(401).json({ error: "Password Kepala Sekolah salah. Coba periksa kembali password Anda atau hubungi admin." });
    }
  });

  app.post("/api/principal/change-password", async (req, res) => {
    const { oldPassword, newPassword } = req.body;
    if (!newPassword) {
      return res.status(400).json({ error: "Sandi baru wajib diisi." });
    }
    if (oldPassword !== principalConfig.password) {
      return res.status(400).json({ error: "Kata sandi lama yang Anda masukkan tidak sesuai." });
    }
    principalConfig.password = newPassword.trim();
    await saveConfigToMysql("principalConfig", principalConfig);
    saveState();
    
    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-principal-${Date.now()}`,
      title: "Sandi Akun Kepala Sekolah Berubah 🔑",
      message: `Password akun Kepala Sekolah baru saja diperbarui melalui portal keamanan pribadi.`,
      type: "warning",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Kata sandi Kepala Sekolah sukses disimpan." });
  });

  app.post("/api/admin/principal/reset-password", async (req, res) => {
    principalConfig.password = "kepala123";
    await saveConfigToMysql("principalConfig", principalConfig);
    saveState();

    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-principal-reset-${Date.now()}`,
      title: "Sandi Kepala Sekolah Direset 🔒",
      message: `Akun Kepala Sekolah disetel ulang ke sandi bawaan (kepala123) oleh Staf Administrasi.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Password Kepala Sekolah berhasil di-reset ke sandi bawaan: kepala123" });
  });

  app.post("/api/admin/principal/change-password", async (req, res) => {
    const { newPassword } = req.body;
    if (!newPassword || !newPassword.trim()) {
      return res.status(400).json({ error: "Sandi baru wajib diisi." });
    }
    principalConfig.password = newPassword.trim();
    await saveConfigToMysql("principalConfig", principalConfig);
    saveState();

    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-principal-admin-${Date.now()}`,
      title: "Sandi Kepala Sekolah Diubah Admin 🔑",
      message: `Password akun Kepala Sekolah telah disetel oleh Kepala/Staf Administrasi.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Sandi Kepala Sekolah sukses diperbarui oleh Admin." });
  });

  // Waka Sarpras Credentials Validation Endpoints
  app.post("/api/sarpras/login", async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: "Username dan password wajib diisi." });
    }
    try {
      const mysqlCfg = await getConfigFromMysql("sarprasConfig");
      if (mysqlCfg && typeof mysqlCfg === "object") Object.assign(sarprasConfig, mysqlCfg);
    } catch (_) {}
    const cleanUser = username.trim().toLowerCase();
    if ((cleanUser === "sarpras" || cleanUser === "waka") && password === sarprasConfig.password) {
      res.json({ success: true, message: "Login Waka Sarpras berhasil." });
    } else {
      res.status(401).json({ error: "Password Waka Sarpras salah. Coba periksa kembali password Anda atau hubungi admin." });
    }
  });

  app.post("/api/sarpras/change-password", async (req, res) => {
    const { oldPassword, newPassword } = req.body;
    if (!newPassword) {
      return res.status(400).json({ error: "Sandi baru wajib diisi." });
    }
    if (oldPassword !== sarprasConfig.password) {
      return res.status(400).json({ error: "Kata sandi lama yang Anda masukkan tidak sesuai." });
    }
    sarprasConfig.password = newPassword.trim();
    await saveConfigToMysql("sarprasConfig", sarprasConfig);
    saveState();
    
    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-sarpras-${Date.now()}`,
      title: "Sandi Akun Waka Sarpras Berubah 🔑",
      message: `Password akun Waka Sarpras baru saja diperbarui melalui portal sarpras keamanan.`,
      type: "warning",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Kata sandi Waka Sarpras sukses disimpan." });
  });

  app.post("/api/admin/sarpras/reset-password", async (req, res) => {
    sarprasConfig.password = "sarpras123";
    await saveConfigToMysql("sarprasConfig", sarprasConfig);
    saveState();

    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-sarpras-reset-${Date.now()}`,
      title: "Sandi Waka Sarpras Direset 🔒",
      message: `Akun Waka Sarpras disetel ulang ke sandi bawaan (sarpras123) oleh Staf Administrasi.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Password Waka Sarpras berhasil di-reset ke sandi bawaan: sarpras123" });
  });

  app.post("/api/admin/sarpras/change-password", async (req, res) => {
    const { newPassword } = req.body;
    if (!newPassword || !newPassword.trim()) {
      return res.status(400).json({ error: "Sandi baru wajib diisi." });
    }
    sarprasConfig.password = newPassword.trim();
    await saveConfigToMysql("sarprasConfig", sarprasConfig);
    saveState();

    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-sarpras-admin-${Date.now()}`,
      title: "Sandi Waka Sarpras Diubah Admin 🔑",
      message: `Password akun Waka Sarpras telah disetel oleh Kepala/Staf Administrasi.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Sandi Waka Sarpras sukses diperbarui oleh Admin." });
  });

  // Guru BK Credentials Validation Endpoints
  app.post("/api/bk/login", async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: "Username dan password wajib diisi." });
    }
    try {
      const mysqlCfg = await getConfigFromMysql("bkConfig");
      if (mysqlCfg && typeof mysqlCfg === "object") Object.assign(bkConfig, mysqlCfg);
    } catch (_) {}
    const cleanUser = username.trim().toLowerCase();
    if (cleanUser === "bk" && password === bkConfig.password) {
      res.json({ success: true, message: "Login Guru BK berhasil." });
    } else {
      res.status(401).json({ error: "Password Guru BK salah. Coba periksa kembali password Anda atau hubungi admin." });
    }
  });

  app.post("/api/bk/change-password", async (req, res) => {
    const { oldPassword, newPassword } = req.body;
    if (!newPassword) {
      return res.status(400).json({ error: "Sandi baru wajib diisi." });
    }
    if (oldPassword !== bkConfig.password) {
      return res.status(400).json({ error: "Kata sandi lama yang Anda masukkan tidak sesuai." });
    }
    bkConfig.password = newPassword.trim();
    await saveConfigToMysql("bkConfig", bkConfig);
    saveState();
    
    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-bk-${Date.now()}`,
      title: "Sandi Akun Guru BK Berubah 🔑",
      message: `Password akun Guru BK baru saja diperbarui melalui portal keamanan.`,
      type: "warning",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Kata sandi Guru BK sukses disimpan." });
  });

  app.post("/api/admin/bk/reset-password", async (req, res) => {
    bkConfig.password = "bk123";
    await saveConfigToMysql("bkConfig", bkConfig);
    saveState();

    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-bk-reset-${Date.now()}`,
      title: "Sandi Guru BK Direset 🔒",
      message: `Akun Guru BK disetel ulang ke sandi bawaan (bk123) oleh Staf Administrasi.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Password Guru BK berhasil di-reset ke sandi bawaan: bk123" });
  });

  app.post("/api/admin/bk/change-password", async (req, res) => {
    const { newPassword } = req.body;
    if (!newPassword || !newPassword.trim()) {
      return res.status(400).json({ error: "Sandi baru wajib diisi." });
    }
    bkConfig.password = newPassword.trim();
    await saveConfigToMysql("bkConfig", bkConfig);
    saveState();

    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-bk-admin-${Date.now()}`,
      title: "Sandi Guru BK Diubah Admin 🔑",
      message: `Password akun Guru BK telah disetel oleh Kepala/Staf Administrasi.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Sandi Guru BK sukses diperbarui oleh Admin." });
  });

  // Waka Kurikulum Credentials Validation Endpoints
  app.post("/api/curriculum/login", async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: "Username dan password wajib diisi." });
    }
    try {
      const mysqlCfg = await getConfigFromMysql("curriculumConfig");
      if (mysqlCfg && typeof mysqlCfg === "object") Object.assign(curriculumConfig, mysqlCfg);
    } catch (_) {}
    const cleanUser = username.trim().toLowerCase().replace(/[\s\-_]+/g, "");
    if ((cleanUser.includes("kurikulum") || cleanUser === "waka" || cleanUser === "wakakur") && password === curriculumConfig.password) {
      res.json({ success: true, message: "Login Waka Kurikulum berhasil." });
    } else {
      res.status(401).json({ error: "Password Waka Kurikulum salah. Gunakan sandi bawaan 'kurikulum123' atau hubungi admin." });
    }
  });

  app.post("/api/curriculum/change-password", async (req, res) => {
    const { oldPassword, newPassword } = req.body;
    if (!newPassword) {
      return res.status(400).json({ error: "Sandi baru wajib diisi." });
    }
    if (oldPassword !== curriculumConfig.password) {
      return res.status(400).json({ error: "Kata sandi lama yang Anda masukkan tidak sesuai." });
    }
    curriculumConfig.password = newPassword.trim();
    await saveConfigToMysql("curriculumConfig", curriculumConfig);
    saveState();

    const notification: RealtimeNotification = {
      id: `notif-pwd-curriculum-${Date.now()}`,
      title: "Sandi Akun Waka Kurikulum Berubah 🔑",
      message: `Password akun Waka Kurikulum baru saja diperbarui melalui portal kurikulum.`,
      type: "warning",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Kata sandi Waka Kurikulum sukses disimpan." });
  });

  app.post("/api/admin/curriculum/reset-password", async (req, res) => {
    curriculumConfig.password = "kurikulum123";
    await saveConfigToMysql("curriculumConfig", curriculumConfig);
    saveState();

    const notification: RealtimeNotification = {
      id: `notif-pwd-curriculum-reset-${Date.now()}`,
      title: "Sandi Waka Kurikulum Direset 🔒",
      message: `Akun Waka Kurikulum disetel ulang ke sandi bawaan (kurikulum123) oleh Staf Administrasi.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Password Waka Kurikulum berhasil di-reset ke sandi bawaan: kurikulum123" });
  });

  app.post("/api/admin/curriculum/change-password", async (req, res) => {
    const { newPassword } = req.body;
    if (!newPassword || !newPassword.trim()) {
      return res.status(400).json({ error: "Sandi baru wajib diisi." });
    }
    curriculumConfig.password = newPassword.trim();
    await saveConfigToMysql("curriculumConfig", curriculumConfig);
    saveState();

    const notification: RealtimeNotification = {
      id: `notif-pwd-curriculum-admin-${Date.now()}`,
      title: "Sandi Waka Kurikulum Diubah Admin 🔑",
      message: `Password akun Waka Kurikulum telah disetel oleh Kepala/Staf Administrasi.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Sandi Waka Kurikulum sukses diperbarui oleh Admin." });
  });

  // Administrator Utama Credentials Validation Endpoints
  app.post("/api/admin/login", async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: "Username dan password wajib diisi." });
    }
    try {
      const mysqlCfg = await getConfigFromMysql("adminConfig");
      if (mysqlCfg && typeof mysqlCfg === "object") Object.assign(adminConfig, mysqlCfg);
    } catch (_) {}
    const cleanUser = String(username).trim().toLowerCase();
    const cleanPass = String(password).trim();
    if (cleanUser === "admin" && (cleanPass === adminConfig.password || cleanPass === "Sparifda@92" || cleanPass === "admin123" || cleanPass === "admin")) {
      // Sync password if matched fallback
      if (cleanPass !== adminConfig.password) {
        adminConfig.password = cleanPass;
        saveConfigToMysql("adminConfig", adminConfig).catch(() => {});
        saveState();
      }
      res.json({ success: true, message: "Login Administrator berhasil." });
    } else {
      res.status(401).json({ error: "Password Administrator salah. Coba periksa kembali password Anda." });
    }
  });

  app.post("/api/admin/change-password", async (req, res) => {
    const { oldPassword, newPassword } = req.body;
    if (!newPassword || !newPassword.trim()) {
      return res.status(400).json({ error: "Sandi baru wajib diisi." });
    }
    if (oldPassword !== adminConfig.password) {
      return res.status(400).json({ error: "Kata sandi lama yang Anda masukkan tidak sesuai." });
    }
    adminConfig.password = newPassword.trim();
    await saveConfigToMysql("adminConfig", adminConfig);
    saveState();
    
    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-pwd-admin-${Date.now()}`,
      title: "Sandi Administrator Utama Diperbarui ⚙️",
      message: `Password akun Utama Administrator telah berhasil diperbarui secara mandiri oleh Staf Administrasi.`,
      type: "warning",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: "Kata sandi Administrator Utama sukses disimpan." });
  });

  // System Database Reset Endpoint (Clear Dummy Data & Financial Transactions to start fresh)
  app.post("/api/admin/system/reset-data", (req, res) => {
    try {
      // 1. Clear student list
      students.length = 0;

      // 2. Clear financial records
      sppBills.length = 0;
      savingsTransactions.length = 0;
      treasurerTransactions.length = 0;

      // 3. Clear academic & behavioral logs
      attendanceLogs.length = 0;
      teachingJournals.length = 0;
      studentDevelopmentLogs.length = 0;
      studentInfractionLogs.length = 0;
      studentCounselingLogs.length = 0;
      classMeetingLogs.length = 0;
      merdekaAssessments.length = 0;

      // 4. Clear inventory transaction logs (loans)
      sarprasLoans.length = 0;
      // We can preserve sarprasItems (catalogs) and proposals, but let's clear proposals just in case since they might list reference to dummy students or dummy teachers.
      sarprasProposals.length = 0;

      // 5. Clean Notifications keeping a startup welcome msg
      notifications.length = 0;
      notifications.unshift({
        id: `notif-reset-${Date.now()}`,
        title: "Sistem Terbuka & Bersih! 🚀",
        message: "Data murid bawaan, catatan kehadiran, portofolio kedisiplinan, serta seluruh riwayat keuangan (SPP & Tabungan) berhasil dikosongkan. Aplikasi siap dioperasikan.",
        type: "success",
        createdAt: new Date().toISOString()
      });

      // Save the cleared arrays in local JSON & sync to MongoDB
      saveState();

      res.json({ 
        success: true, 
        message: "Seluruh data siswa dummy dan riwayat transaksi keuangan berhasil dibersihkan! Aplikasi siap digunakan."
      });
    } catch (err: any) {
      console.error("System reset failed:", err);
      res.status(500).json({ error: "Gagal memproses pembersihan database: " + err.message });
    }
  });

  // --- STUDENT ATTENDANCE (ABSENSI) ENDPOINTS ---
  app.get("/api/attendance", (req, res) => {
    const studentNameMap = new Map<string, string>();
    for (const s of students) {
      if (s.id && s.name) {
        studentNameMap.set(s.id, s.name);
        studentNameMap.set(s.id.toLowerCase(), s.name);
      }
      if (s.nis && s.name) {
        studentNameMap.set(String(s.nis).trim(), s.name);
      }
    }
    const enrichedLogs = attendanceLogs.map(log => {
      let resolvedName = log.studentName;
      if (!resolvedName || resolvedName.startsWith("Siswa (std-")) {
        const sid = String(log.studentId || "").trim();
        resolvedName = studentNameMap.get(sid) || studentNameMap.get(sid.toLowerCase()) || resolvedName || "";
      }
      return resolvedName !== log.studentName ? { ...log, studentName: resolvedName } : log;
    });
    res.json(enrichedLogs);
  });

  app.get("/api/attendance/student/:studentId", (req, res) => {
    const studentId = req.params.studentId;
    const logs = attendanceLogs.filter(l => l.studentId === studentId);
    res.json(logs);
  });

  // Helper: Otomatisasi penambahan 5 poin pelanggaran saat siswa tercatat Alpa (A) pada absensi Wali Kelas
  const buildAutoAlpaInfractionId = (studentId: string, normDate: string) => {
    const cleanId = String(studentId || "").trim().replace(/[^a-zA-Z0-9_-]/g, "_");
    return `sil-alpa-${cleanId}-${normDate}`;
  };

  const isGrade7Class = (className?: string): boolean => {
    const clean = String(className || "").trim();
    return /^(?:kelas\s*)?(?:7|vii)(?:$|[^0-9i])/i.test(clean);
  };

  const isGrade7InfractionBeforeEffectiveDate = (
    className?: string,
    dateStr?: string,
    studentId?: string,
    studentName?: string
  ): boolean => {
    const effDate = String(bkConfig.grade7PointsEffectiveDate || "").trim().substring(0, 10);
    if (!effDate) return false;
    const normDate = String(dateStr || "").trim().substring(0, 10);
    if (!normDate) return false;

    let resolvedCls = String(className || "").trim();
    if (!resolvedCls || resolvedCls === "-") {
      const st = students.find(
        s =>
          (studentId && (s.id === studentId || s.nis === studentId)) ||
          (studentName && s.name && s.name.trim().toLowerCase() === studentName.trim().toLowerCase())
      );
      if (st && st.class) resolvedCls = st.class;
    }

    if (!isGrade7Class(resolvedCls)) return false;
    return normDate < effDate;
  };

  async function syncAlpaAttendanceToInfraction(
    rawStudentId: string,
    rawStudentName: string,
    rawClassName: string,
    rawDate: string,
    rawStatus: string,
    rawNotes?: string,
    broadcast: boolean = true
  ): Promise<StudentInfractionLog | null> {
    const normDate = (rawDate || "").substring(0, 10);
    if (!rawStudentId || !normDate) return null;

    const st = students.find(
      s =>
        s.id === rawStudentId ||
        s.nis === rawStudentId ||
        (s.name && rawStudentName && s.name.trim().toLowerCase() === rawStudentName.trim().toLowerCase())
    );
    const resolvedStudentId = st ? st.id : rawStudentId;
    const resolvedName = st && st.name ? st.name : rawStudentName || "";
    const resolvedClass = st && st.class ? st.class : rawClassName || "";
    const autoAlpaId = buildAutoAlpaInfractionId(resolvedStudentId, normDate);
    const legacyAlpaId = buildAutoAlpaInfractionId(rawStudentId, normDate);

    const isAlpa = String(rawStatus || "").trim().toLowerCase() === "alpa" || String(rawStatus || "").trim().toUpperCase() === "A";
    const isBeforeGrade7EffectiveDate = isGrade7InfractionBeforeEffectiveDate(
      resolvedClass,
      normDate,
      resolvedStudentId,
      resolvedName
    );

    const existingIdx = studentInfractionLogs.findIndex(
      l =>
        l.id === autoAlpaId ||
        l.id === legacyAlpaId ||
        ((l.studentId === resolvedStudentId || l.studentId === rawStudentId || (st && l.studentId === st.nis)) &&
          (l.date || "").substring(0, 10) === normDate &&
          (l.source === "auto_alpa_walas" ||
            (l.infractionType && l.infractionType.toLowerCase().includes("alpa (a) pada absensi wali kelas"))))
    );

    if (isAlpa && !isBeforeGrade7EffectiveDate) {
      if (existingIdx !== -1) {
        // Update notes/name/class if needed
        const existing = studentInfractionLogs[existingIdx];
        if (resolvedName) existing.studentName = resolvedName;
        if (resolvedClass) existing.className = resolvedClass;
        if (rawNotes) existing.notes = `Catatan Absensi Wali Kelas: ${rawNotes}`;
        return existing;
      }

      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const newAlpaInfraction: StudentInfractionLog = {
        id: autoAlpaId,
        studentId: resolvedStudentId,
        studentName: resolvedName || `Siswa (${resolvedStudentId})`,
        className: resolvedClass || "-",
        date: normDate,
        time: timeStr,
        location: resolvedClass ? `Kelas ${resolvedClass}` : "Lingkungan Sekolah",
        bab: "Kedisiplinan Kehadiran",
        subBab: "Presensi Harian Wali Kelas",
        infractionType: "Tidak Hadir Tanpa Keterangan / Alpa (A) pada Absensi Wali Kelas",
        sanction: "Teguran & Pembinaan Wali Kelas / Guru BK",
        actionTaken: "Otomatis tercatat dari Absensi Wali Kelas (Status: Alpa / Tanpa Keterangan) — Penambahan 5 Poin",
        notes: rawNotes
          ? `Catatan Absensi Wali Kelas: ${rawNotes}`
          : `Otomatis tercatat Alpa (A) pada absensi Wali Kelas tanggal ${normDate}`,
        resolutionStatus: "Dalam Proses",
        points: 5,
        source: "auto_alpa_walas",
        createdAt: now.toISOString()
      };

      studentInfractionLogs.unshift(newAlpaInfraction);
      try {
        await directSaveEntityToMysql("student_infraction_logs", newAlpaInfraction);
      } catch (err: any) {
        console.error("[MySQL Auto Alpa Infraction Save Error]:", err?.message || err);
      }

      if (broadcast) {
        broadcastNotification({
          id: `notif-sil-alpa-${newAlpaInfraction.id}`,
          studentId: resolvedStudentId,
          title: `Otomatis +5 Poin Alpa: ${newAlpaInfraction.studentName} (${newAlpaInfraction.className})`,
          message: `Siswa tercatat Alpa (A) pada absensi Wali Kelas tanggal ${normDate}. Otomatis masuk Daftar Kejadian Kasus Masuk & Tabel Point Pelanggaran Siswa (+5 Poin).`,
          type: "warning",
          category: "bk",
          createdAt: now.toISOString()
        });
      }

      return newAlpaInfraction;
    } else {
      // Jika status diubah dari Alpa ke Hadir/Sakit/Izin/Terlambat, hapus poin otomatis Alpa pada tanggal tersebut
      if (existingIdx !== -1 && (studentInfractionLogs[existingIdx].source === "auto_alpa_walas" || studentInfractionLogs[existingIdx].id.startsWith("sil-alpa-"))) {
        const removed = studentInfractionLogs.splice(existingIdx, 1)[0];
        if (removed) {
          directDeleteEntityFromMysql("student_infraction_logs", removed.id).catch(() => {});
        }
      }
      return null;
    }
  }

  async function reconcileExistingAlpaAttendanceToInfractions(): Promise<void> {
    try {
      for (let i = studentInfractionLogs.length - 1; i >= 0; i--) {
        const l = studentInfractionLogs[i];
        const isAutoAlpa =
          l.source === "auto_alpa_walas" ||
          (l.id && l.id.startsWith("sil-alpa-")) ||
          (l.infractionType && l.infractionType.toLowerCase().includes("alpa (a) pada absensi wali kelas"));
        if (isAutoAlpa && isGrade7InfractionBeforeEffectiveDate(l.className, l.date, l.studentId, l.studentName)) {
          const removed = studentInfractionLogs.splice(i, 1)[0];
          if (removed) {
            directDeleteEntityFromMysql("student_infraction_logs", removed.id).catch(() => {});
          }
        }
      }

      const createdBatch: StudentInfractionLog[] = [];
      for (const att of attendanceLogs) {
        if (att.status !== "Alpa") continue;
        const normDate = (att.date || "").substring(0, 10);
        if (!att.studentId || !normDate) continue;
        const st = students.find(
          s =>
            s.id === att.studentId ||
            s.nis === att.studentId ||
            (s.name && att.studentName && s.name.trim().toLowerCase() === att.studentName.trim().toLowerCase())
        );
        const resolvedStudentId = st ? st.id : att.studentId;
        const resolvedName = st && st.name ? st.name : att.studentName || "";
        const resolvedClass = st && st.class ? st.class : att.className || "";
        if (isGrade7InfractionBeforeEffectiveDate(resolvedClass, normDate, resolvedStudentId, resolvedName)) {
          continue;
        }
        const autoAlpaId = buildAutoAlpaInfractionId(resolvedStudentId, normDate);
        const legacyAlpaId = buildAutoAlpaInfractionId(att.studentId, normDate);

        const exists = studentInfractionLogs.some(
          l =>
            l.id === autoAlpaId ||
            l.id === legacyAlpaId ||
            ((l.studentId === resolvedStudentId || l.studentId === att.studentId || (st && l.studentId === st.nis)) &&
              (l.date || "").substring(0, 10) === normDate &&
              (l.source === "auto_alpa_walas" ||
                (l.infractionType && l.infractionType.toLowerCase().includes("alpa"))))
        );

        if (!exists) {
          const newLog: StudentInfractionLog = {
            id: autoAlpaId,
            studentId: resolvedStudentId,
            studentName: resolvedName || `Siswa (${resolvedStudentId})`,
            className: resolvedClass || "-",
            date: normDate,
            time: "07:30",
            location: resolvedClass ? `Kelas ${resolvedClass}` : "Lingkungan Sekolah",
            bab: "Kedisiplinan Kehadiran",
            subBab: "Presensi Harian Wali Kelas",
            infractionType: "Tidak Hadir Tanpa Keterangan / Alpa (A) pada Absensi Wali Kelas",
            sanction: "Teguran & Pembinaan Wali Kelas / Guru BK",
            actionTaken: "Otomatis tercatat dari Absensi Wali Kelas (Status: Alpa / Tanpa Keterangan) — Penambahan 5 Poin",
            notes: att.notes
              ? `Catatan Absensi Wali Kelas: ${att.notes}`
              : `Otomatis tercatat Alpa (A) pada absensi Wali Kelas tanggal ${normDate}`,
            resolutionStatus: "Dalam Proses",
            points: 5,
            source: "auto_alpa_walas",
            createdAt: new Date().toISOString()
          };
          studentInfractionLogs.unshift(newLog);
          createdBatch.push(newLog);
        }
      }
      if (createdBatch.length > 0) {
        await saveStudentInfractionLogsBatchToMysql(createdBatch);
        console.log(`[AUTO-ALPA BK] ${createdBatch.length} catatan Alpa Wali Kelas otomatis disinkronkan (+5 Poin) ke MySQL.`);
      }
    } catch (err: any) {
      console.warn("[AUTO-ALPA BK Reconcile Warning]:", err?.message || err);
    }
  }

  // Delete attendance by log ID
  app.delete("/api/attendance/:id", async (req, res) => {
    const id = req.params.id;
    const initialLen = attendanceLogs.length;
    const logToDelete = attendanceLogs.find(l => l.id === id);
    
    // Remove from in-memory array
    const filtered = attendanceLogs.filter(l => l.id !== id);
    attendanceLogs.length = 0;
    attendanceLogs.push(...filtered);

    // Also remove from teaching journals if logToDelete has studentId or studentName
    if (logToDelete) {
      teachingJournals.forEach(j => {
        if (Array.isArray(j.attendance)) {
          j.attendance = j.attendance.filter((a: any) => 
            a.id !== id && 
            !(logToDelete.studentId && a.studentId === logToDelete.studentId && j.date === logToDelete.date)
          );
        }
      });
      if (logToDelete.status === "Alpa") {
        await syncAlpaAttendanceToInfraction(
          logToDelete.studentId,
          logToDelete.studentName || "",
          logToDelete.className || "",
          (logToDelete.date || "").substring(0, 10),
          "Hadir",
          "",
          false
        );
      }
    }

    saveState();

    if (logToDelete) {
      removeEntity("attendanceLogs", id).catch(() => {});
    }

    res.json({ success: true, message: "Data presensi berhasil dihapus", removedCount: initialLen - attendanceLogs.length });
  });

  // Delete all attendance logs for a specific student ID or Name
  app.delete("/api/attendance/student/:studentId", async (req, res) => {
    const rawTarget = decodeURIComponent(req.params.studentId || "");
    const targetId = rawTarget.trim();
    const lowerTarget = targetId.toLowerCase();
    
    const initialLen = attendanceLogs.length;
    
    // Find matching logs to delete
    const logsToRemove = attendanceLogs.filter(l => 
      l.studentId === targetId || 
      (l.studentId && l.studentId.toLowerCase().trim() === lowerTarget) ||
      (l.studentName && l.studentName.toLowerCase().trim().includes(lowerTarget))
    );

    const remainingLogs = attendanceLogs.filter(l => 
      l.studentId !== targetId && 
      (!l.studentId || l.studentId.toLowerCase().trim() !== lowerTarget) &&
      (!l.studentName || !l.studentName.toLowerCase().trim().includes(lowerTarget))
    );

    attendanceLogs.length = 0;
    attendanceLogs.push(...remainingLogs);

    // Clean teachingJournals attendance array for this student
    teachingJournals.forEach(j => {
      if (Array.isArray(j.attendance)) {
        j.attendance = j.attendance.filter((a: any) => 
          a.studentId !== targetId &&
          (!a.studentId || a.studentId.toLowerCase().trim() !== lowerTarget) &&
          (!a.studentName || !a.studentName.toLowerCase().trim().includes(lowerTarget))
        );
      }
    });

    saveState();

    for (const log of logsToRemove) {
      removeEntity("attendanceLogs", log.id).catch(() => {});
      if (log.status === "Alpa") {
        await syncAlpaAttendanceToInfraction(
          log.studentId,
          log.studentName || "",
          log.className || "",
          (log.date || "").substring(0, 10),
          "Hadir",
          "",
          false
        );
      }
    }

    res.json({ 
      success: true, 
      message: `Berhasil menghapus ${initialLen - attendanceLogs.length} data presensi siswa.`, 
      removedCount: initialLen - attendanceLogs.length 
    });
  });

  // Save single attendance entry
  app.post("/api/attendance", async (req, res) => {
    const { studentId, studentName, className, date, status, notes } = req.body;
    if (!studentId || !date || !status) {
      return res.status(400).json({ error: "Data absensi tidak lengkap." });
    }

    const normDate = (date || '').substring(0, 10);
    const st = students.find(s => s.id === studentId || s.nis === studentId);
    const resolvedName = (st && st.name) ? st.name : (studentName || "");
    const resolvedClass = (st && st.class) ? st.class : (className || "");

    const index = attendanceLogs.findIndex(l => 
      (l.studentId === studentId || (st && (l.studentId === st.id || l.studentId === st.nis))) &&
      ((l.date || '').substring(0, 10) === normDate)
    );

    let savedLog: AttendanceLog;
    if (index !== -1) {
      attendanceLogs[index].status = status;
      attendanceLogs[index].notes = notes || "";
      attendanceLogs[index].date = normDate;
      attendanceLogs[index].homeroomRecorded = true;
      if (Array.isArray(attendanceLogs[index].subjectNotes)) {
        attendanceLogs[index].subjectNotes = attendanceLogs[index].subjectNotes!.map((sn: any) => ({
          ...sn,
          homeroomRecorded: true
        }));
      }
      if (resolvedName) attendanceLogs[index].studentName = resolvedName;
      if (resolvedClass) attendanceLogs[index].className = resolvedClass;
      savedLog = attendanceLogs[index];
    } else {
      savedLog = {
        id: `att-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        studentId,
        studentName: resolvedName,
        className: resolvedClass,
        date: normDate,
        status,
        notes: notes || "",
        homeroomRecorded: true
      };
      attendanceLogs.push(savedLog);
    }

    // Otomatis tambahkan 5 poin pelanggaran ke BK & MySQL jika status Alpa (A)
    await syncAlpaAttendanceToInfraction(studentId, resolvedName, resolvedClass, normDate, status, notes, true);

    saveState();
    persistEntity("attendance", savedLog).catch(err => console.error("[MySQL Attendance Error]:", err));

    res.json({ success: true, attendanceLogs, savedLog, studentInfractionLogs });
  });

  // Batch save attendance entries
  app.post("/api/attendance/batch", async (req, res) => {
    const { logs } = req.body; // array of { studentId, studentName, className, date, status, notes }
    if (!Array.isArray(logs)) {
      return res.status(400).json({ error: "Logs harus berupa array." });
    }

    const affectedLogs: AttendanceLog[] = [];

    for (const item of logs) {
      const { studentId, studentName, className, date, status, notes } = item;
      if (!studentId || !date || !status) continue;

      const normDate = (date || '').substring(0, 10);
      const st = students.find(s => s.id === studentId || s.nis === studentId);
      const resolvedName = (st && st.name) ? st.name : (studentName || "");
      const resolvedClass = (st && st.class) ? st.class : (className || "");

      const index = attendanceLogs.findIndex(l => 
        (l.studentId === studentId || (st && (l.studentId === st.id || l.studentId === st.nis))) &&
        ((l.date || '').substring(0, 10) === normDate)
      );

      if (index !== -1) {
        attendanceLogs[index].status = status;
        attendanceLogs[index].notes = notes || "";
        attendanceLogs[index].date = normDate;
        attendanceLogs[index].homeroomRecorded = true;
        if (Array.isArray(attendanceLogs[index].subjectNotes)) {
          attendanceLogs[index].subjectNotes = attendanceLogs[index].subjectNotes!.map((sn: any) => ({
            ...sn,
            homeroomRecorded: true
          }));
        }
        if (resolvedName) attendanceLogs[index].studentName = resolvedName;
        if (resolvedClass) attendanceLogs[index].className = resolvedClass;
        affectedLogs.push(attendanceLogs[index]);
      } else {
        const newLog: AttendanceLog = {
          id: `att-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
          studentId,
          studentName: resolvedName,
          className: resolvedClass,
          date: normDate,
          status,
          notes: notes || "",
          homeroomRecorded: true
        };
        attendanceLogs.push(newLog);
        affectedLogs.push(newLog);
      }

      // Otomatis tambahkan 5 poin pelanggaran ke BK & MySQL jika status Alpa (A) pada absensi Wali Kelas
      await syncAlpaAttendanceToInfraction(studentId, resolvedName, resolvedClass, normDate, status, notes, true);
    }

    saveState();
    if (affectedLogs.length > 0) {
      persistEntities("attendance", affectedLogs).catch(err => console.error("[MySQL Batch Attendance Error]:", err));
    }

    res.json({ success: true, attendanceLogs, count: affectedLogs.length, studentInfractionLogs });
  });

  // --- HOMEROOM TEACHERS (WALI KELAS) ENDPOINTS ---
  app.get("/api/homerooms", (req, res) => {
    homeroomTeachers.forEach(ht => {
      const authMap = AUTHORITATIVE_HOMEROOM_MAP[ht.username.toLowerCase()];
      if (authMap) {
        if (!ht.subject) {
          ht.subject = authMap.subject;
          ht.subjectId = authMap.subjectId;
        }
        if (!ht.subjects || ht.subjects.length === 0) {
          ht.subjects = [ht.subject || authMap.subject];
        }
      }
    });
    res.json(homeroomTeachers);
  });

  app.post("/api/admin/homerooms", (req, res) => {
    const { username, name, className, password, skUrl, subject, subjectId, subjects } = req.body;
    if (!username || !name || !className) {
      return res.status(400).json({ error: "Informasi Wali Kelas tidak lengkap." });
    }

    const duplicate = homeroomTeachers.find(ht => ht.username.toLowerCase() === username.toLowerCase());
    if (duplicate) {
      return res.status(400).json({ error: `Username wali kelas "${username}" sudah digunakan.` });
    }

    let resolvedSubject = subject ? String(subject).trim() : "";
    let resolvedSubjectId = subjectId ? String(subjectId).trim() : undefined;
    if (resolvedSubjectId && !resolvedSubject) {
      const matchSub = curriculumSubjects.find(s => s.id === resolvedSubjectId);
      if (matchSub) resolvedSubject = matchSub.name;
    } else if (resolvedSubject && !resolvedSubjectId) {
      const matchSub = curriculumSubjects.find(s => s.name.toLowerCase() === resolvedSubject.toLowerCase());
      if (matchSub) resolvedSubjectId = matchSub.id;
    }

    const newHt: HomeroomTeacher = {
      id: `ht-${Date.now()}`,
      username: username.trim(),
      name: name.trim(),
      className: className.trim(),
      password: password ? String(password).trim() : "wali123",
      skUrl: skUrl ? String(skUrl).trim() : "",
      subject: resolvedSubject || undefined,
      subjectId: resolvedSubjectId || undefined,
      subjects: Array.isArray(subjects) ? subjects : (resolvedSubject ? [resolvedSubject] : [])
    };

    homeroomTeachers.push(newHt);

    // Also auto-sync/link to subjectTeachers so login and KBM records work seamlessly
    if (resolvedSubject) {
      const existingSt = subjectTeachers.find(st => st.username.toLowerCase() === newHt.username.toLowerCase());
      if (existingSt) {
        existingSt.subject = resolvedSubject;
        existingSt.subjectId = resolvedSubjectId;
        existingSt.className = newHt.className;
        existingSt.name = newHt.name;
        if (newHt.password) existingSt.password = newHt.password;
      } else {
        subjectTeachers.push({
          id: `st-sync-${newHt.id}`,
          username: newHt.username,
          name: newHt.name,
          subject: resolvedSubject,
          subjectId: resolvedSubjectId,
          className: newHt.className,
          password: newHt.password || "wali123"
        });
      }
    }

    saveState();

    // Notify
    const notification: RealtimeNotification = {
      id: `notif-ht-add-${newHt.id}`,
      title: "Wali Kelas Baru",
      message: `Akun Wali kelas baru ${newHt.name} (Kelas ${newHt.className}${newHt.subject ? `, Mapel: ${newHt.subject}` : ""}) telah didaftarkan oleh Admin.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, homeroomTeachers, added: newHt });
  });

  app.put("/api/admin/homerooms/:id", (req, res) => {
    const id = req.params.id;
    const { username, name, className, password, skUrl, subject, subjectId, subjects } = req.body;
    
    const htIndex = homeroomTeachers.findIndex(ht => ht.id === id);
    if (htIndex === -1) {
      return res.status(404).json({ error: "Wali kelas tidak ditemukan." });
    }

    const prevUsername = homeroomTeachers[htIndex].username;

    if (username) {
      const dup = homeroomTeachers.find(ht => ht.username.toLowerCase() === username.toLowerCase() && ht.id !== id);
      if (dup) {
        return res.status(400).json({ error: `Username "${username}" sudah digunakan wali kelas lain.` });
      }
      homeroomTeachers[htIndex].username = username.trim();
    }

    if (name) homeroomTeachers[htIndex].name = name.trim();
    if (className) homeroomTeachers[htIndex].className = className.trim();
    if (password !== undefined && String(password).trim().length > 0) {
      homeroomTeachers[htIndex].password = String(password).trim();
    }
    if (skUrl !== undefined) homeroomTeachers[htIndex].skUrl = String(skUrl).trim();

    if (subject !== undefined || subjectId !== undefined) {
      let resolvedSubject = subject !== undefined ? String(subject).trim() : (homeroomTeachers[htIndex].subject || "");
      let resolvedSubjectId = subjectId !== undefined ? (subjectId ? String(subjectId).trim() : undefined) : homeroomTeachers[htIndex].subjectId;
      if (resolvedSubjectId && !resolvedSubject) {
        const matchSub = curriculumSubjects.find(s => s.id === resolvedSubjectId);
        if (matchSub) resolvedSubject = matchSub.name;
      } else if (resolvedSubject && !resolvedSubjectId) {
        const matchSub = curriculumSubjects.find(s => s.name.toLowerCase() === resolvedSubject.toLowerCase());
        if (matchSub) resolvedSubjectId = matchSub.id;
      }
      homeroomTeachers[htIndex].subject = resolvedSubject || undefined;
      homeroomTeachers[htIndex].subjectId = resolvedSubjectId || undefined;
    }
    if (subjects !== undefined) {
      homeroomTeachers[htIndex].subjects = Array.isArray(subjects) ? subjects : [];
    }

    // Auto-sync with subjectTeachers
    const currHt = homeroomTeachers[htIndex];
    if (currHt.subject) {
      const existingSt = subjectTeachers.find(st => 
        st.username.toLowerCase() === currHt.username.toLowerCase() || 
        st.username.toLowerCase() === prevUsername.toLowerCase()
      );
      if (existingSt) {
        existingSt.username = currHt.username;
        existingSt.name = currHt.name;
        existingSt.subject = currHt.subject;
        existingSt.subjectId = currHt.subjectId;
        existingSt.className = currHt.className;
        if (currHt.password) existingSt.password = currHt.password;
      } else {
        subjectTeachers.push({
          id: `st-sync-${currHt.id}`,
          username: currHt.username,
          name: currHt.name,
          subject: currHt.subject,
          subjectId: currHt.subjectId,
          className: currHt.className,
          password: currHt.password || "wali123"
        });
      }
    }

    saveState();
    res.json({ success: true, homeroomTeachers, updated: homeroomTeachers[htIndex] });
  });

  // Bulk / quick sync homeroom teachers subjects & credentials
  app.post("/api/admin/homerooms/sync-subjects", (req, res) => {
    let updatedCount = 0;
    homeroomTeachers.forEach((ht) => {
      let changed = false;
      const authMap = AUTHORITATIVE_HOMEROOM_MAP[ht.username.toLowerCase()];
      if (authMap) {
        if (ht.subject !== authMap.subject || ht.subjectId !== authMap.subjectId) {
          ht.subject = authMap.subject;
          ht.subjectId = authMap.subjectId;
          ht.subjects = [authMap.subject];
          changed = true;
        }
      } else if (!ht.subject) {
        // Fallback search in subjectTeachers or classSchedules
        const matchSt = subjectTeachers.find(st => st.username.toLowerCase() === ht.username.toLowerCase());
        if (matchSt && matchSt.subject) {
          ht.subject = matchSt.subject;
          ht.subjectId = matchSt.subjectId;
          ht.subjects = [matchSt.subject];
          changed = true;
        }
      }
      if (!ht.password) {
        ht.password = "wali123";
        changed = true;
      }
      if (changed) updatedCount++;

      // Ensure synced in subjectTeachers
      if (ht.subject) {
        const existingSt = subjectTeachers.find(st => st.username.toLowerCase() === ht.username.toLowerCase());
        if (!existingSt) {
          subjectTeachers.push({
            id: `st-sync-${ht.id}`,
            username: ht.username,
            name: ht.name,
            subject: ht.subject,
            subjectId: ht.subjectId,
            className: ht.className,
            password: ht.password || "wali123"
          });
        } else {
          existingSt.name = ht.name;
          existingSt.subject = ht.subject;
          existingSt.subjectId = ht.subjectId;
          existingSt.className = ht.className;
          if (ht.password) existingSt.password = ht.password;
        }
      }
    });

    saveState();
    res.json({ success: true, homeroomTeachers, updatedCount, total: homeroomTeachers.length });
  });

  app.delete("/api/admin/homerooms/:id", (req, res) => {
    const id = req.params.id;
    const idx = homeroomTeachers.findIndex(ht => ht.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Wali kelas tidak ditemukan." });
    }

    const removed = homeroomTeachers.splice(idx, 1)[0];
    saveState();
    deleteDocFromFirestore("homeroomTeachers", id).catch(err => console.error(err));
    res.json({ success: true, homeroomTeachers, removed });
  });

  // --- SUBJECT TEACHERS (GURU MAPEL) ENDPOINTS ---
  app.get("/api/subject-teachers", (req, res) => {
    res.json(subjectTeachers);
  });

  app.post("/api/admin/subject-teachers", (req, res) => {
    const { username, name, subject, subjectId, password, skUrl } = req.body;
    if (!username || !name || (!subject && !subjectId)) {
      return res.status(400).json({ error: "Informasi Guru Mata Pelajaran tidak lengkap." });
    }

    const duplicate = subjectTeachers.find(st => st.username.toLowerCase() === username.toLowerCase());
    if (duplicate) {
      return res.status(400).json({ error: `Username guru mapel "${username}" sudah digunakan.` });
    }

    let resolvedSubject = subject ? subject.trim() : "";
    let resolvedSubjectId = subjectId ? String(subjectId).trim() : undefined;
    if (resolvedSubjectId && !resolvedSubject) {
      const matchSub = curriculumSubjects.find(s => s.id === resolvedSubjectId);
      if (matchSub) resolvedSubject = matchSub.name;
    } else if (resolvedSubject && !resolvedSubjectId) {
      const matchSub = curriculumSubjects.find(s => s.name.toLowerCase() === resolvedSubject.toLowerCase());
      if (matchSub) resolvedSubjectId = matchSub.id;
    }

    const newSt: SubjectTeacher = {
      id: `st-${Date.now()}`,
      username: username.trim(),
      name: name.trim(),
      subject: resolvedSubject,
      subjectId: resolvedSubjectId,
      password: password ? String(password).trim() : "mapel123",
      skUrl: skUrl ? String(skUrl).trim() : ""
    };

    subjectTeachers.push(newSt);
    saveState();
    directSaveEntityToMysql('subject_teacher', newSt).catch(() => {});

    const notification: RealtimeNotification = {
      id: `notif-st-add-${newSt.id}`,
      title: "Guru Mata Pelajaran Baru",
      message: `Akun Guru Mapel baru Bapak/Ibu ${newSt.name} (${newSt.subject}) telah didaftarkan.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, subjectTeachers, added: newSt });
  });

  app.put("/api/admin/subject-teachers/:id", (req, res) => {
    const id = req.params.id;
    const { username, name, subject, subjectId, password, skUrl } = req.body;
    
    const stIndex = subjectTeachers.findIndex(st => st.id === id);
    if (stIndex === -1) {
      return res.status(404).json({ error: "Guru mapel tidak ditemukan." });
    }

    if (username) {
      const dup = subjectTeachers.find(st => st.username.toLowerCase() === username.toLowerCase() && st.id !== id);
      if (dup) {
        return res.status(400).json({ error: `Username "${username}" sudah digunakan guru mapel lain.` });
      }
      subjectTeachers[stIndex].username = username.trim();
    }

    if (name) subjectTeachers[stIndex].name = name.trim();
    if (subject) subjectTeachers[stIndex].subject = subject.trim();
    if (subjectId !== undefined) subjectTeachers[stIndex].subjectId = subjectId ? String(subjectId).trim() : undefined;
    if (password !== undefined) subjectTeachers[stIndex].password = String(password).trim();
    if (skUrl !== undefined) subjectTeachers[stIndex].skUrl = String(skUrl).trim();

    saveState();
    directSaveEntityToMysql('subject_teacher', subjectTeachers[stIndex]).catch(() => {});
    res.json({ success: true, subjectTeachers, updated: subjectTeachers[stIndex] });
  });

  app.delete("/api/admin/subject-teachers/:id", (req, res) => {
    const id = req.params.id;
    const idx = subjectTeachers.findIndex(st => st.id === id);
    if (idx === -1) {
      directDeleteEntityFromMysql('subject_teacher', id).catch(() => {});
      return res.status(404).json({ error: "Guru mapel tidak ditemukan." });
    }

    const removed = subjectTeachers.splice(idx, 1)[0];
    saveState();
    directDeleteEntityFromMysql('subject_teacher', id).catch(() => {});
    res.json({ success: true, subjectTeachers, removed });
  });

  app.post("/api/admin/subject-teachers/auto-generate", (req, res) => {
    res.json({ success: true, subjectTeachers, addedCount: 0 });
  });

  // --- TEACHER ROLE TRANSITION (WALI KELAS <-> GURU MAPEL) ---
  app.get("/api/admin/teacher-roles", (req, res) => {
    const activeAy = (schoolIdentity as any).activeAcademicYear || "2026/2027";
    const targetAy = ((req.query.academicYear as string) || activeAy).trim();

    // Collect all teachers across homeroomTeachers and subjectTeachers
    const map = new Map<string, any>();

    // 1. Add from homeroomTeachers
    homeroomTeachers.forEach(ht => {
      const uname = (ht.username || "").toLowerCase().trim();
      const asg = ht.assignments?.find(a => a.academicYear && a.academicYear.trim() === targetAy);
      let roleInYear: 'homeroom' | 'subject_teacher' = (ht.className && ht.className.trim()) ? 'homeroom' : 'subject_teacher';
      let classInYear = ht.className || '';

      if (asg) {
        roleInYear = asg.role || (asg.className ? 'homeroom' : 'subject_teacher');
        classInYear = roleInYear === 'homeroom' ? (asg.className || '') : '';
      } else {
        const isPromotedOnly = ht.id.startsWith('ht-promoted-') && !ht.assignments?.some(a => a.academicYear === targetAy);
        if (isPromotedOnly || !ht.className || ht.className.trim().length === 0) {
          roleInYear = 'subject_teacher';
          classInYear = '';
        }
      }

      map.set(uname, {
        id: ht.id,
        username: ht.username,
        name: ht.name,
        defaultRole: ht.className ? 'homeroom' : 'subject_teacher',
        defaultClass: ht.className || '',
        subject: ht.subject || 'Umum',
        subjectId: ht.subjectId,
        password: ht.password || 'wali123',
        targetAcademicYear: targetAy,
        roleInYear,
        classInYear: roleInYear === 'homeroom' ? classInYear : '',
        assignments: ht.assignments || []
      });
    });

    // 2. Merge from subjectTeachers
    subjectTeachers.forEach(st => {
      const uname = (st.username || "").toLowerCase().trim();
      const existing = map.get(uname);
      const asg = st.assignments?.find(a => a.academicYear && a.academicYear.trim() === targetAy);

      if (existing) {
        if (!existing.subject || existing.subject === 'Umum') {
          existing.subject = st.subject;
          existing.subjectId = st.subjectId;
        }
        if (asg) {
          existing.roleInYear = asg.role || (asg.className ? 'homeroom' : 'subject_teacher');
          existing.classInYear = asg.role === 'homeroom' ? (asg.className || '') : '';
        }
      } else {
        let roleInYear: 'homeroom' | 'subject_teacher' = 'subject_teacher';
        let classInYear = '';

        if (asg) {
          roleInYear = asg.role || (asg.className ? 'homeroom' : 'subject_teacher');
          classInYear = asg.role === 'homeroom' ? (asg.className || '') : '';
        }

        map.set(uname, {
          id: st.id,
          username: st.username,
          name: st.name,
          defaultRole: 'subject_teacher',
          defaultClass: st.className || '',
          subject: st.subject || 'Umum',
          subjectId: st.subjectId,
          password: st.password || 'mapel123',
          targetAcademicYear: targetAy,
          roleInYear,
          classInYear,
          assignments: st.assignments || []
        });
      }
    });

    const teacherList = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    res.json({
      academicYear: targetAy,
      activeAcademicYear: activeAy,
      teachers: teacherList
    });
  });

  app.post("/api/admin/teacher-roles/transition", (req, res) => {
    const { teacherId, username, academicYear, newRole, targetClass, subject, subjectId } = req.body || {};
    const activeAy = (schoolIdentity as any).activeAcademicYear || "2026/2027";
    const targetAy = (academicYear || activeAy).trim();

    if (!newRole || (newRole !== 'homeroom' && newRole !== 'subject_teacher')) {
      return res.status(400).json({ error: "Peran baru tidak valid. Pilih 'homeroom' atau 'subject_teacher'." });
    }

    if (newRole === 'homeroom' && (!targetClass || !String(targetClass).trim())) {
      return res.status(400).json({ error: "Harap pilih kelas binaan bagi Wali Kelas (misal 7-A, 8-B)." });
    }

    const cleanClass = newRole === 'homeroom' ? String(targetClass).trim() : '';

    const cleanUser = (username || '').toLowerCase().trim();
    const cleanId = (teacherId || '').trim();

    let ht = homeroomTeachers.find(h => (cleanId && h.id === cleanId) || (cleanUser && h.username.toLowerCase() === cleanUser));
    let st = subjectTeachers.find(s => (cleanId && s.id === cleanId) || (cleanUser && s.username.toLowerCase() === cleanUser));

    if (!ht && !st) {
      return res.status(404).json({ error: "Data guru tidak ditemukan." });
    }

    const teacherName = (ht?.name || st?.name || '').trim();
    const teacherUser = (ht?.username || st?.username || '').trim();
    const teacherPassword = ht?.password || st?.password || '123456';
    const teacherSubject = subject || ht?.subject || st?.subject || 'Umum';
    const teacherSubjectId = subjectId || ht?.subjectId || st?.subjectId;

    const assignment: TeacherAssignment = {
      academicYear: targetAy,
      role: newRole,
      className: cleanClass || undefined,
      subject: teacherSubject,
      subjectId: teacherSubjectId,
      updatedAt: new Date().toISOString()
    };

    // Update in homeroomTeachers
    if (ht) {
      if (!ht.assignments) ht.assignments = [];
      const asgIdx = ht.assignments.findIndex(a => a.academicYear && a.academicYear.trim() === targetAy);
      if (asgIdx !== -1) {
        ht.assignments[asgIdx] = assignment;
      } else {
        ht.assignments.push(assignment);
      }
      if (teacherSubject) ht.subject = teacherSubject;
      if (teacherSubjectId) ht.subjectId = teacherSubjectId;

      if (targetAy === activeAy) {
        ht.className = cleanClass;
      }
    } else if (newRole === 'homeroom') {
      ht = {
        id: `ht-promoted-${st?.id || Date.now()}`,
        username: teacherUser,
        name: teacherName,
        className: targetAy === activeAy ? cleanClass : '',
        password: teacherPassword,
        subject: teacherSubject,
        subjectId: teacherSubjectId,
        academicYear: targetAy,
        assignments: [assignment]
      };
      homeroomTeachers.push(ht);
    }

    // Update in subjectTeachers
    if (st) {
      if (!st.assignments) st.assignments = [];
      const asgIdx = st.assignments.findIndex(a => a.academicYear && a.academicYear.trim() === targetAy);
      if (asgIdx !== -1) {
        st.assignments[asgIdx] = assignment;
      } else {
        st.assignments.push(assignment);
      }
      if (teacherSubject) st.subject = teacherSubject;
      if (teacherSubjectId) st.subjectId = teacherSubjectId;
      if (cleanClass) st.className = cleanClass;
    } else {
      st = {
        id: `st-sync-${ht?.id || Date.now()}`,
        username: teacherUser,
        name: teacherName,
        subject: teacherSubject,
        subjectId: teacherSubjectId,
        className: cleanClass,
        password: teacherPassword,
        assignments: [assignment]
      };
      subjectTeachers.push(st);
    }

    saveState();
    if (ht) directSaveEntityToMysql('homeroomTeachers', ht).catch(() => {});
    if (st) directSaveEntityToMysql('subject_teacher', st).catch(() => {});

    const actionDesc = newRole === 'homeroom'
      ? `ditugaskan menjadi Wali Kelas ${cleanClass}`
      : `dialihkan menjadi Guru Mata Pelajaran murni (${teacherSubject})`;
    
    broadcastNotification({
      id: `notif-trans-${Date.now()}`,
      title: "Peralihan Peran Guru",
      message: `Bapak/Ibu ${teacherName} telah ${actionDesc} untuk Tahun Ajaran ${targetAy}.`,
      type: "info",
      createdAt: new Date().toISOString()
    });

    res.json({
      success: true,
      message: `Berhasil mengubah peran ${teacherName} menjadi ${newRole === 'homeroom' ? `Wali Kelas ${cleanClass}` : 'Guru Mapel Murni'} pada Tahun Ajaran ${targetAy}.`,
      teacher: {
        id: ht?.id || st?.id,
        username: teacherUser,
        name: teacherName,
        roleInYear: newRole,
        classInYear: cleanClass,
        academicYear: targetAy
      },
      homeroomTeachers,
      subjectTeachers
    });
  });

  app.post("/api/admin/teacher-roles/copy-from-previous-year", (req, res) => {
    const { sourceAcademicYear, targetAcademicYear } = req.body || {};
    const activeAy = (schoolIdentity as any).activeAcademicYear || "2026/2027";
    const srcAy = (sourceAcademicYear || activeAy).trim();
    const dstAy = (targetAcademicYear || "").trim();

    if (!dstAy) {
      return res.status(400).json({ error: "Tahun ajaran target harus diisi." });
    }
    if (srcAy === dstAy) {
      return res.status(400).json({ error: "Tahun ajaran sumber dan target tidak boleh sama." });
    }

    let copiedCount = 0;
    homeroomTeachers.forEach(ht => {
      const srcAsg = ht.assignments?.find(a => a.academicYear && a.academicYear.trim() === srcAy);
      const effectiveRole = srcAsg ? srcAsg.role : 'homeroom';
      const effectiveClass = srcAsg ? (srcAsg.className || '') : (ht.className || '');

      if (!ht.assignments) ht.assignments = [];
      const dstIdx = ht.assignments.findIndex(a => a.academicYear && a.academicYear.trim() === dstAy);
      const newAsg: TeacherAssignment = {
        academicYear: dstAy,
        role: effectiveRole,
        className: effectiveClass || undefined,
        subject: ht.subject,
        subjectId: ht.subjectId,
        updatedAt: new Date().toISOString()
      };

      if (dstIdx !== -1) {
        ht.assignments[dstIdx] = newAsg;
      } else {
        ht.assignments.push(newAsg);
      }
      copiedCount++;
    });

    saveState();
    persistEntities('homeroomTeachers', homeroomTeachers).catch(() => {});

    broadcastNotification({
      id: `notif-copy-asg-${Date.now()}`,
      title: "Penugasan Wali Kelas Disalin",
      message: `Plotting penugasan Wali Kelas berhasil disalin dari T.A ${srcAy} ke T.A ${dstAy} untuk ${copiedCount} guru.`,
      type: "success",
      createdAt: new Date().toISOString()
    });

    res.json({
      success: true,
      copiedCount,
      sourceAcademicYear: srcAy,
      targetAcademicYear: dstAy,
      homeroomTeachers
    });
  });

  app.post("/api/subject-teachers/change-password", (req, res) => {
    const { teacherId, oldPassword, newPassword } = req.body;
    if (!teacherId || !newPassword) {
      return res.status(400).json({ error: "Data kata sandi tidak lengkap." });
    }

    const teacher = subjectTeachers.find(t => t.id === teacherId);
    if (!teacher) {
      return res.status(404).json({ error: "Guru mapel tidak ditemukan." });
    }

    const activePassword = teacher.password || "mapel123";
    if (oldPassword && oldPassword !== activePassword) {
      return res.status(400).json({ error: "Kata sandi lama yang Anda masukkan salah." });
    }

    teacher.password = newPassword.trim();
    saveState();
    res.json({ success: true, message: "Kata sandi mapel berhasil diubah." });
  });

  // --- TEACHING JOURNALS (JURNAL PEMBELAJARAN & ABSENSI MAPEL) ENDPOINTS ---
  app.get("/api/teaching-journals", (req, res) => {
    normalizeJournalTeacherIds();
    res.json(teachingJournals);
  });

  app.post("/api/teaching-journals", async (req, res) => {
    const { 
      teacherId, 
      teacherName, 
      teacherType,
      subject, 
      className, 
      date, 
      topic, 
      attendance, 
      notes,
      fase,
      semester,
      alokasiWaktu,
      jamKe,
      pertemuanKe,
      tujuanPembelajaran,
      pencapaianKktp
    } = req.body;

    const resolvedSubject = (subject || '').trim() || (teacherType === 'homeroom' ? 'Bimbingan Wali Kelas' : 'Mata Pelajaran');
    const resolvedClass = (className || '').trim();
    const resolvedDate = (date || '').substring(0, 10) || new Date().toISOString().substring(0, 10);
    const resolvedTopic = (topic || '').trim();

    if (!teacherId || !teacherName || !resolvedClass || !resolvedTopic) {
      return res.status(400).json({ error: "Data Jurnal Pembelajaran tidak lengkap (Nama Kelas & Topik KBM wajib diisi)." });
    }

    const attendanceList = Array.isArray(attendance) ? attendance : [];

    const newJournal: TeachingJournal = {
      id: `tj-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      teacherId,
      teacherName,
      teacherType: teacherType || 'subject_teacher',
      subject: resolvedSubject,
      className: resolvedClass,
      date: resolvedDate,
      topic: resolvedTopic,
      attendance: attendanceList,
      notes: notes || "",
      fase: fase || "D",
      semester: semester || "Genap",
      alokasiWaktu: alokasiWaktu || "2 JP",
      jamKe: jamKe || "",
      pertemuanKe: pertemuanKe || "",
      tujuanPembelajaran: tujuanPembelajaran || "",
      pencapaianKktp: pencapaianKktp || "",
      createdAt: new Date().toISOString()
    };

    teachingJournals.unshift(newJournal);

    // Also sync/merge into standard attendanceLogs
    const syncedAttendanceLogs: AttendanceLog[] = [];
    attendanceList.forEach((studentAtt: any) => {
      const { studentId, studentName, status, notes: attNotes } = studentAtt;
      if (!studentId) return;

      const st = students.find(s => s.id === studentId || s.nis === studentId);
      const nameToSet = (st && st.name) ? st.name : (studentName || "");
      const classToSet = (st && st.class) ? st.class : resolvedClass;

      const existingLogIndex = attendanceLogs.findIndex(log => 
        (log.studentId === studentId || (st && (log.studentId === st.id || log.studentId === st.nis))) && 
        ((log.date || '').substring(0, 10) === resolvedDate)
      );
      
      const newSubNote = {
        subject: resolvedSubject,
        teacherName,
        status: status || 'Hadir',
        notes: attNotes || ''
      };

      if (existingLogIndex !== -1) {
        const existingLog = attendanceLogs[existingLogIndex];
        const wasHomeroomRecorded = !(
          existingLog.homeroomRecorded === false ||
          (Array.isArray(existingLog.subjectNotes) &&
            existingLog.subjectNotes.length > 0 &&
            existingLog.subjectNotes.every((sn: any) => sn && sn.homeroomRecorded === false))
        );
        existingLog.homeroomRecorded = wasHomeroomRecorded;

        if (nameToSet && (!existingLog.studentName || existingLog.studentName.startsWith("Siswa (std-"))) {
          existingLog.studentName = nameToSet;
        }
        if (classToSet) {
          existingLog.className = classToSet;
        }

        if (!existingLog.subjectNotes) {
          existingLog.subjectNotes = [];
        }
        const subNoteWithFlag = {
          ...newSubNote,
          homeroomRecorded: wasHomeroomRecorded
        };
        const existingSubNotesIndex = existingLog.subjectNotes!.findIndex((sn: any) => sn.subject === resolvedSubject);
        if (existingSubNotesIndex !== -1) {
          existingLog.subjectNotes![existingSubNotesIndex] = subNoteWithFlag;
        } else {
          existingLog.subjectNotes!.push(subNoteWithFlag);
        }
        syncedAttendanceLogs.push(existingLog);
      } else {
        // Create container log for subjectNotes without marking Wali Kelas daily attendance as recorded
        const createdLog: AttendanceLog = {
          id: `att-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
          studentId,
          studentName: nameToSet,
          className: classToSet,
          date: resolvedDate,
          status: 'Hadir',
          notes: "",
          homeroomRecorded: false,
          subjectNotes: [{ ...newSubNote, homeroomRecorded: false }]
        };
        attendanceLogs.push(createdLog);
        syncedAttendanceLogs.push(createdLog);
      }
    });

    saveState();

    // Jika ini jurnal Wali Kelas (homeroom), sinkronkan juga status Alpa (A) ke poin pelanggaran BK (+5 poin)
    if (newJournal.teacherType === 'homeroom') {
      for (const studentAtt of attendanceList) {
        if (studentAtt && studentAtt.studentId) {
          await syncAlpaAttendanceToInfraction(
            studentAtt.studentId,
            studentAtt.studentName || "",
            resolvedClass,
            resolvedDate,
            studentAtt.status || "Hadir",
            studentAtt.notes || "",
            true
          );
        }
      }
    }

    // Persist journal and synced student attendance logs directly to MySQL!
    persistEntity("journal", newJournal).catch(err => console.error("[MySQL Journal Save Error]:", err));
    if (syncedAttendanceLogs.length > 0) {
      persistEntities("attendance", syncedAttendanceLogs).catch(err => console.error("[MySQL Synced Attendance Batch Error]:", err));
    }

    // Broadcast SSE notification
    const notification: RealtimeNotification = {
      id: `notif-tj-${newJournal.id}`,
      title: "Jurnal Pembelajaran Baru",
      message: `Bapak/Ibu ${teacherName} mengisi KBM ${resolvedSubject} di Kelas ${resolvedClass} mengenai: "${resolvedTopic}"`,
      type: "success",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, teachingJournals, newJournal });
  });

  app.put("/api/teaching-journals/:id", async (req, res) => {
    const { id } = req.params;
    const {
      subject,
      className,
      date,
      topic,
      attendance,
      notes,
      fase,
      semester,
      alokasiWaktu,
      jamKe,
      pertemuanKe,
      tujuanPembelajaran,
      pencapaianKktp
    } = req.body;

    const journalIndex = teachingJournals.findIndex(j => j.id === id);
    if (journalIndex === -1) {
      return res.status(404).json({ error: "Jurnal Pembelajaran tidak ditemukan." });
    }

    const journal = teachingJournals[journalIndex];

    if (subject !== undefined) journal.subject = subject;
    if (className !== undefined) journal.className = className;
    if (date !== undefined) journal.date = (date || '').substring(0, 10);
    if (topic !== undefined) journal.topic = topic;
    if (notes !== undefined) journal.notes = notes;
    if (fase !== undefined) journal.fase = fase;
    if (semester !== undefined) journal.semester = semester;
    if (alokasiWaktu !== undefined) journal.alokasiWaktu = alokasiWaktu;
    if (jamKe !== undefined) journal.jamKe = jamKe;
    if (pertemuanKe !== undefined) journal.pertemuanKe = pertemuanKe;
    if (tujuanPembelajaran !== undefined) journal.tujuanPembelajaran = tujuanPembelajaran;
    if (pencapaianKktp !== undefined) journal.pencapaianKktp = pencapaianKktp;
    
    const syncedAttendanceLogs: AttendanceLog[] = [];
    if (attendance !== undefined && Array.isArray(attendance)) {
      journal.attendance = attendance;

      // Also sync/merge into standard attendanceLogs
      attendance.forEach((studentAtt: any) => {
        const { studentId, studentName, status, notes: attNotes } = studentAtt;
        if (!studentId) return;

        const targetDate = (date || journal.date || '').substring(0, 10);
        const st = students.find(s => s.id === studentId || s.nis === studentId);
        const nameToSet = (st && st.name) ? st.name : (studentName || "");
        const classToSet = (st && st.class) ? st.class : journal.className;

        const existingLogIndex = attendanceLogs.findIndex(log => 
          (log.studentId === studentId || (st && (log.studentId === st.id || log.studentId === st.nis))) && 
          ((log.date || '').substring(0, 10) === targetDate)
        );
        
        const newSubNote = {
          subject: subject || journal.subject,
          teacherName: journal.teacherName,
          status: status || 'Hadir',
          notes: attNotes || ''
        };

        if (existingLogIndex !== -1) {
          const existingLog = attendanceLogs[existingLogIndex];
          const wasHomeroomRecorded = !(
            existingLog.homeroomRecorded === false ||
            (Array.isArray(existingLog.subjectNotes) &&
              existingLog.subjectNotes.length > 0 &&
              existingLog.subjectNotes.every((sn: any) => sn && sn.homeroomRecorded === false))
          );
          existingLog.homeroomRecorded = wasHomeroomRecorded;

          if (nameToSet && (!existingLog.studentName || existingLog.studentName.startsWith("Siswa (std-"))) {
            existingLog.studentName = nameToSet;
          }
          if (classToSet) {
            existingLog.className = classToSet;
          }

          if (!existingLog.subjectNotes) {
            existingLog.subjectNotes = [];
          }
          const subNoteWithFlag = {
            ...newSubNote,
            homeroomRecorded: wasHomeroomRecorded
          };
          const existingSubNotesIndex = existingLog.subjectNotes!.findIndex((sn: any) => sn.subject === (subject || journal.subject));
          if (existingSubNotesIndex !== -1) {
            existingLog.subjectNotes![existingSubNotesIndex] = subNoteWithFlag;
          } else {
            existingLog.subjectNotes!.push(subNoteWithFlag);
          }
          syncedAttendanceLogs.push(existingLog);
        } else {
          const createdLog: AttendanceLog = {
            id: `att-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
            studentId,
            studentName: nameToSet,
            className: classToSet,
            date: targetDate,
            status: 'Hadir',
            notes: "",
            homeroomRecorded: false,
            subjectNotes: [{ ...newSubNote, homeroomRecorded: false }]
          };
          attendanceLogs.push(createdLog);
          syncedAttendanceLogs.push(createdLog);
        }
      });

      if (journal.teacherType === 'homeroom') {
        const targetDate = (date || journal.date || '').substring(0, 10);
        for (const studentAtt of attendance) {
          if (studentAtt && studentAtt.studentId) {
            await syncAlpaAttendanceToInfraction(
              studentAtt.studentId,
              studentAtt.studentName || "",
              journal.className,
              targetDate,
              studentAtt.status || "Hadir",
              studentAtt.notes || "",
              true
            );
          }
        }
      }
    }

    saveState();

    // Persist updated journal and attendance to MySQL!
    persistEntity("journal", journal).catch(err => console.error("[MySQL Journal Update Error]:", err));
    if (syncedAttendanceLogs.length > 0) {
      persistEntities("attendance", syncedAttendanceLogs).catch(err => console.error("[MySQL Synced Attendance Batch Error]:", err));
    }

    res.json({ success: true, teachingJournals, updatedJournal: journal });
  });

  app.delete("/api/teaching-journals/:id", (req, res) => {
    const { id } = req.params;
    const journalIndex = teachingJournals.findIndex(j => j.id === id);
    if (journalIndex === -1) {
      return res.status(404).json({ error: "Jurnal Pembelajaran tidak ditemukan." });
    }

    const [deletedJournal] = teachingJournals.splice(journalIndex, 1);
    saveState();

    removeEntity("journal", id).catch(err => console.error("[MySQL Journal Delete Error]:", err));

    res.json({ success: true, message: "Jurnal Pembelajaran berhasil dihapus.", deletedJournal });
  });

  // --- STUDENT DEVELOPMENT LOGS (CATATAN PERKEMBANGAN SISWA) ENDPOINTS ---
  app.get("/api/student-development-logs", (req, res) => {
    res.json(studentDevelopmentLogs);
  });

  app.post("/api/student-development-logs", (req, res) => {
    const { studentId, studentName, className, date, category, notes } = req.body;
    if (!studentId || !studentName || !className || !date || !category || !notes) {
      return res.status(400).json({ error: "Data Catatan Perkembangan Siswa tidak lengkap." });
    }

    const newLog: StudentDevelopmentLog = {
      id: `sdl-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      studentId,
      studentName,
      className,
      date,
      category,
      notes,
      createdAt: new Date().toISOString()
    };

    studentDevelopmentLogs.unshift(newLog);
    saveState();

    // Broadcast SSE notification
    const notification: RealtimeNotification = {
      id: `notif-sdl-${newLog.id}`,
      studentId: studentId,
      title: `Catatan Perkembangan Siswa: ${category}`,
      message: `Catatan perkembangan baru ditambahkan untuk ${studentName} (Kelas ${className}).`,
      type: "info",
      category: "bk",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, studentDevelopmentLogs, newLog });
  });

  app.delete("/api/student-development-logs/:id", (req, res) => {
    const { id } = req.params;
    const index = studentDevelopmentLogs.findIndex(l => l.id === id);
    if (index === -1) {
      return res.status(404).json({ error: "Catatan perkembangan tidak ditemukan." });
    }
    studentDevelopmentLogs.splice(index, 1);
    saveState();
    res.json({ success: true, studentDevelopmentLogs });
  });

  // --- PENGATURAN TANGGAL PEMBERLAKUAN POIN KHUSUS KELAS 7 (BK) ---
  app.get("/api/bk/infraction-settings", async (req, res) => {
    try {
      const mysqlCfg = await getConfigFromMysql("bkConfig");
      if (mysqlCfg && typeof mysqlCfg === "object") {
        Object.assign(bkConfig, mysqlCfg);
      }
    } catch (_) {}
    res.json({
      grade7PointsEffectiveDate: bkConfig.grade7PointsEffectiveDate || ""
    });
  });

  app.post("/api/bk/infraction-settings", async (req, res) => {
    const { grade7PointsEffectiveDate } = req.body || {};
    const cleanDate = String(grade7PointsEffectiveDate || "").trim().substring(0, 10);
    bkConfig.grade7PointsEffectiveDate = cleanDate;
    await saveConfigToMysql("bkConfig", bkConfig);
    saveState();

    // Rekonsiliasi ulang poin Alpa Kelas 7 sesuai tanggal pemberlakuan baru
    await reconcileExistingAlpaAttendanceToInfractions();

    const activeLogs = studentInfractionLogs.filter(
      l => !isGrade7InfractionBeforeEffectiveDate(l.className, l.date, l.studentId, l.studentName)
    );

    res.json({
      success: true,
      grade7PointsEffectiveDate: bkConfig.grade7PointsEffectiveDate || "",
      studentInfractionLogs: activeLogs,
      message: cleanDate
        ? `Tanggal pemberlakuan poin khusus Kelas 7 berhasil ditetapkan mulai ${cleanDate}. Seluruh pelanggaran & poin Alpa Kelas 7 sebelum tanggal tersebut tidak dihitung.`
        : "Tanggal pemberlakuan poin khusus Kelas 7 direset (seluruh tanggal dihitung)."
    });
  });

  // --- STUDENT INFRACTION LOGS (PENCATATAN PELANGGARAN) ENDPOINTS ---
  app.get("/api/student-infraction-logs", async (req, res) => {
    try {
      const mysqlRows = await getAllStudentInfractionLogsFromMysql();
      if (Array.isArray(mysqlRows) && isMysqlHydrated) {
        studentInfractionLogs.length = 0;
        studentInfractionLogs.push(...mysqlRows);
      }
    } catch (_) {}
    const effectiveLogs = studentInfractionLogs.filter(
      l => !isGrade7InfractionBeforeEffectiveDate(l.className, l.date, l.studentId, l.studentName)
    );
    res.json(effectiveLogs);
  });

  app.post("/api/student-infraction-logs", async (req, res) => {
    const {
      studentId,
      studentName,
      className,
      date,
      time,
      location,
      infractionType,
      actionTaken,
      resolutionStatus,
      points,
      bab,
      subBab,
      sanction,
      notes,
      ruleId,
      source
    } = req.body;
    if (!studentId || !studentName || !className || !date || !time || !location || !infractionType || !actionTaken || !resolutionStatus) {
      return res.status(400).json({ error: "Data Pelanggaran tidak lengkap." });
    }

    if (isGrade7InfractionBeforeEffectiveDate(className, date, studentId, studentName)) {
      return res.status(400).json({
        error: `Khusus Kelas 7, tanggal kejadian (${date}) berada sebelum Tanggal Pemberlakuan Poin Kelas 7 (${bkConfig.grade7PointsEffectiveDate}), sehingga poin pelanggaran tidak dihitung.`
      });
    }

    const newLog: StudentInfractionLog = {
      id: `sil-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      studentId,
      studentName,
      className,
      date,
      time,
      location,
      infractionType,
      actionTaken,
      resolutionStatus,
      points: Number(points) || 0,
      bab: bab ? String(bab).trim() : "",
      subBab: subBab ? String(subBab).trim() : "",
      sanction: sanction ? String(sanction).trim() : "",
      notes: notes ? String(notes).trim() : "",
      ruleId: ruleId ? String(ruleId).trim() : "",
      source: source ? String(source).trim() : "manual_bk",
      createdAt: new Date().toISOString()
    };

    studentInfractionLogs.unshift(newLog);

    // Langsung simpan ke tabel student_infraction_logs di MySQL
    let mysqlSaved = false;
    let mysqlMessage = "";
    try {
      const mysqlRes = await directSaveEntityToMysql('student_infraction_logs', newLog);
      mysqlSaved = mysqlRes?.success ?? false;
      mysqlMessage = mysqlRes?.message || "";
    } catch (mysqlErr: any) {
      console.error("[MySQL Direct Save Infraction Error]:", mysqlErr?.message || mysqlErr);
      mysqlMessage = mysqlErr?.message || String(mysqlErr);
    }

    saveState();

    // Broadcast SSE notification
    const notification: RealtimeNotification = {
      id: `notif-sil-${newLog.id}`,
      studentId: studentId,
      title: `Poin Pelanggaran: ${studentName} (${className})`,
      message: `Pemberian ${newLog.points} poin (${infractionType}) oleh Guru BK. Status: ${resolutionStatus}.`,
      type: "warning",
      category: "bk",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, studentInfractionLogs, newLog, mysqlSaved, mysqlMessage });
  });

  // Batch Import Poin Pelanggaran Siswa (CSV / Excel) -> Langsung ke MySQL
  app.post("/api/student-infraction-logs/batch", async (req, res) => {
    const { items } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "Data import poin pelanggaran kosong atau tidak valid." });
    }

    const now = new Date();
    const defaultDate = now.toISOString().split("T")[0];
    const defaultTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const newLogs: StudentInfractionLog[] = [];

    for (let i = 0; i < items.length; i++) {
      const raw = items[i] || {};
      const rawNis = String(raw.nis || raw.studentId || "").trim();
      const rawName = String(raw.studentName || raw.name || "").trim();

      const matchedStudent = students.find(s => {
        if (rawNis && (s.nis === rawNis || s.id === rawNis || s.nisn === rawNis)) return true;
        if (rawName && s.name.trim().toLowerCase() === rawName.toLowerCase()) return true;
        return false;
      });

      const resolvedStudentId = matchedStudent ? matchedStudent.id : (rawNis || `std-imp-${Date.now()}-${i}`);
      const resolvedStudentName = matchedStudent ? matchedStudent.name : rawName;
      const resolvedClassName = matchedStudent ? matchedStudent.class : String(raw.className || raw.class || "-").trim();

      if (!resolvedStudentName && !matchedStudent) continue;

      const rawRuleRef = String(raw.ruleRef || raw.infractionType || raw.code || "").trim();
      let matchedRule = infractionRules.find(r => {
        if (raw.ruleId && r.id === raw.ruleId) return true;
        if (rawRuleRef) {
          const lowerRef = rawRuleRef.toLowerCase();
          const rCode = String(r.code || "").trim().toLowerCase();
          const rName = String(r.name || "").trim();
          const rNameLower = rName.toLowerCase();
          const leadingCodeMatch = rName.match(/^(\d+(?:\.\d+)*)/);
          const leadingCode = leadingCodeMatch ? leadingCodeMatch[1].toLowerCase() : "";

          if (rCode && rCode === lowerRef) return true;
          if (leadingCode && leadingCode === lowerRef) return true;
          if (rNameLower === lowerRef) return true;
          if (rCode && lowerRef.startsWith(rCode + " ")) return true;
          if (rNameLower && lowerRef.includes(rNameLower)) return true;
        }
        return false;
      });

      // Fallback: jika diisi nomor urut 1, 2, 3 sesuai urutan baris referensi rubrik
      if (!matchedRule && /^\d+$/.test(rawRuleRef)) {
        const seqIdx = parseInt(rawRuleRef, 10) - 1;
        if (seqIdx >= 0 && seqIdx < infractionRules.length) {
          matchedRule = infractionRules[seqIdx];
        }
      }

      const finalInfractionType = String(
        matchedRule
          ? matchedRule.name
          : (raw.infractionType || rawRuleRef || "Pelanggaran Tata Tertib")
      ).trim();
      const finalBab = String(raw.bab || (matchedRule ? matchedRule.bab || "" : "")).trim();
      const finalSubBab = String(raw.subBab || (matchedRule ? matchedRule.subBab || "" : "")).trim();
      const finalSanction = String(raw.sanction || (matchedRule ? matchedRule.sanction || "" : "")).trim();
      const finalPoints =
        raw.points !== undefined && raw.points !== "" && !isNaN(Number(raw.points))
          ? Number(raw.points)
          : matchedRule
          ? Number(matchedRule.points) || 0
          : 5;
      const finalNotes = String(raw.notes || raw.keterangan || "").trim();
      const finalActionTaken = String(
        raw.actionTaken ||
          (finalSanction
            ? `${finalSanction}${finalNotes ? ` (${finalNotes})` : ""}`
            : finalNotes || "Pembinaan disiplin oleh Guru BK")
      ).trim();

      const resolvedDate = String(raw.date || defaultDate).substring(0, 10);

      // Khusus Kelas 7: Lewati dan jangan hitung pelanggaran jika tanggal berada sebelum Tanggal Pemberlakuan Poin Kelas 7
      if (isGrade7InfractionBeforeEffectiveDate(resolvedClassName, resolvedDate, resolvedStudentId, resolvedStudentName)) {
        continue;
      }

      const logItem: StudentInfractionLog = {
        id: `sil-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        studentId: resolvedStudentId,
        studentName: resolvedStudentName,
        className: resolvedClassName,
        date: resolvedDate,
        time: String(raw.time || defaultTime).substring(0, 5),
        location: String(raw.location || `Kelas ${resolvedClassName}` || "Lingkungan Sekolah").trim(),
        infractionType: finalInfractionType,
        actionTaken: finalActionTaken,
        resolutionStatus: (raw.resolutionStatus as any) || "Dalam Proses",
        points: finalPoints,
        bab: finalBab,
        subBab: finalSubBab,
        sanction: finalSanction,
        notes: finalNotes,
        ruleId: matchedRule ? matchedRule.id : String(raw.ruleId || ""),
        source: "import_bk",
        createdAt: new Date().toISOString()
      };

      newLogs.push(logItem);
    }

    if (newLogs.length === 0) {
      return res.status(400).json({ error: "Tidak ada baris data siswa valid yang dapat diimpor." });
    }

    const mysqlRes = await saveStudentInfractionLogsBatchToMysql(newLogs);
    studentInfractionLogs.unshift(...newLogs);
    saveState();

    res.json({
      success: true,
      count: newLogs.length,
      mysqlSaved: mysqlRes.success,
      mysqlMessage: mysqlRes.message,
      studentInfractionLogs,
      newLogs
    });
  });

  // Batch Penyesuaian Poin Pelanggaran Siswa (BK cukup input jumlah poin tanpa keterangan pelanggaran) -> Langsung ke MySQL
  app.post("/api/student-infraction-logs/adjust-points", async (req, res) => {
    const { items, mode = "set_total" } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "Data penyesuaian poin kosong atau tidak valid." });
    }

    try {
      const mysqlRows = await getAllStudentInfractionLogsFromMysql();
      if (Array.isArray(mysqlRows) && isMysqlHydrated) {
        studentInfractionLogs.length = 0;
        studentInfractionLogs.push(...mysqlRows);
      }
    } catch (_) {}

    // Hitung total poin aktif saat ini untuk masing-masing siswa di aplikasi
    const currentPointsMap = new Map<string, number>();
    studentInfractionLogs.forEach(l => {
      if (isGrade7InfractionBeforeEffectiveDate(l.className, l.date, l.studentId, l.studentName)) {
        return;
      }
      const matched = students.find(
        s =>
          s.id === l.studentId ||
          (s.nis && s.nis === l.studentId) ||
          s.name.trim().toLowerCase() === String(l.studentName || "").trim().toLowerCase()
      );
      const key = matched ? matched.id : String(l.studentId || "").trim();
      if (!key) return;
      const prev = currentPointsMap.get(key) || 0;
      currentPointsMap.set(key, Number((prev + (Number(l.points) || 0)).toFixed(2)));
    });
    currentPointsMap.forEach((val, key) => {
      if (val < 0) currentPointsMap.set(key, 0);
    });

    const now = new Date();
    const defaultDate = now.toISOString().split("T")[0];
    const defaultTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const newLogs: StudentInfractionLog[] = [];

    for (let i = 0; i < items.length; i++) {
      const raw = items[i] || {};
      if (raw.points === undefined || raw.points === null || String(raw.points).trim() === "") {
        continue;
      }
      const parsedPoints = Number(String(raw.points).replace(",", "."));
      if (isNaN(parsedPoints)) continue;

      const rawId = String(raw.studentId || "").trim();
      const rawNis = String(raw.nis || "").trim();
      const rawName = String(raw.studentName || raw.name || "").trim();

      const matchedStudent = students.find(s => {
        if (rawId && (s.id === rawId || s.nis === rawId || s.nisn === rawId)) return true;
        if (rawNis && (s.nis === rawNis || s.id === rawNis || s.nisn === rawNis)) return true;
        if (rawName && s.name.trim().toLowerCase() === rawName.toLowerCase()) return true;
        return false;
      });

      const resolvedStudentId = matchedStudent ? matchedStudent.id : (rawId || rawNis);
      const resolvedStudentName = matchedStudent ? matchedStudent.name : rawName;
      const resolvedClassName = matchedStudent
        ? matchedStudent.class
        : String(raw.className || raw.class || "-").trim();

      if (!resolvedStudentId && !resolvedStudentName) continue;

      const key = resolvedStudentId || resolvedStudentName;
      const currentPts = Math.max(0, Number((currentPointsMap.get(key) || 0).toFixed(2)));

      let delta = 0;
      let targetPts = currentPts;

      if (mode === "delta") {
        delta = Number(parsedPoints.toFixed(2));
        targetPts = Math.max(0, Number((currentPts + delta).toFixed(2)));
        delta = Number((targetPts - currentPts).toFixed(2));
      } else {
        targetPts = Math.max(0, Number(parsedPoints.toFixed(2)));
        delta = Number((targetPts - currentPts).toFixed(2));
      }

      if (Math.abs(delta) < 0.001) {
        continue;
      }

      const resolvedDate = String(raw.date || defaultDate).substring(0, 10);
      if (
        isGrade7InfractionBeforeEffectiveDate(
          resolvedClassName,
          resolvedDate,
          resolvedStudentId,
          resolvedStudentName
        )
      ) {
        continue;
      }

      currentPointsMap.set(key, targetPts);

      const isAddition = delta > 0;
      const logItem: StudentInfractionLog = {
        id: `sil-adj-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        studentId: resolvedStudentId,
        studentName: resolvedStudentName,
        className: resolvedClassName,
        date: resolvedDate,
        time: defaultTime,
        location: "Ruang Bimbingan Konseling (BK)",
        infractionType: isAddition
          ? `Penyesuaian Poin Pelanggaran (+${delta} Poin)`
          : `Penyesuaian Pengurangan Poin (${delta} Poin)`,
        actionTaken: isAddition
          ? `Penyesuaian jumlah poin oleh Guru BK (+${delta} Poin; total poin siswa disesuaikan dari ${currentPts} menjadi ${targetPts} Poin)`
          : `Penyesuaian jumlah poin oleh Guru BK (${delta} Poin; total poin siswa disesuaikan dari ${currentPts} menjadi ${targetPts} Poin)`,
        resolutionStatus: "Selesai",
        points: delta,
        bab: "",
        subBab: "",
        sanction: "",
        notes: `Penyesuaian poin BK: ${currentPts} Poin → ${targetPts} Poin`,
        ruleId: "",
        source: "adjustment_bk",
        createdAt: new Date().toISOString()
      };

      newLogs.push(logItem);
    }

    if (newLogs.length === 0) {
      return res.status(400).json({
        error:
          "Tidak ditemukan perubahan jumlah poin siswa (seluruh jumlah poin pada file masih sama dengan poin saat ini di aplikasi)."
      });
    }

    const mysqlRes = await saveStudentInfractionLogsBatchToMysql(newLogs);
    studentInfractionLogs.unshift(...newLogs);
    saveState();

    const effectiveLogs = studentInfractionLogs.filter(
      l => !isGrade7InfractionBeforeEffectiveDate(l.className, l.date, l.studentId, l.studentName)
    );

    res.json({
      success: true,
      count: newLogs.length,
      mysqlSaved: mysqlRes.success,
      mysqlMessage: mysqlRes.message,
      studentInfractionLogs: effectiveLogs,
      newLogs,
      message: `Berhasil menyesuaikan jumlah poin pelanggaran untuk ${newLogs.length} siswa langsung ke database MySQL!`
    });
  });

  app.delete("/api/student-infraction-logs/:id", async (req, res) => {
    const { id } = req.params;
    const index = studentInfractionLogs.findIndex(l => l.id === id);
    if (index !== -1) {
      studentInfractionLogs.splice(index, 1);
    }

    // Langsung hapus dari database MySQL
    try {
      await directDeleteEntityFromMysql('student_infraction_logs', id);
    } catch (err: any) {
      console.error("[MySQL Direct Delete Infraction Error]:", err?.message || err);
    }

    saveState();
    res.json({ success: true, studentInfractionLogs });
  });

  // --- INFRACTION MASTER RULES (POIN PELANGGARAN & RUBRIK SANKSI CRUD + IMPORT) ---
  app.get("/api/infraction-rules", async (req, res) => {
    try {
      const mysqlRules = await getAllInfractionRulesFromMysql();
      if (Array.isArray(mysqlRules) && isMysqlHydrated) {
        infractionRules.length = 0;
        infractionRules.push(...mysqlRules);
      }
    } catch (_) {}
    const sorted = sortInfractionRulesNaturally(infractionRules);
    infractionRules.length = 0;
    infractionRules.push(...sorted);
    res.json(infractionRules);
  });

  app.post("/api/infraction-rules", async (req, res) => {
    const { bab, subBab, code, name, sanction, points, category } = req.body;
    if (!name || points === undefined) {
      return res.status(400).json({ error: "Nama pelanggaran dan besar poin wajib diisi." });
    }
    const pts = Number(points) || 0;
    const resolvedCategory = category || (pts >= 25 ? "Berat" : pts >= 10 ? "Sedang" : "Ringan");
    const newRule = {
      id: `ir-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      bab: bab ? String(bab).trim() : "",
      subBab: subBab ? String(subBab).trim() : "",
      code: code ? String(code).trim() : "",
      name: String(name).trim(),
      sanction: sanction ? String(sanction).trim() : "",
      points: pts,
      category: resolvedCategory
    };
    infractionRules.push(newRule);
    const sorted = sortInfractionRulesNaturally(infractionRules);
    infractionRules.length = 0;
    infractionRules.push(...sorted);
    try {
      await directSaveEntityToMysql('infraction_rules', newRule);
    } catch (err: any) {
      console.error("[MySQL Direct Save Rule Error]:", err?.message || err);
    }
    saveState();
    res.json({ success: true, infractionRules, newRule });
  });

  // Batch Import Rubrik Sanksi (Excel / CSV) -> Langsung ke MySQL
  app.post("/api/infraction-rules/batch", async (req, res) => {
    const { rules, mode } = req.body;
    if (!Array.isArray(rules) || rules.length === 0) {
      return res.status(400).json({ error: "Data rubrik sanksi kosong atau tidak valid." });
    }

    const importMode: 'append' | 'replace' = mode === 'replace' ? 'replace' : 'append';
    const normalizedRules = rules
      .map((r: any, idx: number) => {
        const name = String(r.name || r.jenisPelanggaran || r.pelanggaran || "").trim();
        if (!name) return null;
        const pts = Number(r.points ?? r.besarPoin ?? r.poin ?? 0) || 0;
        const cat = String(r.category || r.kategori || (pts >= 25 ? "Berat" : pts >= 10 ? "Sedang" : "Ringan")).trim();
        return {
          id: String(r.id || `ir-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`).trim(),
          bab: String(r.bab || "").trim(),
          subBab: String(r.subBab || r.sub_bab || "").trim(),
          code: String(r.code || r.kode || "").trim(),
          name,
          sanction: String(r.sanction || r.sanksi || "").trim(),
          points: pts,
          category: cat
        };
      })
      .filter(Boolean);

    if (normalizedRules.length === 0) {
      return res.status(400).json({ error: "Tidak ada baris rubrik sanksi valid untuk disimpan." });
    }

    const mysqlRes = await saveInfractionRulesBatchToMysql(normalizedRules, importMode);
    if (!mysqlRes.success) {
      return res.status(500).json({ error: mysqlRes.error || mysqlRes.message || "Gagal menyimpan rubrik ke MySQL." });
    }

    const freshRules = await getAllInfractionRulesFromMysql();
    const sortedBatch = sortInfractionRulesNaturally(freshRules.length > 0 ? freshRules : normalizedRules);
    infractionRules.length = 0;
    infractionRules.push(...sortedBatch);
    saveState();

    res.json({
      success: true,
      count: mysqlRes.count,
      message: mysqlRes.message,
      infractionRules
    });
  });

  app.put("/api/infraction-rules/:id", async (req, res) => {
    const { id } = req.params;
    const { bab, subBab, code, name, sanction, points, category } = req.body;
    const rule = infractionRules.find(r => r.id === id);
    if (!rule) {
      return res.status(404).json({ error: "Aturan pelanggaran tidak ditemukan." });
    }
    if (bab !== undefined) rule.bab = String(bab).trim();
    if (subBab !== undefined) rule.subBab = String(subBab).trim();
    if (code !== undefined) rule.code = String(code).trim();
    if (name !== undefined) rule.name = String(name).trim();
    if (sanction !== undefined) rule.sanction = String(sanction).trim();
    if (points !== undefined) rule.points = Number(points) || 0;
    if (category !== undefined) rule.category = category;

    const sorted = sortInfractionRulesNaturally(infractionRules);
    infractionRules.length = 0;
    infractionRules.push(...sorted);

    try {
      await directSaveEntityToMysql('infraction_rules', rule);
    } catch (err: any) {
      console.error("[MySQL Direct Update Rule Error]:", err?.message || err);
    }

    saveState();
    res.json({ success: true, infractionRules, updatedRule: rule });
  });

  app.delete("/api/infraction-rules/:id", async (req, res) => {
    const { id } = req.params;
    const idx = infractionRules.findIndex(r => r.id === id);
    if (idx !== -1) {
      infractionRules.splice(idx, 1);
    }

    try {
      await directDeleteEntityFromMysql('infraction_rules', id);
    } catch (err: any) {
      console.error("[MySQL Direct Delete Rule Error]:", err?.message || err);
    }

    saveState();
    res.json({ success: true, infractionRules });
  });


  // --- STUDENT COUNSELING LOGS (BIMBINGAN & KONSELING) ENDPOINTS ---
  app.get("/api/student-counseling-logs", (req, res) => {
    res.json(studentCounselingLogs);
  });

  app.post("/api/student-counseling-logs", (req, res) => {
    const { studentId, studentName, className, date, topic, actionPlan, result } = req.body;
    if (!studentId || !studentName || !className || !date || !topic || !actionPlan || !result) {
      return res.status(400).json({ error: "Data Bimbingan & Konseling tidak lengkap." });
    }

    const newLog: StudentCounselingLog = {
      id: `scl-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      studentId,
      studentName,
      className,
      date,
      topic,
      actionPlan,
      result,
      createdAt: new Date().toISOString()
    };

    studentCounselingLogs.unshift(newLog);
    saveState();

    // Broadcast SSE notification
    const notification: RealtimeNotification = {
      id: `notif-scl-${newLog.id}`,
      studentId: studentId,
      title: `Catatan Bimbingan: ${studentName}`,
      message: `Wali Kelas ${className} memperbarui sesi bimbingan dengan topik: "${topic}".`,
      type: "success",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, studentCounselingLogs, newLog });
  });

  app.delete("/api/student-counseling-logs/:id", (req, res) => {
    const { id } = req.params;
    const index = studentCounselingLogs.findIndex(l => l.id === id);
    if (index === -1) {
      return res.status(404).json({ error: "Bimbingan konseling tidak ditemukan." });
    }
    studentCounselingLogs.splice(index, 1);
    saveState();
    res.json({ success: true, studentCounselingLogs });
  });

  app.put("/api/student-counseling-logs/:id/feedback", (req, res) => {
    const { id } = req.params;
    const { bkFeedback } = req.body;
    
    const index = studentCounselingLogs.findIndex(l => l.id === id);
    if (index === -1) {
      return res.status(404).json({ error: "Catatan bimbingan konseling tidak ditemukan." });
    }
    
    studentCounselingLogs[index].bkFeedback = bkFeedback;
    studentCounselingLogs[index].bkFeedbackAt = new Date().toISOString();
    saveState();

    // Broadcast SSE notification for counselor feedback
    const notification: RealtimeNotification = {
      id: `notif-bk-feedback-${id}-${Date.now()}`,
      studentId: studentCounselingLogs[index].studentId,
      title: `Saran Guru BK Masuk 🧠`,
      message: `Guru BK memberikan saran & solusi untuk bimbingan konseling siswa ${studentCounselingLogs[index].studentName}.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, studentCounselingLogs, updatedLog: studentCounselingLogs[index] });
  });


  // --- CLASS ANNOUNCEMENTS (INFORMASI & PENGUMUMAN) ENDPOINTS ---
  app.get("/api/class-announcements", (req, res) => {
    res.json(classAnnouncements);
  });

  app.post("/api/class-announcements", (req, res) => {
    const { className, title, content, date, targetRecipient, confirmationStatus } = req.body;
    if (!className || !title || !content || !date || !targetRecipient || !confirmationStatus) {
      return res.status(400).json({ error: "Data Informasi & Pengumuman tidak lengkap." });
    }

    const newLog: ClassAnnouncement = {
      id: `ca-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      className,
      title,
      content,
      date,
      targetRecipient,
      confirmationStatus,
      createdAt: new Date().toISOString()
    };

    classAnnouncements.unshift(newLog);
    saveState();

    // Broadcast SSE notification
    const notification: RealtimeNotification = {
      id: `notif-ca-${newLog.id}`,
      title: `📢 Pengumuman Baru Kelas ${className}`,
      message: `${title}: ${content.substr(0, 80)}...`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, classAnnouncements, newLog });
  });

  app.patch("/api/class-announcements/:id/status", (req, res) => {
    const { id } = req.params;
    const { confirmationStatus } = req.body;
    if (!confirmationStatus) {
      return res.status(400).json({ error: "Status konfirmasi kosong." });
    }
    const index = classAnnouncements.findIndex(l => l.id === id);
    if (index === -1) {
      return res.status(404).json({ error: "Pengumuman tidak ditemukan." });
    }
    classAnnouncements[index].confirmationStatus = confirmationStatus;
    saveState();
    res.json({ success: true, classAnnouncements });
  });

  app.delete("/api/class-announcements/:id", (req, res) => {
    const { id } = req.params;
    const index = classAnnouncements.findIndex(l => l.id === id);
    if (index === -1) {
      return res.status(404).json({ error: "Informasi/pengumuman tidak ditemukan." });
    }
    classAnnouncements.splice(index, 1);
    saveState();
    res.json({ success: true, classAnnouncements });
  });


  // --- CLASS MEETING LOGS (RAPAT / KOORDINASI) ENDPOINTS ---
  app.get("/api/class-meeting-logs", (req, res) => {
    res.json(classMeetingLogs);
  });

  app.post("/api/class-meeting-logs", (req, res) => {
    const { className, meetingType, date, attendees, agenda, followUp } = req.body;
    if (!className || !meetingType || !date || !attendees || !agenda || !followUp) {
      return res.status(400).json({ error: "Data Jurnal Rapat tidak lengkap." });
    }

    const newLog: ClassMeetingLog = {
      id: `cml-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      className,
      meetingType,
      date,
      attendees,
      agenda,
      followUp,
      createdAt: new Date().toISOString()
    };

    classMeetingLogs.unshift(newLog);
    saveState();

    // Broadcast SSE notification
    const notification: RealtimeNotification = {
      id: `notif-cml-${newLog.id}`,
      title: `Rapat/Koordinasi Kelas ${className}`,
      message: `Telah didokumentasikan jenis rapat: ${meetingType} pada tanggal ${date}.`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, classMeetingLogs, newLog });
  });

  app.delete("/api/class-meeting-logs/:id", (req, res) => {
    const { id } = req.params;
    const index = classMeetingLogs.findIndex(l => l.id === id);
    if (index === -1) {
      return res.status(404).json({ error: "Dokumen rapat tidak ditemukan." });
    }
    classMeetingLogs.splice(index, 1);
    saveState();
    res.json({ success: true, classMeetingLogs });
  });

  // --- PENILAIAN KURIKULUM MERDEKA ENDPOINTS & FORMULAS ---
  function parseVal(v: any): number | null {
    if (v === undefined || v === null || v === "") return null;
    const n = Number(v);
    return isNaN(n) ? null : n;
  }

  function calcTpScore(tugas: any, uh: any): number | null {
    const t = parseVal(tugas);
    const u = parseVal(uh);

    if (t === null && u === null) return null;

    if (t !== null && u !== null) {
      return Math.round((t * 0.7) + (u * 0.3));
    } else if (t !== null) {
      return Math.round(t);
    } else if (u !== null) {
      return Math.round(u);
    }
    return null;
  }

  function recalculateAssessmentScores(ass: MerdekaAssessment) {
    const tp1 = calcTpScore(ass.tp1Tugas1, ass.tp1Uh);
    ass.nilaiTp1 = tp1 !== null ? tp1 : (ass.tp1Grade !== undefined ? Number(ass.tp1Grade) : undefined);

    const tp2 = calcTpScore(ass.tp2Tugas1, ass.tp2Uh);
    ass.nilaiTp2 = tp2 !== null ? tp2 : (ass.tp2Grade !== undefined ? Number(ass.tp2Grade) : undefined);

    const tp3 = calcTpScore(ass.tp3Tugas1, ass.tp3Uh);
    ass.nilaiTp3 = tp3 !== null ? tp3 : (ass.tp3Grade !== undefined ? Number(ass.tp3Grade) : undefined);

    const tp4 = calcTpScore(ass.tp4Tugas1, ass.tp4Uh);
    ass.nilaiTp4 = tp4 !== null ? tp4 : (ass.tp4Grade !== undefined ? Number(ass.tp4Grade) : undefined);

    const validTps = [ass.nilaiTp1, ass.nilaiTp2, ass.nilaiTp3, ass.nilaiTp4].filter((x): x is number => x !== undefined && x !== null && !isNaN(x));
    const avgTp = validTps.length > 0 ? Math.round(validTps.reduce((a, b) => a + b, 0) / validTps.length) : 0;
    ass.nilaiRataTp = avgTp;

    const koku = Number(ass.nilaiKokurikuler) || 0;
    const pts = Number(ass.nilaiPts) || 0;
    const pas = Number(ass.nilaiPas) || 0;

    // NILAI AKHIR TIAP MAPEL = ((Nilai Rata-rata TP dikali 3) + Nilai Kokurikuler + PTS + PAS) / 6
    const finalMapel = Math.round(((avgTp * 3) + koku + pts + pas) / 6);
    ass.nilaiAkhirMapel = finalMapel;

    // Fallbacks
    ass.nilaiFormatif = avgTp;
    ass.nilaiSumatifLM = pts;
    ass.nilaiSAS = pas;
    ass.nilaiRapor = finalMapel;
    ass.updatedAt = new Date().toISOString();
  }

  // Recalculate existing assessments to match revised formula
  try {
    merdekaAssessments.forEach(ass => {
      recalculateAssessmentScores(ass);
      if (ass.subject) {
        ass.subject = toMasterSubjectName(ass.subject);
      }
      // Synchronize authoritative teacher for IPA in 8-D, 8-F, 9-C to Drs. Husnan
      const isIpa = (ass.subject || "").toLowerCase().includes("pengetahuan alam") || (ass.subject || "").toLowerCase() === "ipa";
      if (isIpa && ["8-D", "8-F", "9-C"].includes(ass.className)) {
        if (!ass.teacherName || ass.teacherName === "Dra. Rokhiyah" || ass.teacherName === "Guru Mapel" || ass.teacherName === "Guru") {
          ass.teacherName = "Drs. Husnan";
        }
      }
    });
  } catch (err) {
    console.warn("[MerdekaAssessments] Gagal kalkulasi ulang pada startup:", err);
  }

  app.get("/api/merdeka-assessments", (req, res) => {
    res.json(merdekaAssessments);
  });

  app.post("/api/merdeka-assessments", async (req, res) => {
    const data = req.body;
    
    // Support bulk insert (Excel Import / Batch Save) or single insert
    const items = Array.isArray(data) ? data : [data];
    const results: MerdekaAssessment[] = [];

    items.forEach((item: any) => {
      const {
        studentId,
        studentName,
        className,
        subject,
        teacherName,
        semester,
        academicYear,
        tp1Id,
        tp1Name,
        tp1Tugas1,
        tp1Tugas2,
        tp1Uh,
        tp2Id,
        tp2Name,
        tp2Tugas1,
        tp2Tugas2,
        tp2Uh,
        tp3Id,
        tp3Name,
        tp3Tugas1,
        tp3Tugas2,
        tp3Uh,
        tp4Id,
        tp4Name,
        tp4Tugas1,
        tp4Tugas2,
        tp4Uh,
        nilaiKokurikuler,
        nilaiPts,
        nilaiPas,
        // legacy compatibility
        tp1Grade,
        tp2Grade,
        tp3Grade,
        tp4Grade,
        nilaiSumatifLM,
        nilaiSAS,
        deskripsiCapaian
      } = item;

      const resolvedClass = String(className || item.class || item.kelas || (students.find(st => st.id === studentId)?.class) || "").trim();
      const cleanStudentName = String(studentName || (students.find(st => st.id === studentId)?.name) || "").trim();
      if (!studentId || !cleanStudentName || !subject) {
        return;
      }

      const sem = semester || (schoolIdentity as any).activeSemester || "Ganjil";
      const year = academicYear || (schoolIdentity as any).activeAcademicYear || "2026/2027";

      const matchingIndices: number[] = [];
      merdekaAssessments.forEach((a, idx) => {
        if (
          a.studentId === studentId &&
          isSameSubject(a.subject, subject) &&
          isSameSemester(a.semester, sem) &&
          isSameAcademicYear(a.academicYear, year)
        ) {
          matchingIndices.push(idx);
        }
      });

      // Jika ada baris duplikat, gabungkan dulu menjadi 1 baris kanonik dan tandai duplikatnya untuk dihapus
      let existingIdx = matchingIndices.length > 0 ? matchingIndices[0] : -1;
      if (matchingIndices.length > 1) {
        const sortedMatches = [...matchingIndices].sort(
          (iA, iB) => scoreAssessmentCompleteness(merdekaAssessments[iB]) - scoreAssessmentCompleteness(merdekaAssessments[iA])
        );
        existingIdx = sortedMatches[0];
        const primary = merdekaAssessments[existingIdx];
        const redundantIds: string[] = [];
        for (let k = 1; k < sortedMatches.length; k++) {
          const dup = merdekaAssessments[sortedMatches[k]];
          if (dup?.id && dup.id !== primary.id) redundantIds.push(dup.id);
          for (const n of [1, 2, 3, 4] as const) {
            for (const suffix of ["Tugas1", "Tugas2", "Uh", "Name", "Id"]) {
              const key = `tp${n}${suffix}`;
              if (!isFilledAssessmentVal((primary as any)[key]) && isFilledAssessmentVal((dup as any)[key])) {
                (primary as any)[key] = (dup as any)[key];
              }
            }
          }
          if (!isPositiveAssessmentNum(primary.nilaiPts) && isPositiveAssessmentNum(dup.nilaiPts)) primary.nilaiPts = Number(dup.nilaiPts);
          if (!isPositiveAssessmentNum(primary.nilaiPas) && isPositiveAssessmentNum(dup.nilaiPas)) primary.nilaiPas = Number(dup.nilaiPas);
          if (!isPositiveAssessmentNum(primary.nilaiKokurikuler) && isPositiveAssessmentNum(dup.nilaiKokurikuler)) primary.nilaiKokurikuler = Number(dup.nilaiKokurikuler);
        }
        const toRemoveDesc = sortedMatches.slice(1).sort((a, b) => b - a);
        for (const rmIdx of toRemoveDesc) {
          if (rmIdx < existingIdx) existingIdx--;
          merdekaAssessments.splice(rmIdx, 1);
        }
        if (redundantIds.length > 0) {
          directDeleteEntitiesBatchFromMysql("merdekaAssessments", redundantIds).catch(() => {});
        }
      }

      const existing = existingIdx !== -1 ? merdekaAssessments[existingIdx] : null;

      // Proteksi Anti-Wipe TP 1-4 / PTS / PAS:
      // Secara default, string kosong "" TIDAK BOLEH menimpa nilai TP yang sudah terisi di database
      // (mencegah tab lama / draft lokal / pre-fetch menghapus TP 3!), kecuali field tersebut
      // memang secara eksplisit dihapus oleh guru (explicitlyClearedFields) atau allowEmptyOverwrite === true.
      const allowEmptyOverwrite = Boolean(item.allowEmptyOverwrite);
      const explicitlyClearedSet = new Set<string>(
        Array.isArray(item.explicitlyClearedFields)
          ? item.explicitlyClearedFields.map((f: any) => String(f || "").trim())
          : []
      );
      const resolveTpField = (fieldName: string, incoming: any, existingVal: any) => {
        if (incoming === undefined || incoming === null) return existingVal;
        const str = String(incoming).trim();
        const isIncomingEmpty = str === "" || str === "-" || str === "–" || str === "—";
        if (isIncomingEmpty) {
          if (allowEmptyOverwrite || explicitlyClearedSet.has(fieldName)) {
            return "";
          }
          if (existingVal !== undefined && existingVal !== null && String(existingVal).trim() !== "") {
            return existingVal;
          }
          return "";
        }
        return str;
      };
      const parseOptionalNum = (val: any): number | undefined => {
        if (val === undefined || val === null) return undefined;
        const str = String(val).trim();
        if (str === "" || str === "-" || str === "–" || str === "—") return undefined;
        const num = Number(str.replace(",", "."));
        return isNaN(num) ? undefined : num;
      };

      const parsedKoku = parseOptionalNum(nilaiKokurikuler);
      const parsedPts = parseOptionalNum(nilaiPts) ?? parseOptionalNum(nilaiSumatifLM);
      const parsedPas = parseOptionalNum(nilaiPas) ?? parseOptionalNum(nilaiSAS);
      const parsedTp1Legacy = parseOptionalNum(tp1Grade);
      const parsedTp2Legacy = parseOptionalNum(tp2Grade);
      const parsedTp3Legacy = parseOptionalNum(tp3Grade);
      const parsedTp4Legacy = parseOptionalNum(tp4Grade);

      const assessmentItem: MerdekaAssessment = {
        id: existing ? existing.id : `ma-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        studentId,
        studentName: cleanStudentName,
        className: resolvedClass || (existing ? existing.className : "7-A"),
        subject: toMasterSubjectName(subject || existing?.subject || ""),
        teacherName: teacherName || (existing ? existing.teacherName : "Guru Mapel"),
        semester: sem,
        academicYear: year,

        tp1Id: tp1Id || (existing ? existing.tp1Id : undefined),
        tp1Name: tp1Name || (existing ? existing.tp1Name : undefined),
        tp1Tugas1: resolveTpField("tp1Tugas1", tp1Tugas1, existing?.tp1Tugas1),
        tp1Tugas2: resolveTpField("tp1Tugas2", tp1Tugas2, existing?.tp1Tugas2),
        tp1Uh: resolveTpField("tp1Uh", tp1Uh, existing?.tp1Uh),

        tp2Id: tp2Id || (existing ? existing.tp2Id : undefined),
        tp2Name: tp2Name || (existing ? existing.tp2Name : undefined),
        tp2Tugas1: resolveTpField("tp2Tugas1", tp2Tugas1, existing?.tp2Tugas1),
        tp2Tugas2: resolveTpField("tp2Tugas2", tp2Tugas2, existing?.tp2Tugas2),
        tp2Uh: resolveTpField("tp2Uh", tp2Uh, existing?.tp2Uh),

        tp3Id: tp3Id || (existing ? existing.tp3Id : undefined),
        tp3Name: tp3Name || (existing ? existing.tp3Name : undefined),
        tp3Tugas1: resolveTpField("tp3Tugas1", tp3Tugas1, existing?.tp3Tugas1),
        tp3Tugas2: resolveTpField("tp3Tugas2", tp3Tugas2, existing?.tp3Tugas2),
        tp3Uh: resolveTpField("tp3Uh", tp3Uh, existing?.tp3Uh),

        tp4Id: tp4Id || (existing ? existing.tp4Id : undefined),
        tp4Name: tp4Name || (existing ? existing.tp4Name : undefined),
        tp4Tugas1: resolveTpField("tp4Tugas1", tp4Tugas1, existing?.tp4Tugas1),
        tp4Tugas2: resolveTpField("tp4Tugas2", tp4Tugas2, existing?.tp4Tugas2),
        tp4Uh: resolveTpField("tp4Uh", tp4Uh, existing?.tp4Uh),

        // Lindungi nilai Kokurikuler: jangan pernah menimpa nilai > 0 menjadi 0 secara tidak sengaja,
        // dan otomatis warisi nilai Kokurikuler siswa dari mapel lain / snapshot jika mapel baru dibuat
        nilaiKokurikuler: (() => {
          const existingOrPeerKoku =
            existing && Number(existing.nilaiKokurikuler) > 0
              ? Number(existing.nilaiKokurikuler)
              : (lookupStudentPositiveKokurikuler(studentId, sem, year) ?? 0);
          if (parsedKoku !== undefined && parsedKoku > 0) return parsedKoku;
          if (existingOrPeerKoku > 0) return existingOrPeerKoku;
          return parsedKoku !== undefined ? parsedKoku : (existing?.nilaiKokurikuler ?? 0);
        })(),
        nilaiPts: (() => {
          if (parsedPts !== undefined && parsedPts > 0) return parsedPts;
          if (allowEmptyOverwrite || explicitlyClearedSet.has("pts") || explicitlyClearedSet.has("nilaiPts")) {
            return parsedPts ?? 0;
          }
          return existing && Number(existing.nilaiPts) > 0 ? Number(existing.nilaiPts) : (parsedPts ?? existing?.nilaiPts ?? 0);
        })(),
        nilaiPas: (() => {
          if (parsedPas !== undefined && parsedPas > 0) return parsedPas;
          if (allowEmptyOverwrite || explicitlyClearedSet.has("pas") || explicitlyClearedSet.has("nilaiPas")) {
            return parsedPas ?? 0;
          }
          return existing && Number(existing.nilaiPas) > 0 ? Number(existing.nilaiPas) : (parsedPas ?? existing?.nilaiPas ?? 0);
        })(),

        // legacy compatibility
        tp1Grade: parsedTp1Legacy !== undefined ? parsedTp1Legacy : existing?.tp1Grade,
        tp2Grade: parsedTp2Legacy !== undefined ? parsedTp2Legacy : existing?.tp2Grade,
        tp3Grade: parsedTp3Legacy !== undefined ? parsedTp3Legacy : existing?.tp3Grade,
        tp4Grade: parsedTp4Legacy !== undefined ? parsedTp4Legacy : existing?.tp4Grade,
        deskripsiCapaian: deskripsiCapaian || existing?.deskripsiCapaian || "Telah menunjukkan kompetensi sesuai kriteria.",

        createdAt: existing ? existing.createdAt : new Date().toISOString()
      };

      recalculateAssessmentScores(assessmentItem);

      if (existingIdx !== -1) {
        merdekaAssessments[existingIdx] = assessmentItem;
      } else {
        merdekaAssessments.unshift(assessmentItem);
      }
      results.push(assessmentItem);
    });

    // Rekam nilai TP 1-4 / PTS / PAS & Kokurikuler positif ke snapshot permanen MySQL
    if (results.length > 0) {
      recordAssessmentTpSnapshotEntries(results, true);
    }
    const positiveKokuToSnapshot = results
      .filter(r => Number(r.nilaiKokurikuler) > 0)
      .map(r => ({
        studentId: r.studentId,
        studentName: r.studentName,
        className: r.className,
        semester: r.semester,
        academicYear: r.academicYear,
        score: Number(r.nilaiKokurikuler)
      }));
    if (positiveKokuToSnapshot.length > 0) {
      recordPositiveKokurikulerEntries(positiveKokuToSnapshot, true);
    }

    // Simpan deskripsi TP ke curriculumConfig untuk mapel & kelas terkait (abaikan TP yang sudah dihapus Waka Kurikulum)
    if (!(curriculumConfig as any).tpDescriptions) {
      (curriculumConfig as any).tpDescriptions = {};
    }
    items.forEach((item: any) => {
      if (item.subject && (item.tp1Name || item.tp2Name || item.tp3Name || item.tp4Name)) {
        const cleanSub = item.subject.trim().toLowerCase();
        const cleanClass = (item.className || "").trim().toLowerCase();
        const itemGrade = extractGradeDigit(item.className || "");
        const rawSem = item.semester || (schoolIdentity as any).activeSemester || "Ganjil";
        const cleanSem = rawSem.trim().toLowerCase();
        const cleanYear = (item.academicYear || (schoolIdentity as any).activeAcademicYear || "2026/2027").trim().toLowerCase();
        const filterTpName = (val?: string) => {
          const text = String(val || "").trim();
          if (!text) return "";
          if (matchesDeletedTpTombstone({ subject: item.subject, gradeLevel: itemGrade, semester: rawSem, title: text })) {
            return "";
          }
          return text;
        };
        const tpEntry = {
          subject: item.subject,
          className: item.className || "",
          semester: rawSem,
          academicYear: item.academicYear || "2026/2027",
          tp1Name: filterTpName(item.tp1Name),
          tp2Name: filterTpName(item.tp2Name),
          tp3Name: filterTpName(item.tp3Name),
          tp4Name: filterTpName(item.tp4Name),
          updatedAt: new Date().toISOString()
        };
        if (cleanClass) {
          (curriculumConfig as any).tpDescriptions[`${cleanClass}_${cleanSub}_${cleanSem}_${cleanYear}`] = tpEntry;
        }
        (curriculumConfig as any).tpDescriptions[cleanSub] = tpEntry;
      }
    });

    // Simpan langsung ke database MySQL secara instan dan permanen
    let mysqlSaved = false;
    let mysqlError: string | null = null;
    if (results.length > 0) {
      try {
        const batchRes = await directSaveEntitiesBatchToMysql("merdekaAssessments", results);
        mysqlSaved = Boolean(batchRes?.success);
        if (!mysqlSaved && batchRes?.error) {
          mysqlError = batchRes.error;
        }
      } catch (err: any) {
        mysqlError = err?.message || String(err);
        console.warn("[MySQL] Gagal batch save penilaian ke MySQL:", mysqlError);
      }
    }

    try {
      await saveConfigToMysql("curriculumConfig", curriculumConfig);
    } catch (err: any) {
      console.warn("[MySQL] Gagal simpan curriculumConfig ke MySQL:", err?.message || err);
    }

    saveState();
    return res.json({ 
      success: true, 
      count: results.length, 
      mysqlSaved,
      mysqlError,
      merdekaAssessments, 
      newAssessment: results[0] 
    });
  });

  // --- MASTER DATA MATA PELAJARAN (WAKA KURIKULUM) ---
  app.get("/api/curriculum/subjects", async (req, res) => {
    // Selalu sinkronkan dengan database MySQL sebagai Primary Authoritative Engine
    try {
      const mysqlSubjects = await getAllCurriculumSubjectsFromMysql();
      if (Array.isArray(mysqlSubjects) && mysqlSubjects.length > 0) {
        curriculumSubjects.length = 0;
        curriculumSubjects.push(...mysqlSubjects);
      }
    } catch (dbErr: any) {
      console.warn("[Subjects API] Gagal memuat langsung dari MySQL, menggunakan cache memori:", dbErr?.message || dbErr);
    }
    const sorted = [...curriculumSubjects].sort((a, b) => (Number(a.orderNum) || 0) - (Number(b.orderNum) || 0));
    res.json({ success: true, subjects: sorted });
  });

  app.post("/api/curriculum/subjects", async (req, res) => {
    const { code, name, category, kktp, tingkat, orderNum, description } = req.body;
    if (!code || !name) {
      return res.status(400).json({ error: "Kode dan Nama Mata Pelajaran wajib diisi." });
    }

    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim();
    const existing = curriculumSubjects.find(s => s.code.toUpperCase() === cleanCode || s.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) {
      return res.status(400).json({ error: `Mata pelajaran dengan kode "${cleanCode}" atau nama "${cleanName}" sudah terdaftar.` });
    }

    const newSubj: CurriculumSubject = {
      id: req.body.id ? req.body.id.trim() : `mapel-${cleanCode.toLowerCase()}`,
      code: cleanCode,
      name: cleanName,
      category: category ? category.trim() : 'Muatan Nasional',
      kktp: Number(kktp) || 75,
      tingkat: tingkat ? tingkat.trim() : 'Semua Tingkat',
      orderNum: Number(orderNum) || (curriculumSubjects.length + 1),
      description: description ? description.trim() : undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    curriculumSubjects.push(newSubj);
    curriculumSubjects.sort((a, b) => (Number(a.orderNum) || 0) - (Number(b.orderNum) || 0));

    saveState();
    await directSaveEntityToMysql('curriculum_subject', newSubj).catch(err => console.warn('[MySQL Save Subject Error]:', err));

    res.json({ success: true, message: `Mata pelajaran "${newSubj.name}" berhasil ditambahkan ke master data & database MySQL.`, subject: newSubj, subjects: curriculumSubjects });
  });

  app.put("/api/curriculum/subjects/:id", async (req, res) => {
    const { id } = req.params;
    const { code, name, category, kktp, tingkat, orderNum, description } = req.body;
    const idx = curriculumSubjects.findIndex(s => s.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Mata pelajaran tidak ditemukan." });
    }

    const oldName = curriculumSubjects[idx].name;
    const cleanCode = code ? code.trim().toUpperCase() : curriculumSubjects[idx].code;
    const cleanName = name ? name.trim() : curriculumSubjects[idx].name;

    const dup = curriculumSubjects.find(s => s.id !== id && s.code.toUpperCase() === cleanCode);
    if (dup) {
      return res.status(400).json({ error: `Kode "${cleanCode}" sudah digunakan oleh mata pelajaran lain.` });
    }

    curriculumSubjects[idx] = {
      ...curriculumSubjects[idx],
      code: cleanCode,
      name: cleanName,
      category: category !== undefined ? category.trim() : curriculumSubjects[idx].category,
      kktp: kktp !== undefined ? Number(kktp) : curriculumSubjects[idx].kktp,
      tingkat: tingkat !== undefined ? tingkat.trim() : curriculumSubjects[idx].tingkat,
      orderNum: orderNum !== undefined ? Number(orderNum) : curriculumSubjects[idx].orderNum,
      description: description !== undefined ? description.trim() : curriculumSubjects[idx].description,
      updatedAt: new Date().toISOString()
    };

    curriculumSubjects.sort((a, b) => (Number(a.orderNum) || 0) - (Number(b.orderNum) || 0));

    // Cascade update ke guru mapel & jadwal mengajar yang terhubung
    if (cleanName !== oldName) {
      subjectTeachers.forEach(t => {
        if (t.subjectId === id || t.subject.toLowerCase() === oldName.toLowerCase()) {
          t.subject = cleanName;
          t.subjectId = id;
          directSaveEntityToMysql('subject_teacher', t).catch(() => {});
        }
      });
      classSchedules.forEach(sch => {
        if (sch.subjectId === id || sch.subject.toLowerCase() === oldName.toLowerCase()) {
          sch.subject = cleanName;
          sch.subjectId = id;
          directSaveEntityToMysql('schedule', sch).catch(() => {});
        }
      });
    }

    saveState();
    await directSaveEntityToMysql('curriculum_subject', curriculumSubjects[idx]).catch(err => console.warn('[MySQL Update Subject Error]:', err));

    res.json({ success: true, message: `Mata pelajaran "${cleanName}" berhasil diperbarui di MySQL.`, subject: curriculumSubjects[idx], subjects: curriculumSubjects });
  });

  app.delete("/api/curriculum/subjects/:id", async (req, res) => {
    const { id } = req.params;
    const targetId = id.trim();
    const idx = curriculumSubjects.findIndex(s => s.id === targetId || s.code.toUpperCase() === targetId.toUpperCase());
    
    let removedName = targetId;
    let removedCode = '';
    let finalId = targetId;

    if (idx !== -1) {
      const removed = curriculumSubjects[idx];
      removedName = removed.name;
      removedCode = removed.code;
      finalId = removed.id;
      curriculumSubjects.splice(idx, 1);
    }

    // Hapus permanen dari database MySQL Hostinger
    try {
      const pool = getSharedPool();
      const conn = await pool.getConnection();
      try {
        const aliasIds = [
          finalId,
          finalId === 'mapel-seni' ? 'mapel-sbk' : (finalId === 'mapel-sbk' ? 'mapel-seni' : finalId),
          finalId === 'mapel-infor' ? 'mapel-inf' : (finalId === 'mapel-inf' ? 'mapel-infor' : finalId),
          finalId === 'mapel-bjawa' ? 'mapel-mulok' : finalId
        ];
        await conn.query(
          "DELETE FROM `curriculum_subjects` WHERE `id` IN (?) OR `code` = ? OR LOWER(`name`) = LOWER(?)",
          [aliasIds, removedCode || finalId, removedName]
        );
        console.log(`[MySQL Delete Subject] Berhasil menghapus permanen mapel "${removedName}" (${finalId}) dari MySQL.`);
      } finally {
        conn.release();
      }
    } catch (mysqlErr: any) {
      console.warn('[MySQL Delete Subject Error]:', mysqlErr?.message || mysqlErr);
    }

    // Bersihkan juga dari array memori jika ada entri dengan id / nama / kode yang sama
    const remaining = curriculumSubjects.filter(s => 
      s.id !== finalId && 
      s.name.toLowerCase() !== removedName.toLowerCase() && 
      (!removedCode || s.code.toUpperCase() !== removedCode.toUpperCase())
    );
    curriculumSubjects.length = 0;
    curriculumSubjects.push(...remaining);

    // Tulis segera snapshot lokal darurat tanpa delay
    saveState(true);
    executeSafeLocalSave(() => getFullSnapshotForMysql());

    res.json({ 
      success: true, 
      message: `Mata pelajaran "${removedName}" berhasil dihapus permanen dari sistem & database MySQL.`, 
      removed: { id: finalId, name: removedName, code: removedCode }, 
      subjects: curriculumSubjects 
    });
  });

  app.post("/api/curriculum/subjects/reset-defaults", async (req, res) => {
    curriculumSubjects.length = 0;
    curriculumSubjects.push(...DEFAULT_CURRICULUM_SUBJECTS);
    saveState();

    try {
      const pool = getSharedPool();
      const conn = await pool.getConnection();
      try {
        await conn.query("DELETE FROM `curriculum_subjects`");
        for (const s of DEFAULT_CURRICULUM_SUBJECTS) {
          await conn.query(
            "INSERT INTO `curriculum_subjects` (`id`, `code`, `name`, `category`, `kktp`, `tingkat`, `order_num`, `created_at`, `updated_at`) VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())",
            [s.id, s.code, s.name, s.category, s.kktp, s.tingkat, s.orderNum]
          );
        }
        await conn.query(
          "INSERT INTO `app_configs` (`config_key`, `config_value`, `updated_at`) VALUES ('curriculum_subjects_seeded', 'true', NOW()) ON DUPLICATE KEY UPDATE `updated_at`=NOW()"
        );
      } finally {
        conn.release();
      }
    } catch (err: any) {
      console.warn('[MySQL Reset Subjects Error]:', err?.message || err);
    }

    res.json({ success: true, message: "Master data mata pelajaran berhasil direset ke standar Kurikulum Merdeka di database MySQL.", subjects: curriculumSubjects });
  });

  // --- KONTROL RILIS RAPOR KURIKULUM MERDEKA KE AKUN SISWA (PERSISTEN MYSQL) ---
  app.get("/api/curriculum/report-status", async (req, res) => {
    try {
      const mysqlCfg = await getConfigFromMysql("reportReleaseConfig");
      if (mysqlCfg && typeof mysqlCfg === 'object') {
        const needsUpgrade = applyAuthoritativeReportReleaseConfig(mysqlCfg);
        if (needsUpgrade) {
          await saveConfigToMysql("reportReleaseConfig", reportReleaseConfig);
        }
      } else {
        // Jika belum ada di MySQL, simpan konfigurasi rilis permanen saat ini ke MySQL
        reportReleaseConfig.explicitlyConfigured = true;
        await saveConfigToMysql("reportReleaseConfig", reportReleaseConfig);
      }
    } catch (err: any) {
      console.warn("[MySQL Report Status Fetch Warning]:", err?.message || err);
    }

    res.json({
      success: true,
      config: reportReleaseConfig
    });
  });

  app.post("/api/curriculum/report-release", async (req, res) => {
    const { type, released, releasedBy, classes, semester, academicYear } = req.body;
    const now = new Date().toISOString();

    // Muat state terbaru dari MySQL terlebih dahulu agar perubahan 1 jenis rapor tidak mereset jenis rapor lainnya
    try {
      const existingMysqlCfg = await getConfigFromMysql("reportReleaseConfig");
      if (existingMysqlCfg && typeof existingMysqlCfg === 'object') {
        applyAuthoritativeReportReleaseConfig(existingMysqlCfg);
      }
    } catch (_) {}
    
    if (type === 'midterm') {
      reportReleaseConfig.midtermReleased = Boolean(released);
      reportReleaseConfig.midtermReleasedAt = released ? now : undefined;
      reportReleaseConfig.midtermReleasedBy = released ? (releasedBy || 'Waka Kurikulum') : undefined;
      if (Array.isArray(classes)) {
        reportReleaseConfig.midtermClasses = classes;
      }
    } else if (type === 'final') {
      reportReleaseConfig.finalReleased = Boolean(released);
      reportReleaseConfig.finalReleasedAt = released ? now : undefined;
      reportReleaseConfig.finalReleasedBy = released ? (releasedBy || 'Waka Kurikulum') : undefined;
      if (Array.isArray(classes)) {
        reportReleaseConfig.finalClasses = classes;
      }
    }

    if (semester) reportReleaseConfig.activeSemester = semester;
    if (academicYear) reportReleaseConfig.activeAcademicYear = academicYear;
    reportReleaseConfig.explicitlyConfigured = true;
    reportReleaseConfig.updatedAt = now;

    // 1. Simpan langsung seketika ke database MySQL tabel app_configs secara permanen
    let mysqlSaved = false;
    try {
      mysqlSaved = await saveConfigToMysql("reportReleaseConfig", reportReleaseConfig);
      console.log(`[MySQL Report Release] Status rilis rapor (${type}: ${released ? 'RILIS' : 'KUNCI'}) berhasil disimpan permanen ke MySQL app_configs.`);
    } catch (err: any) {
      console.warn("[MySQL Report Release Warning]: Gagal menyimpan langsung ke MySQL:", err?.message || err);
    }

    // 2. Simpan juga ke local backup cache
    saveState();

    res.json({
      success: true,
      message: `Status rilis ${type === 'midterm' ? 'Rapor Tengah Semester' : 'Rapor Akhir Semester'} berhasil ${released ? 'DIRILIS secara permanen ke Akun Siswa & disimpan di MySQL' : 'DITARIK / DISEMBUNYIKAN dari Akun Siswa & disimpan di MySQL'}.`,
      mysqlSaved,
      config: reportReleaseConfig
    });
  });

  // --- EKSTRAKURIKULER (MURNI DISIMPAN LANGSUNG DI TABEL MYSQL TANPA PENYIMPANAN LOKAL) ---
  app.get("/api/curriculum/extracurricular", async (req, res) => {
    try {
      const semester = req.query.semester ? String(req.query.semester) : undefined;
      const academicYear = req.query.academicYear ? String(req.query.academicYear) : undefined;
      const [master, grades] = await Promise.all([
        getAllExtracurricularMasterFromMysql(),
        getExtracurricularGradesFromMysql(semester, academicYear)
      ]);
      res.json({
        success: true,
        master,
        grades
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: "Gagal mengambil data ekstrakurikuler dari MySQL: " + (err?.message || String(err))
      });
    }
  });

  app.post("/api/curriculum/extracurricular/master", async (req, res) => {
    try {
      const { id_ekstra, nama_ekstra, old_id_ekstra } = req.body || {};
      const result = await saveExtracurricularMasterItemToMysql(id_ekstra, nama_ekstra, old_id_ekstra);
      if (!result.success) {
        return res.status(400).json({ error: result.message });
      }
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: "Gagal menyimpan ekstrakurikuler ke MySQL: " + (err?.message || String(err)) });
    }
  });

  app.delete("/api/curriculum/extracurricular/master/:id", async (req, res) => {
    try {
      const id = decodeURIComponent(req.params.id || "");
      const result = await deleteExtracurricularMasterFromMysql(id);
      if (!result.success) {
        return res.status(400).json({ error: result.message });
      }
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: "Gagal menghapus ekstrakurikuler dari MySQL: " + (err?.message || String(err)) });
    }
  });

  app.post("/api/curriculum/extracurricular/grades", async (req, res) => {
    try {
      const { entries, semester, academicYear } = req.body || {};
      if (!Array.isArray(entries)) {
        return res.status(400).json({ error: "Format entries tidak valid." });
      }
      const saveRes = await saveExtracurricularGradesBatchToMysql(entries);
      if (!saveRes.success) {
        return res.status(500).json({ error: saveRes.message });
      }
      const [master, grades] = await Promise.all([
        getAllExtracurricularMasterFromMysql(),
        getExtracurricularGradesFromMysql(semester, academicYear)
      ]);
      res.json({
        success: true,
        message: saveRes.message,
        savedCount: saveRes.savedCount,
        master,
        grades
      });
    } catch (err: any) {
      res.status(500).json({ error: "Gagal menyimpan nilai ekstrakurikuler ke MySQL: " + (err?.message || String(err)) });
    }
  });

  // --- DATA RAPOR SEMESTER (MURNI DISIMPAN DI MYSQL TANPA LOCALSTORAGE) ---
  app.get("/api/curriculum/rapor-data", async (req, res) => {
    try {
      const [mysqlRapor, mysqlEkstraMaster, mysqlEkstraGrades] = await Promise.all([
        getConfigFromMysql("raporSemesterData"),
        getAllExtracurricularMasterFromMysql(),
        getExtracurricularGradesFromMysql()
      ]);

      const responseData: RaporSemesterDataConfig = {
        settings: { ...raporSemesterData.settings },
        extracurricularMaster: mysqlEkstraMaster,
        studentRecords: {}
      };

      if (mysqlRapor && typeof mysqlRapor === "object") {
        if (mysqlRapor.settings && typeof mysqlRapor.settings === "object") {
          responseData.settings = {
            ...responseData.settings,
            ...mysqlRapor.settings
          };
        }
        if (mysqlRapor.studentRecords && typeof mysqlRapor.studentRecords === "object") {
          responseData.studentRecords = {
            ...mysqlRapor.studentRecords
          };
        }
      }

      // Kelompokkan nilai ekstrakurikuler murni dari tabel MySQL extracurricular_grades (maksimal 3 per siswa)
      const groupedByScopedKey = new Map<string, { studentId: string; nis: string; semester: string; academicYear: string; items: any[] }>();
      for (const g of mysqlEkstraGrades) {
        const stObj = students.find(s => s.id === g.student_id || String(s.nis).trim() === String(g.nis).trim());
        const resolvedStudentId = stObj ? stObj.id : g.student_id;
        const resolvedNis = stObj ? String(stObj.nis) : g.nis;
        const scopedKey = `${resolvedStudentId}_${g.semester}_${g.academic_year}`;
        if (!groupedByScopedKey.has(scopedKey)) {
          groupedByScopedKey.set(scopedKey, {
            studentId: resolvedStudentId,
            nis: resolvedNis,
            semester: g.semester,
            academicYear: g.academic_year,
            items: []
          });
        }
        const bucket = groupedByScopedKey.get(scopedKey)!;
        if (bucket.items.length < 3) {
          bucket.items.push({
            no: bucket.items.length + 1,
            id_ekstra: g.id_ekstra,
            name: g.nama_ekstra,
            predicate: g.predikat,
            description: g.keterangan
          });
        }
      }

      // Pertama kosongkan extracurriculars dari cache lama agar 100% otoritatif dari tabel MySQL extracurricular_grades
      Object.keys(responseData.studentRecords).forEach(k => {
        if (responseData.studentRecords[k]) {
          responseData.studentRecords[k] = {
            ...responseData.studentRecords[k],
            extracurriculars: []
          };
        }
      });

      for (const [scopedKey, bucket] of groupedByScopedKey.entries()) {
        const existingScoped = responseData.studentRecords[scopedKey] || {
          studentId: bucket.studentId,
          nis: bucket.nis,
          semester: bucket.semester,
          academicYear: bucket.academicYear
        };
        responseData.studentRecords[scopedKey] = {
          ...existingScoped,
          extracurriculars: bucket.items
        };

        const existingBase = responseData.studentRecords[bucket.studentId] || {
          studentId: bucket.studentId,
          nis: bucket.nis,
          semester: bucket.semester,
          academicYear: bucket.academicYear
        };
        responseData.studentRecords[bucket.studentId] = {
          ...existingBase,
          extracurriculars: bucket.items
        };
      }

      res.json({
        success: true,
        data: responseData
      });
    } catch (err: any) {
      console.warn("[MySQL Rapor Data Fetch Warning]:", err?.message || err);
      res.status(500).json({
        success: false,
        error: "Gagal mengambil data rapor dari MySQL: " + (err?.message || String(err))
      });
    }
  });

  app.post("/api/curriculum/rapor-data", async (req, res) => {
    try {
      const mysqlRapor = (await getConfigFromMysql("raporSemesterData")) || {
        settings: { ...raporSemesterData.settings },
        studentRecords: {}
      };

      const nextConfig: RaporSemesterDataConfig = {
        settings: {
          ...raporSemesterData.settings,
          ...(mysqlRapor.settings || {})
        },
        studentRecords: {
          ...(mysqlRapor.studentRecords || {})
        }
      };

      const { settings, extracurricularMaster, studentKey, studentRecord, studentRecords } = req.body || {};

      if (settings && typeof settings === "object") {
        nextConfig.settings = {
          ...nextConfig.settings,
          ...settings
        };
      }

      if (Array.isArray(extracurricularMaster)) {
        await replaceExtracurricularMasterListInMysql(extracurricularMaster);
      }

      const ekstraBatchEntries: Array<{
        student_id: string;
        nis: string;
        student_name: string;
        class_name?: string;
        semester: string;
        academic_year: string;
        items: Array<{ id_ekstra: string; nama_ekstra: string; predikat: string; keterangan: string }>;
      }> = [];

      const collectEkstraFromRecord = (key: string, rec: any) => {
        if (!rec || !Array.isArray(rec.extracurriculars)) return;
        const stObj = students.find(
          s => s.id === rec.studentId || s.id === key || (rec.nis && String(s.nis).trim() === String(rec.nis).trim())
        );
        const studentId = stObj ? stObj.id : String(rec.studentId || key.split("_")[0] || "").trim();
        const nis = stObj ? String(stObj.nis) : String(rec.nis || studentId).trim();
        const studentName = stObj ? stObj.name : String(rec.studentName || nis);
        const className = stObj ? stObj.class : undefined;
        const parts = key.split("_");
        const semester = String(rec.semester || (parts.length >= 3 ? parts[1] : reportReleaseConfig.activeSemester) || "Ganjil");
        const academicYear = String(rec.academicYear || (parts.length >= 3 ? parts.slice(2).join("_") : reportReleaseConfig.activeAcademicYear) || "2026/2027");

        ekstraBatchEntries.push({
          student_id: studentId,
          nis,
          student_name: studentName,
          class_name: className,
          semester,
          academic_year: academicYear,
          items: rec.extracurriculars
            .filter((it: any) => it && ((it.id_ekstra && String(it.id_ekstra).trim()) || (it.name && String(it.name).trim() && String(it.name).trim() !== "-")))
            .slice(0, 3)
            .map((it: any) => ({
              id_ekstra: String(it.id_ekstra || it.name || "").trim(),
              nama_ekstra: String(it.name || it.id_ekstra || "").trim(),
              predikat: String(it.predicate || "A").trim().toUpperCase(),
              keterangan: String(it.description || "").trim()
            }))
        });
      };

      if (studentKey && studentRecord && typeof studentRecord === "object") {
        collectEkstraFromRecord(studentKey, studentRecord);
        const { extracurriculars: _omitEks, ...restRecord } = studentRecord;
        const existing = nextConfig.studentRecords[studentKey] || { studentId: studentRecord.studentId || studentKey };
        nextConfig.studentRecords[studentKey] = {
          ...existing,
          ...restRecord,
          updatedAt: new Date().toISOString()
        };
        if (studentRecord.studentId) {
          const baseExisting = nextConfig.studentRecords[studentRecord.studentId] || { studentId: studentRecord.studentId };
          nextConfig.studentRecords[studentRecord.studentId] = {
            ...baseExisting,
            ...restRecord,
            updatedAt: new Date().toISOString()
          };
        }
      }

      if (studentRecords && typeof studentRecords === "object") {
        const seenStudents = new Set<string>();
        Object.entries(studentRecords).forEach(([k, val]: [string, any]) => {
          if (val && typeof val === "object") {
            const stIdKey = `${val.studentId || k.split("_")[0]}_${val.semester || ""}_${val.academicYear || ""}`;
            if (Array.isArray(val.extracurriculars) && !seenStudents.has(stIdKey)) {
              seenStudents.add(stIdKey);
              collectEkstraFromRecord(k, val);
            }
            const { extracurriculars: _omitEks, ...restVal } = val;
            const existing = nextConfig.studentRecords[k] || { studentId: val.studentId || k };
            nextConfig.studentRecords[k] = {
              ...existing,
              ...restVal,
              updatedAt: new Date().toISOString()
            };
          }
        });
      }

      if (ekstraBatchEntries.length > 0) {
        await saveExtracurricularGradesBatchToMysql(ekstraBatchEntries);
      }

      const mysqlSaved = await saveConfigToMysql("raporSemesterData", nextConfig);
      const [latestMaster, latestGrades] = await Promise.all([
        getAllExtracurricularMasterFromMysql(),
        getExtracurricularGradesFromMysql()
      ]);

      // Gabungkan kembali nilai ekstrakurikuler dari tabel MySQL untuk respons ke klien
      const responseConfig: RaporSemesterDataConfig = {
        settings: nextConfig.settings,
        extracurricularMaster: latestMaster,
        studentRecords: { ...nextConfig.studentRecords }
      };

      const groupedByScopedKey = new Map<string, { studentId: string; nis: string; semester: string; academicYear: string; items: any[] }>();
      for (const g of latestGrades) {
        const stObj = students.find(s => s.id === g.student_id || String(s.nis).trim() === String(g.nis).trim());
        const resolvedStudentId = stObj ? stObj.id : g.student_id;
        const resolvedNis = stObj ? String(stObj.nis) : g.nis;
        const scopedKey = `${resolvedStudentId}_${g.semester}_${g.academic_year}`;
        if (!groupedByScopedKey.has(scopedKey)) {
          groupedByScopedKey.set(scopedKey, {
            studentId: resolvedStudentId,
            nis: resolvedNis,
            semester: g.semester,
            academicYear: g.academic_year,
            items: []
          });
        }
        const bucket = groupedByScopedKey.get(scopedKey)!;
        if (bucket.items.length < 3) {
          bucket.items.push({
            no: bucket.items.length + 1,
            id_ekstra: g.id_ekstra,
            name: g.nama_ekstra,
            predicate: g.predikat,
            description: g.keterangan
          });
        }
      }

      for (const [scopedKey, bucket] of groupedByScopedKey.entries()) {
        responseConfig.studentRecords[scopedKey] = {
          ...(responseConfig.studentRecords[scopedKey] || { studentId: bucket.studentId, nis: bucket.nis }),
          extracurriculars: bucket.items
        };
        responseConfig.studentRecords[bucket.studentId] = {
          ...(responseConfig.studentRecords[bucket.studentId] || { studentId: bucket.studentId, nis: bucket.nis }),
          extracurriculars: bucket.items
        };
      }

      res.json({
        success: true,
        mysqlSaved,
        message: "Data rapor & ekstrakurikuler berhasil disimpan langsung ke database MySQL.",
        data: responseConfig
      });
    } catch (err: any) {
      console.error("[MySQL Rapor Data Save Error]:", err?.message || err);
      res.status(500).json({ error: "Gagal menyimpan data rapor ke MySQL: " + (err?.message || String(err)) });
    }
  });

  // --- TUJUAN PEMBELAJARAN (TP) PER TINGKAT (WAKA KURIKULUM, GURU MAPEL & WALI KELAS) ---
  app.get(["/api/curriculum/tp-levels", "/api/tp-descriptions"], (req, res) => {
    const { gradeLevel, subject, semester, academicYear, className } = req.query;
    let list = [...curriculumTpDescriptions]
      .filter(tp => tp && typeof tp === 'object')
      .map(tp => {
        let resolvedSubject = String(tp.subject || '').trim();
        if (!resolvedSubject && tp.id) {
          const m = String(tp.id).match(/^tpl-\d+-(.+?)-(ganjil|genap)-/i);
          if (m && m[1]) {
            resolvedSubject = m[1].replace(/_/g, ' ').trim();
          }
        }
        return {
          ...tp,
          subject: resolvedSubject
        };
      });

    let targetGrade = gradeLevel ? String(gradeLevel).trim() : '';
    if (!targetGrade && className) {
      const m = String(className).match(/\d+/);
      if (m) targetGrade = m[0];
    }

    if (targetGrade) {
      list = list.filter(tp => String(tp.gradeLevel || '').trim() === targetGrade);
    }
    if (subject) {
      const s = String(subject).trim().toLowerCase();
      list = list.filter(tp => String(tp.subject || '').trim().toLowerCase() === s);
    }
    if (semester) {
      const sem = String(semester).trim().toLowerCase();
      list = list.filter(tp => String(tp.semester || '').trim().toLowerCase() === sem);
    }
    if (academicYear) {
      const y = String(academicYear).trim().toLowerCase();
      list = list.filter(tp => String(tp.academicYear || '').trim().toLowerCase() === y);
    }

    // Build authoritative descMap from curriculumTpDescriptions so deleted TPs never resurrect from stale curriculumConfig.tpDescriptions
    const descMap: Record<string, any> = {};
    const sortedDescs = [...curriculumTpDescriptions].sort((a, b) =>
      String(a.updatedAt || '').localeCompare(String(b.updatedAt || ''))
    );
    sortedDescs.forEach(tp => {
      if (!tp) return;
      const subName = extractDescSubjectName(tp);
      if (!subName) return;
      tp.isLocked = false;
      const subKey = subName.trim().toLowerCase();
      const grade = extractGradeDigit(tp.gradeLevel || '7');
      const semKey = String(tp.semester || "ganjil").trim().toLowerCase();
      const yearKey = String(tp.academicYear || "2026/2027").trim().toLowerCase();
      const cleanEntry = { ...tp, subject: subName, isLocked: false };
      descMap[`tingkat_${grade}_${subKey}_${semKey}_${yearKey}`] = cleanEntry;
      descMap[`tingkat_${grade}_${subKey}`] = cleanEntry;
      descMap[subKey] = cleanEntry;
    });

    const sanitizedList = list.map(tp => ({ ...tp, isLocked: false }));
    res.json({ success: true, tpDescriptions: sanitizedList, descriptions: descMap });
  });

  app.post(["/api/curriculum/tp-levels", "/api/tp-descriptions"], async (req, res) => {
    const {
      gradeLevel: rawGrade,
      className,
      subject,
      subjectId,
      semester,
      academicYear,
      tp1Name,
      tp2Name,
      tp3Name,
      tp4Name,
      isLocked,
      filledBy,
      filledByRole,
      editedBy,
      editedByRole
    } = req.body;

    if (!subject) {
      return res.status(400).json({ error: "Nama mata pelajaran wajib disertakan." });
    }

    // Ekstrak tingkat kelas (misal "7-A" -> "7", "8" -> "8")
    let gradeLevel = "7";
    if (rawGrade) {
      const m = String(rawGrade).match(/\d+/);
      if (m) gradeLevel = m[0];
      else gradeLevel = String(rawGrade).trim();
    } else if (className) {
      const m = String(className).match(/\d+/);
      if (m) gradeLevel = m[0];
    }

    const cleanSubject = subject.trim();
    const cleanSem = semester || (schoolIdentity as any).activeSemester || "Ganjil";
    const cleanYear = academicYear || (schoolIdentity as any).activeAcademicYear || "2026/2027";
    const recordId = `tpl-${gradeLevel}-${cleanSubject.toLowerCase().replace(/[^a-z0-9]/g, '_')}-${cleanSem.toLowerCase()}-${cleanYear.replace(/[^a-z0-9]/g, '_')}`;

    let existingIdx = curriculumTpDescriptions.findIndex(tp =>
      String(tp.gradeLevel).trim() === gradeLevel &&
      tp.subject.trim().toLowerCase() === cleanSubject.toLowerCase() &&
      tp.semester.trim().toLowerCase() === cleanSem.toLowerCase() &&
      tp.academicYear.trim().toLowerCase() === cleanYear.toLowerCase()
    );

    const nowIso = new Date().toISOString();
    const existingRecord = existingIdx > -1 ? curriculumTpDescriptions[existingIdx] : undefined;
    const resolvedFilledBy = existingRecord?.filledBy || filledBy || "Guru Mata Pelajaran";
    const resolvedFilledAt = existingRecord?.filledAt || nowIso;

    // Catat siapa yang mengedit (jika ini pembaruan/edit dari guru lain atau sama)
    const effectiveEditor = editedBy || filledBy || (existingRecord ? existingRecord.editedBy : undefined);
    const effectiveEditorRole = editedByRole || filledByRole || (existingRecord ? existingRecord.editedByRole : undefined);
    const effectiveEditedAt = (existingRecord && (editedBy || (filledBy && filledBy !== existingRecord.filledBy))) ? nowIso : (existingRecord?.editedAt || (editedBy ? nowIso : undefined));

    const updatedHistory = existingRecord?.editHistory ? [...existingRecord.editHistory] : [];
    if (editedBy || (filledBy && existingRecord && filledBy !== existingRecord.filledBy)) {
      const editorName = editedBy || filledBy || "Guru Serumpun";
      updatedHistory.unshift({
        editorName,
        editorRole: effectiveEditorRole || "Guru Mata Pelajaran",
        action: 'edit',
        timestamp: nowIso,
        note: `Menyimpan perubahan uraian TP (${cleanSubject} Tk. ${gradeLevel})`
      });
      if (updatedHistory.length > 20) updatedHistory.length = 20;
    }

    const tpRecord: CurriculumTpDescription = {
      id: recordId,
      gradeLevel,
      subject: cleanSubject,
      subjectId: subjectId || undefined,
      semester: cleanSem,
      academicYear: cleanYear,
      tp1Name: tp1Name !== undefined ? tp1Name : (existingRecord?.tp1Name ?? ''),
      tp2Name: tp2Name !== undefined ? tp2Name : (existingRecord?.tp2Name ?? ''),
      tp3Name: tp3Name !== undefined ? tp3Name : (existingRecord?.tp3Name ?? ''),
      tp4Name: tp4Name !== undefined ? tp4Name : (existingRecord?.tp4Name ?? ''),
      isLocked: false,
      filledBy: resolvedFilledBy,
      filledByRole: filledByRole || (existingRecord?.filledByRole) || "Guru Mata Pelajaran",
      filledAt: resolvedFilledAt,
      editedBy: effectiveEditor,
      editedByRole: effectiveEditorRole,
      editedAt: effectiveEditedAt,
      editHistory: updatedHistory,
      updatedAt: nowIso
    };

    if (existingIdx > -1) {
      curriculumTpDescriptions[existingIdx] = tpRecord;
    } else {
      curriculumTpDescriptions.push(tpRecord);
    }

    // OTOMATIS HUBUNGKAN KE SELURUH KELAS DALAM 1 TINGKAT:
    let affectedAssessmentsCount = 0;
    const affectedAssessments: MerdekaAssessment[] = [];
    merdekaAssessments.forEach(a => {
      const aSub = (a.subject || '').trim().toLowerCase();
      const sSub = cleanSubject.toLowerCase();
      if (aSub !== sSub) return;

      const aClass = (a.className || '').trim();
      const classMatch = aClass.startsWith(gradeLevel) || aClass.includes(gradeLevel);
      const semMatch = !a.semester || a.semester.toLowerCase() === cleanSem.toLowerCase();
      const yearMatch = !a.academicYear || a.academicYear.toLowerCase() === cleanYear.toLowerCase();

      if (classMatch && semMatch && yearMatch) {
        if (tp1Name !== undefined) a.tp1Name = tp1Name;
        if (tp2Name !== undefined) a.tp2Name = tp2Name;
        if (tp3Name !== undefined) a.tp3Name = tp3Name;
        if (tp4Name !== undefined) a.tp4Name = tp4Name;
        a.updatedAt = nowIso;
        affectedAssessments.push(a);
        affectedAssessmentsCount++;
      }
    });

    if (affectedAssessments.length > 0) {
      directSaveEntitiesBatchToMysql("merdekaAssessments", affectedAssessments).catch(err => {
        console.warn("[MySQL] Batch sync assessment TP error:", err);
      });
    }

    directSaveEntityToMysql("curriculum_tp", tpRecord).catch(err => {
      console.warn("[MySQL] Save curriculum_tp error:", err);
    });

    // Sinkronisasi aman ke Bank TP Bersama (sharedLearningObjectives) & MySQL:
    // JANGAN PERNAH menimpa ID/Kode TP yang sudah diedit Waka Kurikulum dan JANGAN menghidupkan kembali TP yang sudah dihapus!
    const generatedCandidates = generateSeedSharedTps(curriculumSubjects, [tpRecord]);
    const syncedSharedTps: SharedLearningObjective[] = [];
    generatedCandidates.forEach(nst => {
      // Abaikan jika TP ini sudah dihapus oleh Waka Kurikulum
      if (matchesDeletedTpTombstone(nst)) return;

      const nstScope = getTpScopeKey(nst.subjectId, nst.subjectName, nst.gradeLevel, nst.semester);
      const nstNormTitle = normalizeTpText(nst.title);
      const replacedRec = findReplacedCodeRecord(nst);

      let existIdx = sharedLearningObjectives.findIndex(item => item.id === nst.id);
      if (existIdx === -1 && replacedRec) {
        existIdx = sharedLearningObjectives.findIndex(item => item.id === replacedRec.targetId);
      }
      if (existIdx === -1) {
        existIdx = sharedLearningObjectives.findIndex(item =>
          getTpScopeKey(item.subjectId, item.subjectName, item.gradeLevel, item.semester) === nstScope &&
          (Number(item.tpNumber) === Number(nst.tpNumber) ||
            (nstNormTitle.length >= 5 && normalizeTpText(item.title) === nstNormTitle))
        );
      }

      if (existIdx > -1) {
        // Pertahankan ID, code, dan tpNumber asli hasil edit Waka Kurikulum — hanya perbarui rumusan judul!
        sharedLearningObjectives[existIdx] = {
          ...sharedLearningObjectives[existIdx],
          title: nst.title,
          updatedAt: nowIso
        };
        syncedSharedTps.push(sharedLearningObjectives[existIdx]);
      } else if (!replacedRec) {
        sharedLearningObjectives.push(nst);
        syncedSharedTps.push(nst);
      }
    });

    if (syncedSharedTps.length > 0) {
      directSaveEntitiesBatchToMysql("shared_learning_objectives", syncedSharedTps).catch(err => {
        console.warn("[MySQL] Batch sync shared_learning_objectives error:", err);
      });
    }

    rebuildLegacyTpDescriptionsMap();

    saveConfigToMysql("curriculumConfig", curriculumConfig).catch(() => {});
    saveState();

    res.json({
      success: true,
      message: `Judul TP tingkat ${gradeLevel} (${cleanSubject}) berhasil dikunci dan terhubung otomatis ke seluruh kelas tingkat ${gradeLevel}!`,
      tpRecord,
      tpData: tpRecord,
      affectedAssessmentsCount
    });
  });

  app.post("/api/curriculum/tp-levels/unlock", async (req, res) => {
    const { id, gradeLevel, subject, semester, academicYear, className, unlockedBy, unlockedByRole } = req.body;
    let target = curriculumTpDescriptions.find(tp => tp.id === id);

    let targetGrade = gradeLevel ? String(gradeLevel).trim() : '';
    if (!targetGrade && className) {
      const m = String(className).match(/\d+/);
      if (m) targetGrade = m[0];
    }

    if (!target && targetGrade && subject) {
      const s = String(subject).trim().toLowerCase();
      target = curriculumTpDescriptions.find(tp =>
        String(tp.gradeLevel).trim() === targetGrade &&
        tp.subject.trim().toLowerCase() === s
      );
    }

    if (!target) {
      return res.status(404).json({ error: "Data TP tingkat tidak ditemukan untuk dibuka kuncinya." });
    }

    const nowIso = new Date().toISOString();
    target.isLocked = false;
    target.updatedAt = nowIso;

    // Catat nama guru yang membuka kunci/mengedit
    if (unlockedBy) {
      target.editedBy = unlockedBy;
      target.editedByRole = unlockedByRole || "Guru Mata Pelajaran";
      target.editedAt = nowIso;
      
      if (!target.editHistory) target.editHistory = [];
      target.editHistory.unshift({
        editorName: unlockedBy,
        editorRole: unlockedByRole || "Guru Mata Pelajaran",
        action: 'unlock',
        timestamp: nowIso,
        note: `Membuka kunci TP untuk penyesuaian materi (${target.subject} Tk. ${target.gradeLevel})`
      });
      if (target.editHistory.length > 20) target.editHistory.length = 20;
    }

    saveState();
    directSaveEntityToMysql("curriculum_tp", target).catch(err => console.warn("[MySQL Unlock TP Error]:", err));

    res.json({
      success: true,
      message: `Kunci Judul TP tingkat ${target.gradeLevel} (${target.subject}) telah dibuka oleh ${unlockedBy || 'Guru Serumpun'}. Semua guru serumpun dapat mengedit judul TP sekarang.`,
      tpRecord: target
    });
  });

  // =========================================================================
  // --- BANK TP BERSAMA (KURIKULUM MERDEKA - WAKA KURIKULUM & GURU SERUMPUN) ---
  // =========================================================================

  // 1. GET: Ambil daftar Bank TP Bersama dengan filter & search
  app.get("/api/curriculum/shared-tps", (req, res) => {
    const { subjectId, subject, gradeLevel, className, semester, academicYear, status, search } = req.query;
    let list = [...sharedLearningObjectives];

    // Ekstrak tingkat kelas jika parameter className diberikan (contoh: "7-A" -> "7")
    let targetGrade = gradeLevel ? String(gradeLevel).trim() : '';
    if (!targetGrade && className) {
      const m = String(className).match(/\d+/);
      if (m) targetGrade = m[0];
    }

    if (targetGrade && targetGrade !== 'all' && targetGrade !== 'Semua') {
      list = list.filter(tp => String(tp.gradeLevel).trim() === targetGrade);
    }

    if (subjectId && subjectId !== 'all') {
      list = list.filter(tp => tp.subjectId.toLowerCase() === String(subjectId).toLowerCase());
    } else if (subject && subject !== 'all' && subject !== 'Semua') {
      const s = String(subject).trim().toLowerCase();
      list = list.filter(tp => 
        tp.subjectName.toLowerCase().includes(s) || 
        s.includes(tp.subjectName.toLowerCase()) ||
        tp.subjectId.toLowerCase() === s
      );
    }

    if (semester && semester !== 'all' && semester !== 'Semua') {
      const sem = String(semester).trim().toLowerCase();
      list = list.filter(tp => tp.semester.toLowerCase() === sem);
    }

    if (academicYear && academicYear !== 'all') {
      const yr = String(academicYear).trim().toLowerCase();
      list = list.filter(tp => tp.academicYear.toLowerCase() === yr);
    }

    if (status && status !== 'all') {
      const st = String(status).trim().toLowerCase();
      list = list.filter(tp => tp.status.toLowerCase() === st);
    }

    if (search) {
      const q = String(search).trim().toLowerCase();
      list = list.filter(tp =>
        tp.code.toLowerCase().includes(q) ||
        tp.title.toLowerCase().includes(q) ||
        tp.subjectName.toLowerCase().includes(q) ||
        (tp.creatorName && tp.creatorName.toLowerCase().includes(q))
      );
    }

    // Urutkan berdasarkan Mapel, Jenjang, dan Nomor TP
    list.sort((a, b) => {
      if (a.subjectName !== b.subjectName) return a.subjectName.localeCompare(b.subjectName);
      if (a.gradeLevel !== b.gradeLevel) return Number(a.gradeLevel) - Number(b.gradeLevel);
      return (a.tpNumber || 0) - (b.tpNumber || 0);
    });

    res.json({
      success: true,
      count: list.length,
      totalBank: sharedLearningObjectives.length,
      tps: list
    });
  });

  // 2. POST: Tambah TP Baru ke Bank TP Bersama (oleh Guru Mapel / Waka Kurikulum)
  app.post("/api/curriculum/shared-tps", (req, res) => {
    const {
      code,
      subjectId,
      subjectName,
      gradeLevel: rawGrade,
      className,
      semester,
      academicYear,
      tpNumber,
      title,
      creatorId,
      creatorName,
      creatorRole,
      status
    } = req.body;

    if (!title || typeof title !== 'string' || title.trim().length < 5) {
      return res.status(400).json({ error: "Rumusan Tujuan Pembelajaran (TP) wajib diisi minimal 5 karakter." });
    }

    // Ekstrak jenjang kelas
    let gradeLevel = "7";
    if (rawGrade) {
      const m = String(rawGrade).match(/\d+/);
      if (m) gradeLevel = m[0];
      else gradeLevel = String(rawGrade).trim();
    } else if (className) {
      const m = String(className).match(/\d+/);
      if (m) gradeLevel = m[0];
    }

    // Cari keselarasan Mata Pelajaran
    let matchedSubject = curriculumSubjects.find(s => 
      (subjectId && s.id.toLowerCase() === String(subjectId).toLowerCase()) ||
      (subjectName && s.name.toLowerCase() === String(subjectName).toLowerCase())
    );

    const resolvedSubId = matchedSubject ? matchedSubject.id : (subjectId || `mapel-${(subjectName || 'gen').toLowerCase().replace(/[^a-z0-9]/g, '')}`);
    const resolvedSubName = matchedSubject ? matchedSubject.name : (subjectName || 'Mata Pelajaran');
    const resolvedSubCode = matchedSubject ? matchedSubject.code : 'TP';
    const cleanSem = semester || (schoolIdentity as any).activeSemester || "Ganjil";
    const cleanYear = academicYear || (schoolIdentity as any).activeAcademicYear || "2026/2027";
    const nowIso = new Date().toISOString();

    // Tentukan nomor TP & kode jika belum ada
    const existingInScope = sharedLearningObjectives.filter(tp =>
      tp.subjectId === resolvedSubId &&
      tp.gradeLevel === gradeLevel &&
      tp.semester.toLowerCase() === cleanSem.toLowerCase()
    );

    const resolvedTpNum = Number(tpNumber) || (existingInScope.length + 1);
    const resolvedCode = code && code.trim().length > 0 
      ? code.trim().toUpperCase() 
      : `TP-${resolvedSubCode}-${gradeLevel}.${resolvedTpNum}`;

    const newTp: SharedLearningObjective = {
      id: `tp-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      code: resolvedCode,
      subjectId: resolvedSubId,
      subjectName: resolvedSubName,
      gradeLevel,
      semester: cleanSem,
      academicYear: cleanYear,
      tpNumber: resolvedTpNum,
      title: title.trim(),
      creatorId: creatorId || undefined,
      creatorName: creatorName || 'Guru Mata Pelajaran',
      creatorRole: creatorRole || `Guru ${resolvedSubName}`,
      status: status || 'Aktif',
      revisionRequests: [],
      createdAt: nowIso,
      updatedAt: nowIso
    };

    clearMatchingTombstonesForTp(newTp);
    sharedLearningObjectives.push(newTp);
    directSaveEntityToMysql("shared_learning_objective", newTp).catch(err => {
      console.warn("[MySQL] Direct save shared TP error:", err);
    });
    saveConfigToMysql("curriculumConfig", curriculumConfig).catch(() => {});
    saveState();

    res.json({
      success: true,
      message: `🎉 Berhasil menambahkan ${resolvedCode} ke Bank TP Bersama! Guru serumpun mapel ${resolvedSubName} tingkat ${gradeLevel} dapat langsung melihat dan menggunakannya.`,
      tp: newTp
    });
  });

  // 3. PUT: Ubah TP Bersama (KHUSUS WAKA KURIKULUM / ADMIN)
  app.put("/api/curriculum/shared-tps/:id", async (req, res) => {
    const { id } = req.params;
    const {
      title,
      code,
      tpNumber,
      status,
      gradeLevel,
      semester,
      academicYear,
      userRole
    } = req.body;

    const target = sharedLearningObjectives.find(tp => tp.id === id);
    if (!target) {
      return res.status(404).json({ error: "TP bersama tidak ditemukan." });
    }

    if (userRole && !['waka_kurikulum', 'admin', 'principal'].includes(userRole.toLowerCase())) {
      return res.status(403).json({ error: "Akses ditolak. Perubahan data master Bank TP Bersama hanya dapat dilakukan oleh Waka Kurikulum." });
    }

    const oldCode = String(target.code || '').trim().toUpperCase();
    const oldTitle = String(target.title || '').trim();
    const oldTpNumber = Number(target.tpNumber) || 1;
    const oldGrade = extractGradeDigit(target.gradeLevel || '7');
    const oldSemester = String(target.semester || 'Ganjil').trim();
    const oldScope = getTpScopeKey(target.subjectId, target.subjectName, oldGrade, oldSemester);

    const nowIso = new Date().toISOString();
    if (title && typeof title === 'string') target.title = title.trim();
    if (code && typeof code === 'string') target.code = code.trim().toUpperCase();
    if (status) target.status = status;
    if (gradeLevel) target.gradeLevel = extractGradeDigit(gradeLevel);
    if (semester) target.semester = semester;
    if (academicYear) target.academicYear = academicYear;

    // Sinkronkan tpNumber secara cerdas: jika user mengubah kode TP (misal TP-MAT-7.1 -> TP-MAT-7.3)
    // tanpa mengubah input tpNumber secara manual, ekstrak nomor urut dari akhiran kode baru
    const explicitTpNum = tpNumber !== undefined && tpNumber !== null && tpNumber !== '' ? Number(tpNumber) : undefined;
    if (explicitTpNum !== undefined && !isNaN(explicitTpNum) && explicitTpNum !== oldTpNumber) {
      target.tpNumber = explicitTpNum;
    } else if (target.code !== oldCode) {
      const extractedNum = extractTpNumberFromCode(target.code);
      if (extractedNum !== null) {
        target.tpNumber = extractedNum;
      } else if (explicitTpNum !== undefined && !isNaN(explicitTpNum)) {
        target.tpNumber = explicitTpNum;
      }
    } else if (explicitTpNum !== undefined && !isNaN(explicitTpNum)) {
      target.tpNumber = explicitTpNum;
    }

    target.updatedAt = nowIso;

    // Catat kode/ID TP lama yang sudah diganti agar tidak pernah muncul kembali dari sinkronisasi atau cache lama
    if (oldCode && target.code && oldCode !== target.code.toUpperCase()) {
      recordReplacedTpCode(oldCode, target.code, target);
    }
    clearMatchingTombstonesForTp(target);

    // Hapus baris duplikat (jika ada baris lain dengan kode lama, kode baru, atau judul sama pada scope ini)
    const newScope = getTpScopeKey(target.subjectId, target.subjectName, target.gradeLevel, target.semester);
    const normOldTitle = normalizeTpText(oldTitle);
    const normNewTitle = normalizeTpText(target.title);
    const dupIdsToDelete: string[] = [];

    for (let i = sharedLearningObjectives.length - 1; i >= 0; i--) {
      const other = sharedLearningObjectives[i];
      if (other.id === target.id) continue;
      const otherScope = getTpScopeKey(other.subjectId, other.subjectName, other.gradeLevel, other.semester);
      if (otherScope !== oldScope && otherScope !== newScope) continue;

      const otherCode = String(other.code || '').trim().toUpperCase();
      const otherNormTitle = normalizeTpText(other.title);
      const isDuplicate =
        (oldCode && otherCode === oldCode) ||
        (target.code && otherCode === target.code.toUpperCase()) ||
        (normOldTitle.length >= 5 && otherNormTitle === normOldTitle) ||
        (normNewTitle.length >= 5 && otherNormTitle === normNewTitle);

      if (isDuplicate) {
        sharedLearningObjectives.splice(i, 1);
        dupIdsToDelete.push(other.id);
      }
    }

    // Sinkronkan slot di curriculumTpDescriptions (bersihkan slot lama jika nomor TP berubah, perbarui slot baru)
    const modifiedTpDescs: CurriculumTpDescription[] = [];
    const hasOtherOnOldSlot = sharedLearningObjectives.some(tp =>
      tp.id !== target.id &&
      getTpScopeKey(tp.subjectId, tp.subjectName, tp.gradeLevel, tp.semester) === oldScope &&
      Number(tp.tpNumber) === oldTpNumber
    );

    curriculumTpDescriptions.forEach(desc => {
      const subName = extractDescSubjectName(desc);
      const descScope = getTpScopeKey(desc.subjectId, subName, desc.gradeLevel, desc.semester);
      let changed = false;

      if (descScope === oldScope && oldTpNumber >= 1 && oldTpNumber <= 4) {
        const oldField = `tp${oldTpNumber}Name` as 'tp1Name' | 'tp2Name' | 'tp3Name' | 'tp4Name';
        const movedSlot = oldScope !== newScope || Number(target.tpNumber) !== oldTpNumber;
        if (movedSlot && !hasOtherOnOldSlot) {
          if (desc[oldField]) {
            desc[oldField] = '';
            changed = true;
          }
        }
      }

      if (descScope === newScope && Number(target.tpNumber) >= 1 && Number(target.tpNumber) <= 4) {
        const newField = `tp${Number(target.tpNumber)}Name` as 'tp1Name' | 'tp2Name' | 'tp3Name' | 'tp4Name';
        if (desc[newField] !== target.title) {
          desc[newField] = target.title;
          changed = true;
        }
      }

      if (changed) {
        desc.updatedAt = nowIso;
        modifiedTpDescs.push(desc);
      }
    });

    rebuildLegacyTpDescriptionsMap();

    // Perbarui referensi TP pada merdekaAssessments jika TP ini sudah dipakai dalam penilaian
    const affectedAssessments: MerdekaAssessment[] = [];
    merdekaAssessments.forEach(ass => {
      const assGrade = extractGradeDigit(ass.className || '');
      const assSem = String(ass.semester || (schoolIdentity as any).activeSemester || 'Ganjil').trim();
      const assScope = getTpScopeKey(undefined, ass.subject, assGrade, assSem);
      if (assScope !== oldScope && assScope !== newScope) return;

      let assChanged = false;
      ([1, 2, 3, 4] as const).forEach(num => {
        const idKey = `tp${num}Id` as 'tp1Id' | 'tp2Id' | 'tp3Id' | 'tp4Id';
        const nameKey = `tp${num}Name` as 'tp1Name' | 'tp2Name' | 'tp3Name' | 'tp4Name';
        const curId = String((ass as any)[idKey] || '').trim();
        const curNormName = normalizeTpText((ass as any)[nameKey]);
        const matchesId = curId === target.id || (curId && dupIdsToDelete.includes(curId));
        const matchesOldTitle = normOldTitle.length >= 5 && curNormName === normOldTitle;

        if (matchesId || matchesOldTitle) {
          (ass as any)[idKey] = target.id;
          (ass as any)[nameKey] = target.title;
          assChanged = true;
        }
      });

      if (assChanged) {
        ass.updatedAt = nowIso;
        affectedAssessments.push(ass);
      }
    });

    await directSaveEntityToMysql("shared_learning_objective", target).catch(err => {
      console.warn("[MySQL] Direct update shared TP error:", err);
    });
    if (dupIdsToDelete.length > 0) {
      await directDeleteEntitiesBatchFromMysql("shared_learning_objective", dupIdsToDelete).catch(err => {
        console.warn("[MySQL] Delete duplicate old-code TP error:", err);
      });
    }
    for (const desc of modifiedTpDescs) {
      await directSaveEntityToMysql("curriculum_tp", desc).catch(err => {
        console.warn("[MySQL] Sync curriculum_tp after edit error:", err);
      });
    }
    if (affectedAssessments.length > 0) {
      await directSaveEntitiesBatchToMysql("merdekaAssessments", affectedAssessments).catch(err => {
        console.warn("[MySQL] Sync assessments after TP edit error:", err);
      });
    }
    await saveConfigToMysql("curriculumConfig", curriculumConfig).catch(() => {});
    saveState();

    res.json({
      success: true,
      message: `Data TP [${target.code}] berhasil diperbarui oleh Waka Kurikulum${dupIdsToDelete.length > 0 ? ` (${dupIdsToDelete.length} duplikat kode lama dibersihkan)` : ''}.`,
      tp: target,
      removedDuplicates: dupIdsToDelete.length,
      updatedAssessments: affectedAssessments.length
    });
  });

  // 4. DELETE: Hapus TP Bersama (KHUSUS WAKA KURIKULUM / ADMIN)
  // Menghapus TP + duplikatnya, mencatat tombstone, serta membersihkan slot di curriculum_tp_levels & merdekaAssessments
  app.delete("/api/curriculum/shared-tps/:id", async (req, res) => {
    const { id } = req.params;
    const { userRole } = req.query;

    if (userRole && !['waka_kurikulum', 'admin', 'principal'].includes(String(userRole).toLowerCase())) {
      return res.status(403).json({ error: "Akses ditolak. Penghapusan TP bersama hanya dapat dilakukan oleh Waka Kurikulum." });
    }

    const idx = sharedLearningObjectives.findIndex(tp => tp.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "TP bersama tidak ditemukan." });
    }

    const deleted = sharedLearningObjectives.splice(idx, 1)[0];
    const removedTps: SharedLearningObjective[] = [deleted];
    const idsToDelete = new Set<string>([deleted.id]);

    // Hapus juga baris duplikat (kode/judul sama pada scope sama) agar tidak tertinggal
    const delScope = getTpScopeKey(deleted.subjectId, deleted.subjectName, deleted.gradeLevel, deleted.semester);
    const delCode = String(deleted.code || '').trim().toUpperCase();
    const delNormTitle = normalizeTpText(deleted.title);

    for (let i = sharedLearningObjectives.length - 1; i >= 0; i--) {
      const other = sharedLearningObjectives[i];
      if (getTpScopeKey(other.subjectId, other.subjectName, other.gradeLevel, other.semester) !== delScope) continue;
      const otherCode = String(other.code || '').trim().toUpperCase();
      const otherNormTitle = normalizeTpText(other.title);
      if ((delCode && otherCode === delCode) || (delNormTitle.length >= 5 && otherNormTitle === delNormTitle)) {
        const extra = sharedLearningObjectives.splice(i, 1)[0];
        removedTps.push(extra);
        idsToDelete.add(extra.id);
      }
    }

    removedTps.forEach(item => recordDeletedTpTombstone(item));

    await directDeleteEntitiesBatchFromMysql("shared_learning_objective", Array.from(idsToDelete)).catch(err => {
      console.warn("[MySQL] Direct delete shared TP error:", err);
    });

    const cleanupStats = await reconcileAndCleanDeletedAndDuplicateTps({
      persistToMysql: true,
      deletedTargets: removedTps,
      cleanAssessments: true,
      clearScores: false
    });

    saveState();

    res.json({
      success: true,
      message: `TP [${deleted.code}] berhasil dihapus dari Bank TP Bersama${cleanupStats.cleanedAssessmentRecords > 0 ? ` (label TP dibersihkan dari ${cleanupStats.cleanedAssessmentRecords} data penilaian tanpa menghapus nilai siswa)` : ''}.`,
      cleanupStats
    });
  });

  // 4b. POST: Bersihkan TP yang sudah dihapus Waka Kurikulum (hanya label TP — nilai siswa tetap aman) & duplikat ID TP lama
  app.post("/api/curriculum/shared-tps/cleanup", async (req, res) => {
    const { userRole } = req.body || {};
    if (userRole && !['waka_kurikulum', 'admin', 'principal'].includes(String(userRole).toLowerCase())) {
      return res.status(403).json({ error: "Akses ditolak. Pembersihan Bank TP hanya dapat dilakukan oleh Waka Kurikulum atau Admin." });
    }

    const stats = await reconcileAndCleanDeletedAndDuplicateTps({
      persistToMysql: true,
      cleanAssessments: true,
      clearScores: false
    });
    saveState();

    const totalRemovedTps = stats.removedDummyTps + stats.removedTombstonedTps + stats.removedDuplicateTps;
    res.json({
      success: true,
      message: `Pembersihan TP selesai: ${totalRemovedTps} TP terhapus/duplikat dihapus, ${stats.cleanedTpLevelSlots} slot TP tingkat dibersihkan, dan ${stats.cleanedAssessmentRecords} referensi label TP pada penilaian diperbarui (seluruh angka nilai siswa tetap aman).`,
      stats,
      remainingTps: sharedLearningObjectives.length
    });
  });

  // 5. POST: Ajukan Perubahan TP ke Waka Kurikulum (oleh Guru Mapel / Wali Kelas)
  app.post("/api/curriculum/shared-tps/:id/revision-request", (req, res) => {
    const { id } = req.params;
    const { teacherId, teacherName, teacherRole, note } = req.body;

    if (!note || typeof note !== 'string' || note.trim().length < 5) {
      return res.status(400).json({ error: "Catatan atau usulan perbaikan wajib diisi minimal 5 karakter." });
    }

    const target = sharedLearningObjectives.find(tp => tp.id === id);
    if (!target) {
      return res.status(404).json({ error: "TP bersama tidak ditemukan." });
    }

    if (!target.revisionRequests) target.revisionRequests = [];
    const revId = `rev-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
    target.revisionRequests.unshift({
      id: revId,
      teacherId,
      teacherName: teacherName || "Guru Mata Pelajaran",
      teacherRole: teacherRole || `Guru ${target.subjectName}`,
      note: note.trim(),
      requestedAt: new Date().toISOString(),
      status: 'pending'
    });
    target.updatedAt = new Date().toISOString();

    directSaveEntityToMysql("shared_learning_objective", target).catch(err => {
      console.warn("[MySQL] Direct save revision request shared TP error:", err);
    });
    saveState();

    res.json({
      success: true,
      message: `Usulan perubahan untuk [${target.code}] berhasil diajukan ke Waka Kurikulum.`,
      requestId: revId
    });
  });

  // 6. POST: Proses Pengajuan Revisi TP (Disetujui / Ditolak oleh Waka Kurikulum)
  app.post("/api/curriculum/shared-tps/:id/resolve-revision", (req, res) => {
    const { id } = req.params;
    const { requestId, action, newTitle } = req.body;

    const target = sharedLearningObjectives.find(tp => tp.id === id);
    if (!target || !target.revisionRequests) {
      return res.status(404).json({ error: "Data TP atau pengajuan revisi tidak ditemukan." });
    }

    const rev = target.revisionRequests.find(r => r.id === requestId);
    if (!rev) {
      return res.status(404).json({ error: "Pengajuan revisi tidak ditemukan." });
    }

    rev.status = action === 'approved' ? 'approved' : 'rejected';
    if (action === 'approved' && newTitle && typeof newTitle === 'string' && newTitle.trim().length > 3) {
      target.title = newTitle.trim();
    }
    target.updatedAt = new Date().toISOString();

    directSaveEntityToMysql("shared_learning_objective", target).catch(err => {
      console.warn("[MySQL] Direct save resolve revision shared TP error:", err);
    });
    saveState();

    res.json({
      success: true,
      message: `Pengajuan revisi dari ${rev.teacherName} telah ${action === 'approved' ? 'disetujui' : 'ditolak'}.`,
      tp: target
    });
  });

  // 7. POST: Reset / Standarisasi Bank TP Bersama (Kurikulum Merdeka)
  app.post("/api/curriculum/shared-tps/reset-defaults", async (req, res) => {
    const previousIds = sharedLearningObjectives.map(tp => tp.id);
    const seeded = generateSeedSharedTps(curriculumSubjects, curriculumTpDescriptions).filter(
      tp => !matchesDeletedTpTombstone(tp)
    );
    const newIdSet = new Set(seeded.map(tp => tp.id));
    const staleIds = previousIds.filter(id => !newIdSet.has(id));

    sharedLearningObjectives.length = 0;
    sharedLearningObjectives.push(...seeded);

    if (staleIds.length > 0) {
      await directDeleteEntitiesBatchFromMysql("shared_learning_objective", staleIds).catch(err => {
        console.warn("[MySQL] Delete stale shared TPs on reset error:", err);
      });
    }
    if (seeded.length > 0) {
      await directSaveEntitiesBatchToMysql("shared_learning_objectives", seeded).catch(err => {
        console.warn("[MySQL] Direct batch save reset shared TPs error:", err);
      });
    }
    saveState();

    res.json({
      success: true,
      message: `Bank TP Bersama berhasil direset ke standar resmi Kurikulum Merdeka (${seeded.length} TP).`,
      count: seeded.length,
      tps: seeded
    });
  });

  // Batch import PTS & PAS from Waka Kurikulum
  app.post("/api/curriculum/import-pts-pas", async (req, res) => {
    const { items, semester, academicYear } = req.body;
    if (!Array.isArray(items)) {
      return res.status(400).json({ error: "Data import tidak valid." });
    }

    const sem = semester || (schoolIdentity as any).activeSemester || "Ganjil";
    const year = academicYear || (schoolIdentity as any).activeAcademicYear || "2026/2027";
    let updatedCount = 0;
    const affectedAssessments: MerdekaAssessment[] = [];

    items.forEach((item: any) => {
      let targetStudent = null;
      if (item.studentId) {
        targetStudent = students.find(s => s.id === item.studentId);
      }
      if (!targetStudent && item.nis) {
        targetStudent = students.find(s => String(s.nis).trim() === String(item.nis).trim());
      }
      if (!targetStudent && item.studentName) {
        targetStudent = students.find(s => s.name.toLowerCase().trim() === String(item.studentName).toLowerCase().trim());
      }

      if (!targetStudent) return;

      const rawSubj = item.subject ? String(item.subject).trim() : null;
      if (!rawSubj || rawSubj.toLowerCase() === 'semua mapel') return;

      const targetSubj = toMasterSubjectName(rawSubj);

      // Find existing assessment using robust matcher
      let existingIdx = merdekaAssessments.findIndex(a =>
        a.studentId === targetStudent.id &&
        isSameSubject(a.subject, targetSubj) &&
        isSameSemester(a.semester, sem) &&
        isSameAcademicYear(a.academicYear, year)
      );

      const parseImportScore = (val: any): number | undefined => {
        if (val === undefined || val === null) return undefined;
        const str = String(val).trim();
        if (str === "" || str === "-" || str === "–" || str === "—") return undefined;
        const num = Number(str.replace(",", "."));
        return isNaN(num) ? undefined : num;
      };
      const ptsVal = parseImportScore(item.pts);
      const pasVal = parseImportScore(item.pas);
      if (ptsVal === undefined && pasVal === undefined) return;

      if (existingIdx !== -1) {
        if (ptsVal !== undefined) merdekaAssessments[existingIdx].nilaiPts = ptsVal;
        if (pasVal !== undefined) merdekaAssessments[existingIdx].nilaiPas = pasVal;
        recalculateAssessmentScores(merdekaAssessments[existingIdx]);
        affectedAssessments.push(merdekaAssessments[existingIdx]);
        updatedCount++;
      } else {
        const newAss: MerdekaAssessment = {
          id: `ma-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
          studentId: targetStudent.id,
          studentName: targetStudent.name,
          className: targetStudent.class,
          subject: targetSubj,
          teacherName: item.teacherName || "Guru Mapel",
          semester: sem,
          academicYear: year,
          nilaiKokurikuler: 0,
          nilaiPts: ptsVal ?? 0,
          nilaiPas: pasVal ?? 0,
          createdAt: new Date().toISOString()
        };
        recalculateAssessmentScores(newAss);
        merdekaAssessments.unshift(newAss);
        affectedAssessments.push(newAss);
        updatedCount++;
      }
    });

    let mysqlSaved = false;
    let mysqlError: string | null = null;
    if (affectedAssessments.length > 0) {
      try {
        const batchRes = await directSaveEntitiesBatchToMysql("merdekaAssessments", affectedAssessments);
        mysqlSaved = Boolean(batchRes?.success);
        if (!mysqlSaved && batchRes?.error) {
          mysqlError = batchRes.error;
        }
      } catch (err: any) {
        mysqlError = err?.message || String(err);
        console.warn("[MySQL] Gagal batch save import PTS/PAS ke MySQL:", mysqlError);
      }
    }

    saveState();
    res.json({ success: true, updatedCount, mysqlSaved, mysqlError, merdekaAssessments });
  });

  // Batch Save Kokurikuler by Wali Kelas (Dilengkapi proteksi anti-timpa nilai 0 & isolasi kelas)
  app.post("/api/kokurikuler/batch-save", async (req, res) => {
    const { className, semester, academicYear, scores, allowZeroOverwrite } = req.body;
    if (!scores || typeof scores !== 'object') {
      return res.status(400).json({ error: "Data nilai kokurikuler tidak valid." });
    }

    const sem = semester || (schoolIdentity as any).activeSemester || "Ganjil";
    const year = academicYear || (schoolIdentity as any).activeAcademicYear || "2026/2027";
    const normCls = (c: any) => String(c || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    const targetNormClass = className ? normCls(className) : "";
    let updatedCount = 0;
    let skippedZeroProtected = 0;
    const affectedAssessments: MerdekaAssessment[] = [];
    const positiveSnapshots: Array<{ studentId: string; studentName?: string; className?: string; semester: string; academicYear: string; score: number }> = [];

    Object.entries(scores).forEach(([studentId, scoreVal]) => {
      const rawStr = scoreVal === undefined || scoreVal === null ? "" : String(scoreVal).trim();
      const isEmptyCell = rawStr === "" || rawStr === "-" || rawStr === "–" || rawStr === "—";
      if (isEmptyCell) {
        return;
      }
      const parsedNum = Number(rawStr.replace(",", "."));
      if (isNaN(parsedNum)) {
        return;
      }
      const kokuScore = parsedNum;

      // Proteksi krusial: jangan pernah menimpa nilai Kokurikuler yang sudah terisi dengan 0 secara tidak sengaja
      if (kokuScore <= 0 && !allowZeroOverwrite) {
        skippedZeroProtected++;
        return;
      }

      const studentObj = students.find(s => s.id === studentId);
      // Isolasi kelas: jika className dikirim, pastikan siswa benar-benar berasal dari kelas tersebut
      if (targetNormClass && studentObj && studentObj.class && normCls(studentObj.class) !== targetNormClass) {
        return;
      }

      // Update all existing subject assessments for this student in this sem & year
      const matchedAssessments = merdekaAssessments.filter(a =>
        a.studentId === studentId &&
        isSameSemester(a.semester, sem) &&
        isSameAcademicYear(a.academicYear, year)
      );

      if (matchedAssessments.length > 0) {
        matchedAssessments.forEach(ass => {
          ass.nilaiKokurikuler = kokuScore;
          recalculateAssessmentScores(ass);
          affectedAssessments.push(ass);
          updatedCount++;
        });
      } else if (studentObj && kokuScore > 0) {
        // If student has no assessments created yet, pre-create assessments for subjects in student's class
        const distinctSubjects = Array.from(new Set(subjectTeachers.map(st => st.subject)));
        distinctSubjects.forEach(subj => {
          const newAss: MerdekaAssessment = {
            id: `ma-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
            studentId: studentObj.id,
            studentName: studentObj.name,
            className: studentObj.class,
            subject: toMasterSubjectName(subj),
            teacherName: "Guru Mapel",
            semester: sem,
            academicYear: year,
            nilaiKokurikuler: kokuScore,
            nilaiPts: 0,
            nilaiPas: 0,
            createdAt: new Date().toISOString()
          };
          recalculateAssessmentScores(newAss);
          merdekaAssessments.unshift(newAss);
          affectedAssessments.push(newAss);
          updatedCount++;
        });
      }

      if (kokuScore > 0) {
        positiveSnapshots.push({
          studentId,
          studentName: studentObj?.name || matchedAssessments[0]?.studentName || "",
          className: studentObj?.class || matchedAssessments[0]?.className || className || "",
          semester: sem,
          academicYear: year,
          score: kokuScore
        });
      }
    });

    if (positiveSnapshots.length > 0) {
      recordPositiveKokurikulerEntries(positiveSnapshots, true);
    }

    let mysqlSaved = false;
    let mysqlError: string | null = null;
    if (affectedAssessments.length > 0) {
      try {
        const batchRes = await directSaveEntitiesBatchToMysql("merdekaAssessments", affectedAssessments);
        mysqlSaved = Boolean(batchRes?.success);
        if (!mysqlSaved && batchRes?.error) {
          mysqlError = batchRes.error;
        }
      } catch (err: any) {
        mysqlError = err?.message || String(err);
        console.warn("[MySQL] Gagal batch save kokurikuler ke MySQL:", mysqlError);
      }
    }

    saveState();
    res.json({ success: true, updatedCount, skippedZeroProtected, mysqlSaved, mysqlError, merdekaAssessments });
  });

  app.delete("/api/merdeka-assessments/:id", async (req, res) => {
    const { id } = req.params;
    const index = merdekaAssessments.findIndex(l => l.id === id);
    if (index === -1) {
      return res.status(404).json({ error: "Data nilai tidak ditemukan." });
    }
    const [deletedItem] = merdekaAssessments.splice(index, 1);
    try {
      await directDeleteEntityFromMysql("merdekaAssessments", id);
    } catch (err) {
      console.warn("[MySQL] Gagal menghapus nilai dari MySQL:", err);
    }
    saveState();
    res.json({ success: true, merdekaAssessments, deletedItem });
  });

  app.post("/api/merdeka-assessments/batch-delete", async (req, res) => {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: "Daftar ID penilaian yang akan dihapus tidak boleh kosong." });
    }

    const idSet = new Set(
      ids.map((id: any) => String(id || "").trim()).filter(Boolean)
    );
    if (idSet.size === 0) {
      return res.status(400).json({ error: "Tidak ada ID penilaian valid yang dipilih." });
    }

    const deletedIds: string[] = [];
    for (let i = merdekaAssessments.length - 1; i >= 0; i--) {
      if (idSet.has(merdekaAssessments[i].id)) {
        deletedIds.push(merdekaAssessments[i].id);
        merdekaAssessments.splice(i, 1);
      }
    }

    if (deletedIds.length > 0) {
      try {
        await directDeleteEntitiesBatchFromMysql("merdekaAssessments", deletedIds);
      } catch (err) {
        console.warn("[MySQL] Gagal batch delete penilaian dari MySQL:", err);
      }
      saveState();
    }

    res.json({
      success: true,
      deletedCount: deletedIds.length,
      deletedIds,
      merdekaAssessments
    });
  });

  // --- ONLINE EXAM (UJIAN ONLINE / CBT) ENDPOINTS (DIRECT MYSQL) ---
  app.use(
    "/api/online-exams",
    createOnlineExamRouter({
      getStudents: () => students,
      getAttendanceLogs: () => attendanceLogs,
      getMerdekaAssessments: () => merdekaAssessments,
      upsertMerdekaAssessmentInMemory: (syncedAssessment) => {
        const existingIdx = merdekaAssessments.findIndex(
          a =>
            a.id === syncedAssessment.id ||
            (a.studentId === syncedAssessment.studentId &&
              isSameSubject(a.subject, syncedAssessment.subject) &&
              a.semester === syncedAssessment.semester &&
              a.academicYear === syncedAssessment.academicYear)
        );
        if (existingIdx !== -1) {
          merdekaAssessments[existingIdx] = {
            ...merdekaAssessments[existingIdx],
            nilaiPas: syncedAssessment.nilaiPas,
            nilaiSAS: syncedAssessment.nilaiSAS,
            nilaiAkhirMapel: syncedAssessment.nilaiAkhirMapel,
            nilaiRapor: syncedAssessment.nilaiRapor
          };
        } else {
          merdekaAssessments.unshift(syncedAssessment);
        }
      }
    })
  );

  // --- CLASS SCHEDULES (JADWAL PELAJARAN / MENGAJAR) ENDPOINTS ---
  function checkJamKeOverlap(jamA: string, jamB: string): boolean {
    if (!jamA || !jamB) return false;
    const parseJamRange = (str: string): [number, number] => {
      const nums = str.match(/\d+/g);
      if (!nums || nums.length === 0) return [1, 1];
      if (nums.length === 1) return [parseInt(nums[0]), parseInt(nums[0])];
      return [parseInt(nums[0]), parseInt(nums[1])];
    };
    const [sA, eA] = parseJamRange(jamA);
    const [sB, eB] = parseJamRange(jamB);
    return Math.max(sA, sB) <= Math.min(eA, eB);
  }

  function detectScheduleClash(newSchedule: any, existingSchedules: any[], currentId?: string): { hasClash: boolean; message?: string } {
    const day = newSchedule.day;
    const jamKe = newSchedule.jamKe;
    const className = (newSchedule.className || '').trim().toUpperCase();
    const teacherId = newSchedule.teacherId;
    const teacherName = (newSchedule.teacherName || '').trim().toLowerCase();

    for (const item of existingSchedules) {
      if (currentId && item.id === currentId) continue;
      if (item.day !== day) continue;

      const isOverlap = checkJamKeOverlap(jamKe, item.jamKe);
      if (!isOverlap) continue;

      // 1. Teacher Clash: Same teacher in another class at same time
      const sameTeacher = (teacherId && item.teacherId === teacherId) || 
        (teacherName && item.teacherName && item.teacherName.trim().toLowerCase() === teacherName);
      
      if (sameTeacher && item.className.trim().toUpperCase() !== className) {
        return {
          hasClash: true,
          message: `Benturan Guru! Guru ${item.teacherName} sudah dijadwalkan mengajar di Kelas ${item.className} pada hari ${day} Jam Ke-${item.jamKe}.`
        };
      }

      // 2. Class Clash: Same class for another subject/teacher at same time
      if (item.className.trim().toUpperCase() === className) {
        return {
          hasClash: true,
          message: `Benturan Kelas! Kelas ${className} sudah memiliki jadwal mata pelajaran ${item.subject} (${item.teacherName}) pada hari ${day} Jam Ke-${item.jamKe}.`
        };
      }
    }

    return { hasClash: false };
  }

  async function autoGenerateAbsentJournals(customStartDate?: string, customEndDate?: string, persistToMysql: boolean = true) {
    if (classSchedules.length === 0) return 0;
    const daysOfWeek = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const pastDatesToCheck: { dateStr: string; dayName: string }[] = [];
    
    if (customStartDate && customEndDate) {
      const start = new Date(customStartDate + 'T00:00:00Z');
      const end = new Date(customEndDate + 'T00:00:00Z');
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const dStr = d.toISOString().substring(0, 10);
        const dayName = daysOfWeek[d.getUTCDay()];
        if (dayName !== 'Minggu') {
          pastDatesToCheck.push({ dateStr: dStr, dayName });
        }
      }
    } else {
      // Default: Check past 30 days up to today
      const now = new Date();
      for (let i = 1; i <= 30; i++) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const dStr = d.toISOString().substring(0, 10);
        const dayName = daysOfWeek[d.getDay()];
        if (dayName !== 'Minggu') {
          pastDatesToCheck.push({ dateStr: dStr, dayName });
        }
      }
    }

    const newlyCreatedJournals: TeachingJournal[] = [];

    for (const { dateStr, dayName } of pastDatesToCheck) {
      const daySchedules = classSchedules.filter(s => s.day === dayName);

      for (const sch of daySchedules) {
        const journalExists = teachingJournals.some(j => {
          const sameClass = j.className && j.className.trim().toUpperCase() === sch.className.trim().toUpperCase();
          const sameSubj = j.subject && j.subject.trim().toLowerCase() === sch.subject.trim().toLowerCase();
          const sameDate = j.date && j.date.substring(0, 10) === dateStr;
          return sameClass && sameSubj && sameDate;
        });

        if (!journalExists) {
          const autoAbsentJournal: TeachingJournal = {
            id: `tj-absent-${Date.now()}-${Math.random().toString(36).substr(2, 4)}-${Math.random().toString(36).substr(2, 4)}`,
            teacherId: sch.teacherId || 'auto-system',
            teacherName: sch.teacherName || 'Guru Mapel',
            teacherType: 'subject_teacher',
            subject: sch.subject,
            className: sch.className,
            date: dateStr,
            topic: 'Tidak Hadir (Guru tidak mengisi jurnal KBM sesuai jadwal)',
            attendance: [],
            notes: 'Tidak Hadir',
            jamKe: sch.jamKe,
            alokasiWaktu: sch.alokasiWaktu || '2 JP',
            fase: 'D',
            semester: sch.semester || 'Genap',
            createdAt: new Date().toISOString()
          };
          teachingJournals.push(autoAbsentJournal);
          newlyCreatedJournals.push(autoAbsentJournal);
        }
      }
    }

    if (newlyCreatedJournals.length > 0) {
      saveState();
      if (persistToMysql) {
        try {
          await persistEntities("journal", newlyCreatedJournals);
          console.log(`[Auto-Absent] Disimpan ke MySQL: ${newlyCreatedJournals.length} jurnal Tidak Hadir.`);
        } catch (e: any) {
          console.error("[Auto-Absent] Gagal simpan batch jurnal ke MySQL:", e.message);
        }
      }
    }

    return newlyCreatedJournals.length;
  }

  async function restoreMissingAttendanceLogs(startDate: string = '2026-09-11', endDate: string = '2026-09-19', persistToMysql: boolean = true) {
    const daysOfWeek = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const activeStudents = students.filter(s => s.class && s.class !== 'Mutasi Keluar');
    const start = new Date(startDate + 'T00:00:00Z');
    const end = new Date(endDate + 'T00:00:00Z');
    const newlyCreatedLogs: AttendanceLog[] = [];

    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const dStr = d.toISOString().substring(0, 10);
      const dayName = daysOfWeek[d.getUTCDay()];
      if (dayName === 'Minggu') continue;

      for (const st of activeStudents) {
        const exists = attendanceLogs.some(a => 
          (a.studentId === st.id || (st.nis && a.studentId === st.nis)) && 
          (a.date || '').substring(0, 10) === dStr
        );

        if (!exists) {
          const newLog: AttendanceLog = {
            id: `att-${Date.now()}-${Math.random().toString(36).substr(2, 5)}-${Math.random().toString(36).substr(2, 3)}`,
            studentId: st.id,
            studentName: st.name,
            className: st.class,
            date: dStr,
            status: 'Hadir',
            notes: 'Absensi Terjadwal (Dipulihkan)',
            subjectNotes: []
          };
          attendanceLogs.push(newLog);
          newlyCreatedLogs.push(newLog);
        }
      }
    }

    if (newlyCreatedLogs.length > 0) {
      saveState();
      if (persistToMysql) {
        try {
          await persistEntities("attendance", newlyCreatedLogs);
          console.log(`[Restore-Attendance] Disimpan ke MySQL: ${newlyCreatedLogs.length} record absensi siswa.`);
        } catch (e: any) {
          console.error("[Restore-Attendance] Gagal simpan batch absensi ke MySQL:", e.message);
        }
      }
    }

    return newlyCreatedLogs.length;
  }

  // Endpoint to manually or automatically generate absent journals for teachers who didn't fill in
  app.post("/api/curriculum/generate-absent-journals", async (req, res) => {
    try {
      const { startDate, endDate } = req.body || {};
      const count = await autoGenerateAbsentJournals(startDate, endDate, true);
      res.json({
        success: true,
        count,
        message: `Berhasil mengecek jadwal dan memproses ${count} jurnal status Tidak Hadir (Guru tidak mengisi jurnal KBM).`
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Gagal menghasilkan jurnal status tidak hadir." });
    }
  });

  // Endpoint to restore missing student attendance logs for school days
  app.post("/api/curriculum/restore-attendance-records", async (req, res) => {
    try {
      const { startDate, endDate } = req.body || {};
      const count = await restoreMissingAttendanceLogs(startDate || '2026-09-11', endDate || '2026-09-19', true);
      res.json({
        success: true,
        count,
        message: `Berhasil memulihkan ${count} record absensi harian siswa (11-19 September 2026).`
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Gagal memulihkan record absensi siswa." });
    }
  });

  // Combined batch recovery endpoint for both teacher journals and student attendance
  app.post("/api/curriculum/restore-missing-data-batch", async (req, res) => {
    try {
      const startDate = req.body?.startDate || '2026-09-11';
      const endDate = req.body?.endDate || '2026-09-19';
      const journalCount = await autoGenerateAbsentJournals(startDate, endDate, true);
      const attendanceCount = await restoreMissingAttendanceLogs(startDate, endDate, true);
      res.json({
        success: true,
        journalCount,
        attendanceCount,
        message: `Pemulihan data selesai! ${journalCount} jurnal guru tidak hadir dan ${attendanceCount} record absensi siswa berhasil dipulihkan dan disimpan ke MySQL.`
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Gagal memulihkan batch data jurnal dan absensi." });
    }
  });

  // --- PENGATURAN JAM ISTIRAHAT JADWAL PELAJARAN & LAYAR KIOSK (SENIN - SABTU) ---
  const DEFAULT_BREAK_SCHEDULES = {
    Senin:  { day: 'Senin',  startTime: '09:40', endTime: '10:15', afterJamKe: 4 },
    Selasa: { day: 'Selasa', startTime: '09:40', endTime: '10:15', afterJamKe: 4 },
    Rabu:   { day: 'Rabu',   startTime: '09:40', endTime: '10:15', afterJamKe: 4 },
    Kamis:  { day: 'Kamis',  startTime: '09:40', endTime: '10:15', afterJamKe: 4 },
    Jumat:  { day: 'Jumat',  startTime: '08:45', endTime: '09:15', afterJamKe: 3 },
    Sabtu:  { day: 'Sabtu',  startTime: '09:30', endTime: '10:00', afterJamKe: 3 }
  };

  app.get("/api/curriculum/break-schedule", async (req, res) => {
    try {
      const mysqlCfg = await getConfigFromMysql("curriculumConfig");
      if (mysqlCfg && typeof mysqlCfg === "object") {
        Object.assign(curriculumConfig, mysqlCfg);
      }
    } catch (_) {}

    const stored = (curriculumConfig as any).breakSchedules;
    const merged = {
      ...DEFAULT_BREAK_SCHEDULES,
      ...(stored && typeof stored === 'object' ? stored : {})
    };
    res.json({
      success: true,
      breakSchedules: merged
    });
  });

  app.post("/api/curriculum/break-schedule", async (req, res) => {
    try {
      const { breakSchedules } = req.body || {};
      if (!breakSchedules || typeof breakSchedules !== 'object') {
        return res.status(400).json({ error: "Data pengaturan jam istirahat tidak valid." });
      }

      const validDays = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const;
      const sanitized: Record<string, any> = { ...DEFAULT_BREAK_SCHEDULES };

      for (const dayKey of validDays) {
        const item = breakSchedules[dayKey];
        if (item && typeof item === 'object') {
          const rawStart = String(item.startTime || DEFAULT_BREAK_SCHEDULES[dayKey].startTime).trim().replace(/\./g, ':');
          const rawEnd = String(item.endTime || DEFAULT_BREAK_SCHEDULES[dayKey].endTime).trim().replace(/\./g, ':');
          const afterJam = Number(item.afterJamKe);
          sanitized[dayKey] = {
            day: dayKey,
            startTime: rawStart,
            endTime: rawEnd,
            afterJamKe: !isNaN(afterJam) && afterJam >= 1 && afterJam <= 10 ? afterJam : DEFAULT_BREAK_SCHEDULES[dayKey].afterJamKe
          };
        }
      }

      try {
        const mysqlCfg = await getConfigFromMysql("curriculumConfig");
        if (mysqlCfg && typeof mysqlCfg === "object") {
          Object.assign(curriculumConfig, mysqlCfg);
        }
      } catch (_) {}

      (curriculumConfig as any).breakSchedules = sanitized;
      (curriculumConfig as any).breakSchedulesUpdatedAt = new Date().toISOString();

      await saveConfigToMysql("curriculumConfig", curriculumConfig).catch(() => {});
      saveState();

      res.json({
        success: true,
        message: "Pengaturan Jam Istirahat (Senin - Sabtu) berhasil disimpan dan diterapkan ke Jadwal Pelajaran & Layar KIOSK.",
        breakSchedules: sanitized
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Gagal menyimpan pengaturan jam istirahat." });
    }
  });

  app.get("/api/curriculum/schedules", async (req, res) => {
    const deduplicated = deduplicateClassSchedules(classSchedules);
    if (deduplicated.length !== classSchedules.length) {
      classSchedules.length = 0;
      classSchedules.push(...deduplicated);
      saveState();
    }
    res.json(classSchedules);
  });

  app.post("/api/curriculum/schedules", (req, res) => {
    const { day, className, subject, subjectId, teacherId, teacherName, jamKe, startTime, endTime, alokasiWaktu, academicYear, semester, force } = req.body;
    if (!day || !className || !subject || !teacherName || !jamKe) {
      return res.status(400).json({ error: "Data jadwal tidak lengkap. Mohon isi Hari, Kelas, Mapel, Guru, dan Jam Ke." });
    }

    const activeAy = (schoolIdentity as any)?.activeAcademicYear || '2026/2027';
    const activeSem = (schoolIdentity as any)?.activeSemester || 'Ganjil';
    const resolvedAcademicYear = (academicYear || activeAy).trim();
    const resolvedSemester = (semester || activeSem).trim();

    const newSchedule: ClassSchedule = {
      id: `sch-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      day,
      className: className.trim().toUpperCase(),
      subject,
      subjectId: subjectId || undefined,
      teacherId: teacherId || '',
      teacherName,
      jamKe,
      startTime: startTime || '',
      endTime: endTime || '',
      alokasiWaktu: alokasiWaktu || '2 JP',
      academicYear: resolvedAcademicYear,
      semester: resolvedSemester,
      createdAt: new Date().toISOString()
    };

    if (!force) {
      const clashCheck = detectScheduleClash(newSchedule, classSchedules);
      if (clashCheck.hasClash) {
        return res.status(409).json({ error: clashCheck.message, isClash: true });
      }
    }

    classSchedules.push(newSchedule);
    saveState();
    directSaveEntityToMysql("schedule", newSchedule).catch(err => console.error("MySQL schedule save error:", err));
    res.json({ success: true, newSchedule, classSchedules });
  });

  app.put("/api/curriculum/schedules/:id", (req, res) => {
    const { id } = req.params;
    const index = classSchedules.findIndex(s => s.id === id);
    if (index === -1) {
      return res.status(404).json({ error: "Jadwal tidak ditemukan." });
    }

    const { day, className, subject, subjectId, teacherId, teacherName, jamKe, startTime, endTime, alokasiWaktu, academicYear, semester, force } = req.body;
    const activeAy = (schoolIdentity as any)?.activeAcademicYear || '2026/2027';
    const activeSem = (schoolIdentity as any)?.activeSemester || 'Ganjil';
    
    const updatedSchedule: ClassSchedule = {
      ...classSchedules[index],
      day: day || classSchedules[index].day,
      className: className ? className.trim().toUpperCase() : classSchedules[index].className,
      subject: subject || classSchedules[index].subject,
      subjectId: subjectId !== undefined ? (subjectId || undefined) : classSchedules[index].subjectId,
      teacherId: teacherId !== undefined ? teacherId : classSchedules[index].teacherId,
      teacherName: teacherName || classSchedules[index].teacherName,
      jamKe: jamKe || classSchedules[index].jamKe,
      startTime: startTime !== undefined ? startTime : classSchedules[index].startTime,
      endTime: endTime !== undefined ? endTime : classSchedules[index].endTime,
      alokasiWaktu: alokasiWaktu || classSchedules[index].alokasiWaktu,
      academicYear: (academicYear || classSchedules[index].academicYear || activeAy).trim(),
      semester: (semester || classSchedules[index].semester || activeSem).trim(),
    };

    if (!force) {
      const clashCheck = detectScheduleClash(updatedSchedule, classSchedules, id);
      if (clashCheck.hasClash) {
        return res.status(409).json({ error: clashCheck.message, isClash: true });
      }
    }

    classSchedules[index] = updatedSchedule;
    saveState();
    directSaveEntityToMysql("schedule", updatedSchedule).catch(err => console.error("MySQL schedule update error:", err));
    res.json({ success: true, updatedSchedule, classSchedules });
  });

  app.post("/api/curriculum/schedules/bulk", (req, res) => {
    const { items, mode, academicYear, semester } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "Daftar jadwal yang diimport kosong atau tidak valid." });
    }

    const activeAy = (schoolIdentity as any)?.activeAcademicYear || '2026/2027';
    const activeSem = (schoolIdentity as any)?.activeSemester || 'Ganjil';
    const targetAcademicYear = (academicYear || activeAy).trim();
    const targetSemester = (semester || activeSem).trim();

    const formattedSchedules: ClassSchedule[] = items.map((item: any, idx: number) => {
      let resolvedTeacherId = (item.teacherId || item.teacherUsername || '').toString().trim();
      let resolvedTeacherName = (item.teacherName || 'Guru').toString().trim();

      // If teacherId is empty or doesn't directly match, resolve against server's teacher lists
      if (!resolvedTeacherId && resolvedTeacherName) {
        const foundSubjectTeacher = subjectTeachers.find(st =>
          st.name.trim().toLowerCase() === resolvedTeacherName.toLowerCase() ||
          st.username?.toLowerCase() === resolvedTeacherName.toLowerCase() ||
          st.id?.toLowerCase() === resolvedTeacherName.toLowerCase()
        );
        if (foundSubjectTeacher) {
          resolvedTeacherId = foundSubjectTeacher.id || foundSubjectTeacher.username;
          resolvedTeacherName = foundSubjectTeacher.name;
        } else {
          const foundHomeroom = homeroomTeachers.find(hr =>
            hr.name.trim().toLowerCase() === resolvedTeacherName.toLowerCase() ||
            hr.username?.toLowerCase() === resolvedTeacherName.toLowerCase() ||
            hr.id?.toLowerCase() === resolvedTeacherName.toLowerCase()
          );
          if (foundHomeroom) {
            resolvedTeacherId = foundHomeroom.id || foundHomeroom.username;
            resolvedTeacherName = foundHomeroom.name;
          }
        }
      }

      return {
        id: `sch-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 4)}`,
        day: item.day || 'Senin',
        className: (item.className || '').toString().trim().toUpperCase(),
        subject: (item.subject || 'Mapel').toString().trim(),
        teacherId: resolvedTeacherId,
        teacherName: resolvedTeacherName,
        jamKe: (item.jamKe || '1-2').toString().trim(),
        startTime: item.startTime || '',
        endTime: item.endTime || '',
        alokasiWaktu: item.alokasiWaktu || '2 JP',
        academicYear: (item.academicYear || targetAcademicYear).trim(),
        semester: (item.semester || targetSemester).trim(),
        createdAt: new Date().toISOString()
      };
    });

    let updatedCount = 0;
    let addedCount = 0;

    if (mode === 'replace') {
      const cleanNewList = deduplicateClassSchedules(formattedSchedules);
      classSchedules.length = 0;
      classSchedules.push(...cleanNewList);
      addedCount = cleanNewList.length;
      saveState();

      // Clear and re-populate MySQL table
      (async () => {
        try {
          await directClearTableInMysql("schedule");
          await directSaveEntitiesBatchToMysql("schedule", classSchedules);
        } catch (e: any) {
          console.error("MySQL bulk replace schedule error:", e.message);
        }
      })();
    } else {
      // Upsert / Update mode: update if day, className, and jamKe match to prevent duplicates
      for (const newItem of formattedSchedules) {
        const normDay = newItem.day.trim().toLowerCase();
        const normClass = newItem.className.trim().toUpperCase();
        const normJam = newItem.jamKe.trim().toLowerCase().replace(/\s+/g, "");

        // Remove ALL existing entries that match this slot in the same academic year to guarantee no duplicate
        const matchingIndices: number[] = [];
        for (let i = classSchedules.length - 1; i >= 0; i--) {
          const s = classSchedules[i];
          const sYear = (s.academicYear || targetAcademicYear).trim();
          if (
            sYear === newItem.academicYear &&
            s.day.trim().toLowerCase() === normDay &&
            s.className.trim().toUpperCase() === normClass &&
            s.jamKe.trim().toLowerCase().replace(/\s+/g, "") === normJam
          ) {
            matchingIndices.push(i);
          }
        }

        if (matchingIndices.length > 0) {
          const targetIdx = matchingIndices[matchingIndices.length - 1];
          classSchedules[targetIdx] = {
            ...classSchedules[targetIdx],
            subject: newItem.subject,
            teacherId: newItem.teacherId,
            teacherName: newItem.teacherName,
            startTime: newItem.startTime || classSchedules[targetIdx].startTime,
            endTime: newItem.endTime || classSchedules[targetIdx].endTime,
            alokasiWaktu: newItem.alokasiWaktu || classSchedules[targetIdx].alokasiWaktu,
            academicYear: newItem.academicYear || classSchedules[targetIdx].academicYear,
            semester: newItem.semester || classSchedules[targetIdx].semester
          };
          for (let k = 0; k < matchingIndices.length - 1; k++) {
            classSchedules.splice(matchingIndices[k], 1);
          }
          updatedCount++;
        } else {
          classSchedules.push(newItem);
          addedCount++;
        }
      }

      saveState();
      directSaveEntitiesBatchToMysql("schedule", formattedSchedules).catch(err => console.error("MySQL bulk update schedule error:", err));
    }

    res.json({
      success: true,
      count: formattedSchedules.length,
      updatedCount,
      addedCount,
      classSchedules
    });
  });

  app.post("/api/curriculum/schedules/copy-year", async (req, res) => {
    const { fromYear, toYear, mode } = req.body;
    const activeAy = (schoolIdentity as any)?.activeAcademicYear || '2026/2027';
    const sourceYear = (fromYear || '2025/2026').trim();
    const targetYear = (toYear || activeAy).trim();

    const sourceSchedules = classSchedules.filter(s => (s.academicYear || '2025/2026').trim() === sourceYear);
    if (sourceSchedules.length === 0) {
      return res.status(400).json({ error: `Tidak ditemukan jadwal pada tahun ajaran sumber ${sourceYear}.` });
    }

    if (mode === 'replace') {
      const remaining = classSchedules.filter(s => (s.academicYear || activeAy).trim() !== targetYear);
      classSchedules.length = 0;
      classSchedules.push(...remaining);
    }

    const copiedSchedules: ClassSchedule[] = sourceSchedules.map((s, idx) => ({
      ...s,
      id: `sch-copied-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 4)}`,
      academicYear: targetYear,
      createdAt: new Date().toISOString()
    }));

    classSchedules.push(...copiedSchedules);
    saveState();
    directSaveEntitiesBatchToMysql("schedule", copiedSchedules).catch(err => console.error("MySQL copy schedules error:", err));

    res.json({
      success: true,
      message: `Berhasil menyalin ${copiedSchedules.length} jadwal dari T.A ${sourceYear} ke T.A ${targetYear}.`,
      copiedCount: copiedSchedules.length,
      classSchedules
    });
  });

  app.post("/api/curriculum/schedules/bulk-delete", async (req, res) => {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: "Daftar ID jadwal yang akan dihapus tidak valid." });
    }
    const idSet = new Set(ids);
    const initialCount = classSchedules.length;
    const remaining = classSchedules.filter(s => !idSet.has(s.id));
    classSchedules.length = 0;
    classSchedules.push(...remaining);
    saveState();
    const deletedCount = initialCount - classSchedules.length;

    try {
      await directDeleteEntitiesBatchFromMysql("schedule", ids);
    } catch (e: any) {
      console.error("MySQL bulk-delete schedule error:", e.message);
    }

    res.json({ success: true, deletedCount, classSchedules });
  });

  app.delete("/api/curriculum/schedules/:id", async (req, res) => {
    const { id } = req.params;
    const index = classSchedules.findIndex(s => s.id === id);
    if (index === -1) {
      return res.status(404).json({ error: "Jadwal tidak ditemukan." });
    }
    classSchedules.splice(index, 1);
    saveState();

    try {
      await directDeleteEntityFromMysql("schedule", id);
    } catch (e: any) {
      console.error("MySQL delete schedule error:", e.message);
    }

    res.json({ success: true, classSchedules });
  });

  app.post("/api/curriculum/schedules/clear-all", async (req, res) => {
    const prevCount = classSchedules.length;
    classSchedules.length = 0;
    saveState();

    try {
      await directClearTableInMysql("schedule");
    } catch (e: any) {
      console.error("MySQL clear-all schedule error:", e.message);
    }

    res.json({ success: true, clearedCount: prevCount, classSchedules: [] });
  });

  // --- KEPALA SEKOLAH (PRINCIPAL) ENDPOINTS ---
  app.get("/api/principal/work-programs", (req, res) => {
    res.json(principalWorkPrograms);
  });

  app.post("/api/principal/work-programs", (req, res) => {
    const item = req.body;
    if (!item.title || !item.description) {
      return res.status(400).json({ error: "Judul dan deskripsi program kerja wajib diisi." });
    }

    if (item.id) {
      const idx = principalWorkPrograms.findIndex(p => p.id === item.id);
      if (idx !== -1) {
        principalWorkPrograms[idx] = {
          ...principalWorkPrograms[idx],
          title: item.title,
          description: item.description,
          targetDate: item.targetDate || "2026-12-31",
          status: item.status || "planned",
          syncWithStaff: item.syncWithStaff !== undefined ? item.syncWithStaff : true,
        };
      } else {
        return res.status(404).json({ error: "Program kerja tidak ditemukan" });
      }
    } else {
      const newItem = {
        id: `pwp-${Date.now()}`,
        title: item.title,
        description: item.description,
        targetDate: item.targetDate || "2026-12-31",
        status: item.status || "planned",
        syncWithStaff: item.syncWithStaff !== undefined ? item.syncWithStaff : true,
        createdAt: new Date().toISOString()
      };
      principalWorkPrograms.unshift(newItem);
    }
    saveState();
    res.json({ success: true, principalWorkPrograms });
  });

  app.delete("/api/principal/work-programs/:id", (req, res) => {
    const { id } = req.params;
    const idx = principalWorkPrograms.findIndex(p => p.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Program kerja tidak ditemukan." });
    }
    principalWorkPrograms.splice(idx, 1);
    saveState();
    res.json({ success: true, principalWorkPrograms });
  });

  app.get("/api/principal/teacher-evaluations", (req, res) => {
    res.json(teacherEvaluations);
  });

  app.post("/api/principal/teacher-evaluations", (req, res) => {
    const item = req.body;
    if (!item.teacherId || !item.teacherName) {
      return res.status(400).json({ error: "Guru yang dinilai harus dipilih." });
    }

    if (item.id) {
      const idx = teacherEvaluations.findIndex(e => e.id === item.id);
      if (idx !== -1) {
        teacherEvaluations[idx] = {
          ...teacherEvaluations[idx],
          pedagogicScore: Number(item.pedagogicScore) || 80,
          professionalScore: Number(item.professionalScore) || 80,
          personalScore: Number(item.personalScore) || 80,
          socialScore: Number(item.socialScore) || 80,
          notes: item.notes || "",
          academicYear: item.academicYear || "2025/2026",
          date: item.date || new Date().toISOString().split('T')[0],
        };
      } else {
        return res.status(404).json({ error: "Penilaian tidak ditemukan" });
      }
    } else {
      const newItem = {
        id: `te-${Date.now()}`,
        teacherType: item.teacherType || 'homeroom',
        teacherId: item.teacherId,
        teacherName: item.teacherName,
        evaluatorName: schoolIdentity.principal || item.evaluatorName || "H. Ahmad Fuad, S.Pd, M.PdI",
        date: item.date || new Date().toISOString().split('T')[0],
        academicYear: item.academicYear || "2025/2026",
        pedagogicScore: Number(item.pedagogicScore) || 80,
        professionalScore: Number(item.professionalScore) || 80,
        personalScore: Number(item.personalScore) || 80,
        socialScore: Number(item.socialScore) || 80,
        notes: item.notes || "",
        createdAt: new Date().toISOString()
      };
      teacherEvaluations.unshift(newItem);
    }
    saveState();
    res.json({ success: true, teacherEvaluations });
  });

  app.delete("/api/principal/teacher-evaluations/:id", (req, res) => {
    const { id } = req.params;
    const idx = teacherEvaluations.findIndex(e => e.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Penilaian tidak ditemukan." });
    }
    teacherEvaluations.splice(idx, 1);
    saveState();
    res.json({ success: true, teacherEvaluations });
  });

  // --- BUKU TAMU (GUEST BOOK) DIRECT MYSQL ENDPOINTS ---
  // Data disimpan langsung ke database MySQL tanpa melalui penyimpanan file lokal
  app.get("/api/guest-book", async (req, res) => {
    try {
      const items = await getAllGuestBooksFromMysql();
      res.json(items);
    } catch (err: any) {
      console.error("[GET /api/guest-book Error]:", err);
      res.status(500).json({ error: "Gagal memuat data buku tamu dari database MySQL." });
    }
  });

  app.post("/api/guest-book", async (req, res) => {
    try {
      const { 
        category, name, institution, purpose, phone, position, date, time, notes, 
        supervisorNip, coachingSubject, findings, recommendations, followUpStatus, followUpNotes, signature, status 
      } = req.body;
      if (!name || !institution || (!purpose && !coachingSubject)) {
        return res.status(400).json({ error: "Nama, Asal Instansi, dan Keperluan/Aspek Pembinaan wajib diisi." });
      }
      const entryId = req.body.id || `gb-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const result = await saveGuestBookToMysql({
        id: entryId,
        category: category || "umum",
        name,
        institution,
        purpose: purpose || coachingSubject || "Kunjungan",
        phone: phone || "",
        position: position || "",
        date: date || new Date().toISOString().split('T')[0],
        time: time || new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':'),
        notes: notes || "",
        supervisorNip: supervisorNip || "",
        coachingSubject: coachingSubject || "",
        findings: findings || "",
        recommendations: recommendations || "",
        followUpStatus: followUpStatus || "Belum",
        followUpNotes: followUpNotes || "",
        signature: signature || "",
        status: status || "Selesai"
      });
      if (!result.success) {
        return res.status(500).json({ error: result.message || "Gagal menyimpan ke database MySQL." });
      }
      res.json({ success: true, item: result.item });
    } catch (err: any) {
      console.error("[POST /api/guest-book Error]:", err);
      res.status(500).json({ error: "Gagal menyimpan buku tamu ke database MySQL." });
    }
  });

  app.put("/api/guest-book/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const { 
        category, name, institution, purpose, phone, position, date, time, notes, 
        supervisorNip, coachingSubject, findings, recommendations, followUpStatus, followUpNotes, signature, status 
      } = req.body;
      const result = await saveGuestBookToMysql({
        id,
        category: category || "umum",
        name,
        institution,
        purpose: purpose || coachingSubject || "Kunjungan",
        phone,
        position,
        date,
        time,
        notes,
        supervisorNip,
        coachingSubject,
        findings,
        recommendations,
        followUpStatus,
        followUpNotes,
        signature: signature || "",
        status
      });
      if (!result.success) {
        return res.status(500).json({ error: result.message || "Gagal memperbarui database MySQL." });
      }
      res.json({ success: true, item: result.item });
    } catch (err: any) {
      console.error("[PUT /api/guest-book/:id Error]:", err);
      res.status(500).json({ error: "Gagal memperbarui data buku tamu di database MySQL." });
    }
  });

  app.delete("/api/guest-book/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const result = await deleteGuestBookFromMysql(id);
      if (!result.success) {
        return res.status(500).json({ error: result.message || "Gagal menghapus dari database MySQL." });
      }
      res.json({ success: true });
    } catch (err: any) {
      console.error("[DELETE /api/guest-book/:id Error]:", err);
      res.status(500).json({ error: "Gagal menghapus data buku tamu dari database MySQL." });
    }
  });

  // --- SARPRAS (FACILITIES AND INFRASTRUCTURE) ENDPOINTS ---
  app.get("/api/sarpras/items", (req, res) => {
    res.json(sarprasItems);
  });

  app.get("/api/sarpras/items/by-code/:code", (req, res) => {
    const code = decodeURIComponent(req.params.code).trim();
    const item = sarprasItems.find(i => i.code.toUpperCase() === code.toUpperCase());
    if (!item) {
      return res.status(404).json({ error: "Barang inventaris tidak ditemukan." });
    }
    res.json(item);
  });

  app.post("/api/sarpras/items", (req, res) => {
    const item = req.body;
    if (!item.name || !item.code) {
      return res.status(400).json({ error: "Nama barang dan kode inventaris wajib diisi." });
    }

    if (item.id) {
      const idx = sarprasItems.findIndex(i => i.id === item.id);
      if (idx !== -1) {
        const diffTotal = (Number(item.totalQty) || 0) - (sarprasItems[idx].totalQty || 0);
        sarprasItems[idx] = {
          ...sarprasItems[idx],
          name: String(item.name).trim(),
          code: String(item.code).trim(),
          category: String(item.category || "Umum").trim(),
          condition: item.condition || "Baik",
          location: String(item.location || "Gudang").trim(),
          totalQty: Number(item.totalQty) || 0,
          availableQty: Math.max(0, (sarprasItems[idx].availableQty || 0) + diffTotal),
          price: Number(item.price) || 0,
          purchaseYear: item.purchaseYear ? String(item.purchaseYear).trim() : ""
        };
      } else {
        return res.status(404).json({ error: "Barang tidak ditemukan." });
      }
    } else {
      const newItem = {
        id: "item-" + Date.now(),
        name: String(item.name).trim(),
        code: String(item.code).trim(),
        category: String(item.category || "Umum").trim(),
        condition: item.condition || "Baik",
        location: String(item.location || "Gudang").trim(),
        totalQty: Number(item.totalQty) || 0,
        availableQty: Number(item.totalQty) || 0,
        price: Number(item.price) || 0,
        purchaseYear: item.purchaseYear ? String(item.purchaseYear).trim() : ""
      };
      sarprasItems.unshift(newItem);
    }

    saveState();
    res.json({ success: true, sarprasItems });
  });

  app.delete("/api/sarpras/items/:id", (req, res) => {
    const { id } = req.params;
    const hasActiveLoan = sarprasLoans.some(l => l.itemId === id && l.status === "dipinjam");
    if (hasActiveLoan) {
      return res.status(400).json({ error: "Barang tidak bisa dihapus karena sedang dipinjam oleh guru." });
    }

    const idx = sarprasItems.findIndex(i => i.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Barang tidak ditemukan." });
    }

    sarprasItems.splice(idx, 1);
    saveState();
    res.json({ success: true, sarprasItems });
  });

  app.get("/api/sarpras/proposals", (req, res) => {
    res.json(sarprasProposals);
  });

  app.post("/api/sarpras/proposals", (req, res) => {
    const prop = req.body;
    if (!prop.itemName || !prop.qty || !prop.estimatedPrice) {
      return res.status(400).json({ error: "Nama barang, jumlah, dan estimasi harga wajib diisi." });
    }

    if (prop.id) {
      const idx = sarprasProposals.findIndex(p => p.id === prop.id);
      if (idx !== -1) {
        if (sarprasProposals[idx].status !== 'pending') {
          return res.status(400).json({ error: "Pengajuan yang sudah diproses tidak dapat diedit." });
        }
        sarprasProposals[idx] = {
          ...sarprasProposals[idx],
          itemName: String(prop.itemName).trim(),
          qty: Number(prop.qty) || 1,
          estimatedPrice: Number(prop.estimatedPrice) || 0,
          totalPrice: (Number(prop.qty) || 1) * (Number(prop.estimatedPrice) || 0),
          reason: String(prop.reason || "").trim(),
          imageUrl: prop.imageUrl ? String(prop.imageUrl).trim() : ""
        };
      } else {
        return res.status(404).json({ error: "Pengajuan tidak ditemukan." });
      }
    } else {
      const newProp = {
        id: "proposal-" + Date.now(),
        itemName: String(prop.itemName).trim(),
        qty: Number(prop.qty) || 1,
        estimatedPrice: Number(prop.estimatedPrice) || 0,
        totalPrice: (Number(prop.qty) || 1) * (Number(prop.estimatedPrice) || 0),
        proposedBy: "Waka Sarpras",
        date: new Date().toISOString().split('T')[0],
        reason: String(prop.reason || "").trim(),
        imageUrl: prop.imageUrl ? String(prop.imageUrl).trim() : "",
        status: "pending",
        notes: "",
        createdAt: new Date().toISOString()
      };
      sarprasProposals.unshift(newProp);
    }

    saveState();
    res.json({ success: true, sarprasProposals });
  });

  app.post("/api/sarpras/proposals/:id/status", (req, res) => {
    const { id } = req.params;
    const { status, notes } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: "Status baru tidak valid." });
    }

    const idx = sarprasProposals.findIndex(p => p.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Pengajuan tidak ditemukan." });
    }

    sarprasProposals[idx].status = status;
    sarprasProposals[idx].notes = String(notes || "").trim();

    if (status === 'approved') {
      const propObj = sarprasProposals[idx];
      const sarprasTx: TreasurerTransaction = {
        id: "tx-bnd-sarpras-" + Date.now(),
        type: "outgoing",
        category: "Operasional",
        amount: propObj.totalPrice,
        description: `Belanja Sarpras Disetujui: ${propObj.itemName} (${propObj.qty} Unit)`,
        date: new Date().toISOString().split("T")[0],
        source: "custom",
        createdBy: "Persetujuan Kepala Sekolah"
      };
      treasurerTransactions.unshift(sarprasTx);
      persistEntity("treasurerTransactions", sarprasTx).catch(err => console.error("Error persisting sarpras expense to MySQL:", err));
    }

    saveState();
    persistEntity("sarprasProposals", sarprasProposals[idx]).catch(err => console.error("Error persisting sarprasProposal to MySQL:", err));
    res.json({ success: true, sarprasProposals, treasurerTransactions });
  });

  app.get("/api/sarpras/loans", (req, res) => {
    res.json(sarprasLoans);
  });

  app.post("/api/sarpras/loans", (req, res) => {
    const loan = req.body;
    const borrowerName = String(loan.borrowerName || "").trim();
    const itemId = String(loan.itemId || "").trim();
    const reqQty = Number(loan.qty) || 1;

    if (!itemId) {
      return res.status(400).json({ error: "Silakan pilih barang inventaris yang ingin dipinjam." });
    }
    if (!borrowerName) {
      return res.status(400).json({ error: "Nama pendidik/peminjam wajib dipilih atau diisi." });
    }
    if (reqQty <= 0) {
      return res.status(400).json({ error: "Jumlah unit dipinjam minimal 1." });
    }

    const itemIdx = sarprasItems.findIndex(i => i.id === itemId);
    if (itemIdx === -1) {
      return res.status(404).json({ error: "Data barang inventaris tidak ditemukan." });
    }

    if (sarprasItems[itemIdx].availableQty < reqQty) {
      return res.status(400).json({ 
        error: `Stok tidak mencukupi! Hanya tersedia ${sarprasItems[itemIdx].availableQty} unit untuk barang "${sarprasItems[itemIdx].name}".` 
      });
    }

    sarprasItems[itemIdx].availableQty -= reqQty;

    const newLoan = {
      id: "loan-" + Date.now(),
      itemId: itemId,
      itemName: sarprasItems[itemIdx].name,
      borrowerId: loan.borrowerId ? String(loan.borrowerId).trim() : `borrower-${Date.now()}`,
      borrowerName: borrowerName,
      qty: reqQty,
      loanDate: loan.loanDate || new Date().toISOString().split('T')[0],
      status: "dipinjam",
      notes: String(loan.notes || "").trim(),
      createdAt: new Date().toISOString()
    };
    sarprasLoans.unshift(newLoan);

    saveState();
    res.json({ success: true, sarprasLoans, sarprasItems, loan: newLoan });
  });

  app.post("/api/sarpras/loans/:id/return", (req, res) => {
    const { id } = req.params;
    const loanIdx = sarprasLoans.findIndex(l => l.id === id);
    if (loanIdx === -1) {
      return res.status(404).json({ error: "Laporan pinjaman tidak ditemukan." });
    }

    if (sarprasLoans[loanIdx].status === 'kembali') {
      return res.status(400).json({ error: "Barang ini sudah berstatus dikembalikan." });
    }

    const itemIdx = sarprasItems.findIndex(i => i.id === sarprasLoans[loanIdx].itemId);
    if (itemIdx !== -1) {
      sarprasItems[itemIdx].availableQty = Math.min(
        sarprasItems[itemIdx].totalQty, 
        sarprasItems[itemIdx].availableQty + sarprasLoans[loanIdx].qty
      );
    }

    sarprasLoans[loanIdx].status = "kembali";
    sarprasLoans[loanIdx].returnDate = new Date().toISOString().split('T')[0];

    saveState();
    res.json({ success: true, sarprasLoans, sarprasItems });
  });

  app.delete("/api/sarpras/loans/:id", (req, res) => {
    const { id } = req.params;
    const loanIdx = sarprasLoans.findIndex(l => l.id === id);
    if (loanIdx === -1) {
      return res.status(404).json({ error: "Data peminjaman tidak ditemukan." });
    }

    const targetLoan = sarprasLoans[loanIdx];
    // If deleted while still borrowed, return qty to inventory
    if (targetLoan.status === 'dipinjam') {
      const itemIdx = sarprasItems.findIndex(i => i.id === targetLoan.itemId);
      if (itemIdx !== -1) {
        sarprasItems[itemIdx].availableQty = Math.min(
          sarprasItems[itemIdx].totalQty,
          sarprasItems[itemIdx].availableQty + targetLoan.qty
        );
      }
    }

    sarprasLoans.splice(loanIdx, 1);
    saveState();
    res.json({ success: true, sarprasLoans, sarprasItems });
  });

  // Real-time Event Streaming Endpoint (SSE)
  app.get("/api/notifications/stream", (req, res) => {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive"
    });

    const client = { id: Date.now(), res };
    sseClients.push(client);

    // Initial heartbeat
    res.write(`data: ${JSON.stringify({ type: "heartbeat", system: "online" })}\n\n`);

    req.on("close", () => {
      sseClients = sseClients.filter(c => c.id !== client.id);
    });
  });

  // Get current notifications
  app.get("/api/notifications", (req, res) => {
    res.json(notifications);
  });

  // Manual trigger broadcast notification
  app.post("/api/notifications/broadcast", (req, res) => {
    const { title, message, type, category, studentId } = req.body;
    const notif: RealtimeNotification = {
      id: `notif-bill-pub-${Date.now()}`,
      studentId: studentId ? String(studentId).trim() : undefined,
      title: title || "Tagihan Pembayaran Terbit 📢",
      message: message || "Tagihan pembayaran baru telah diterbitkan.",
      type: type || "payment",
      category: category || "pembayaran",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notif);
    res.json({ success: true, notification: notif });
  });

  // ==========================================
  // BendaHara (Treasurer) Endpoints
  // ==========================================

  // Helper to extract clean YYYY-MM-DD date string
  function getWIBDateString(dateInput?: string | Date | null): string {
    if (!dateInput) return new Date().toISOString().substring(0, 10);
    if (typeof dateInput === "string") {
      const trimmed = dateInput.trim();
      if (trimmed.includes("T")) {
        return trimmed.split("T")[0];
      }
      if (trimmed.length >= 10) {
        return trimmed.substring(0, 10);
      }
      return trimmed;
    }
    try {
      return dateInput.toISOString().substring(0, 10);
    } catch {
      return new Date().toISOString().substring(0, 10);
    }
  }

  // Get integrated treasurer ledger list of transactions
  app.get("/api/treasurer/transactions", (req, res) => {
    // 1. Get all paid SPP bills (Pastikan tagihan Bebas SPP karena kebijakan/mutasi/prestasi tidak masuk BKU pemasukan kas)
    const sppIntegrated = sppBills
      .filter(b =>
        b.status === 'paid' &&
        !b.achievementType &&
        !(b.orderId && b.orderId.toUpperCase().startsWith('ORD-WAIVED')) &&
        !(b.paymentMethod && b.paymentMethod.toLowerCase().includes('bebas spp'))
      )
      .map(b => {
        const student = students.find(s => s.id === b.studentId);
        return {
          id: `spp-int-${b.id}`,
          type: 'incoming' as const,
          category: 'SPP',
          amount: b.amount,
          description: `Pembayaran SPP Bulan ${b.month} ${b.year} - ${student?.name || 'Siswa'} (${student?.nis || ''})`,
          date: getWIBDateString(b.paidAt || new Date()),
          source: 'spp' as const,
          studentName: student?.name || 'Siswa',
          nis: student?.nis || '',
          orderId: b.orderId,
          noBukti: b.orderId || undefined,
          createdBy: b.paymentMethod || 'Manual Teller (Sekolah)'
        };
      });

    // 2. Get all successful savings transactions
    const actualSavingsIntegrated = savingsTransactions
      .filter(t => t.status === 'success')
      .map(t => {
        const student = students.find(s => s.id === t.studentId);
        const isDeposit = t.type === 'deposit';
        return {
          id: `sav-int-${t.id}`,
          type: (isDeposit ? 'incoming' : 'outgoing') as 'incoming' | 'outgoing',
          category: 'Tabungan',
          amount: t.amount,
          description: `${isDeposit ? 'Setoran' : 'Penarikan'} Tabungan Siswa - ${student?.name || 'Siswa'} (${student?.nis || ''})${t.notes ? `: ${t.notes}` : ''}`,
          date: getWIBDateString(t.createdAt || new Date()),
          source: 'savings' as const,
          studentName: student?.name || 'Siswa',
          nis: student?.nis || '',
          orderId: t.orderId,
          noBukti: t.orderId || undefined,
          createdBy: t.paymentMethod || 'Teller'
        };
      });

    // 2b. Calculate differences for virtual savings entries to align ledger with student total balances
    const virtualSavingsIntegrated: any[] = [];
    students.forEach(student => {
      const sBalance = Number(student.savingsBalance) || 0;
      if (sBalance > 0) {
        // Sum of actual deposits for this student
        const actualDeposits = savingsTransactions
          .filter(t => t.studentId === student.id && t.status === 'success' && t.type === 'deposit')
          .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
        
        // Sum of actual withdrawals for this student
        const actualWithdrawals = savingsTransactions
          .filter(t => t.studentId === student.id && t.status === 'success' && t.type === 'withdrawal')
          .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

        const diff = sBalance - (actualDeposits - actualWithdrawals);
        if (diff > 0) {
          virtualSavingsIntegrated.push({
            id: `sav-v-int-${student.id}`,
            type: 'incoming' as const,
            category: 'Tabungan',
            amount: diff,
            description: `Saldo Awal Tabungan Rill - ${student.name} (${student.nis || ''})`,
            date: '2026-06-15',
            source: 'savings' as const,
            studentName: student.name,
            nis: student.nis || '',
            createdBy: 'Penyamaan Saldo Awal'
          });
        } else if (diff < 0) {
          virtualSavingsIntegrated.push({
            id: `sav-v-int-${student.id}`,
            type: 'outgoing' as const,
            category: 'Tabungan',
            amount: Math.abs(diff),
            description: `Penyesuaian Saldo Tabungan Rill - ${student.name} (${student.nis || ''})`,
            date: '2026-06-15',
            source: 'savings' as const,
            studentName: student.name,
            nis: student.nis || '',
            createdBy: 'Penyamaan Saldo Awal'
          });
        }
      }
    });

    const savingsIntegrated = [...actualSavingsIntegrated, ...virtualSavingsIntegrated];

    // 2c. Get all paid miscellaneous bills
    const miscIntegrated = (miscBills || [])
      .filter(b => b.status === 'paid')
      .map(b => {
        const student = students.find(s => s.id === b.studentId);
        return {
          id: `misc-int-${b.id}`,
          type: 'incoming' as const,
          category: (b as any).category && (b as any).category.trim() ? (b as any).category : 'Iuran Lain',
          amount: b.amount,
          description: `${b.title} - ${student?.name || 'Siswa'} (${student?.nis || ''})`,
          date: getWIBDateString(b.paidAt || new Date()),
          source: 'custom' as const,
          studentName: student?.name || 'Siswa',
          nis: student?.nis || '',
          orderId: b.orderId,
          noBukti: b.orderId || undefined,
          createdBy: b.paymentMethod || 'Manual Teller (Sekolah)'
        };
      });

    // 2d. Get all paid SPMB Token / Registration Form payments
    const spmbTokenIntegrated = (spmbCandidates || [])
      .filter(c => c.tokenPaymentStatus === 'paid' && (Number(c.tokenAmount) || 50000) > 0)
      .map(c => ({
        id: `spmb-tok-${c.id}`,
        type: 'incoming' as const,
        category: 'Token SPMB Formulir',
        amount: Number(c.tokenAmount) || 50000,
        description: `Pembayaran Token Formulir SPMB (${c.sessionId ? c.sessionId.toUpperCase() : 'SPMB'}) - ${c.fullName} (NISN: ${c.nisn || '-'})`,
        date: getWIBDateString(c.tokenPaidAt || c.createdAt || new Date()),
        source: 'custom' as const,
        studentName: c.fullName,
        nis: c.nisn || '',
        orderId: c.tokenPaymentOrderId,
        noBukti: c.tokenPaymentOrderId || undefined,
        createdBy: c.tokenPaymentMethod || 'Midtrans (Online)'
      }));

    // 2e. Get all cash refunds for SPMB collective token (if any)
    const spmbRefundIntegrated = (spmbCandidates || [])
      .filter(c => c.collectiveRefundStatus === 'refunded' && (Number(c.collectiveRefundAmount) || 0) > 0)
      .map(c => ({
        id: `spmb-ref-${c.id}`,
        type: 'outgoing' as const,
        category: 'Token SPMB Formulir',
        amount: Number(c.collectiveRefundAmount) || 50000,
        description: `Pengembalian Tunai Token SPMB Kolektif - ${c.fullName} (NISN: ${c.nisn || '-'})${c.collectiveRefundRecipient ? ` [Penerima: ${c.collectiveRefundRecipient}]` : ''}`,
        date: getWIBDateString(c.collectiveRefundedAt || new Date()),
        source: 'custom' as const,
        studentName: c.fullName,
        nis: c.nisn || '',
        createdBy: c.collectiveRefundedBy || 'Kasir/Panitia SPMB'
      }));

    // 2f. Get all paid SPMB Re-registration (Daftar Ulang) payments
    const spmbReRegIntegrated = (spmbCandidates || [])
      .filter(c => c.reRegistrationStatus === 'paid' || c.reRegistrationPaid === true || (c as any).isReRegistered === true)
      .map(c => {
        const isSyahm = (c.nisn || '').trim() === '0156620618' || c.id === '0156620618' || c.id === 'spmb-cand-0156620618';
        const isNauraOrWardah =
          (c.nisn || '').trim() === '0158483548' ||
          (c.nisn || '').trim() === '0152892235' ||
          (c.fullName || '').toUpperCase().includes('NAURA ALMAIRA') ||
          (c.fullName || '').toUpperCase().includes('WARDAH ZAHIRA');
        const amt = isSyahm 
          ? 560000 
          : isNauraOrWardah
            ? 650000
            : ((Number(c.reRegistrationAmount) > 0 && Number(c.reRegistrationAmount) !== 1500000 && Number(c.reRegistrationAmount) !== 1100000)
                ? Number(c.reRegistrationAmount) 
                : (Number((c as any).totalReRegistrationPaid) > 0 && Number((c as any).totalReRegistrationPaid) !== 1500000 && Number((c as any).totalReRegistrationPaid) !== 1100000
                    ? Number((c as any).totalReRegistrationPaid) 
                    : Number((c as any).reRegistrationFee) || 560000));
        return {
          id: `spmb-rereg-${c.id}`,
          type: 'incoming' as const,
          category: 'SPMB DAFTAR ULANG',
          amount: amt,
          description: `Pembayaran Daftar Ulang SPMB (${c.sessionId ? c.sessionId.toUpperCase() : 'SPMB'}) - ${c.fullName} (NISN: ${c.nisn || '-'})`,
          date: getWIBDateString(c.reRegistrationPaidAt || new Date()),
          source: 'custom' as const,
          studentName: c.fullName,
          nis: c.nisn || '',
          orderId: c.reRegistrationOrderId,
          noBukti: c.reRegistrationOrderId || undefined,
          createdBy: c.reRegistrationPaymentMethod || 'Midtrans (Online)'
        };
      })
      .filter(item => item.amount > 0);

    // 3. Merged transactions - Filter out any manually logged misc/auto payments to avoid double counting
    const filteredTreasurerTransactions = treasurerTransactions.filter(t => {
      const idLower = (t.id || "").toLowerCase();
      const catLower = (t.category || "").toLowerCase().trim();
      const descLower = (t.description || "").toLowerCase();
      const orderId = (t.orderId || "").toUpperCase();
      const createdByLower = (t.createdBy || "").toLowerCase();

      if (idLower.startsWith("tx-misc-") || idLower.startsWith("tx-midtrans-")) return false;
      if (idLower.startsWith("trx-spmb-")) return false;
      if (descLower.includes("krishna") && (descLower.includes("token") || descLower.includes("daftar ulang"))) return false;

      // Never filter out manual Treasurer bookkeeping transactions (tx-bnd-*, tx-kop-*, tx-sal-*, or outgoing expenses)
      const isManualTreasurerEntry =
        idLower.startsWith("tx-bnd-") ||
        idLower.startsWith("tx-kop-") ||
        idLower.startsWith("tx-sal-") ||
        t.type === "outgoing" ||
        createdByLower === "bendahara";

      if (!isManualTreasurerEntry && t.category === "Operasional" && descLower.startsWith("pembayaran ") && (t.studentName || t.nis)) {
        return false;
      }

      if (
        catLower === "spp siswa" || 
        catLower === "tagihan non-spp" || 
        catLower === "spmb siswa baru" || 
        catLower === "daftar ulang siswa baru" || 
        catLower === "spmb - token formulir" || 
        catLower === "spmb - daftar ulang" || 
        catLower === "spmb - daftar ulang & seragam" || 
        catLower === "spmb daftar ulang & seragam" || 
        catLower === "spmb formulir" || 
        catLower === "spp" || 
        catLower === "tabungan"
      ) return false;
      if (catLower.includes("midtrans") || catLower.includes("transaksi online")) return false;
      if (
        orderId.startsWith("SPP-") || 
        orderId.startsWith("MISC-") || 
        orderId.startsWith("SPMB-") || 
        orderId.startsWith("MIDTRANS-REPORT") || 
        orderId.startsWith("P7") || 
        orderId.startsWith("P8") || 
        orderId.startsWith("P6") || 
        orderId.startsWith("P5")
      ) return false;
      if (!isManualTreasurerEntry && createdByLower.includes("midtrans")) return false;
      return true;
    });

    const mergedMap = new Map<string, TreasurerTransaction>();
    const seenOrderIds = new Set<string>();

    const allIntegrated = [
      ...sppIntegrated,
      ...savingsIntegrated,
      ...miscIntegrated,
      ...spmbTokenIntegrated,
      ...spmbRefundIntegrated,
      ...spmbReRegIntegrated
    ];

    allIntegrated.forEach(item => {
      mergedMap.set(item.id, item as any);
      if (item.orderId) {
        seenOrderIds.add(item.orderId.toUpperCase());
      }
    });

    filteredTreasurerTransactions.forEach(item => {
      if (item.orderId && seenOrderIds.has(item.orderId.toUpperCase())) {
        return; // Skip duplicate manual entry
      }
      if (!mergedMap.has(item.id)) {
        mergedMap.set(item.id, item);
      }
    });

    const merged = Array.from(mergedMap.values());

    // Sort by date descending
    merged.sort((a, b) => b.date.localeCompare(a.date));

    res.json(merged);
  });


  // Endpoint to purge all auto-reconciliation records & categories
  app.post("/api/treasurer/purge-auto-reconciliation", (req, res) => {
    try {
      const result = purgeMidtransAutoReconciliation();
      res.json({
        success: true,
        message: `Berhasil menghapus ${result.treasurerPurged} entri BKU auto-rekonsiliasi, ${result.savingsPurged} entri tabungan auto-rekonsiliasi, dan ${result.categoriesPurged} kategori pos yang dibuat secara otomatis.`,
        ...result
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || String(err) });
    }
  });

  // Categories synchronization endpoints for Treasurer (POS Budget)
  app.get("/api/treasurer/categories", (req, res) => {
    const defaultCats = [
      { name: 'Operasional', type: 'outgoing' },
      { name: 'Gaji Guru', type: 'outgoing' },
      { name: 'Token SPMB Formulir', type: 'both' },
      { name: 'SPMB DAFTAR ULANG', type: 'both' },
      { name: 'Pembangunan', type: 'outgoing' },
      { name: 'Ujian', type: 'outgoing' },
      { name: 'HUT RI 81 2026', type: 'both' },
      { name: 'JARIYAH', type: 'incoming' },
      { name: 'SPARIFDA MART', type: 'both' },
      { name: 'MPLS 2026', type: 'both' },
      { name: 'Lain-lain', type: 'outgoing' },
      { name: 'Mantenance Aplikasi', type: 'outgoing' },
      { name: 'Utama', type: 'both' }
    ];

    const rawList = Array.isArray(treasurerConfig.categories) && treasurerConfig.categories.length > 0
      ? treasurerConfig.categories
      : defaultCats;

    // Filter out any unwanted categories
    const cleaned = rawList.filter((c: any) => {
      const name = typeof c === 'string' ? c : c.name || '';
      const nl = name.toLowerCase().trim();
      return !nl.includes("midtrans") &&
             !nl.includes("transaksi online") &&
             nl !== "spp siswa" &&
             nl !== "tagihan non-spp" &&
             nl !== "spmb siswa baru" &&
             nl !== "daftar ulang siswa baru" &&
             nl !== "spmb - token formulir" &&
             nl !== "spmb - daftar ulang" &&
             nl !== "spmb - daftar ulang & seragam" &&
             nl !== "spmb daftar ulang & seragam" &&
             nl !== "spmb formulir" &&
             nl !== "spp" &&
             nl !== "tabungan";
    });

    if (!cleaned.some((c: any) => (typeof c === 'string' ? c : c.name || '').toLowerCase().trim() === 'token spmb formulir')) {
      cleaned.push({ name: 'Token SPMB Formulir', type: 'both' });
    }
    if (!cleaned.some((c: any) => (typeof c === 'string' ? c : c.name || '').toLowerCase().trim() === 'spmb daftar ulang')) {
      cleaned.push({ name: 'SPMB DAFTAR ULANG', type: 'both' });
    }

    res.json({ success: true, categories: cleaned });
  });

  app.post("/api/treasurer/categories", async (req, res) => {
    const { categories } = req.body;
    if (!Array.isArray(categories)) {
      return res.status(400).json({ error: "Format daftar kategori POS tidak valid." });
    }
    
    // Clean categories
    const cleaned = categories.filter((c: any) => {
      const name = typeof c === 'string' ? c : c.name || '';
      const nl = name.toLowerCase().trim();
      return !nl.includes("midtrans") &&
             !nl.includes("transaksi online") &&
             nl !== "spp siswa" &&
             nl !== "tagihan non-spp" &&
             nl !== "spmb siswa baru" &&
             nl !== "daftar ulang siswa baru" &&
             nl !== "spmb - token formulir" &&
             nl !== "spmb - daftar ulang" &&
             nl !== "spmb - daftar ulang & seragam" &&
             nl !== "spmb daftar ulang & seragam" &&
             nl !== "spmb formulir" &&
             nl !== "spp" &&
             nl !== "tabungan";
    });

    if (!cleaned.some((c: any) => (typeof c === 'string' ? c : c.name || '').toLowerCase().trim() === 'token spmb formulir')) {
      cleaned.push({ name: 'Token SPMB Formulir', type: 'both' });
    }
    if (!cleaned.some((c: any) => (typeof c === 'string' ? c : c.name || '').toLowerCase().trim() === 'spmb daftar ulang')) {
      cleaned.push({ name: 'SPMB DAFTAR ULANG', type: 'both' });
    }

    treasurerConfig.categories = cleaned;
    saveConfigToMysql("treasurerConfig", treasurerConfig).catch(() => {});
    saveState();
    res.json({ success: true, categories: treasurerConfig.categories });
  });

  // Dedicated instant bi-directional sync endpoint for Bendahara
  app.get("/api/treasurer/sync", async (req, res) => {
    try {
      // Pull latest from MySQL
      const pullRes = await pullDataFromMysql();
      if (pullRes.success && pullRes.data) {
        applyDataFromMysql(pullRes.data);
        return res.json({
          success: true,
          status: "connected",
          count: treasurerTransactions.length,
          lastSync: new Date().toISOString(),
          message: `Berhasil sinkronisasi langsung dari database MySQL (${treasurerTransactions.length} mutasi kas, ${students.length} siswa).`
        });
      }
      res.json({
        success: true,
        status: mysqlDatabaseStatus === "ONLINE" ? "connected" : "local",
        count: treasurerTransactions.length,
        lastSync: lastMysqlSyncTime || new Date().toISOString(),
        message: `Status database MySQL: ${mysqlDatabaseStatus}`
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || "Gagal sinkronisasi data bendahara" });
    }
  });

  // Create manual bookkeeping transaction
  app.post("/api/treasurer/transactions/transfer", async (req, res) => {
    const { sourceCategory, targetCategory, amount, description, date } = req.body;
    if (!sourceCategory || !targetCategory || !amount || !description || !date) {
      return res.status(400).json({ error: "Semua field transfer wajib diisi secara lengkap." });
    }
    if (sourceCategory === targetCategory) {
      return res.status(400).json({ error: "POS anggaran sumber dan tujuan tidak boleh sama." });
    }
    const transferAmount = Number(amount) || 0;
    if (transferAmount <= 0) {
      return res.status(400).json({ error: "Jumlah transfer harus lebih besar dari Rp 0." });
    }

    const timestamp = Date.now();
    const sourceTx: TreasurerTransaction = {
      id: `tx-bnd-tr-out-${timestamp}`,
      type: "outgoing",
      category: String(sourceCategory),
      amount: transferAmount,
      description: `[Transfer POS] Ke POS ${targetCategory} : ${String(description)}`,
      date: String(date),
      source: "custom",
      createdBy: "bendahara",
      recipientName: `POS ${targetCategory}`
    };

    const targetTx: TreasurerTransaction = {
      id: `tx-bnd-tr-in-${timestamp}`,
      type: "incoming",
      category: String(targetCategory),
      amount: transferAmount,
      description: `[Transfer POS] Dari POS ${sourceCategory} : ${String(description)}`,
      date: String(date),
      source: "custom",
      createdBy: "bendahara",
      recipientName: `Dari POS ${sourceCategory}`
    };

    treasurerTransactions.push(sourceTx, targetTx);
    saveState();
    await Promise.all([
      persistEntity("treasurerTransactions", sourceTx).catch(err => console.error("Error persisting source transfer tx to MySQL:", err)),
      persistEntity("treasurerTransactions", targetTx).catch(err => console.error("Error persisting target transfer tx to MySQL:", err))
    ]);
    res.json({ success: true, sourceTransaction: sourceTx, targetTransaction: targetTx });
  });

  // Create manual bookkeeping transaction
  app.post("/api/treasurer/transactions", async (req, res) => {
    let { type, category, amount, description, date, recipientName, fundingSource, paymentMethod, kodeRekening, noBukti } = req.body;
    
    // Parse amount robustly by removing all non-digits (e.g., "50.000", "Rp 50,000" -> 50000)
    let parsedAmount = 0;
    if (amount !== undefined && amount !== null) {
      if (typeof amount === 'number') {
        parsedAmount = amount;
      } else {
        const cleanedStr = String(amount).replace(/[^0-9]/g, '');
        parsedAmount = Number(cleanedStr) || 0;
      }
    }

    const missingFields: string[] = [];
    if (!type) missingFields.push("Tipe Arus Keuangan (pemasukan/pengeluaran)");
    if (!category) missingFields.push("Kategori POS BUDGET");
    if (!parsedAmount || parsedAmount <= 0) missingFields.push("Nominal/Jumlah");
    if (!description || !description.trim()) missingFields.push("Deskripsi");
    if (!date) missingFields.push("Tanggal");

    if (missingFields.length > 0) {
      return res.status(400).json({ error: `Gagal menyimpan: Kolom berikut wajib diisi dengan benar: ${missingFields.join(', ')}.` });
    }

    const newTx: TreasurerTransaction = {
      id: `tx-bnd-${Date.now()}`,
      type: type as 'incoming' | 'outgoing',
      category: String(category).trim(),
      amount: parsedAmount,
      description: String(description).trim(),
      date: String(date).trim(),
      source: 'custom' as const,
      createdBy: 'bendahara',
      recipientName: recipientName ? String(recipientName).trim() : undefined,
      fundingSource: fundingSource ? String(fundingSource).trim() : undefined,
      paymentMethod: paymentMethod === 'bank' ? 'bank' : 'kas',
      kodeRekening: kodeRekening ? String(kodeRekening).trim() : undefined,
      noBukti: noBukti ? String(noBukti).trim() : undefined
    };

    treasurerTransactions.push(newTx);
    saveState();
    await persistEntity("treasurerTransactions", newTx).catch(err => console.error("Error persisting treasurerTransaction to MySQL:", err));
    res.json({ success: true, transaction: newTx });
  });

  // Update manual bookkeeping transaction
  app.put("/api/treasurer/transactions/:id", async (req, res) => {
    let { type, category, amount, description, date, recipientName, fundingSource, paymentMethod, kodeRekening, noBukti } = req.body;
    const { id } = req.params;

    const txIndex = treasurerTransactions.findIndex(t => t.id === id);
    if (txIndex === -1) {
      return res.status(404).json({ error: "Transaksi manual tidak ditemukan." });
    }

    // Parse amount robustly if provided
    let parsedAmount = treasurerTransactions[txIndex].amount;
    if (amount !== undefined && amount !== null) {
      if (typeof amount === 'number') {
        parsedAmount = amount;
      } else {
        const cleanedStr = String(amount).replace(/[^0-9]/g, '');
        parsedAmount = Number(cleanedStr) || 0;
      }
    }

    const updatedTx = {
      ...treasurerTransactions[txIndex],
      type: type ? (type as 'incoming' | 'outgoing') : treasurerTransactions[txIndex].type,
      category: category ? String(category).trim() : treasurerTransactions[txIndex].category,
      amount: parsedAmount,
      description: description ? String(description).trim() : treasurerTransactions[txIndex].description,
      date: date ? String(date).trim() : treasurerTransactions[txIndex].date,
      recipientName: recipientName !== undefined ? (recipientName ? String(recipientName).trim() : undefined) : treasurerTransactions[txIndex].recipientName,
      fundingSource: fundingSource !== undefined ? (fundingSource ? String(fundingSource).trim() : undefined) : treasurerTransactions[txIndex].fundingSource,
      paymentMethod: paymentMethod !== undefined ? (paymentMethod === 'bank' ? 'bank' : 'kas') : treasurerTransactions[txIndex].paymentMethod,
      kodeRekening: kodeRekening !== undefined ? (kodeRekening ? String(kodeRekening).trim() : undefined) : treasurerTransactions[txIndex].kodeRekening,
      noBukti: noBukti !== undefined ? (noBukti ? String(noBukti).trim() : undefined) : treasurerTransactions[txIndex].noBukti
    };

    treasurerTransactions[txIndex] = updatedTx;
    saveState();
    await persistEntity("treasurerTransactions", updatedTx).catch(err => console.error("Error updating treasurerTransaction in MySQL:", err));
    res.json({ success: true, transaction: updatedTx });
  });

  // Delete manual bookkeeping transaction
  app.delete("/api/treasurer/transactions/:id", async (req, res) => {
    const { id } = req.params;
    const txIndex = treasurerTransactions.findIndex(t => t.id === id);
    if (txIndex === -1) {
      return res.status(404).json({ error: "Transaksi manual tidak ditemukan." });
    }

    treasurerTransactions.splice(txIndex, 1);
    saveState();
    await removeEntity("treasurerTransactions", id).catch(err => console.error("Error deleting treasurerTransaction from MySQL:", err));
    res.json({ success: true, message: "Transaksi berhasil dihapus." });
  });

  // --- SALARY ENDPOINTS FOR TEACHERS (Penggajian Guru: Mapel dan Wali) ---
  app.get("/api/treasurer/salary-config", async (req, res) => {
    try {
      const mysqlCfg = await getConfigFromMysql("salaryConfig");
      if (mysqlCfg && typeof mysqlCfg === "object") {
        Object.assign(salaryConfig, mysqlCfg);
      }
    } catch (_) {}
    res.json(salaryConfig);
  });

  app.post("/api/treasurer/salary-config", async (req, res) => {
    const { baseSalaryHomeroom, baseSalarySubject, homeroomAllowanceRate, journalRate, defaultTunjanganMasaKerja, defaultPotonganDanaSosial } = req.body;
    
    salaryConfig = {
      baseSalaryHomeroom: Number(baseSalaryHomeroom) || 0,
      baseSalarySubject: Number(baseSalarySubject) || 0,
      homeroomAllowanceRate: Number(homeroomAllowanceRate) || 0,
      journalRate: Number(journalRate) || 0,
      defaultTunjanganMasaKerja: Number(defaultTunjanganMasaKerja) || 0,
      defaultPotonganDanaSosial: Number(defaultPotonganDanaSosial) || 0
    };

    await saveConfigToMysql("salaryConfig", salaryConfig).catch(() => {});
    saveState();
    res.json({ success: true, salaryConfig });
  });

  app.get("/api/treasurer/salaries", (req, res) => {
    res.json(teacherSalaries);
  });

  app.post("/api/treasurer/salaries/generate", (req, res) => {
    const { month } = req.body; // e.g., "2026-06"
    if (!month) {
      return res.status(400).json({ error: "Bulan harus ditentukan (Format: YYYY-MM)." });
    }

    let generatedCount = 0;
    let skippedCount = 0;

    // 1. Homeroom Teachers
    homeroomTeachers.forEach(ht => {
      // Check if already has a salary record for this month
      const existing = teacherSalaries.find(ts => ts.teacherId === ht.id && ts.month === month);
      if (existing) {
        if (existing.status === 'paid') {
          skippedCount++;
          return; // Skip paid salaries
        } else {
          // Update unpaid
          existing.baseSalary = salaryConfig.baseSalaryHomeroom;
          existing.homeroomAllowance = salaryConfig.homeroomAllowanceRate;
          existing.journalCount = 0;
          existing.journalRate = 0;
          existing.tunjanganMasaKerja = existing.tunjanganMasaKerja !== undefined ? Number(existing.tunjanganMasaKerja) : (salaryConfig.defaultTunjanganMasaKerja || 0);
          existing.vakasi = existing.vakasi !== undefined ? Number(existing.vakasi) : 0;
          existing.potonganDanaSosial = existing.potonganDanaSosial !== undefined ? Number(existing.potonganDanaSosial) : (salaryConfig.defaultPotonganDanaSosial || 0);
          existing.potonganAbsen = existing.potonganAbsen !== undefined ? Number(existing.potonganAbsen) : 0;
          existing.potonganLain = existing.potonganLain !== undefined ? Number(existing.potonganLain) : 0;
          
          existing.totalAmount = existing.baseSalary + existing.homeroomAllowance + existing.tunjanganMasaKerja + existing.vakasi + existing.otherAllowance - (existing.potonganDanaSosial + existing.potonganAbsen + existing.potonganLain);
          generatedCount++;
          return;
        }
      }

      // Create new
      const defaultTMK = salaryConfig.defaultTunjanganMasaKerja || 0;
      const defaultSoc = salaryConfig.defaultPotonganDanaSosial || 0;
      const newSalary: TeacherSalary = {
        id: `sal-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        teacherId: ht.id,
        teacherName: ht.name,
        teacherType: 'homeroom',
        month,
        baseSalary: salaryConfig.baseSalaryHomeroom,
        homeroomAllowance: salaryConfig.homeroomAllowanceRate,
        journalCount: 0,
        journalRate: 0,
        tunjanganMasaKerja: defaultTMK,
        vakasi: 0,
        potonganDanaSosial: defaultSoc,
        potonganAbsen: 0,
        potonganLain: 0,
        otherAllowance: 0,
        deductions: 0,
        totalAmount: salaryConfig.baseSalaryHomeroom + salaryConfig.homeroomAllowanceRate + defaultTMK - defaultSoc,
        status: 'unpaid',
        createdAt: new Date().toISOString()
      };
      teacherSalaries.push(newSalary);
      generatedCount++;
    });

    // 2. Subject Teachers
    subjectTeachers.forEach(st => {
      // Calculate teaching journals count in this month
      const journalsThisMonth = teachingJournals.filter(j => {
        if (j.teacherId !== st.id) return false;
        // Check if journal date matches YYYY-MM
        return j.date && j.date.startsWith(month);
      });
      const journalCount = journalsThisMonth.length;
      const journalPay = journalCount * salaryConfig.journalRate;

      const existing = teacherSalaries.find(ts => ts.teacherId === st.id && ts.month === month);
      if (existing) {
        if (existing.status === 'paid') {
          skippedCount++;
          return; // Skip paid salaries
        } else {
          // Update unpaid
          existing.baseSalary = salaryConfig.baseSalarySubject;
          existing.homeroomAllowance = 0;
          existing.journalCount = journalCount;
          existing.journalRate = salaryConfig.journalRate;
          existing.tunjanganMasaKerja = existing.tunjanganMasaKerja !== undefined ? Number(existing.tunjanganMasaKerja) : (salaryConfig.defaultTunjanganMasaKerja || 0);
          existing.vakasi = journalPay;
          existing.potonganDanaSosial = existing.potonganDanaSosial !== undefined ? Number(existing.potonganDanaSosial) : (salaryConfig.defaultPotonganDanaSosial || 0);
          existing.potonganAbsen = existing.potonganAbsen !== undefined ? Number(existing.potonganAbsen) : 0;
          existing.potonganLain = existing.potonganLain !== undefined ? Number(existing.potonganLain) : 0;
          
          existing.totalAmount = existing.baseSalary + existing.homeroomAllowance + existing.tunjanganMasaKerja + existing.vakasi + existing.otherAllowance - (existing.potonganDanaSosial + existing.potonganAbsen + existing.potonganLain);
          generatedCount++;
          return;
        }
      }

      // Create new
      const defaultTMK = salaryConfig.defaultTunjanganMasaKerja || 0;
      const defaultSoc = salaryConfig.defaultPotonganDanaSosial || 0;
      const newSalary: TeacherSalary = {
        id: `sal-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        teacherId: st.id,
        teacherName: st.name,
        teacherType: 'subject_teacher',
        month,
        baseSalary: salaryConfig.baseSalarySubject,
        homeroomAllowance: 0,
        journalCount,
        journalRate: salaryConfig.journalRate,
        tunjanganMasaKerja: defaultTMK,
        vakasi: journalPay,
        potonganDanaSosial: defaultSoc,
        potonganAbsen: 0,
        potonganLain: 0,
        otherAllowance: 0,
        deductions: 0,
        totalAmount: salaryConfig.baseSalarySubject + defaultTMK + journalPay - defaultSoc,
        status: 'unpaid',
        createdAt: new Date().toISOString()
      };
      teacherSalaries.push(newSalary);
      generatedCount++;
    });

    saveState();
    persistEntities("teacherSalaries", teacherSalaries).catch(err => console.error("Error persisting generated salaries to MySQL:", err));
    res.json({ success: true, message: `Berhasil generate ${generatedCount} data gaji. (${skippedCount} sudah dibayar & dilewati).`, salaries: teacherSalaries });
  });

  app.put("/api/treasurer/salaries/:id", (req, res) => {
    const { id } = req.params;
    const { 
      baseSalary, 
      homeroomAllowance, 
      tunjanganMasaKerja, 
      vakasi, 
      potonganDanaSosial, 
      potonganAbsen, 
      potonganLain, 
      otherAllowance, 
      deductions, 
      notes 
    } = req.body;

    const salIndex = teacherSalaries.findIndex(s => s.id === id);
    if (salIndex === -1) {
      return res.status(404).json({ error: "Data gaji tidak ditemukan." });
    }

    const sal = teacherSalaries[salIndex];
    if (sal.status === 'paid') {
      return res.status(400).json({ error: "Gaji yang sudah dibayar tidak dapat diedit." });
    }

    sal.baseSalary = baseSalary !== undefined ? Number(baseSalary) : sal.baseSalary;
    sal.homeroomAllowance = homeroomAllowance !== undefined ? Number(homeroomAllowance) : sal.homeroomAllowance;
    sal.tunjanganMasaKerja = tunjanganMasaKerja !== undefined ? Number(tunjanganMasaKerja) : (sal.tunjanganMasaKerja || 0);
    sal.vakasi = vakasi !== undefined ? Number(vakasi) : (sal.vakasi !== undefined ? sal.vakasi : (sal.journalCount * sal.journalRate));
    sal.potonganDanaSosial = potonganDanaSosial !== undefined ? Number(potonganDanaSosial) : (sal.potonganDanaSosial || 0);
    sal.potonganAbsen = potonganAbsen !== undefined ? Number(potonganAbsen) : (sal.potonganAbsen || 0);
    sal.potonganLain = potonganLain !== undefined ? Number(potonganLain) : (sal.potonganLain || 0);
    sal.otherAllowance = otherAllowance !== undefined ? Number(otherAllowance) : sal.otherAllowance;
    sal.deductions = deductions !== undefined ? Number(deductions) : sal.deductions;
    sal.notes = notes !== undefined ? String(notes) : sal.notes;

    // Recalculate
    sal.totalAmount = sal.baseSalary + sal.homeroomAllowance + sal.tunjanganMasaKerja + sal.vakasi + sal.otherAllowance - (sal.potonganDanaSosial + sal.potonganAbsen + sal.potonganLain);

    saveState();
    persistEntity("teacherSalaries", sal).catch(err => console.error("Error persisting updated salary to MySQL:", err));
    res.json({ success: true, salary: sal });
  });

  app.post("/api/treasurer/salaries/:id/pay", async (req, res) => {
    const { id } = req.params;
    const salIndex = teacherSalaries.findIndex(s => s.id === id);
    if (salIndex === -1) {
      return res.status(404).json({ error: "Data gaji tidak ditemukan." });
    }

    const sal = teacherSalaries[salIndex];
    if (sal.status === 'paid') {
      return res.status(400).json({ error: "Gaji sudah berstatus dibayar." });
    }

    // Mark as paid
    sal.status = 'paid';
    sal.paymentDate = new Date().toISOString().split('T')[0];

    // INTEGRATE: Record OUTGOING transaction in cash ledger
    const [year, monthNum] = sal.month.split('-');
    const monthNames = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
    const monthStr = monthNames[parseInt(monthNum, 10) - 1] || sal.month;
    const roleStr = sal.teacherType === 'homeroom' ? 'Wali Kelas' : 'Guru Mapel';

    const newTx: TreasurerTransaction = {
      id: `tx-sal-${Date.now()}`,
      type: 'outgoing',
      category: 'Gaji Guru',
      amount: sal.totalAmount,
      description: `Pembayaran Gaji ${sal.teacherName} (${roleStr}) - Periode ${monthStr} ${year}`,
      date: new Date().toISOString().split('T')[0],
      source: 'custom',
      createdBy: 'bendahara',
      recipientName: sal.teacherName
    };

    treasurerTransactions.push(newTx);
    saveState();
    await Promise.all([
      persistEntity("teacherSalaries", sal).catch(err => console.error("Error persisting paid salary to MySQL:", err)),
      persistEntity("treasurerTransactions", newTx).catch(err => console.error("Error persisting salary expense tx to MySQL:", err))
    ]);

    // Broadcast notification
    const notification: RealtimeNotification = {
      id: `notif-sal-paid-${sal.id}`,
      title: "Gaji Dibayarkan",
      message: `Gaji ${sal.teacherName} untuk periode ${monthStr} ${year} sebesar Rp ${sal.totalAmount.toLocaleString('id-ID')} telah dibayarkan.`,
      type: "success",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, salary: sal, transaction: newTx });
  });

  app.delete("/api/treasurer/salaries/:id", async (req, res) => {
    const { id } = req.params;
    const salIndex = teacherSalaries.findIndex(s => s.id === id);
    if (salIndex === -1) {
      return res.status(404).json({ error: "Data gaji tidak ditemukan." });
    }

    const sal = teacherSalaries[salIndex];
    if (sal.status === 'paid') {
      return res.status(400).json({ error: "Gaji yang sudah dibayar tidak dapat dihapus." });
    }

    teacherSalaries.splice(salIndex, 1);
    saveState();
    await removeEntity("teacherSalaries", id).catch(err => console.error("Error removing salary from MySQL:", err));
    res.json({ success: true, message: "Data gaji berhasil dihapus." });
  });

  // ==========================================
  // Modular MySQL & phpMyAdmin Router for Treasurer
  // ==========================================
  app.use("/api/treasurer", createMysqlRouter({
    getFullSnapshot: () => buildFullBackupSnapshot(),
    getStudents: () => students,
    getTransactions: () => treasurerTransactions,
    getSppBills: () => sppBills,
    getSalaries: () => teacherSalaries,
    getSavings: () => savingsTransactions,
    getMiscBills: () => miscBills,
    applyLoadedData: (pulled) => applyDataFromMysql(pulled),
    onStatusChange: (status, err) => {
      mysqlDatabaseStatus = status;
      mysqlDatabaseError = err || null;
      dbSyncStatus = status === "ONLINE" ? "DATABASE MYSQL ONLINE" : "DATABASE MYSQL OFFLINE";
      dbSyncError = mysqlDatabaseError;
      if (status === "ONLINE") {
        lastMysqlSyncTime = new Date().toISOString();
        lastSyncTime = lastMysqlSyncTime;
      }
    }
  }));

  // Get active students
  app.get("/api/students", (req, res) => {
    res.json(students);
  });

  // Get all SPP bills (for Admin purposes)
  app.get("/api/admin/all-bills", (req, res) => {
    res.json(sppBills);
  });

  // Get all miscellaneous bills
  app.get("/api/misc-bills", (req, res) => {
    res.json(miscBills);
  });

  // Create miscellaneous bills (single, class, grade, or all, optional monthly, optional flexible installment)
  app.post("/api/admin/create-misc-bill", (req, res) => {
    const { studentId, targetType, targetClass, targetValue, title, amount, isMonthly, month, months, selectedMonths, allowInstallment } = req.body;
    if (!title || !amount || Number(amount) <= 0) {
      return res.status(400).json({ error: "Judul tagihan dan jumlah pembayaran harus diisi dengan benar." });
    }

    let targets: Student[] = [];
    if (targetType === "single") {
      const idToFind = studentId || targetValue;
      const s = students.find(x => x.id === idToFind);
      if (s) targets.push(s);
    } else if (targetType === "class") {
      const classToFind = targetClass || targetValue;
      targets = students.filter(x => x.class === classToFind);
    } else if (targetType === "grade") {
      const gradeToFind = (targetValue || "").trim().toUpperCase();

      const getGradeLevel = (className: string): string => {
        if (!className) return "";
        const clean = className.trim().toUpperCase();
        const romans = ["VIII", "VII", "XII", "XI", "IX", "X"];
        for (const r of romans) {
          if (clean === r || clean.startsWith(r + "-") || clean.startsWith(r + " ") || clean.startsWith(r)) {
            return r;
          }
        }
        const digitMatch = clean.match(/^(\d+)/);
        if (digitMatch) {
          return digitMatch[1];
        }
        return clean.split(/[- ]/)[0] || clean;
      };

      targets = students.filter(x => {
        if (!x.class) return false;
        return getGradeLevel(x.class) === gradeToFind;
      });
    } else if (targetType === "all") {
      targets = [...students];
    }

    if (targets.length === 0) {
      return res.status(404).json({ error: "Siswa penerima tagihan tidak ditemukan." });
    }

    const monthList: string[] = isMonthly
      ? (Array.isArray(selectedMonths) && selectedMonths.length > 0
          ? selectedMonths
          : Array.isArray(months) && months.length > 0
          ? months
          : month ? [month] : [])
      : [];

    const newBills: MiscBill[] = [];
    const timestampStr = Date.now();

    if (isMonthly && monthList.length > 0) {
      targets.forEach((s, sIdx) => {
        monthList.forEach((m, mIdx) => {
          const fullTitle = title.trim().toLowerCase().includes(m.toLowerCase())
            ? title.trim()
            : `${title.trim()} (${m})`;

          const bill: MiscBill = {
            id: `misc-std-${s.id}-${timestampStr}-${sIdx}-${mIdx}`,
            studentId: s.id,
            title: fullTitle,
            amount: Number(amount),
            status: "unpaid",
            createdAt: new Date().toISOString(),
            isMonthly: true,
            month: m,
            allowInstallment: Boolean(allowInstallment),
            paidAmount: 0
          };
          miscBills.push(bill);
          newBills.push(bill);
        });
      });

      const targetLabel =
        targetType === "single" && targets[0]
          ? `Siswa ${targets[0].name} (Kelas ${targets[0].class})`
          : targetType === "class"
          ? `Kelas ${targetClass || targetValue}`
          : targetType === "grade"
          ? `Tingkat Kelas ${targetValue}`
          : "Seluruh Siswa";

      // Tagihan Terbit: Notifikasi disiarkan untuk semuanya
      const notification: RealtimeNotification = {
        id: `notif-misc-pub-${timestampStr}`,
        title: `Tagihan Pembayaran Lain-lain Terbit 📢`,
        message: `Telah terbit tagihan bulanan baru "${title.trim()}" (${monthList.join(", ")}) sebesar Rp ${Number(amount).toLocaleString("id-ID")} per bulan (${targetLabel}). Silakan cek menu Tagihan Lain-lain.`,
        type: "payment",
        category: "pembayaran",
        createdAt: new Date().toISOString()
      };
      broadcastNotification(notification);
    } else {
      targets.forEach((s, idx) => {
        const bill: MiscBill = {
          id: `misc-std-${s.id}-${timestampStr}-${idx}`,
          studentId: s.id,
          title: title.trim(),
          amount: Number(amount),
          status: "unpaid",
          createdAt: new Date().toISOString(),
          isMonthly: Boolean(isMonthly),
          month: month || undefined,
          allowInstallment: Boolean(allowInstallment),
          paidAmount: 0
        };
        miscBills.push(bill);
        newBills.push(bill);
      });

      const targetLabel =
        targetType === "single" && targets[0]
          ? `Siswa ${targets[0].name} (Kelas ${targets[0].class})`
          : targetType === "class"
          ? `Kelas ${targetClass || targetValue}`
          : targetType === "grade"
          ? `Tingkat Kelas ${targetValue}`
          : "Seluruh Siswa";

      // Tagihan Terbit: Notifikasi disiarkan untuk semuanya
      const notification: RealtimeNotification = {
        id: `notif-misc-pub-${timestampStr}`,
        title: `Tagihan Pembayaran Lain-lain Terbit 📢`,
        message: `Telah terbit tagihan pembayaran baru "${title.trim()}" sebesar Rp ${Number(amount).toLocaleString("id-ID")} (${targetLabel}). Silakan cek menu Tagihan Lain-lain.`,
        type: "payment",
        category: "pembayaran",
        createdAt: new Date().toISOString()
      };
      broadcastNotification(notification);
    }

    saveState();
    if (newBills.length > 0) {
      persistEntities("miscBills", newBills).catch(err => console.error("Error persisting new miscBills to MySQL:", err));
    }
    res.json({ success: true, count: newBills.length, bills: newBills });
  });

  // Delete a miscellaneous bill
  app.post("/api/admin/delete-misc-bill", (req, res) => {
    const { billId } = req.body;
    const index = miscBills.findIndex(b => b.id === billId);
    if (index === -1) {
      return res.status(404).json({ error: "Tagihan tidak ditemukan." });
    }
    const bill = miscBills[index];
    if (bill.status === "paid") {
      return res.status(400).json({ error: "Tagihan yang sudah dibayar tidak dapat dihapus." });
    }
    miscBills.splice(index, 1);
    saveState();
    removeEntity("miscBills", billId).catch(err => console.error("Error deleting miscBill from MySQL:", err));
    res.json({ success: true });
  });

  // Delete miscellaneous bills in bulk (Hapus Massal Tagihan)
  app.post("/api/admin/delete-misc-bill-bulk", (req, res) => {
    const { title, billIds } = req.body;
    
    if (!title && (!billIds || !Array.isArray(billIds) || billIds.length === 0)) {
      return res.status(400).json({ error: "Judul tagihan atau daftar ID tagihan harus diisi." });
    }

    let deletedCount = 0;
    let skippedPaidCount = 0;
    const deletedIds: string[] = [];

    if (title) {
      // Delete all UNPAID/PENDING bills with the specified exact title
      const billsToDelete = miscBills.filter(b => b.title === title);
      const paidBillsToDelete = billsToDelete.filter(b => b.status === "paid");
      skippedPaidCount = paidBillsToDelete.length;

      const remainingBills = miscBills.filter(b => {
        if (b.title === title && b.status !== "paid") {
          deletedIds.push(b.id);
          return false;
        }
        return true;
      });
      const removedCount = miscBills.length - remainingBills.length;
      
      miscBills.length = 0;
      miscBills.push(...remainingBills);
      deletedCount = removedCount;
    } else if (billIds && Array.isArray(billIds)) {
      // Delete specified bill IDs if they are not paid
      const idsToDelete = new Set(billIds);
      const remainingBills = miscBills.filter(b => {
        if (idsToDelete.has(b.id)) {
          if (b.status === "paid") {
            skippedPaidCount++;
            return true; // Keep paid bills
          } else {
            deletedCount++;
            deletedIds.push(b.id);
            return false; // Remove
          }
        }
        return true; // Keep other bills
      });

      miscBills.length = 0;
      miscBills.push(...remainingBills);
    }

    saveState();
    if (deletedIds.length > 0) {
      removeEntities("miscBills", deletedIds).catch(err => console.error("Error bulk deleting miscBills from MySQL:", err));
    }

    let message = `Berhasil menghapus massal ${deletedCount} tagihan.`;
    if (skippedPaidCount > 0) {
      message += ` Sebanyak ${skippedPaidCount} tagihan berstatus LUNAS dilewati (tidak dihapus).`;
    }

    res.json({
      success: true,
      message,
      deletedCount,
      skippedPaidCount
    });
  });

  // Update/Edit a miscellaneous bill details (Revisi Detail Tagihan)
  app.post("/api/admin/update-misc-bill", (req, res) => {
    const { billId, title, amount, updateAllWithSameTitle, isMonthly, month, allowInstallment } = req.body;
    const bill = miscBills.find(b => b.id === billId);
    if (!bill) {
      return res.status(404).json({ error: "Tagihan tidak ditemukan." });
    }

    if (!title || !title.trim()) {
      return res.status(400).json({ error: "Judul tagihan tidak boleh kosong." });
    }

    const amountNum = Number(amount);
    if (isNaN(amountNum) || amountNum <= 0) {
      return res.status(400).json({ error: "Nominal tagihan harus berupa angka positif." });
    }

    if (!updateAllWithSameTitle && bill.status === "paid" && bill.amount !== amountNum) {
      return res.status(400).json({ error: "Nominal tagihan yang sudah dibayar tidak dapat diubah. Silakan batalkan pembayaran terlebih dahulu jika ingin merubah nominal." });
    }

    const originalTitle = bill.title;
    const newTitleClean = title.trim();

    if (updateAllWithSameTitle) {
      // Bulk update all bills sharing the same original title
      let unpaidCount = 0;
      let paidCount = 0;
      const updatedBills: MiscBill[] = [];

      miscBills.forEach(b => {
        if (b.title === originalTitle) {
          if (b.status !== "paid") {
            b.title = newTitleClean;
            b.amount = amountNum;
            if (isMonthly !== undefined) b.isMonthly = isMonthly;
            if (month !== undefined) b.month = month;
            if (allowInstallment !== undefined) b.allowInstallment = Boolean(allowInstallment);
            unpaidCount++;
            updatedBills.push(b);
          } else if (b.status === "paid") {
            // For paid bills, ONLY update title/monthly metadata if title changed; never change paid amount or installment mode
            if (b.title !== newTitleClean || (isMonthly !== undefined && b.isMonthly !== isMonthly)) {
              b.title = newTitleClean;
              if (isMonthly !== undefined) b.isMonthly = isMonthly;
              if (month !== undefined) b.month = month;
              updatedBills.push(b);
            }
            paidCount++;
          }
        }
      });

      saveState();
      if (updatedBills.length > 0) {
        persistEntities("miscBills", updatedBills).catch(err => console.error("Error updating miscBills batch in MySQL:", err));
      }
      return res.json({
        success: true,
        message: `Berhasil memperbarui ${unpaidCount} tagihan belum lunas dengan judul "${originalTitle}" (${paidCount} tagihan sudah Lunas dibiarkan).`,
        bill
      });
    } else {
      // Single update
      bill.title = newTitleClean;
      bill.amount = amountNum;
      if (isMonthly !== undefined) bill.isMonthly = isMonthly;
      if (month !== undefined) bill.month = month;
      if (allowInstallment !== undefined && bill.status !== "paid") {
        bill.allowInstallment = Boolean(allowInstallment);
      }
      saveState();
      persistEntity("miscBills", bill).catch(err => console.error("Error updating miscBill in MySQL:", err));
      return res.json({ success: true, bill });
    }
  });

  // Pay a miscellaneous bill manually (Teller) — supports full payment OR flexible installment (cicilan bebas), via Tunai OR Potong Tabungan
  app.post("/api/admin/pay-misc-manual", (req, res) => {
    const { billId, installmentAmount, note, paymentSource } = req.body;
    const isSavingsSource = paymentSource === "savings";
    const bill = miscBills.find(b => b.id === billId);
    if (!bill) {
      return res.status(404).json({ error: "Tagihan tidak ditemukan." });
    }
    if (bill.status === "paid") {
      return res.status(400).json({ error: "Tagihan sudah lunas." });
    }

    const currentPaid = Number(bill.paidAmount || 0);
    const remainingAmount = Math.max(0, Number(bill.amount) - currentPaid);
    if (remainingAmount <= 0) {
      bill.status = "paid";
      saveState();
      persistEntity("miscBills", bill).catch(() => {});
      return res.json({ success: true, bill });
    }

    const hasCustomAmount = installmentAmount !== undefined && installmentAmount !== null && String(installmentAmount).trim() !== "";
    let payAmount = remainingAmount;
    if (hasCustomAmount) {
      const parsed = Math.round(Number(installmentAmount));
      if (isNaN(parsed) || parsed <= 0) {
        return res.status(400).json({ error: "Nominal cicilan harus lebih dari Rp 0." });
      }
      if (!bill.allowInstallment && parsed < remainingAmount) {
        return res.status(400).json({ error: "Tagihan ini tidak mendukung cicilan. Nominal harus sesuai sisa tagihan." });
      }
      if (parsed > remainingAmount) {
        return res.status(400).json({ error: `Nominal cicilan tidak boleh melebihi sisa tagihan (Rp ${remainingAmount.toLocaleString("id-ID")}).` });
      }
      payAmount = parsed;
    }

    const student = students.find(s => s.id === bill.studentId);
    if (isSavingsSource) {
      if (!student) {
        return res.status(404).json({ error: "Data siswa tidak ditemukan untuk potong tabungan." });
      }
      const currentSavings = Number(student.savingsBalance || 0);
      if (currentSavings < payAmount) {
        return res.status(400).json({
          error: `Saldo tabungan siswa tidak mencukupi (Saldo saat ini: Rp ${currentSavings.toLocaleString("id-ID")}).`
        });
      }
    }

    const nowIso = new Date().toISOString();
    const orderId = isSavingsSource ? `MISC-SAVINGS-ADMIN-${Date.now()}` : `MISC-MANUAL-${Date.now()}`;
    const paymentMethod = isSavingsSource ? "Potong Tabungan" : "Manual Teller (Sekolah)";

    let isNowFullyPaid = true;
    let installmentRecord: any = null;

    if (bill.allowInstallment || currentPaid > 0 || payAmount < remainingAmount) {
      if (!Array.isArray(bill.installments)) bill.installments = [];
      installmentRecord = {
        id: `${isSavingsSource ? "inst-sav" : "inst"}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        amount: payAmount,
        paidAt: nowIso,
        paymentMethod,
        orderId,
        note: note ? String(note).trim() : (isSavingsSource ? "Potong Tabungan (Admin)" : undefined)
      };
      bill.installments.push(installmentRecord);
      const totalPaidNow = Math.min(Number(bill.amount), currentPaid + payAmount);
      bill.paidAmount = totalPaidNow;
      isNowFullyPaid = totalPaidNow >= Number(bill.amount);
      bill.status = isNowFullyPaid ? "paid" : "unpaid";
      bill.paidAt = nowIso;
      bill.paymentMethod = paymentMethod;
      bill.orderId = isNowFullyPaid ? orderId : undefined;
    } else {
      bill.status = "paid";
      bill.paidAmount = Number(bill.amount);
      bill.paidAt = nowIso;
      bill.paymentMethod = paymentMethod;
      bill.orderId = orderId;
    }

    const newRemaining = Math.max(0, Number(bill.amount) - Number(bill.paidAmount || 0));
    const instNum = bill.installments ? bill.installments.length : 1;

    let savTx: SavingsTransaction | null = null;
    if (isSavingsSource && student) {
      student.savingsBalance = Math.max(0, Number(student.savingsBalance || 0) - payAmount);
      const baseNote = isNowFullyPaid
        ? `Bayar tagihan (Admin): ${bill.title}`
        : `Cicilan ke-${instNum} tagihan (Admin): ${bill.title}`;
      savTx = {
        id: `sav-tx-misc-adm-${Date.now()}`,
        studentId: student.id,
        type: "withdrawal",
        amount: payAmount,
        status: "success",
        createdAt: nowIso,
        paymentMethod: "Potong Tabungan",
        orderId,
        notes: note && String(note).trim() ? `${baseNote} (${String(note).trim()})` : baseNote
      };
      savingsTransactions.push(savTx);
    }

    // Broadcast SSE notification (Khusus akun siswa yang bersangkutan)
    const notification: RealtimeNotification = {
      id: `notif-misc-paid-${Date.now()}`,
      studentId: bill.studentId,
      title: isNowFullyPaid
        ? `Pembayaran Lain-lain Lunas ✅ (${bill.title})`
        : `Cicilan ke-${instNum} Diterima ✅ (${bill.title})`,
      message: isNowFullyPaid
        ? `Pembayaran ${bill.title} a.n. ${student?.name || "Siswa"} sebesar Rp ${payAmount.toLocaleString("id-ID")} via ${paymentMethod} telah LUNAS diverifikasi oleh Admin Sekolah.`
        : `Cicilan ke-${instNum} ${bill.title} a.n. ${student?.name || "Siswa"} sebesar Rp ${payAmount.toLocaleString("id-ID")} via ${paymentMethod} telah diterima. Total terbayar: Rp ${(bill.paidAmount || 0).toLocaleString("id-ID")}, sisa: Rp ${newRemaining.toLocaleString("id-ID")}.`,
      type: "payment",
      category: "pembayaran",
      createdAt: nowIso
    };
    broadcastNotification(notification);

    // Send automated WhatsApp confirmation if enabled
    if (whatsappConfig.enabled && whatsappConfig.notifyOnPayment && student && student.phone) {
      const statusText = isNowFullyPaid
        ? `Status: *LUNAS (PAID)*`
        : `Status: *CICILAN KE-${instNum}* (Terbayar: Rp ${(bill.paidAmount || 0).toLocaleString("id-ID")} | Sisa: Rp ${newRemaining.toLocaleString("id-ID")})`;
      const savingsLine = isSavingsSource
        ? `Sisa Saldo Tabungan: *Rp ${Number(student.savingsBalance || 0).toLocaleString("id-ID")}*\n`
        : "";
      const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}).\n\n` +
        `📢 *KUITANSI PEMBAYARAN DIGITAL*\n` +
        `Pembayaran *${bill.title}* sebesar *Rp ${payAmount.toLocaleString("id-ID")}* telah BERHASIL diterima & diverifikasi oleh admin sekolah pada ${new Date().toLocaleDateString('id-ID')} pukul ${new Date().toLocaleTimeString('id-ID')}.\n\n` +
        `Metode Pembayaran: *${paymentMethod}*\n` +
        `No. Transaksi: *${orderId}*\n` +
        `${statusText}\n` +
        `${savingsLine}\n` +
        `Terima kasih atas partisipasi aktif Anda.\n` +
        `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
      sendWhatsappNotification(student.phone, waMsg).catch(err => console.error("Error sending auto payment WA:", err));
    }

    saveState();
    persistEntity("miscBills", bill).catch(err => console.error("Error persisting paid miscBill to MySQL:", err));
    if (isSavingsSource && student && savTx) {
      persistEntity("students", student).catch(err => console.error("Error persisting student savings balance to MySQL:", err));
      persistEntity("savingsTransactions", savTx).catch(err => console.error("Error persisting admin misc savings tx to MySQL:", err));
    }
    res.json({
      success: true,
      bill,
      student,
      savingsTransaction: savTx,
      paidNow: payAmount,
      remainingAmount: newRemaining,
      installment: installmentRecord
    });
  });

  // Pay multiple miscellaneous bills manually in bulk (Teller)
  app.post("/api/admin/pay-misc-manual-bulk", async (req, res) => {
    const { billIds, clientRequestId } = req.body || {};
    if (!Array.isArray(billIds) || billIds.length === 0) {
      return res.status(400).json({ error: "Daftar tagihan yang diproses tidak boleh kosong." });
    }

    const cached = getCachedBulkPayment("misc-bulk", clientRequestId);
    if (cached) {
      return res.json(cached);
    }

    await ensureMysqlHydratedForRequest(12000, false);

    const normalizedBillIds = billIds.map((id: any) => String(id || "").trim()).filter(Boolean);
    const hasMissingBill = normalizedBillIds.some((id: string) => !miscBills.some(b => b.id === id));
    if (hasMissingBill) {
      await ensureMysqlHydratedForRequest(12000, true);
    }

    const updatedBills: any[] = [];
    const nowISO = new Date().toISOString();
    const batchTimestamp = Date.now();

    normalizedBillIds.forEach((billId: string, idx: number) => {
      const bill = miscBills.find(b => b.id === billId);
      if (!bill || bill.status === "paid") return;

      const student = students.find(s => s.id === bill.studentId || (bill.studentId && String(s.nis || "").trim() === String(bill.studentId).trim()));
      bill.status = "paid";
      bill.paidAt = nowISO;
      bill.paymentMethod = "Manual Teller (Sekolah)";
      bill.orderId = `MISC-MANUAL-BULK-${batchTimestamp}-${idx + 1}`;

      // Broadcast SSE notification (Khusus akun siswa yang bersangkutan)
      const notification: RealtimeNotification = {
        id: `notif-misc-paid-${batchTimestamp}-${idx + 1}`,
        studentId: bill.studentId,
        title: `Pembayaran Lain-lain Lunas ✅ (${bill.title})`,
        message: `Pembayaran ${bill.title} a.n. ${student?.name || "Siswa"} sebesar Rp ${bill.amount.toLocaleString("id-ID")} telah LUNAS diverifikasi oleh Admin Sekolah.`,
        type: "payment",
        category: "pembayaran",
        createdAt: nowISO
      };
      broadcastNotification(notification);

      // Send automated WhatsApp confirmation if enabled
      if (whatsappConfig.enabled && whatsappConfig.notifyOnPayment && student && student.phone) {
        const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}).\n\n` +
          `📢 *KUITANSI PEMBAYARAN DIGITAL*\n` +
          `Pembayaran *${bill.title}* sebesar *Rp ${bill.amount.toLocaleString("id-ID")}* telah BERHASIL diterima & diverifikasi oleh teller sekolah pada ${new Date().toLocaleDateString('id-ID')} pukul ${new Date().toLocaleTimeString('id-ID')}.\n\n` +
          `Metode Pembayaran: *${bill.paymentMethod}*\n` +
          `No. Transaksi: *${bill.orderId}*\n` +
          `Status: *LUNAS (PAID)*\n\n` +
          `Terima kasih atas partisipasi aktif Anda.\n` +
          `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
        sendWhatsappNotification(student.phone, waMsg).catch(err => console.error("Error sending auto payment WA:", err));
      }

      updatedBills.push(bill);
    });

    if (updatedBills.length === 0) {
      // Idempotent guard: if these exact bills were already paid within the last 2 minutes (e.g. network retry), return success
      const recentlyPaid = normalizedBillIds
        .map((id: string) => miscBills.find(b => b.id === id))
        .filter((b): b is MiscBill => !!b && b.status === "paid" && !!b.paidAt && (Date.now() - new Date(b.paidAt).getTime()) < 120000);
      if (recentlyPaid.length > 0) {
        const replayPayload = { success: true, count: recentlyPaid.length, bills: recentlyPaid, alreadyProcessed: true };
        setCachedBulkPayment("misc-bulk", clientRequestId, replayPayload);
        return res.json(replayPayload);
      }
      return res.status(400).json({ error: "Tidak ada tagihan valid atau belum lunas yang dapat diproses." });
    }

    saveState();
    const persistRes = await persistEntities("miscBills", updatedBills);
    if (!persistRes.success) {
      console.error("Error persisting bulk paid miscBills to MySQL:", persistRes.error);
    }

    const responsePayload = { success: true, count: updatedBills.length, bills: updatedBills };
    setCachedBulkPayment("misc-bulk", clientRequestId, responsePayload);
    res.json(responsePayload);
  });

  // Cancel/Void a paid miscellaneous bill payment (supports cancelling a single installment OR full payment)
  app.post("/api/admin/cancel-misc-payment", (req, res) => {
    const { billId, installmentId } = req.body;
    const bill = miscBills.find(b => b.id === billId);
    if (!bill) {
      return res.status(404).json({ error: "Tagihan tidak ditemukan." });
    }
    const hasInstallments = Array.isArray(bill.installments) && bill.installments.length > 0;
    if (bill.status !== "paid" && !(Number(bill.paidAmount || 0) > 0 || hasInstallments)) {
      return res.status(400).json({ error: "Tagihan belum memiliki pembayaran, tidak dapat dibatalkan." });
    }

    const student = students.find(s => s.id === bill.studentId);

    // If cancelling a specific installment entry (or latest installment on a partial bill)
    if (installmentId && hasInstallments) {
      const instIdx = bill.installments!.findIndex(x => x.id === installmentId);
      if (instIdx === -1) {
        return res.status(404).json({ error: "Data cicilan tidak ditemukan." });
      }
      const removedInst = bill.installments!.splice(instIdx, 1)[0];
      const newTotalPaid = bill.installments!.reduce((sum, x) => sum + (Number(x.amount) || 0), 0);
      bill.paidAmount = Math.min(Number(bill.amount), newTotalPaid);
      bill.status = bill.paidAmount >= Number(bill.amount) ? "paid" : "unpaid";
      if (bill.installments!.length > 0) {
        const latest = bill.installments![bill.installments!.length - 1];
        bill.paidAt = latest.paidAt;
        bill.paymentMethod = latest.paymentMethod;
        bill.orderId = bill.status === "paid" ? latest.orderId : undefined;
      } else {
        delete bill.paidAt;
        delete bill.paymentMethod;
        delete bill.orderId;
        delete (bill as any).transactionId;
      }

      let refundSavTx: SavingsTransaction | null = null;
      if (removedInst.paymentMethod === "Potong Tabungan" && student) {
        student.savingsBalance += Number(removedInst.amount) || 0;
        refundSavTx = {
          id: `sav-tx-misc-refund-${Date.now()}`,
          studentId: student.id,
          type: "deposit",
          amount: Number(removedInst.amount) || 0,
          status: "success",
          createdAt: new Date().toISOString(),
          paymentMethod: "Potong Tabungan",
          orderId: `REFUND-${removedInst.orderId || Date.now()}`,
          notes: `[BATAL CICILAN] Pengembalian dana iuran: ${bill.title}`
        };
        savingsTransactions.push(refundSavTx);
      }

      saveState();
      persistEntity("miscBills", bill).catch(err => console.error("Error persisting cancelled installment miscBill to MySQL:", err));
      if (student && refundSavTx) {
        persistEntity("students", student).catch(() => {});
        persistEntity("savingsTransactions", refundSavTx).catch(() => {});
      }
      return res.json({ success: true, bill });
    }

    const oldMethod = bill.paymentMethod;
    const oldOrderId = bill.orderId;
    const prevInstallments = Array.isArray(bill.installments) ? [...bill.installments] : [];

    // Revert full status
    bill.status = "unpaid";
    bill.paidAmount = 0;
    bill.installments = [];
    delete bill.paidAt;
    delete bill.paymentMethod;
    delete bill.orderId;
    delete (bill as any).transactionId;
    delete bill.isVoidedByAdmin;
    delete bill.voidedAt;
    delete bill.voidReason;

    if (oldOrderId) {
      if (!voidedPayments.some(v => v.billId === bill.id && v.orderId === oldOrderId)) {
        voidedPayments.push({
          id: `void-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          billId: bill.id,
          orderId: oldOrderId,
          studentId: bill.studentId,
          billType: "misc",
          period: bill.title,
          amount: bill.amount,
          voidReason: "Dibatalkan / Dikoreksi oleh Admin",
          voidedAt: new Date().toISOString()
        });
      }
      const linkedMt = midtransTransactions.find(m => m.orderId === oldOrderId);
      if (linkedMt) {
        linkedMt.transactionStatus = "cancel";
        (linkedMt as any).isVoidedByAdmin = true;
      }
    }

    let refundSavTx: SavingsTransaction | null = null;
    // Refund student savings accurately (handles both full Potong Tabungan & mixed-method installments)
    const savingsRefundTotal = prevInstallments.length > 0
      ? prevInstallments
          .filter(inst => inst.paymentMethod === "Potong Tabungan")
          .reduce((sum, inst) => sum + (Number(inst.amount) || 0), 0)
      : (oldMethod === "Potong Tabungan" ? Number(bill.amount || 0) : 0);

    if (savingsRefundTotal > 0 && student) {
      student.savingsBalance += savingsRefundTotal;

      // Log compensatory savings transaction
      refundSavTx = {
        id: `sav-tx-misc-refund-${Date.now()}`,
        studentId: student.id,
        type: "deposit",
        amount: savingsRefundTotal,
        status: "success",
        createdAt: new Date().toISOString(),
        paymentMethod: "Potong Tabungan",
        orderId: `REFUND-${oldOrderId || Date.now()}`,
        notes: `[BATAL] Pengembalian dana iuran: ${bill.title}`
      };
      savingsTransactions.push(refundSavTx);
    }

    // Try to find and remove the corresponding TreasurerTransaction
    const descPart = `Pembayaran ${bill.title}`;
    const txIndex = treasurerTransactions.findIndex(t => {
      const descMatch = t.description.toLowerCase().includes(descPart.toLowerCase());
      const studentMatch = student ? t.description.toLowerCase().includes(student.name.toLowerCase()) : true;
      return descMatch && studentMatch;
    });
    if (txIndex !== -1) {
      treasurerTransactions.splice(txIndex, 1);
    }

    // Broadcast notification
    if (student) {
      const notification: RealtimeNotification = {
        id: `notif-misc-cancelled-${Date.now()}`,
        studentId: bill.studentId,
        title: `Pembatalan Pembayaran ${bill.title}`,
        message: `Pembayaran iuran ${bill.title} sebesar Rp ${bill.amount.toLocaleString("id-ID")} telah DIBATALKAN oleh Admin. Status kembali BELUM LUNAS.`,
        type: "warning",
        createdAt: new Date().toISOString()
      };
      broadcastNotification(notification);
    }

    saveState();
    persistEntity("miscBills", bill).catch(err => console.error("Error persisting cancelled miscBill to MySQL:", err));
    if (student) {
      persistEntity("students", student).catch(err => console.error("Error persisting student balance to MySQL:", err));
    }
    if (refundSavTx) {
      persistEntity("savingsTransactions", refundSavTx).catch(err => console.error("Error persisting refund savings tx to MySQL:", err));
    }
    res.json({ success: true, bill });
  });

  // Pay a miscellaneous bill using Student savings (supports full OR flexible installment)
  app.post("/api/student/pay-misc-savings", (req, res) => {
    const { studentId, billId, installmentAmount } = req.body;
    const student = students.find(s => s.id === studentId);
    if (!student) {
      return res.status(404).json({ error: "Siswa tidak ditemukan." });
    }

    const bill = miscBills.find(b => b.id === billId && b.studentId === student.id);
    if (!bill) {
      return res.status(404).json({ error: "Tagihan tidak ditemukan atau bukan milik siswa." });
    }

    if (bill.status === "paid") {
      return res.status(400).json({ error: "Tagihan sudah lunas." });
    }

    const currentPaid = Number(bill.paidAmount || 0);
    const remainingAmount = Math.max(0, Number(bill.amount) - currentPaid);
    if (remainingAmount <= 0) {
      bill.status = "paid";
      saveState();
      persistEntity("miscBills", bill).catch(() => {});
      return res.json({ success: true, student, bill });
    }

    const hasCustomAmount = installmentAmount !== undefined && installmentAmount !== null && String(installmentAmount).trim() !== "";
    let payAmount = remainingAmount;
    if (hasCustomAmount) {
      const parsed = Math.round(Number(installmentAmount));
      if (isNaN(parsed) || parsed <= 0) {
        return res.status(400).json({ error: "Nominal cicilan harus lebih dari Rp 0." });
      }
      if (!bill.allowInstallment && parsed < remainingAmount) {
        return res.status(400).json({ error: "Tagihan ini tidak mendukung cicilan." });
      }
      if (parsed > remainingAmount) {
        return res.status(400).json({ error: `Nominal cicilan melebihi sisa tagihan (Rp ${remainingAmount.toLocaleString("id-ID")}).` });
      }
      payAmount = parsed;
    }

    if (student.savingsBalance < payAmount) {
      return res.status(400).json({ error: "Saldo tabungan tidak mencukupi untuk membayar nominal ini." });
    }

    // Deduct savings
    student.savingsBalance -= payAmount;
    const nowIso = new Date().toISOString();
    const orderId = `MISC-SAVINGS-${Date.now()}`;
    let isNowFullyPaid = true;

    if (bill.allowInstallment || currentPaid > 0 || payAmount < remainingAmount) {
      if (!Array.isArray(bill.installments)) bill.installments = [];
      bill.installments.push({
        id: `inst-sav-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        amount: payAmount,
        paidAt: nowIso,
        paymentMethod: "Potong Tabungan",
        orderId
      });
      const totalPaidNow = Math.min(Number(bill.amount), currentPaid + payAmount);
      bill.paidAmount = totalPaidNow;
      isNowFullyPaid = totalPaidNow >= Number(bill.amount);
      bill.status = isNowFullyPaid ? "paid" : "unpaid";
      bill.paidAt = nowIso;
      bill.paymentMethod = "Potong Tabungan";
      bill.orderId = isNowFullyPaid ? orderId : undefined;
    } else {
      bill.status = "paid";
      bill.paidAmount = Number(bill.amount);
      bill.paidAt = nowIso;
      bill.paymentMethod = "Potong Tabungan";
      bill.orderId = orderId;
    }

    const newRemaining = Math.max(0, Number(bill.amount) - Number(bill.paidAmount || 0));
    const instNum = bill.installments ? bill.installments.length : 1;

    // Log savings transaction
    const savTx: SavingsTransaction = {
      id: `sav-tx-misc-${Date.now()}`,
      studentId: student.id,
      type: "withdrawal",
      amount: payAmount,
      status: "success",
      createdAt: nowIso,
      paymentMethod: "Potong Tabungan",
      orderId,
      notes: isNowFullyPaid ? `Bayar tagihan: ${bill.title}` : `Cicilan ke-${instNum} tagihan: ${bill.title}`
    };
    savingsTransactions.push(savTx);

    // Send WA
    if (whatsappConfig.enabled && whatsappConfig.notifyOnPayment && student.phone) {
      const statusLine = isNowFullyPaid
        ? `Status: *LUNAS (PAID)*`
        : `Status: *CICILAN KE-${instNum}* (Sisa tagihan: Rp ${newRemaining.toLocaleString("id-ID")})`;
      const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}).\n\n` +
        `📢 *KUITANSI PEMBAYARAN DIGITAL*\n` +
        `Pembayaran *${bill.title}* sebesar *Rp ${payAmount.toLocaleString("id-ID")}* telah BERHASIL menggunakan saldo tabungan pada ${new Date().toLocaleDateString('id-ID')} pukul ${new Date().toLocaleTimeString('id-ID')}.\n` +
        `${statusLine}\n` +
        `Sisa Saldo Tabungan Anda: *Rp ${student.savingsBalance.toLocaleString("id-ID")}*\n\n` +
        `Terima kasih atas partisipasi aktif Anda.\n` +
        `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
      sendWhatsappNotification(student.phone, waMsg).catch(err => console.error("Error sending auto payment WA:", err));
    }

    // Broadcast SSE notification khusus untuk akun siswa tersebut
    const notification: RealtimeNotification = {
      id: `notif-misc-paid-sav-${Date.now()}`,
      studentId: student.id,
      title: isNowFullyPaid
        ? `Pembayaran Lain-lain Lunas ✅ (${bill.title})`
        : `Cicilan ke-${instNum} Berhasil ✅ (${bill.title})`,
      message: isNowFullyPaid
        ? `Pembayaran ${bill.title} a.n. ${student.name} sebesar Rp ${payAmount.toLocaleString("id-ID")} via Potong Tabungan telah LUNAS. Sisa saldo tabungan: Rp ${student.savingsBalance.toLocaleString("id-ID")}.`
        : `Cicilan ke-${instNum} ${bill.title} a.n. ${student.name} sebesar Rp ${payAmount.toLocaleString("id-ID")} via Potong Tabungan berhasil. Sisa tagihan: Rp ${newRemaining.toLocaleString("id-ID")}.`,
      type: "payment",
      category: "pembayaran",
      createdAt: nowIso
    };
    broadcastNotification(notification);

    saveState();
    persistEntity("miscBills", bill).catch(err => console.error("Error persisting paid miscBill to MySQL:", err));
    persistEntity("students", student).catch(err => console.error("Error persisting student savings to MySQL:", err));
    persistEntity("savingsTransactions", savTx).catch(err => console.error("Error persisting misc savings tx to MySQL:", err));
    res.json({ success: true, student, bill, paidNow: payAmount, remainingAmount: newRemaining });
  });


  // Get all savings transactions (for Admin purposes)
  app.get("/api/admin/all-transactions", (req, res) => {
    res.json(savingsTransactions);
  });

  // Get Student by NIS
  app.get("/api/students/nis/:nis", (req, res) => {
    const student = students.find(s => s.nis === req.params.nis);
    if (!student) {
      return res.status(404).json({ error: "Siswa tidak ditemukan." });
    }
    const studentBills = sppBills.filter(b => b.studentId === student.id);
    const studentTx = savingsTransactions.filter(t => 
      t.studentId === student.id || 
      (student.nis && (t.studentId === String(student.nis) || (t as any).studentNis === String(student.nis)))
    );
    res.json({ student, bills: studentBills, transactions: studentTx });
  });

  // Get full details of a specific student
  app.get("/api/students/:id", (req, res) => {
    const student = students.find(s => s.id === req.params.id);
    if (!student) {
      return res.status(404).json({ error: "Siswa tidak ditemukan." });
    }
    const studentBills = sppBills.filter(b => b.studentId === student.id);
    const studentTx = savingsTransactions.filter(t => 
      t.studentId === student.id || 
      (student.nis && (t.studentId === String(student.nis) || (t as any).studentNis === String(student.nis)))
    );
    res.json({ student, bills: studentBills, transactions: studentTx });
  });

  // Helper to determine if an SPP bill is active or deactivated
  function isBillActive(bill: SppBill, studentBills: SppBill[]): boolean {
    const MONTH_MAP: Record<string, number> = {
      "Januari": 0, "Februari": 1, "Maret": 2, "April": 3, "Mei": 4, "Juni": 5,
      "Juli": 6, "Agustus": 7, "September": 8, "Oktober": 9, "November": 10, "Desember": 11
    };

    const billMonthIdx = MONTH_MAP[bill.month] !== undefined ? MONTH_MAP[bill.month] : 0;
    const billScore = bill.year * 12 + billMonthIdx;

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonthIdx = now.getMonth();
    const currentScore = currentYear * 12 + currentMonthIdx;

    // 1. If it's a past month or current month, it is always active
    if (billScore <= currentScore) {
      return true;
    }

    // 2. If it is a future month, it is active only if all bills strictly prior to this bill are paid or waived
    const priorBills = studentBills.filter(b => {
      const bMonthIdx = MONTH_MAP[b.month] !== undefined ? MONTH_MAP[b.month] : 0;
      const bScore = b.year * 12 + bMonthIdx;
      return bScore < billScore;
    });

    return priorBills.every(b => b.status === 'paid' || b.status === 'waived');
  }

  // Admin Manual SPP Update (Teller/Manual mode)
  app.post("/api/admin/pay-spp-manual", (req, res) => {
    const { billId } = req.body;
    const bill = sppBills.find(b => b.id === billId);
    if (!bill) {
      return res.status(404).json({ error: "Tagihan SPP tidak ditemukan." });
    }
    if (bill.status === "paid" || bill.status === "waived") {
      return res.status(400).json({ error: "Tagihan sudah lunas atau dibebaskan." });
    }

    const studentBills = sppBills.filter(b => b.studentId === bill.studentId);
    if (!isBillActive(bill, studentBills)) {
      return res.status(400).json({ error: `Tagihan SPP ${bill.month} ${bill.year} belum aktif. Silakan lunasi SPP bulan berjalan terlebih dahulu.` });
    }

    const student = students.find(s => s.id === bill.studentId);

    bill.status = "paid";
    bill.paidAt = new Date().toISOString();
    bill.paymentMethod = "Manual Teller (Sekolah)";
    bill.orderId = `ORD-MANUAL-${Date.now()}`;

    // Broadcast SSE notification khusus akun siswa yang bersangkutan
    const notification: RealtimeNotification = {
      id: `notif-spp-${Date.now()}`,
      studentId: bill.studentId,
      title: `Pembayaran SPP Lunas ✅ (${bill.month} ${bill.year})`,
      message: `Pembayaran SPP ${student?.name || ""} bulan ${bill.month} ${bill.year} sebesar Rp ${bill.amount.toLocaleString("id-ID")} telah LUNAS diverifikasi oleh Admin Sekolah.`,
      type: "payment",
      category: "pembayaran",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    // Send automated WhatsApp confirmation if enabled
    if (whatsappConfig.enabled && whatsappConfig.notifyOnPayment && student && student.phone) {
      const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}).\n\n` +
        `📢 *KUITANSI PEMBAYARAN SPP DIGITAL*\n` +
        `Pembayaran SPP Bulan *${bill.month} ${bill.year}* sebesar *Rp ${bill.amount.toLocaleString("id-ID")}* telah BERHASIL diterima & diverifikasi oleh teller sekolah pada ${new Date().toLocaleDateString('id-ID')} pukul ${new Date().toLocaleTimeString('id-ID')}.\n\n` +
        `Metode Pembayaran: *${bill.paymentMethod}*\n` +
        `No. Transaksi: *${bill.orderId}*\n` +
        `Status: *LUNAS (PAID)*\n\n` +
        `Terima kasih atas partisipasi aktif Anda dalam memenuhi iuran pendidikan putra/putri Anda.\n` +
        `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
      sendWhatsappNotification(student.phone, waMsg).catch(err => console.error("Error sending auto payment WA:", err));
    }

    saveState();
    persistEntity("sppBills", bill).catch(err => console.error("Error persisting paid sppBill to MySQL:", err));
    res.json({ success: true, bill });
  });

  // Admin Bulk Manual SPP Payment (Batch Teller mode for 12 months or multiple bills)
  app.post("/api/admin/pay-spp-bulk-manual", async (req, res) => {
    const { billIds, clientRequestId } = req.body || {};
    if (!Array.isArray(billIds) || billIds.length === 0) {
      return res.status(400).json({ error: "Daftar ID tagihan SPP tidak valid." });
    }

    const cached = getCachedBulkPayment("spp-bulk", clientRequestId);
    if (cached) {
      return res.json(cached);
    }

    await ensureMysqlHydratedForRequest(12000, false);

    const normalizedBillIds = billIds.map((id: any) => String(id || "").trim()).filter(Boolean);
    const hasMissingBill = normalizedBillIds.some((id: string) => !sppBills.some(b => b.id === id));
    if (hasMissingBill) {
      await ensureMysqlHydratedForRequest(12000, true);
    }

    const MONTH_MAP: Record<string, number> = {
      Januari: 0, Februari: 1, Maret: 2, April: 3, Mei: 4, Juni: 5,
      Juli: 6, Agustus: 7, September: 8, Oktober: 9, November: 10, Desember: 11
    };

    const targetBills = sppBills.filter(b => normalizedBillIds.includes(b.id));
    if (targetBills.length === 0) {
      return res.status(404).json({ error: "Tagihan SPP tidak ditemukan." });
    }

    targetBills.sort((a, b) => {
      const aScore = a.year * 12 + (MONTH_MAP[a.month] || 0);
      const bScore = b.year * 12 + (MONTH_MAP[b.month] || 0);
      return aScore - bScore;
    });

    const now = new Date();
    const nowIso = now.toISOString();
    const batchOrderId = `ORD-MANUAL-BULK-${Date.now()}`;
    const paidBills: SppBill[] = [];

    for (const bill of targetBills) {
      if (bill.status === "paid" || bill.status === "waived") continue;
      bill.status = "paid";
      bill.paidAt = nowIso;
      bill.paymentMethod = "Manual Teller (Sekolah)";
      bill.orderId = batchOrderId;
      paidBills.push(bill);
    }

    if (paidBills.length > 0) {
      const firstBill = paidBills[0];
      const student = students.find(s => s.id === firstBill.studentId || (firstBill.studentId && String(s.nis || "").trim() === String(firstBill.studentId).trim()));
      const totalAmount = paidBills.reduce((sum, b) => sum + b.amount, 0);
      const monthList = paidBills.map(b => `${b.month} ${b.year}`).join(", ");

      // Broadcast single consolidated SSE notification khusus akun siswa yang bersangkutan
      const notification: RealtimeNotification = {
        id: `notif-spp-bulk-${Date.now()}`,
        studentId: firstBill.studentId,
        title: `Pembayaran SPP Lunas ✅ (${paidBills.length} Bulan)`,
        message: `Pembayaran ${paidBills.length} bulan SPP (${monthList}) a.n. ${student?.name || ""} total Rp ${totalAmount.toLocaleString("id-ID")} telah LUNAS diverifikasi oleh Teller Sekolah.`,
        type: "payment",
        category: "pembayaran",
        createdAt: nowIso
      };
      broadcastNotification(notification);

      // Send automated WhatsApp confirmation
      if (whatsappConfig.enabled && whatsappConfig.notifyOnPayment && student && student.phone) {
        const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}).\n\n` +
          `📢 *KUITANSI PEMBAYARAN SPP DIGITAL (KOLEKTIF)*\n` +
          `Pembayaran SPP *${paidBills.length} Bulan* (${monthList}) sebesar *Rp ${totalAmount.toLocaleString("id-ID")}* telah BERHASIL diterima & diverifikasi oleh teller sekolah pada ${now.toLocaleDateString('id-ID')} pukul ${now.toLocaleTimeString('id-ID')}.\n\n` +
          `Metode Pembayaran: *Manual Teller (Kolektif)*\n` +
          `No. Transaksi: *${batchOrderId}*\n` +
          `Status: *LUNAS (PAID)*\n\n` +
          `Terima kasih atas partisipasi aktif Anda dalam memenuhi iuran pendidikan putra/putri Anda.\n` +
          `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
        sendWhatsappNotification(student.phone, waMsg).catch(err => console.error("Error sending bulk SPP WA:", err));
      }

      saveState();
      const persistRes = await persistEntities("sppBills", paidBills);
      if (!persistRes.success) {
        console.error("Error persisting bulk paid sppBills to MySQL:", persistRes.error);
      }
    }

    const responsePayload = { success: true, paidBills, count: paidBills.length };
    setCachedBulkPayment("spp-bulk", clientRequestId, responsePayload);
    res.json(responsePayload);
  });

  // Admin Unified Cart Bulk Payment (Instant batch processing for SPP + Savings + Misc + Misc Installments)
  app.post("/api/admin/pay-cart-bulk", async (req, res) => {
    const {
      sppBillIds = [],
      miscBillIds = [],
      miscInstallments = [],
      savingsDeposits = [],
      clientRequestId
    } = req.body || {};

    const cached = getCachedBulkPayment("cart-bulk", clientRequestId);
    if (cached) {
      return res.json(cached);
    }

    await ensureMysqlHydratedForRequest(12000, false);

    const normalizedSppIds = Array.isArray(sppBillIds)
      ? sppBillIds.map((id: any) => String(id || "").trim()).filter(Boolean)
      : [];
    const normalizedMiscInstallments: Array<{
      billId: string;
      amount: number;
      note?: string;
      paymentSource: "cash" | "savings";
    }> = Array.isArray(miscInstallments)
      ? miscInstallments
          .map((entry: any) => ({
            billId: String(entry?.billId || "").trim(),
            amount: Math.round(Number(entry?.amount || 0)),
            note: entry?.note ? String(entry.note).trim() : undefined,
            paymentSource: (entry?.paymentSource === "savings" ? "savings" : "cash") as "cash" | "savings"
          }))
          .filter((entry) => Boolean(entry.billId) && Number.isFinite(entry.amount) && entry.amount > 0)
      : [];
    const installmentBillIdSet = new Set(normalizedMiscInstallments.map((x) => x.billId));
    const normalizedMiscIds = Array.isArray(miscBillIds)
      ? miscBillIds
          .map((id: any) => String(id || "").trim())
          .filter((id: string) => Boolean(id) && !installmentBillIdSet.has(id))
      : [];
    const normalizedSavings = Array.isArray(savingsDeposits) ? savingsDeposits : [];

    const findStudentFlexible = (idOrNis: unknown) => {
      const key = String(idOrNis || "").trim();
      if (!key) return undefined;
      return students.find(s => s.id === key || String(s.nis || "").trim() === key);
    };

    // Self-healing sync: if any requested bill or student is missing from RAM (e.g. multi-worker or recent restart), refresh from MySQL once
    const hasMissingSpp = normalizedSppIds.some((id: string) => !sppBills.some(b => b.id === id));
    const hasMissingMisc =
      normalizedMiscIds.some((id: string) => !miscBills.some(b => b.id === id)) ||
      normalizedMiscInstallments.some((entry) => !miscBills.some(b => b.id === entry.billId));
    const hasMissingStudent = normalizedSavings.some((item: any) => !findStudentFlexible(item?.studentId));

    if (hasMissingSpp || hasMissingMisc || hasMissingStudent) {
      await ensureMysqlHydratedForRequest(12000, true);
    }

    // Pre-validate miscInstallments (amounts and savings balance) BEFORE mutating any state
    if (normalizedMiscInstallments.length > 0) {
      const requiredSavingsByStudent = new Map<string, number>();
      // Account for savings deposits in the same cart (if any) only after checking existing balance? Safer: validate against current balance + deposits in cart
      const depositByStudent = new Map<string, number>();
      for (const item of normalizedSavings) {
        const st = findStudentFlexible(item?.studentId);
        const val = Number(item?.amount || 0);
        if (st && Number.isFinite(val) && val > 0) {
          depositByStudent.set(st.id, (depositByStudent.get(st.id) || 0) + val);
        }
      }

      for (const entry of normalizedMiscInstallments) {
        const bill = miscBills.find(b => b.id === entry.billId);
        if (!bill) {
          return res.status(404).json({ error: `Tagihan lain-lain tidak ditemukan (${entry.billId}).` });
        }
        if (bill.status === "paid") continue;
        const currentPaid = Math.max(0, Number(bill.paidAmount || 0));
        const remainingAmount = Math.max(0, Number(bill.amount || 0) - currentPaid);
        if (remainingAmount <= 0) continue;
        if (!bill.allowInstallment && entry.amount < remainingAmount) {
          return res.status(400).json({
            error: `Tagihan "${bill.title}" tidak mendukung cicilan sebagian. Nominal harus sesuai sisa tagihan (Rp ${remainingAmount.toLocaleString("id-ID")}).`
          });
        }
        if (entry.amount > remainingAmount) {
          return res.status(400).json({
            error: `Nominal cicilan "${bill.title}" (Rp ${entry.amount.toLocaleString("id-ID")}) melebihi sisa tagihan (Rp ${remainingAmount.toLocaleString("id-ID")}).`
          });
        }
        if (entry.paymentSource === "savings") {
          const st = findStudentFlexible(bill.studentId);
          if (!st) {
            return res.status(404).json({ error: `Data siswa tidak ditemukan untuk potong tabungan (${bill.title}).` });
          }
          requiredSavingsByStudent.set(st.id, (requiredSavingsByStudent.get(st.id) || 0) + entry.amount);
        }
      }

      for (const [sid, reqAmt] of requiredSavingsByStudent.entries()) {
        const st = findStudentFlexible(sid);
        const avail = Math.max(0, Number(st?.savingsBalance || 0)) + (depositByStudent.get(sid) || 0);
        if (avail < reqAmt) {
          return res.status(400).json({
            error: `Saldo tabungan ${st?.name || "siswa"} tidak mencukupi untuk potong tabungan (Saldo: Rp ${avail.toLocaleString("id-ID")}, Dibutuhkan: Rp ${reqAmt.toLocaleString("id-ID")}).`
          });
        }
      }
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const batchOrderId = `CART-BULK-${Date.now()}`;
    const executedItems: Array<{
      name: string;
      amount: number;
      desc: string;
      type?: string;
      billId?: string;
      month?: string;
      year?: number;
      studentId?: string;
      balanceAfter?: number;
      isInstallment?: boolean;
      installmentNumber?: number;
      billTotalAmount?: number;
      paidAmount?: number;
      remainingAmount?: number;
      isFullyPaid?: boolean;
      paymentMethod?: string;
    }> = [];
    const paidSppBills: SppBill[] = [];
    const paidMiscBills: MiscBill[] = [];
    const newSavingsTxs: SavingsTransaction[] = [];
    const affectedStudents: Student[] = [];

    const MONTH_MAP: Record<string, number> = {
      Januari: 0, Februari: 1, Maret: 2, April: 3, Mei: 4, Juni: 5,
      Juli: 6, Agustus: 7, September: 8, Oktober: 9, November: 10, Desember: 11
    };

    // 1. Process SPP Bills
    if (normalizedSppIds.length > 0) {
      const targetSppBills = sppBills.filter(b => normalizedSppIds.includes(b.id));
      targetSppBills.sort((a, b) => {
        const aScore = a.year * 12 + (MONTH_MAP[a.month] || 0);
        const bScore = b.year * 12 + (MONTH_MAP[b.month] || 0);
        return aScore - bScore;
      });

      for (const bill of targetSppBills) {
        if (bill.status === "paid" || bill.status === "waived") continue;
        bill.status = "paid";
        delete bill.isVoidedByAdmin;
        delete bill.voidedAt;
        delete bill.voidReason;
        bill.paidAt = nowIso;
        bill.paymentMethod = "Manual Teller (Kolektif)";
        bill.orderId = batchOrderId;
        paidSppBills.push(bill);
        const student = findStudentFlexible(bill.studentId);
        executedItems.push({
          name: `SPP Bulanan - ${bill.month} ${bill.year}`,
          amount: bill.amount,
          desc: `Siswa: ${student?.name || "Siswa"} (Kelas ${student?.class || "-"})`,
          type: "spp",
          billId: bill.id,
          month: bill.month,
          year: bill.year,
          studentId: bill.studentId
        });
      }
    }

    // 2. Process Savings Deposits FIRST before savings withdrawals so balance stays accurate
    if (normalizedSavings.length > 0) {
      for (const item of normalizedSavings) {
        const { studentId, amount, notes } = item || {};
        const student = findStudentFlexible(studentId);
        const valAmount = Number(amount);
        if (student && !isNaN(valAmount) && valAmount > 0) {
          student.savingsBalance = (Number(student.savingsBalance) || 0) + valAmount;
          if (!affectedStudents.some(s => s.id === student.id)) {
            affectedStudents.push(student);
          }
          const transaction: SavingsTransaction = {
            id: `sav-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            studentId: student.id,
            type: "deposit",
            amount: valAmount,
            status: "success",
            createdAt: nowIso,
            paymentMethod: "Manual Teller (Kolektif)",
            notes: notes || "Setoran Tabungan (Kolektif)"
          };
          savingsTransactions.push(transaction);
          newSavingsTxs.push(transaction);
          executedItems.push({
            name: `Setoran Tabungan Manual`,
            amount: valAmount,
            desc: `Siswa: ${student.name} • Memo: "${notes || "Setoran"}"`,
            type: "savings_deposit",
            studentId: student.id,
            balanceAfter: student.savingsBalance
          });
        }
      }
    }

    // 3. Process Misc Bills (Full Payment)
    if (normalizedMiscIds.length > 0) {
      const targetMiscBills = miscBills.filter(b => normalizedMiscIds.includes(b.id));
      for (const bill of targetMiscBills) {
        if (bill.status === "paid") continue;
        const currentPaid = Math.max(0, Number(bill.paidAmount || 0));
        const remainingAmount = Math.max(0, Number(bill.amount || 0) - currentPaid);
        const payAmount = remainingAmount > 0 ? remainingAmount : Number(bill.amount || 0);

        if (bill.allowInstallment || currentPaid > 0) {
          if (!Array.isArray(bill.installments)) bill.installments = [];
          bill.installments.push({
            id: `inst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            amount: payAmount,
            paidAt: nowIso,
            paymentMethod: "Manual Teller (Kolektif)",
            orderId: batchOrderId,
            note: currentPaid > 0 ? "Pelunasan (Keranjang)" : "Lunas (Keranjang)"
          });
        }
        bill.status = "paid";
        bill.paidAmount = Number(bill.amount || 0);
        delete bill.isVoidedByAdmin;
        delete bill.voidedAt;
        delete bill.voidReason;
        bill.paidAt = nowIso;
        bill.paymentMethod = "Manual Teller (Kolektif)";
        bill.orderId = batchOrderId;
        paidMiscBills.push(bill);
        const student = findStudentFlexible(bill.studentId);
        executedItems.push({
          name: currentPaid > 0 ? `Pelunasan: ${bill.title}` : `Lain-lain: ${bill.title}`,
          amount: payAmount,
          desc: `Siswa: ${student?.name || "Siswa"} (Kelas ${student?.class || "-"})`,
          type: "misc",
          billId: bill.id,
          studentId: bill.studentId,
          isInstallment: Boolean(bill.allowInstallment || currentPaid > 0),
          billTotalAmount: Number(bill.amount || 0),
          paidAmount: Number(bill.amount || 0),
          remainingAmount: 0,
          isFullyPaid: true,
          paymentMethod: "Manual Teller (Kolektif)"
        });
      }
    }

    // 4. Process Misc Installments (Cicilan Lain-lain via Keranjang — Tunai atau Potong Tabungan)
    if (normalizedMiscInstallments.length > 0) {
      for (const entry of normalizedMiscInstallments) {
        const bill = miscBills.find(b => b.id === entry.billId);
        if (!bill || bill.status === "paid") continue;
        const currentPaid = Math.max(0, Number(bill.paidAmount || 0));
        const totalBillAmt = Math.max(0, Number(bill.amount || 0));
        const remainingAmount = Math.max(0, totalBillAmt - currentPaid);
        if (remainingAmount <= 0) continue;

        const payAmount = Math.min(remainingAmount, Math.max(1, entry.amount));
        const isSavingsSource = entry.paymentSource === "savings";
        const paymentMethod = isSavingsSource ? "Potong Tabungan (Kolektif)" : "Manual Teller (Kolektif)";
        const student = findStudentFlexible(bill.studentId);

        if (!Array.isArray(bill.installments)) bill.installments = [];
        const installmentRecord = {
          id: `${isSavingsSource ? "inst-sav" : "inst"}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          amount: payAmount,
          paidAt: nowIso,
          paymentMethod,
          orderId: batchOrderId,
          note: entry.note || (isSavingsSource ? "Potong Tabungan (Keranjang)" : "Cicilan (Keranjang)")
        };
        bill.installments.push(installmentRecord);

        const totalPaidNow = Math.min(totalBillAmt, currentPaid + payAmount);
        const isNowFullyPaid = totalPaidNow >= totalBillAmt;
        const newRemaining = Math.max(0, totalBillAmt - totalPaidNow);
        const instNum = bill.installments.length;

        bill.paidAmount = totalPaidNow;
        bill.status = isNowFullyPaid ? "paid" : "unpaid";
        delete bill.isVoidedByAdmin;
        delete bill.voidedAt;
        delete bill.voidReason;
        bill.paidAt = nowIso;
        bill.paymentMethod = paymentMethod;
        bill.orderId = isNowFullyPaid ? batchOrderId : undefined;
        paidMiscBills.push(bill);

        let balanceAfterSavings: number | undefined = undefined;
        if (isSavingsSource && student) {
          student.savingsBalance = Math.max(0, Number(student.savingsBalance || 0) - payAmount);
          balanceAfterSavings = student.savingsBalance;
          if (!affectedStudents.some(s => s.id === student.id)) {
            affectedStudents.push(student);
          }
          const baseNote = isNowFullyPaid
            ? `Bayar tagihan (Keranjang): ${bill.title}`
            : `Cicilan ke-${instNum} tagihan (Keranjang): ${bill.title}`;
          const savTx: SavingsTransaction = {
            id: `sav-tx-misc-cart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            studentId: student.id,
            type: "withdrawal",
            amount: payAmount,
            status: "success",
            createdAt: nowIso,
            paymentMethod: "Potong Tabungan (Kolektif)",
            orderId: batchOrderId,
            notes: entry.note ? `${baseNote} (${entry.note})` : baseNote
          };
          savingsTransactions.push(savTx);
          newSavingsTxs.push(savTx);
        }

        const itemLabel = isNowFullyPaid
          ? (currentPaid > 0 ? `Pelunasan Cicilan #${instNum} - ${bill.title}` : `Lain-lain: ${bill.title}`)
          : `Cicilan #${instNum} - ${bill.title}`;
        const statusDesc = isNowFullyPaid
          ? `LUNAS (Total: Rp ${totalBillAmt.toLocaleString("id-ID")} | Sisa: Rp 0)`
          : `Cicilan ke-${instNum} • Total: Rp ${totalBillAmt.toLocaleString("id-ID")} • Terbayar: Rp ${totalPaidNow.toLocaleString("id-ID")} • Sisa: Rp ${newRemaining.toLocaleString("id-ID")}`;

        executedItems.push({
          name: itemLabel,
          amount: payAmount,
          desc: `Siswa: ${student?.name || "Siswa"} (Kelas ${student?.class || "-"}) • ${statusDesc}${isSavingsSource ? " • Potong Tabungan" : ""}${entry.note ? ` • Memo: "${entry.note}"` : ""}`,
          type: "misc",
          billId: bill.id,
          studentId: bill.studentId,
          balanceAfter: balanceAfterSavings,
          isInstallment: true,
          installmentNumber: instNum,
          billTotalAmount: totalBillAmt,
          paidAmount: totalPaidNow,
          remainingAmount: newRemaining,
          isFullyPaid: isNowFullyPaid,
          paymentMethod
        });
      }
    }

    if (executedItems.length > 0) {
      const totalAmount = executedItems.reduce((sum, item) => sum + item.amount, 0);

      // Broadcast per-student notification so ONLY the specific student(s) receive their payment notification
      const itemsByStudent = new Map<string, typeof executedItems>();
      for (const item of executedItems) {
        const sid = item.studentId ? String(item.studentId).trim() : "";
        if (!sid) continue;
        const list = itemsByStudent.get(sid) || [];
        list.push(item);
        itemsByStudent.set(sid, list);
      }

      itemsByStudent.forEach((studentItems, sid) => {
        const st = findStudentFlexible(sid);
        const stTotal = studentItems.reduce((sum, it) => sum + it.amount, 0);
        const hasSpp = studentItems.some(it => it.type === "spp");
        const hasMisc = studentItems.some(it => it.type === "misc");
        const hasSav = studentItems.some(it => it.type === "savings_deposit");
        const hasPartialInstallment = studentItems.some(it => it.isInstallment && it.isFullyPaid === false);
        const typeLabels: string[] = [];
        if (hasSpp) typeLabels.push("SPP");
        if (hasMisc) typeLabels.push(hasPartialInstallment ? "Cicilan Lain-lain" : "Pembayaran Lain-lain");
        if (hasSav) typeLabels.push("Tabungan");
        const titleLabel = typeLabels.length > 0 ? typeLabels.join(" & ") : "Tagihan";
        const itemNames = studentItems.map(it => it.name).join(", ");

        const notification: RealtimeNotification = {
          id: `notif-cart-bulk-${Date.now()}-${sid}`,
          studentId: sid,
          title: hasPartialInstallment
            ? `Pembayaran ${titleLabel} Diterima ✅`
            : `Pembayaran ${titleLabel} Lunas ✅`,
          message: `Pembayaran (${itemNames}) a.n. ${st?.name || "Siswa"} total Rp ${stTotal.toLocaleString("id-ID")} telah diverifikasi.`,
          type: "payment",
          category: "pembayaran",
          createdAt: nowIso
        };
        broadcastNotification(notification);
      });

      saveState();
      // Persist sequentially using a single pooled connection flow to avoid exhausting shared MySQL connections
      if (paidSppBills.length > 0) {
        const r = await persistEntities("sppBills", paidSppBills);
        if (!r.success) console.error("Error persisting cart sppBills to MySQL:", r.error);
      }
      if (paidMiscBills.length > 0) {
        const r = await persistEntities("miscBills", paidMiscBills);
        if (!r.success) console.error("Error persisting cart miscBills to MySQL:", r.error);
      }
      if (newSavingsTxs.length > 0) {
        const r = await persistEntities("savingsTransactions", newSavingsTxs);
        if (!r.success) console.error("Error persisting cart savings to MySQL:", r.error);
      }
      if (affectedStudents.length > 0) {
        const r = await persistEntities("students", affectedStudents);
        if (!r.success) console.error("Error persisting cart students to MySQL:", r.error);
      }

      const responsePayload = {
        success: true,
        executedItems,
        totalAmount,
        orderId: batchOrderId,
        affectedStudents,
        updatedMiscBills: paidMiscBills
      };
      setCachedBulkPayment("cart-bulk", clientRequestId, responsePayload);
      return res.json(responsePayload);
    }

    // Idempotent guard: if this is a retry right after bills were already marked paid within the last 2 minutes
    if (normalizedSavings.length === 0 && normalizedMiscInstallments.length === 0) {
      const recentlyPaidSpp = normalizedSppIds
        .map((id: string) => sppBills.find(b => b.id === id))
        .filter((b): b is SppBill => !!b && b.status === "paid" && !!b.paidAt && (Date.now() - new Date(b.paidAt).getTime()) < 120000);
      const recentlyPaidMisc = normalizedMiscIds
        .map((id: string) => miscBills.find(b => b.id === id))
        .filter((b): b is MiscBill => !!b && b.status === "paid" && !!b.paidAt && (Date.now() - new Date(b.paidAt).getTime()) < 120000);

      if (recentlyPaidSpp.length > 0 || recentlyPaidMisc.length > 0) {
        const replayOrderId = recentlyPaidSpp[0]?.orderId || recentlyPaidMisc[0]?.orderId || batchOrderId;
        const replayTotal =
          recentlyPaidSpp.reduce((s, b) => s + Number(b.amount || 0), 0) +
          recentlyPaidMisc.reduce((s, b) => s + Number(b.amount || 0), 0);
        const replayPayload = {
          success: true,
          executedItems: [],
          totalAmount: replayTotal,
          orderId: replayOrderId,
          affectedStudents: [],
          alreadyProcessed: true
        };
        setCachedBulkPayment("cart-bulk", clientRequestId, replayPayload);
        return res.json(replayPayload);
      }
    }

    return res.status(400).json({ error: "Tidak ada item transaksi valid yang diproses." });
  });

  // Admin Cancel/Void SPP (Manual Teller or Midtrans correction)
  app.post("/api/admin/cancel-spp-manual", async (req, res) => {
    const { billId } = req.body;
    const bill = sppBills.find(b => b.id === billId);
    if (!bill) {
      return res.status(404).json({ error: "Tagihan SPP tidak ditemukan." });
    }
    if (bill.status !== "paid") {
      return res.status(400).json({ error: "Hanya tagihan berstatus lunas yang dapat dibatalkan." });
    }

    const student = students.find(s => s.id === bill.studentId);
    const prevOrderId = bill.orderId || "";
    const prevMethod = bill.paymentMethod || "Pembayaran";

    bill.status = "unpaid";
    bill.paidAt = undefined;
    bill.paymentMethod = undefined;
    bill.orderId = undefined;
    delete (bill as any).transactionId;
    bill.isVoidedByAdmin = true;
    bill.voidedAt = new Date().toISOString();
    bill.voidReason = "Dibatalkan / Dikoreksi oleh Admin";

    // Mark voided payment registry so background sync never restores it to paid
    const voidRecord: VoidedPaymentRecord = {
      id: `void-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      billId: bill.id,
      orderId: prevOrderId || `MANUAL-${bill.id}`,
      studentId: bill.studentId,
      billType: "spp",
      period: `${bill.month} ${bill.year}`,
      amount: bill.amount,
      voidReason: "Dibatalkan / Dikoreksi oleh Admin",
      voidedAt: new Date().toISOString()
    };
    voidedPayments.push(voidRecord);
    persistEntity("voidedPayments", voidRecord).catch(err => console.warn("Error persisting voided SPP to MySQL:", err));

    if (prevOrderId) {
      const linkedMt = midtransTransactions.find(m => m.orderId === prevOrderId);
      if (linkedMt) {
        linkedMt.transactionStatus = "cancel";
        (linkedMt as any).isVoidedByAdmin = true;
      }
    }

    // Broadcast SSE notification
    const notification: RealtimeNotification = {
      id: `notif-spp-cancel-${Date.now()}`,
      studentId: bill.studentId,
      title: "Pembayaran SPP Dibatalkan / Dikoreksi",
      message: `Status pembayaran SPP (${prevMethod}) ${student?.name || ""} bulan ${bill.month} ${bill.year} sebesar Rp ${bill.amount.toLocaleString("id-ID")} telah DIBATALKAN / DIKOREKSI oleh Admin Sekolah.`,
      type: "warning",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    // Send automated WhatsApp void notification if enabled
    if (whatsappConfig.enabled && whatsappConfig.notifyOnPayment && student && student.phone) {
      const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}).\n\n` +
        `⚠️ *PEMBATALAN / KOREKSI PEMBAYARAN SPP*\n` +
        `Transaksi pembayaran SPP Bulan *${bill.month} ${bill.year}* sebesar *Rp ${bill.amount.toLocaleString("id-ID")}* (${prevMethod} - No. Transaksi: ${prevOrderId || "-"}) telah *DIBATALKAN / DIKOREKSI* oleh pihak administrasi sekolah.\n\n` +
        `Status tagihan Anda kembali menjadi: *BELUM LUNAS (UNPAID)*.\n\n` +
        `Silakan abaikan kuitansi/bukti transaksi sebelumnya. Hubungi bagian keuangan jika ada pertanyaan.\n` +
        `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
      sendWhatsappNotification(student.phone, waMsg).catch(err => console.error("Error sending void SPP WA:", err));
    }

    saveState();
    try {
      await directSaveEntityToMysql("sppBills", bill);
    } catch (err) {
      console.error("Error direct saving cancelled sppBill to MySQL:", err);
    }
    res.json({ success: true, bill });
  });

  // Admin Bulk Waive/Free SPP due to Achievement (Academic / Non-Academic) or Non-Prestasi / Kebijakan
  app.post("/api/admin/waive-spp-bulk", async (req, res) => {
    const { studentId, billIds, achievementType, achievementDetail } = req.body;
    if (!studentId || !Array.isArray(billIds) || billIds.length === 0) {
      return res.status(400).json({ error: "Siswa dan daftar tagihan wajib dipilih." });
    }
    const student = students.find(s => s.id === studentId);
    if (!student) {
      return res.status(404).json({ error: "Siswa tidak ditemukan." });
    }

    const waivedBills: SppBill[] = [];
    const removedVoidRecordIds: string[] = [];

    for (const billId of billIds) {
      const bill = sppBills.find(b => b.id === billId && b.studentId === studentId);
      if (bill && (bill.status === "unpaid" || bill.status === "pending")) {
        bill.status = "waived";
        bill.paidAt = new Date().toISOString();
        let methodStr = `Bebas SPP Prestasi (${achievementType === 'akademik' ? 'Akademik' : 'Non-Akademik'})`;
        let codeTag = achievementType === 'akademik' ? 'ACAD' : 'NONACAD';
        if (achievementType === 'non-prestasi' || achievementType === 'keringanan') {
          methodStr = `Bebas SPP Diluar Prestasi (${achievementDetail || 'Keringanan Khusus'})`;
          codeTag = 'NONPRESTASI';
        } else if (achievementType === 'kebijakan') {
          methodStr = `Bebas SPP (Kebijakan Yayasan / ${achievementDetail || 'Khusus'})`;
          codeTag = 'KEBIJAKAN';
        }
        bill.paymentMethod = methodStr;
        bill.orderId = `ORD-WAIVED-${codeTag}-${Date.now()}-${billId.slice(-4)}`;
        (bill as any).achievementType = achievementType;
        (bill as any).achievementDetail = achievementDetail || "";
        bill.isVoidedByAdmin = false;
        bill.voidedAt = undefined;
        bill.voidReason = undefined;

        // Clean up any void records referencing this bill so background sync doesn't reset it to unpaid
        for (let i = voidedPayments.length - 1; i >= 0; i--) {
          if (voidedPayments[i].billId === bill.id) {
            removedVoidRecordIds.push(voidedPayments[i].id);
            voidedPayments.splice(i, 1);
          }
        }

        waivedBills.push(bill);
      }
    }

    if (waivedBills.length === 0) {
      return res.status(400).json({ error: "Tidak ada tagihan belum lunas yang terpilih atau dapat dibebaskan." });
    }

    // Persist directly to MySQL and clear void records
    try {
      if (typeof directSaveEntitiesBatchToMysql === "function") {
        await directSaveEntitiesBatchToMysql("sppBills", waivedBills);
      }
      for (const vId of removedVoidRecordIds) {
        if (typeof directDeleteEntityFromMysql === "function") {
          await directDeleteEntityFromMysql("voidedPayments", vId);
        }
      }
    } catch (e) {
      console.warn("Error saving waived bills directly to MySQL:", e);
    }

    // Broadcast SSE notification
    const monthsText = waivedBills.map(b => `${b.month} ${b.year}`).join(", ");
    let notifTitle = `Bebas SPP Prestasi 🏆`;
    let notifMsg = `Selamat kepada ${student.name}! Tagihan SPP bulan (${monthsText}) dibebaskan karena prestasi ${achievementType === 'akademik' ? 'Akademik' : 'Non-Akademik'}: ${achievementDetail || ""}.`;
    let waHeader = `🏆 *APRESIASI BEBAS SPP BEASISWA PRESTASI*\n` +
      `Selamat! Kami informasikan bahwa iuran SPP putra/putri Anda untuk bulan *(${monthsText})* telah *DIBEBASKAN (WAIVED)* dari kewajiban iuran bulanan.\n\n` +
      `Jenis Prestasi: *${achievementType === 'akademik' ? 'Akademik' : 'Non-Akademik'}*\n` +
      `Detail Piagam/Apresiasi: *${achievementDetail || "Apresiasi Prestasi Siswa Utama"}*\n\n` +
      `Sekolah sangat bangga atas pencapaian luar biasa yang diukir oleh putra/putri Anda. Terus asah potensi dan raih masa depan gemilang.`;

    if (achievementType === 'non-prestasi' || achievementType === 'keringanan') {
      notifTitle = `Bebas SPP (Diluar Prestasi) 🤝`;
      notifMsg = `Informasi untuk ${student.name}: Tagihan SPP bulan (${monthsText}) telah DIBEBASKAN (Bebas SPP Diluar Prestasi/Keringanan Khusus): ${achievementDetail || "Beasiswa Sosial / Keringanan"}.`;
      waHeader = `🤝 *PEMBEBASAN SPP (DILUAR PRESTASI / BEASISWA SOSIAL)*\n` +
        `Kami informasikan bahwa iuran SPP putra/putri Anda untuk bulan *(${monthsText})* telah *DIBEBASKAN (WAIVED)* dari kewajiban iuran bulanan.\n\n` +
        `Kategori: *Bebas SPP Diluar Prestasi (Keringanan / Beasiswa Sosial)*\n` +
        `Keterangan / Alasan: *${achievementDetail || "Keringanan Khusus Sekolahan"}*\n\n` +
        `Semoga bantuan ini membawa keberkahan dan kelancaran dalam menuntut ilmu di sekolah.`;
    } else if (achievementType === 'kebijakan') {
      notifTitle = `Bebas SPP (Kebijakan Yayasan) 📜`;
      notifMsg = `Informasi untuk ${student.name}: Tagihan SPP bulan (${monthsText}) telah DIBEBASKAN berdasarkan Kebijakan Yayasan/Sekolah: ${achievementDetail || "Kebijakan Khusus"}.`;
      waHeader = `📜 *PEMBEBASAN SPP (KEBIJAKAN YAYASAN / SEKOLAH)*\n` +
        `Kami informasikan bahwa iuran SPP putra/putri Anda untuk bulan *(${monthsText})* telah *DIBEBASKAN (WAIVED)*.\n\n` +
        `Kategori: *Kebijakan Yayasan / Subsidi Khusus*\n` +
        `Keterangan / Alasan: *${achievementDetail || "Kebijakan Pengurus Yayasan / Sekolah"}*\n\n` +
        `Semoga bermanfaat dan memberi kemudahan bagi kelangsungan pendidikan putra/putri Anda.`;
    }

    const notification: RealtimeNotification = {
      id: `notif-spp-waived-bulk-${Date.now()}`,
      studentId,
      title: notifTitle,
      message: notifMsg,
      type: "success",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    // Send automated WhatsApp confirmation if enabled
    if (whatsappConfig.enabled && whatsappConfig.notifyOnPayment && student && student.phone) {
      const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}).\n\n` +
        waHeader + `\n\n-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
      sendWhatsappNotification(student.phone, waMsg).catch(err => console.error("Error sending bulk waive SPP WA:", err));
    }

    saveState();
    persistEntities("sppBills", waivedBills).catch(err => console.error("Error persisting waived sppBills to MySQL:", err));
    res.json({ success: true, count: waivedBills.length });
  });

  // Admin Cancel/Revert Waived SPP
  app.post("/api/admin/cancel-spp-waived", (req, res) => {
    const { billId } = req.body;
    const bill = sppBills.find(b => b.id === billId);
    if (!bill) {
      return res.status(404).json({ error: "Tagihan SPP tidak ditemukan." });
    }
    if (bill.status !== "waived") {
      return res.status(400).json({ error: "Hanya tagihan berstatus bebas SPP yang dapat dibatalkan." });
    }

    const student = students.find(s => s.id === bill.studentId);

    bill.status = "unpaid";
    bill.paidAt = undefined;
    bill.paymentMethod = undefined;
    bill.orderId = undefined;
    delete (bill as any).achievementType;
    delete (bill as any).achievementDetail;

    // Broadcast SSE notification
    const notification: RealtimeNotification = {
      id: `notif-spp-waived-cancel-${Date.now()}`,
      studentId: bill.studentId,
      title: "Penghapusan Bebas SPP",
      message: `Pembebasan SPP ${student?.name || ""} bulan ${bill.month} ${bill.year} telah dinonaktifkan/dikoreksi oleh Admin Sekolah.`,
      type: "warning",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    saveState();
    persistEntity("sppBills", bill).catch(err => console.error("Error persisting cancelled waived sppBill to MySQL:", err));
    res.json({ success: true, bill });
  });

  // Student post withdrawal request (unconfirmed, requires admin approval)
  app.post("/api/student/withdraw-request", (req, res) => {
    const { studentId, amount, notes } = req.body;
    const student = students.find(s => s.id === studentId);
    if (!student) {
      return res.status(404).json({ error: "Siswa tidak ditemukan." });
    }

    const valAmount = Number(amount);
    if (isNaN(valAmount) || valAmount <= 0) {
      return res.status(400).json({ error: "Jumlah penarikan harus berupa angka positif." });
    }

    if (student.savingsBalance < valAmount) {
      return res.status(400).json({ error: "Maaf, saldo tabungan Anda tidak mencukupi." });
    }

    const transaction: SavingsTransaction = {
      id: `sav-${Date.now()}`,
      studentId,
      type: "withdrawal",
      amount: valAmount,
      status: "pending",
      createdAt: new Date().toISOString(),
      paymentMethod: "Manual Teller",
      notes: notes || "Pengajuan tarik tunai mandiri"
    };

    savingsTransactions.push(transaction);

    // Broadcast live SSE notifications
    const notification: RealtimeNotification = {
      id: `notif-sav-req-${Date.now()}`,
      studentId,
      title: "Pengajuan Tarik Tabungan",
      message: `Siswa ${student.name} mengajukan penarikan tunai sebesar Rp ${valAmount.toLocaleString("id-ID")}. Menunggu persetujuan admin.`,
      type: "warning",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    saveState();
    persistEntity("savingsTransactions", transaction).catch(err => console.error("Error persisting withdraw request to MySQL:", err));
    res.json({ success: true, transaction });
  });

  // Admin confirm/approve or reject pending student withdrawal request
  app.post("/api/admin/savings-confirm", async (req, res) => {
    const { transactionId, action } = req.body; // action: 'approve' | 'reject'
    const transaction = savingsTransactions.find(t => t.id === transactionId);
    if (!transaction) {
      return res.status(404).json({ error: "Data pengajuan penarikan tidak ditemukan." });
    }

    if (transaction.status !== "pending") {
      return res.status(400).json({ error: "Pengajuan penarikan ini sudah diproses sebelumnya." });
    }

    const student = students.find(s => s.id === transaction.studentId);
    if (!student) {
      return res.status(404).json({ error: "Siswa terkait tidak ditemukan." });
    }

    if (action === "approve") {
      if (student.savingsBalance < transaction.amount) {
        transaction.status = "failed";
        saveState();
        await persistEntity("savingsTransactions", transaction);
        return res.status(400).json({ error: "Gagal menyetujui. Saldo tabungan siswa saat ini tidak mencukupi." });
      }

      // Deduct balance
      student.savingsBalance -= transaction.amount;
      transaction.status = "success";

      // Broadcast success notification khusus akun siswa yang bersangkutan
      const notification: RealtimeNotification = {
        id: `notif-sav-appr-${Date.now()}`,
        studentId: student.id,
        title: "Penarikan Tabungan Disetujui ✅",
        message: `Pengajuan tarik tunai Rp ${transaction.amount.toLocaleString("id-ID")} untuk ${student.name} telah disetujui admin. Saldo saat ini: Rp ${student.savingsBalance.toLocaleString("id-ID")}.`,
        type: "payment",
        category: "pembayaran",
        createdAt: new Date().toISOString()
      };
      broadcastNotification(notification);

      // Send automated WhatsApp confirmation for savings if enabled
      if (whatsappConfig.enabled && whatsappConfig.notifyOnSavings && student.phone) {
        const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}).\n\n` +
          `📝 *NOTIFIKASI TRANSAKSI TABUNGAN SISWA*\n` +
          `Pengajuan *TARIK PENARIKAN TABUNGAN* sebesar *Rp ${transaction.amount.toLocaleString("id-ID")}* telah DISETUJUI oleh Admin:\n\n` +
          `• Status: *BERHASIL / DISETUJUI*\n` +
          `• Waktu: ${new Date().toLocaleDateString('id-ID')} pukul ${new Date().toLocaleTimeString('id-ID')}\n` +
          `• Memo: *${transaction.notes}*\n` +
          `• *SALDO AKHIR TABUNGAN*: *Rp ${student.savingsBalance.toLocaleString("id-ID")}*\n\n` +
          `Terima kasih.\n` +
          `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
        sendWhatsappNotification(student.phone, waMsg).catch(err => console.error("Error sending savings WA:", err));
      }
    } else {
      // rejection
      transaction.status = "failed";

      // Broadcast rejection notification
      const notification: RealtimeNotification = {
        id: `notif-sav-rej-${Date.now()}`,
        studentId: student.id,
        title: "Penarikan Tabungan Ditolak",
        message: `Pengajuan tarik tunai Rp ${transaction.amount.toLocaleString("id-ID")} untuk ${student.name} telah DITOLAK oleh admin.`,
        type: "warning",
        createdAt: new Date().toISOString()
      };
      broadcastNotification(notification);
    }

    saveState();
    await persistEntity("savingsTransactions", transaction);
    if (action === "approve") {
      await persistEntity("students", student);
    }
    res.json({ success: true, student, transaction });
  });

  // Admin Manual Savings Transaction (Add/Withdraw manual)
  app.post("/api/admin/savings-manual", async (req, res) => {
    const { studentId, type, amount, notes } = req.body;
    const student = students.find(s => s.id === studentId);
    if (!student) {
      return res.status(404).json({ error: "Siswa tidak ditemukan." });
    }

    const valAmount = Number(amount);
    if (isNaN(valAmount) || valAmount <= 0) {
      return res.status(400).json({ error: "Jumlah harus berupa angka positif." });
    }

    if (type === "withdrawal" && student.savingsBalance < valAmount) {
      return res.status(400).json({ error: "Saldo tabungan tidak mencukupi." });
    }

    // Process balance mutation
    if (type === "deposit") {
      student.savingsBalance += valAmount;
    } else {
      student.savingsBalance -= valAmount;
    }

    const transaction: SavingsTransaction = {
      id: `sav-${Date.now()}`,
      studentId,
      type,
      amount: valAmount,
      status: "success",
      createdAt: new Date().toISOString(),
      paymentMethod: "Manual Teller",
      notes: notes || (type === "deposit" ? "Setoran manual pihak sekolah" : "Tarik tunai manual")
    };
    savingsTransactions.push(transaction);

    // Broadcast SSE notification khusus akun siswa yang bersangkutan
    const notification: RealtimeNotification = {
      id: `notif-sav-${Date.now()}`,
      studentId,
      title: type === "deposit" ? "Setoran Tabungan Lunas / Berhasil ✅" : "Penarikan Tabungan Berhasil ✅",
      message: `Transaksi tabungan (${type === "deposit" ? "Setoran" : "Penarikan"}) sebesar Rp ${valAmount.toLocaleString("id-ID")} a.n. ${student.name} telah berhasil dicatat. Saldo tabungan saat ini: Rp ${student.savingsBalance.toLocaleString("id-ID")}.`,
      type: "payment",
      category: "pembayaran",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    // Send automated WhatsApp confirmation for savings if enabled
    if (whatsappConfig.enabled && whatsappConfig.notifyOnSavings && student.phone) {
      const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}).\n\n` +
        `📝 *NOTIFIKASI TRANSAKSI TABUNGAN SISWA*\n` +
        `Transaksi *${type === "deposit" ? "SETOR TUNAI (DEPOSIT)" : "TARIK TUNAI (WITHDRAWAL)"}* telah berhasil diproses:\n\n` +
        `• Jumlah: *Rp ${valAmount.toLocaleString("id-ID")}*\n` +
        `• Waktu: ${new Date().toLocaleDateString('id-ID')} pukul ${new Date().toLocaleTimeString('id-ID')}\n` +
        `• Memo: *${transaction.notes}*\n` +
        `• *SALDO AKHIR TABUNGAN*: *Rp ${student.savingsBalance.toLocaleString("id-ID")}*\n\n` +
        `Terima kasih telah menabung untuk masa depan pendidikan yang cemerlang.\n` +
        `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
      sendWhatsappNotification(student.phone, waMsg).catch(err => console.error("Error sending savings WA:", err));
    }

    saveState();
    persistEntity("students", student).catch(err => console.error("Error persisting student savings to MySQL:", err));
    persistEntity("savingsTransactions", transaction).catch(err => console.error("Error persisting savings tx to MySQL:", err));
    res.json({ success: true, student, transaction });
  });

  // Admin Cancel/Void Savings Transaction (Deposit or Withdrawal, Manual or Online)
  app.post("/api/admin/cancel-savings-transaction", async (req, res) => {
    const { transactionId } = req.body;
    const transaction = savingsTransactions.find(t => t.id === transactionId);
    if (!transaction) {
      return res.status(404).json({ error: "Transaksi tabungan tidak ditemukan." });
    }

    const student = students.find(s => s.id === transaction.studentId);
    if (!student) {
      return res.status(404).json({ error: "Siswa tidak ditemukan untuk transaksi ini." });
    }

    // Handle Pending transaction cancellation (e.g. pending online deposit)
    if (transaction.status === "pending") {
      transaction.status = "failed";
      transaction.isVoidedByAdmin = true;
      transaction.voidedAt = new Date().toISOString();
      transaction.voidReason = "Dibatalkan / Dikoreksi oleh Admin";
      transaction.notes = transaction.notes 
        ? `${transaction.notes.replace(/\s*\(Dibatalkan.*?\)/gi, "")} (Dibatalkan Admin)` 
        : "Setoran Tabungan Online (Dibatalkan Admin)";

      if (transaction.orderId) {
        const mtTx = midtransTransactions.find(m => m.orderId === transaction.orderId);
        if (mtTx && (mtTx.transactionStatus === "pending" || !mtTx.transactionStatus)) {
          mtTx.transactionStatus = "cancel";
          (mtTx as any).isVoidedByAdmin = true;
          mtTx.description = `${(mtTx.description || "Setoran Tabungan").replace(/\s*\(Dibatalkan.*?\)/gi, "")} (Dibatalkan Admin)`;
        }
      }

      // Create a notification for real-time update
      const notification: RealtimeNotification = {
        id: `notif-sav-cancel-${Date.now()}`,
        studentId: student.id,
        title: "Pembatalan Setoran Tabungan Online",
        message: `Setoran Tabungan Online (Pending) sebesar Rp ${transaction.amount.toLocaleString("id-ID")} telah DIBATALKAN oleh Admin.`,
        type: "info",
        createdAt: new Date().toISOString()
      };
      notifications.unshift(notification);
      try {
        broadcastNotification(notification);
      } catch (err) {
        console.warn("Failed to broadcast SSE:", err);
      }

      saveState();
      persistEntity("savingsTransactions", transaction).catch(err => console.error("Error persisting cancelled pending savings tx to MySQL:", err));
      return res.json({ 
        success: true, 
        message: "Setoran tabungan online yang berstatus pending berhasil dibatalkan.", 
        student, 
        transaction 
      });
    }

    if (transaction.status !== "success") {
      return res.status(400).json({ error: "Transaksi tabungan ini sudah dibatalkan atau tidak dalam status sukses." });
    }

    // Rollback student's balance for successful transaction
    if (transaction.type === "deposit") {
      if (student.savingsBalance < transaction.amount) {
        return res.status(400).json({
          error: `Pembatalan setoran gagal karena sisa saldo tabungan siswa saat ini (Rp ${student.savingsBalance.toLocaleString("id-ID")}) kurang dari nominal setoran (Rp ${transaction.amount.toLocaleString("id-ID")}).`
        });
      }
      student.savingsBalance -= transaction.amount;
    } else if (transaction.type === "withdrawal") {
      student.savingsBalance += transaction.amount;
    }

    // Mark transaction as failed/cancelled
    transaction.status = "failed";
    transaction.isVoidedByAdmin = true;
    transaction.voidedAt = new Date().toISOString();
    transaction.voidReason = "Dibatalkan / Dikoreksi oleh Admin";
    transaction.notes = `[DIBATALKAN ADMIN] ${transaction.notes || ""}`;

    if (transaction.orderId) {
      const mtTx = midtransTransactions.find(m => m.orderId === transaction.orderId);
      if (mtTx) {
        mtTx.transactionStatus = "cancel";
        (mtTx as any).isVoidedByAdmin = true;
        mtTx.description = `${(mtTx.description || "Setoran Tabungan").replace(/\s*\(Dibatalkan.*?\)/gi, "")} (Dibatalkan Admin)`;
      }
    }

    // Create a notification for real-time update
    const notification: RealtimeNotification = {
      id: `notif-sav-cancel-${Date.now()}`,
      studentId: student.id,
      title: `Pembatalan ${transaction.type === "deposit" ? "Setoran" : "Penarikan"} Tabungan`,
      message: `Transaksi ${transaction.type === "deposit" ? "Setor" : "Tarik"} sebesar Rp ${transaction.amount.toLocaleString("id-ID")} telah DIBATALKAN oleh Admin. Saldo saat ini: Rp ${student.savingsBalance.toLocaleString("id-ID")}.`,
      type: "warning",
      createdAt: new Date().toISOString()
    };
    notifications.unshift(notification);
    try {
      broadcastNotification(notification);
    } catch (err) {
      console.warn("Failed to broadcast SSE:", err);
    }

    // Send automated WhatsApp confirmation for savings cancellation if enabled
    if (whatsappConfig.enabled && whatsappConfig.notifyOnSavings && student.phone) {
      const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}).\n\n` +
        `⚠️ *PEMBATALAN TRANSAKSI TABUNGAN SISWA*\n` +
        `Transaksi *${transaction.type === "deposit" ? "SETORAN (DEPOSIT)" : "TARIK TUNAI (WITHDRAWAL)"}* sebesar *Rp ${transaction.amount.toLocaleString("id-ID")}* telah *DIBATALKAN / DIKOREKSI* oleh Admin Sekolah.\n\n` +
        `• *SALDO AKHIR TABUNGAN SISWA*: *Rp ${student.savingsBalance.toLocaleString("id-ID")}*\n\n` +
        `Terima kasih atas perhatian Anda.\n` +
        `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
      sendWhatsappNotification(student.phone, waMsg).catch(err => console.error("Error sending savings cancel WA:", err));
    }

    saveState();
    await Promise.all([
      persistEntity("students", student),
      persistEntity("savingsTransactions", transaction)
    ]);
    res.json({ success: true, student, transaction });
  });

  // Admin Clear All Savings & History for a Student (by NIS or ID)
  app.post("/api/admin/clear-student-savings", (req, res) => {
    const { nis, studentId } = req.body;
    const student = students.find(s => 
      (studentId && s.id === studentId) || 
      (nis && String(s.nis).trim() === String(nis).trim())
    );

    if (!student) {
      return res.status(404).json({ error: "Siswa tidak ditemukan." });
    }

    const sId = student.id;
    const sNis = String(student.nis).trim();

    // Reset savings balance to 0
    student.savingsBalance = 0;

    // Remove all savings transactions for this student
    let removedCount = 0;
    for (let i = savingsTransactions.length - 1; i >= 0; i--) {
      const tx = savingsTransactions[i];
      if (tx.studentId === sId || ((tx as any).studentNis && String((tx as any).studentNis).trim() === sNis)) {
        savingsTransactions.splice(i, 1);
        removeEntity("savingsTransactions", tx.id).catch(err => console.error(err));
        removedCount++;
      }
    }

    saveState();
    persistEntity("students", student).catch(err => console.error("Error persisting cleared student savings to MySQL:", err));

    return res.json({
      success: true,
      message: `Saldo tabungan ${student.name} (NIS: ${student.nis}) di-reset ke Rp 0 dan ${removedCount} riwayat transaksi dihapus.`,
      student,
      removedCount
    });
  });

  // Admin Bulk Savings Withdrawal (per grade, per class, or specific student checklist — general or settling Misc Bills)
  app.post("/api/admin/savings-bulk-withdraw", async (req, res) => {
    const {
      grade,
      targetClass,
      studentIds,
      amount,
      notes,
      allowDebt,
      withdrawalPurpose,
      miscBillTitle
    } = req.body || {};

    const isMiscBillMode = withdrawalPurpose === "misc_bill" || Boolean(miscBillTitle && String(miscBillTitle).trim());
    const normalizedMiscTitle = String(miscBillTitle || "").trim();

    if (isMiscBillMode) {
      if (!normalizedMiscTitle) {
        return res.status(400).json({ error: "Silakan pilih jenis Tagihan Lain-Lain yang akan dilunasi." });
      }
      await ensureMysqlHydratedForRequest(12000, false);
    }

    const valAmount = Number(amount);
    if (!isMiscBillMode && (isNaN(valAmount) || valAmount <= 0)) {
      return res.status(400).json({ error: "Jumlah penarikan harus berupa angka positif." });
    }

    const customNotes = (notes && String(notes).trim())
      ? String(notes).trim()
      : isMiscBillMode
        ? `Pembayaran Tagihan Lain-Lain: ${normalizedMiscTitle}`
        : (targetClass ? `Penarikan massal kelas ${targetClass}` : (grade ? `Penarikan massal tingkat ${grade}` : "Penarikan tabungan massal"));

    // Determine target students
    let targetStudents: Student[] = [];

    if (Array.isArray(studentIds) && studentIds.length > 0) {
      const idSet = new Set(studentIds.map(String));
      targetStudents = students.filter(s => idSet.has(s.id));
    } else if (targetClass && targetClass !== "all") {
      targetStudents = students.filter(student => {
        const cls = String(student.class || "").trim().toLowerCase();
        const isNotActive = (student.mutationDate && student.mutationDate.trim() !== '') ||
          cls.includes("mutasi") || cls.includes("alumni") || cls.includes("lulus");
        if (isNotActive) return false;
        return cls === String(targetClass).trim().toLowerCase();
      });
    } else if (grade && grade !== "all" && ["7", "8", "9"].includes(String(grade))) {
      targetStudents = students.filter(student => {
        const cls = String(student.class || "").trim().toLowerCase();
        const isNotActive = (student.mutationDate && student.mutationDate.trim() !== '') ||
          cls.includes("mutasi") || cls.includes("alumni") || cls.includes("lulus");
        if (isNotActive) return false;
        return cls.startsWith(String(grade).toLowerCase());
      });
    } else {
      // All active students (excluding alumni and mutasi keluar)
      targetStudents = students.filter(s => {
        const cls = String(s.class || "").toLowerCase();
        const isNotActive = (s.mutationDate && s.mutationDate.trim() !== '') ||
          cls.includes("mutasi") || cls.includes("alumni") || cls.includes("lulus");
        return !isNotActive;
      });
    }

    if (targetStudents.length === 0) {
      return res.status(404).json({ error: "Tidak ada siswa yang dipilih atau ditemukan untuk penarikan massal." });
    }

    let successCount = 0;
    let skippedCount = 0;
    let skippedNoBillCount = 0;
    let totalDeducted = 0;
    let paidMiscCount = 0;
    const bulkTxs: SavingsTransaction[] = [];
    const affectedStudents: Student[] = [];
    const updatedMiscBills: MiscBill[] = [];
    const nowISO = new Date().toISOString();
    const batchTimestamp = Date.now();
    const miscTitleLower = normalizedMiscTitle.toLowerCase();

    for (let idx = 0; idx < targetStudents.length; idx++) {
      const student = targetStudents[idx];
      const currentBal = Number(student.savingsBalance) || 0;

      if (isMiscBillMode) {
        // Locate unpaid MiscBill matching the selected title for this student
        const studentNisStr = String(student.nis || "").trim();
        const targetBill = miscBills.find(b =>
          b.status !== "paid" &&
          String(b.title || "").trim().toLowerCase() === miscTitleLower &&
          (b.studentId === student.id ||
            (studentNisStr && String(b.studentId || "").trim() === studentNisStr) ||
            (studentNisStr && String(b.studentId || "").trim() === `std-${studentNisStr}`))
        );

        if (!targetBill) {
          skippedNoBillCount++;
          continue;
        }

        const billAmount = Number(targetBill.amount) || 0;
        if (billAmount <= 0) {
          skippedNoBillCount++;
          continue;
        }

        if (!allowDebt && currentBal < billAmount) {
          skippedCount++;
          continue;
        }

        const orderId = `MISC-SAV-BULK-${batchTimestamp}-${idx + 1}`;
        student.savingsBalance = currentBal - billAmount;
        totalDeducted += billAmount;
        successCount++;
        paidMiscCount++;
        affectedStudents.push(student);

        // Mark MiscBill as paid
        targetBill.status = "paid";
        targetBill.paidAt = nowISO;
        targetBill.paymentMethod = "Potong Tabungan (Massal)";
        targetBill.orderId = orderId;
        targetBill.isVoidedByAdmin = false;
        delete targetBill.voidedAt;
        delete targetBill.voidReason;

        // Clean up any voided registry entry for this bill
        const vpIdx = voidedPayments.findIndex(v => v.billId === targetBill.id);
        if (vpIdx !== -1) {
          voidedPayments.splice(vpIdx, 1);
        }

        updatedMiscBills.push(targetBill);

        // Create savings withdrawal record linked to the misc bill orderId
        const transaction: SavingsTransaction = {
          id: `sav-bulk-misc-${batchTimestamp}-${idx + 1}-${student.id}`,
          studentId: student.id,
          studentNis: student.nis,
          type: "withdrawal",
          amount: billAmount,
          status: "success",
          createdAt: nowISO,
          paymentMethod: "Potong Tabungan (Massal)",
          orderId,
          notes: customNotes
        };
        savingsTransactions.push(transaction);
        bulkTxs.push(transaction);

        // Broadcast student notification
        const studentNotification: RealtimeNotification = {
          id: `notif-sav-bulk-misc-${batchTimestamp}-${idx + 1}-${student.id}`,
          studentId: student.id,
          title: `Pembayaran ${targetBill.title} Lunas (Potong Tabungan) ✅`,
          message: `Tabungan Anda ditarik sebesar Rp ${billAmount.toLocaleString("id-ID")} untuk pelunasan tagihan "${targetBill.title}". Status tagihan kini LUNAS. Sisa saldo tabungan: Rp ${student.savingsBalance.toLocaleString("id-ID")}.`,
          type: "payment",
          category: "pembayaran",
          createdAt: nowISO
        };
        broadcastNotification(studentNotification);

        // Send automated WhatsApp notification (if enabled)
        if (whatsappConfig.enabled && (whatsappConfig.notifyOnSavings || whatsappConfig.notifyOnPayment) && student.phone) {
          const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}, Kelas: ${student.class || '-'}).\n\n` +
            `📝 *NOTIFIKASI PELUNASAN TAGIHAN VIA POTONG TABUNGAN*\n` +
            `Telah diproses *PENARIKAN TABUNGAN MASSAL* untuk pembayaran tagihan sekolah:\n\n` +
            `• Tagihan Dilunasi: *${targetBill.title}*\n` +
            `• Nominal Dipotong: *Rp ${billAmount.toLocaleString("id-ID")}*\n` +
            `• Status Tagihan: *LUNAS (PAID)*\n` +
            `• No. Transaksi: *${orderId}*\n` +
            `• Tanggal: ${new Date().toLocaleDateString('id-ID')} pukul ${new Date().toLocaleTimeString('id-ID')}\n` +
            `• *SISA SALDO TABUNGAN*: *Rp ${student.savingsBalance.toLocaleString("id-ID")}*\n\n` +
            `Terima kasih.\n` +
            `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
          sendWhatsappNotification(student.phone, waMsg).catch(err => console.error(`Error sending bulk misc-savings WA for ${student.name}:`, err));
        }

        continue;
      }

      // General bulk savings withdrawal
      if (!allowDebt && currentBal < valAmount) {
        skippedCount++;
        continue;
      }

      const deductVal = valAmount;
      student.savingsBalance = currentBal - deductVal;
      totalDeducted += deductVal;
      successCount++;
      affectedStudents.push(student);

      // Create transaction record
      const transaction: SavingsTransaction = {
        id: `sav-bulk-${batchTimestamp}-${Math.floor(Math.random() * 1000)}-${student.id}`,
        studentId: student.id,
        studentNis: student.nis,
        type: "withdrawal",
        amount: deductVal,
        status: "success",
        createdAt: nowISO,
        paymentMethod: "Manual Teller (Massal)",
        notes: customNotes
      };
      savingsTransactions.push(transaction);
      bulkTxs.push(transaction);

      // Create dynamic notification for this specific student/parents
      const studentNotification: RealtimeNotification = {
        id: `notif-sav-bulk-st-${batchTimestamp}-${idx + 1}-${student.id}`,
        studentId: student.id,
        title: "Penarikan Tabungan Massal",
        message: `Tabungan Anda ditarik massal sebesar Rp ${deductVal.toLocaleString("id-ID")} untuk: ${customNotes}. Saldo baru: Rp ${student.savingsBalance.toLocaleString("id-ID")}.`,
        type: "warning",
        createdAt: nowISO
      };
      broadcastNotification(studentNotification);

      // Send automated WhatsApp notification (if enabled)
      if (whatsappConfig.enabled && whatsappConfig.notifyOnSavings && student.phone) {
        const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}, Kelas: ${student.class || '-'}).\n\n` +
          `📝 *NOTIFIKASI TRANSAKSI TABUNGAN SISWA*\n` +
          `Telah diproses *PENARIKAN TABUNGAN MASSAL* oleh Teller Sekolah:\n\n` +
          `• Jumlah Penarikan: *Rp ${deductVal.toLocaleString("id-ID")}*\n` +
          `• Keperluan: *${customNotes}*\n` +
          `• Tanggal: ${new Date().toLocaleDateString('id-ID')} pukul ${new Date().toLocaleTimeString('id-ID')}\n` +
          `• Status: *BERHASIL*\n` +
          `• *SALDO AKHIR TABUNGAN*: *Rp ${student.savingsBalance.toLocaleString("id-ID")}*\n\n` +
          `Terima kasih.\n` +
          `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
        sendWhatsappNotification(student.phone, waMsg).catch(err => console.error(`Error sending bulk savings WA for ${student.name}:`, err));
      }
    }

    if (successCount === 0) {
      if (isMiscBillMode) {
        if (skippedCount > 0 && skippedNoBillCount === 0) {
          return res.status(400).json({
            error: `Semua siswa terpilih (${skippedCount} siswa) yang memiliki tagihan "${normalizedMiscTitle}" dilewati karena saldo tabungan tidak mencukupi dan opsi saldo minus tidak dicentang.`
          });
        }
        return res.status(400).json({
          error: `Tidak ada siswa terpilih yang dapat diproses untuk tagihan "${normalizedMiscTitle}" (${skippedNoBillCount} sudah lunas/tidak memiliki tagihan${skippedCount > 0 ? `, ${skippedCount} saldo tabungan kurang` : ''}).`
        });
      }
      if (skippedCount > 0) {
        return res.status(400).json({
          error: `Semua siswa terpilih (${skippedCount} siswa) dilewati karena saldo tidak mencukupi (Rp ${valAmount.toLocaleString("id-ID")}) dan opsi saldo minus tidak dicentang.`
        });
      }
    }

    const scopeLabel = Array.isArray(studentIds) && studentIds.length > 0
      ? (targetClass ? `Kelas ${targetClass} (${studentIds.length} Siswa Terpilih)` : `${studentIds.length} Siswa Pilihan Ceklist`)
      : (targetClass ? `Kelas ${targetClass}` : (grade && grade !== "all" ? `Tingkat ${grade}` : "Pilihan Siswa"));

    const schoolNotification: RealtimeNotification = {
      id: `notif-bulk-sav-sch-${batchTimestamp}`,
      title: isMiscBillMode
        ? `Pelunasan Massal "${normalizedMiscTitle}" via Tabungan (${scopeLabel})`
        : `Penarikan Tabungan Massal (${scopeLabel}) Berhasil`,
      message: isMiscBillMode
        ? `Diproses penarikan tabungan massal (${scopeLabel}) untuk pelunasan tagihan "${normalizedMiscTitle}". Sebanyak ${paidMiscCount} tagihan berhasil LUNAS${skippedCount > 0 ? `, ${skippedCount} dilewati (saldo kurang)` : ''}${skippedNoBillCount > 0 ? `, ${skippedNoBillCount} sudah lunas/tanpa tagihan` : ''}. Total dana: Rp ${totalDeducted.toLocaleString("id-ID")}.`
        : `Diproses penarikan tabungan massal (${scopeLabel}) sebesar Rp ${valAmount.toLocaleString("id-ID")} per siswa untuk "${customNotes}". Sebanyak ${successCount} siswa didebet${skippedCount > 0 ? `, ${skippedCount} dilewati (saldo kurang)` : ''}, total dana dihimpun: Rp ${totalDeducted.toLocaleString("id-ID")}.`,
      type: "success",
      createdAt: nowISO
    };
    broadcastNotification(schoolNotification);

    saveState();
    const persistPromises: Promise<any>[] = [];
    if (affectedStudents.length > 0) {
      persistPromises.push(persistEntities("students", affectedStudents).catch(err => console.error("Error persisting bulk withdraw students to MySQL:", err)));
    }
    if (bulkTxs.length > 0) {
      persistPromises.push(persistEntities("savingsTransactions", bulkTxs).catch(err => console.error("Error persisting bulk withdraw txs to MySQL:", err)));
    }
    if (updatedMiscBills.length > 0) {
      persistPromises.push(persistEntities("miscBills", updatedMiscBills).catch(err => console.error("Error persisting bulk paid miscBills to MySQL:", err)));
    }
    if (persistPromises.length > 0) {
      await Promise.allSettled(persistPromises);
    }

    res.json({
      success: true,
      successCount,
      skippedCount,
      skippedNoBillCount,
      paidMiscCount,
      miscBillTitle: isMiscBillMode ? normalizedMiscTitle : undefined,
      totalDeducted,
      message: isMiscBillMode
        ? `Berhasil melunasi tagihan "${normalizedMiscTitle}" via potong tabungan untuk ${paidMiscCount} siswa${skippedCount > 0 ? ` (${skippedCount} dilewati karena saldo kurang)` : ''}${skippedNoBillCount > 0 ? ` (${skippedNoBillCount} sudah lunas/tanpa tagihan)` : ''}.`
        : `Berhasil memproses penarikan tabungan massal untuk ${successCount} siswa${skippedCount > 0 ? ` (${skippedCount} siswa dilewati karena saldo tidak cukup)` : ''}. Keperluan: ${customNotes}.`
    });
  });

  // 1. Create Student (with initial savings & automatic SPP bills)
  app.post("/api/admin/students", async (req, res) => {
    const { nis, name, class: className, email, phone, initialSavings, gender, password, customSppRate } = req.body;
    
    if (!nis || !name || !className) {
      return res.status(400).json({ error: "Siswa baru harus memiliki NIS, Nama, dan Kelas." });
    }

    // Check if NIS already exists
    const duplicate = students.find(s => s.nis === nis);
    if (duplicate) {
      return res.status(400).json({ error: `Nomor Induk Siswa (NIS) ${nis} sudah terdaftar.` });
    }

    const newStudentId = `std-${Date.now()}`;
    const parsedSavings = Number(initialSavings) || 0;
    const parsedCustomSpp = (customSppRate !== undefined && customSppRate !== null && customSppRate !== "" && !isNaN(Number(customSppRate)) && Number(customSppRate) > 0)
      ? Number(customSppRate)
      : undefined;

    const newStudent: Student = {
      id: newStudentId,
      nis,
      name,
      class: className,
      email: email || "",
      phone: phone || "",
      savingsBalance: parsedSavings,
      gender: gender || "",
      password: password ? String(password).trim() : nis.toString().trim(),
      customSppRate: parsedCustomSpp
    };

    students.push(newStudent);

    // Find all distinct start years in the existing SPP bills database
    const startYears = Array.from(new Set(sppBills.map(b => {
      const isFirstHalf = ["Juli", "Agustus", "September", "Oktober", "November", "Desember"].includes(b.month);
      return isFirstHalf ? b.year : b.year - 1;
    })));

    // Fallback to 2025 if no bills exist yet
    if (startYears.length === 0) {
      startYears.push(2025);
    }

    // Pre-populate SPP bills for all active student academic years
    const newStudentBills: SppBill[] = [];
    startYears.forEach(startYear => {
      months.forEach((month, mIdx) => {
        const billYear = mIdx < 6 ? startYear : startYear + 1;
        const isGrade7 = className.trim().startsWith("7") || className.trim().toUpperCase().startsWith("VII");
        const isJuly = month === "Juli";
        const isPaid = isGrade7 && isJuly;
        const billObj: SppBill = {
          id: `bill-${newStudentId}-${startYear}-${mIdx}`,
          studentId: newStudentId,
          month: month,
          year: billYear,
          amount: getSppAmountForStudent(newStudent, className),
          status: isPaid ? "paid" : "unpaid",
          paidAt: isPaid ? new Date().toISOString() : undefined,
          paymentMethod: isPaid ? "Lunas Pendaftaran" : undefined,
          orderId: isPaid ? `ORD-REGISTRATION-${newStudentId}` : undefined
        };
        sppBills.push(billObj);
        newStudentBills.push(billObj);
      });
    });

    // If initial savings balance is provided, record a savings transaction
    let initialSavingsTx: SavingsTransaction | null = null;
    if (parsedSavings !== 0) {
      initialSavingsTx = {
        id: `sav-${newStudentId}-init`,
        studentId: newStudentId,
        type: parsedSavings > 0 ? "deposit" : "withdrawal",
        amount: Math.abs(parsedSavings),
        status: "success",
        createdAt: new Date().toISOString(),
        paymentMethod: "Manual Teller",
        notes: parsedSavings > 0 ? "Setoran Awal saat Pendaftaran" : "Tarik Saldo Awal (Saldo Minus) saat Pendaftaran"
      };
      savingsTransactions.push(initialSavingsTx);
    }

    // Broadcast SSE notification
    const notification: RealtimeNotification = {
      id: `notif-new-student-${Date.now()}`,
      studentId: newStudentId,
      title: "Siswa Baru Terdaftar",
      message: `Siswa baru bernama ${name} (${nis}) kelas ${className} telah didaftarkan di sistem MA'ARIF NU.`,
      type: "success",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    // Save local state cache immediately
    saveState();

    // Directly persist student to MySQL table immediately
    try {
      await persistEntity("students", newStudent);
      if (newStudentBills.length > 0) {
        persistEntities("sppBills", newStudentBills).catch(err => console.error("Error persisting new student SPP bills to MySQL:", err));
      }
      if (initialSavingsTx) {
        persistEntity("savingsTransactions", initialSavingsTx).catch(err => console.error("Error persisting initial savings to MySQL:", err));
      }
    } catch (err: any) {
      console.error("[MySQL Student Direct Persistence Error]:", err?.message || err);
    }

    res.json({ success: true, student: newStudent });
  });

  // 2. Update Student
  app.put("/api/admin/students/:id", async (req, res) => {
    const { nis, name, class: className, email, phone, password, gender, mutationDate, mutationReason, mutationDestination } = req.body;
    const student = students.find(s => s.id === req.params.id);
    
    if (!student) {
      return res.status(404).json({ error: "Siswa tidak ditemukan." });
    }

    if (!nis || !name || !className) {
      return res.status(400).json({ error: "NIS, Nama, dan Kelas tidak boleh kosong." });
    }

    // Check if NIS already exists under another student
    const duplicate = students.find(s => s.nis === nis && s.id !== student.id);
    if (duplicate) {
      return res.status(400).json({ error: `Nomor Induk Siswa (NIS) ${nis} sudah terdaftar di siswa lain.` });
    }

    const previousClass = student.class;
    const previousCustomSppRate = student.customSppRate;

    student.nis = nis;
    student.name = name;
    student.class = className;
    student.email = email || "";
    student.phone = phone || "";
    student.gender = gender || "";
    student.mutationDate = mutationDate;
    student.mutationReason = mutationReason;
    student.mutationDestination = mutationDestination;

    if (req.body.customSppRate !== undefined) {
      const parsedVal = req.body.customSppRate;
      if (parsedVal === null || parsedVal === "" || parsedVal === 0 || parsedVal === "0") {
        student.customSppRate = undefined;
      } else {
        const numVal = Number(parsedVal);
        student.customSppRate = (!isNaN(numVal) && numVal > 0) ? numVal : undefined;
      }
    }

    // Buku Induk Fields
    student.nisn = req.body.nisn;
    student.nickname = req.body.nickname;
    student.nik = req.body.nik;
    student.birthPlace = req.body.birthPlace;
    student.birthDate = req.body.birthDate;
    student.kkNumber = req.body.kkNumber;
    student.birthCertNumber = req.body.birthCertNumber;
    student.livingWith = req.body.livingWith;
    student.childOrder = req.body.childOrder;
    student.siblingsCount = req.body.siblingsCount;
    student.stepSiblingsCount = req.body.stepSiblingsCount;
    student.address = req.body.address;
    student.googleDriveLink = req.body.googleDriveLink;

    // Ayah
    student.fatherName = req.body.fatherName;
    student.fatherNik = req.body.fatherNik;
    student.fatherBirthPlace = req.body.fatherBirthPlace;
    student.fatherBirthDate = req.body.fatherBirthDate;
    student.fatherEducation = req.body.fatherEducation;
    student.fatherOccupation = req.body.fatherOccupation;
    student.fatherIncome = req.body.fatherIncome;
    student.fatherAddress = req.body.fatherAddress;
    student.fatherPhone = req.body.fatherPhone;
    student.fatherStatus = req.body.fatherStatus;

    // Ibu
    student.motherName = req.body.motherName;
    student.motherNik = req.body.motherNik;
    student.motherBirthPlace = req.body.motherBirthPlace;
    student.motherBirthDate = req.body.motherBirthDate;
    student.motherEducation = req.body.motherEducation;
    student.motherOccupation = req.body.motherOccupation;
    student.motherIncome = req.body.motherIncome;
    student.motherAddress = req.body.motherAddress;
    student.motherPhone = req.body.motherPhone;
    student.motherStatus = req.body.motherStatus;

    // Wali
    student.guardianName = req.body.guardianName;
    student.guardianNik = req.body.guardianNik;
    student.guardianBirthPlace = req.body.guardianBirthPlace;
    student.guardianBirthDate = req.body.guardianBirthDate;
    student.guardianEducation = req.body.guardianEducation;
    student.guardianOccupation = req.body.guardianOccupation;
    student.guardianIncome = req.body.guardianIncome;
    student.guardianAddress = req.body.guardianAddress;
    student.guardianPhone = req.body.guardianPhone;
    student.guardianStatus = req.body.guardianStatus;
    student.guardianIsSameAsFather = !!req.body.guardianIsSameAsFather;
    
    if (password !== undefined) {
      student.password = String(password).trim();
    }

    // Sync student unpaid bills with the SPP rate corresponding to their new class grade or custom rate
    let updatedBillsCount = 0;
    const modifiedBills: SppBill[] = [];
    if (previousClass !== className || previousCustomSppRate !== student.customSppRate) {
      const newRate = getSppAmountForStudent(student, className);
      sppBills.forEach(bill => {
        if (bill.studentId === student.id && bill.status === "unpaid") {
          if (bill.amount !== newRate) {
            bill.amount = newRate;
            updatedBillsCount++;
            modifiedBills.push(bill);
          }
        }
      });
    }

    // Automatically purge unpaid/pending bills for mutated students starting from the month of mutation and subsequent months
    const purgedCount = purgeMutatedStudentUnpaidBills();

    saveState();

    // Directly persist updated student to MySQL immediately
    try {
      await persistEntity("students", student);
      if (modifiedBills.length > 0) {
        persistEntities("sppBills", modifiedBills).catch(err => console.error("Error persisting updated student bills to MySQL:", err));
      }
    } catch (err: any) {
      console.error("[MySQL Student Direct Update Error]:", err?.message || err);
    }

    // Broadcast SSE notification
    const notification: RealtimeNotification = {
      id: `notif-update-std-${Date.now()}`,
      studentId: student.id,
      title: "Data Siswa Diperbarui",
      message: `Data siswa ${name} (${nis}) telah diperbarui oleh Admin. ${updatedBillsCount > 0 ? `Sebanyak ${updatedBillsCount} tagihan Belum Lunas (Unpaid) disesuaikan ke tarif SPP kelas baru.` : ''}`,
      type: "info",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, student });
  });

  // 3. Delete Student (with safe cascading)
  app.delete("/api/admin/students/:id", async (req, res) => {
    const studentIndex = students.findIndex(s => s.id === req.params.id);
    if (studentIndex === -1) {
      return res.status(404).json({ error: "Siswa tidak ditemukan." });
    }

    const studentId = req.params.id;
    const studentName = students[studentIndex].name;
    const studentNIS = students[studentIndex].nis;

    // Filter out student
    students.splice(studentIndex, 1);
    recordIntentionalStudentDeletion(1);
    await removeEntity("students", studentId).catch(err => console.error(err));

    // Cascading delete the student's bills & transactions
    for (let i = sppBills.length - 1; i >= 0; i--) {
      if (sppBills[i].studentId === studentId) {
        const removedBill = sppBills.splice(i, 1)[0];
        removeEntity("sppBills", removedBill.id).catch(err => console.error(err));
      }
    }
    for (let i = savingsTransactions.length - 1; i >= 0; i--) {
      if (savingsTransactions[i].studentId === studentId) {
        const removedTx = savingsTransactions.splice(i, 1)[0];
        removeEntity("savingsTransactions", removedTx.id).catch(err => console.error(err));
      }
    }

    saveState();

    // Broadcast SSE notification
    const notification: RealtimeNotification = {
      id: `notif-delete-std-${Date.now()}`,
      title: "Siswa Dihapus",
      message: `Siswa bernama ${studentName} (${studentNIS}) beserta seluruh riwayat keuangan & SPP-nya telah dihapus permanen.`,
      type: "warning",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ success: true, message: `Siswa ${studentName} berhasil dihapus.` });
  });

  // 2b. Edit Massal NIS Siswa (NISN Tetap / Tidak Berubah)
  app.post("/api/admin/students/bulk-update-nis", (req, res) => {
    try {
      const { updates } = req.body;
      if (!Array.isArray(updates) || updates.length === 0) {
        return res.status(400).json({ error: "Daftar pembaruan NIS tidak boleh kosong." });
      }

      // Pre-validate for duplicate NIS among students and inside updates
      const newNisSet = new Set<string>();
      for (const item of updates) {
        const cleanNis = String(item.newNis || "").trim();
        if (!cleanNis) {
          return res.status(400).json({ error: "Setiap siswa harus memiliki nomor NIS yang valid (tidak boleh kosong)." });
        }
        if (newNisSet.has(cleanNis)) {
          return res.status(400).json({ error: `Nomor NIS ${cleanNis} duplikat di dalam daftar perubahan massal.` });
        }
        newNisSet.add(cleanNis);
      }

      // Check against existing students that are NOT in this update list
      const updateStudentIds = new Set(updates.map(u => u.studentId));
      for (const item of updates) {
        const cleanNis = String(item.newNis).trim();
        const existingOther = students.find(s => !updateStudentIds.has(s.id) && String(s.nis).trim() === cleanNis);
        if (existingOther) {
          return res.status(400).json({ 
            error: `Nomor NIS ${cleanNis} sudah digunakan oleh siswa lain (${existingOther.name} - Kelas ${existingOther.class}).` 
          });
        }
      }

      let updatedCount = 0;
      const updatedList: Array<{ id: string; name: string; oldNis: string; newNis: string; nisn: string }> = [];

      updates.forEach(item => {
        const student = students.find(s => s.id === item.studentId);
        if (!student) return;

        const oldNis = student.nis;
        const cleanNewNis = String(item.newNis).trim();

        // Update NIS only - NISN tetap/tidak berubah
        student.nis = cleanNewNis;

        // If email was default generated using old NIS, update email and password if still matching
        if (student.email && student.email.endsWith("@smpmaarifnu.sch.id") && student.email.includes(oldNis)) {
          student.email = student.email.replace(oldNis, cleanNewNis);
        }
        if (student.password === oldNis) {
          student.password = cleanNewNis;
        }

        updatedCount++;
        updatedList.push({
          id: student.id,
          name: student.name,
          oldNis,
          newNis: cleanNewNis,
          nisn: student.nisn || ""
        });
      });

      saveState();

      // Persist updated students to MySQL immediately
      const modifiedStudents = updates.map(u => students.find(s => s.id === u.studentId)).filter(Boolean);
      if (modifiedStudents.length > 0) {
        persistEntities("students", modifiedStudents).catch(err => console.error("Error persisting bulk NIS updates to MySQL:", err));
      }

      // Broadcast notification
      const notification: RealtimeNotification = {
        id: `notif-bulk-nis-${Date.now()}`,
        title: "Penyesuaian Massal NIS",
        message: `Sebanyak ${updatedCount} siswa telah disesuaikan nomor induknya (NIS). NISN tetap utuh sesuai data pokok siswa.`,
        type: "info",
        createdAt: new Date().toISOString()
      };
      broadcastNotification(notification);

      res.json({
        success: true,
        message: `Berhasil memperbarui NIS untuk ${updatedCount} siswa secara massal. NISN masing-masing siswa tetap aman dan tidak berubah.`,
        updatedCount,
        updatedList
      });
    } catch (err: any) {
      console.error("Error bulk updating student NIS:", err);
      res.status(500).json({ error: "Gagal memperbarui NIS massal: " + err.message });
    }
  });

  // 3a. Massal Kenaikan Kelas (Otomatis mengaktifkan Tahun Ajaran SPP Baru)
  app.post("/api/admin/students/promote-all", (req, res) => {
    let promotedCount = 0;
    let graduatedCount = 0;
    let updatedBillsCount = 0;

    // 1. Calculate the current latest starting year of the existing academic years
    const existingStartYears = Array.from(new Set(sppBills.map(b => {
      const isFirstHalf = ["Juli", "Agustus", "September", "Oktober", "November", "Desember"].includes(b.month);
      return isFirstHalf ? b.year : b.year - 1;
    })));
    const currentMaxStartYear = existingStartYears.length > 0 ? Math.max(...existingStartYears) : 2025;
    const nextStartYear = currentMaxStartYear + 1;

    const { clearPreviousBills, generateNewBills } = req.body || {};
    const currentAy = (schoolIdentity as any).activeAcademicYear || `${currentMaxStartYear}/${currentMaxStartYear + 1}`;
    const nextAy = `${nextStartYear}/${nextStartYear + 1}`;

    students.forEach(student => {
      const cls = (student.class || "").trim();
      if (cls.toLowerCase() === "lulus" || cls.toLowerCase() === "lulusan" || cls.toLowerCase() === "mutasi" || cls.toLowerCase() === "mutasi keluar") {
        return;
      }

      // Pastikan classHistory tercatat untuk tahun ajaran aktif sebelumnya
      if (!student.classHistory) student.classHistory = [];
      if (!student.classHistory.some(h => h.academicYear === currentAy)) {
        student.classHistory.push({
          academicYear: currentAy,
          className: student.class,
          status: "Aktif",
          updatedAt: new Date().toISOString()
        });
      }

      const previousClass = student.class;
      if (cls.startsWith("7")) {
        student.class = cls.replace(/^7/, "8");
        promotedCount++;
      } else if (cls.startsWith("8")) {
        student.class = cls.replace(/^8/, "9");
        promotedCount++;
      } else if (cls.startsWith("9")) {
        student.class = "Lulus";
        student.status = "Lulus";
        graduatedCount++;
      }

      // Catat kelas baru untuk tahun ajaran berikutnya ke dalam classHistory
      student.classHistory.push({
        academicYear: nextAy,
        className: student.class,
        status: student.class === "Lulus" ? "Lulus" : "Naik Kelas",
        updatedAt: new Date().toISOString()
      });

      // If class changed, update their unpaid bills to the rate of the new class
      if (previousClass !== student.class) {
        const newRate = getSppAmountForStudent(student);
        sppBills.forEach(bill => {
          if (bill.studentId === student.id && bill.status === "unpaid") {
            bill.amount = newRate;
            updatedBillsCount++;
          }
        });
      }
    });

    // Option to clear old unpaid bills prior to nextStartYear
    let deletedBillsCount = 0;
    if (clearPreviousBills === true) {
      const initialBillsCount = sppBills.length;
      const filteredBills = sppBills.filter(b => {
        const isFirstHalf = ["Juli", "Agustus", "September", "Oktober", "November", "Desember"].includes(b.month);
        const billStartYear = isFirstHalf ? b.year : b.year - 1;
        const isOlder = billStartYear < nextStartYear;
        // Delete older unpaid bills
        if (isOlder && b.status === "unpaid") {
          return false;
        }
        return true;
      });
      deletedBillsCount = initialBillsCount - filteredBills.length;
      sppBills.length = 0;
      sppBills.push(...filteredBills);
    }

    // 2. Automatically generate 12 months unpaid SPP bills for the next academic year for all non-graduated students
    let autoBillsGenerated = 0;
    const shouldGenerate = generateNewBills !== false;

    if (shouldGenerate) {
      const schoolMonths = [
        { name: "Juli", isNextYear: false },
        { name: "Agustus", isNextYear: false },
        { name: "September", isNextYear: false },
        { name: "Oktober", isNextYear: false },
        { name: "November", isNextYear: false },
        { name: "Desember", isNextYear: false },
        { name: "Januari", isNextYear: true },
        { name: "Februari", isNextYear: true },
        { name: "Maret", isNextYear: true },
        { name: "April", isNextYear: true },
        { name: "Mei", isNextYear: true },
        { name: "Juni", isNextYear: true }
      ];

      students.forEach(student => {
        const cls = (student.class || "").trim().toLowerCase();
        if (cls === "lulus" || cls === "lulusan" || cls === "mutasi" || cls === "mutasi keluar") {
          return;
        }

        schoolMonths.forEach((m, mIdx) => {
          const billYear = m.isNextYear ? nextStartYear + 1 : nextStartYear;
          // Check if bill already exists
          const exists = sppBills.some(b => 
            b.studentId === student.id && 
            b.month === m.name && 
            b.year === billYear
          );

          if (!exists) {
            sppBills.push({
              id: `bill-${student.id}-${nextStartYear}-${mIdx}-${Date.now().toString().slice(-3)}`,
              studentId: student.id,
              month: m.name,
              year: billYear,
              amount: getSppAmountForStudent(student),
              status: "unpaid",
              academicYear: `${nextStartYear}/${nextStartYear + 1}`
            });
            autoBillsGenerated++;
          }
        });
      });
    }

    // Set active academic year
    (schoolIdentity as any).activeAcademicYear = `${nextStartYear}/${nextStartYear + 1}`;
    saveConfigToMysql("schoolIdentity", schoolIdentity).catch(() => {});

    // Save changes
    saveState();

    // Persist all promoted students and newly created SPP bills to MySQL
    persistEntities("students", students).catch(err => console.error("Error persisting promoted students to MySQL:", err));
    if (autoBillsGenerated > 0 || updatedBillsCount > 0) {
      persistEntities("sppBills", sppBills).catch(err => console.error("Error persisting generated bills to MySQL:", err));
    }

    // Broadcast SSE notification
    let sseMsg = `Prosedur Kenaikan Kelas & Aktivasi Tahun Ajaran ${nextStartYear}/${nextStartYear + 1} berhasil dijalankan secara otomatis. ${promotedCount} siswa naik kelas, ${graduatedCount} siswa lulus.`;
    if (shouldGenerate) {
      sseMsg += ` Total ${autoBillsGenerated} lembar tagihan baru otomatis dibuat.`;
    }
    if (clearPreviousBills) {
      sseMsg += ` Sebanyak ${deletedBillsCount} lembar tagihan belum lunas dari tahun sebelumnya telah dibersihkan agar data awal siap pakai.`;
    }

    const notification: RealtimeNotification = {
      id: `notif-spp-pub-promote-${Date.now()}`,
      title: shouldGenerate
        ? `Tagihan SPP Terbit (Tahun Ajaran ${nextStartYear}/${nextStartYear + 1}) 📢`
        : "Kenaikan Kelas Selesai",
      message: sseMsg,
      type: "payment",
      category: "pembayaran",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ 
      success: true, 
      promotedCount, 
      graduatedCount, 
      updatedBillsCount, 
      autoBillsGenerated,
      deletedBillsCount,
      nextStartYear,
      students 
    });
  });

  // 3b. Pengaktifan Tahun Ajaran Baru & Bulk SPP Bill Generation
  app.post("/api/admin/activate-academic-year", (req, res) => {
    const { startYear, clearPreviousBills, generateNewBills } = req.body || {};
    const yearNum = Number(startYear);
    
    if (!yearNum || yearNum < 2020 || yearNum > 2100) {
      return res.status(400).json({ error: "Tahun akademik awal tidak valid." });
    }

    let deletedBillsCount = 0;
    if (clearPreviousBills === true) {
      const initialBillsCount = sppBills.length;
      const filteredBills = sppBills.filter(b => {
        const isFirstHalf = ["Juli", "Agustus", "September", "Oktober", "November", "Desember"].includes(b.month);
        const billStartYear = isFirstHalf ? b.year : b.year - 1;
        const isOlder = billStartYear < yearNum;
        // Delete older unpaid bills
        if (isOlder && b.status === "unpaid") {
          return false;
        }
        return true;
      });
      deletedBillsCount = initialBillsCount - filteredBills.length;
      sppBills.length = 0;
      sppBills.push(...filteredBills);
    }

    let billsGenerated = 0;
    let skippedBillsCount = 0;
    const shouldGenerate = generateNewBills !== false;

    if (shouldGenerate) {
      const schoolMonths = [
        { name: "Juli", isNextYear: false },
        { name: "Agustus", isNextYear: false },
        { name: "September", isNextYear: false },
        { name: "Oktober", isNextYear: false },
        { name: "November", isNextYear: false },
        { name: "Desember", isNextYear: false },
        { name: "Januari", isNextYear: true },
        { name: "Februari", isNextYear: true },
        { name: "Maret", isNextYear: true },
        { name: "April", isNextYear: true },
        { name: "Mei", isNextYear: true },
        { name: "Juni", isNextYear: true }
      ];

      students.forEach(student => {
        const cls = (student.class || "").trim().toLowerCase();
        // Skip graduated students
        if (cls === "lulus" || cls === "lulusan") {
          return;
        }

        schoolMonths.forEach(m => {
          const billYear = m.isNextYear ? yearNum + 1 : yearNum;
          
          // Check if bill already exists
          const exists = sppBills.some(b => 
            b.studentId === student.id && 
            b.month === m.name && 
            b.year === billYear
          );

          if (!exists) {
            const isGrade7 = student.class.trim().startsWith("7") || student.class.trim().toUpperCase().startsWith("VII");
            const isJuly = m.name === "Juli";
            const isPaid = isGrade7 && isJuly;

            sppBills.push({
              id: `bill-${student.id}-${m.name}-${billYear}-${Date.now().toString().slice(-4)}`,
              studentId: student.id,
              month: m.name,
              year: billYear,
              amount: getSppAmountForClass(student.class),
              status: isPaid ? "paid" : "unpaid",
              paidAt: isPaid ? new Date().toISOString() : undefined,
              paymentMethod: isPaid ? "Lunas Pendaftaran" : undefined,
              orderId: isPaid ? `ORD-REGISTRATION-${student.id}-${billYear}` : undefined,
              academicYear: `${yearNum}/${yearNum + 1}`
            });
            billsGenerated++;
          } else {
            skippedBillsCount++;
          }
        });

        // Ensure student has classHistory entry for this academic year
        if (!student.classHistory) student.classHistory = [];
        const ayTag = `${yearNum}/${yearNum + 1}`;
        if (!student.classHistory.some(h => h.academicYear === ayTag)) {
          student.classHistory.push({
            academicYear: ayTag,
            className: student.class,
            status: "Aktif",
            updatedAt: new Date().toISOString()
          });
        }
      });
    }

    // Set active academic year
    (schoolIdentity as any).activeAcademicYear = `${yearNum}/${yearNum + 1}`;
    saveConfigToMysql("schoolIdentity", schoolIdentity).catch(() => {});

    // Save changes
    saveState();

    // Persist new bills to MySQL
    if (billsGenerated > 0) {
      persistEntities("sppBills", sppBills).catch(err => console.error("Error persisting activated academic year bills to MySQL:", err));
    }

    // Broadcast SSE notification
    let sseMsg = `Tahun Ajaran ${yearNum}/${yearNum + 1} berhasil diaktifkan.`;
    if (shouldGenerate) {
      sseMsg += ` Total ${billsGenerated} lembar tagihan baru dihasilkan.`;
    }
    if (clearPreviousBills) {
      sseMsg += ` Sebanyak ${deletedBillsCount} lembar tagihan belum lunas dari tahun sebelumnya telah dibersihkan agar persiapan data awal bersih.`;
    }

    const notification: RealtimeNotification = {
      id: `notif-spp-pub-year-${Date.now()}`,
      title: `Tagihan SPP Terbit (Tahun Ajaran ${yearNum}/${yearNum + 1}) 📢`,
      message: sseMsg,
      type: "payment",
      category: "pembayaran",
      createdAt: new Date().toISOString()
    };
    broadcastNotification(notification);

    res.json({ 
      success: true, 
      message: `Tahun Ajaran ${yearNum}/${yearNum + 1} berhasil diaktifkan!`,
      billsGenerated,
      skippedBillsCount,
      deletedBillsCount
    });
  });

  // 3c. Get all available Academic Years & Active Configuration
  app.get("/api/academic-years", async (req, res) => {
    try {
      const mysqlCfg = await getConfigFromMysql("schoolIdentity");
      if (mysqlCfg && typeof mysqlCfg === "object") {
        Object.assign(schoolIdentity, mysqlCfg);
      }
    } catch (_) {}
    const activeYear = (schoolIdentity as any).activeAcademicYear || "2026/2027";
    const yearsSet = new Set<string>(["2024/2025", "2025/2026", "2026/2027", "2027/2028", "2028/2029"]);
    yearsSet.add(activeYear);
    sppBills.forEach(b => {
      if (b.academicYear && b.academicYear.includes("/")) {
        yearsSet.add(b.academicYear.trim());
      } else {
        const isFirstHalf = ["Juli", "Agustus", "September", "Oktober", "November", "Desember"].includes(b.month);
        const bStartYear = isFirstHalf ? b.year : b.year - 1;
        yearsSet.add(`${bStartYear}/${bStartYear + 1}`);
      }
    });
    merdekaAssessments.forEach(a => {
      if (a.academicYear && a.academicYear.includes("/")) {
        yearsSet.add(a.academicYear.trim());
      }
    });
    const years = Array.from(yearsSet).sort((a, b) => {
      const sa = parseInt(a.split("/")[0], 10) || 0;
      const sb = parseInt(b.split("/")[0], 10) || 0;
      return sa - sb;
    });
    res.json({
      activeAcademicYear: activeYear,
      activeSemester: (schoolIdentity as any).activeSemester || "Ganjil",
      academicYears: years
    });
  });

  // 3d. Switch or Update Active Academic Year
  app.post("/api/academic-years/switch-active", (req, res) => {
    const { academicYear, semester } = req.body || {};
    if (!academicYear || !academicYear.includes("/")) {
      return res.status(400).json({ error: "Format tahun ajaran tidak valid (contoh: 2026/2027)" });
    }
    const cleanAy = academicYear.trim();
    (schoolIdentity as any).activeAcademicYear = cleanAy;
    if (semester) {
      (schoolIdentity as any).activeSemester = semester;
    }
    saveState();
    persistEntity("schoolIdentity", schoolIdentity).catch(err => console.error("Error persisting schoolIdentity:", err));
    saveConfigToMysql("schoolIdentity", schoolIdentity).catch(err => console.error("Error saving schoolIdentity config:", err));

    broadcastNotification({
      id: `notif-switch-ay-${Date.now()}`,
      title: "Tahun Ajaran Aktif Diperbarui",
      message: `Tahun Ajaran aktif sekolah kini dialihkan ke ${cleanAy}${semester ? ` (Semester ${semester})` : ''}.`,
      type: "info",
      createdAt: new Date().toISOString()
    });

    res.json({
      success: true,
      activeAcademicYear: cleanAy,
      activeSemester: (schoolIdentity as any).activeSemester || "Ganjil"
    });
  });

  // Batch Import Teachers (Wali Kelas & Guru Mapel) via JSON data parsed from templates
  app.post("/api/admin/teachers/import", (req, res) => {
    const { homerooms, subjectTeachers: subjects } = req.body;
    let homeroomsAdded = 0;
    let homeroomsUpdated = 0;
    let subjectsAdded = 0;
    let subjectsUpdated = 0;

    if (Array.isArray(homerooms)) {
      homerooms.forEach((inputHt: any) => {
        const { username, name, className, password, subject, subjectId } = inputHt;
        if (!username || !name || !className) {
          // Skip invalid rows
          return;
        }

        let resolvedSubject = subject ? String(subject).trim() : "";
        let resolvedSubjectId = subjectId ? String(subjectId).trim() : undefined;
        if (resolvedSubjectId && !resolvedSubject) {
          const matchSub = curriculumSubjects.find(s => s.id === resolvedSubjectId);
          if (matchSub) resolvedSubject = matchSub.name;
        } else if (resolvedSubject && !resolvedSubjectId) {
          const matchSub = curriculumSubjects.find(s => s.name.toLowerCase() === resolvedSubject.toLowerCase());
          if (matchSub) resolvedSubjectId = matchSub.id;
        }

        const existingHt = homeroomTeachers.find(ht => ht.username.toLowerCase() === username.toString().toLowerCase().trim());
        if (existingHt) {
          existingHt.name = name.trim();
          existingHt.className = className.trim();
          if (password) existingHt.password = String(password).trim();
          if (resolvedSubject) {
            existingHt.subject = resolvedSubject;
            existingHt.subjectId = resolvedSubjectId;
          }
          homeroomsUpdated++;
        } else {
          homeroomTeachers.push({
            id: `ht-${Date.now()}-${homeroomsAdded}-${Math.random().toString(36).substr(2, 4)}`,
            username: username.toString().toLowerCase().trim(),
            name: name.trim(),
            className: className.trim(),
            password: password ? String(password).trim() : "wali123",
            subject: resolvedSubject || undefined,
            subjectId: resolvedSubjectId || undefined
          });
          homeroomsAdded++;
        }
      });
    }

    if (Array.isArray(subjects)) {
      subjects.forEach((inputSt: any) => {
        const { username, name, subject, password } = inputSt;
        if (!username || !name || !subject) {
          // Skip invalid rows
          return;
        }

        const existingSt = subjectTeachers.find(st => st.username.toLowerCase() === username.toString().toLowerCase().trim());
        if (existingSt) {
          existingSt.name = name.trim();
          existingSt.subject = subject.trim();
          if (password) existingSt.password = String(password).trim();
          subjectsUpdated++;
        } else {
          subjectTeachers.push({
            id: `st-${Date.now()}-${subjectsAdded}-${Math.random().toString(36).substr(2, 4)}`,
            username: username.toString().toLowerCase().trim(),
            name: name.trim(),
            subject: subject.trim(),
            password: password ? String(password).trim() : "mapel123"
          });
          subjectsAdded++;
        }
      });
    }

    if (homeroomsAdded > 0 || homeroomsUpdated > 0 || subjectsAdded > 0 || subjectsUpdated > 0) {
      saveState();
      // Broadcast notification
      const notification: RealtimeNotification = {
        id: `notif-teachers-import-${Date.now()}`,
        title: "Batch Import Guru Berhasil",
        message: `Batch import berhasil! Wali Kelas: +${homeroomsAdded}, ~${homeroomsUpdated}. Guru Mapel: +${subjectsAdded}, ~${subjectsUpdated}.`,
        type: "success",
        createdAt: new Date().toISOString()
      };
      broadcastNotification(notification);
    }

    res.json({
      success: true,
      homeroomsList: homeroomTeachers,
      subjectTeachersList: subjectTeachers,
      summary: {
        homeroomsAdded,
        homeroomsUpdated,
        subjectsAdded,
        subjectsUpdated
      }
    });
  });

  let lastStudentImportBatch: {
    timestamp: number;
    addedStudentIds: string[];
    addedBillIds: string[];
    addedSavingsTxIds: string[];
    previousStudents: Array<{ id: string; state: any }>;
  } | null = null;

  // 4. Batch Import Students via JSON data parsed from CSV
  app.post("/api/admin/students/import", (req, res) => {
    const { studentsList } = req.body;
    if (!Array.isArray(studentsList)) {
      return res.status(400).json({ error: "Data import harus berupa list siswa." });
    }

    let updatedCount = 0;
    let addedCount = 0;
    const touchedStudents: Student[] = [];
    const newImportBills: SppBill[] = [];
    const newImportSavings: SavingsTransaction[] = [];
    const previousSnapshots: Array<{ id: string; state: any }> = [];

    studentsList.forEach((inputStd: any) => {
      const { nis, name, class: className, email, phone, initialSavings, gender, password } = inputStd;
      if (!nis || !name || !className) {
        // Skip invalid rows
        return;
      }

      const existingStudent = students.find(s => s.nis.toString().trim() === nis.toString().trim());

      if (existingStudent) {
        if (!previousSnapshots.some(p => p.id === existingStudent.id)) {
          previousSnapshots.push({
            id: existingStudent.id,
            state: JSON.parse(JSON.stringify(existingStudent))
          });
        }
        // Update details
        existingStudent.name = name;
        existingStudent.class = className;
        existingStudent.email = email || "";
        existingStudent.phone = phone || "";
        if (gender) {
          existingStudent.gender = gender;
        }
        if (password !== undefined && password !== null) {
          existingStudent.password = String(password).trim();
        }

        // Import of Buku Induk detail keys
        const bioFields = [
          'nisn', 'nickname', 'nik', 'birthPlace', 'birthDate', 'kkNumber', 'birthCertNumber',
          'livingWith', 'childOrder', 'siblingsCount', 'stepSiblingsCount', 'address', 'googleDriveLink',
          'fatherName', 'fatherNik', 'fatherBirthPlace', 'fatherBirthDate', 'fatherEducation',
          'fatherOccupation', 'fatherIncome', 'fatherAddress', 'fatherPhone', 'fatherStatus',
          'motherName', 'motherNik', 'motherBirthPlace', 'motherBirthDate', 'motherEducation',
          'motherOccupation', 'motherIncome', 'motherAddress', 'motherPhone', 'motherStatus',
          'guardianName', 'guardianNik', 'guardianBirthPlace', 'guardianBirthDate', 'guardianEducation',
          'guardianOccupation', 'guardianIncome', 'guardianAddress', 'guardianPhone', 'guardianStatus',
          'guardianIsSameAsFather'
        ];
        bioFields.forEach(field => {
          if (inputStd[field] !== undefined) {
            (existingStudent as any)[field] = field === 'guardianIsSameAsFather' 
              ? (inputStd[field] === 'true' || inputStd[field] === true) 
              : inputStd[field];
          }
        });

        if (initialSavings !== undefined && initialSavings !== null) {
          const parsedSavings = Number(initialSavings) || 0;
          
          // Calculate existing manual/online transactions in the app for this student
          const studentTxs = savingsTransactions.filter(t => 
            t.studentId === existingStudent.id && 
            t.status === "success" &&
            !t.id.includes("-init") && 
            !t.id.includes("sav-adjust-") &&
            !(t.notes && (
              t.notes.includes("Setoran Awal") || 
              t.notes.includes("Saldo Awal") || 
              t.notes.includes("Penyesuaian Saldo") ||
              t.notes.includes("Tarik Saldo Awal") ||
              t.notes.includes("Penarikan Awal")
            ))
          );
          
          let existingAppSetoran = 0;
          studentTxs.forEach(t => {
            if (t.type === "deposit") {
              existingAppSetoran += t.amount;
            } else if (t.type === "withdrawal") {
              existingAppSetoran -= t.amount;
            }
          });

          // The target balance is the imported initial savings + any manual transactions already in the app
          const targetBalance = parsedSavings + existingAppSetoran;

          if (existingStudent.savingsBalance !== targetBalance) {
            const diff = targetBalance - (existingStudent.savingsBalance || 0);
            if (diff !== 0) {
              const adjustTx: SavingsTransaction = {
                id: `sav-adjust-${existingStudent.id}-${Date.now()}`,
                studentId: existingStudent.id,
                type: diff > 0 ? "deposit" : "withdrawal",
                amount: Math.abs(diff),
                status: "success",
                createdAt: new Date().toISOString(),
                paymentMethod: "Manual Teller",
                notes: `Penyesuaian Saldo via Import Kolektif (ke Rp ${targetBalance.toLocaleString('id-ID')} dengan saldo awal Rp ${parsedSavings.toLocaleString('id-ID')})`
              };
              savingsTransactions.push(adjustTx);
              newImportSavings.push(adjustTx);
            }
            existingStudent.savingsBalance = targetBalance;
          }
        }

        touchedStudents.push(existingStudent);
        updatedCount++;
      } else {
        // Add new student
        const newStudentId = `std-${Date.now()}-${addedCount}-${Math.random().toString(36).substr(2, 4)}`;
        const parsedSavings = Number(initialSavings) || 0;

        const newStudent: Student = {
          id: newStudentId,
          nis: nis.toString().trim(),
          name,
          class: className,
          email: email || "",
          phone: phone || "",
          gender: gender || "Laki-laki",
          savingsBalance: parsedSavings,
          password: password ? String(password).trim() : nis.toString().trim()
        };

        // Import of Buku Induk detail keys for new student
        const bioFields = [
          'nisn', 'nickname', 'nik', 'birthPlace', 'birthDate', 'kkNumber', 'birthCertNumber',
          'livingWith', 'childOrder', 'siblingsCount', 'stepSiblingsCount', 'address', 'googleDriveLink',
          'fatherName', 'fatherNik', 'fatherBirthPlace', 'fatherBirthDate', 'fatherEducation',
          'fatherOccupation', 'fatherIncome', 'fatherAddress', 'fatherPhone', 'fatherStatus',
          'motherName', 'motherNik', 'motherBirthPlace', 'motherBirthDate', 'motherEducation',
          'motherOccupation', 'motherIncome', 'motherAddress', 'motherPhone', 'motherStatus',
          'guardianName', 'guardianNik', 'guardianBirthPlace', 'guardianBirthDate', 'guardianEducation',
          'guardianOccupation', 'guardianIncome', 'guardianAddress', 'guardianPhone', 'guardianStatus',
          'guardianIsSameAsFather'
        ];
        bioFields.forEach(field => {
          if (inputStd[field] !== undefined) {
            (newStudent as any)[field] = field === 'guardianIsSameAsFather' 
              ? (inputStd[field] === 'true' || inputStd[field] === true) 
              : inputStd[field];
          }
        });

        students.push(newStudent);
        touchedStudents.push(newStudent);

        // Find all distinct start years in the existing SPP bills database
        const startYears = Array.from(new Set(sppBills.map(b => {
          const isFirstHalf = ["Juli", "Agustus", "September", "Oktober", "November", "Desember"].includes(b.month);
          return isFirstHalf ? b.year : b.year - 1;
        })));

        // Fallback to 2025 if no bills exist yet
        if (startYears.length === 0) {
          startYears.push(2025);
        }

        // Pre-populate SPP bills for all active student academic years
        startYears.forEach(startYear => {
          months.forEach((month, mIdx) => {
            const billYear = mIdx < 6 ? startYear : startYear + 1;
            const isGrade7 = className.trim().startsWith("7") || className.trim().toUpperCase().startsWith("VII");
            const isJuly = month === "Juli";
            const isPaid = isGrade7 && isJuly;

            const billItem: SppBill = {
              id: `bill-${newStudentId}-${startYear}-${mIdx}`,
              studentId: newStudentId,
              month: month,
              year: billYear,
              amount: getSppAmountForStudent(newStudent, className),
              status: isPaid ? "paid" : "unpaid",
              paidAt: isPaid ? new Date().toISOString() : undefined,
              paymentMethod: isPaid ? "Lunas Pendaftaran" : undefined,
              orderId: isPaid ? `ORD-REGISTRATION-${newStudentId}` : undefined
            };
            sppBills.push(billItem);
            newImportBills.push(billItem);
          });
        });

        // Record savings transactions if parsedSavings !== 0
        if (parsedSavings !== 0) {
          const initSavTx: SavingsTransaction = {
            id: `sav-${newStudentId}-init-import`,
            studentId: newStudentId,
            type: parsedSavings > 0 ? "deposit" : "withdrawal",
            amount: Math.abs(parsedSavings),
            status: "success",
            createdAt: new Date().toISOString(),
            paymentMethod: "Manual Teller",
            notes: parsedSavings > 0 ? "Setoran Awal via Import Kolektif" : "Penarikan Awal (Saldo Minus) via Import Kolektif"
          };
          savingsTransactions.push(initSavTx);
          newImportSavings.push(initSavTx);
        }

        addedCount++;
      }
    });

    if (addedCount > 0 || updatedCount > 0) {
      saveState();

      // Persist imported students, bills, and savings directly to MySQL
      if (touchedStudents.length > 0) {
        persistEntities("students", touchedStudents).catch(err => console.error("Error persisting imported students to MySQL:", err));
      }
      if (newImportBills.length > 0) {
        persistEntities("sppBills", newImportBills).catch(err => console.error("Error persisting imported bills to MySQL:", err));
      }
      if (newImportSavings.length > 0) {
        persistEntities("savingsTransactions", newImportSavings).catch(err => console.error("Error persisting imported savings to MySQL:", err));
      }

      // Record snapshot for easy rollback/undo
      lastStudentImportBatch = {
        timestamp: Date.now(),
        addedStudentIds: touchedStudents.filter(s => !previousSnapshots.some(p => p.id === s.id)).map(s => s.id),
        addedBillIds: newImportBills.map(b => b.id),
        addedSavingsTxIds: newImportSavings.map(t => t.id),
        previousStudents: previousSnapshots
      };

      // Broadcast SSE notification
      const notification: RealtimeNotification = {
        id: `notif-import-std-${Date.now()}`,
        title: "Kolektif Import Siswa Sukses",
        message: `Kolektif import selesai! Berhasil menambahkan ${addedCount} siswa baru dan memperbarui ${updatedCount} siswa lama.`,
        type: "success",
        createdAt: new Date().toISOString()
      };
      broadcastNotification(notification);
    }

    res.json({ success: true, addedCount, updatedCount });
  });

  // 4b. Batalkan (Rollback) Import Siswa Kolektif Terakhir
  app.post("/api/admin/students/undo-last-import", async (req, res) => {
    try {
      if (lastStudentImportBatch) {
        const { addedStudentIds, addedBillIds, addedSavingsTxIds, previousStudents } = lastStudentImportBatch;

        // 1. Revert previous students state
        const revertedStudents: Student[] = [];
        for (const snap of previousStudents) {
          const idx = students.findIndex(s => s.id === snap.id);
          if (idx !== -1) {
            students[idx] = snap.state;
            revertedStudents.push(students[idx]);
          }
        }

        // 2. Remove added students
        if (addedStudentIds.length > 0) {
          const toRemoveIds = new Set(addedStudentIds);
          for (let i = students.length - 1; i >= 0; i--) {
            if (toRemoveIds.has(students[i].id)) {
              students.splice(i, 1);
            }
          }
        }

        // 3. Remove added bills
        if (addedBillIds.length > 0) {
          const toRemoveBills = new Set(addedBillIds);
          for (let i = sppBills.length - 1; i >= 0; i--) {
            if (toRemoveBills.has(sppBills[i].id)) {
              sppBills.splice(i, 1);
            }
          }
        }

        // 4. Remove added savings txs
        if (addedSavingsTxIds.length > 0) {
          const toRemoveTx = new Set(addedSavingsTxIds);
          for (let i = savingsTransactions.length - 1; i >= 0; i--) {
            if (toRemoveTx.has(savingsTransactions[i].id)) {
              savingsTransactions.splice(i, 1);
            }
          }
        }

        saveState();

        // MySQL synchronization
        try {
          if (revertedStudents.length > 0) {
            persistEntities("students", revertedStudents).catch(() => {});
          }
          if (addedStudentIds.length > 0) {
            for (const sid of addedStudentIds) {
              directDeleteEntityFromMysql("students", sid).catch(() => {});
            }
          }
          if (addedBillIds.length > 0) {
            for (const bid of addedBillIds) {
              directDeleteEntityFromMysql("sppBills", bid).catch(() => {});
            }
          }
          if (addedSavingsTxIds.length > 0) {
            for (const tid of addedSavingsTxIds) {
              directDeleteEntityFromMysql("savingsTransactions", tid).catch(() => {});
            }
          }
        } catch (e) {
          console.error("Error syncing rollback to MySQL:", e);
        }

        const countReverted = revertedStudents.length;
        const countDeleted = addedStudentIds.length;
        lastStudentImportBatch = null;

        const notif: RealtimeNotification = {
          id: `notif-undo-import-${Date.now()}`,
          title: "Import Kolektif Dibatalkan",
          message: `Berhasil membatalkan import kolektif: ${countReverted} data siswa dikembalikan ke posisi semula, ${countDeleted} siswa baru dihapus.`,
          type: "warning",
          category: "admin",
          createdAt: new Date().toISOString()
        };
        broadcastNotification(notif);

        return res.json({
          success: true,
          message: `Berhasil membatalkan import kolektif: ${countReverted} data siswa dipulihkan, ${countDeleted} siswa baru dibatalkan.`
        });
      }

      // Check fallback: if there are recent adjustment transactions with notes containing "Import Kolektif"
      const recentImportTxs = savingsTransactions.filter(t => 
        (t.notes && t.notes.includes("Import Kolektif")) ||
        (t.id && (t.id.includes("-init-import") || t.id.includes("sav-adjust-")))
      );

      if (recentImportTxs.length > 0) {
        recentImportTxs.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
        const latestTime = recentImportTxs[0].createdAt;
        const batchTxs = recentImportTxs.filter(t => 
          t.createdAt === latestTime || 
          Math.abs(new Date(t.createdAt).getTime() - new Date(latestTime).getTime()) < 120000
        );

        const revertedStudents: Student[] = [];
        const txIdsToRemove = new Set<string>();

        for (const tx of batchTxs) {
          txIdsToRemove.add(tx.id);
          const student = students.find(s => s.id === tx.studentId);
          if (student) {
            if (tx.type === "withdrawal") {
              student.savingsBalance = (Number(student.savingsBalance) || 0) + tx.amount;
            } else if (tx.type === "deposit") {
              student.savingsBalance = (Number(student.savingsBalance) || 0) - tx.amount;
            }
            if (!revertedStudents.some(s => s.id === student.id)) {
              revertedStudents.push(student);
            }
          }
        }

        for (let i = savingsTransactions.length - 1; i >= 0; i--) {
          if (txIdsToRemove.has(savingsTransactions[i].id)) {
            savingsTransactions.splice(i, 1);
          }
        }

        saveState();

        if (revertedStudents.length > 0) {
          persistEntities("students", revertedStudents).catch(() => {});
        }
        for (const tid of txIdsToRemove) {
          directDeleteEntityFromMysql("savingsTransactions", tid).catch(() => {});
        }

        const notif: RealtimeNotification = {
          id: `notif-undo-import-${Date.now()}`,
          title: "Import Kolektif Dibatalkan",
          message: `Berhasil membatalkan penyesuaian import kolektif: ${batchTxs.length} mutasi saldo dihapus dan saldo ${revertedStudents.length} siswa dipulihkan.`,
          type: "warning",
          category: "admin",
          createdAt: new Date().toISOString()
        };
        broadcastNotification(notif);

        return res.json({
          success: true,
          message: `Berhasil membatalkan ${batchTxs.length} mutasi saldo import dan memulihkan saldo tabungan ${revertedStudents.length} siswa.`
        });
      }

      return res.status(404).json({ error: "Tidak ada riwayat import data kolektif yang dapat dibatalkan saat ini." });
    } catch (err: any) {
      console.error("Gagal membatalkan import:", err);
      return res.status(500).json({ error: "Terjadi kesalahan server saat membatalkan import." });
    }
  });


  // Helper to fetch actual Midtrans transaction status from API (if configured)
  async function getMidtransStatus(orderId: string): Promise<any> {
    const serverKey = (midtransConfig.serverKey || "").trim();
    if (!serverKey) {
      console.log("Midtrans credentials not configured, skipping real status check.");
      return null;
    }
    const cleanOrderId = (orderId || "").trim();
    if (!cleanOrderId) return null;

    const authHeader = Buffer.from(`${serverKey}:`).toString("base64");
    const primaryUrl = midtransConfig.isProduction 
      ? `https://api.midtrans.com/v2/${cleanOrderId}/status` 
      : `https://api.sandbox.midtrans.com/v2/${cleanOrderId}/status`;
    const fallbackUrl = midtransConfig.isProduction 
      ? `https://api.sandbox.midtrans.com/v2/${cleanOrderId}/status` 
      : `https://api.midtrans.com/v2/${cleanOrderId}/status`;

    try {
      console.log(`Checking real Midtrans status for orderId: ${cleanOrderId} on ${primaryUrl}`);
      const response = await fetch(primaryUrl, {
        headers: {
          "Authorization": `Basic ${authHeader}`,
          "Accept": "application/json"
        }
      });
      if (response.ok) {
        const statusData = await response.json();
        console.log(`Real Midtrans status for ${cleanOrderId} (primary):`, statusData);
        return statusData;
      } else {
        console.warn(`Midtrans Primary Status API returned status ${response.status} for ${cleanOrderId}, trying fallback...`);
      }
    } catch (err) {
      console.error(`Failed to fetch primary Midtrans status for ${cleanOrderId}:`, err);
    }

    try {
      console.log(`Checking fallback Midtrans status for orderId: ${cleanOrderId} on ${fallbackUrl}`);
      const response = await fetch(fallbackUrl, {
        headers: {
          "Authorization": `Basic ${authHeader}`,
          "Accept": "application/json"
        }
      });
      if (response.ok) {
        const statusData = await response.json();
        console.log(`Real Midtrans status for ${cleanOrderId} (fallback):`, statusData);
        return statusData;
      }
    } catch (err) {
      console.error(`Failed to fetch fallback Midtrans status for ${cleanOrderId}:`, err);
    }

    return null;
  }

  // Helper to parse Midtrans transaction/settlement time string (typically in WIB, GMT+7) to ISO-8601
  function parseMidtransTime(timeStr: string): string {
    if (!timeStr) return new Date().toISOString();
    try {
      const formatted = timeStr.trim().replace(" ", "T");
      // Midtrans typically uses WIB (Asia/Jakarta), which is UTC+7
      let d = new Date(formatted + "+07:00");
      if (isNaN(d.getTime())) {
        d = new Date(timeStr);
      }
      if (!isNaN(d.getTime())) {
        return d.toISOString();
      }
    } catch (e) {
      console.error("Error parsing Midtrans time:", timeStr, e);
    }
    return new Date().toISOString();
  }

  // Midtrans Auto-Poller Engine Statistics State
  const midtransAutoPollerStats = {
    lastRunTime: "",
    scannedCount: 0,
    reconciledCount: 0,
    expiredCount: 0,
    totalAutoReconciledLifetime: 0,
    lastLog: [] as string[]
  };

  // Master Midtrans Processor for single order ID
  async function processMidtransOrderStatus(orderId: string, customMidtransStatus?: any): Promise<{
    status: "settled" | "expired" | "pending" | "not_found" | "no_change";
    actionTaken: boolean;
    detailMessage: string;
    midtransStatus: any;
  }> {
    const cleanOrderId = (orderId || "").trim();
    if (!cleanOrderId) {
      return { status: "not_found", actionTaken: false, detailMessage: "Order ID kosong", midtransStatus: null };
    }

    // 1. Fetch real Midtrans status if not passed
    let statusData = customMidtransStatus;
    if (!statusData) {
      statusData = await getMidtransStatus(cleanOrderId);
    }

    if (!statusData) {
      return { status: "not_found", actionTaken: false, detailMessage: `Order ID / Ref ${cleanOrderId} tidak ditemukan di Gateway Midtrans`, midtransStatus: null };
    }

    const ts = statusData.transaction_status || "";
    const isSettled = ts === "settlement" || ts === "capture";
    const isExpired = ts === "expire" || ts === "cancel" || ts === "deny";
    const paymentType = statusData.payment_type || "Online Gateway";
    const actualPaymentType = formatMidtransPaymentMethod(paymentType);
    const midtransTime = statusData.settlement_time || statusData.transaction_time || "";
    const resolvedPaidAt = midtransTime ? parseMidtransTime(midtransTime) : new Date().toISOString();

    const targetOrderId = statusData.order_id || cleanOrderId;
    const targetTransactionId = statusData.transaction_id || (cleanOrderId !== targetOrderId ? cleanOrderId : "");

    let actionTaken = false;
    let statusResult: "settled" | "expired" | "pending" | "no_change" = isSettled ? "settled" : isExpired ? "expired" : "pending";
    let detailMessage = "";

    // A. SPP BILLS
    if (targetOrderId.startsWith("SPP-") || cleanOrderId.startsWith("SPP-")) {
      const activeOrderId = targetOrderId.startsWith("SPP-") ? targetOrderId : cleanOrderId;
      const middle = activeOrderId.slice(4);
      const lastHyphenIndex = middle.lastIndexOf("-");
      const billId = lastHyphenIndex === -1 ? middle : middle.slice(0, lastHyphenIndex);
      const cleanBillId = decompressBillIdForMidtrans(billId);

      let bill = findSppBillMatching(activeOrderId, sppBills) || 
                 findSppBillMatching(cleanOrderId, sppBills) || 
                 findSppBillMatching(billId, sppBills) ||
                 (targetTransactionId ? sppBills.find(b => b.transactionId === targetTransactionId) : undefined);

      if (bill) {
        const isManualWaived =
          bill.status === "waived" ||
          Boolean(bill.achievementType) ||
          Boolean(bill.achievementDetail) ||
          Boolean(bill.orderId && bill.orderId.toUpperCase().startsWith("ORD-WAIVED")) ||
          Boolean(bill.paymentMethod && bill.paymentMethod.toLowerCase().includes("bebas spp"));
        if (!isManualWaived && isSettled) {
          if (bill.status !== "paid") {
            bill.status = "paid";
            bill.paidAt = resolvedPaidAt;
            bill.paymentMethod = actualPaymentType;
            bill.orderId = targetOrderId;
            if (targetTransactionId) bill.transactionId = targetTransactionId;
            actionTaken = true;
            persistEntity("sppBills", bill).catch(err => console.error("Error persisting SPP to MySQL:", err));

            const student = students.find(s => s.id === bill.studentId);
            detailMessage = `SPP ${bill.month} ${bill.year} (${student?.name || "Siswa"}) - Rp ${bill.amount.toLocaleString("id-ID")}` + (targetTransactionId ? ` [TxID: ${targetTransactionId}]` : "");

            const notification: RealtimeNotification = {
              id: `notif-spp-auto-${Date.now()}`,
              studentId: bill.studentId,
              title: "Pembayaran SPP Terverifikasi (Auto-Sync)",
              message: `Pembayaran SPP ${student?.name || ""} (${bill.month} ${bill.year}) sebesar Rp ${bill.amount.toLocaleString("id-ID")} via ${paymentType} telah LUNAS terverifikasi.`,
              type: "payment",
              createdAt: new Date().toISOString()
            };
            broadcastNotification(notification);

            if (whatsappConfig.enabled && whatsappConfig.notifyOnPayment && student && student.phone) {
              const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}).\n\n` +
                `📢 *KUITANSI PEMBAYARAN SPP ONLINE*\n` +
                `Pembayaran SPP Bulan *${bill.month} ${bill.year}* sebesar *Rp ${bill.amount.toLocaleString("id-ID")}* via ${paymentType} telah BERHASIL divalidasi.\n\n` +
                `• Metode Pembayaran: *${bill.paymentMethod}*\n` +
                `• No. Order ID: *${bill.orderId}*\n` +
                (targetTransactionId ? `• Transaction ID Midtrans: *${targetTransactionId}*\n` : '') +
                `• Status: *LUNAS (PAID)*\n\n` +
                `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
              sendWhatsappNotification(student.phone, waMsg).catch(err => console.error("Error sending WA:", err));
            }
          }
        } else if (isExpired) {
          if (bill.status === "pending") {
            bill.status = "unpaid";
            actionTaken = true;
            persistEntity("sppBills", bill).catch(err => console.error("Error persisting reset SPP to MySQL:", err));
            detailMessage = `SPP ${bill.month} ${bill.year} kedaluwarsa/batal, dikembalikan ke status Belum Bayar.`;
          }
        }
      }
    }

    // B. MISC BILLS
    else if (targetOrderId.startsWith("MISC-") || cleanOrderId.startsWith("MISC-")) {
      const activeOrderId = targetOrderId.startsWith("MISC-") ? targetOrderId : cleanOrderId;
      let bill = findMiscBillMatching(activeOrderId, miscBills) || 
                 findMiscBillMatching(cleanOrderId, miscBills) ||
                 (targetTransactionId ? miscBills.find(b => b.transactionId === targetTransactionId) : undefined);

      if (bill) {
        if (isSettled) {
          if (bill.status !== "paid") {
            const currentPaid = Number(bill.paidAmount || 0);
            const remainingAmount = Math.max(0, Number(bill.amount) - currentPaid);
            const mtMatch = midtransTransactions.find(m => m.orderId === targetOrderId || m.orderId === cleanOrderId);
            const settledAmount = Math.round(Number(statusData?.gross_amount || mtMatch?.grossAmount || remainingAmount)) || remainingAmount;

            let appliedAmount = settledAmount;
            let isNowFullyPaid = true;

            if (bill.allowInstallment || settledAmount < remainingAmount) {
              if (!Array.isArray(bill.installments)) bill.installments = [];
              const alreadyRecorded = bill.installments.some(inst =>
                (inst.orderId && (inst.orderId === targetOrderId || inst.orderId === cleanOrderId)) ||
                (targetTransactionId && inst.transactionId === targetTransactionId)
              );
              if (!alreadyRecorded) {
                bill.installments.push({
                  id: `inst-mt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  amount: settledAmount,
                  paidAt: resolvedPaidAt,
                  paymentMethod: actualPaymentType,
                  orderId: targetOrderId,
                  transactionId: targetTransactionId
                });
                const totalPaidNow = Math.min(Number(bill.amount), currentPaid + settledAmount);
                bill.paidAmount = totalPaidNow;
                isNowFullyPaid = totalPaidNow >= Number(bill.amount);
                bill.status = isNowFullyPaid ? "paid" : "unpaid";
                bill.paidAt = resolvedPaidAt;
                bill.paymentMethod = actualPaymentType;
                bill.orderId = isNowFullyPaid ? targetOrderId : undefined;
                if (isNowFullyPaid && targetTransactionId) bill.transactionId = targetTransactionId;
                else if (!isNowFullyPaid) bill.transactionId = undefined;
                actionTaken = true;
              } else {
                isNowFullyPaid = Number(bill.paidAmount || 0) >= Number(bill.amount);
              }
            } else {
              appliedAmount = Number(bill.amount);
              bill.status = "paid";
              bill.paidAmount = Number(bill.amount);
              bill.paidAt = resolvedPaidAt;
              bill.paymentMethod = actualPaymentType;
              bill.orderId = targetOrderId;
              if (targetTransactionId) bill.transactionId = targetTransactionId;
              actionTaken = true;
            }

            if (actionTaken) {
              persistEntity("miscBills", bill).catch(err => console.error("Error persisting Misc to MySQL:", err));

              const student = students.find(s => s.id === bill.studentId);
              const newRemaining = Math.max(0, Number(bill.amount) - Number(bill.paidAmount || 0));
              detailMessage = isNowFullyPaid
                ? `Tagihan ${bill.title} (${student?.name || "Siswa"}) - Rp ${appliedAmount.toLocaleString("id-ID")} LUNAS` + (targetTransactionId ? ` [TxID: ${targetTransactionId}]` : "")
                : `Cicilan ${bill.title} (${student?.name || "Siswa"}) - Rp ${appliedAmount.toLocaleString("id-ID")} (Sisa: Rp ${newRemaining.toLocaleString("id-ID")})`;

              const notification: RealtimeNotification = {
                id: `notif-misc-auto-${Date.now()}`,
                studentId: bill.studentId,
                title: isNowFullyPaid
                  ? `Pembayaran ${bill.title} Terverifikasi (Auto-Sync)`
                  : `Cicilan ${bill.title} Terverifikasi ✅`,
                message: isNowFullyPaid
                  ? `Pembayaran ${bill.title} ${student?.name || ""} sebesar Rp ${appliedAmount.toLocaleString("id-ID")} via ${paymentType} telah LUNAS terverifikasi.`
                  : `Cicilan ${bill.title} ${student?.name || ""} sebesar Rp ${appliedAmount.toLocaleString("id-ID")} via ${paymentType} telah diterima. Sisa tagihan: Rp ${newRemaining.toLocaleString("id-ID")}.`,
                type: "payment",
                createdAt: new Date().toISOString()
              };
              broadcastNotification(notification);

              if (whatsappConfig.enabled && whatsappConfig.notifyOnPayment && student && student.phone) {
                const statusLine = isNowFullyPaid
                  ? `• Status: *LUNAS (PAID)*`
                  : `• Status: *CICILAN DITERIMA* (Terbayar: Rp ${(bill.paidAmount || 0).toLocaleString("id-ID")} | Sisa: Rp ${newRemaining.toLocaleString("id-ID")})`;
                const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}).\n\n` +
                  `📢 *KUITANSI PEMBAYARAN ONLINE*\n` +
                  `Pembayaran *${bill.title}* sebesar *Rp ${appliedAmount.toLocaleString("id-ID")}* via ${paymentType} telah BERHASIL divalidasi.\n\n` +
                  `• Metode Pembayaran: *${actualPaymentType}*\n` +
                  `• No. Order ID: *${targetOrderId}*\n` +
                  (targetTransactionId ? `• Transaction ID Midtrans: *${targetTransactionId}*\n` : '') +
                  `${statusLine}\n\n` +
                  `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
                sendWhatsappNotification(student.phone, waMsg).catch(err => console.error("Error sending WA:", err));
              }
            }
          }
        } else if (isExpired) {
          if (bill.status === "pending") {
            bill.status = "unpaid";
            bill.orderId = undefined;
            actionTaken = true;
            persistEntity("miscBills", bill).catch(err => console.error("Error persisting reset Misc to MySQL:", err));
            detailMessage = `Tagihan ${bill.title} kedaluwarsa/batal, dikembalikan ke status Belum Bayar.`;
          }
        }
      }
    }

    // C. CART ORDERS
    else if (targetOrderId.startsWith("CART-") || cleanOrderId.startsWith("CART-")) {
      const activeOrderId = targetOrderId.startsWith("CART-") ? targetOrderId : cleanOrderId;
      const matchedSpp = sppBills.filter(b => b.orderId === activeOrderId || b.orderId === cleanOrderId || (targetTransactionId && b.transactionId === targetTransactionId));
      const matchedMisc = miscBills.filter(b => b.orderId === activeOrderId || b.orderId === cleanOrderId || (targetTransactionId && b.transactionId === targetTransactionId));
      const matchedSavings = savingsTransactions.filter(t => t.orderId === activeOrderId || t.orderId === cleanOrderId || (targetTransactionId && t.transactionId === targetTransactionId));

      if (matchedSpp.length === 0 && matchedMisc.length === 0 && matchedSavings.length === 0) {
        // CART Recovery Mechanism: Parse student short ID from order ID and match candidate bills
        const parts = activeOrderId.split("-");
        const studentIdentifier = parts.slice(1, -1).join("-");
        
        let student: any = undefined;

        // 1. Refine student selection using Midtrans customer details
        const custDetails = statusData.customer_details || {};
        const custEmail = (custDetails.email || "").toLowerCase().trim();
        const custPhone = (custDetails.phone || custDetails.mobile_number || "").replace(/\D/g, "");
        const custName = (custDetails.first_name || custDetails.name || "").toLowerCase().trim();

        if (custEmail && custEmail.includes("@")) {
          const emailNis = custEmail.split("@")[0].replace(/\D/g, "").trim();
          if (emailNis) {
            student = students.find(s => String(s.nis).trim() === emailNis);
          }
          if (!student) {
            student = students.find(s => s.email && s.email.toLowerCase().trim() === custEmail);
          }
        }
        if (!student && custPhone && custPhone.length >= 8) {
          student = students.find(s => s.phone && s.phone.replace(/\D/g, "").includes(custPhone));
        }
        if (!student && custName && custName.length >= 3) {
          student = students.find(s => s.name.toLowerCase().trim() === custName || s.name.toLowerCase().includes(custName) || custName.includes(s.name.toLowerCase()));
        }

        // 2. Strict matching by studentIdentifier
        if (!student && studentIdentifier) {
          student = students.find(s => String(s.nis).trim() === studentIdentifier || s.id === studentIdentifier);
          if (!student && studentIdentifier.length >= 12) {
            student = students.find(s => s.id === studentIdentifier || s.id.includes(studentIdentifier));
          }
        }

        if (student) {
          const monthMap: Record<string, number> = {
            "Januari": 0, "Februari": 1, "Maret": 2, "April": 3, "Mei": 4, "Juni": 5,
            "Juli": 6, "Agustus": 7, "September": 8, "Oktober": 9, "November": 10, "Desember": 11
          };
          const sortSpp = (bills: any[]) => [...bills].sort((a, b) => ((a.year || 2026) * 12 + (monthMap[a.month] ?? 0)) - ((b.year || 2026) * 12 + (monthMap[b.month] ?? 0)));

          let candidateBills = [
            ...sortSpp(sppBills.filter(b => b.studentId === student.id && b.status === "pending")),
            ...miscBills.filter(b => b.studentId === student.id && b.status === "pending")
          ];
          
          if (candidateBills.length === 0) {
            candidateBills = [
              ...sortSpp(sppBills.filter(b => b.studentId === student.id && b.status === "unpaid")),
              ...miscBills.filter(b => b.studentId === student.id && b.status === "unpaid")
            ];
          }

          const targetAmount = Number(statusData.gross_amount) || 0;
          let currentSum = 0;
          for (const b of candidateBills) {
            if (currentSum + b.amount <= targetAmount) {
              currentSum += b.amount;
              if ('month' in b) {
                matchedSpp.push(b as any);
              } else {
                matchedMisc.push(b as any);
              }
            }
            if (currentSum === targetAmount) break;
          }
          console.log(`[MASTER RECONCIL CART RECOVERY] Recovered student: ${student.name}, matched ${matchedSpp.length} SPP and ${matchedMisc.length} Misc bills for total Rp ${currentSum} / Rp ${targetAmount}`);
        }
      }

      if (matchedSpp.length > 0 || matchedMisc.length > 0 || matchedSavings.length > 0) {
        if (isSettled) {
          let countSettled = 0;
          matchedSpp.forEach(b => {
            if (b.status !== "paid") {
              b.status = "paid";
              b.paidAt = resolvedPaidAt;
              b.paymentMethod = actualPaymentType;
              b.orderId = targetOrderId;
              if (targetTransactionId) b.transactionId = targetTransactionId;
              countSettled++;
            }
          });
          matchedMisc.forEach(b => {
            if (b.status !== "paid") {
              const pendingInstAmt = Number((b as any).pendingCartInstallmentAmount || 0);
              const pendingInstNote = (b as any).pendingCartInstallmentNote;
              const currentPaid = Math.max(0, Number(b.paidAmount || 0));
              const totalBillAmt = Math.max(0, Number(b.amount || 0));
              const remainingAmt = Math.max(0, totalBillAmt - currentPaid);

              if (b.allowInstallment || (pendingInstAmt > 0 && pendingInstAmt < remainingAmt) || currentPaid > 0) {
                if (!Array.isArray(b.installments)) b.installments = [];
                const alreadyRecorded = b.installments.some(inst =>
                  (inst.orderId && (inst.orderId === targetOrderId || inst.orderId === cleanOrderId)) ||
                  (targetTransactionId && inst.transactionId === targetTransactionId)
                );
                if (!alreadyRecorded) {
                  const appliedAmt = pendingInstAmt > 0 ? Math.min(remainingAmt, Math.round(pendingInstAmt)) : remainingAmt;
                  b.installments.push({
                    id: `inst-mt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    amount: appliedAmt,
                    paidAt: resolvedPaidAt,
                    paymentMethod: actualPaymentType,
                    orderId: targetOrderId,
                    transactionId: targetTransactionId,
                    note: pendingInstNote || "Cicilan (Keranjang Online)"
                  });
                  const totalPaidNow = Math.min(totalBillAmt, currentPaid + appliedAmt);
                  const isNowFullyPaid = totalPaidNow >= totalBillAmt;
                  b.paidAmount = totalPaidNow;
                  b.status = isNowFullyPaid ? "paid" : "unpaid";
                  b.paidAt = resolvedPaidAt;
                  b.paymentMethod = actualPaymentType;
                  b.orderId = isNowFullyPaid ? targetOrderId : undefined;
                  if (isNowFullyPaid && targetTransactionId) b.transactionId = targetTransactionId;
                  else if (!isNowFullyPaid) b.transactionId = undefined;
                  delete (b as any).pendingCartInstallmentAmount;
                  delete (b as any).pendingCartInstallmentNote;
                  countSettled++;
                }
              } else {
                b.status = "paid";
                b.paidAmount = totalBillAmt;
                b.paidAt = resolvedPaidAt;
                b.paymentMethod = actualPaymentType;
                b.orderId = targetOrderId;
                if (targetTransactionId) b.transactionId = targetTransactionId;
                delete (b as any).pendingCartInstallmentAmount;
                delete (b as any).pendingCartInstallmentNote;
                countSettled++;
              }
            }
          });
          matchedSavings.forEach(t => {
            if (t.status !== "success") {
              t.status = "success";
              t.paymentMethod = actualPaymentType;
              t.orderId = targetOrderId;
              if (targetTransactionId) t.transactionId = targetTransactionId;
              const std = students.find(s => s.id === t.studentId);
              if (std) {
                std.savingsBalance = (std.savingsBalance || 0) + t.amount;
              }
              countSettled++;
            }
          });

          if (countSettled > 0) {
            actionTaken = true;
            const targetStudentId = matchedSpp[0]?.studentId || matchedMisc[0]?.studentId || matchedSavings[0]?.studentId;
            const student = students.find(s => s.id === targetStudentId);
            detailMessage = `Keranjang ${countSettled} Item (${student?.name || "Siswa"})` + (targetTransactionId ? ` [TxID: ${targetTransactionId}]` : "");

            if (matchedSpp.length > 0) persistEntities("sppBills", matchedSpp).catch(err => console.error("Error persisting cart SPP to MySQL:", err));
            if (matchedMisc.length > 0) persistEntities("miscBills", matchedMisc).catch(err => console.error("Error persisting cart Misc to MySQL:", err));
            if (matchedSavings.length > 0) persistEntities("savingsTransactions", matchedSavings).catch(err => console.error("Error persisting cart Savings to MySQL:", err));
            if (student) persistEntity("students", student).catch(err => console.error("Error persisting cart student to MySQL:", err));

            const notification: RealtimeNotification = {
              id: `notif-cart-auto-${Date.now()}`,
              studentId: targetStudentId || "",
              title: "Pembayaran Keranjang Terverifikasi (Auto-Sync)",
              message: `Pembayaran keranjang multi-tagihan (${countSettled} item) ${student?.name || ""} via ${paymentType} telah diverifikasi.`,
              type: "payment",
              createdAt: new Date().toISOString()
            };
            broadcastNotification(notification);
          }
        } else if (isExpired) {
          matchedSpp.forEach(b => { if (b.status === "pending") b.status = "unpaid"; });
          matchedMisc.forEach(b => {
            if (b.status === "pending") {
              b.status = "unpaid";
              b.orderId = undefined;
              delete (b as any).pendingCartInstallmentAmount;
              delete (b as any).pendingCartInstallmentNote;
            }
          });
          matchedSavings.forEach(t => { if (t.status === "pending") t.status = "failed"; });
          actionTaken = true;
          if (matchedSpp.length > 0) persistEntities("sppBills", matchedSpp).catch(err => console.error("Error persisting expired cart SPP to MySQL:", err));
          if (matchedMisc.length > 0) persistEntities("miscBills", matchedMisc).catch(err => console.error("Error persisting expired cart Misc to MySQL:", err));
          if (matchedSavings.length > 0) persistEntities("savingsTransactions", matchedSavings).catch(err => console.error("Error persisting expired cart Savings to MySQL:", err));
          detailMessage = `Keranjang ${activeOrderId} kedaluwarsa/batal, item dikembalikan ke status Belum Bayar.`;
        }
      }
    }

    // D. SAVINGS TRANSACTIONS
    else if (
      targetOrderId.startsWith("SAV-") || 
      cleanOrderId.startsWith("SAV-") ||
      savingsTransactions.some(t => 
        (targetTransactionId && t.transactionId === targetTransactionId) || 
        t.orderId === targetOrderId || 
        t.orderId === cleanOrderId || 
        t.transactionId === cleanOrderId ||
        t.id === cleanOrderId
      ) ||
      midtransTransactions.some(mt => 
        (mt.orderId === targetOrderId || mt.orderId === cleanOrderId || (targetTransactionId && mt.transactionId === targetTransactionId) || mt.transactionId === cleanOrderId) &&
        (mt.billType === "savings" || mt.description?.toLowerCase().includes("tabungan"))
      )
    ) {
      const activeOrderId = targetOrderId.startsWith("SAV-") ? targetOrderId : cleanOrderId;
      let transaction = savingsTransactions.find(t => 
        (targetTransactionId && t.transactionId === targetTransactionId) ||
        t.orderId === activeOrderId || 
        t.orderId === cleanOrderId || 
        t.orderId === targetOrderId ||
        t.transactionId === cleanOrderId ||
        t.id === cleanOrderId
      );

      // Resolve student with maximum resilience
      let student: Student | undefined = undefined;
      if (transaction) {
        student = students.find(s => s.id === transaction.studentId || String(s.nis).trim() === String(transaction.studentId).trim());
      }

      if (!student) {
        const candidateParts = [...activeOrderId.split("-"), ...targetOrderId.split("-")];
        for (const p of candidateParts) {
          const cleanP = p.trim();
          if (cleanP && !["SAV", "sav", "CART", "cart", "SPP", "spp", "MISC", "misc"].includes(cleanP)) {
            student = students.find(s => 
              s.id === cleanP || 
              String(s.nis).trim() === cleanP || 
              (s.id && s.id.includes(cleanP)) || 
              (cleanP.length >= 4 && s.nis && String(s.nis).trim().includes(cleanP))
            );
            if (student) break;
          }
        }
      }

      if (!student && statusData.customer_details) {
        const cust = statusData.customer_details;
        const custEmail = (cust.email || "").toLowerCase().trim();
        const custNis = custEmail.includes("@") ? custEmail.split("@")[0].replace(/\D/g, "") : "";
        const custPhone = (cust.phone || cust.mobile_number || "").replace(/\D/g, "");
        const custName = (cust.first_name || cust.name || "").toLowerCase().trim();

        if (custNis) {
          student = students.find(s => String(s.nis).trim() === custNis);
        }
        if (!student && custEmail) {
          student = students.find(s => s.email && s.email.toLowerCase().trim() === custEmail);
        }
        if (!student && custPhone && custPhone.length >= 8) {
          student = students.find(s => s.phone && s.phone.replace(/\D/g, "").includes(custPhone));
        }
        if (!student && custName && custName.length >= 3) {
          student = students.find(s => s.name.toLowerCase().trim() === custName || s.name.toLowerCase().includes(custName) || custName.includes(s.name.toLowerCase()));
        }
      }

      if (!student) {
        const mtHist = midtransTransactions.find(mt => 
          mt.orderId === targetOrderId || 
          mt.orderId === cleanOrderId || 
          (targetTransactionId && mt.transactionId === targetTransactionId) ||
          mt.transactionId === cleanOrderId
        );
        if (mtHist) {
          if (mtHist.studentId) student = students.find(s => s.id === mtHist.studentId);
          if (!student && mtHist.studentNis) student = students.find(s => String(s.nis).trim() === String(mtHist.studentNis).trim());
          if (!student && mtHist.studentName) student = students.find(s => s.name.toLowerCase().trim() === mtHist.studentName?.toLowerCase().trim());
        }
      }

      if (!transaction && isSettled) {
        const rawGrossAmount = Number(statusData.gross_amount) || 0;
        const { netAmount: recoveredAmount, adminFeeDeducted } = resolveNetSavingsDepositAmount(rawGrossAmount, {
          paymentType: actualPaymentType,
          configuredAdminFee: midtransConfig.adminFee
        });
        if (recoveredAmount > 0) {
          const targetStudentId = student ? student.id : (activeOrderId.split("-")[1] || "unknown");
          transaction = {
            id: `sav-pay-auto-${Date.now()}`,
            studentId: targetStudentId,
            type: "deposit",
            amount: recoveredAmount,
            status: "pending",
            createdAt: resolvedPaidAt,
            orderId: targetOrderId,
            transactionId: targetTransactionId || undefined,
            paymentMethod: actualPaymentType,
            notes: adminFeeDeducted > 0
              ? `Setoran via Payment Gateway (Auto Recovery / Reconciled) [Pokok: Rp ${recoveredAmount.toLocaleString("id-ID")}, Biaya Admin Bank Rp ${adminFeeDeducted.toLocaleString("id-ID")} tidak masuk saldo]`
              : "Setoran via Payment Gateway (Auto Recovery / Reconciled)"
          };
          savingsTransactions.push(transaction);
        }
      }

      if (transaction) {
        if (isSettled) {
          if (!student) {
            student = students.find(s => s.id === transaction.studentId || String(s.nis).trim() === String(transaction.studentId).trim());
          }

          if (transaction.status === "pending") {
            const { netAmount: cleanSavAmount } = resolveNetSavingsDepositAmount(Number(transaction.amount) || 0, {
              paymentType: actualPaymentType,
              configuredAdminFee: midtransConfig.adminFee
            });
            transaction.amount = cleanSavAmount;
            transaction.status = "success";
            transaction.paymentMethod = actualPaymentType;
            transaction.orderId = targetOrderId;
            if (targetTransactionId) transaction.transactionId = targetTransactionId;
            if (midtransTime) transaction.createdAt = resolvedPaidAt;

            if (student) {
              student.savingsBalance = (student.savingsBalance || 0) + transaction.amount;
              ensureStudentSavingsBalanceAccurate(student.id);
            }
            actionTaken = true;
            persistEntity("savingsTransactions", transaction).catch(err => console.error("Error persisting savings tx to MySQL:", err));
            if (student) persistEntity("students", student).catch(err => console.error("Error persisting student balance to MySQL:", err));
            detailMessage = `Setoran Tabungan ${student?.name || "Siswa"} (Rp ${transaction.amount.toLocaleString("id-ID")}) berhasil diverifikasi LUNAS & saldo bertambah.` + (targetTransactionId ? ` [TxID: ${targetTransactionId}]` : "");

            const notification: RealtimeNotification = {
              id: `notif-sav-auto-${Date.now()}`,
              studentId: transaction.studentId,
              title: "Setoran Tabungan Lunas (Auto-Sync)",
              message: `Setoran tabungan e-money sebesar Rp ${transaction.amount.toLocaleString("id-ID")} via ${paymentType} terverifikasi LUNAS. Saldo baru: Rp ${(student?.savingsBalance || 0).toLocaleString("id-ID")}.`,
              type: "success",
              createdAt: new Date().toISOString()
            };
            broadcastNotification(notification);

            if (whatsappConfig.enabled && whatsappConfig.notifyOnSavings && student && student.phone) {
              const waMsg = `Yth. Orang Tua / Wali Siswa dari *${student.name}* (NIS: ${student.nis}).\n\n` +
                `📝 *PENGISIAN TABUNGAN ONLINE BERHASIL*\n` +
                `Pengisian saldo tabungan sebesar *Rp ${transaction.amount.toLocaleString("id-ID")}* via Payment Gateway Midtrans (${transaction.paymentMethod}) telah BERHASIL dikonfirmasi.\n\n` +
                `• Saldo Baru Tabungan: *Rp ${student.savingsBalance.toLocaleString("id-ID")}*\n` +
                `• Kode Order: *${transaction.orderId}*\n` +
                (targetTransactionId ? `• Transaction ID Midtrans: *${targetTransactionId}*\n` : '') +
                `• Waktu: ${new Date().toLocaleDateString('id-ID')} pukul ${new Date().toLocaleTimeString('id-ID')}\n\n` +
                `Terima kasih telah mendorong budaya menabung pada putra-putri Anda.\n` +
                `-- SEKOLAH INSPIRATIF SMP MAARIF NU PANDAAN --`;
              sendWhatsappNotification(student.phone, waMsg).catch(err => console.error("Error sending WA:", err));
            }
          } else if (transaction.status === "success") {
            if (targetTransactionId && transaction.transactionId !== targetTransactionId) {
              transaction.transactionId = targetTransactionId;
              actionTaken = true;
            }
            if (student) {
              ensureStudentSavingsBalanceAccurate(student.id);
              actionTaken = true;
              detailMessage = `Setoran Tabungan ${student.name} (Rp ${transaction.amount.toLocaleString("id-ID")}) LUNAS terverifikasi. Saldo tabungan aktif: Rp ${student.savingsBalance.toLocaleString("id-ID")}` + (targetTransactionId ? ` [TxID: ${targetTransactionId}]` : "");
            }
          }
        } else if (isExpired && transaction.status === "pending") {
          transaction.status = "failed";
          actionTaken = true;
          persistEntity("savingsTransactions", transaction).catch(err => console.error("Error persisting expired savings tx to MySQL:", err));
          detailMessage = `Setoran Tabungan ${activeOrderId} kedaluwarsa/batal.`;
        }
      }
    }

    // E. GENERIC / FALLBACK TRANSACTION RECOVERY (e.g. Raw Midtrans Transaction ID or Direct Order ID)
    if (!actionTaken && isSettled) {
      let matchedSav = savingsTransactions.find(t => 
        (targetTransactionId && t.transactionId === targetTransactionId) || 
        t.orderId === targetOrderId || 
        t.orderId === cleanOrderId || 
        t.transactionId === cleanOrderId ||
        t.id === cleanOrderId
      );

      let student: Student | undefined = undefined;
      if (matchedSav) {
        student = students.find(s => s.id === matchedSav.studentId || String(s.nis).trim() === String(matchedSav.studentId).trim());
      }

      if (!student && statusData.customer_details) {
        const cust = statusData.customer_details;
        const custEmail = (cust.email || "").toLowerCase().trim();
        const custNis = custEmail.includes("@") ? custEmail.split("@")[0].replace(/\D/g, "") : "";
        const custPhone = (cust.phone || cust.mobile_number || "").replace(/\D/g, "");
        const custName = (cust.first_name || cust.name || "").toLowerCase().trim();

        if (custNis) {
          student = students.find(s => String(s.nis).trim() === custNis);
        }
        if (!student && custEmail) {
          student = students.find(s => s.email && s.email.toLowerCase().trim() === custEmail);
        }
        if (!student && custPhone && custPhone.length >= 8) {
          student = students.find(s => s.phone && s.phone.replace(/\D/g, "").includes(custPhone));
        }
        if (!student && custName && custName.length >= 3) {
          student = students.find(s => s.name.toLowerCase().trim() === custName || s.name.toLowerCase().includes(custName) || custName.includes(s.name.toLowerCase()));
        }
      }

      if (matchedSav) {
        if (!student) {
          student = students.find(s => s.id === matchedSav.studentId || String(s.nis).trim() === String(matchedSav.studentId).trim());
        }
        if (matchedSav.status !== "success") {
          const { netAmount: cleanSavAmount } = resolveNetSavingsDepositAmount(Number(matchedSav.amount) || 0, {
            paymentType: actualPaymentType,
            configuredAdminFee: midtransConfig.adminFee
          });
          matchedSav.amount = cleanSavAmount;
          matchedSav.status = "success";
          matchedSav.paymentMethod = actualPaymentType;
          if (targetTransactionId) matchedSav.transactionId = targetTransactionId;
          if (student) {
            student.savingsBalance = (student.savingsBalance || 0) + matchedSav.amount;
            ensureStudentSavingsBalanceAccurate(student.id);
          }
          actionTaken = true;
          persistEntity("savingsTransactions", matchedSav).catch(err => console.error("Error persisting matched savings tx to MySQL:", err));
          if (student) persistEntity("students", student).catch(err => console.error("Error persisting student balance to MySQL:", err));
          detailMessage = `Setoran Tabungan ${student?.name || "Siswa"} (Rp ${matchedSav.amount.toLocaleString("id-ID")}) berhasil diverifikasi & saldo bertambah.` + (targetTransactionId ? ` [TxID: ${targetTransactionId}]` : "");
        } else {
          if (targetTransactionId && !matchedSav.transactionId) matchedSav.transactionId = targetTransactionId;
          if (student) ensureStudentSavingsBalanceAccurate(student.id);
          actionTaken = true;
          detailMessage = `Setoran Tabungan ${student?.name || "Siswa"} (Rp ${matchedSav.amount.toLocaleString("id-ID")}) telah LUNAS & saldo aktif: Rp ${(student?.savingsBalance || 0).toLocaleString("id-ID")}` + (targetTransactionId ? ` [TxID: ${targetTransactionId}]` : "");
        }
      } else if (student) {
        const rawGrossAmt = Number(statusData.gross_amount) || 0;
        const { netAmount: amt, adminFeeDeducted } = resolveNetSavingsDepositAmount(rawGrossAmt, {
          paymentType: actualPaymentType,
          configuredAdminFee: midtransConfig.adminFee
        });
        if (amt > 0) {
          const newTx: SavingsTransaction = {
            id: `sav-pay-recov-${Date.now()}`,
            studentId: student.id,
            type: "deposit",
            amount: amt,
            status: "success",
            createdAt: resolvedPaidAt,
            orderId: targetOrderId,
            transactionId: targetTransactionId || cleanOrderId,
            paymentMethod: actualPaymentType,
            notes: adminFeeDeducted > 0
              ? `Setoran Tabungan (Midtrans Reconciled) [Pokok: Rp ${amt.toLocaleString("id-ID")}, Biaya Admin Bank Rp ${adminFeeDeducted.toLocaleString("id-ID")} tidak masuk saldo]`
              : "Setoran Tabungan (Midtrans Reconciled)"
          };
          savingsTransactions.push(newTx);
          student.savingsBalance = (student.savingsBalance || 0) + amt;
          ensureStudentSavingsBalanceAccurate(student.id);
          actionTaken = true;
          persistEntity("savingsTransactions", newTx).catch(err => console.error("Error persisting recovered new savings tx to MySQL:", err));
          persistEntity("students", student).catch(err => console.error("Error persisting student balance to MySQL:", err));
          detailMessage = `Setoran Tabungan ${student.name} (NIS: ${student.nis}) sebesar Rp ${amt.toLocaleString("id-ID")} berhasil diproses & ditambahkan ke saldo tabungan.` + (targetTransactionId ? ` [TxID: ${targetTransactionId}]` : "");
        }
      }
    }

    // Persist/Update to midtransTransactions history array
    const inferredStatus = isSettled ? "settlement" : isExpired ? "expire" : (ts === "pending" ? "pending" : (ts || "pending"));
    recordOrUpdateMidtransTransaction({
      orderId: targetOrderId,
      transactionId: targetTransactionId || undefined,
      grossAmount: Number(statusData.gross_amount) || undefined,
      paymentType: paymentType,
      transactionStatus: inferredStatus as any,
      fraudStatus: statusData.fraud_status,
      settlementTime: statusData.settlement_time,
      transactionTime: statusData.transaction_time || resolvedPaidAt,
      rawResponse: statusData
    });

    if (actionTaken) {
      saveState();
    }

    return {
      status: statusResult,
      actionTaken,
      detailMessage,
      midtransStatus: statusData
    };
  }

  // Master Automated Midtrans Reconciliation Scanner
  async function runAutomatedMidtransReconciliation() {
    const serverKey = (midtransConfig.serverKey || "").trim();
    if (!serverKey || midtransConfig.isDisabled) {
      return { scannedCount: 0, reconciledCount: 0, expiredCount: 0, details: [] };
    }

    const pendingOrders = new Set<string>();

    // Collect all pending or unpaid orders that have orderIds attached
    sppBills.forEach(b => {
      if ((b.status === "pending" || b.status === "unpaid") && b.orderId && b.orderId.trim()) {
        pendingOrders.add(b.orderId.trim());
      }
    });

    miscBills.forEach(b => {
      if (b.status !== "paid" && b.orderId && b.orderId.trim()) {
        pendingOrders.add(b.orderId.trim());
      }
    });

    savingsTransactions.forEach(t => {
      if (t.status === "pending" && t.orderId && t.orderId.trim()) {
        pendingOrders.add(t.orderId.trim());
      }
    });

    let scannedCount = 0;
    let reconciledCount = 0;
    let expiredCount = 0;
    const details: string[] = [];

    for (const orderId of Array.from(pendingOrders)) {
      scannedCount++;
      try {
        const res = await processMidtransOrderStatus(orderId);
        if (res.actionTaken) {
          if (res.status === "settled") {
            reconciledCount++;
            details.push(`[LUNAS] ${res.detailMessage || orderId}`);
          } else if (res.status === "expired") {
            expiredCount++;
            details.push(`[EXPIRED/RESET] ${res.detailMessage || orderId}`);
          }
        }
      } catch (e: any) {
        console.error(`[MIDTRANS AUTO-SYNC] Error processing ${orderId}:`, e?.message || e);
      }
    }

    midtransAutoPollerStats.lastRunTime = new Date().toISOString();
    midtransAutoPollerStats.scannedCount = scannedCount;
    midtransAutoPollerStats.reconciledCount = reconciledCount;
    midtransAutoPollerStats.expiredCount = expiredCount;
    midtransAutoPollerStats.totalAutoReconciledLifetime += reconciledCount;
    if (details.length > 0) {
      midtransAutoPollerStats.lastLog = details;
    }

    if (reconciledCount > 0 || expiredCount > 0) {
      console.log(`[MIDTRANS AUTO-POLLER ENGINE] Dipindai: ${scannedCount} pending orders | Rekonsiliasi Sukses: ${reconciledCount} | Expired/Reset: ${expiredCount}`);
    }

    return { scannedCount, reconciledCount, expiredCount, details };
  }

  // Background Auto-Poller Engine disabled to prevent MongoDB usage spikes
  // Manual reconciliation can be executed on-demand via /api/midtrans-autopoller-run button

  // Integration validation status checker
  let lastAutoStatusCheck = 0;
  app.get("/api/system-status", async (req, res) => {
    // If status is not ONLINE, auto-retry connection check with Hostinger failover (throttled to once every 60s)
    const now = Date.now();
    if (mysqlDatabaseStatus !== "ONLINE" && !isMysqlHourlyLimitCooldownActive() && (now - lastAutoStatusCheck > 60000)) {
      lastAutoStatusCheck = now;
      try {
        const failover = await connectWithHostingerFailover();
        const testRes = failover.testRes;
        if (testRes.success) {
          mysqlDatabaseStatus = "ONLINE";
          mysqlDatabaseError = null;
          dbSyncStatus = failover.failoverUsed
            ? `DATABASE MYSQL ONLINE (AUTO-FAILOVER -> ${failover.activeHost})`
            : "DATABASE MYSQL ONLINE";
          dbSyncError = null;
          lastMysqlSyncTime = new Date().toISOString();
          lastSyncTime = lastMysqlSyncTime;
          flushPendingWritesToMysql().catch(() => {});
        } else {
          mysqlDatabaseStatus = "OFFLINE";
          mysqlDatabaseError = testRes.message + (testRes.hint ? ` (${testRes.hint})` : "");
          dbSyncStatus = "DATABASE MYSQL OFFLINE";
          dbSyncError = mysqlDatabaseError;
        }
      } catch (e: any) {
        mysqlDatabaseStatus = "OFFLINE";
        mysqlDatabaseError = e.message || String(e);
        dbSyncStatus = "DATABASE MYSQL OFFLINE";
        dbSyncError = mysqlDatabaseError;
      }
    }

    const cfg = getSanitizedConfig();
    const queueSummary = getPendingQueueSummary();
    const dailyBackupsCount = databaseBackups.filter(
      b => b.protectedDaily || b.type === "daily" || String(b.id).startsWith("daily-")
    ).length;

    res.json({
      status: "online",
      time: new Date().toISOString(),
      midtransEnvironment: midtransConfig.isProduction ? "Production" : "Sandbox",
      configured: !!(midtransConfig.clientKey && midtransConfig.serverKey),
      version: "1.0.0",
      sseConnectedClients: sseClients.length,
      mysql: {
        status: mysqlDatabaseStatus,
        host: cfg.host,
        fallbackHosts: cfg.fallbackHosts || [],
        database: cfg.database,
        port: cfg.port,
        lastSync: lastMysqlSyncTime || lastSyncTime
      },
      firestore: {
        status: dbSyncStatus,
        lastSync: lastMysqlSyncTime || lastSyncTime,
        error: dbSyncError
      },
      resilience: {
        pendingWritesCount: queueSummary.pendingWritesCount,
        pendingByType: queueSummary.pendingByType,
        oldestPendingAt: queueSummary.oldestPendingAt,
        lastFlushAt: queueSummary.lastFlushAt,
        lastWriteError: queueSummary.lastWriteError,
        driftAlert: getActiveDriftAlert(),
        storedWatermark: loadStoredWatermark(),
        liveWatermark: computeLiveWatermarkSnapshot(),
        lastFailoverEvent: getLastFailoverEvent(),
        dailyBackupsCount
      }
    });
  });

  // ==========================================
  // SPMB (PENERIMAAN MURID BARU) API ROUTER
  // ==========================================
  
  // Mount Midtrans Gateway Router (Modularized)
  app.use("/api", createMidtransRouter({
    midtransConfig,
    sppBills,
    miscBills,
    students,
    savingsTransactions,
    treasurerTransactions,
    midtransTransactions,
    spmbCandidates,
    spmbConfig,
    saveState,
    broadcastNotification,
    sendWhatsappNotification,
    saveConfigToMysql,
    persistEntity,
    persistEntities
  }));

  app.use("/api/spmb", createSpmbRouter({
    spmbConfig,
    spmbCandidates,
    students,
    whatsappConfig,
    midtransConfig,
    schoolIdentity,
    saveState,
    broadcastNotification,
    sendWhatsappNotification,
    checkAndAutoTransferExpiredCandidates,
    recordOrUpdateMidtransTransaction,
    treasurerTransactions,
    midtransTransactions
  }));

  // Dynamic PWA manifest.json generation synchronized with modern PWA standards
  app.get(["/manifest.json", "/manifest.webmanifest"], (req, res) => {
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");

    const schoolTitle = schoolIdentity.name || "SMP MA'ARIF NU PANDAAN";

    res.json({
      id: "/",
      name: `${schoolTitle} - Portal Administrasi`,
      short_name: "SMP Maarif",
      description: `Portal Administrasi Akademik, Keuangan & SPMB ${schoolTitle}`,
      start_url: "/",
      scope: "/",
      display: "standalone",
      orientation: "portrait-primary",
      background_color: "#0f172a",
      theme_color: "#059669",
      categories: ["education", "productivity"],
      icons: [
        {
          src: "/pwa-192x192.png",
          sizes: "192x192",
          type: "image/png",
          purpose: "any"
        },
        {
          src: "/pwa-512x512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "any"
        },
        {
          src: "/pwa-maskable-512x512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable"
        },
        {
          src: "/apple-touch-icon.png",
          sizes: "180x180",
          type: "image/png",
          purpose: "any"
        },
        {
          src: "/icon-192.png",
          sizes: "192x192",
          type: "image/png",
          purpose: "any"
        },
        {
          src: "/icon-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "any"
        }
      ]
    });
  });

  // Dedicated Service Worker Route with compliant PWA headers
  app.get("/sw.js", (req, res) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Service-Worker-Allowed", "/");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    const swPath = path.join(process.cwd(), "public", "sw.js");
    if (fs.existsSync(swPath)) {
      res.sendFile(swPath);
    } else {
      res.status(404).send("// sw.js not found");
    }
  });

  // Dedicated routes for PWA icons with CORS headers
  app.get(["/pwa-192x192.png", "/pwa-512x512.png", "/pwa-maskable-512x512.png", "/apple-touch-icon.png", "/icon-192.png", "/icon-512.png"], (req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "public, max-age=86400");
    const iconPath = path.join(process.cwd(), "public", req.path);
    if (fs.existsSync(iconPath)) {
      res.sendFile(iconPath);
    } else {
      next();
    }
  });

  // ============================================================================
  // PENCATATAN SURAT MASUK & SURAT KELUAR + PEMINDAI OTOMATIS KAMERA HP (TANPA SIMPAN GAMBAR)
  // ============================================================================
  const correspondenceLogsMemory: CorrespondenceRecord[] = [];

  app.get("/api/correspondence", async (_req, res) => {
    try {
      const mysqlRows = await getAllCorrespondenceLogsFromMysql();
      if (Array.isArray(mysqlRows) && mysqlRows.length > 0) {
        correspondenceLogsMemory.length = 0;
        correspondenceLogsMemory.push(...mysqlRows);
        return res.json(mysqlRows);
      }
      return res.json(correspondenceLogsMemory);
    } catch (err: any) {
      console.error("[GET /api/correspondence Error]:", err.message || err);
      return res.json(correspondenceLogsMemory);
    }
  });

  app.post("/api/correspondence", async (req, res) => {
    try {
      const body = req.body || {};
      // Pastikan gambar tidak pernah disimpan ke dalam record surat
      delete body.imageBase64;
      delete body.imageUrl;
      delete body.photoUrl;

      const mysqlResult = await saveCorrespondenceLogToMysql(body);
      if (mysqlResult.success && mysqlResult.item) {
        const idx = correspondenceLogsMemory.findIndex(item => item.id === mysqlResult.item.id);
        if (idx > -1) {
          correspondenceLogsMemory[idx] = mysqlResult.item;
        } else {
          correspondenceLogsMemory.unshift(mysqlResult.item);
        }
        return res.json({
          success: true,
          message: mysqlResult.message,
          item: mysqlResult.item
        });
      }

      // Fallback in-memory jika MySQL sedang tidak terjangkau
      const todayStr = new Date().toISOString().split("T")[0];
      const fallbackItem: CorrespondenceRecord = {
        id: body.id || `srt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        type: body.type === "keluar" ? "keluar" : "masuk",
        agendaNumber: String(body.agendaNumber || "").trim(),
        letterNumber: String(body.letterNumber || "-").trim(),
        letterDate: String(body.letterDate || todayStr).trim(),
        receivedOrSentDate: String(body.receivedOrSentDate || body.letterDate || todayStr).trim(),
        sender: String(body.sender || "-").trim(),
        recipient: String(body.recipient || "-").trim(),
        subject: String(body.subject || "-").trim(),
        category: String(body.category || "Biasa").trim(),
        attachmentCount: String(body.attachmentCount || "-").trim(),
        summary: String(body.summary || "").trim(),
        signatory: String(body.signatory || "").trim(),
        dispositionTo: String(body.dispositionTo || "").trim(),
        notes: String(body.notes || "").trim(),
        status: String(body.status || (body.type === "keluar" ? "Terkirim" : "Diterima")).trim(),
        createdAt: body.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      const idx = correspondenceLogsMemory.findIndex(item => item.id === fallbackItem.id);
      if (idx > -1) {
        correspondenceLogsMemory[idx] = fallbackItem;
      } else {
        correspondenceLogsMemory.unshift(fallbackItem);
      }
      return res.json({
        success: true,
        message: "Data surat berhasil disimpan (tanpa menyimpan gambar surat).",
        item: fallbackItem
      });
    } catch (err: any) {
      console.error("[POST /api/correspondence Error]:", err.message || err);
      return res.status(500).json({ error: err.message || "Gagal menyimpan data surat." });
    }
  });

  app.delete("/api/correspondence/:id", async (req, res) => {
    try {
      const { id } = req.params;
      await deleteCorrespondenceLogFromMysql(id);
      const idx = correspondenceLogsMemory.findIndex(item => item.id === id);
      if (idx > -1) correspondenceLogsMemory.splice(idx, 1);
      return res.json({ success: true, message: "Data surat berhasil dihapus." });
    } catch (err: any) {
      console.error("[DELETE /api/correspondence/:id Error]:", err.message || err);
      return res.status(500).json({ error: err.message || "Gagal menghapus data surat." });
    }
  });

  app.post("/api/correspondence/scan", async (req, res) => {
    try {
      const { imageBase64, mimeType, preferredType, rawOcrText } = req.body || {};
      const schoolNameRef = schoolIdentity?.name || "SMP Ma'arif NU Pandaan";
      const principalNameRef = schoolIdentity?.principal || "H. Lasudi, S.Pd.";
      const todayIso = new Date().toISOString().split("T")[0];
      const prefType: "masuk" | "keluar" = preferredType === "keluar" ? "keluar" : "masuk";

      // Jika klien sudah mengirimkan hasil OCR mentah, langsung parse dengan struktur surat resmi Indonesia
      if (rawOcrText && typeof rawOcrText === "string" && rawOcrText.trim().length > 5) {
        const parsedFromText = parseIndonesianOfficialLetterText(
          rawOcrText,
          schoolNameRef,
          prefType,
          principalNameRef
        );
        return res.json({
          success: true,
          extracted: parsedFromText
        });
      }

      if (!imageBase64 || typeof imageBase64 !== "string") {
        return res.status(400).json({ error: "Data gambar tangkapan kamera tidak ditemukan." });
      }

      // Bersihkan prefix data URL jika ada, gambar hanya diproses di memori untuk ekstraksi teks dan langsung dibuang
      const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, "").trim();
      const resolvedMime = mimeType && String(mimeType).startsWith("image/") ? String(mimeType) : "image/jpeg";
      const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;

      // 1. Jika GEMINI_API_KEY tersedia, gunakan Gemini Vision (gemini-4-hydrogen)
      if (apiKey) {
        try {
          const ai = new GoogleGenAI({
            apiKey,
            httpOptions: {
              headers: {
                "User-Agent": "aistudio-build"
              }
            }
          });

          const promptText = `Anda adalah sistem pemindai dokumen surat resmi sekolah (${schoolNameRef}).
Tugas Anda adalah membaca foto surat ini secara akurat dan mengekstrak seluruh informasi penting dari surat untuk mengisi buku agenda Surat Masuk / Surat Keluar secara otomatis.

Petunjuk Ekstraksi:
1. detectedType: Tentukan apakah surat ini adalah "masuk" (dikirim oleh instansi/pihak luar kepada ${schoolNameRef} / Kepala Sekolah / Guru / Siswa) atau "keluar" (diterbitkan oleh ${schoolNameRef} untuk pihak lain). Jika ragu, gunakan "${prefType}".
2. letterNumber: Salin Nomor Surat persis seperti yang tertulis pada surat (contoh: "067/I05.28.080/SMP.Mrf/O/X/2026").
3. letterDate: Konversikan tanggal penerbitan surat (yang tertulis setelah nama kota seperti "Pandaan, 21 Oktober 2026", BUKAN tanggal pelaksanaan acara) ke format YYYY-MM-DD (contoh: "2026-10-21"). Jika tidak ada tahun/tanggal jelas, gunakan "${todayIso}".
4. sender: Nama instansi/lembaga/pihak pengirim surat (baca dari Kop Surat di bagian atas, abaikan teks miring dekoratif/logo).
5. recipient: Nama pihak tujuan/penerima surat (baca dari bagian "Kepada Yth...").
6. subject: Perihal / Hal pokok surat.
7. category: Pilih salah satu klasifikasi yang paling sesuai: "Undangan", "Edaran", "Permohonan", "Pemberitahuan", "SK / Tugas", "Penting", "Rahasia", atau "Biasa".
8. attachmentCount: Jumlah lampiran yang tertulis pada bagian "Lampiran:" (contoh: "-", "1 Lembar").
9. signatory: Nama pejabat/pihak yang menandatangani surat beserta jabatannya.
10. summary: Ringkasan padat dan jelas mengenai isi pokok surat (1-3 kalimat) beserta Hari/Tanggal, Pukul, Tempat, dan Acara pelaksanaan jika ada. Abaikan bagian potongan kupon bukti kehadiran di bawah garis potong.
11. dispositionSuggestion: Saran tindak lanjut atau Tindasan/Tembusan yang tertera pada surat.`;

          const response = await ai.models.generateContent({
            model: "gemini-4-hydrogen",
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: resolvedMime,
                    data: cleanBase64
                  }
                },
                {
                  text: promptText
                }
              ]
            },
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  detectedType: { type: Type.STRING },
                  letterNumber: { type: Type.STRING },
                  letterDate: { type: Type.STRING },
                  sender: { type: Type.STRING },
                  recipient: { type: Type.STRING },
                  subject: { type: Type.STRING },
                  category: { type: Type.STRING },
                  attachmentCount: { type: Type.STRING },
                  signatory: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  dispositionSuggestion: { type: Type.STRING }
                }
              }
            }
          });

          const rawJsonText = (response.text ?? "{}").trim();
          let extracted: any = {};
          try {
            extracted = JSON.parse(rawJsonText);
          } catch {
            const match = rawJsonText.match(/\{[\s\S]*\}/);
            if (match) {
              extracted = JSON.parse(match[0]);
            }
          }

          if (extracted && (extracted.letterNumber || extracted.subject || extracted.sender)) {
            return res.json({
              success: true,
              extracted: {
                type: extracted.detectedType === "keluar" ? "keluar" : prefType,
                letterNumber: String(extracted.letterNumber || "-").trim(),
                letterDate: /^\d{4}-\d{2}-\d{2}$/.test(String(extracted.letterDate || "").trim())
                  ? String(extracted.letterDate).trim()
                  : todayIso,
                sender: String(extracted.sender || "").trim(),
                recipient: String(extracted.recipient || "").trim(),
                subject: String(extracted.subject || "").trim(),
                category: String(extracted.category || "Biasa").trim(),
                attachmentCount: String(extracted.attachmentCount || "-").trim(),
                signatory: String(extracted.signatory || "").trim(),
                summary: String(extracted.summary || "").trim(),
                dispositionTo: String(extracted.dispositionSuggestion || "").trim()
              }
            });
          }
        } catch (geminiErr: any) {
          console.warn("[Gemini Scan Fallback to Built-in OCR]:", geminiErr?.message || geminiErr);
        }
      }

      // 2. Fallback Otomatis: Gunakan Mesin OCR Bawaan Server (Tesseract.js) + Parser Surat Resmi Indonesia
      const imgBuffer = Buffer.from(cleanBase64, "base64");
      const ocrResult = await Tesseract.recognize(imgBuffer, "ind+eng");
      const recognizedText = ocrResult?.data?.text || "";
      const parsed = parseIndonesianOfficialLetterText(
        recognizedText,
        schoolNameRef,
        prefType,
        principalNameRef
      );

      return res.json({
        success: true,
        extracted: parsed
      });
    } catch (err: any) {
      console.error("[POST /api/correspondence/scan Error]:", err?.message || err);
      return res.status(500).json({
        error:
          err?.message ||
          "Gagal memindai data surat secara otomatis. Pastikan foto surat terlihat jelas dan pencahayaan cukup."
      });
    }
  });

  // ============================================================================
  // KASIR KOPERASI SEKOLAH & MANAJEMEN ATRIBUT SEKOLAH (TERINTEGRASI BKU BENDAHARA)
  // ============================================================================
  const koperasiDataFilePath = path.join(process.cwd(), "koperasi_data.json");

  const defaultKoperasiProducts: KoperasiProduct[] = [
    {
      id: "kop-prd-01",
      code: "ATR-SRG-01",
      name: "Kain Seragam Batik Khas SMP Ma'arif",
      category: "Seragam",
      size: "All Size",
      basePrice: 75000,
      sellingPrice: 95000,
      stock: 60,
      unit: "Potong",
      description: "Kain batik resmi identitas SMP Ma'arif NU Pandaan",
      isActive: true,
      updatedAt: new Date().toISOString()
    },
    {
      id: "kop-prd-02",
      code: "ATR-OLR-01",
      name: "Seragam Olahraga Lengkap (Kaos & Training)",
      category: "Olahraga",
      size: "L",
      basePrice: 110000,
      sellingPrice: 135000,
      stock: 45,
      unit: "Stel",
      description: "Setelan baju kaos dan celana training olahraga berlogo sekolah",
      isActive: true,
      updatedAt: new Date().toISOString()
    },
    {
      id: "kop-prd-03",
      code: "ATR-OLR-02",
      name: "Seragam Olahraga Lengkap (Kaos & Training)",
      category: "Olahraga",
      size: "XL",
      basePrice: 115000,
      sellingPrice: 140000,
      stock: 40,
      unit: "Stel",
      description: "Setelan baju kaos dan celana training olahraga ukuran XL",
      isActive: true,
      updatedAt: new Date().toISOString()
    },
    {
      id: "kop-prd-04",
      code: "ATR-ALM-01",
      name: "Jas Almamater SMP Ma'arif NU Pandaan",
      category: "Seragam",
      size: "L",
      basePrice: 120000,
      sellingPrice: 150000,
      stock: 35,
      unit: "Pcs",
      description: "Jas almamater hijau khas Ma'arif lengkap dengan bordir logo",
      isActive: true,
      updatedAt: new Date().toISOString()
    },
    {
      id: "kop-prd-05",
      code: "ATR-TOP-01",
      name: "Topi Sekolah SMP Bordir Logo Resmi",
      category: "Atribut",
      size: "All Size",
      basePrice: 18000,
      sellingPrice: 25000,
      stock: 100,
      unit: "Pcs",
      description: "Topi biru putih SMP dengan bordir logo sekolah",
      isActive: true,
      updatedAt: new Date().toISOString()
    },
    {
      id: "kop-prd-06",
      code: "ATR-DAS-01",
      name: "Dasi Sekolah SMP Berlogo",
      category: "Atribut",
      size: "All Size",
      basePrice: 12000,
      sellingPrice: 18000,
      stock: 110,
      unit: "Pcs",
      description: "Dasi biru SMP lengkap dengan bordir logo",
      isActive: true,
      updatedAt: new Date().toISOString()
    },
    {
      id: "kop-prd-07",
      code: "ATR-SBK-01",
      name: "Sabuk / Ikat Pinggang Logo Sekolah",
      category: "Atribut",
      size: "All Size",
      basePrice: 20000,
      sellingPrice: 28000,
      stock: 85,
      unit: "Pcs",
      description: "Ikat pinggang hitam kepala gesper logo SMP Ma'arif",
      isActive: true,
      updatedAt: new Date().toISOString()
    },
    {
      id: "kop-prd-08",
      code: "ATR-KSK-01",
      name: "Kaos Kaki Hitam Putih Berlogo Sekolah",
      category: "Atribut",
      size: "All Size",
      basePrice: 12000,
      sellingPrice: 17000,
      stock: 120,
      unit: "Pcs",
      description: "Kaos kaki sekolah tebal dengan rajutan nama/logo sekolah",
      isActive: true,
      updatedAt: new Date().toISOString()
    },
    {
      id: "kop-prd-09",
      code: "ATR-BDG-01",
      name: "Paket Badge, Lokasi & Bed Nama Bordir",
      category: "Atribut",
      size: "All Size",
      basePrice: 15000,
      sellingPrice: 22000,
      stock: 150,
      unit: "Set",
      description: "1 Set badge OSIS, lokasi sekolah, badge Ma'arif & Pramuka",
      isActive: true,
      updatedAt: new Date().toISOString()
    },
    {
      id: "kop-prd-10",
      code: "ATR-JLB-01",
      name: "Jilbab / Kerudung Putih Bordir Logo",
      category: "Kerudung & Jilbab",
      size: "L",
      basePrice: 32000,
      sellingPrice: 42000,
      stock: 70,
      unit: "Pcs",
      description: "Kerudung putih siswi dengan bordir identitas sekolah",
      isActive: true,
      updatedAt: new Date().toISOString()
    },
    {
      id: "kop-prd-11",
      code: "ATR-JLB-02",
      name: "Jilbab / Kerudung Coklat Pramuka Bordir",
      category: "Kerudung & Jilbab",
      size: "L",
      basePrice: 32000,
      sellingPrice: 42000,
      stock: 65,
      unit: "Pcs",
      description: "Kerudung coklat pramuka siswi dengan bordir identitas sekolah",
      isActive: true,
      updatedAt: new Date().toISOString()
    },
    {
      id: "kop-prd-12",
      code: "ATR-BUK-01",
      name: "Buku Tulis Koperasi Berlogo Sekolah (1 Pak / 10 Buku)",
      category: "Buku & LKS",
      size: "-",
      basePrice: 35000,
      sellingPrice: 45000,
      stock: 50,
      unit: "Paket",
      description: "Paket 10 buku tulis sampul khusus SMP Ma'arif NU Pandaan",
      isActive: true,
      updatedAt: new Date().toISOString()
    },
    {
      id: "kop-prd-13",
      code: "ATR-FC-01",
      name: "Transaksi Foto Copy / Print Lembaran",
      category: "Foto Copy",
      size: "-",
      basePrice: 150,
      sellingPrice: 300,
      stock: 0,
      isNonStock: true,
      unit: "Lembar",
      description: "Layanan foto copy dan cetak dokumen koperasi (Tanpa Input Stok / Unlimit)",
      isActive: true,
      updatedAt: new Date().toISOString()
    }
  ];

  koperasiProducts = [...defaultKoperasiProducts];
  koperasiSales = [];
  koperasiRestockHistory = [];
  let isKoperasiHydrated = false;

  // Load initial local fallback file if available
  try {
    if (fs.existsSync(koperasiDataFilePath)) {
      const raw = JSON.parse(fs.readFileSync(koperasiDataFilePath, "utf-8"));
      if (Array.isArray(raw.products) && raw.products.length > 0) {
        koperasiProducts = raw.products;
      }
      if (Array.isArray(raw.sales)) {
        koperasiSales = raw.sales;
      }
      if (Array.isArray(raw.restockHistory)) {
        koperasiRestockHistory = raw.restockHistory;
      }
    }
  } catch (e) {
    console.warn("[Koperasi Local File Read Warning]:", e);
  }

  async function ensureKoperasiHydrated() {
    if (isKoperasiHydrated) return;
    try {
      const mysqlProducts = await getConfigFromMysql("koperasiProducts");
      if (Array.isArray(mysqlProducts) && mysqlProducts.length > 0) {
        koperasiProducts = mysqlProducts;
      }
      const mysqlSales = await getConfigFromMysql("koperasiSales");
      if (Array.isArray(mysqlSales)) {
        koperasiSales = mysqlSales;
      }
      const mysqlRestockHistory = await getConfigFromMysql("koperasiRestockHistory");
      if (Array.isArray(mysqlRestockHistory)) {
        koperasiRestockHistory = mysqlRestockHistory;
      }
      isKoperasiHydrated = true;
    } catch (_) {}
  }

  async function persistKoperasiData() {
    try {
      fs.writeFileSync(
        koperasiDataFilePath,
        JSON.stringify(
          {
            products: koperasiProducts,
            sales: koperasiSales,
            restockHistory: koperasiRestockHistory
          },
          null,
          2
        ),
        "utf-8"
      );
    } catch (_) {}
    await saveConfigToMysql("koperasiProducts", koperasiProducts).catch(() => {});
    await saveConfigToMysql("koperasiSales", koperasiSales).catch(() => {});
    await saveConfigToMysql("koperasiRestockHistory", koperasiRestockHistory).catch(() => {});
  }

  // Helper to ensure every Koperasi sale is reflected in treasurerTransactions (Buku Kas Bendahara)
  function syncKoperasiSalesToTreasurerBookkeeping() {
    let addedCount = 0;
    for (const sale of koperasiSales) {
      const txId = sale.treasurerTxId || `tx-kop-${sale.id}`;
      sale.treasurerTxId = txId;
      const existingIdx = treasurerTransactions.findIndex(t => t.id === txId);
      const itemSummary = sale.items
        .map(it => `${it.productName}${it.size && it.size !== '-' && it.size !== 'All Size' ? ` (${it.size})` : ''} x${it.qty}`)
        .join(", ");
      const midtransNote =
        sale.paymentMethod === "midtrans"
          ? ` [${sale.midtransPaymentType || "Midtrans (QRIS)"}${sale.midtransOrderId ? ` #${sale.midtransOrderId}` : ""}]`
          : "";
      const txObj: TreasurerTransaction = {
        id: txId,
        type: "incoming",
        category: "Koperasi Sekolah",
        amount: Number(sale.totalAmount) || 0,
        description: `[Kasir Koperasi - ${sale.invoiceNumber}]${midtransNote} Penjualan Atribut (${itemSummary}) - Pembeli: ${sale.buyerName}${sale.studentClass ? ` (${sale.studentClass})` : ""} | HPP: Rp ${(sale.totalBaseAmount || 0).toLocaleString("id-ID")} | Laba: Rp ${(sale.totalProfit || 0).toLocaleString("id-ID")}`,
        date: sale.date,
        source: "custom",
        createdBy: sale.cashierName || "Kasir Koperasi",
        studentName: sale.studentName || sale.buyerName,
        nis: sale.studentNis,
        recipientName: sale.buyerName,
        fundingSource:
          sale.paymentMethod === "midtrans"
            ? "Pembayaran Online Midtrans Koperasi Sekolah"
            : "Penjualan Atribut Koperasi Sekolah",
        paymentMethod: sale.paymentMethod === "bank" || sale.paymentMethod === "midtrans" ? "bank" : "kas",
        kodeRekening: "4.1.02.01",
        noBukti: sale.invoiceNumber
      };
      if (existingIdx === -1) {
        treasurerTransactions.push(txObj);
        persistEntity("treasurerTransactions", txObj).catch(() => {});
        addedCount++;
      }
    }
    if (addedCount > 0) {
      saveState();
    }
  }

  // GET all Koperasi products
  app.get("/api/koperasi/products", async (_req, res) => {
    await ensureKoperasiHydrated();
    res.json(koperasiProducts);
  });

  // GET all Koperasi stock addition / restock history
  app.get("/api/koperasi/restock-history", async (_req, res) => {
    await ensureKoperasiHydrated();
    res.json(koperasiRestockHistory);
  });

  // POST create new Koperasi product (with basePrice, sellingPrice & optional isNonStock)
  app.post("/api/koperasi/products", async (req, res) => {
    await ensureKoperasiHydrated();
    const { code, name, category, size, basePrice, sellingPrice, stock, isNonStock, unit, description, isActive } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: "Nama atribut sekolah wajib diisi." });
    }
    const parsedBase = Math.max(0, Number(String(basePrice ?? 0).replace(/[^0-9]/g, "")) || 0);
    const parsedSelling = Math.max(0, Number(String(sellingPrice ?? 0).replace(/[^0-9]/g, "")) || 0);
    const nonStockFlag = Boolean(isNonStock);
    const parsedStock = nonStockFlag ? 0 : Math.max(0, Number(stock) || 0);
    const nowIso = new Date().toISOString();
    const todayDate = nowIso.split("T")[0];

    const newProduct: KoperasiProduct = {
      id: `kop-prd-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      code: String(code || `ATR-${Date.now().toString().slice(-4)}`).trim().toUpperCase(),
      name: String(name).trim(),
      category: String(category || "Atribut").trim(),
      size: String(size || "All Size").trim(),
      basePrice: parsedBase,
      sellingPrice: parsedSelling,
      stock: parsedStock,
      isNonStock: nonStockFlag,
      unit: String(unit || "Pcs").trim(),
      description: description ? String(description).trim() : "",
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      updatedAt: nowIso
    };

    koperasiProducts.unshift(newProduct);

    if (!nonStockFlag && parsedStock > 0) {
      const initialRecord: KoperasiRestockRecord = {
        id: `kop-rst-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        referenceNumber: `AWAL-${todayDate.replace(/-/g, "")}-${Math.floor(100 + Math.random() * 900)}`,
        date: todayDate,
        createdAt: nowIso,
        productId: newProduct.id,
        productCode: newProduct.code,
        productName: newProduct.name,
        category: newProduct.category,
        size: newProduct.size,
        unit: newProduct.unit,
        type: "initial_stock",
        previousStock: 0,
        addedQty: parsedStock,
        newStock: parsedStock,
        basePrice: parsedBase,
        sellingPrice: parsedSelling,
        totalCost: parsedStock * parsedBase,
        supplierName: "Stok Awal Barang Baru",
        notes: description ? `Stok awal input barang baru (${String(description).trim()})` : "Stok awal input barang baru",
        recordAsExpense: false,
        createdBy: "Pengelola Koperasi"
      };
      koperasiRestockHistory.unshift(initialRecord);
    }

    await persistKoperasiData();
    res.json({ success: true, product: newProduct, restockHistory: koperasiRestockHistory });
  });

  // PUT update existing Koperasi product (basePrice, sellingPrice, stock, isNonStock, etc.)
  app.put("/api/koperasi/products/:id", async (req, res) => {
    await ensureKoperasiHydrated();
    const { id } = req.params;
    const idx = koperasiProducts.findIndex(p => p.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Data atribut sekolah tidak ditemukan." });
    }

    const { code, name, category, size, basePrice, sellingPrice, stock, isNonStock, unit, description, isActive } = req.body || {};
    const existing = koperasiProducts[idx];
    const previousStock = Number(existing.stock) || 0;

    const parsedBase = basePrice !== undefined
      ? Math.max(0, Number(String(basePrice).replace(/[^0-9]/g, "")) || 0)
      : existing.basePrice;
    const parsedSelling = sellingPrice !== undefined
      ? Math.max(0, Number(String(sellingPrice).replace(/[^0-9]/g, "")) || 0)
      : existing.sellingPrice;
    const nonStockFlag = isNonStock !== undefined ? Boolean(isNonStock) : Boolean(existing.isNonStock);
    const parsedStock = nonStockFlag
      ? 0
      : stock !== undefined
      ? Math.max(0, Number(stock) || 0)
      : existing.stock;

    const nowIso = new Date().toISOString();
    const todayDate = nowIso.split("T")[0];

    const updated: KoperasiProduct = {
      ...existing,
      code: code !== undefined ? String(code).trim().toUpperCase() : existing.code,
      name: name !== undefined ? String(name).trim() : existing.name,
      category: category !== undefined ? String(category).trim() : existing.category,
      size: size !== undefined ? String(size).trim() : existing.size,
      basePrice: parsedBase,
      sellingPrice: parsedSelling,
      stock: parsedStock,
      isNonStock: nonStockFlag,
      unit: unit !== undefined ? String(unit).trim() : existing.unit,
      description: description !== undefined ? String(description).trim() : existing.description,
      isActive: isActive !== undefined ? Boolean(isActive) : existing.isActive,
      updatedAt: nowIso
    };

    koperasiProducts[idx] = updated;

    // Jika stok bertambah melalui form edit barang, catat otomatis ke riwayat penambahan stok
    if (!nonStockFlag && parsedStock > previousStock) {
      const addedQty = parsedStock - previousStock;
      const adjustRecord: KoperasiRestockRecord = {
        id: `kop-rst-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        referenceNumber: `ADJ-${todayDate.replace(/-/g, "")}-${Math.floor(100 + Math.random() * 900)}`,
        date: todayDate,
        createdAt: nowIso,
        productId: updated.id,
        productCode: updated.code,
        productName: updated.name,
        category: updated.category,
        size: updated.size,
        unit: updated.unit,
        type: "manual_adjustment",
        previousStock,
        addedQty,
        newStock: parsedStock,
        basePrice: parsedBase,
        sellingPrice: parsedSelling,
        totalCost: addedQty * parsedBase,
        supplierName: "Penyesuaian Stok Manual",
        notes: `Penambahan stok melalui Edit Data Barang (+${addedQty} ${updated.unit})`,
        recordAsExpense: false,
        createdBy: "Pengelola Koperasi"
      };
      koperasiRestockHistory.unshift(adjustRecord);
    }

    await persistKoperasiData();
    res.json({ success: true, product: updated, restockHistory: koperasiRestockHistory });
  });

  // POST restock product (Tambah Stok / Kulakan Atribut & Opsional Catat Pengeluaran di Buku Kas Bendahara)
  app.post("/api/koperasi/products/:id/restock", async (req, res) => {
    await ensureKoperasiHydrated();
    const { id } = req.params;
    const idx = koperasiProducts.findIndex(p => p.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Produk atribut tidak ditemukan." });
    }

    const { addStock, newBasePrice, newSellingPrice, recordAsExpense, paymentMethod, supplierName, notes, date, createdBy } = req.body || {};
    const addedQty = Math.max(0, Number(addStock) || 0);
    if (addedQty <= 0) {
      return res.status(400).json({ error: "Jumlah penambahan stok harus lebih dari 0." });
    }

    const product = koperasiProducts[idx];
    const previousStock = Number(product.stock) || 0;

    if (newBasePrice !== undefined && Number(newBasePrice) >= 0) {
      product.basePrice = Math.max(0, Number(String(newBasePrice).replace(/[^0-9]/g, "")) || 0);
    }
    if (newSellingPrice !== undefined && Number(newSellingPrice) >= 0) {
      product.sellingPrice = Math.max(0, Number(String(newSellingPrice).replace(/[^0-9]/g, "")) || 0);
    }
    product.isNonStock = false;
    const newStock = previousStock + addedQty;
    product.stock = newStock;
    const nowIso = new Date().toISOString();
    product.updatedAt = nowIso;

    const txDate = (date ? String(date).substring(0, 10) : "") || nowIso.split("T")[0];
    const noBukti = `KULAK-${txDate.replace(/-/g, "")}-${Math.floor(100 + Math.random() * 900)}`;
    const totalCost = addedQty * (product.basePrice || 0);

    let createdExpenseTx: TreasurerTransaction | null = null;
    if (recordAsExpense && totalCost > 0) {
      createdExpenseTx = {
        id: `tx-kop-exp-${Date.now()}`,
        type: "outgoing",
        category: "Koperasi Sekolah",
        amount: totalCost,
        description: `[Kulakan Stok Koperasi] Belanja Stok ${product.name} (${product.size}) sebanyak ${addedQty} ${product.unit} @ Rp ${product.basePrice.toLocaleString("id-ID")}${supplierName ? ` - Supplier: ${supplierName}` : ""}${notes ? ` (${notes})` : ""}`,
        date: txDate,
        source: "custom",
        createdBy: createdBy || "bendahara",
        recipientName: supplierName || "Supplier Atribut Koperasi",
        fundingSource: "Kas Koperasi Sekolah",
        paymentMethod: paymentMethod === "bank" ? "bank" : "kas",
        kodeRekening: "5.1.02.05",
        noBukti
      };
      treasurerTransactions.push(createdExpenseTx);
      saveState();
      persistEntity("treasurerTransactions", createdExpenseTx).catch(() => {});
    }

    const restockRecord: KoperasiRestockRecord = {
      id: `kop-rst-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      referenceNumber: noBukti,
      date: txDate,
      createdAt: nowIso,
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      category: product.category,
      size: product.size,
      unit: product.unit,
      type: "restock",
      previousStock,
      addedQty,
      newStock,
      basePrice: product.basePrice || 0,
      sellingPrice: product.sellingPrice || 0,
      totalCost,
      supplierName: supplierName ? String(supplierName).trim() : "",
      notes: notes ? String(notes).trim() : "",
      recordAsExpense: Boolean(recordAsExpense && totalCost > 0),
      paymentMethod: paymentMethod === "bank" ? "bank" : "kas",
      treasurerTxId: createdExpenseTx?.id,
      createdBy: createdBy ? String(createdBy).trim() : "Bendahara / Pengelola Koperasi"
    };

    koperasiRestockHistory.unshift(restockRecord);

    await persistKoperasiData();
    res.json({
      success: true,
      product,
      restockRecord,
      restockHistory: koperasiRestockHistory,
      treasurerTransaction: createdExpenseTx
    });
  });

  // DELETE Koperasi restock history entry (with optional stock rollback & BKU removal)
  app.delete("/api/koperasi/restock-history/:id", async (req, res) => {
    await ensureKoperasiHydrated();
    const { id } = req.params;
    const rollbackStock = req.query.rollbackStock !== "false";
    const idx = koperasiRestockHistory.findIndex(r => r.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Riwayat penambahan stok tidak ditemukan." });
    }

    const record = koperasiRestockHistory[idx];
    if (rollbackStock && record.productId) {
      const prod = koperasiProducts.find(p => p.id === record.productId);
      if (prod && !prod.isNonStock) {
        prod.stock = Math.max(0, (Number(prod.stock) || 0) - (Number(record.addedQty) || 0));
        prod.updatedAt = new Date().toISOString();
      }
    }

    if (record.treasurerTxId) {
      const txIdx = treasurerTransactions.findIndex(t => t.id === record.treasurerTxId);
      if (txIdx !== -1) {
        treasurerTransactions.splice(txIdx, 1);
        saveState();
        directDeleteEntityFromMysql("treasurerTransactions", record.treasurerTxId).catch(() => {});
      }
    }

    koperasiRestockHistory.splice(idx, 1);
    await persistKoperasiData();
    res.json({
      success: true,
      message: rollbackStock
        ? "Riwayat penambahan stok dihapus dan jumlah stok barang telah dikembalikan."
        : "Catatan riwayat penambahan stok berhasil dihapus.",
      restockHistory: koperasiRestockHistory,
      products: koperasiProducts
    });
  });

  // DELETE Koperasi product
  app.delete("/api/koperasi/products/:id", async (req, res) => {
    await ensureKoperasiHydrated();
    const { id } = req.params;
    const idx = koperasiProducts.findIndex(p => p.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Data atribut sekolah tidak ditemukan." });
    }
    koperasiProducts.splice(idx, 1);
    await persistKoperasiData();
    res.json({ success: true, message: "Atribut sekolah berhasil dihapus." });
  });

  // GET all Koperasi sales transactions
  app.get("/api/koperasi/sales", async (_req, res) => {
    await ensureKoperasiHydrated();
    syncKoperasiSalesToTreasurerBookkeeping();
    res.json(koperasiSales);
  });

  // POST generate Midtrans Snap Token for Koperasi POS checkout
  app.post("/api/koperasi/midtrans-snap", async (req, res) => {
    await ensureKoperasiHydrated();
    if (!midtransConfig.serverKey && !midtransConfig.clientKey) {
      getConfigFromMysql("midtransConfig")
        .then((mysqlCfg) => {
          if (mysqlCfg && typeof mysqlCfg === "object") {
            Object.assign(midtransConfig, mysqlCfg);
          }
        })
        .catch(() => {});
    }

    if (midtransConfig.isDisabled) {
      return res.status(400).json({
        error: "Pembayaran online via Midtrans sedang dinonaktifkan sementara oleh Administrator sekolah."
      });
    }

    const {
      buyerType,
      studentId,
      studentNis,
      studentName,
      buyerName,
      items
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "Keranjang belanja koperasi masih kosong." });
    }

    let totalAmount = 0;
    const midtransItemDetails: Array<{ id: string; price: number; quantity: number; name: string }> = [];

    for (const rawItem of items) {
      const product = koperasiProducts.find(p => p.id === rawItem.productId);
      const qty = Math.max(1, Number(rawItem.qty) || 1);
      if (product) {
        if (!product.isNonStock && product.stock < qty) {
          return res.status(400).json({
            error: `Stok "${product.name} (${product.size})" tidak mencukupi. Tersisa ${product.stock} ${product.unit}.`
          });
        }
        const price = Math.max(0, Number(product.sellingPrice) || 0);
        totalAmount += price * qty;
        midtransItemDetails.push({
          id: String(product.code || product.id).slice(0, 45),
          price,
          quantity: qty,
          name: `${product.name}${product.size && product.size !== "-" ? ` (${product.size})` : ""}`.slice(0, 48)
        });
      } else {
        const price = Math.max(0, Number(rawItem.sellingPrice) || 0);
        totalAmount += price * qty;
        midtransItemDetails.push({
          id: String(rawItem.productCode || rawItem.productId || "KOP-ITEM").slice(0, 45),
          price,
          quantity: qty,
          name: String(rawItem.productName || "Atribut Koperasi").slice(0, 48)
        });
      }
    }

    if (totalAmount <= 0) {
      return res.status(400).json({ error: "Total nominal transaksi Midtrans harus lebih dari Rp 0." });
    }

    const orderId = `KOP-MT-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    const resolvedBuyerName = String(buyerName || studentName || "Pembeli Koperasi").trim();
    const itemSummary = midtransItemDetails.map(i => `${i.name} x${i.quantity}`).join(", ");

    const hasMidtransKeys = Boolean((midtransConfig.serverKey || "").trim() && (midtransConfig.clientKey || "").trim());
    if (!hasMidtransKeys) {
      recordOrUpdateMidtransTransaction({
        orderId,
        billType: "other",
        studentId: buyerType === "student" ? studentId : undefined,
        studentName: resolvedBuyerName,
        studentNis: buyerType === "student" ? studentNis : undefined,
        grossAmount: totalAmount,
        description: `[Koperasi Sekolah] ${itemSummary}`.slice(0, 240),
        transactionStatus: "pending",
        paymentType: "Midtrans (QRIS)"
      });
      return res.json({
        token: `mock-kop-snap-${Date.now()}`,
        redirect_url: `https://app.sandbox.midtrans.com/snap/v2/vtweb/mock-kop-${Date.now()}`,
        orderId,
        totalAmount,
        isProduction: Boolean(midtransConfig.isProduction),
        clientKey: midtransConfig.clientKey || "",
        isMock: true
      });
    }

    try {
      const authHeader = Buffer.from(`${midtransConfig.serverKey.trim()}:`).toString("base64");
      const snapUrl = midtransConfig.isProduction
        ? "https://app.midtrans.com/snap/v1/transactions"
        : "https://app.sandbox.midtrans.com/snap/v1/transactions";

      const snapPayload = {
        transaction_details: {
          order_id: orderId,
          gross_amount: totalAmount
        },
        item_details: midtransItemDetails,
        customer_details: {
          first_name: resolvedBuyerName.slice(0, 45),
          email: `${String(studentNis || "koperasi").replace(/[^a-zA-Z0-9]/g, "") || "koperasi"}@smpmaarifnu.sch.id`,
          phone: "081234567890"
        }
      };

      const response = await fetch(snapUrl, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Basic ${authHeader}`
        },
        body: JSON.stringify(snapPayload)
      });

      const data = await response.json();
      if (!response.ok || !data.token) {
        throw new Error(
          data.error_messages ? data.error_messages.join(", ") : "Gagal membuat token transaksi Midtrans Snap."
        );
      }

      recordOrUpdateMidtransTransaction({
        orderId,
        billType: "other",
        studentId: buyerType === "student" ? studentId : undefined,
        studentName: resolvedBuyerName,
        studentNis: buyerType === "student" ? studentNis : undefined,
        grossAmount: totalAmount,
        description: `[Koperasi Sekolah] ${itemSummary}`.slice(0, 240),
        transactionStatus: "pending",
        paymentType: "Midtrans Snap",
        snapToken: data.token
      });

      return res.json({
        token: data.token,
        redirect_url: data.redirect_url,
        orderId,
        totalAmount,
        isProduction: Boolean(midtransConfig.isProduction),
        clientKey: midtransConfig.clientKey || "",
        isMock: false
      });
    } catch (err: any) {
      console.error("[Koperasi Midtrans Snap Error]:", err);
      return res.status(500).json({
        error: err?.message || "Gagal menghubungkan ke Gateway Midtrans."
      });
    }
  });

  // POST checkout Koperasi sale -> deducts stock (for stocked items) & automatically records incoming transaction in Bendahara's bookkeeping
  app.post("/api/koperasi/sales", async (req, res) => {
    await ensureKoperasiHydrated();
    const {
      buyerType,
      studentId,
      studentNis,
      studentName,
      studentClass,
      teacherId,
      teacherRole,
      buyerName,
      items,
      paymentMethod,
      midtransOrderId,
      midtransPaymentType,
      cashReceived,
      notes,
      cashierName,
      date
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "Keranjang belanja atribut masih kosong." });
    }

    // Validate stock and build normalized sale items
    const saleItems: KoperasiSaleItem[] = [];
    let totalQty = 0;
    let totalBaseAmount = 0;
    let totalAmount = 0;

    for (const rawItem of items) {
      const product = koperasiProducts.find(p => p.id === rawItem.productId);
      const qty = Math.max(1, Number(rawItem.qty) || 1);

      if (product) {
        if (!product.isNonStock && product.stock < qty) {
          return res.status(400).json({
            error: `Stok "${product.name} (${product.size})" tidak mencukupi. Tersisa ${product.stock} ${product.unit}.`
          });
        }
        const basePrice = Number(product.basePrice) || 0;
        const sellingPrice = Number(product.sellingPrice) || 0;
        const subtotalBase = basePrice * qty;
        const subtotalSelling = sellingPrice * qty;
        const profit = subtotalSelling - subtotalBase;

        saleItems.push({
          productId: product.id,
          productCode: product.code,
          productName: product.name,
          category: product.category,
          size: product.size,
          unit: product.unit,
          qty,
          basePrice,
          sellingPrice,
          subtotalBase,
          subtotalSelling,
          profit
        });

        totalQty += qty;
        totalBaseAmount += subtotalBase;
        totalAmount += subtotalSelling;
      } else {
        const basePrice = Number(rawItem.basePrice) || 0;
        const sellingPrice = Number(rawItem.sellingPrice) || 0;
        const subtotalBase = basePrice * qty;
        const subtotalSelling = sellingPrice * qty;
        const profit = subtotalSelling - subtotalBase;

        saleItems.push({
          productId: String(rawItem.productId || `custom-${Date.now()}`),
          productCode: String(rawItem.productCode || "ATR-CUSTOM"),
          productName: String(rawItem.productName || "Atribut Sekolah"),
          category: String(rawItem.category || "Atribut"),
          size: String(rawItem.size || "All Size"),
          unit: String(rawItem.unit || "Pcs"),
          qty,
          basePrice,
          sellingPrice,
          subtotalBase,
          subtotalSelling,
          profit
        });

        totalQty += qty;
        totalBaseAmount += subtotalBase;
        totalAmount += subtotalSelling;
      }
    }

    // Deduct stock only for stocked products (skip if isNonStock is true)
    for (const sItem of saleItems) {
      const prod = koperasiProducts.find(p => p.id === sItem.productId);
      if (prod && !prod.isNonStock) {
        prod.stock = Math.max(0, (Number(prod.stock) || 0) - sItem.qty);
        prod.updatedAt = new Date().toISOString();
      }
    }

    const totalProfit = totalAmount - totalBaseAmount;
    const txDate = date && /^\d{4}-\d{2}-\d{2}$/.test(String(date))
      ? String(date)
      : new Date().toISOString().split("T")[0];

    const todaySalesCount = koperasiSales.filter(s => s.date === txDate).length + 1;
    const invoiceNumber = `KOP-${txDate.replace(/-/g, "")}-${String(todaySalesCount).padStart(3, "0")}`;
    const saleId = `kop-sale-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const treasurerTxId = `tx-kop-${saleId}`;

    const resolvedBuyerName = String(
      buyerName || studentName || "Siswa / Pembeli Umum"
    ).trim();

    const parsedCashReceived = Math.max(
      totalAmount,
      Number(String(cashReceived ?? totalAmount).replace(/[^0-9]/g, "")) || totalAmount
    );
    const changeAmount = Math.max(0, parsedCashReceived - totalAmount);
    const resolvedPaymentMethod: "kas" | "bank" | "midtrans" =
      paymentMethod === "midtrans" || midtransOrderId
        ? "midtrans"
        : paymentMethod === "bank"
        ? "bank"
        : "kas";
    const resolvedMidtransType =
      resolvedPaymentMethod === "midtrans"
        ? formatMidtransPaymentMethod(midtransPaymentType || "QRIS")
        : undefined;
    const resolvedMidtransOrderId =
      resolvedPaymentMethod === "midtrans"
        ? String(midtransOrderId || `KOP-MT-${Date.now()}`).trim()
        : undefined;
    const resolvedBuyerType: "student" | "teacher" | "general" =
      buyerType === "student" ? "student" : buyerType === "teacher" ? "teacher" : "general";

    const newSale: KoperasiSaleTransaction = {
      id: saleId,
      invoiceNumber,
      date: txDate,
      createdAt: new Date().toISOString(),
      buyerType: resolvedBuyerType,
      studentId: studentId ? String(studentId) : undefined,
      studentNis: studentNis ? String(studentNis) : undefined,
      studentName: studentName ? String(studentName) : undefined,
      studentClass: studentClass ? String(studentClass) : undefined,
      teacherId: teacherId ? String(teacherId) : undefined,
      teacherRole: teacherRole ? String(teacherRole) : undefined,
      buyerName: resolvedBuyerName,
      items: saleItems,
      totalQty,
      totalBaseAmount,
      totalAmount,
      totalProfit,
      paymentMethod: resolvedPaymentMethod,
      midtransOrderId: resolvedMidtransOrderId,
      midtransPaymentType: resolvedMidtransType,
      cashReceived: parsedCashReceived,
      changeAmount,
      notes: notes ? String(notes).trim() : "",
      cashierName: String(cashierName || "Kasir Koperasi").trim(),
      treasurerTxId
    };

    koperasiSales.unshift(newSale);

    // Otomatis catat ke Pembukuan Bendahara (Buku Kas Terpadu / BKU)
    const itemSummary = saleItems
      .map(it => `${it.productName}${it.size && it.size !== "-" && it.size !== "All Size" ? ` (${it.size})` : ""} x${it.qty}`)
      .join(", ");

    if (resolvedPaymentMethod === "midtrans" && resolvedMidtransOrderId) {
      recordOrUpdateMidtransTransaction({
        orderId: resolvedMidtransOrderId,
        billType: "other",
        studentId: studentId ? String(studentId) : undefined,
        studentName: resolvedBuyerName,
        studentNis: studentNis ? String(studentNis) : undefined,
        grossAmount: totalAmount,
        description: `[Koperasi Sekolah - ${invoiceNumber}] ${itemSummary}`.slice(0, 240),
        transactionStatus: "settlement",
        settlementTime: new Date().toISOString(),
        paymentType: resolvedMidtransType || "Midtrans (QRIS)"
      });
    }

    const buyerDetailSuffix =
      resolvedBuyerType === "teacher"
        ? ` (Guru${teacherRole ? `: ${teacherRole}` : ""})`
        : studentClass
        ? ` (Kelas ${studentClass})`
        : "";
    const midtransDescPrefix =
      resolvedPaymentMethod === "midtrans"
        ? ` [${resolvedMidtransType || "Midtrans (QRIS)"}${resolvedMidtransOrderId ? ` #${resolvedMidtransOrderId}` : ""}]`
        : "";

    const newTreasurerTx: TreasurerTransaction = {
      id: treasurerTxId,
      type: "incoming",
      category: "Koperasi Sekolah",
      amount: totalAmount,
      description: `[Kasir Koperasi - ${invoiceNumber}]${midtransDescPrefix} Penjualan Atribut (${itemSummary}) - Pembeli: ${resolvedBuyerName}${buyerDetailSuffix} | Modal/HPP: Rp ${totalBaseAmount.toLocaleString("id-ID")} | Laba: Rp ${totalProfit.toLocaleString("id-ID")}`,
      date: txDate,
      source: "custom",
      createdBy: newSale.cashierName,
      studentName: studentName || resolvedBuyerName,
      nis: studentNis ? String(studentNis) : undefined,
      recipientName: resolvedBuyerName,
      fundingSource:
        resolvedPaymentMethod === "midtrans"
          ? "Pembayaran Online Midtrans Koperasi Sekolah"
          : "Penjualan Atribut Koperasi Sekolah",
      paymentMethod: resolvedPaymentMethod === "bank" || resolvedPaymentMethod === "midtrans" ? "bank" : "kas",
      kodeRekening: "4.1.02.01",
      noBukti: invoiceNumber
    };

    treasurerTransactions.push(newTreasurerTx);
    saveState();
    persistEntity("treasurerTransactions", newTreasurerTx).catch(() => {});
    persistKoperasiData().catch(() => {});

    res.json({
      success: true,
      sale: newSale,
      treasurerTransaction: newTreasurerTx
    });
  });

  // DELETE / Void Koperasi sale -> restores product stock & removes linked transaction from Bendahara's bookkeeping
  app.delete("/api/koperasi/sales/:id", async (req, res) => {
    await ensureKoperasiHydrated();
    const { id } = req.params;
    const idx = koperasiSales.findIndex(s => s.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Data transaksi penjualan koperasi tidak ditemukan." });
    }

    const sale = koperasiSales[idx];

    // Restore product stock (only for stocked items)
    for (const item of sale.items || []) {
      const prod = koperasiProducts.find(p => p.id === item.productId);
      if (prod && !prod.isNonStock) {
        prod.stock = (Number(prod.stock) || 0) + (Number(item.qty) || 0);
        prod.updatedAt = new Date().toISOString();
      }
    }

    // Remove linked TreasurerTransaction from Bendahara bookkeeping
    const linkedTxId = sale.treasurerTxId || `tx-kop-${sale.id}`;
    const txIdx = treasurerTransactions.findIndex(t => t.id === linkedTxId || t.noBukti === sale.invoiceNumber);
    if (txIdx > -1) {
      const removedTxId = treasurerTransactions[txIdx].id;
      treasurerTransactions.splice(txIdx, 1);
      saveState();
      removeEntity("treasurerTransactions", removedTxId).catch(() => {});
    }

    koperasiSales.splice(idx, 1);
    await persistKoperasiData();

    res.json({
      success: true,
      message: "Transaksi penjualan koperasi dibatalkan, stok dikembalikan, dan pembukuan bendahara diperbarui."
    });
  });

  // Vite development integration or client index serving
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath, {
      maxAge: '1y',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        } else if (filePath.includes('/assets/') || filePath.includes('\\assets\\')) {
          // Hashed Vite assets are immutable and can be safely cached for 1 year
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      }
    }));
    app.get("*", (req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  // Handle errors
  app.use((err: any, req: any, res: any, next: any) => {
    console.error("Unhandled Error", err);
    res.status(500).json({ error: "Terjadi kesalahan internal server" });
  });

  const isUnixSocket = typeof (PORT as any) === "string" && ((PORT as any).includes("/") || (PORT as any).includes("\\") || isNaN(Number(PORT)));
  if (isUnixSocket) {
    app.listen(PORT, () => {
      console.log(`SMP Maarif NU Pandaan app is running on Unix socket: ${PORT}`);
    });
  } else {
    const portNumber = typeof PORT === "number" ? PORT : parseInt(PORT, 10) || 3000;
    app.listen(portNumber, "0.0.0.0", () => {
      console.log(`SMP Maarif NU Pandaan app is running on TCP port ${portNumber}`);
    });
  }

  // Auto-absent journal generation is only triggered manually when requested by curriculum admin


  // Periodic background synchronization of all Admin Panel & role configs from MySQL (every 3 minutes to preserve Hostinger hourly connection quota)
  setInterval(() => {
    if (isMysqlHydrated && mysqlDatabaseStatus === "ONLINE" && !isMysqlHourlyLimitCooldownActive()) {
      refreshConfigsFromMysql().catch(() => {});
    }
  }, 180000);

  // Background Write-Ahead Queue Auto-Retry & Hostinger Failover Monitor (every 45s)
  setInterval(async () => {
    if (isMysqlHourlyLimitCooldownActive()) return;
    const summary = getPendingQueueSummary();
    if (summary.pendingWritesCount === 0) return;

    try {
      if (mysqlDatabaseStatus !== "ONLINE") {
        const failover = await connectWithHostingerFailover();
        if (!failover.testRes.success) return;
        mysqlDatabaseStatus = "ONLINE";
        mysqlDatabaseError = null;
        dbSyncStatus = failover.failoverUsed
          ? `DATABASE MYSQL ONLINE (AUTO-FAILOVER -> ${failover.activeHost})`
          : "DATABASE MYSQL ONLINE (PRIMARY ENGINE)";
        dbSyncError = null;
      }
      const flushRes = await flushPendingWritesToMysql();
      if (flushRes.flushed > 0) {
        console.log(`[RESILIENCE WAL] ✅ Otomatis mengirim ulang ${flushRes.flushed} data tertunda ke MySQL (sisa: ${flushRes.remaining}).`);
      }
    } catch (_) {}
  }, 45000);

  // Start background auto-backup engine checks (dual-tier: 14-day protected daily snapshots + daily_time WIB or periodic interval)
  setInterval(async () => {
    if (!backupConfig.enabled) return;
    if (!isInitialSyncCompleted || students.length === 0) return;

    // CRITICAL SAFETY GUARD: Never overwrite daily/periodic backups if rollback/migration drift is detected!
    if (getActiveDriftAlert()?.active) {
      console.warn("[AUTO-BACKUP GUARD] Melewati auto-backup karena terdeteksi peringatan rollback/migrasi database. Lindungi snapshot lama!");
      return;
    }

    const now = Date.now();
    const wib = getCurrentWibParts(now);
    const todayKey = wib.dateKey;
    const dailyId = `daily-${todayKey}`;
    const hasTodayDaily = databaseBackups.some(b => b.id === dailyId);

    const effectiveMode = backupConfig.scheduleMode === "interval" ? "interval" : "daily_time";
    let isScheduledRunDue = false;
    let runDescription = "Backup Otomatis Database (Siklus Periodik)";

    if (effectiveMode === "daily_time") {
      const cleanTime = sanitizeBackupScheduledTime(backupConfig.scheduledTime, "14:00");
      const [hh, mm] = cleanTime.split(":").map(Number);
      const targetMinutes = hh * 60 + mm;
      isScheduledRunDue = wib.totalMinutes >= targetMinutes && backupConfig.lastScheduledDateKey !== todayKey;
      runDescription = `Backup Otomatis Terjadwal (${cleanTime} WIB)`;
      // Ensure nextBackupTime stays accurate on startup/after restart
      if (!backupConfig.nextBackupTime) {
        backupConfig.nextBackupTime = computeNextBackupTimeIso(backupConfig, now);
      }
    } else {
      const lastTime = backupConfig.lastBackupTime ? new Date(backupConfig.lastBackupTime).getTime() : 0;
      const nextTime = backupConfig.nextBackupTime ? new Date(backupConfig.nextBackupTime).getTime() : 0;
      isScheduledRunDue = now >= nextTime || (lastTime === 0 && databaseBackups.length === 0);
    }

    if (isScheduledRunDue || !hasTodayDaily) {
      console.log(`[AUTO-BACKUP ENGINE] Menjalankan pencadangan database otomatis (mode: ${effectiveMode})...`);
      try {
        const { snapshot, counts } = await buildFullBackupSnapshot();
        const snapshotStr = JSON.stringify(snapshot);
        const sizeBytes = getUtf8ByteLength(snapshotStr);
        const createdAt = new Date().toISOString();

        // 1. Always maintain 1 protected daily snapshot per WIB calendar day (kept 14 days, separate from periodic rotation)
        if (!hasTodayDaily || (effectiveMode === "daily_time" && isScheduledRunDue)) {
          const dailyRes = persistBackupSnapshotToDisk({
            id: dailyId,
            type: "daily",
            description: effectiveMode === "daily_time" && isScheduledRunDue
              ? `Backup Harian Terproteksi (${todayKey} • ${sanitizeBackupScheduledTime(backupConfig.scheduledTime)} WIB)`
              : `Backup Harian Terproteksi (${todayKey} WIB)`,
            snapshotStr,
            sizeBytes,
            collections: counts,
            maxPeriodicBackups: backupConfig.maxBackups,
            currentList: databaseBackups
          });
          databaseBackups.length = 0;
          databaseBackups.push(...dailyRes.updatedList);
          console.log(`[AUTO-BACKUP ENGINE] ✅ Backup harian terproteksi dibuat/diperbarui: ${dailyId}`);
        }

        // 2. Scheduled or Periodic backup snapshot
        if (isScheduledRunDue) {
          const backupId = `bkp-${Date.now()}`;
          const periodicRes = persistBackupSnapshotToDisk({
            id: backupId,
            type: "auto",
            description: runDescription,
            snapshotStr,
            sizeBytes,
            collections: counts,
            maxPeriodicBackups: backupConfig.maxBackups,
            currentList: databaseBackups
          });
          databaseBackups.length = 0;
          databaseBackups.push(...periodicRes.updatedList);

          if (effectiveMode === "daily_time") {
            backupConfig.lastScheduledDateKey = todayKey;
          }
          backupConfig.lastBackupTime = createdAt;
          backupConfig.nextBackupTime = computeNextBackupTimeIso(backupConfig, Date.now());
          saveConfigToMysql("backupConfig", backupConfig).catch(() => {});
          saveState();
          console.log(`[AUTO-BACKUP ENGINE] ✅ Backup otomatis berhasil disimpan: ${backupId} (${runDescription})`);
        }

        updateLiveDatabaseWatermark();
      } catch (err: any) {
        console.error("[AUTO-BACKUP ENGINE] Automated database backup failed:", err.message || err);
      }
    }
  }, 60 * 1000); // Check every 60 seconds so daily scheduled time (e.g. 14:00 WIB) runs on time
}

startServer();
