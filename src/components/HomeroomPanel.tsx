import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Student, AttendanceLog, HomeroomTeacher, SchoolIdentity, SppBill, StudentDevelopmentLog, StudentInfractionLog, StudentCounselingLog, ClassAnnouncement, ClassMeetingLog, isSppBillOverdue, MiscBill, getMiscBillPaidAmount, getMiscBillRemainingAmount, sortSppBills, ClassSchedule, SubjectTeacher, SavingsTransaction, SharedLearningObjective } from '../types';
import { isSameSubject, normClass, isSameClass, toMasterSubjectName, normalizeSubject } from '../utils/subjectMatcher';
import { motion, AnimatePresence } from 'motion/react';
import * as XLSX from 'xlsx';
import BukuIndukManagement from './BukuIndukManagement';
import ScheduleView from './ScheduleView';
import { SavingsPassbookModal } from './SavingsPassbookModal';
import { StudentFinancialRecapModal } from './StudentFinancialRecapModal';
import { TpJournalSelector } from './TpJournalSelector';
import { SharedTpBankView } from './SharedTpBankView';
import { SharedTpQuickSelector } from './SharedTpQuickSelector';
import { OnlineExamWordEditor } from './OnlineExamWordEditor';
import { GradeLedgerView } from './GradeLedgerView';
import { 
  exportSppRecapToExcel, 
  exportMiscRecapToExcel, 
  exportSavingsRecapToExcel 
} from '../utils/excelExport';
import { printClassFinancialRecapPdf } from '../utils/financialRecapPrint';
import {
  getInstantBootSnapshot,
  updateInstantBootSnapshot,
  extractCompactRecentJournals,
  getIdbCollection,
  setIdbCollection
} from '../utils/instantDbCache';
import { getIndonesianCalendarHoliday, CalendarHolidayInfo } from '../utils/indonesianHolidays';
import { detectGradeHeaderMap, extractGradeFieldsFromRow, pickImportedGradeValue, isImportedGradeFilled, mergeNonEmptyGradeFields } from '../utils/gradeImportMerge';
import { downloadGradeTemplateExcel, downloadGradeExportExcel } from '../utils/gradeExcelExport';
import { 
  Calendar, Check, AlertCircle, Save, Loader2, Users, ClipboardCheck, 
  Sparkles, LogOut, ArrowRight, ArrowLeft, BookOpen, AlertCircle as ErrorIcon,
  Download, Copy, Search, Wallet, CreditCard, CheckCircle, CheckCircle2, Clock, User, Key, Lock, Unlock,
  Printer, FileText, Plus, Trash2, Edit, Award, Heart, Smile, Megaphone, AlertTriangle,
  LayoutGrid, Home, Smartphone, Apple, Filter, RotateCcw, ArrowUpDown,
  FileSpreadsheet, Upload, X, PanelLeftClose, PanelLeftOpen, Menu
} from 'lucide-react';

// Standalone Type-Safe Print Helper Functions (Isolated from JSX rendering context)
function printSingleAnnouncement(log: ClassAnnouncement, schoolIdentity?: SchoolIdentity, currentClassName?: string, currentTeacherName?: string) {
  const printWin = window.open("", "_blank");
  if (!printWin) return;
  const schoolName = schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN";
  const schoolPhone = schoolIdentity?.phone || "-";
  printWin.document.write(`
    <html>
      <head>
        <title>PENGUMUMAN EDARAN RESMI - ${log.title}</title>
        <style>
          body { font-family: sans-serif; padding: 40px; color: #1e293b; line-height: 1.6; }
          .header { text-align: center; border-bottom: 3px double #000; padding-bottom: 20px; margin-bottom: 35px; }
          .title { font-size: 14px; font-weight: bold; margin-bottom: 10px; text-transform: uppercase; text-align: center; background: #e2e8f0; padding: 10px;}
          .date { text-align: right; font-size: 11px; margin-bottom: 30px; font-weight: bold; }
          .body-text { border: 1px solid #94a3b8; border-radius: 8px; padding: 25px; line-height: 1.8; font-size: 12.5px; background: #fff; text-align: left; }
          .sig { float: right; width: 35%; text-align: center; font-size: 12.5px; margin-top: 50px; }
        </style>
      </head>
      <body>
        ${schoolIdentity?.letterhead ? `
          <div style="width: 100%; text-align: center; margin-bottom: 25px; border-bottom: 2px solid #0f172a; padding-bottom: 6px;">
            <img src="${schoolIdentity.letterhead}" style="width: 100%; height: auto; display: block;" />
          </div>
        ` : `
          <div class="header">
            <h2>${schoolName}</h2>
            <p>Jl. Dr. Sutomo No. 1, Pandaan, Pasuruan | Telp: ${schoolPhone}</p>
          </div>
        `}
        <div class="title">SURAT EDARAN &amp; MAKLUMAT KELAS ${currentClassName}</div>
        <div class="date">Pandaan, ${log.date}</div>
        <div style="font-size:12px; margin-bottom:15px">Kepada Yth.<br/><b>Bapak/Ibu Orang Tua Wali / Siswa Kelas ${currentClassName}</b><br/>Di Tempat</div>
        <div class="body-text">
          <strong>Perihal: ${log.title}</strong><br/><br/>
          ${log.content.replace(/\n/g, "<br/>")}
        </div>
        <div class="sig">
          <p>Wali Kelas ${currentClassName}</p>
          <div style="height:65px"></div>
          <p><strong><u>${currentTeacherName}</u></strong></p>
        </div>
        <script>window.print(); setTimeout(function(){window.close();},5000);</script>
      </body>
    </html>
  `);
  printWin.document.close();
}

function printSingleMeetingLog(log: ClassMeetingLog, schoolIdentity?: SchoolIdentity, currentClassName?: string, currentTeacherName?: string) {
  const printWin = window.open("", "_blank");
  if (!printWin) return;
  const schoolName = schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN";
  printWin.document.write(`
    <html>
      <head>
        <title>NOTULENSI RAPAT KOORDINASI - KELAS ${currentClassName}</title>
        <style>
          body { font-family: sans-serif; padding: 40px; color: #1e293b; line-height: 1.6; }
          .header { text-align: center; border-bottom: 3px double #000; padding-bottom: 20px; margin-bottom: 30px; }
          .title { text-align: center; font-size: 14px; font-weight: bold; background-color: #f1f5f9; padding: 10px; border: 1px solid #cbd5e1; margin-bottom: 30px; }
          .meta { width: 100%; margin-bottom: 30px; border-collapse: collapse; }
          .meta td { padding: 8px; font-size: 12px; border-bottom: 1px solid #e2e8f0; }
          .meta td.label { font-weight: bold; width: 25%; }
          .block { border: 1px solid #94a3b8; padding: 15px; border-radius: 8px; font-size: 12px; margin-bottom: 15px; }
          .block h4 { margin: 0 0 8px; font-size: 11px; text-transform: uppercase; color: #475569; }
          .footer { width: 100%; margin-top: 50px; }
          .footer td { text-align: center; font-size: 12.5px; border: none; }
        </style>
      </head>
      <body>
        ${schoolIdentity?.letterhead ? `
          <div style="width: 100%; text-align: center; margin-bottom: 25px; border-bottom: 2px solid #0f172a; padding-bottom: 6px;">
            <img src="${schoolIdentity.letterhead}" style="width: 100%; height: auto; display: block;" />
          </div>
        ` : `
          <div class="header">
            <h2>${schoolName}</h2>
            <p>JURNAL RAPAT, KOORDINASI, DAN NOTULENSI FASILITATOR</p>
          </div>
        `}
        <div class="title">NOTULENSI JURNAL KOORDINASI WALI KELAS</div>
        <table class="meta">
          <tr><td class="label">Jenis Pertemuan / Rapat</td><td>${log.meetingType}</td><td class="label">Hari / Tanggal Rapat</td><td>${log.date}</td></tr>
          <tr><td class="label">Kelas Terkait</td><td>Kelas ${currentClassName}</td><td class="label">Inisiator / Wali Kelas</td><td>${currentTeacherName}</td></tr>
          <tr><td class="label">Peserta / Kehadiran</td><td colspan="3">${log.attendees}</td></tr>
        </table>
        <div class="block">
          <h4>I. Pembahasan Agenda Rapat &amp; Hasil Keputusan Resmi</h4>
          <div style="white-space: pre-wrap;">${log.agenda.replace(/\n/g, "<br/>")}</div>
        </div>
        <div class="block">
          <h4>II. Rencana Tindak Lanjut Program</h4>
          <div style="white-space: pre-wrap;">${log.followUp.replace(/\n/g, "<br/>")}</div>
        </div>
        <table class="footer">
          <tr>
            <td style="width:40%">Pencatat / Notulis Rapat<div style="height:70px"></div><strong><u>${currentTeacherName}</u></strong><br/>Wali Kelas Kelas ${currentClassName}</td>
            <td style="width:20%"></td>
            <td style="width:40%">Diketahui / Verifikator<div style="height:70px"></div>( .................................. )<br/>Kepala Sekolah / Perwakilan Komite</td>
          </tr>
        </table>
        <script>window.print(); setTimeout(function(){window.close();},5000);</script>
      </body>
    </html>
  `);
  printWin.document.close();
}

function printSingleDevelopmentLog(log: StudentDevelopmentLog, schoolIdentity?: SchoolIdentity, currentTeacherName?: string) {
  const printWin = window.open("", "_blank");
  if (!printWin) return;
  const schoolName = schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN";
  const schoolSubheading = schoolIdentity?.subheading || "";
  const schoolPhone = schoolIdentity?.phone || "-";
  const schoolAddress = schoolIdentity?.address || "";
  printWin.document.write(`
    <html>
      <head>
        <title>JURNAL CATATAN PERKEMBANGAN SISWA - ${log.studentName}</title>
        <style>
          body { font-family: sans-serif; padding: 40px; color: #1e293b; line-height: 1.6; }
          .header { text-align: center; border-bottom: 3px double #000; padding-bottom: 20px; margin-bottom: 30px; }
          .title { text-align: center; font-size: 14px; font-weight: bold; background-color: #f1f5f9; padding: 10px; border: 1px solid #cbd5e1; margin-bottom: 30px; }
          .meta { width: 100%; margin-bottom: 30px; border-collapse: collapse; }
          .meta td { padding: 8px; font-size: 12px; border-bottom: 1px solid #e2e8f0; }
          .meta td.label { font-weight: bold; width: 20%; }
          .content { border: 1px solid #94a3b8; padding: 20px; border-radius: 8px; background: #fafafa; min-height: 120px; font-size: 12px; margin-bottom: 40px; }
          .sig { float: right; width: 35%; text-align: center; font-size: 12px; margin-top: 35px; }
        </style>
      </head>
      <body>
        ${schoolIdentity?.letterhead ? `
          <div style="width: 100%; text-align: center; margin-bottom: 25px; border-bottom: 2px solid #0f172a; padding-bottom: 6px;">
            <img src="${schoolIdentity.letterhead}" style="width: 100%; height: auto; display: block;" />
          </div>
        ` : `
          <div class="header">
            <h2>${schoolName}</h2>
            <p>${schoolSubheading} | Telp: ${schoolPhone}</p>
            <p>${schoolAddress}</p>
          </div>
        `}
        <div class="title">JURNAL CATATAN PERKEMBANGAN SISWA</div>
        <table class="meta">
          <tr><td class="label">Siswa</td><td>${log.studentName}</td><td class="label">Tanggal</td><td>${log.date}</td></tr>
          <tr><td class="label">Kelas Asal</td><td>Kelas ${log.className}</td><td class="label">Kategori</td><td><strong>${log.category}</strong></td></tr>
          <tr><td class="label">Wali Kelas</td><td colspan="3">${currentTeacherName}</td></tr>
        </table>
        <div class="content"><strong>Uraian Temuan Perkembangan:</strong><br/><br/>"${log.notes}"</div>
        <div class="sig">
          <p>Pandaan, ${log.date}</p>
          <p>Wali Kelas</p>
          <div style="height:60px;"></div>
          <p><strong><u>${currentTeacherName}</u></strong></p>
        </div>
        <script>window.print(); setTimeout(function(){window.close();},5000);</script>
      </body>
    </html>
  `);
  printWin.document.close();
}

function printSingleInfractionLog(log: StudentInfractionLog, schoolIdentity?: SchoolIdentity, currentTeacherName?: string) {
  const printWin = window.open("", "_blank");
  if (!printWin) return;
  const schoolName = schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN";
  printWin.document.write(`
    <html>
      <head>
        <title>LEMBAR PENANGANAN PELANGGARAN TATA TERTIB - ${log.studentName}</title>
        <style>
          body { font-family: sans-serif; padding: 40px; color: #1e293b; line-height: 1.6; }
          .header { text-align: center; border-bottom: 3px double #000; padding-bottom: 20px; margin-bottom: 30px; }
          .title { text-align: center; font-size: 14px; font-weight: bold; background-color: #f1f5f9; padding: 10px; border: 1px solid #cbd5e1; margin-bottom: 30px; }
          .meta { width: 100%; margin-bottom: 30px; border-collapse: collapse; }
          .meta td { padding: 8px; font-size: 12px; border-bottom: 1px solid #e2e8f0; }
          .meta td.label { font-weight: bold; width: 22%; }
          .block { border: 1px solid #94a3b8; padding: 15px; border-radius: 8px; font-size: 12px; margin-bottom: 20px; }
          .block h4 { margin: 0 0 10px; font-size: 11px; text-transform: uppercase; color: #475569; }
          .footer { width: 100%; margin-top: 40px; }
          .footer td { text-align: center; font-size: 12px; border: none; }
        </style>
      </head>
      <body>
        ${schoolIdentity?.letterhead ? `
          <div style="width: 100%; text-align: center; margin-bottom: 25px; border-bottom: 2px solid #0f172a; padding-bottom: 6px;">
            <img src="${schoolIdentity.letterhead}" style="width: 100%; height: auto; display: block;" />
          </div>
        ` : `
          <div class="header">
            <h2>${schoolName}</h2>
            <p>LEMBAR PENANGANAN KEDISIPLINAN DAN KETERTIBAN SISWA</p>
          </div>
        `}
        <div class="title">BAP PERILAKU DAN KETERTIBAN SISWA</div>
        <table class="meta">
          <tr><td class="label">Nama Siswa / NIS</td><td>${log.studentName}</td><td class="label">Hari / Tanggal</td><td>${log.date}</td></tr>
          <tr><td class="label">Jam / Lokasi Kejadian</td><td>Pukul ${log.time} di ${log.location}</td><td class="label">Status Kasus</td><td><strong>${log.resolutionStatus}</strong></td></tr>
          <tr><td class="label">Wali Kelas Pemroses</td><td colspan="3">${currentTeacherName}</td></tr>
        </table>
        <div class="block">
          <h4>[1] Kronologi / Jenis Pelanggaran Tata Tertib</h4>
          <div>"${log.infractionType}"</div>
        </div>
        <div class="block">
          <h4>[2] Langkah Tindak Lanjut &amp; Sanksi Pembinaan Wali Kelas</h4>
          <div>"${log.actionTaken}"</div>
        </div>
        <table class="footer">
          <tr>
            <td style="width:40%">Disetujui Orang Tua/Wali Murid<div style="height:65px"></div>( .................................. )</td>
            <td style="width:20%"></td>
            <td style="width:40%">Pandaan, ${log.date}<br/>Wali Kelas<div style="height:65px"></div><strong><u>${currentTeacherName}</u></strong></td>
          </tr>
        </table>
        <script>window.print(); setTimeout(function(){window.close();},5000);</script>
      </body>
    </html>
  `);
  printWin.document.close();
}

function printSingleCounselingLog(log: StudentCounselingLog, schoolIdentity?: SchoolIdentity, currentTeacherName?: string) {
  const printWin = window.open("", "_blank");
  if (!printWin) return;
  const schoolName = schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN";
  printWin.document.write(`
    <html>
      <head>
        <title>REKAP SESI BIMBINGAN KONSELING WALI KELAS - ${log.studentName}</title>
        <style>
          body { font-family: sans-serif; padding: 40px; color: #1e293b; line-height: 1.6; }
          .header { text-align: center; border-bottom: 3px double #000; padding-bottom: 20px; margin-bottom: 30px; }
          .title { text-align: center; font-size: 14px; font-weight: bold; background-color: #f1f5f9; padding: 10px; border: 1px solid #cbd5e1; margin-bottom: 30px; }
          .meta { width: 100%; margin-bottom: 30px; border-collapse: collapse; }
          .meta td { padding: 8px; font-size: 12px; border-bottom: 1px solid #e2e8f0; }
          .meta td.label { font-weight: bold; width: 25%; }
          .block { border: 1px solid #94a3b8; padding: 15px; border-radius: 8px; font-size: 12px; margin-bottom: 15px; }
          .block h4 { margin: 0 0 8px; font-size: 11px; text-transform: uppercase; color: #475569; }
          .footer { width: 100%; margin-top: 40px; }
          .footer td { text-align: center; font-size: 12px; border: none; }
        </style>
      </head>
      <body>
        ${schoolIdentity?.letterhead ? `
          <div style="width: 100%; text-align: center; margin-bottom: 25px; border-bottom: 2px solid #0f172a; padding-bottom: 6px;">
            <img src="${schoolIdentity.letterhead}" style="width: 100%; height: auto; display: block;" />
          </div>
        ` : `
          <div class="header">
            <h2>${schoolName}</h2>
            <p>JURNAL LAYANAN KONSELING &amp; KELUARGA</p>
          </div>
        `}
        <div class="title">BERKAS BIMBINGAN SISWA WALI KELAS</div>
        <table class="meta">
          <tr><td class="label">Nama Siswa / NIS</td><td>${log.studentName}</td><td class="label">Tanggal Konseling</td><td>${log.date}</td></tr>
          <tr><td class="label">Kelas Asal Siswa</td><td>Kelas ${log.className}</td><td class="label">Konselor / Wali Kelas</td><td>${currentTeacherName}</td></tr>
        </table>
        <div class="block">
          <h4>I. Indikasi Permasalahan / Topik Keluhan</h4>
          <div>"${log.topic}"</div>
        </div>
        <div class="block">
          <h4>II. Rencana Solusi / Solusi Alternatif</h4>
          <div>"${log.actionPlan}"</div>
        </div>
        <div class="block">
          <h4>III. Hasil Konseling Serta Komitmen Siswa</h4>
          <div>"${log.result}"</div>
        </div>
        ${log.bkFeedback ? `
        <div class="block" style="border-color: #10b981; background-color: #f0fdf4;">
          <h4 style="color: #047857;">IV. Saran Profesional, Intervensi &amp; Solusi Rekomendatif Guru BK</h4>
          <div style="font-weight: bold; color: #065f46;">"${log.bkFeedback}"</div>
          ${log.bkFeedbackAt ? `<div style="font-size: 10px; color: #047857; margin-top: 5px;">Diselesaikan pada: ${new Date(log.bkFeedbackAt).toLocaleString('id-ID')}</div>` : ''}
        </div>
        ` : ''}
        <table class="footer">
          <tr>
            <td style="width:40%">Siswa Bersangkutan<div style="height:65px"></div>( <u>${log.studentName}</u> )</td>
            <td style="width:20%"></td>
            <td style="width:40%">Pandaan, ${log.date}<br/>Wali Kelas<div style="height:65px"></div><strong><u>${currentTeacherName}</u></strong></td>
          </tr>
        </table>
        <script>window.print(); setTimeout(function(){window.close();},5000);</script>
      </body>
    </html>
  `);
  printWin.document.close();
}

function printStudentDevelopmentRecap(student: any, logs: StudentDevelopmentLog[], schoolIdentity?: SchoolIdentity, currentTeacherName?: string) {
  const printWin = window.open("", "_blank");
  if (!printWin) return;
  const schoolName = schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN";
  const schoolSubheading = schoolIdentity?.subheading || "KABUPATEN PASURUAN";
  const schoolPhone = schoolIdentity?.phone || "-";
  const schoolAddress = schoolIdentity?.address || "";
  const schoolPrincipal = schoolIdentity?.principal || "H. Ahmad Fuad, S.Pd, M.PdI";

  const rowsHtml = logs.map((log, index) => {
    return `
      <tr>
        <td style="border: 1px solid #cbd5e1; padding: 10px; text-align: center; font-size: 11px; font-weight: bold; font-family: monospace;">${index + 1}</td>
        <td style="border: 1px solid #cbd5e1; padding: 10px; font-size: 11px; font-weight: bold; white-space: nowrap;">${log.date}</td>
        <td style="border: 1px solid #cbd5e1; padding: 10px; font-size: 11px;">
          <span style="display: inline-block; padding: 2px 8px; border-radius: 4px; font-weight: bold; font-size: 9px; text-transform: uppercase; background-color: #f1f5f9; color: #334155; border: 1px solid #e2e8f0;">
            ${log.category}
          </span>
        </td>
        <td style="border: 1px solid #cbd5e1; padding: 10px; font-size: 11.5px; line-height: 1.5; text-align: left; font-style: italic;">"${log.notes}"</td>
      </tr>
    `;
  }).join("");

  printWin.document.write(`
    <html>
      <head>
        <title>REKAP JURNAL PERKEMBANGAN SISWA - ${student.name}</title>
        <style>
          body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; padding: 40px; color: #1e293b; line-height: 1.6; }
          .header { text-align: center; border-bottom: 3px double #000; padding-bottom: 20px; font-weight: bold; margin-bottom: 30px; }
          .header h2 { margin: 0; font-size: 20px; text-transform: uppercase; letter-spacing: 0.5px; }
          .header p { margin: 5px 0 0 0; font-size: 11px; color: #475569; font-weight: normal; }
          .title { text-align: center; font-size: 14px; font-weight: bold; background-color: #f1f5f9; padding: 8px; border: 1px solid #cbd5e1; margin-bottom: 30px; text-transform: uppercase; letter-spacing: 0.5px;}
          .info-grid { width: 100%; margin-bottom: 25px; border-collapse: collapse; }
          .info-grid td { padding: 6px 10px; font-size: 12px; }
          .info-grid td.label { font-weight: bold; width: 15%; border-bottom: 1px solid #f1f5f9; }
          .info-grid td.value { width: 35%; border-bottom: 1px solid #f1f5f9; }
          .data-table { width: 100%; border-collapse: collapse; margin-bottom: 40px; }
          .data-table th { background-color: #f8fafc; border: 1px solid #cbd5e1; padding: 11px 10px; font-size: 11px; text-transform: uppercase; font-weight: bold; text-align: left; }
          .signature-container { width: 100%; margin-top: 50px; page-break-inside: avoid; display: flex; justify-content: space-between; gap: 40px;}
          .signature-box { width: 45%; text-align: center; font-size: 12px; }
          .sig-space { height: 80px; }
          .sig-underline { font-weight: bold; text-decoration: underline; }
        </style>
      </head>
      <body>
        ${schoolIdentity?.letterhead ? `
          <div style="width: 100%; text-align: center; margin-bottom: 25px; border-bottom: 2px solid #0f172a; padding-bottom: 6px;">
            <img src="${schoolIdentity.letterhead}" style="width: 100%; height: auto; display: block;" />
          </div>
        ` : `
          <div class="header">
            <h2>${schoolName}</h2>
            <p>${schoolSubheading} | Telp: ${schoolPhone}</p>
            <p>${schoolAddress}</p>
          </div>
        `}
        
        <div class="title">REKAPITULASI CATATAN PERKEMBANGAN PER SISWA</div>

        <table class="info-grid">
          <tr>
            <td class="label">Nama Lengkap</td>
            <td class="value">: <strong>${student.name}</strong></td>
            <td class="label">Wali Kelas</td>
            <td class="value">: ${currentTeacherName}</td>
          </tr>
          <tr>
            <td class="label">NIS / NISN</td>
            <td class="value">: ${student.nis} / -</td>
            <td class="label">Tahun Ajaran</td>
            <td class="value">: ${schoolIdentity?.activeAcademicYear ? schoolIdentity.activeAcademicYear.replace('/', ' / ') : '2026 / 2027'}</td>
          </tr>
          <tr>
            <td class="label">Kelas Asal</td>
            <td class="value">: Kelas ${student.class}</td>
            <td class="label font-bold">Total Catatan</td>
            <td class="value">: <strong>${logs.length} Entri</strong></td>
          </tr>
        </table>

        <table class="data-table" style="width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1; margin-top: 15px;">
          <thead>
            <tr style="background-color: #f1f5f9;">
              <th style="border: 1px solid #cbd5e1; padding: 10px; font-size: 11px; width: 5%; text-align: center;">No</th>
              <th style="border: 1px solid #cbd5e1; padding: 10px; font-size: 11px; width: 15%;">Tanggal</th>
              <th style="border: 1px solid #cbd5e1; padding: 10px; font-size: 11px; width: 20%;">Kategori</th>
              <th style="border: 1px solid #cbd5e1; padding: 10px; font-size: 11px; width: 60%;">Uraian Catatan Perkembangan</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <table style="width: 100%; border: none; margin-top: 50px; page-break-inside: avoid;">
          <tr>
            <td style="width: 50%; text-align: center; vertical-align: top; font-size: 12px; border: none;">
              <p>Mengetahui,</p>
              <p>Kepala Sekolah</p>
              <div class="sig-space" style="height: 70px;"></div>
              <p class="sig-underline">${schoolPrincipal}</p>
              <p>NIP. / PegID. -</p>
            </td>
            <td style="width: 50%; text-align: center; vertical-align: top; font-size: 12px; border: none;">
              <p>Pandaan, ${new Date().toISOString().substring(0, 10)}</p>
              <p>Wali Kelas Kelas ${student.class}</p>
              <div class="sig-space" style="height: 70px;"></div>
              <p class="sig-underline">${currentTeacherName}</p>
              <p>NIP. / PegID. -</p>
            </td>
          </tr>
        </table>

        <script>
          window.print();
          setTimeout(function() { window.close(); }, 5000);
        </script>
      </body>
    </html>
  `);
  printWin.document.close();
}

function printStudentCombinedRecap(
  student: any,
  devLogs: StudentDevelopmentLog[],
  infractionLogs: StudentInfractionLog[],
  counselingLogs: StudentCounselingLog[],
  schoolIdentity?: SchoolIdentity,
  currentTeacherName?: string
) {
  const printWin = window.open("", "_blank");
  if (!printWin) return;
  const schoolName = schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN";
  const schoolSubheading = schoolIdentity?.subheading || "KABUPATEN PASURUAN";
  const schoolPhone = schoolIdentity?.phone || "-";
  const schoolAddress = schoolIdentity?.address || "";
  const schoolPrincipal = schoolIdentity?.principal || "H. Ahmad Fuad, S.Pd, M.PdI";

  // Build rows for each journal section
  const devRowsHtml = devLogs.length === 0 
    ? `<tr><td colspan="4" style="border: 1px solid #cbd5e1; padding: 10px; font-size: 11px; text-align: center; color: #64748b; font-style: italic;">Tidak ada catatan perkembangan siswa</td></tr>`
    : devLogs.map((log, index) => `
      <tr>
        <td style="border: 1px solid #cbd5e1; padding: 8px; text-align: center; font-size: 11px; font-family: monospace;">${index + 1}</td>
        <td style="border: 1px solid #cbd5e1; padding: 8px; font-size: 11px; font-weight: bold; white-space: nowrap;">${log.date}</td>
        <td style="border: 1px solid #cbd5e1; padding: 8px; font-size: 11px; font-weight: bold; text-transform: uppercase;">${log.category}</td>
        <td style="border: 1px solid #cbd5e1; padding: 8px; font-size: 11px; line-height: 1.4;">${log.notes}</td>
      </tr>
    `).join("");

  const infRowsHtml = infractionLogs.length === 0
    ? `<tr><td colspan="6" style="border: 1px solid #cbd5e1; padding: 10px; font-size: 11px; text-align: center; color: #64748b; font-style: italic;">Tidak ada catatan pelanggaran</td></tr>`
    : infractionLogs.map((log, index) => `
      <tr>
        <td style="border: 1px solid #cbd5e1; padding: 8px; text-align: center; font-size: 11px; font-family: monospace;">${index + 1}</td>
        <td style="border: 1px solid #cbd5e1; padding: 8px; font-size: 11px; font-weight: bold; white-space: nowrap;">${log.date} ${log.time}</td>
        <td style="border: 1px solid #cbd5e1; padding: 8px; font-size: 11px;">${log.location}</td>
        <td style="border: 1px solid #cbd5e1; padding: 8px; font-size: 11px; font-weight: 550;">${log.infractionType}</td>
        <td style="border: 1px solid #cbd5e1; padding: 8px; font-size: 11px; font-style: italic;">${log.actionTaken}</td>
        <td style="border: 1px solid #cbd5e1; padding: 8px; font-size: 11px; text-align: center; font-weight: bold;">${log.resolutionStatus}</td>
      </tr>
    `).join("");

  const counRowsHtml = counselingLogs.length === 0
    ? `<tr><td colspan="5" style="border: 1px solid #cbd5e1; padding: 10px; font-size: 11px; text-align: center; color: #64748b; font-style: italic;">Tidak ada catatan bimbingan & konseling</td></tr>`
    : counselingLogs.map((log, index) => `
      <tr>
        <td style="border: 1px solid #cbd5e1; padding: 8px; text-align: center; font-size: 11px; font-family: monospace;">${index + 1}</td>
        <td style="border: 1px solid #cbd5e1; padding: 8px; font-size: 11px; font-weight: bold; white-space: nowrap;">${log.date}</td>
        <td style="border: 1px solid #cbd5e1; padding: 8px; font-size: 11px; font-weight: 550;">${log.topic}</td>
        <td style="border: 1px solid #cbd5e1; padding: 8px; font-size: 11px;">${log.actionPlan}</td>
        <td style="border: 1px solid #cbd5e1; padding: 8px; font-size: 11px; font-style: italic;">${log.result}</td>
      </tr>
    `).join("");

  printWin.document.write(`
    <html>
      <head>
        <title>REKAPITULASI JURNAL GABUNGAN SISWA - ${student.name}</title>
        <style>
          body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; padding: 30px; color: #1e293b; line-height: 1.5; }
          .header { text-align: center; border-bottom: 3px double #000; padding-bottom: 15px; margin-bottom: 25px; }
          .header h2 { margin: 0; font-size: 18px; text-transform: uppercase; letter-spacing: 0.5px; }
          .header p { margin: 4px 0 0 0; font-size: 11px; color: #475569; font-weight: normal; }
          .title { text-align: center; font-size: 13px; font-weight: bold; background-color: #f1f5f9; padding: 8px; border: 1px solid #cbd5e1; margin-bottom: 20px; text-transform: uppercase; letter-spacing: 0.5px;}
          .info-grid { width: 100%; margin-bottom: 20px; border-collapse: collapse; }
          .info-grid td { padding: 5px 8px; font-size: 11.5px; }
          .info-grid td.label { font-weight: bold; width: 15%; border-bottom: 1px solid #f1f5f9; }
          .info-grid td.value { width: 35%; border-bottom: 1px solid #f1f5f9; }
          
          .section-title { font-size: 12px; font-weight: bold; text-transform: uppercase; margin-top: 25px; margin-bottom: 8px; color: #0f172a; border-bottom: 1px solid #94a3b8; padding-bottom: 3px; }
          
          .data-table { width: 100%; border-collapse: collapse; margin-bottom: 15px; }
          .data-table th { background-color: #f8fafc; border: 1px solid #cbd5e1; padding: 8px; font-size: 10px; text-transform: uppercase; font-weight: bold; text-align: left; }
          .data-table td { font-size: 10.5px; }
          
          .sig-space { height: 60px; }
          .sig-underline { font-weight: bold; text-decoration: underline; }
          @media print {
            .section-block { page-break-inside: avoid; }
            .no-print { display: none; }
          }
        </style>
      </head>
      <body>
        ${schoolIdentity?.letterhead ? `
          <div style="width: 100%; text-align: center; margin-bottom: 25px; border-bottom: 2px solid #0f172a; padding-bottom: 6px;">
            <img src="${schoolIdentity.letterhead}" style="width: 100%; height: auto; display: block;" />
          </div>
        ` : `
          <div class="header">
            <h2>${schoolName}</h2>
            <p>${schoolSubheading} | Telp: ${schoolPhone}</p>
            <p>${schoolAddress}</p>
          </div>
        `}
        
        <div class="title">REKAPITULASI JURNAL GABUNGAN SISWA WALI KELAS</div>

        <table class="info-grid">
          <tr>
            <td class="label">Nama Lengkap</td>
            <td class="value">: <strong>${student.name}</strong></td>
            <td class="label">Wali Kelas</td>
            <td class="value">: ${currentTeacherName}</td>
          </tr>
          <tr>
            <td class="label">NIS / NISN</td>
            <td class="value">: ${student.nis} / -</td>
            <td class="label">Tahun Ajaran</td>
            <td class="value">: ${schoolIdentity?.activeAcademicYear ? schoolIdentity.activeAcademicYear.replace('/', ' / ') : '2026 / 2027'}</td>
          </tr>
          <tr>
            <td class="label">Kelas Asal</td>
            <td class="value">: Kelas ${student.class}</td>
            <td class="label font-bold">Tanggal Cetak</td>
            <td class="value">: ${new Date().toISOString().substring(0, 10)}</td>
          </tr>
        </table>

        <!-- SECTION 1: Catatan Perkembangan -->
        <div class="section-block">
          <div class="section-title">I. Jurnal Perkembangan Siswa</div>
          <table class="data-table">
            <thead>
              <tr style="background-color: #f1f5f9;">
                <th style="border: 1px solid #cbd5e1; width: 5%; text-align: center;">No</th>
                <th style="border: 1px solid #cbd5e1; width: 15%;">Tanggal</th>
                <th style="border: 1px solid #cbd5e1; width: 20%;">Kategori</th>
                <th style="border: 1px solid #cbd5e1; width: 60%;">Uraian Catatan Perkembangan</th>
              </tr>
            </thead>
            <tbody>
              ${devRowsHtml}
            </tbody>
          </table>
        </div>

        <!-- SECTION 2: Pelanggaran -->
        <div class="section-block">
          <div class="section-title">II. Jurnal Pelanggaran & Tindak Lanjut</div>
          <table class="data-table">
            <thead>
              <tr style="background-color: #f1f5f9;">
                <th style="border: 1px solid #cbd5e1; width: 5%; text-align: center;">No</th>
                <th style="border: 1px solid #cbd5e1; width: 18%;">Waktu & Tanggal</th>
                <th style="border: 1px solid #cbd5e1; width: 15%;">Lokasi</th>
                <th style="border: 1px solid #cbd5e1; width: 25%;">Pelanggaran Tata Tertib</th>
                <th style="border: 1px solid #cbd5e1; width: 25%;">Tindak Lanjut / Sanksi</th>
                <th style="border: 1px solid #cbd5e1; width: 12%; text-align: center;">Status</th>
              </tr>
            </thead>
            <tbody>
              ${infRowsHtml}
            </tbody>
          </table>
        </div>

        <!-- SECTION 3: Bimbingan & Konseling -->
        <div class="section-block">
          <div class="section-title">III. Jurnal Bimbingan & Konseling</div>
          <table class="data-table">
            <thead>
              <tr style="background-color: #f1f5f9;">
                <th style="border: 1px solid #cbd5e1; width: 5%; text-align: center;">No</th>
                <th style="border: 1px solid #cbd5e1; width: 15%;">Tanggal</th>
                <th style="border: 1px solid #cbd5e1; width: 25%;">Topik / Masalah</th>
                <th style="border: 1px solid #cbd5e1; width: 25%;">Rencana Solusi</th>
                <th style="border: 1px solid #cbd5e1; width: 30%;">Hasil Konseling & Komitmen</th>
              </tr>
            </thead>
            <tbody>
              ${counRowsHtml}
            </tbody>
          </table>
        </div>

        <table style="width: 100%; border: none; margin-top: 35px; page-break-inside: avoid;">
          <tr>
            <td style="width: 50%; text-align: center; vertical-align: top; font-size: 11.5px; border: none; padding: 0;">
              <p>Mengetahui,</p>
              <p>Kepala Sekolah</p>
              <div class="sig-space" style="height: 60px;"></div>
              <p class="sig-underline">${schoolPrincipal}</p>
              <p>NIP. / PegID. -</p>
            </td>
            <td style="width: 50%; text-align: center; vertical-align: top; font-size: 11.5px; border: none; padding: 0;">
              <p>Pandaan, ${new Date().toISOString().substring(0, 10)}</p>
              <p>Wali Kelas Kelas ${student.class}</p>
              <div class="sig-space" style="height: 60px;"></div>
              <p class="sig-underline">${currentTeacherName}</p>
              <p>NIP. / PegID. -</p>
            </td>
          </tr>
        </table>

        <script>
          window.print();
          setTimeout(function() { window.close(); }, 5000);
        </script>
      </body>
    </html>
  `);
  printWin.document.close();
}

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

const isMutationStudent = (student: Student | null | undefined) => {
  if (!student) return false;
  return !!student.mutationDate || (student.class && (student.class.toLowerCase() === 'mutasi' || student.class.toLowerCase() === 'mutasi keluar'));
};

const checkIsBillActiveInHomeroom = (bill: SppBill, studentId: string, allBills: SppBill[], allStudents: Student[] = []) => {
  const student = allStudents.find(s => s.id === studentId);
  const MONTH_MAP: Record<string, number> = {
    Januari: 0, Februari: 1, Maret: 2, April: 3, Mei: 4, Juni: 5,
    Juli: 6, Agustus: 7, September: 8, Oktober: 9, November: 10, Desember: 11,
  };

  const billMonthIdx = MONTH_MAP[bill.month] !== undefined ? MONTH_MAP[bill.month] : 0;
  const billScore = bill.year * 12 + billMonthIdx;

  if (student && isMutationStudent(student)) {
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

    if (billScore >= mutationScore && (bill.status === "unpaid" || bill.status === "pending")) {
      return false;
    }
  }

  const studentBills = allBills.filter((b) => b.studentId === studentId);
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonthIdx = now.getMonth();
  const currentScore = currentYear * 12 + currentMonthIdx;

  // 1. If it's a past month or current month, it is always active
  if (billScore <= currentScore) {
    return true;
  }

  // 2. If it is a future month, check if all bills strictly prior are paid/waived
  const priorBills = studentBills.filter((b) => {
    const bMonthIdx = MONTH_MAP[b.month] !== undefined ? MONTH_MAP[b.month] : 0;
    const bScore = b.year * 12 + bMonthIdx;
    return bScore < billScore;
  });

  return priorBills.every((b) => b.status === 'paid' || b.status === 'waived');
};

interface HomeroomPanelProps {
  currentTeacher: HomeroomTeacher;
  students: Student[];
  attendanceLogs: AttendanceLog[];
  bills: SppBill[];
  schoolIdentity?: SchoolIdentity;
  onLogout: () => void;
  onSaveBatchAttendance: (logs: { studentId: string; date: string; status: 'Hadir' | 'Sakit' | 'Izin' | 'Alpa' | 'Terlambat'; notes: string }[]) => Promise<boolean>;
  onRefresh: () => void;
  isLoading: boolean;
  onUpdateStudent?: (id: string, data: any) => Promise<boolean>;
  scannedStudentNis?: string | null;
  scannedStudentAt?: number | null;
  miscBills?: MiscBill[];
  classSchedules?: ClassSchedule[];
  subjectTeachers?: SubjectTeacher[];
  homerooms?: HomeroomTeacher[];
  transactions?: SavingsTransaction[];
  selectedAcademicYear?: string;
  onSelectAcademicYear?: (year: string) => void;
}

export default function HomeroomPanel({
  currentTeacher,
  students,
  attendanceLogs,
  bills,
  schoolIdentity,
  onLogout,
  onSaveBatchAttendance,
  onRefresh,
  isLoading,
  onUpdateStudent,
  scannedStudentNis,
  scannedStudentAt,
  miscBills = [],
  classSchedules = [],
  subjectTeachers = [],
  homerooms = [],
  transactions = [],
  selectedAcademicYear,
  onSelectAcademicYear
}: HomeroomPanelProps) {
  const todayStr = getWIBDateStr();

  const getFirstDayOfMonth = () => {
    const wibToday = getWIBDateStr();
    return `${wibToday.substring(0, 8)}01`;
  };

  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [passbookStudent, setPassbookStudent] = useState<Student | null>(null);
  const [recapModalStudent, setRecapModalStudent] = useState<Student | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'record' | 'history' | 'rekap_absensi' | 'finance' | 'profile' | 'perkembangan' | 'poin_pelanggaran' | 'pkg' | 'buku_induk' | 'kokurikuler' | 'leger_nilai' | 'jadwal' | 'ujian_online'>('record');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [merdekaAssessments, setMerdekaAssessments] = useState<any[]>([]);
  const [loadingAssessments, setLoadingAssessments] = useState<boolean>(false);
  const [selectedReportStudentId, setSelectedReportStudentId] = useState<string | null>(null);

  // Kokurikuler & Full Merdeka Assessment states for Wali Kelas
  const [kokurikulerSemester, setKokurikulerSemester] = useState<string>(() => getSemesterFromDate(getWIBDateStr()));
  const [kokurikulerYear, setKokurikulerYear] = useState<string>(selectedAcademicYear || schoolIdentity?.activeAcademicYear || '2026/2027');
  const [kokurikulerScores, setKokurikulerScores] = useState<Record<string, string>>({});
  const [isSavingKokurikuler, setIsSavingKokurikuler] = useState<boolean>(false);

  useEffect(() => {
    if (selectedAcademicYear) {
      setKokurikulerYear(selectedAcademicYear);
    }
  }, [selectedAcademicYear]);

  // Selected class for grading & rapor (defaults to homeroom class but can be changed to any class)
  const [selectedGradingClass, setSelectedGradingClass] = useState<string>(currentTeacher?.className || '');

  useEffect(() => {
    if (currentTeacher?.className) {
      setSelectedGradingClass(currentTeacher.className);
    }
  }, [currentTeacher?.className]);

  const [selectedSubjectForGrading, setSelectedSubjectForGrading] = useState<string>(() => toMasterSubjectName(currentTeacher?.subject || 'Pendidikan Pancasila'));

  useEffect(() => {
    if (currentTeacher?.subject) {
      setSelectedSubjectForGrading(toMasterSubjectName(currentTeacher.subject));
    }
  }, [currentTeacher?.subject]);

  const [gradeInputMap, setGradeInputMap] = useState<Record<string, any>>({});

  // Anti-Wipe Protection & Unsaved Manual Grade Tracking for Wali Kelas
  const dirtyStudentsRef = useRef<Set<string>>(new Set());
  const explicitlyClearedFieldsRef = useRef<Record<string, Set<string>>>({});
  const lastGradingScopeRef = useRef<string>('');
  const hasFetchedAssessmentsRef = useRef<boolean>(false);
  const [hasUnsavedGrades, setHasUnsavedGrades] = useState<boolean>(false);
  const [unsavedCount, setUnsavedCount] = useState<number>(0);
  const [isApplyingExcelImport, setIsApplyingExcelImport] = useState<boolean>(false);
  const [selectedGradeStudentIds, setSelectedGradeStudentIds] = useState<string[]>([]);
  const [isDeletingGrades, setIsDeletingGrades] = useState<boolean>(false);

  // Warn homeroom teacher before leaving if there are unsaved grades
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedGrades) {
        e.preventDefault();
        e.returnValue = 'Ada nilai siswa yang belum disimpan ke database. Yakin ingin meninggalkan halaman?';
        return e.returnValue;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedGrades]);
  const [tp1InputName, setTp1InputName] = useState<string>('');
  const [tp2InputName, setTp2InputName] = useState<string>('');
  const [tp3InputName, setTp3InputName] = useState<string>('');
  const [tp4InputName, setTp4InputName] = useState<string>('');
  const [tp1Id, setTp1Id] = useState<string>('');
  const [tp2Id, setTp2Id] = useState<string>('');
  const [tp3Id, setTp3Id] = useState<string>('');
  const [tp4Id, setTp4Id] = useState<string>('');
  const [homeroomPenilaianSubTab, setHomeroomPenilaianSubTab] = useState<'input_nilai' | 'bank_tp'>('input_nilai');
  const [tpFilledBy, setTpFilledBy] = useState<string>('');
  const [tpFilledAt, setTpFilledAt] = useState<string>('');
  const [tpEditedBy, setTpEditedBy] = useState<string>('');
  const [tpEditedAt, setTpEditedAt] = useState<string>('');
  const [tpEditedByRole, setTpEditedByRole] = useState<string>('');
  const [isSavingTp, setIsSavingTp] = useState<boolean>(false);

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
  };

  const gradingGradeLevel = useMemo(() => {
    const targetClass = selectedGradingClass || currentTeacher?.className || '';
    const m = String(targetClass).match(/\d+/);
    return m ? m[0] : '7';
  }, [selectedGradingClass, currentTeacher?.className]);

  // Sync TP from curriculum level for the selected subject and grade
  const fetchHomeroomTpDescriptions = async () => {
    try {
      const res = await fetch('/api/tp-descriptions');
      if (res.ok) {
        const data = await res.json();
        if (data && data.descriptions) {
          const targetClass = selectedGradingClass || currentTeacher?.className || '';
          const m = String(targetClass).match(/\d+/);
          const gradeLevel = m ? m[0] : '7';
          const subKey = (selectedSubjectForGrading || '').trim().toLowerCase();
          const levelKey = `tingkat_${gradeLevel}_${subKey}`;
          const classKey = (targetClass || '').trim().toLowerCase();
          const semKey = (kokurikulerSemester || 'ganjil').trim().toLowerCase();
          const yearKey = (kokurikulerYear || '2026/2027').trim().toLowerCase();
          const fullKey = `${classKey}_${subKey}_${semKey}_${yearKey}`;

          const saved = data.descriptions[levelKey] || data.descriptions[fullKey] || data.descriptions[subKey];
          if (saved && (saved.tp1Name || saved.tp2Name || saved.tp3Name || saved.tp4Name)) {
            setTp1InputName(saved.tp1Name || '');
            setTp2InputName(saved.tp2Name || '');
            setTp3InputName(saved.tp3Name || '');
            setTp4InputName(saved.tp4Name || '');
            setTpFilledBy(saved.filledBy || '');
            setTpFilledAt(saved.filledAt || '');
            setTpEditedBy(saved.editedBy || '');
            setTpEditedAt(saved.editedAt || '');
            setTpEditedByRole(saved.editedByRole || '');
          }

          const matchedAss = merdekaAssessments.find(a => 
            (a.className === targetClass || (a.className && a.className.startsWith(gradeLevel))) &&
            isSameSubject(a.subject, selectedSubjectForGrading) &&
            (a.tp1Id || a.tp2Id || a.tp3Id || a.tp4Id)
          );
          if (matchedAss) {
            if (matchedAss.tp1Id) setTp1Id(matchedAss.tp1Id);
            if (matchedAss.tp2Id) setTp2Id(matchedAss.tp2Id);
            if (matchedAss.tp3Id) setTp3Id(matchedAss.tp3Id);
            if (matchedAss.tp4Id) setTp4Id(matchedAss.tp4Id);
          }
        }
      }
    } catch (e) {
      console.warn("Gagal memuat deskripsi TP di wali kelas:", e);
    }
  };

  useEffect(() => {
    fetchHomeroomTpDescriptions();
  }, [selectedSubjectForGrading, selectedGradingClass, currentTeacher?.className, kokurikulerSemester, kokurikulerYear]);

  const handleSaveHomeroomTp = async () => {
    if (!selectedSubjectForGrading) return;
    setIsSavingTp(true);
    const targetClass = selectedGradingClass || currentTeacher?.className || '';
    const m = String(targetClass).match(/\d+/);
    const gradeLevel = m ? m[0] : '7';
    const teacherName = currentTeacher?.name || 'Wali Kelas';
    try {
      const res = await fetch('/api/tp-descriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: selectedSubjectForGrading,
          className: targetClass,
          gradeLevel,
          semester: kokurikulerSemester,
          academicYear: kokurikulerYear,
          tp1Name: tp1InputName,
          tp2Name: tp2InputName,
          tp3Name: tp3InputName,
          tp4Name: tp4InputName,
          isLocked: false,
          filledBy: tpFilledBy || teacherName,
          filledByRole: `Wali Kelas ${targetClass}`,
          editedBy: teacherName,
          editedByRole: `Wali Kelas ${targetClass}`
        })
      });
      if (res.ok) {
        const nowIso = new Date().toISOString();
        if (!tpFilledBy) setTpFilledBy(teacherName);
        if (!tpFilledAt) setTpFilledAt(nowIso);
        setTpEditedBy(teacherName);
        setTpEditedAt(nowIso);
        setTpEditedByRole(`Wali Kelas ${targetClass}`);
        setNotifMsg({
          type: 'success',
          text: `Judul TP mapel ${selectedSubjectForGrading} berhasil disimpan untuk tingkat ${gradeLevel}!`
        });
        fetchHomeroomTpDescriptions();
      }
    } catch (err: any) {
      alert('Gagal menyimpan TP: ' + err.message);
    } finally {
      setIsSavingTp(false);
    }
  };

  const handleAutoFillAllTpsFromJournals = () => {
    const norm = (s?: string) => (s || '').toLowerCase().trim();
    const targetClass = selectedGradingClass || currentTeacher?.className || '';
    const sourceJournals = allTeachingJournalsList.length > 0 ? allTeachingJournalsList : teachingJournalsList;

    let relevant = sourceJournals.filter((j: any) => {
      const matchSubj = selectedSubjectForGrading ? norm(j.subject) === norm(selectedSubjectForGrading) : true;
      const matchClass = targetClass ? norm(j.className) === norm(targetClass) : true;
      return matchSubj && matchClass;
    });

    if (relevant.length === 0) {
      relevant = sourceJournals.filter((j: any) => {
        return selectedSubjectForGrading ? norm(j.subject) === norm(selectedSubjectForGrading) : true;
      });
    }

    // Sort chronological (oldest to newest meeting)
    const sorted = [...relevant].sort((a: any, b: any) => {
      const dateDiff = new Date(a.date).getTime() - new Date(b.date).getTime();
      if (dateDiff !== 0) return dateDiff;
      return (Number(a.pertemuanKe) || 0) - (Number(b.pertemuanKe) || 0);
    });

    if (sorted.length === 0) {
      setNotifMsg({
        type: 'error',
        text: `Belum ada Jurnal Pembelajaran yang diisi untuk Mapel ${selectedSubjectForGrading}. Silakan gunakan pilihan dropdown per TP atau ketik secara manual.`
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

    setNotifMsg({
      type: 'success',
      text: `🎉 Berhasil mengambil ${filledCount} Judul TP otomatis dari Jurnal Pembelajaran ${selectedSubjectForGrading}!`
    });
  };

  const [showExcelModal, setShowExcelModal] = useState<boolean>(false);
  const [excelPasteContent, setExcelPasteContent] = useState<string>('');
  const [excelParseError, setExcelParseError] = useState<string | null>(null);
  const [excelParsedPreview, setExcelParsedPreview] = useState<any[]>([]);
  const [isSavingFullGrades, setIsSavingFullGrades] = useState<boolean>(false);
  const [isProcessingExcelFile, setIsProcessingExcelFile] = useState<boolean>(false);

  useEffect(() => {
    if (schoolIdentity?.activeAcademicYear) {
      setKokurikulerYear(schoolIdentity.activeAcademicYear);
    }
  }, [schoolIdentity?.activeAcademicYear]);



  // Filter students who are in this homeroom teacher's class
  const classStudents = useMemo(() => {
    if (!currentTeacher?.className) return [];
    const targetClass = currentTeacher.className.trim().toLowerCase();
    const targetClean = targetClass.replace(/[^a-zA-Z0-9]/g, '');
    return (students || [])
      .filter((s) => {
        if (!s || isMutationStudent(s) || !s.class) return false;
        const sClass = s.class.trim().toLowerCase();
        const sClean = sClass.replace(/[^a-zA-Z0-9]/g, '');
        return sClass === targetClass || (targetClean.length > 0 && sClean === targetClean);
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [students, currentTeacher?.className]);

  // Filter students for grading & rapor based on selectedGradingClass
  const gradingStudents = useMemo(() => {
    const target = (selectedGradingClass || currentTeacher?.className || "").trim().toLowerCase();
    const targetClean = target.replace(/[^a-zA-Z0-9]/g, '');
    return (students || [])
      .filter((s) => {
        if (!s || isMutationStudent(s) || !s.class) return false;
        const sClass = s.class.trim().toLowerCase();
        const sClean = sClass.replace(/[^a-zA-Z0-9]/g, '');
        return sClass === target || (targetClean.length > 0 && sClean === targetClean);
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [students, selectedGradingClass, currentTeacher?.className]);

  useEffect(() => {
    if (scannedStudentNis) {
      const match = classStudents.find(s => s.nis?.toLowerCase() === scannedStudentNis.toLowerCase() || s.id === scannedStudentNis);
      if (match) {
        setSelectedReportStudentId(match.id);
        setActiveSubTab('profile');
      }
    }
  }, [scannedStudentNis, scannedStudentAt, classStudents]);
  const [selectedReportSemester, setSelectedReportSemester] = useState<string>(() => getSemesterFromDate(getWIBDateStr()));
  const [selectedReportYear, setSelectedReportYear] = useState<string>(schoolIdentity?.activeAcademicYear || '2025/2026');

  useEffect(() => {
    if (schoolIdentity?.activeAcademicYear) {
      setSelectedReportYear(schoolIdentity.activeAcademicYear);
    }
  }, [schoolIdentity?.activeAcademicYear]);
  const [waliKelasNotes, setWaliKelasNotes] = useState<Record<string, string>>({
    "default": "Pertahankan prestasi belajarmu, tingkatkan disiplin dan rajin beribadah."
  });
  const [rekapStartDate, setRekapStartDate] = useState(getFirstDayOfMonth());
  const [rekapEndDate, setRekapEndDate] = useState(todayStr);
  const [rekapStatusFilter, setRekapStatusFilter] = useState<'all' | 'Hadir' | 'Sakit' | 'Izin' | 'Alpa' | 'Terlambat'>('all');
  const [rekapSortBy, setRekapSortBy] = useState<'name' | 'hadir' | 'terlambat' | 'sakit' | 'izin' | 'alpa' | 'total' | 'rate'>('name');
  const [rekapSortOrder, setRekapSortOrder] = useState<'asc' | 'desc'>('asc');
  const [financeSearch, setFinanceSearch] = useState('');
  const [copiedStudentId, setCopiedStudentId] = useState<string | null>(null);

  // Excel export functions for homeroom class payments
  const handleExportSppExcel = () => {
    const rekapSppYearFilter = schoolIdentity?.activeAcademicYear || "all";
    
    const getAcademicYearOfBill = (bill: SppBill) => {
      const startYear = [
        "Juli",
        "Agustus",
        "September",
        "Oktober",
        "November",
        "Desember",
      ].includes(bill.month)
        ? bill.year
        : bill.year - 1;
      return `${startYear}/${startYear + 1}`;
    };

    const summaryMatrix = classStudents.map((student) => {
      const sBills = bills.filter(
        (b) =>
          b.studentId === student.id &&
          (rekapSppYearFilter === "all" ||
            getAcademicYearOfBill(b) === rekapSppYearFilter),
      );
      const paid = sBills.filter((b) => b.status === "paid");
      const unpaid = sBills.filter((b) => (b.status === "unpaid" || b.status === "pending") && (!isMutationStudent(student) || checkIsBillActiveInHomeroom(b, student.id, bills)));
      const totalPaidNominal = paid.reduce((sum, b) => sum + b.amount, 0);
      const totalUnpaidNominal = unpaid.reduce((sum, b) => sum + b.amount, 0);
      const pct = sBills.length > 0 ? Math.round((paid.length / sBills.length) * 100) : 0;
      return {
        student,
        totalBillsCount: sBills.length,
        paidCount: paid.length,
        unpaidCount: unpaid.length,
        totalPaidNominal,
        totalUnpaidNominal,
        pct,
      };
    });

    const globalTotalPaid = summaryMatrix.reduce((acc, current) => acc + current.totalPaidNominal, 0);
    const globalTotalUnpaid = summaryMatrix.reduce((acc, current) => acc + current.totalUnpaidNominal, 0);

    exportSppRecapToExcel({
      rekapSppGradeFilter: currentTeacher.className.substring(0, 1) || "all",
      rekapSppClassFilter: currentTeacher.className,
      rekapSppYearFilter,
      summaryMatrix,
      globalTotalPaid,
      globalTotalUnpaid,
    });
  };

  const handleExportMiscExcel = () => {
    const rekapMiscGradeFilter = currentTeacher.className.substring(0, 1) || "all";
    const rekapMiscClassFilter = currentTeacher.className;

    const studentIdsSet = new Set(classStudents.map(s => s.id));
    const activeMiscBills = (miscBills || []).filter(b => studentIdsSet.has(b.studentId));

    const totalMiscTarget = activeMiscBills.reduce((sum, b) => sum + (b.amount || 0), 0);
    const totalMiscPaid = activeMiscBills.reduce((sum, b) => sum + getMiscBillPaidAmount(b), 0);
    const totalMiscUnpaid = activeMiscBills.reduce((sum, b) => sum + getMiscBillRemainingAmount(b), 0);

    const groupedMiscMap: { [title: string]: { targetCount: number, paidCount: number, targetNominal: number, paidNominal: number } } = {};
    activeMiscBills.forEach((bill) => {
      const title = bill.title;
      if (!groupedMiscMap[title]) {
        groupedMiscMap[title] = {
          targetCount: 0,
          paidCount: 0,
          targetNominal: 0,
          paidNominal: 0
        };
      }
      groupedMiscMap[title].targetCount += 1;
      groupedMiscMap[title].targetNominal += (bill.amount || 0);
      const paidAmt = getMiscBillPaidAmount(bill);
      groupedMiscMap[title].paidNominal += paidAmt;
      if (bill.status === "paid" || getMiscBillRemainingAmount(bill) === 0) {
        groupedMiscMap[title].paidCount += 1;
      }
    });

    const groupedMiscList = Object.entries(groupedMiscMap).map(([title, stats]) => ({
      title,
      ...stats,
      pct: stats.targetNominal > 0 ? Math.round((stats.paidNominal / stats.targetNominal) * 100) : 0
    })).sort((a, b) => a.title.localeCompare(b.title));

    const studentMiscDetails = classStudents.map(student => {
      const sBills = activeMiscBills.filter(b => b.studentId === student.id);
      const totalBilled = sBills.reduce((sum, b) => sum + (b.amount || 0), 0);
      const totalPaid = sBills.reduce((sum, b) => sum + getMiscBillPaidAmount(b), 0);
      const totalUnpaid = sBills.reduce((sum, b) => sum + getMiscBillRemainingAmount(b), 0);
      return {
        student,
        bills: sBills,
        totalBilled,
        totalPaid,
        totalUnpaid
      };
    }).filter(item => item.bills.length > 0).sort((a, b) => a.student.name.localeCompare(b.student.name));

    exportMiscRecapToExcel({
      rekapMiscGradeFilter,
      rekapMiscClassFilter,
      totalMiscTarget,
      totalMiscPaid,
      totalMiscUnpaid,
      groupedMiscList,
      studentMiscDetails,
    });
  };

  const handleExportSavingsExcel = () => {
    const rekapTabunganGradeFilter = currentTeacher.className.substring(0, 1) || "all";
    const rekapTabunganClassFilter = currentTeacher.className;

    const orderedStudentsBySavings = [...classStudents].sort((a, b) => {
      const classCompare = (a.class || "").localeCompare(b.class || "", undefined, { numeric: true, sensitivity: "base" });
      if (classCompare !== 0) return classCompare;
      return (a.name || "").localeCompare(b.name || "", "id", { sensitivity: "base" });
    });
    const totalGlobalSavings = orderedStudentsBySavings.reduce((sum, s) => sum + (s.savingsBalance || 0), 0);
    const countActiveAccounts = orderedStudentsBySavings.filter(s => (s.savingsBalance || 0) > 0).length;
    const filteredTabunganStudentsLength = orderedStudentsBySavings.length;

    exportSavingsRecapToExcel({
      rekapTabunganGradeFilter,
      rekapTabunganClassFilter,
      orderedStudentsBySavings,
      totalGlobalSavings,
      countActiveAccounts,
      filteredTabunganStudentsLength,
      transactions,
      includeMutations: true,
      schoolName: schoolIdentity?.name || "SMP MAARIF NU PANDAAN",
    });
  };

  const handlePrintClassFinancePdf = () => {
    printClassFinancialRecapPdf({
      className: currentTeacher.className,
      teacherName: currentTeacher.name,
      students: classStudents,
      bills,
      miscBills,
      schoolIdentity,
    });
  };

  // Active workspace for Homeroom Journals
  const [selectedJournalTab, setSelectedJournalTab] = useState<'menu' | 'development' | 'infraction' | 'counseling' | 'announcement' | 'meeting'>('menu');

  // Student Development Logs states
  const [devLogsList, setDevLogsList] = useState<StudentDevelopmentLog[]>([]);
  const [loadingDevLogs, setLoadingDevLogs] = useState(false);
  const [selectedLogStudentId, setSelectedLogStudentId] = useState('');
  const [logDate, setLogDate] = useState(todayStr);
  const [logCategory, setLogCategory] = useState<'Akademik' | 'Sikap' | 'Prestasi' | 'Minat' | 'Catatan Khusus'>('Akademik');
  const [logNotes, setLogNotes] = useState('');
  const [savingLog, setSavingLog] = useState(false);
  const [devLogSearch, setDevLogSearch] = useState('');
  const [devLogFilterCategory, setDevLogFilterCategory] = useState<string>('All');

  // Print Per Siswa States
  const [showPrintPerStudentPanel, setShowPrintPerStudentPanel] = useState(false);
  const [printTargetStudentId, setPrintTargetStudentId] = useState('');

  // Jurnal Pelanggaran states
  const [infractionList, setInfractionList] = useState<StudentInfractionLog[]>([]);
  const [grade7PointsEffectiveDate, setGrade7PointsEffectiveDate] = useState<string>('');
  const [poinPelanggaranSubTab, setPoinPelanggaranSubTab] = useState<'tabel_poin' | 'tabel_komulatif'>('tabel_poin');
  const [loadingInfractions, setLoadingInfractions] = useState(false);
  const [selectedInfStudentId, setSelectedInfStudentId] = useState('');
  const [infDate, setInfDate] = useState(todayStr);
  const [infTime, setInfTime] = useState('07:15');
  const [infLocation, setInfLocation] = useState('');
  const [infType, setInfType] = useState('');
  const [infAction, setInfAction] = useState('');
  const [infResolution, setInfResolution] = useState<'Belum Selesai' | 'Dalam Proses' | 'Selesai'>('Selesai');
  const [savingInfraction, setSavingInfraction] = useState(false);
  const [infSearch, setInfSearch] = useState('');
  const [infFilterStatus, setInfFilterStatus] = useState<string>('All');

  // Master Infraction Rules CRUD States
  const [infractionRules, setInfractionRules] = useState<any[]>([]);
  const [loadingRules, setLoadingRules] = useState(false);
  const [ruleNameInput, setRuleNameInput] = useState('');
  const [rulePointsInput, setRulePointsInput] = useState<number>(5);
  const [ruleCategoryInput, setRuleCategoryInput] = useState('Ringan');
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [showRuleCrudPanel, setShowRuleCrudPanel] = useState(false);
  const [selectedRuleId, setSelectedRuleId] = useState('');
  const [infPoints, setInfPoints] = useState<number>(5);

  // Jurnal Bimbingan & Konseling states
  const [counselingList, setCounselingList] = useState<StudentCounselingLog[]>([]);
  const [loadingCounseling, setLoadingCounseling] = useState(false);
  const [selectedCounStudentId, setSelectedCounStudentId] = useState('');
  const [counStudentSearch, setCounStudentSearch] = useState('');
  const [counDate, setCounDate] = useState(todayStr);
  const [counTopic, setCounTopic] = useState('');
  const [counActionPlan, setCounActionPlan] = useState('');
  const [counResult, setCounResult] = useState('');
  const [savingCounseling, setSavingCounseling] = useState(false);
  const [counSearch, setCounSearch] = useState('');

  // Jurnal Informasi & Pengumuman Kelas states
  const [announcementsList, setAnnouncementsList] = useState<ClassAnnouncement[]>([]);
  const [loadingAnnouncements, setLoadingAnnouncements] = useState(false);
  const [annTitle, setAnnTitle] = useState('');
  const [annContent, setAnnContent] = useState('');
  const [annDate, setAnnDate] = useState(todayStr);
  const [annTarget, setAnnTarget] = useState('Semua');
  const [annConfirmation, setAnnConfirmation] = useState<'Belum Dibaca' | 'Sebagian Terbaca' | 'Telah Dikonfirmasi'>('Belum Dibaca');
  const [savingAnnouncement, setSavingAnnouncement] = useState(false);
  const [annSearch, setAnnSearch] = useState('');

  // Jurnal Rapat / Koordinasi states
  const [meetingsList, setMeetingsList] = useState<ClassMeetingLog[]>([]);
  const [loadingMeetings, setLoadingMeetings] = useState(false);
  const [meetType, setMeetType] = useState('Rapat Orang Tua');
  const [meetDate, setMeetDate] = useState(todayStr);
  const [meetAttendees, setMeetAttendees] = useState('');
  const [meetAgenda, setMeetAgenda] = useState('');
  const [meetFollowUp, setMeetFollowUp] = useState('');
  const [savingMeeting, setSavingMeeting] = useState(false);
  const [meetSearch, setMeetSearch] = useState('');

  // Homeroom Password change states
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  // Principal Work Programs state
  const [workPrograms, setWorkPrograms] = useState<any[]>([]);
  const [loadingWorkPrograms, setLoadingWorkPrograms] = useState(false);
  const [evaluations, setEvaluations] = useState<any[]>([]);
  const [loadingEvaluations, setLoadingEvaluations] = useState(false);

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

  // Teaching Journals state and printing systems (hydrated at 0ms from instant cache)
  const [allTeachingJournalsList, setAllTeachingJournalsList] = useState<any[]>(() => {
    const snap = getInstantBootSnapshot();
    return Array.isArray(snap.recentJournals) ? snap.recentJournals : [];
  });
  const [teachingJournalsList, setTeachingJournalsList] = useState<any[]>(() => {
    const snap = getInstantBootSnapshot();
    const list = Array.isArray(snap.recentJournals) ? snap.recentJournals : [];
    const cName = currentTeacher?.name ? currentTeacher.name.trim().toLowerCase() : '';
    const cClass = currentTeacher?.className ? currentTeacher.className.toLowerCase() : '';
    return list.filter((j: any) =>
      (j.className && j.className.toLowerCase() === cClass) ||
      j.teacherId === currentTeacher?.id ||
      (cName && j.teacherName && j.teacherName.trim().toLowerCase() === cName)
    );
  });
  const [loadingJournals, setLoadingJournals] = useState(false);

  useEffect(() => {
    let active = true;
    getIdbCollection<any[]>('teachingJournals').then(idbJournals => {
      if (!active || !Array.isArray(idbJournals) || idbJournals.length === 0) return;
      setAllTeachingJournalsList(prev => (idbJournals.length > prev.length ? idbJournals : prev));
      const cName = currentTeacher?.name ? currentTeacher.name.trim().toLowerCase() : '';
      const cClass = currentTeacher?.className ? currentTeacher.className.toLowerCase() : '';
      const filtered = idbJournals.filter((j: any) =>
        (j.className && j.className.toLowerCase() === cClass) ||
        j.teacherId === currentTeacher?.id ||
        (cName && j.teacherName && j.teacherName.trim().toLowerCase() === cName)
      );
      setTeachingJournalsList(prev => (filtered.length > prev.length ? filtered : prev));
    }).catch(() => {});
    return () => {
      active = false;
    };
  }, [currentTeacher?.id, currentTeacher?.className, currentTeacher?.name]);
  const [journalViewMode, setJournalViewMode] = useState<'presensi' | 'kbm'>('presensi');
  const [kbmJournalSubTab, setKbmJournalSubTab] = useState<'binaan' | 'kelas_lain'>('binaan');
  const [selectedJournalToPrint, setSelectedJournalToPrint] = useState<any | null>(null);
  const [compiledJournalPrint, setCompiledJournalPrint] = useState<boolean>(false);
  const [compiledJournalPrintType, setCompiledJournalPrintType] = useState<'binaan' | 'kelas_lain'>('binaan');

  // Date Range Filter states for KBM Teaching Journals
  const [kbmJournalStartDate, setKbmJournalStartDate] = useState<string>('');
  const [kbmJournalEndDate, setKbmJournalEndDate] = useState<string>('');

  // Compute separated journals for Wali Kelas (Guided class binaan vs Subject teaching in other classes)
  const binaanJournals = useMemo(() => {
    return teachingJournalsList.filter((j: any) => {
      if (!j.className || j.className.toLowerCase() !== currentTeacher.className.toLowerCase()) return false;
      let jDate = j.date ? j.date.substring(0, 10) : '';
      if (jDate.includes('/')) {
        const parts = jDate.split('/');
        if (parts.length === 3 && parts[2].length === 4) {
          jDate = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
        }
      }
      if (kbmJournalStartDate && jDate < kbmJournalStartDate) return false;
      if (kbmJournalEndDate && jDate > kbmJournalEndDate) return false;
      return true;
    });
  }, [teachingJournalsList, currentTeacher.className, kbmJournalStartDate, kbmJournalEndDate]);

  const kelasLainJournals = useMemo(() => {
    const cName = currentTeacher?.name ? currentTeacher.name.trim().toLowerCase() : '';
    return teachingJournalsList.filter((j: any) => {
      const isTeacher = (j.teacherId === currentTeacher?.id || (cName && j.teacherName && j.teacherName.trim().toLowerCase() === cName));
      const isOtherClass = j.className && j.className.toLowerCase() !== (currentTeacher?.className || '').toLowerCase();
      if (!isTeacher || !isOtherClass) return false;
      let jDate = j.date ? j.date.substring(0, 10) : '';
      if (jDate.includes('/')) {
        const parts = jDate.split('/');
        if (parts.length === 3 && parts[2].length === 4) {
          jDate = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
        }
      }
      if (kbmJournalStartDate && jDate < kbmJournalStartDate) return false;
      if (kbmJournalEndDate && jDate > kbmJournalEndDate) return false;
      return true;
    });
  }, [teachingJournalsList, currentTeacher?.id, currentTeacher?.name, currentTeacher?.className, kbmJournalStartDate, kbmJournalEndDate]);

  // Create Journal For Homeroom state
  const [isAddJournalOpen, setIsAddJournalOpen] = useState(false);
  const [journalSubject, setJournalSubject] = useState('Bimbingan Wali Kelas');
  const [journalDate, setJournalDate] = useState(() => getWIBDateStr());
  const [journalTopic, setJournalTopic] = useState('');
  const [journalFase, setJournalFase] = useState('D');
  const [journalSemester, setJournalSemester] = useState(() => getSemesterFromDate(getWIBDateStr()));
  const [journalPertemuanKe, setJournalPertemuanKe] = useState('');
  const [journalJamKe, setJournalJamKe] = useState('');
  const [journalAlokasiWaktu, setJournalAlokasiWaktu] = useState('2');
  const [journalTujuanPembelajaran, setJournalTujuanPembelajaran] = useState('');
  const [journalPencapaianKktp, setJournalPencapaianKktp] = useState('Tercapai');
  const [journalNotes, setJournalNotes] = useState('');
  const [journalAttendanceMap, setJournalAttendanceMap] = useState<Record<string, { status: 'Hadir' | 'Terlambat' | 'Sakit' | 'Izin' | 'Alpa'; notes: string }>>({});
  const [savingJournal, setSavingJournal] = useState(false);
  const [journalSearchQuery, setJournalSearchQuery] = useState('');
  const [journalClassName, setJournalClassName] = useState<string>(currentTeacher.className);

  const [editingJournalId, setEditingJournalId] = useState<string | null>(null);
  const [isCustomSubject, setIsCustomSubject] = useState(false);

  // Get all unique classes taught in school
  const allClassNames = useMemo(() => {
    const classes = new Set<string>();
    if (currentTeacher?.className) {
      classes.add(currentTeacher.className);
    }
    students.forEach(s => {
      if (s.class) {
        classes.add(s.class);
      }
    });
    return Array.from(classes).sort();
  }, [students, currentTeacher?.className]);

  const [masterCurriculumSubjects, setMasterCurriculumSubjects] = useState<Array<{ name: string; code?: string }>>([]);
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

  // Modul Penilaian Wali Kelas: Hanya tampilkan mapel yang diampu dan kelas yang diajar saja (sesuai jadwal pelajaran / monitoring jam mengajar)
  const homeroomGradingSubjects = useMemo(() => {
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
    // Selalu sertakan pilihan mapel Kokurikuler agar Wali Kelas dapat menginput nilai Kokurikuler pada kelas binaan
    addSubject('Kokurikuler');
    const arr = Array.from(set);
    if (arr.length > 0) return arr.sort((a, b) => a.localeCompare(b));
    return currentTeacher?.subject ? [toMasterSubjectName(currentTeacher.subject, masterCurriculumSubjects), 'Kokurikuler'] : ['Pendidikan Pancasila', 'Kokurikuler'];
  }, [teacherSchedules, currentTeacher, masterCurriculumSubjects]);

  const homeroomGradingClasses = useMemo(() => {
    const set = new Set<string>();
    // 1. Selalu sertakan kelas binaan wali kelas
    if (currentTeacher?.className && currentTeacher.className.trim()) {
      set.add(currentTeacher.className.trim());
    }
    // 2. Kelas yang diajar sesuai jadwal pelajaran / monitoring jam mengajar
    teacherSchedules.forEach(s => {
      if (s.className && s.className.trim()) {
        set.add(s.className.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  }, [currentTeacher?.className, teacherSchedules]);

  // Aturan pengisian Nilai Kokurikuler:
  // HANYA AKTIF jika Wali Kelas memilih dropdown mapel "Kokurikuler" DAN kelas yang dipilih adalah kelas binaannya sendiri.
  const isGradingOwnHomeroomClass = useMemo(() => {
    const targetCls = selectedGradingClass || currentTeacher?.className || '';
    return Boolean(currentTeacher?.className && isSameClass(targetCls, currentTeacher.className));
  }, [selectedGradingClass, currentTeacher?.className]);

  const isKokurikulerSubjectSelected = useMemo(() => {
    const norm = (selectedSubjectForGrading || '').trim().toLowerCase();
    return norm === 'kokurikuler' || norm.includes('kokurikuler');
  }, [selectedSubjectForGrading]);

  const canEditKokurikuler = isGradingOwnHomeroomClass && isKokurikulerSubjectSelected;

  // Otomatis sinkronisasi pilihan mapel & kelas penilaian wali kelas jika di luar daftar
  useEffect(() => {
    if (homeroomGradingSubjects.length > 0 && !homeroomGradingSubjects.some(s => isSameSubject(s, selectedSubjectForGrading))) {
      setSelectedSubjectForGrading(homeroomGradingSubjects[0]);
    }
  }, [homeroomGradingSubjects, selectedSubjectForGrading]);

  useEffect(() => {
    if (homeroomGradingClasses.length > 0 && (!selectedGradingClass || !homeroomGradingClasses.includes(selectedGradingClass))) {
      setSelectedGradingClass(currentTeacher?.className || homeroomGradingClasses[0]);
    }
  }, [homeroomGradingClasses, selectedGradingClass, currentTeacher?.className]);

  const [journalModalMode, setJournalModalMode] = useState<'binaan' | 'kelas_lain'>('binaan');

  // Schedules filtered by modal mode (Kelas Binaan vs Kelas Lain)
  const activeSchedules = useMemo(() => {
    if (journalModalMode === 'binaan') {
      return teacherSchedules.filter(s => s.className?.trim().toLowerCase() === currentTeacher?.className?.trim().toLowerCase());
    } else {
      return teacherSchedules.filter(s => s.className?.trim().toLowerCase() !== currentTeacher?.className?.trim().toLowerCase());
    }
  }, [teacherSchedules, journalModalMode, currentTeacher?.className]);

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
    if (activeSchedules.length > 0 && isAddJournalOpen && !editingJournalId) {
      const dayOfWeek = getIndonesianDay(journalDate);
      const match = activeSchedules.find(s => s.day === dayOfWeek) || activeSchedules[0];
      if (match) {
        setSelectedScheduleId(match.id);
        setJournalClassName(match.className);
        setJournalSubject(match.subject || (journalModalMode === 'binaan' ? 'Bimbingan Wali Kelas' : 'Mata Pelajaran'));
        setJournalJamKe(match.jamKe || '1 - 2');
        setJournalAlokasiWaktu(match.alokasiWaktu ? match.alokasiWaktu.replace(/[^0-9]/g, '') || '2' : '2');
      }
    }
  }, [activeSchedules, journalDate, isAddJournalOpen, editingJournalId, journalModalMode]);

  // Auto calculate Pertemuan Ke based on existing teachingJournalsList count for this teacher & selected class
  useEffect(() => {
    if (journalClassName && isAddJournalOpen) {
      const prevJournals = teachingJournalsList.filter(j => 
        j.className?.trim().toUpperCase() === journalClassName.trim().toUpperCase() &&
        (j.teacherId === currentTeacher?.id || (j.teacherName && j.teacherName === currentTeacher?.name))
      );
      setJournalPertemuanKe(String(prevJournals.length + 1));
    }
  }, [journalClassName, teachingJournalsList, currentTeacher, isAddJournalOpen]);

  const handleScheduleSelect = (schedId: string) => {
    setSelectedScheduleId(schedId);
    const found = activeSchedules.find(s => s.id === schedId);
    if (found) {
      setJournalClassName(found.className);
      setJournalSubject(found.subject || (journalModalMode === 'binaan' ? 'Bimbingan Wali Kelas' : 'Mata Pelajaran'));
      setJournalJamKe(found.jamKe || '1 - 2');
      setJournalAlokasiWaktu(found.alokasiWaktu ? found.alokasiWaktu.replace(/[^0-9]/g, '') || '2' : '2');
    }
  };

  // Dynamic journalStudents list based on selected class in the modal
  const journalStudents = useMemo(() => {
    const targetClass = journalClassName || currentTeacher.className;
    return students
      .filter(
        (s) => !isMutationStudent(s) && s.class && s.class.toLowerCase() === targetClass.toLowerCase()
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [students, journalClassName, currentTeacher.className]);

  // Automatically reset the attendance map when the selected journal class changes
  useEffect(() => {
    if (isAddJournalOpen && journalStudents.length > 0 && !editingJournalId) {
      const initialMap: Record<string, { status: 'Hadir' | 'Terlambat' | 'Sakit' | 'Izin' | 'Alpa'; notes: string }> = {};
      journalStudents.forEach(st => {
        initialMap[st.id] = { status: 'Hadir', notes: '' };
      });
      setJournalAttendanceMap(initialMap);
    }
  }, [journalStudents, isAddJournalOpen, editingJournalId]);

  const handleOpenAddJournalModal = (mode: 'binaan' | 'kelas_lain' = 'binaan') => {
    setJournalModalMode(mode);
    setEditingJournalId(null);

    const relevantSchedules = mode === 'binaan'
      ? teacherSchedules.filter(s => s.className?.trim().toLowerCase() === currentTeacher?.className?.trim().toLowerCase())
      : teacherSchedules.filter(s => s.className?.trim().toLowerCase() !== currentTeacher?.className?.trim().toLowerCase());

    const targetClass = mode === 'binaan' 
      ? currentTeacher.className 
      : (relevantSchedules.length > 0 ? relevantSchedules[0].className : (allClassNames.find(c => c.toLowerCase() !== currentTeacher.className.toLowerCase()) || currentTeacher.className));

    setJournalClassName(targetClass);
    setJournalSubject(mode === 'binaan' ? 'Bimbingan Wali Kelas' : (relevantSchedules.length > 0 ? relevantSchedules[0].subject || 'Mata Pelajaran' : 'Mata Pelajaran'));
    setIsCustomSubject(false);

    const initialMap: Record<string, { status: 'Hadir' | 'Terlambat' | 'Sakit' | 'Izin' | 'Alpa'; notes: string }> = {};
    const defaultStudents = students
      .filter((s) => !isMutationStudent(s) && s.class && s.class.toLowerCase() === targetClass.toLowerCase())
      .sort((a, b) => a.name.localeCompare(b.name));
    defaultStudents.forEach(st => {
      initialMap[st.id] = { status: 'Hadir', notes: '' };
    });
    setJournalAttendanceMap(initialMap);

    const todayStr = getWIBDateStr();
    setJournalDate(todayStr);
    setJournalSemester(getSemesterFromDate(todayStr));
    setJournalFase('D');
    setJournalTopic('');
    setJournalPertemuanKe('');
    setJournalJamKe('');
    setJournalAlokasiWaktu('2');
    setJournalTujuanPembelajaran('');
    setJournalPencapaianKktp('Tercapai');
    setJournalNotes('');
    setIsAddJournalOpen(true);
  };

  const handleOpenEditJournalModal = (journal: any) => {
    setEditingJournalId(journal.id);
    setJournalClassName(journal.className || currentTeacher.className);
    setJournalSubject(journal.subject || 'Bimbingan Wali Kelas');
    
    const isPredefined = [
      'Bimbingan Wali Kelas', 
      'Matematika', 
      'IPA', 
      'IPS', 
      'Bahasa Indonesia', 
      'Bahasa Inggris', 
      'PJOK', 
      'Pendidikan Agama Islam', 
      'Seni Budaya', 
      'Informatika', 
      'Pendidikan Pancasila', 
      'Prakarya',
      'Jam Kelas/Koordinasi', 
      'Pendidikan Karakter', 
      'Literasi Mandiri'
    ].includes(journal.subject || 'Bimbingan Wali Kelas');
    setIsCustomSubject(!isPredefined);

    setJournalDate(journal.date || getWIBDateStr());
    setJournalSemester(journal.semester || getSemesterFromDate(journal.date || ''));
    setJournalFase(journal.fase || 'D');
    setJournalTopic(journal.topic || '');

    const cleanPertemuan = journal.pertemuanKe ? String(journal.pertemuanKe).replace(/\D/g, '') : '';
    const cleanJam = journal.jamKe ? String(journal.jamKe) : '';
    const cleanAlokasi = journal.alokasiWaktu ? String(journal.alokasiWaktu).replace(/\D/g, '') : '2';

    setJournalPertemuanKe(cleanPertemuan);
    setJournalJamKe(cleanJam);
    setJournalAlokasiWaktu(cleanAlokasi);

    setJournalTujuanPembelajaran(journal.tujuanPembelajaran || '');
    setJournalPencapaianKktp(journal.pencapaianKktp || 'Tercapai');
    setJournalNotes(journal.notes || '');

    // Initialize attendance map from the existing journal record
    const initialMap: Record<string, { status: 'Hadir' | 'Terlambat' | 'Sakit' | 'Izin' | 'Alpa'; notes: string }> = {};
    if (Array.isArray(journal.attendance)) {
      journal.attendance.forEach((att: any) => {
        initialMap[att.studentId] = {
          status: att.status || 'Hadir',
          notes: att.notes || ''
        };
      });
    }
    setJournalAttendanceMap(initialMap);
    setIsAddJournalOpen(true);
  };

  const handleSaveHomeroomJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!journalSubject.trim()) {
      setNotifMsg({ type: 'error', text: 'Nama Mata Pelajaran atau Bimbingan tidak boleh kosong.' });
      return;
    }
    if (!journalTopic.trim()) {
      setNotifMsg({ type: 'error', text: 'Materi KBM / Topik Pembelajaran harus diisi.' });
      return;
    }

    setSavingJournal(true);
    try {
      const attendanceList = journalStudents.map(student => {
        const record = journalAttendanceMap[student.id] || { status: 'Hadir', notes: '' };
        return {
          studentId: student.id,
          studentName: student.name,
          status: record.status,
          notes: record.notes
        };
      });

      const url = editingJournalId ? `/api/teaching-journals/${editingJournalId}` : '/api/teaching-journals';
      const method = editingJournalId ? 'PUT' : 'POST';

      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teacherId: currentTeacher.id,
          teacherName: currentTeacher.name,
          teacherType: 'homeroom',
          subject: journalSubject.trim(),
          className: journalClassName,
          date: journalDate,
          topic: journalTopic.trim(),
          notes: journalNotes.trim(),
          fase: journalFase,
          semester: journalSemester,
          alokasiWaktu: journalAlokasiWaktu,
          jamKe: journalJamKe,
          pertemuanKe: journalPertemuanKe,
          tujuanPembelajaran: journalTujuanPembelajaran,
          pencapaianKktp: journalPencapaianKktp,
          attendance: attendanceList
        })
      });

      if (response.ok) {
        setNotifMsg({ type: 'success', text: 'Jurnal KBM & Absensi Wali Kelas berhasil disimpan!' });
        setIsAddJournalOpen(false);
        fetchTeachingJournals();
        if (onRefresh) onRefresh();
      } else {
        const errData = await response.json();
        setNotifMsg({ type: 'error', text: errData.error || 'Gagal menyimpan Jurnal Pembelajaran.' });
      }
    } catch (err) {
      console.error(err);
      setNotifMsg({ type: 'error', text: 'Koneksi gagal saat menyimpan jurnal.' });
    } finally {
      setSavingJournal(false);
    }
  };

  const fetchTeachingJournals = async () => {
    if (allTeachingJournalsList.length === 0) {
      setLoadingJournals(true);
    }
    try {
      const res = await fetch('/api/teaching-journals');
      if (res.ok) {
        const rawData = await res.json();
        const dataList = Array.isArray(rawData) ? rawData : [];
        const normalized = dataList
          .filter((j: any) => {
            if (!j) return false;
            const idStr = String(j.id || '').trim();
            const topicStr = String(j.topic || '').trim().toLowerCase();
            return !idStr.startsWith('tj-absent-') && !topicStr.startsWith('tidak hadir (guru tidak mengisi jurnal kbm');
          })
          .map((j: any) => ({
            ...j,
            attendance: Array.isArray(j.attendance)
              ? j.attendance
              : (Array.isArray(j.attendanceData) ? j.attendanceData : [])
          }));
        setAllTeachingJournalsList(normalized);
        updateInstantBootSnapshot({ recentJournals: extractCompactRecentJournals(normalized) });
        setIdbCollection('teachingJournals', normalized);
        // Filter journals that belong to current homeroom teacher's class OR are taught by this teacher
        const cName = currentTeacher.name ? currentTeacher.name.trim().toLowerCase() : '';
        const filtered = normalized.filter((j: any) => 
          (j.className && j.className.toLowerCase() === currentTeacher.className.toLowerCase()) || 
          j.teacherId === currentTeacher.id ||
          (cName && j.teacherName && j.teacherName.trim().toLowerCase() === cName)
        );
        setTeachingJournalsList(filtered);
      }
    } catch (err) {
      console.error("Gagal memuat jurnal pembelajaran guru", err);
    } finally {
      setLoadingJournals(false);
    }
  };

  const fetchDevLogs = async () => {
    setLoadingDevLogs(true);
    try {
      const res = await fetch('/api/student-development-logs');
      if (res.ok) {
        const data = await res.json();
        const filtered = data.filter((log: any) => log.className.toLowerCase() === currentTeacher.className.toLowerCase());
        setDevLogsList(filtered);
      }
    } catch (err) {
      console.error("Gagal memuat catatan perkembangan siswa", err);
    } finally {
      setLoadingDevLogs(false);
    }
  };

  const handleSaveDevLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLogStudentId || !logCategory || !logNotes.trim()) {
      setNotifMsg({ type: 'error', text: 'Mohon lengkapi seluruh field input catatan perkembangan.' });
      return;
    }
    const student = classStudents.find(s => s.id === selectedLogStudentId);
    if (!student) return;

    setSavingLog(true);
    try {
      const res = await fetch('/api/student-development-logs', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({
           studentId: student.id,
           studentName: student.name,
           className: currentTeacher.className,
           date: logDate,
           category: logCategory,
           notes: logNotes
         })
       });
       if (res.ok) {
         setNotifMsg({ type: 'success', text: `🎉 Berhasil menyimpan catatan Jurnal Perkembangan untuk ${student.name}!` });
         setShowSuccessCheck(true);
         // Reset form notes
         setLogNotes('');
         // Keep student selection for rapid multi-records or reset based on user convenience
         fetchDevLogs();
       } else {
         const d = await res.json();
         setNotifMsg({ type: 'error', text: d.error || 'Gagal menyimpan catatan perkembangan.' });
       }
    } catch (err) {
      setNotifMsg({ type: 'error', text: 'Kesalahan jaringan server.' });
    } finally {
      setSavingLog(false);
    }
  };

  const handleDeleteDevLog = async (id: string) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus catatan jurnal perkembangan ini?')) return;
    try {
      const res = await fetch(`/api/student-development-logs/${id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        setNotifMsg({ type: 'success', text: 'Catatan perkembangan berhasil dihapus.' });
        fetchDevLogs();
      } else {
        setNotifMsg({ type: 'error', text: 'Gagal menghapus catatan perkembangan.' });
      }
    } catch (err) {
      setNotifMsg({ type: 'error', text: 'Gagal menghubungi server.' });
    }
  };

  // Infractions CRUD
  const sortInfractionRulesNaturalHomeroom = <T extends Record<string, any>>(rules: T[]): T[] => {
    const extractSegments = (r: Record<string, any>): number[] | null => {
      const codeStr = String(r?.code || '').trim();
      const nameStr = String(r?.name || r?.infractionType || '').trim();
      const m = codeStr.match(/^(\d+(?:\.\d+)*)/) || nameStr.match(/^(\d+(?:\.\d+)*)/);
      if (!m) return null;
      return m[1].split('.').map(n => parseInt(n, 10));
    };
    const extractBabNum = (babStr: string): number | null => {
      const m = String(babStr || '').trim().match(/(\d+)/);
      return m ? parseInt(m[1], 10) : null;
    };
    return [...(rules || [])].sort((a, b) => {
      const babNumA = extractBabNum(a?.bab);
      const babNumB = extractBabNum(b?.bab);
      if (babNumA !== null && babNumB !== null && babNumA !== babNumB) {
        return babNumA - babNumB;
      }
      const segA = extractSegments(a);
      const segB = extractSegments(b);
      if (segA && segB) {
        const len = Math.max(segA.length, segB.length);
        for (let i = 0; i < len; i++) {
          const va = segA[i] ?? -1;
          const vb = segB[i] ?? -1;
          if (va !== vb) return va - vb;
        }
      } else if (segA && !segB) {
        return -1;
      } else if (!segA && segB) {
        return 1;
      }
      const babCmp = String(a?.bab || '').localeCompare(String(b?.bab || ''), 'id', { numeric: true, sensitivity: 'base' });
      if (babCmp !== 0) return babCmp;
      const subBabCmp = String(a?.subBab || '').localeCompare(String(b?.subBab || ''), 'id', { numeric: true, sensitivity: 'base' });
      if (subBabCmp !== 0) return subBabCmp;
      const codeCmp = String(a?.code || '').localeCompare(String(b?.code || ''), 'id', { numeric: true, sensitivity: 'base' });
      if (codeCmp !== 0) return codeCmp;
      return String(a?.name || a?.infractionType || '').localeCompare(String(b?.name || b?.infractionType || ''), 'id', { numeric: true, sensitivity: 'base' });
    });
  };

  const fetchInfractionRules = async () => {
    setLoadingRules(true);
    try {
      const res = await fetch('/api/infraction-rules');
      if (res.ok) {
        const data = await res.json();
        setInfractionRules(sortInfractionRulesNaturalHomeroom(Array.isArray(data) ? data : []));
      }
    } catch (err) {
      console.error("Gagal memuat aturan pelanggaran", err);
    } finally {
      setLoadingRules(false);
    }
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleNameInput.trim() || rulePointsInput === undefined) {
      setNotifMsg({ type: 'error', text: 'Nama aturan dan poin wajib diisi.' });
      return;
    }
    try {
      const url = editingRuleId ? `/api/infraction-rules/${editingRuleId}` : '/api/infraction-rules';
      const method = editingRuleId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: ruleNameInput.trim(),
          points: Number(rulePointsInput),
          category: ruleCategoryInput
        })
      });
      if (res.ok) {
        setNotifMsg({ type: 'success', text: editingRuleId ? 'Behasil memperbarui acuan aturan!' : 'Berhasil menambahkan acuan aturan baru!' });
        setRuleNameInput('');
        setRulePointsInput(5);
        setRuleCategoryInput('Ringan');
        setEditingRuleId(null);
        fetchInfractionRules();
      } else {
        const d = await res.json();
        setNotifMsg({ type: 'error', text: d.error || 'Gagal menyimpan aturan.' });
      }
    } catch {
      setNotifMsg({ type: 'error', text: 'Kesalahan jaringan server.' });
    }
  };

  const handleDeleteRule = async (id: string) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus acuan rules pelanggaran ini?')) return;
    try {
      const res = await fetch(`/api/infraction-rules/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setNotifMsg({ type: 'success', text: 'Acuan rules berhasil dihapus.' });
        fetchInfractionRules();
      } else {
        setNotifMsg({ type: 'error', text: 'Gagal menghapus acuan.' });
      }
    } catch {
      setNotifMsg({ type: 'error', text: 'Komunikasi server gagal.' });
    }
  };

  const isGrade7ClassHomeroom = (cls?: string): boolean => {
    const clean = String(cls || '').trim();
    return /^(?:kelas\s*)?(?:7|vii)(?:$|[^0-9i])/i.test(clean);
  };

  const fetchInfractions = async () => {
    setLoadingInfractions(true);
    try {
      const [res, resSettings] = await Promise.all([
        fetch('/api/student-infraction-logs'),
        fetch('/api/bk/infraction-settings').catch(() => null)
      ]);
      let effDate = grade7PointsEffectiveDate;
      if (resSettings && resSettings.ok) {
        const cfg = await resSettings.json().catch(() => ({}));
        effDate = String(cfg?.grade7PointsEffectiveDate || '').trim().substring(0, 10);
        setGrade7PointsEffectiveDate(effDate);
      }
      if (res.ok) {
        const data = await res.json();
        const normalizeCls = (c: string) => String(c || '').trim().toLowerCase().replace(/[\s-_]+/g, '');
        const targetCls = normalizeCls(currentTeacher.className);
        const filtered = (Array.isArray(data) ? data : []).filter((log: any) => {
          const matchesClass =
            normalizeCls(log.className) === targetCls ||
            classStudents.some(
              s =>
                s.id === log.studentId ||
                (s.nis && s.nis === log.studentId) ||
                s.name.trim().toLowerCase() === String(log.studentName || '').trim().toLowerCase()
            );
          if (!matchesClass) return false;

          // Khusus Kelas 7: jika tanggal sebelum tanggal pemberlakuan poin, jangan dihitung
          const d = String(log.date || '').trim().substring(0, 10);
          const logCls = String(log.className || currentTeacher.className || '').trim();
          if (effDate && d && isGrade7ClassHomeroom(logCls) && d < effDate) {
            return false;
          }
          return true;
        });
        setInfractionList(filtered);
      }
    } catch (err) {
      console.error("Gagal memuat catatan pelanggaran", err);
    } finally {
      setLoadingInfractions(false);
    }
  };

  const handleSaveInfraction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInfStudentId || !infType.trim() || !infAction.trim()) {
      setNotifMsg({ type: 'error', text: 'Mohon lengkapi seluruh field input pelanggaran.' });
      return;
    }
    const student = classStudents.find(s => s.id === selectedInfStudentId);
    if (!student) return;

    setSavingInfraction(true);
    try {
      const res = await fetch('/api/student-infraction-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: student.id,
          studentName: student.name,
          className: currentTeacher.className,
          date: infDate,
          time: infTime,
          location: infLocation || "Lingkungan Sekolah",
          infractionType: infType,
          actionTaken: infAction,
          resolutionStatus: infResolution,
          points: Number(infPoints)
        })
      });
      if (res.ok) {
        setNotifMsg({ type: 'success', text: `🎉 Berhasil mencatat pelanggaran dengan poin ${infPoints} untuk ${student.name}!` });
        setShowSuccessCheck(true);
        setInfType('');
        setSelectedRuleId('');
        setInfPoints(5);
        setInfAction('');
        fetchInfractions();
      } else {
        const d = await res.json();
        setNotifMsg({ type: 'error', text: d.error || 'Gagal menyimpan catatan pelanggaran.' });
      }
    } catch (err) {
      setNotifMsg({ type: 'error', text: 'Kesalahan jaringan server.' });
    } finally {
      setSavingInfraction(false);
    }
  };

  const handleDeleteInfraction = async (id: string) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus catatan pelanggaran ini?')) return;
    try {
      const res = await fetch(`/api/student-infraction-logs/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setNotifMsg({ type: 'success', text: 'Catatan pelanggaran berhasil dihapus.' });
        fetchInfractions();
      } else {
        setNotifMsg({ type: 'error', text: 'Gagal menghapus catatan pelanggaran.' });
      }
    } catch (err) {
      setNotifMsg({ type: 'error', text: 'Gagal menghubungi server.' });
    }
  };

  // Counseling CRUD
  const fetchCounseling = async () => {
    setLoadingCounseling(true);
    try {
      const res = await fetch('/api/student-counseling-logs');
      if (res.ok) {
        const data = await res.json();
        const filtered = data.filter((log: any) => log.className.toLowerCase() === currentTeacher.className.toLowerCase());
        setCounselingList(filtered);
      }
    } catch (err) {
      console.error("Gagal memuat catatan bimbingan", err);
    } finally {
      setLoadingCounseling(false);
    }
  };

  const handleSaveCounseling = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCounStudentId || !counTopic.trim() || !counActionPlan.trim() || !counResult.trim()) {
      setNotifMsg({ type: 'error', text: 'Mohon lengkapi seluruh field input bimbingan/konseling.' });
      return;
    }
    const student = classStudents.find(s => s.id === selectedCounStudentId);
    if (!student) return;

    setSavingCounseling(true);
    try {
      const res = await fetch('/api/student-counseling-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: student.id,
          studentName: student.name,
          className: currentTeacher.className,
          date: counDate,
          topic: counTopic,
          actionPlan: counActionPlan,
          result: counResult
        })
      });
      if (res.ok) {
        setNotifMsg({ type: 'success', text: `🎉 Berhasil mencatat sesi bimbingan konseling untuk ${student.name}!` });
        setShowSuccessCheck(true);
        setCounTopic('');
        setCounActionPlan('');
        setCounResult('');
        fetchCounseling();
      } else {
        const d = await res.json();
        setNotifMsg({ type: 'error', text: d.error || 'Gagal menyimpan catatan bimbingan.' });
      }
    } catch (err) {
      setNotifMsg({ type: 'error', text: 'Kesalahan jaringan server.' });
    } finally {
      setSavingCounseling(false);
    }
  };

  const handleDeleteCounseling = async (id: string) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus catatan bimbingan konseling ini?')) return;
    try {
      const res = await fetch(`/api/student-counseling-logs/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setNotifMsg({ type: 'success', text: 'Catatan bimbingan berhasil dihapus.' });
        fetchCounseling();
      } else {
        setNotifMsg({ type: 'error', text: 'Gagal menghapus catatan bimbingan.' });
      }
    } catch (err) {
      setNotifMsg({ type: 'error', text: 'Gagal menghubungi server.' });
    }
  };

  // Announcements CRUD
  const fetchAnnouncements = async () => {
    setLoadingAnnouncements(true);
    try {
      const res = await fetch('/api/class-announcements');
      if (res.ok) {
        const data = await res.json();
        const filtered = data.filter((log: any) => log.className.toLowerCase() === currentTeacher.className.toLowerCase());
        setAnnouncementsList(filtered);
      }
    } catch (err) {
      console.error("Gagal memuat pengumuman kelas", err);
    } finally {
      setLoadingAnnouncements(false);
    }
  };

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annContent.trim()) {
      setNotifMsg({ type: 'error', text: 'Mohon lengkapi judul dan isi pengumuman kelas.' });
      return;
    }
    setSavingAnnouncement(true);
    try {
      const res = await fetch('/api/class-announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          className: currentTeacher.className,
          title: annTitle,
          content: annContent,
          date: annDate,
          targetRecipient: annTarget,
          confirmationStatus: 'Belum Dibaca'
        })
      });
      if (res.ok) {
        setNotifMsg({ type: 'success', text: '🎉 Berhasil memposting pengumuman kelas baru!' });
        setShowSuccessCheck(true);
        setAnnTitle('');
        setAnnContent('');
        fetchAnnouncements();
      } else {
        const d = await res.json();
        setNotifMsg({ type: 'error', text: d.error || 'Gagal menyimpan pengumuman.' });
      }
    } catch (err) {
      setNotifMsg({ type: 'error', text: 'Kesalahan jaringan server.' });
    } finally {
      setSavingAnnouncement(false);
    }
  };

  const handleToggleAnnConfirmation = async (id: string, currentStatus: string) => {
    const nextStatusMap: Record<string, string> = {
      'Belum Dibaca': 'Sebagian Terbaca',
      'Sebagian Terbaca': 'Telah Dikonfirmasi',
      'Telah Dikonfirmasi': 'Belum Dibaca'
    };
    const nextStatus = nextStatusMap[currentStatus] || 'Belum Dibaca';
    try {
      const res = await fetch(`/api/class-announcements/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmationStatus: nextStatus })
      });
      if (res.ok) {
        fetchAnnouncements();
      }
    } catch (err) {
      console.error("Gagal memperbarui status baca pengumuman", err);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus pengumuman ini?')) return;
    try {
      const res = await fetch(`/api/class-announcements/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setNotifMsg({ type: 'success', text: 'Pengumuman kelas berhasil dihapus.' });
        fetchAnnouncements();
      } else {
        setNotifMsg({ type: 'error', text: 'Gagal menghapus pengumuman.' });
      }
    } catch (err) {
      setNotifMsg({ type: 'error', text: 'Gagal menghubungi server.' });
    }
  };

  // Meetings CRUD
  const fetchMeetings = async () => {
    setLoadingMeetings(true);
    try {
      const res = await fetch('/api/class-meeting-logs');
      if (res.ok) {
        const data = await res.json();
        const filtered = data.filter((log: any) => log.className.toLowerCase() === currentTeacher.className.toLowerCase());
        setMeetingsList(filtered);
      }
    } catch (err) {
      console.error("Gagal memuat catatan rapat", err);
    } finally {
      setLoadingMeetings(false);
    }
  };

  const handleSaveMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetAttendees.trim() || !meetAgenda.trim() || !meetFollowUp.trim()) {
      setNotifMsg({ type: 'error', text: 'Mohon lengkapi seluruh field rincian rapat atau koordinasi.' });
      return;
    }
    setSavingMeeting(true);
    try {
      const res = await fetch('/api/class-meeting-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          className: currentTeacher.className,
          meetingType: meetType,
          date: meetDate,
          attendees: meetAttendees,
          agenda: meetAgenda,
          followUp: meetFollowUp
        })
      });
      if (res.ok) {
        setNotifMsg({ type: 'success', text: '🎉 Berhasil menyimpan dokumen jurnal rapat/koordinasi!' });
        setShowSuccessCheck(true);
        setMeetAttendees('');
        setMeetAgenda('');
        setMeetFollowUp('');
        fetchMeetings();
      } else {
        const d = await res.json();
        setNotifMsg({ type: 'error', text: d.error || 'Gagal menyimpan Jurnal Rapat.' });
      }
    } catch (err) {
      setNotifMsg({ type: 'error', text: 'Kesalahan jaringan server.' });
    } finally {
      setSavingMeeting(false);
    }
  };

  const handleDeleteMeeting = async (id: string) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus catatan rapat ini?')) return;
    try {
      const res = await fetch(`/api/class-meeting-logs/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setNotifMsg({ type: 'success', text: 'Dokumen jurnal rapat berhasil dihapus.' });
        fetchMeetings();
      } else {
        setNotifMsg({ type: 'error', text: 'Gagal menghapus dokumen rapat.' });
      }
    } catch (err) {
      setNotifMsg({ type: 'error', text: 'Gagal menghubungi server.' });
    }
  };

  const handlePrintPerStudent = () => {
    if (!printTargetStudentId) return;
    const student = classStudents.find(s => s.id === printTargetStudentId);
    if (!student) {
      setNotifMsg({ type: 'error', text: 'Siswa tidak ditemukan.' });
      return;
    }

    const studentLogs = devLogsList.filter(log => log.studentId === student.id)
                                  .sort((a,b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    if (studentLogs.length === 0) {
      setNotifMsg({ type: 'error', text: `Belum ada catatan jurnal perkembangan untuk ${student.name}.` });
      return;
    }

    printStudentDevelopmentRecap(student, studentLogs, schoolIdentity, currentTeacher.name);
  };

  const handlePrintCombinedPerStudent = () => {
    if (!printTargetStudentId) return;
    const student = classStudents.find(s => s.id === printTargetStudentId);
    if (!student) {
      setNotifMsg({ type: 'error', text: 'Siswa tidak ditemukan.' });
      return;
    }

    const studentDevLogs = devLogsList.filter(log => log.studentId === student.id)
                                      .sort((a,b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const studentInfractionLogs = infractionList.filter(log => log.studentId === student.id)
                                                .sort((a,b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const studentCounselingLogs = counselingList.filter(log => log.studentId === student.id)
                                                .sort((a,b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const studentAnnouncements = announcementsList.filter(log => log.className.toLowerCase() === student.class.toLowerCase())
                                                   .sort((a,b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const studentMeetings = meetingsList.filter(log => log.className.toLowerCase() === student.class.toLowerCase())
                                        .sort((a,b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    printStudentCombinedRecap(
      student,
      studentDevLogs,
      studentInfractionLogs,
      studentCounselingLogs,
      schoolIdentity,
      currentTeacher.name
    );
  };

  const fetchMerdekaAssessments = async () => {
    setLoadingAssessments(true);
    try {
      const res = await fetch('/api/merdeka-assessments');
      if (res.ok) {
        const data = await res.json();
        hasFetchedAssessmentsRef.current = true;
        setMerdekaAssessments(data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingAssessments(false);
    }
  };

  useEffect(() => {
    fetchTeachingJournals();
    fetchInfractions();
  }, [currentTeacher.className]);

  useEffect(() => {
    if (activeSubTab === 'record' || activeSubTab === 'history') {
      fetchTeachingJournals();
    }
  }, [selectedDate, attendanceLogs.length, activeSubTab]);

  useEffect(() => {
    if (activeSubTab === 'history') {
      fetchTeachingJournals();
    } else if (activeSubTab === 'perkembangan') {
      fetchDevLogs();
      fetchInfractions();
      fetchInfractionRules();
      fetchCounseling();
      fetchAnnouncements();
      fetchMeetings();
    } else if (activeSubTab === 'poin_pelanggaran') {
      fetchInfractions();
    } else if (activeSubTab === 'kokurikuler' || activeSubTab === 'leger_nilai') {
      fetchMerdekaAssessments();
    } else if (activeSubTab === 'profile') {
      fetchPrincipalWorkPrograms();
    } else if (activeSubTab === 'pkg') {
      fetchEvaluations();
    }
  }, [activeSubTab, currentTeacher.className]);

  useEffect(() => {
    if (activeSubTab === 'kokurikuler' && gradingStudents.length > 0) {
      // Jangan isi state dengan "0" sebelum data penilaian selesai dimuat dari server!
      if (!hasFetchedAssessmentsRef.current && merdekaAssessments.length === 0) {
        return;
      }

      const initialMap: Record<string, string> = {};
      const fullGradeMap: Record<string, any> = {};

      // Sinkronisasi deskripsi TP sesuai mapel yang dipilih
      const matchedSubjectAss = merdekaAssessments.find(a =>
        isSameSubject(a.subject, selectedSubjectForGrading) &&
        (a.tp1Name || a.tp2Name || a.tp3Name || a.tp4Name)
      );
      if (matchedSubjectAss) {
        if (matchedSubjectAss.tp1Name) setTp1InputName(matchedSubjectAss.tp1Name);
        if (matchedSubjectAss.tp2Name) setTp2InputName(matchedSubjectAss.tp2Name);
        if (matchedSubjectAss.tp3Name) setTp3InputName(matchedSubjectAss.tp3Name);
        if (matchedSubjectAss.tp4Name) setTp4InputName(matchedSubjectAss.tp4Name);
      }

      gradingStudents.forEach(st => {
        const match = merdekaAssessments.find(a => 
          a.studentId === st.id && 
          isSameSubject(a.subject, selectedSubjectForGrading) &&
          (a.semester || '').toLowerCase() === kokurikulerSemester.toLowerCase() && 
          (a.academicYear || '').toLowerCase() === kokurikulerYear.toLowerCase()
        );

        // General kokurikuler score (cari nilai positif dari mapel mana pun di semester & tahun ajaran ini)
        const generalMatch = merdekaAssessments.find(a =>
          a.studentId === st.id &&
          (a.semester || '').toLowerCase() === kokurikulerSemester.toLowerCase() &&
          (a.academicYear || '').toLowerCase() === kokurikulerYear.toLowerCase() &&
          a.nilaiKokurikuler !== undefined &&
          Number(a.nilaiKokurikuler) > 0
        );

        const currentKoku = generalMatch?.nilaiKokurikuler !== undefined && Number(generalMatch.nilaiKokurikuler) > 0
          ? String(generalMatch.nilaiKokurikuler) 
          : (match?.nilaiKokurikuler !== undefined && Number(match.nilaiKokurikuler) > 0 ? String(match.nilaiKokurikuler) : "");

        initialMap[st.id] = currentKoku;

        if (match) {
          const cleanTpStr = (v: any) => (v !== undefined && v !== null ? String(v) : '');
          fullGradeMap[st.id] = {
            tp1Tugas1: cleanTpStr(match.tp1Tugas1),
            tp1Tugas2: cleanTpStr(match.tp1Tugas2),
            tp1Uh: cleanTpStr(match.tp1Uh),

            tp2Tugas1: cleanTpStr(match.tp2Tugas1),
            tp2Tugas2: cleanTpStr(match.tp2Tugas2),
            tp2Uh: cleanTpStr(match.tp2Uh),

            tp3Tugas1: cleanTpStr(match.tp3Tugas1),
            tp3Tugas2: cleanTpStr(match.tp3Tugas2),
            tp3Uh: cleanTpStr(match.tp3Uh),

            tp4Tugas1: cleanTpStr(match.tp4Tugas1),
            tp4Tugas2: cleanTpStr(match.tp4Tugas2),
            tp4Uh: cleanTpStr(match.tp4Uh),

            kokurikuler: currentKoku,
            pts: match.nilaiPts !== undefined && match.nilaiPts !== null && Number(match.nilaiPts) > 0 ? String(match.nilaiPts) : '',
            pas: match.nilaiPas !== undefined && match.nilaiPas !== null && Number(match.nilaiPas) > 0 ? String(match.nilaiPas) : '',
            deskripsi: match.deskripsiCapaian || ''
          };
        } else {
          fullGradeMap[st.id] = {
            tp1Tugas1: '', tp1Tugas2: '', tp1Uh: '',
            tp2Tugas1: '', tp2Tugas2: '', tp2Uh: '',
            tp3Tugas1: '', tp3Tugas2: '', tp3Uh: '',
            tp4Tugas1: '', tp4Tugas2: '', tp4Uh: '',
            kokurikuler: currentKoku,
            pts: '', pas: '', deskripsi: ''
          };
        }
      });
      const currentScopeKey = `${currentTeacher?.id || 'wali'}_${selectedGradingClass || currentTeacher.className}_${selectedSubjectForGrading}_${kokurikulerSemester}_${kokurikulerYear}`;
      const isScopeChange = lastGradingScopeRef.current !== currentScopeKey;

      if (isScopeChange) {
        lastGradingScopeRef.current = currentScopeKey;
        explicitlyClearedFieldsRef.current = {};
        setSelectedGradeStudentIds([]);
        let restoredFromDraft = false;
        try {
          const rawDraft = localStorage.getItem(`draft_grades_homeroom_${currentScopeKey}`);
          if (rawDraft) {
            const draftObj = JSON.parse(rawDraft);
            if (draftObj && typeof draftObj === 'object') {
              gradingStudents.forEach(st => {
                if (draftObj[st.id]) {
                  const safeDraft = { ...draftObj[st.id] };
                  // Jangan pernah biarkan draft "0" menimpa nilai Kokurikuler positif dari database
                  const dbKokuNum = Number(initialMap[st.id]) || 0;
                  const draftKokuNum = Number(safeDraft.kokurikuler) || 0;
                  if (dbKokuNum > 0 && draftKokuNum <= 0) {
                    safeDraft.kokurikuler = initialMap[st.id];
                  }
                  fullGradeMap[st.id] = mergeNonEmptyGradeFields(fullGradeMap[st.id], safeDraft);
                  dirtyStudentsRef.current.add(st.id);
                  if (safeDraft.kokurikuler !== undefined && Number(safeDraft.kokurikuler) > 0) {
                    initialMap[st.id] = String(safeDraft.kokurikuler);
                  }
                }
              });
              restoredFromDraft = dirtyStudentsRef.current.size > 0;
            }
          }
        } catch (e) {
          console.warn("Gagal membaca draft lokal wali kelas:", e);
        }

        if (!restoredFromDraft) {
          dirtyStudentsRef.current.clear();
          setHasUnsavedGrades(false);
          setUnsavedCount(0);
        } else {
          setHasUnsavedGrades(true);
          setUnsavedCount(dirtyStudentsRef.current.size);
        }
        // Set bersih berdasarkan scope kelas aktif agar tidak membawa nilai "0" atau siswa kelas lain
        setKokurikulerScores(initialMap);
        setGradeInputMap(fullGradeMap);
      } else {
        // Background sync, SSE, student array update, or background polling:
        // CRITICAL: Protect dirty inputs tanpa membiarkan string kosong lama menimpa nilai DB terbaru (termasuk TP 3 & Kokurikuler)!
        setGradeInputMap(prev => {
          const merged: Record<string, any> = { ...fullGradeMap };
          Object.keys(prev).forEach(studId => {
            if (dirtyStudentsRef.current.has(studId) && prev[studId]) {
              const prevEntry = { ...prev[studId] };
              const dbKoku = Number(fullGradeMap[studId]?.kokurikuler) || 0;
              const prevKoku = Number(prevEntry.kokurikuler) || 0;
              if (dbKoku > 0 && prevKoku <= 0) {
                prevEntry.kokurikuler = fullGradeMap[studId].kokurikuler;
              }
              const combined = mergeNonEmptyGradeFields(fullGradeMap[studId] || {}, prevEntry);
              const clearedSet = explicitlyClearedFieldsRef.current[studId];
              if (clearedSet && clearedSet.size > 0) {
                clearedSet.forEach(f => { combined[f] = ''; });
              }
              merged[studId] = combined;
            }
          });
          return merged;
        });
        setKokurikulerScores(prev => {
          const next: Record<string, string> = { ...initialMap };
          Object.keys(prev).forEach(studId => {
            if (dirtyStudentsRef.current.has(studId) && Number(prev[studId]) > 0) {
              next[studId] = prev[studId];
            }
          });
          return next;
        });
      }
    }
  }, [activeSubTab, merdekaAssessments, selectedSubjectForGrading, gradingStudents, kokurikulerSemester, kokurikulerYear, selectedGradingClass, currentTeacher?.id, currentTeacher?.className]);

  const handleSaveFullGrades = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loadingAssessments) {
      setNotifMsg({ type: 'error', text: 'Mohon tunggu data penilaian selesai dimuat sebelum menyimpan.' });
      return;
    }
    setIsSavingFullGrades(true);
    setNotifMsg(null);
    try {
      const targetClass = selectedGradingClass || currentTeacher.className;
      const allowSaveKokurikuler = isSameClass(targetClass, currentTeacher.className) && isKokurikulerSubjectSelected;
      const kokuScoresToSave: Record<string, string> = {};

      const batchData = gradingStudents.map(s => {
        const inputState = gradeInputMap[s.id] || {
          tp1Tugas1: '', tp1Tugas2: '', tp1Uh: '',
          tp2Tugas1: '', tp2Tugas2: '', tp2Uh: '',
          tp3Tugas1: '', tp3Tugas2: '', tp3Uh: '',
          tp4Tugas1: '', tp4Tugas2: '', tp4Uh: '',
          kokurikuler: '', pts: '', pas: '', deskripsi: ''
        };

        const dbPeerKoku = merdekaAssessments.find(a =>
          a.studentId === s.id &&
          (a.semester || '').toLowerCase() === kokurikulerSemester.toLowerCase() &&
          (a.academicYear || '').toLowerCase() === kokurikulerYear.toLowerCase() &&
          Number(a.nilaiKokurikuler) > 0
        )?.nilaiKokurikuler;

        const typedKoku = Number(inputState.kokurikuler) || 0;
        const stateKoku = Number(kokurikulerScores[s.id]) || 0;
        const resolvedKoku = allowSaveKokurikuler
          ? (typedKoku > 0 ? typedKoku : (stateKoku > 0 ? stateKoku : (Number(dbPeerKoku) || 0)))
          : 0;

        if (allowSaveKokurikuler && resolvedKoku > 0) {
          kokuScoresToSave[s.id] = String(resolvedKoku);
        }

        return {
          studentId: s.id,
          studentName: s.name,
          className: targetClass,
          subject: selectedSubjectForGrading,
          teacherName: currentTeacher.name,
          teacherId: currentTeacher.username || currentTeacher.id,
          semester: kokurikulerSemester,
          academicYear: kokurikulerYear,
          preserveExistingOnEmpty: true,
          explicitlyClearedFields: Array.from(explicitlyClearedFieldsRef.current[s.id] || []).filter(f => allowSaveKokurikuler || f !== 'kokurikuler'),
          tp1Id: tp1Id || undefined,
          tp1Name: tp1InputName,
          tp1Tugas1: inputState.tp1Tugas1,
          tp1Tugas2: inputState.tp1Tugas2,
          tp1Uh: inputState.tp1Uh,

          tp2Id: tp2Id || undefined,
          tp2Name: tp2InputName || undefined,
          tp2Tugas1: inputState.tp2Tugas1,
          tp2Tugas2: inputState.tp2Tugas2,
          tp2Uh: inputState.tp2Uh,

          tp3Id: tp3Id || undefined,
          tp3Name: tp3InputName || undefined,
          tp3Tugas1: inputState.tp3Tugas1,
          tp3Tugas2: inputState.tp3Tugas2,
          tp3Uh: inputState.tp3Uh,

          tp4Id: tp4Id || undefined,
          tp4Name: tp4InputName || undefined,
          tp4Tugas1: inputState.tp4Tugas1,
          tp4Tugas2: inputState.tp4Tugas2,
          tp4Uh: inputState.tp4Uh,

          nilaiKokurikuler: allowSaveKokurikuler && resolvedKoku > 0 ? resolvedKoku : undefined,
          nilaiPts: inputState.pts !== '' ? Number(inputState.pts) : undefined,
          nilaiPas: inputState.pas !== '' ? Number(inputState.pas) : undefined,
          deskripsiCapaian: inputState.deskripsi || undefined
        };
      });

      if (allowSaveKokurikuler && Object.keys(kokuScoresToSave).length > 0) {
        setKokurikulerScores(prev => ({ ...prev, ...kokuScoresToSave }));
      }

      const res1 = await fetch('/api/merdeka-assessments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batchData)
      });

      // Hanya sinkronkan batch Kokurikuler jika memilih mapel Kokurikuler pada kelas binaan sendiri
      if (allowSaveKokurikuler && Object.keys(kokuScoresToSave).length > 0) {
        await fetch('/api/kokurikuler/batch-save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            className: targetClass,
            semester: kokurikulerSemester,
            academicYear: kokurikulerYear,
            scores: kokuScoresToSave,
            preserveExistingOnEmpty: true
          })
        });
      }

      if (res1.ok) {
        dirtyStudentsRef.current.clear();
        explicitlyClearedFieldsRef.current = {};
        setHasUnsavedGrades(false);
        setUnsavedCount(0);
        try {
          localStorage.removeItem(`draft_grades_homeroom_${lastGradingScopeRef.current}`);
        } catch (e) {}

        setNotifMsg({ type: 'success', text: `🎉 Penilaian Kurikulum Merdeka & Nilai Kokurikuler Kelas ${currentTeacher.className} (${selectedSubjectForGrading}) berhasil disimpan langsung ke database MySQL!` });
        setGradeSuccessSummary({
          className: currentTeacher.className,
          subject: selectedSubjectForGrading,
          count: batchData.length
        });
        setShowGradeSuccessModal(true);
        fetchMerdekaAssessments();
        if (onRefresh) onRefresh();
      } else {
        const d = await res1.json();
        setNotifMsg({ type: 'error', text: d.error || 'Gagal menyimpan nilai ke database MySQL.' });
      }
    } catch (err) {
      setNotifMsg({ type: 'error', text: 'Terjadi kesalahan koneksi ke server.' });
    } finally {
      setIsSavingFullGrades(false);
    }
  };

  const handleFillSampleGrades = () => {
    const updatedMap = { ...gradeInputMap };
    gradingStudents.forEach((st, index) => {
      dirtyStudentsRef.current.add(st.id);
      const cur = updatedMap[st.id] || {};
      const base = 80 + ((index * 3) % 15);
      updatedMap[st.id] = {
        ...cur,
        tp1Tugas1: cur.tp1Tugas1 || String(base),
        tp1Tugas2: cur.tp1Tugas2 || String(base + 2 > 100 ? 98 : base + 2),
        tp1Uh: cur.tp1Uh || String(base - 1),

        tp2Tugas1: cur.tp2Tugas1 || String(base + 1),
        tp2Tugas2: cur.tp2Tugas2 || String(base + 3 > 100 ? 95 : base + 3),
        tp2Uh: cur.tp2Uh || String(base),

        tp3Tugas1: cur.tp3Tugas1 || String(base),
        tp3Tugas2: cur.tp3Tugas2 || String(base + 1),
        tp3Uh: cur.tp3Uh || String(base + 2 > 100 ? 96 : base + 2),

        tp4Tugas1: cur.tp4Tugas1 || String(base - 2 < 75 ? 80 : base - 2),
        tp4Tugas2: cur.tp4Tugas2 || String(base + 2),
        tp4Uh: cur.tp4Uh || String(base + 1),

        kokurikuler: canEditKokurikuler
          ? (cur.kokurikuler && cur.kokurikuler !== '0' ? cur.kokurikuler : String(base + 3 > 100 ? 92 : base + 3))
          : (cur.kokurikuler || ''),
        pts: cur.pts || String(base + 1),
        pas: cur.pas || String(base + 2)
      };
    });
    setGradeInputMap(updatedMap);
    setHasUnsavedGrades(true);
    setUnsavedCount(dirtyStudentsRef.current.size);
    try {
      localStorage.setItem(`draft_grades_homeroom_${lastGradingScopeRef.current}`, JSON.stringify(updatedMap));
    } catch (e) {}
    setNotifMsg({ type: 'success', text: '✨ Berhasil mengisi contoh nilai (80-95) untuk seluruh siswa. Klik Simpan untuk memperbarui database.' });
    setShowSuccessCheck(true);
  };

  // 1. Download Template Excel (.xlsx) untuk Penilaian Wali Kelas
  const handleDownloadHomeroomExcelTemplate = async () => {
    try {
      const targetClass = selectedGradingClass || currentTeacher.className;
      const safeClass = targetClass.replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeSubj = (selectedSubjectForGrading || 'Mapel').replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeSem = kokurikulerSemester.replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeYear = kokurikulerYear.replace(/[^a-zA-Z0-9_-]/g, '-');
      const filename = `Template_Penilaian_Kelas_${safeClass}_${safeSubj}_${safeSem}_${safeYear}.xlsx`;

      await downloadGradeTemplateExcel({
        students: gradingStudents.map((st) => ({
          nis: String(st.nis || st.id || ''),
          name: st.name || ''
        })),
        filename
      });
      setNotifMsg({ type: 'success', text: `📥 Berhasil mengunduh template Excel penilaian (${filename})!` });
    } catch (err: any) {
      console.error("Error generating Excel template:", err);
      setNotifMsg({ type: 'error', text: `Gagal membuat template Excel: ${err.message || err}` });
    }
  };

  // 2. Export Excel Rapi (.xlsx) untuk Penilaian Wali Kelas
  const handleExportHomeroomExcelRapi = async () => {
    try {
      const targetClass = selectedGradingClass || currentTeacher.className;
      const calcTp = (t1: any, uh: any) => {
        const n1 = t1 !== '' && t1 !== null && t1 !== undefined && !isNaN(Number(t1)) ? Number(t1) : null;
        const n3 = uh !== '' && uh !== null && uh !== undefined && !isNaN(Number(uh)) ? Number(uh) : null;
        if (n1 === null && n3 === null) return null;
        if (n1 !== null && n3 !== null) return Math.round((n1 * 0.7) + (n3 * 0.3));
        if (n1 !== null) return Math.round(n1);
        if (n3 !== null) return Math.round(n3);
        return null;
      };

      const rows = gradingStudents.map((st) => {
        const state = gradeInputMap[st.id] || {
          tp1Tugas1: '', tp1Tugas2: '', tp1Uh: '',
          tp2Tugas1: '', tp2Tugas2: '', tp2Uh: '',
          tp3Tugas1: '', tp3Tugas2: '', tp3Uh: '',
          tp4Tugas1: '', tp4Tugas2: '', tp4Uh: '',
          kokurikuler: kokurikulerScores[st.id] || '0',
          pts: '', pas: ''
        };

        const tp1 = calcTp(state.tp1Tugas1, state.tp1Uh);
        const tp2 = calcTp(state.tp2Tugas1, state.tp2Uh);
        const tp3 = calcTp(state.tp3Tugas1, state.tp3Uh);
        const tp4 = calcTp(state.tp4Tugas1, state.tp4Uh);

        const validTps = [tp1, tp2, tp3, tp4].filter((x): x is number => x !== null);
        const avgTp = validTps.length > 0 ? Math.round(validTps.reduce((a, b) => a + b, 0) / validTps.length) : null;

        const koku = Number(state.kokurikuler) || Number(kokurikulerScores[st.id]) || 0;
        const pts = state.pts !== '' && !isNaN(Number(state.pts)) ? Number(state.pts) : 0;
        const pas = state.pas !== '' && !isNaN(Number(state.pas)) ? Number(state.pas) : 0;

        const finalMapel = avgTp !== null
          ? Math.round(((avgTp * 3) + koku + pts + pas) / 6)
          : null;

        return {
          nis: String(st.nis || st.id || ''),
          name: st.name || '',
          tp1Tugas1: state.tp1Tugas1 !== undefined ? state.tp1Tugas1 : '',
          tp1Uh: state.tp1Uh !== undefined ? state.tp1Uh : '',
          tp2Tugas1: state.tp2Tugas1 !== undefined ? state.tp2Tugas1 : '',
          tp2Uh: state.tp2Uh !== undefined ? state.tp2Uh : '',
          tp3Tugas1: state.tp3Tugas1 !== undefined ? state.tp3Tugas1 : '',
          tp3Uh: state.tp3Uh !== undefined ? state.tp3Uh : '',
          tp4Tugas1: state.tp4Tugas1 !== undefined ? state.tp4Tugas1 : '',
          tp4Uh: state.tp4Uh !== undefined ? state.tp4Uh : '',
          avgTp,
          kokurikuler: koku || '',
          pts: pts || '',
          pas: pas || '',
          finalMapel
        };
      });

      const safeClass = targetClass.replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeSubj = (selectedSubjectForGrading || 'Mapel').replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeSem = kokurikulerSemester.replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeYear = kokurikulerYear.replace(/[^a-zA-Z0-9_-]/g, '-');
      const filename = `Rekap_Nilai_Kelas_${safeClass}_${safeSubj}_${safeSem}_${safeYear}.xlsx`;

      await downloadGradeExportExcel({
        title: 'REKAP NILAI PENILAIAN KURIKULUM MERDEKA & KOKURIKULER',
        schoolName: schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN",
        className: targetClass,
        subjectName: selectedSubjectForGrading || '-',
        semester: kokurikulerSemester,
        academicYear: kokurikulerYear,
        teacherLabel: 'Wali Kelas',
        teacherName: currentTeacher.name,
        rows,
        filename
      });

      setNotifMsg({ type: 'success', text: `📊 Berhasil mengekspor rekap nilai Excel (${filename})!` });
    } catch (err: any) {
      console.error("Error exporting Excel:", err);
      setNotifMsg({ type: 'error', text: `Gagal mengekspor file Excel: ${err.message || err}` });
    }
  };

  // 3. Helper to parse matrix of rows (from XLSX or text) into excelParsedPreview
  const processMatrixRows = (matrix: (string | number)[][]) => {
    if (!matrix || matrix.length === 0) {
      setExcelParseError("Data kosong. Silakan unggah file Excel atau tempel data terlebih dahulu.");
      setExcelParsedPreview([]);
      return;
    }

    try {
      const parsedData: any[] = [];
      let headerIndex = -1;

      // Find header row
      for (let i = 0; i < Math.min(matrix.length, 10); i++) {
        const rowStr = matrix[i].map(c => String(c ?? '').trim().toLowerCase()).join(' ');
        if (
          (rowStr.includes("nis") || rowStr.includes("nama")) &&
          (rowStr.includes("tp") || rowStr.includes("tugas") || rowStr.includes("koku") || rowStr.includes("uh") || matrix[i].length >= 3)
        ) {
          headerIndex = i;
          break;
        }
      }

      const headerMap = headerIndex !== -1 ? detectGradeHeaderMap(matrix[headerIndex]) : null;
      const rowsToProcess = headerIndex !== -1 ? matrix.slice(headerIndex + 1) : matrix;

      rowsToProcess.forEach((rawRow) => {
        const cells = rawRow.map(c => String(c ?? '').trim().replace(/^["']|["']$/g, ''));
        if (cells.length < 2 || cells.every(c => c === '')) return;

        // Skip potential repeated header
        if (
          cells[0].toLowerCase().includes("nis") ||
          cells[0].toLowerCase().includes("no") ||
          cells[1]?.toLowerCase().includes("nama") ||
          cells[1]?.toLowerCase().includes("nis")
        ) {
          return;
        }

        // Detect if first column is row number (No: 1, 2, 3...)
        let shift = 0;
        if (!isNaN(Number(cells[0])) && Number(cells[0]) < 1000 && (cells[1] || '').length >= 2) {
          shift = 1;
        }

        const rawNis = (headerMap?.nis !== undefined ? cells[headerMap.nis] : cells[shift]) || "";
        const nameInput = (headerMap?.name !== undefined ? cells[headerMap.name] : cells[shift + 1]) || "";

        if (!rawNis && !nameInput) return;

        // Clean NIS for matching
        const cleanRawNis = rawNis.replace(/[^a-zA-Z0-9]/g, '');
        const cleanNameInput = nameInput.toLowerCase().trim();

        // Match against gradingStudents first, fallback to all students
        const studentPool = gradingStudents.length > 0 ? gradingStudents : students;
        const matched = studentPool.find(s => {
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
          studentName: matched ? matched.name : nameInput || "Siswa Tidak Ditemukan",
          inputName: nameInput,
          nis: matched?.nis || rawNis || "-",
          className: matched?.class || "-",
          matched: !!matched,
          ...extracted
        });
      });

      const matchedCount = parsedData.filter(d => d.matched).length;
      if (parsedData.length === 0) {
        setExcelParseError("Tidak ada baris data valid yang terdeteksi.");
        setExcelParsedPreview([]);
      } else if (matchedCount === 0) {
        setExcelParseError("Gagal mencocokkan data baris dengan siswa terdaftar. Pastikan NIS atau Nama sesuai dengan daftar siswa.");
        setExcelParsedPreview(parsedData);
      } else {
        setExcelParsedPreview(parsedData);
        setExcelParseError(null);
      }
    } catch (err: any) {
      console.error("Error processing matrix:", err);
      setExcelParseError("Kesalahan saat memproses data: " + (err.message || err));
    }
  };

  // Upload handler for .xlsx, .xls, .csv, .tsv, .txt
  const handleHomeroomExcelFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessingExcelFile(true);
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

      processMatrixRows(matrix);
    } catch (err: any) {
      console.error("Error reading uploaded file:", err);
      setExcelParseError("Gagal membaca berkas: " + (err.message || err));
    } finally {
      setIsProcessingExcelFile(false);
      e.target.value = '';
    }
  };

  // Paste / Textarea parse trigger
  const handleParseHomeroomPastedExcel = () => {
    if (!excelPasteContent.trim()) {
      setExcelParseError("Silakan tempel data dari Excel atau unggah file terlebih dahulu.");
      return;
    }
    const lines = excelPasteContent.split(/\r?\n/).filter(l => l.trim().length > 0);
    const delimiter = lines[0]?.includes('\t') ? '\t' : (lines[0]?.includes(';') ? ';' : ',');
    const matrix = lines.map(line => line.split(delimiter));
    processMatrixRows(matrix);
  };

  // Apply parsed items to gradeInputMap & kokurikulerScores (non-destructive merge + direct save to MySQL)
  const applyHomeroomExcelImportToState = async () => {
    setIsApplyingExcelImport(true);
    const updatedMap = { ...gradeInputMap };
    const updatedKoku = { ...kokurikulerScores };
    const filledKokuScores: Record<string, string> = {};
    const importBatchData: any[] = [];
    const importedStudentIds: string[] = [];
    const targetClass = selectedGradingClass || currentTeacher.className;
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
          isSameSubject(a.subject, selectedSubjectForGrading) &&
          (a.semester || '').toLowerCase() === kokurikulerSemester.toLowerCase() &&
          (a.academicYear || '').toLowerCase() === kokurikulerYear.toLowerCase()
        );
        const studentObj = gradingStudents.find(s => s.id === item.studentId) || students.find(s => s.id === item.studentId);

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

        const existingKokuFallback = existingVal(
          existingState.kokurikuler && String(existingState.kokurikuler) !== '0' ? existingState.kokurikuler : '',
          updatedKoku[item.studentId] && String(updatedKoku[item.studentId]) !== '0' ? updatedKoku[item.studentId] : '',
          existingDb?.nilaiKokurikuler && Number(existingDb.nilaiKokurikuler) > 0 ? existingDb.nilaiKokurikuler : ''
        );
        const mergedKoku = canEditKokurikuler
          ? mergeTracked(item.kokurikuler, existingKokuFallback)
          : existingKokuFallback;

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

          kokurikuler: mergedKoku || (existingState.kokurikuler && String(existingState.kokurikuler) !== '0' ? existingState.kokurikuler : ''),
          pts: mergeTracked(item.pts, existingVal(existingState.pts, existingDb?.nilaiPts && Number(existingDb.nilaiPts) > 0 ? existingDb.nilaiPts : '')),
          pas: mergeTracked(item.pas, existingVal(existingState.pas, existingDb?.nilaiPas && Number(existingDb.nilaiPas) > 0 ? existingDb.nilaiPas : ''))
        };

        updatedMap[item.studentId] = mergedEntry;
        importedStudentIds.push(item.studentId);

        if (canEditKokurikuler && isImportedGradeFilled(item.kokurikuler)) {
          const cleanKoku = pickImportedGradeValue(item.kokurikuler, updatedKoku[item.studentId]);
          const numericKoku = Number(cleanKoku);
          if (!Number.isNaN(numericKoku) && numericKoku > 0) {
            updatedKoku[item.studentId] = cleanKoku;
            filledKokuScores[item.studentId] = cleanKoku;
          }
        }

        importBatchData.push({
          studentId: item.studentId,
          studentName: studentObj?.name || item.studentName,
          className: studentObj?.class || targetClass,
          subject: selectedSubjectForGrading,
          teacherName: currentTeacher.name,
          teacherId: currentTeacher.username || currentTeacher.id,
          semester: kokurikulerSemester,
          academicYear: kokurikulerYear,
          preserveExistingOnEmpty: true,
          tp1Id: tp1Id || undefined,
          tp1Name: tp1InputName,
          tp1Tugas1: mergedEntry.tp1Tugas1,
          tp1Tugas2: mergedEntry.tp1Tugas2,
          tp1Uh: mergedEntry.tp1Uh,
          tp2Id: tp2Id || undefined,
          tp2Name: tp2InputName || undefined,
          tp2Tugas1: mergedEntry.tp2Tugas1,
          tp2Tugas2: mergedEntry.tp2Tugas2,
          tp2Uh: mergedEntry.tp2Uh,
          tp3Id: tp3Id || undefined,
          tp3Name: tp3InputName || undefined,
          tp3Tugas1: mergedEntry.tp3Tugas1,
          tp3Tugas2: mergedEntry.tp3Tugas2,
          tp3Uh: mergedEntry.tp3Uh,
          tp4Id: tp4Id || undefined,
          tp4Name: tp4InputName || undefined,
          tp4Tugas1: mergedEntry.tp4Tugas1,
          tp4Tugas2: mergedEntry.tp4Tugas2,
          tp4Uh: mergedEntry.tp4Uh,
          nilaiKokurikuler: canEditKokurikuler && mergedKoku !== '' ? Number(mergedKoku) : undefined,
          nilaiPts: mergedEntry.pts !== '' ? Number(mergedEntry.pts) : undefined,
          nilaiPas: mergedEntry.pas !== '' ? Number(mergedEntry.pas) : undefined,
          deskripsiCapaian: mergedEntry.deskripsi || undefined
        });

        importCount++;
      }
    });

    setGradeInputMap(updatedMap);
    if (canEditKokurikuler) {
      setKokurikulerScores(updatedKoku);
    }

    let savedToServer = false;
    if (importBatchData.length > 0) {
      try {
        const res1 = await fetch('/api/merdeka-assessments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(importBatchData)
        });
        if (canEditKokurikuler && Object.keys(filledKokuScores).length > 0) {
          await fetch('/api/kokurikuler/batch-save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              className: targetClass,
              semester: kokurikulerSemester,
              academicYear: kokurikulerYear,
              scores: filledKokuScores,
              preserveExistingOnEmpty: true
            })
          });
        }
        if (res1.ok) {
          savedToServer = true;
          importedStudentIds.forEach(id => dirtyStudentsRef.current.delete(id));
          const remainingDirty = dirtyStudentsRef.current.size;
          setHasUnsavedGrades(remainingDirty > 0);
          setUnsavedCount(remainingDirty);
          try {
            if (remainingDirty === 0) {
              localStorage.removeItem(`draft_grades_homeroom_${lastGradingScopeRef.current}`);
            } else {
              localStorage.setItem(`draft_grades_homeroom_${lastGradingScopeRef.current}`, JSON.stringify(updatedMap));
            }
          } catch (e) {}
          fetchMerdekaAssessments();
          if (onRefresh) onRefresh();
        }
      } catch (err) {
        console.warn('Gagal auto-save import nilai wali kelas ke server:', err);
      }
    }

    if (!savedToServer) {
      importedStudentIds.forEach(id => dirtyStudentsRef.current.add(id));
      setHasUnsavedGrades(true);
      setUnsavedCount(dirtyStudentsRef.current.size);
      try {
        localStorage.setItem(`draft_grades_homeroom_${lastGradingScopeRef.current}`, JSON.stringify(updatedMap));
      } catch (e) {}
    }

    setIsApplyingExcelImport(false);
    setShowExcelModal(false);
    setExcelPasteContent('');
    setExcelParsedPreview([]);
    setNotifMsg({
      type: 'success',
      text: savedToServer
        ? `🎉 Berhasil mengimpor & menyimpan nilai untuk ${importCount} siswa (${replacedFieldCount} nilai baru/berubah diterapkan, ${preservedFieldCount} nilai lama tetap dipertahankan karena kosong di Excel)!`
        : `🎉 Nilai import untuk ${importCount} siswa diterapkan ke tabel (${replacedFieldCount} diperbarui, ${preservedFieldCount} dipertahankan). Klik tombol Simpan untuk menyimpan ke database.`
    });
    setShowSuccessCheck(true);
  };

  const toggleSelectGradeStudent = (studentId: string) => {
    setSelectedGradeStudentIds(prev =>
      prev.includes(studentId) ? prev.filter(id => id !== studentId) : [...prev, studentId]
    );
  };

  const toggleSelectAllGradeStudents = () => {
    const allIds = gradingStudents.map(s => s.id);
    if (allIds.length > 0 && selectedGradeStudentIds.length === allIds.length) {
      setSelectedGradeStudentIds([]);
    } else {
      setSelectedGradeStudentIds(allIds);
    }
  };

  const clearHomeroomStudentGradesLocally = (studentIds: string[]) => {
    const idSet = new Set(studentIds);
    setGradeInputMap(prev => {
      const next = { ...prev };
      studentIds.forEach(id => {
        next[id] = {
          tp1Tugas1: '', tp1Tugas2: '', tp1Uh: '',
          tp2Tugas1: '', tp2Tugas2: '', tp2Uh: '',
          tp3Tugas1: '', tp3Tugas2: '', tp3Uh: '',
          tp4Tugas1: '', tp4Tugas2: '', tp4Uh: '',
          kokurikuler: '0', pts: '', pas: '', deskripsi: ''
        };
        dirtyStudentsRef.current.delete(id);
      });
      try {
        if (dirtyStudentsRef.current.size === 0) {
          localStorage.removeItem(`draft_grades_homeroom_${lastGradingScopeRef.current}`);
        } else {
          localStorage.setItem(`draft_grades_homeroom_${lastGradingScopeRef.current}`, JSON.stringify(next));
        }
      } catch (e) {}
      return next;
    });
    setKokurikulerScores(prev => {
      const next = { ...prev };
      studentIds.forEach(id => {
        next[id] = '0';
      });
      return next;
    });
    setHasUnsavedGrades(dirtyStudentsRef.current.size > 0);
    setUnsavedCount(dirtyStudentsRef.current.size);
    setSelectedGradeStudentIds(prev => prev.filter(id => !idSet.has(id)));
  };

  const handleDeleteSingleStudentGrade = async (student: Student, matchedAss?: any) => {
    if (!window.confirm(`Hapus seluruh nilai penilaian untuk ${student.name} pada mapel ${selectedSubjectForGrading} (${kokurikulerSemester} ${kokurikulerYear})?`)) {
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
          setNotifMsg({ type: 'error', text: errData.error || 'Gagal menghapus nilai dari database.' });
          return;
        }
      }
      clearHomeroomStudentGradesLocally([student.id]);
      setNotifMsg({ type: 'success', text: `🗑️ Nilai penilaian ${student.name} (${selectedSubjectForGrading}) berhasil dihapus.` });
      fetchMerdekaAssessments();
      if (onRefresh) onRefresh();
    } catch (err: any) {
      setNotifMsg({ type: 'error', text: err?.message || 'Terjadi kesalahan saat menghapus nilai.' });
    } finally {
      setIsDeletingGrades(false);
    }
  };

  const handleDeleteSelectedStudentGrades = async () => {
    if (selectedGradeStudentIds.length === 0) return;
    if (!window.confirm(`Hapus data penilaian untuk ${selectedGradeStudentIds.length} siswa terpilih pada mapel ${selectedSubjectForGrading} (${kokurikulerSemester} ${kokurikulerYear})?\nData yang dihapus akan dihilangkan dari database.`)) {
      return;
    }

    setIsDeletingGrades(true);
    try {
      const savedIds = selectedGradeStudentIds
        .map(studentId => {
          const found = merdekaAssessments.find(a =>
            a.studentId === studentId &&
            isSameSubject(a.subject, selectedSubjectForGrading) &&
            (a.semester || '').toLowerCase() === kokurikulerSemester.toLowerCase() &&
            (a.academicYear || '').toLowerCase() === kokurikulerYear.toLowerCase()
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
          setNotifMsg({ type: 'error', text: errData.error || 'Gagal menghapus nilai terpilih dari database.' });
          return;
        }
      }

      const deletedCount = selectedGradeStudentIds.length;
      clearHomeroomStudentGradesLocally(selectedGradeStudentIds);
      setNotifMsg({ type: 'success', text: `🗑️ Berhasil menghapus nilai penilaian untuk ${deletedCount} siswa terpilih (${selectedSubjectForGrading}).` });
      fetchMerdekaAssessments();
      if (onRefresh) onRefresh();
    } catch (err: any) {
      setNotifMsg({ type: 'error', text: err?.message || 'Terjadi kesalahan saat menghapus nilai terpilih.' });
    } finally {
      setIsDeletingGrades(false);
    }
  };

  const handleSaveKokurikulerBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loadingAssessments) return;
    setIsSavingKokurikuler(true);
    setNotifMsg(null);
    try {
      const targetClass = selectedGradingClass || currentTeacher.className;
      const filteredScores: Record<string, string> = {};
      gradingStudents.forEach(s => {
        const val = kokurikulerScores[s.id];
        if (val !== undefined && Number(val) > 0) {
          filteredScores[s.id] = String(val);
        }
      });
      const res = await fetch('/api/kokurikuler/batch-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          className: targetClass,
          semester: kokurikulerSemester,
          academicYear: kokurikulerYear,
          scores: filteredScores,
          preserveExistingOnEmpty: true
        })
      });
      if (res.ok) {
        setNotifMsg({ type: 'success', text: '🎉 Nilai Kokurikuler berhasil disimpan & otomatis terhubung ke perhitungan Guru Mapel!' });
        setShowSuccessCheck(true);
        fetchMerdekaAssessments();
        if (onRefresh) onRefresh();
      } else {
        const d = await res.json();
        setNotifMsg({ type: 'error', text: d.error || 'Gagal menyimpan nilai kokurikuler.' });
      }
    } catch (err) {
      setNotifMsg({ type: 'error', text: 'Terjadi kesalahan koneksi ke server.' });
    } finally {
      setIsSavingKokurikuler(false);
    }
  };

  useEffect(() => {
    const list = activeSubTab === 'kokurikuler' ? gradingStudents : classStudents;
    if (list.length > 0 && (!selectedReportStudentId || !list.some(s => s.id === selectedReportStudentId))) {
      setSelectedReportStudentId(list[0].id);
    }
  }, [classStudents, gradingStudents, activeSubTab, selectedReportStudentId]);

  const selectedStudent = useMemo(() => {
    const list = activeSubTab === 'kokurikuler' ? gradingStudents : classStudents;
    return list.find(s => s.id === selectedReportStudentId) || list[0] || null;
  }, [classStudents, gradingStudents, activeSubTab, selectedReportStudentId]);

  const [dailyStatusMap, setDailyStatusMap] = useState<Record<string, { status: 'Hadir' | 'Sakit' | 'Izin' | 'Alpa' | 'Terlambat'; notes: string }>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [notifMsg, setNotifMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showSuccessCheck, setShowSuccessCheck] = useState<boolean>(false);
  const [showGradeSuccessModal, setShowGradeSuccessModal] = useState<boolean>(false);
  const [gradeSuccessSummary, setGradeSuccessSummary] = useState<{ className: string; subject: string; count: number } | null>(null);

  const isHomeroomAttendanceRecorded = (log?: AttendanceLog) => {
    if (!log) return false;
    if (log.homeroomRecorded === false) return false;
    if (
      Array.isArray(log.subjectNotes) &&
      log.subjectNotes.length > 0 &&
      log.subjectNotes.every((sn: any) => sn && sn.homeroomRecorded === false)
    ) {
      return false;
    }
    return true;
  };

  // Sync state when date changes or logs/students change
  useEffect(() => {
    const statusMap: Record<string, { status: 'Hadir' | 'Sakit' | 'Izin' | 'Alpa' | 'Terlambat'; notes: string }> = {};
    const normDate = (selectedDate || '').substring(0, 10);
    
    classStudents.forEach((student) => {
      const existing = attendanceLogs.find(
        (log) =>
          (log.studentId === student.id || (student.nis && log.studentId === student.nis)) &&
          ((log.date || '').substring(0, 10) === normDate) &&
          isHomeroomAttendanceRecorded(log)
      );
      if (existing) {
        statusMap[student.id] = {
          status: existing.status,
          notes: existing.notes || ''
        };
      } else {
        // default status is "Hadir" when Wali Kelas has not recorded daily attendance yet
        statusMap[student.id] = {
          status: 'Hadir',
          notes: ''
        };
      }
    });

    setDailyStatusMap(statusMap);
    setNotifMsg(null);
  }, [selectedDate, attendanceLogs, students]);

  const handleStatusChange = (studentId: string, status: 'Hadir' | 'Sakit' | 'Izin' | 'Alpa' | 'Terlambat') => {
    setDailyStatusMap(prev => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        status
      }
    }));
  };

  const handleNotesChange = (studentId: string, notes: string) => {
    setDailyStatusMap(prev => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        notes
      }
    }));
  };

  const handleSubmitAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setNotifMsg(null);

    const logsToSave = classStudents.map((s) => ({
      studentId: s.id,
      studentName: s.name,
      className: currentTeacher.className,
      date: selectedDate,
      status: dailyStatusMap[s.id]?.status || 'Hadir',
      notes: dailyStatusMap[s.id]?.notes || ''
    }));

    try {
       const success = await onSaveBatchAttendance(logsToSave);
       if (success) {
         setNotifMsg({ type: 'success', text: `🎉 Berhasil menyimpan absensi Kelas ${currentTeacher.className} tanggal ${selectedDate}!` });
         setShowSuccessCheck(true);
         if (onRefresh) onRefresh();
       } else {
         setNotifMsg({ type: 'error', text: 'Gagal menghubungkan ke server untuk menyimpan absensi.' });
       }
     } catch (err) {
       setNotifMsg({ type: 'error', text: 'Terjadi kesalahan sistem.' });
     } finally {
       setIsSaving(false);
     }
  };

  const handleTeacherPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      setPasswordError('Sandi baru harus berjumlah minimal 6 karakter.');
      return;
    }
    setChangingPassword(true);
    setPasswordError(null);
    setPasswordSuccess(null);
    try {
      const res = await fetch('/api/homerooms/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teacherId: currentTeacher.id,
          oldPassword,
          newPassword
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setPasswordSuccess('🎉 Kata sandi berhasil diperbarui secara aman.');
        setOldPassword('');
        setNewPassword('');
      } else {
        setPasswordError(data.error || 'Gagal memperbarui sandi.');
      }
    } catch (err) {
      setPasswordError('Kesalahan jaringan. Silakan coba lagi.');
    } finally {
      setChangingPassword(false);
    }
  };

  // Pre-calculate today's statistics (only counting Wali Kelas daily attendance records)
  const currentFilteredLogs = attendanceLogs.filter(l => {
    if (!isHomeroomAttendanceRecorded(l)) return false;
    const logDate = l.date ? l.date.substring(0, 10) : '';
    if (logDate !== selectedDate) return false;
    return classStudents.some(s => 
      s.id === l.studentId || 
      (s.nis && s.nis === l.studentId) || 
      (l.studentId && l.studentId.toLowerCase() === s.id.toLowerCase())
    );
  });

  const stats = {
    total: classStudents.length,
    hadir: currentFilteredLogs.filter(l => l.status === 'Hadir').length,
    terlambat: currentFilteredLogs.filter(l => l.status === 'Terlambat').length,
    sakit: currentFilteredLogs.filter(l => l.status === 'Sakit').length,
    izin: currentFilteredLogs.filter(l => l.status === 'Izin').length,
    alpa: currentFilteredLogs.filter(l => l.status === 'Alpa').length,
  };

  const currentDailyStats = useMemo(() => {
    const values = Object.values(dailyStatusMap) as { status: 'Hadir' | 'Sakit' | 'Izin' | 'Alpa' | 'Terlambat'; notes: string }[];
    return {
      total: classStudents.length,
      hadir: values.filter(v => v.status === 'Hadir').length,
      terlambat: values.filter(v => v.status === 'Terlambat').length,
      sakit: values.filter(v => v.status === 'Sakit').length,
      izin: values.filter(v => v.status === 'Izin').length,
      alpa: values.filter(v => v.status === 'Alpa').length,
    };
  }, [dailyStatusMap, classStudents]);

  // All time class stats (only Wali Kelas daily attendance records)
  const classLogs = attendanceLogs.filter(l => 
    isHomeroomAttendanceRecorded(l) &&
    classStudents.some(s => 
      s.id === l.studentId || 
      (s.nis && s.nis === l.studentId) || 
      (l.studentId && l.studentId.toLowerCase() === s.id.toLowerCase())
    )
  );

  // Status Absensi Wali Kelas & Guru Mapel yang Mengajar Sesuai Jadwal Hari Itu di Kelas Ini
  const classTeacherAttendanceStatuses = useMemo(() => {
    const normDate = (selectedDate || '').substring(0, 10);
    const targetClassNorm = (currentTeacher.className || '').trim().toLowerCase();
    const selectedDayName = getIndonesianDay(normDate);

    // 1. Logs pada tanggal terpilih untuk siswa kelas ini (termasuk yang baru diisi guru mapel)
    const rawDateClassLogs = attendanceLogs.filter(l => {
      const logDate = l.date ? l.date.substring(0, 10) : '';
      if (logDate !== normDate) return false;
      return classStudents.some(s =>
        s.id === l.studentId ||
        (s.nis && s.nis === l.studentId) ||
        (l.studentId && l.studentId.toLowerCase() === s.id.toLowerCase())
      );
    });

    // 2. Jurnal KBM nyata pada tanggal terpilih untuk kelas ini (abaikan jurnal auto-absent)
    const dateClassJournals = (allTeachingJournalsList || []).filter((j: any) => {
      if (!j) return false;
      const idStr = String(j.id || '').trim();
      const topicStr = String(j.topic || '').trim().toLowerCase();
      const notesStr = String(j.notes || '').trim().toLowerCase();
      if (
        idStr.startsWith('tj-absent-') ||
        topicStr.startsWith('tidak hadir (guru tidak mengisi jurnal kbm') ||
        (notesStr === 'tidak hadir' && (!Array.isArray(j.attendance) || j.attendance.length === 0))
      ) {
        return false;
      }
      const jDate = (j.date || '').substring(0, 10);
      const jClass = (j.className || '').trim().toLowerCase();
      return jDate === normDate && jClass === targetClassNorm;
    });

    // Apakah Wali Kelas sudah mengisi Lembar Absensi Harian Kelas pada tanggal ini?
    const isHomeroomDone = currentFilteredLogs.length > 0;

    type SubjectTeacherStatusItem = {
      key: string;
      roleLabel: string;
      subject: string;
      teacherName: string;
      scheduleDays: string[];
      jamKeToday: string[];
      isScheduledToday: boolean;
      hasAttended: boolean;
      isHomeroomRole?: boolean;
    };

    const subjectEntriesMap = new Map<string, {
      subject: string;
      teacherNames: Set<string>;
      scheduleDays: Set<string>;
      jamKeToday: Set<string>;
    }>();

    const isIgnoredActivity = (subRaw?: string) => {
      if (!subRaw || !subRaw.trim()) return true;
      const lower = subRaw.trim().toLowerCase();
      return (
        lower === 'upacara' ||
        lower === 'upacara bendera' ||
        lower === 'senam' ||
        lower === 'apel' ||
        lower === 'istirahat' ||
        lower === 'bimbingan wali kelas'
      );
    };

    const registerSubjectTeacher = (rawSubj?: string, rawTeacherName?: string, day?: string, jamKe?: string) => {
      if (!rawSubj || isIgnoredActivity(rawSubj)) return;
      const canonicalSubj = toMasterSubjectName(rawSubj.trim(), masterCurriculumSubjects);
      const normKey = normalizeSubject(canonicalSubj).toLowerCase();
      if (!normKey) return;

      if (!subjectEntriesMap.has(normKey)) {
        subjectEntriesMap.set(normKey, {
          subject: canonicalSubj,
          teacherNames: new Set<string>(),
          scheduleDays: new Set<string>(),
          jamKeToday: new Set<string>()
        });
      }
      const entry = subjectEntriesMap.get(normKey)!;
      if (rawTeacherName && rawTeacherName.trim()) {
        entry.teacherNames.add(rawTeacherName.trim());
      }
      if (day && day.trim()) {
        entry.scheduleDays.add(day.trim());
        if (day.trim().toLowerCase() === selectedDayName.toLowerCase() && jamKe && jamKe.trim()) {
          entry.jamKeToday.add(jamKe.trim());
        }
      }
    };

    // A. Ambil guru mapel yang memiliki jadwal mengajar di kelas ini pada HARI TERPILIH (selectedDayName)
    (classSchedules || []).forEach(sched => {
      const isSameClass = (sched.className || '').trim().toLowerCase() === targetClassNorm;
      const isSameDay = (sched.day || '').trim().toLowerCase() === selectedDayName.toLowerCase();
      if (isSameClass && isSameDay) {
        registerSubjectTeacher(sched.subject, sched.teacherName, sched.day, sched.jamKe);
      }
    });

    // A2. Sertakan juga guru mapel yang sudah melakukan absensi pada tanggal tersebut (dari subjectNotes maupun jurnal KBM)
    rawDateClassLogs.forEach(l => {
      if (Array.isArray(l.subjectNotes)) {
        l.subjectNotes.forEach((sn: any) => {
          if (sn && sn.subject && !isIgnoredActivity(sn.subject)) {
            registerSubjectTeacher(sn.subject, sn.teacherName, selectedDayName);
          }
        });
      }
    });
    dateClassJournals.forEach((j: any) => {
      if (j && j.subject && !isIgnoredActivity(j.subject)) {
        registerSubjectTeacher(j.subject, j.teacherName, selectedDayName, j.jamKe);
      }
    });

    // B. Lengkapi nama guru hanya untuk mapel yang memang terdaftar hari ini tetapi belum terisi nama gurunya
    const allTeachersPool = [
      ...(subjectTeachers || []),
      ...(homerooms || [])
    ];

    allTeachersPool.forEach((t: any) => {
      if (!t) return;
      const tName = (t.name || '').trim();
      const tSubjects: string[] = [];
      if (t.subject && typeof t.subject === 'string') tSubjects.push(t.subject);
      if (Array.isArray(t.subjects)) tSubjects.push(...t.subjects);

      tSubjects.forEach(sub => {
        if (!sub || isIgnoredActivity(sub)) return;
        const canonicalSubj = toMasterSubjectName(sub.trim(), masterCurriculumSubjects);
        const normKey = normalizeSubject(canonicalSubj).toLowerCase();
        const existingEntry = subjectEntriesMap.get(normKey);
        if (existingEntry && existingEntry.teacherNames.size === 0 && tName) {
          existingEntry.teacherNames.add(tName);
        }
      });
    });

    // C. Evaluasi status Sudah/Belum absen pada selectedDate untuk masing-masing guru mapel
    const subjectItems: SubjectTeacherStatusItem[] = Array.from(subjectEntriesMap.entries()).map(([normKey, info]) => {
      const teacherList = Array.from(info.teacherNames);
      const teacherDisplay = teacherList.length > 0 ? teacherList.join(', ') : 'Belum Ditentukan';
      const scheduleDays = Array.from(info.scheduleDays);
      const jamKeToday = Array.from(info.jamKeToday);

      // Cek apakah guru mapel sudah melakukan absensi pada tanggal terpilih (via subjectNotes atau teachingJournals)
      const hasSubjectNoteOnDate = rawDateClassLogs.some(l =>
        Array.isArray(l.subjectNotes) &&
        l.subjectNotes.some((sn: any) => sn?.subject && isSameSubject(sn.subject, info.subject))
      );

      const hasJournalOnDate = dateClassJournals.some((j: any) =>
        j?.subject && isSameSubject(j.subject, info.subject)
      );

      return {
        key: `mapel-${normKey}`,
        roleLabel: `Guru ${info.subject}`,
        subject: info.subject,
        teacherName: teacherDisplay,
        scheduleDays,
        jamKeToday,
        isScheduledToday: true,
        hasAttended: hasSubjectNoteOnDate || hasJournalOnDate,
        isHomeroomRole: false
      };
    });

    // Urutkan berdasarkan jam pelajaran hari ini, lalu berdasarkan nama mapel
    const parseFirstHour = (jams: string[]) => {
      if (!jams || jams.length === 0) return 999;
      const match = jams.join(' ').match(/\d+/);
      return match ? parseInt(match[0], 10) : 999;
    };

    subjectItems.sort((a, b) => {
      const hourDiff = parseFirstHour(a.jamKeToday) - parseFirstHour(b.jamKeToday);
      if (hourDiff !== 0) return hourDiff;
      return a.subject.localeCompare(b.subject, 'id');
    });

    const homeroomItem: SubjectTeacherStatusItem = {
      key: 'homeroom-daily',
      roleLabel: `Wali Kelas (${currentTeacher.className})`,
      subject: 'Absensi Harian Kelas',
      teacherName: currentTeacher.name,
      scheduleDays: [selectedDayName],
      jamKeToday: [],
      isScheduledToday: true,
      hasAttended: isHomeroomDone,
      isHomeroomRole: true
    };

    const allItems = [homeroomItem, ...subjectItems];
    const attendedCount = allItems.filter(i => i.hasAttended).length;
    const pendingCount = allItems.length - attendedCount;

    return {
      selectedDayName,
      isHomeroomDone,
      homeroomItem,
      subjectItems,
      allItems,
      attendedCount,
      pendingCount
    };
  }, [
    selectedDate,
    currentTeacher.className,
    currentTeacher.name,
    attendanceLogs,
    classStudents,
    currentFilteredLogs.length,
    allTeachingJournalsList,
    classSchedules,
    subjectTeachers,
    homerooms,
    masterCurriculumSubjects
  ]);

  // Gabungkan seluruh status & catatan absensi guru mapel per siswa pada tanggal terpilih
  // (dari seluruh log attendanceLogs siswa tersebut + seluruh teachingJournals kelas pada tanggal tersebut)
  const studentSubjectNotesByDateMap = useMemo(() => {
    const resultMap = new Map<string, Array<{ subject: string; teacherName: string; status: string; notes: string }>>();
    const normDate = (selectedDate || '').substring(0, 10);
    const targetClassNorm = (currentTeacher.className || '').trim().toLowerCase();

    // 1. Kumpulkan seluruh log absensi pada tanggal terpilih
    const logsOnDate = attendanceLogs.filter(l => (l.date || '').substring(0, 10) === normDate);

    // 2. Kumpulkan seluruh jurnal KBM nyata pada tanggal terpilih untuk kelas ini
    const sourceJournals = allTeachingJournalsList.length > 0 ? allTeachingJournalsList : teachingJournalsList;
    const journalsOnDateForClass = (sourceJournals || []).filter((j: any) => {
      if (!j) return false;
      const idStr = String(j.id || '').trim();
      const topicStr = String(j.topic || '').trim().toLowerCase();
      const notesStr = String(j.notes || '').trim().toLowerCase();
      if (
        idStr.startsWith('tj-absent-') ||
        topicStr.startsWith('tidak hadir (guru tidak mengisi jurnal kbm') ||
        (notesStr === 'tidak hadir' && (!Array.isArray(j.attendance) || j.attendance.length === 0))
      ) {
        return false;
      }
      const jDate = (j.date || '').substring(0, 10);
      const jClass = (j.className || '').trim().toLowerCase();
      return jDate === normDate && jClass === targetClassNorm;
    });

    // 3. Kumpulkan daftar guru mapel yang sudah melakukan absensi di kelas ini pada tanggal terpilih
    // (sebagai fallback jika ada siswa baru di kelas yang log-nya belum memiliki entri mapel tersebut)
    const classActiveSubjectsMap = new Map<string, { subject: string; teacherName: string }>();
    logsOnDate.forEach(l => {
      const isClassStudent = classStudents.some(s =>
        s.id === l.studentId ||
        (s.nis && s.nis === l.studentId) ||
        (l.studentId && l.studentId.toLowerCase() === s.id.toLowerCase()) ||
        (l.studentName && s.name && l.studentName.trim().toLowerCase() === s.name.trim().toLowerCase())
      );
      if (!isClassStudent || !Array.isArray(l.subjectNotes)) return;
      l.subjectNotes.forEach((sn: any) => {
        if (!sn || !sn.subject) return;
        const canonicalSubj = toMasterSubjectName(sn.subject.trim(), masterCurriculumSubjects);
        const normKey = normalizeSubject(canonicalSubj).toLowerCase();
        if (normKey && !classActiveSubjectsMap.has(normKey)) {
          classActiveSubjectsMap.set(normKey, {
            subject: sn.subject.trim(),
            teacherName: sn.teacherName || ''
          });
        }
      });
    });

    classStudents.forEach(student => {
      const mergedList: Array<{ subject: string; teacherName: string; status: string; notes: string }> = [];

      const upsertSubjectNote = (rawEntry: { subject: string; teacherName?: string; status?: string; notes?: string }, isFallback: boolean = false) => {
        if (!rawEntry || !rawEntry.subject || !rawEntry.subject.trim()) return;
        const cleanSubj = rawEntry.subject.trim();
        const existingIdx = mergedList.findIndex(item => isSameSubject(item.subject, cleanSubj));
        if (existingIdx === -1) {
          mergedList.push({
            subject: cleanSubj,
            teacherName: rawEntry.teacherName || '',
            status: rawEntry.status || 'Hadir',
            notes: rawEntry.notes || ''
          });
        } else if (!isFallback) {
          const cur = mergedList[existingIdx];
          if ((!cur.notes && rawEntry.notes) || (cur.status === 'Hadir' && rawEntry.status && rawEntry.status !== 'Hadir') || (!cur.teacherName && rawEntry.teacherName)) {
            mergedList[existingIdx] = {
              subject: cur.subject,
              teacherName: rawEntry.teacherName || cur.teacherName,
              status: (cur.status === 'Hadir' && rawEntry.status) ? rawEntry.status : cur.status,
              notes: rawEntry.notes || cur.notes
            };
          }
        }
      };

      // A. Ambil dari seluruh log attendanceLogs yang cocok dengan siswa ini pada tanggal terpilih
      const studentLogs = logsOnDate.filter(log =>
        log.studentId === student.id ||
        (student.nis && log.studentId === student.nis) ||
        (log.studentId && log.studentId.toLowerCase() === student.id.toLowerCase()) ||
        (log.studentName && student.name && log.studentName.trim().toLowerCase() === student.name.trim().toLowerCase() &&
          (!log.className || log.className.trim().toLowerCase() === targetClassNorm))
      );

      studentLogs.forEach(log => {
        if (Array.isArray(log.subjectNotes)) {
          log.subjectNotes.forEach((sn: any) => {
            if (sn && sn.subject) {
              upsertSubjectNote({
                subject: sn.subject,
                teacherName: sn.teacherName || '',
                status: sn.status || 'Hadir',
                notes: sn.notes || ''
              }, false);
            }
          });
        }
      });

      // B. Gabungkan dari seluruh jurnal KBM kelas pada tanggal terpilih
      journalsOnDateForClass.forEach((j: any) => {
        if (!j || !j.subject) return;
        const attList = Array.isArray(j.attendance) ? j.attendance : [];
        const matchedAtt = attList.find((a: any) =>
          a &&
          (a.studentId === student.id ||
            (student.nis && a.studentId === student.nis) ||
            (a.studentId && a.studentId.toLowerCase() === student.id.toLowerCase()) ||
            (a.studentName && student.name && a.studentName.trim().toLowerCase() === student.name.trim().toLowerCase()))
        );
        if (matchedAtt) {
          upsertSubjectNote({
            subject: j.subject,
            teacherName: j.teacherName || '',
            status: matchedAtt.status || 'Hadir',
            notes: matchedAtt.notes || ''
          }, false);
        } else if (attList.length > 0) {
          // Guru mapel sudah melakukan absensi pada kelas ini di tanggal tersebut
          upsertSubjectNote({
            subject: j.subject,
            teacherName: j.teacherName || '',
            status: 'Hadir',
            notes: ''
          }, true);
        }
      });

      // C. Pastikan jika guru mapel sudah tercatat mengabsen kelas ini pada tanggal tersebut, status tetap tampil konsisten
      classActiveSubjectsMap.forEach(activeSub => {
        upsertSubjectNote({
          subject: activeSub.subject,
          teacherName: activeSub.teacherName,
          status: 'Hadir',
          notes: ''
        }, true);
      });

      resultMap.set(student.id, mergedList);
    });

    return resultMap;
  }, [
    selectedDate,
    currentTeacher.className,
    attendanceLogs,
    classStudents,
    allTeachingJournalsList,
    teachingJournalsList,
    masterCurriculumSubjects
  ]);

  const [recordViewTab, setRecordViewTab] = useState<'form' | 'unrecorded_dates'>('form');
  const [unrecordedMonthFilter, setUnrecordedMonthFilter] = useState<string>('ALL');

  const selectedDateHolidayInfo = useMemo(() => {
    return getIndonesianCalendarHoliday(selectedDate, { includeSunday: true });
  }, [selectedDate]);

  // Hitung daftar tanggal sesuai jadwal yang sudah lewat (date < todayStr) namun Wali Kelas belum mengisi absensi harian siswa
  const unrecordedHomeroomDates = useMemo(() => {
    const className = (currentTeacher.className || '').trim();
    if (!className) return [];

    // 1. Tentukan hari-hari jadwal aktif kelas ini beserta daftar mata pelajarannya
    const dayScheduleSubjectsMap = new Map<string, string[]>();
    classSchedules.forEach(s => {
      if ((s.className || '').trim() === className && s.day) {
        const day = s.day.trim();
        if (!dayScheduleSubjectsMap.has(day)) {
          dayScheduleSubjectsMap.set(day, []);
        }
        const subj = (s.subject || '').trim();
        if (subj && !dayScheduleSubjectsMap.get(day)!.includes(subj)) {
          dayScheduleSubjectsMap.get(day)!.push(subj);
        }
      }
    });

    // Jika kelas belum punya jadwal di classSchedules, fallback Senin-Sabtu
    const activeDayNames = dayScheduleSubjectsMap.size > 0
      ? new Set<string>(Array.from(dayScheduleSubjectsMap.keys()))
      : new Set<string>(['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']);

    // 2. Kumpulkan tanggal di mana Wali Kelas SUDAH melakukan absensi untuk siswa di kelas ini
    const classStudentIds = new Set(classStudents.map(s => s.id));
    const homeroomRecordedDates = new Set<string>();
    const subjectTeacherRecordedCountByDate = new Map<string, Set<string>>();

    attendanceLogs.forEach(log => {
      const logClass = (log.className || '').trim();
      const belongsToClass = logClass === className || (log.studentId && classStudentIds.has(log.studentId));
      if (!belongsToClass || !log.date) return;

      if (isHomeroomAttendanceRecorded(log)) {
        homeroomRecordedDates.add(log.date);
      }

      if (Array.isArray(log.subjectNotes) && log.subjectNotes.length > 0) {
        if (!subjectTeacherRecordedCountByDate.has(log.date)) {
          subjectTeacherRecordedCountByDate.set(log.date, new Set());
        }
        const subSet = subjectTeacherRecordedCountByDate.get(log.date)!;
        log.subjectNotes.forEach(sn => {
          if (sn && sn.subject) subSet.add(sn.subject.trim().toLowerCase());
        });
      }
    });

    const combinedJournals = allTeachingJournalsList.length > 0 ? allTeachingJournalsList : teachingJournalsList;
    combinedJournals.forEach(j => {
      if ((j.className || '').trim() === className && j.date && j.subject && !String(j.id || '').startsWith('tj-absent-')) {
        if (!subjectTeacherRecordedCountByDate.has(j.date)) {
          subjectTeacherRecordedCountByDate.set(j.date, new Set());
        }
        subjectTeacherRecordedCountByDate.get(j.date)!.add(j.subject.trim().toLowerCase());
      }
    });

    // 3. Tentukan rentang tanggal mulai dari awal tahun ajaran / tanggal log absensi sekolah paling awal di semester aktif
    let startDateStr = '2026-07-20';
    attendanceLogs.forEach(l => {
      if (l.date && l.date >= '2026-07-01' && l.date < startDateStr) {
        startDateStr = l.date;
      }
    });
    if (startDateStr >= todayStr) {
      startDateStr = '2026-07-20';
    }

    const dayNamesId = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const monthNamesId = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];

    const results: Array<{
      date: string;
      dayName: string;
      formattedDate: string;
      monthKey: string;
      monthLabel: string;
      scheduledSubjects: string[];
      subjectTeachersRecordedCount: number;
      daysAgo: number;
      holidayInfo: CalendarHolidayInfo | null;
    }> = [];

    const [startY, startM, startD] = startDateStr.split('-').map(Number);
    const [todayY, todayM, todayD] = todayStr.split('-').map(Number);
    if (!startY || !todayY) return [];

    const startUtc = Date.UTC(startY, startM - 1, startD, 12, 0, 0);
    const todayUtc = Date.UTC(todayY, todayM - 1, todayD, 12, 0, 0);
    const oneDayMs = 24 * 60 * 60 * 1000;

    // Iterasi dari kemarin (todayUtc - oneDayMs) mundur ke startUtc (agar terurut terbaru -> terlama)
    for (let curUtc = todayUtc - oneDayMs; curUtc >= startUtc; curUtc -= oneDayMs) {
      const dt = new Date(curUtc);
      const yyyy = dt.getUTCFullYear();
      const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(dt.getUTCDate()).padStart(2, '0');
      const dStr = `${yyyy}-${mm}-${dd}`;
      const dayName = dayNamesId[dt.getUTCDay()];

      if (!activeDayNames.has(dayName)) continue;
      if (homeroomRecordedDates.has(dStr)) continue;

      const monthIdx = dt.getUTCMonth();
      const monthKey = `${yyyy}-${mm}`;
      const monthLabel = `${monthNamesId[monthIdx]} ${yyyy}`;
      const formattedDate = `${dayName}, ${dt.getUTCDate()} ${monthNamesId[monthIdx]} ${yyyy}`;
      const scheduledSubjects = dayScheduleSubjectsMap.get(dayName) || [];
      const subjectTeachersRecordedCount = subjectTeacherRecordedCountByDate.get(dStr)?.size || 0;
      const daysAgo = Math.round((todayUtc - curUtc) / oneDayMs);
      const holidayInfo = getIndonesianCalendarHoliday(dStr, { includeSunday: true });

      results.push({
        date: dStr,
        dayName,
        formattedDate,
        monthKey,
        monthLabel,
        scheduledSubjects,
        subjectTeachersRecordedCount,
        daysAgo,
        holidayInfo,
      });
    }

    return results;
  }, [
    currentTeacher.className,
    classSchedules,
    classStudents,
    attendanceLogs,
    allTeachingJournalsList,
    teachingJournalsList,
    todayStr
  ]);

  const unrecordedStatsSummary = useMemo(() => {
    let holidayCount = 0;
    let activeSchoolDayCount = 0;
    unrecordedHomeroomDates.forEach(item => {
      if (item.holidayInfo) {
        holidayCount += 1;
      } else {
        activeSchoolDayCount += 1;
      }
    });
    return {
      total: unrecordedHomeroomDates.length,
      holidayCount,
      activeSchoolDayCount,
    };
  }, [unrecordedHomeroomDates]);

  const unrecordedMonthsList = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number; holidayCount: number }>();
    unrecordedHomeroomDates.forEach(item => {
      const existing = map.get(item.monthKey);
      if (existing) {
        existing.count += 1;
        if (item.holidayInfo) existing.holidayCount += 1;
      } else {
        map.set(item.monthKey, {
          key: item.monthKey,
          label: item.monthLabel,
          count: 1,
          holidayCount: item.holidayInfo ? 1 : 0,
        });
      }
    });
    return Array.from(map.values());
  }, [unrecordedHomeroomDates]);

  const filteredUnrecordedHomeroomDates = useMemo(() => {
    if (unrecordedMonthFilter === 'ALL') return unrecordedHomeroomDates;
    return unrecordedHomeroomDates.filter(item => item.monthKey === unrecordedMonthFilter);
  }, [unrecordedHomeroomDates, unrecordedMonthFilter]);

  const handleJumpToUnrecordedDate = (dateStr: string) => {
    setSelectedDate(dateStr);
    setActiveSubTab('record');
    setRecordViewTab('form');
    setTimeout(() => {
      const formEl = document.getElementById('lembar-absensi-harian-form');
      if (formEl) {
        formEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 80);
  };

  // Filtered Student Development Logs
  const filteredDevLogs = useMemo(() => {
    return devLogsList.filter(log => {
      const matchSearch = log.studentName.toLowerCase().includes(devLogSearch.toLowerCase()) || 
                          log.notes.toLowerCase().includes(devLogSearch.toLowerCase());
      const matchCategory = devLogFilterCategory === 'All' || log.category === devLogFilterCategory;
      return matchSearch && matchCategory;
    });
  }, [devLogsList, devLogSearch, devLogFilterCategory]);

  // Filtered Infraction Logs
  const filteredInfractionLogs = useMemo(() => {
    return infractionList.filter(log => {
      const matchSearch = log.studentName.toLowerCase().includes(infSearch.toLowerCase()) || 
                          log.infractionType.toLowerCase().includes(infSearch.toLowerCase()) ||
                          log.actionTaken.toLowerCase().includes(infSearch.toLowerCase()) ||
                          (log.location && log.location.toLowerCase().includes(infSearch.toLowerCase()));
      const matchStatus = infFilterStatus === 'All' || log.resolutionStatus === infFilterStatus;
      return matchSearch && matchStatus;
    });
  }, [infractionList, infSearch, infFilterStatus]);

  // Tabel Komulatif Poin Pelanggaran Siswa Kelas Wali Kelas (sampai Predikat / Bahaya, tanpa Tindakan Advokasi BK)
  const cumulativeClassInfractions = useMemo(() => {
    const map: Record<
      string,
      {
        id: string;
        name: string;
        nis: string;
        className: string;
        points: number;
        count: number;
        list: StudentInfractionLog[];
      }
    > = {};

    infractionList.forEach(log => {
      const matchedSt = classStudents.find(
        s =>
          s.id === log.studentId ||
          (s.nis && s.nis === log.studentId) ||
          s.name.trim().toLowerCase() === String(log.studentName || '').trim().toLowerCase()
      );
      const key = matchedSt ? matchedSt.id : String(log.studentId || log.studentName || '');
      if (!key) return;
      if (!map[key]) {
        map[key] = {
          id: key,
          name: matchedSt ? matchedSt.name : log.studentName,
          nis: matchedSt?.nis || log.studentId || '-',
          className: matchedSt?.class || log.className || currentTeacher.className,
          points: 0,
          count: 0,
          list: []
        };
      }
      map[key].points = Number((map[key].points + (Number(log.points) || 0)).toFixed(2));
      if ((Number(log.points) || 0) > 0) {
        map[key].count++;
      }
      map[key].list.push(log);
    });

    Object.values(map).forEach(st => {
      if (st.points < 0) st.points = 0;
      st.list = sortInfractionRulesNaturalHomeroom(st.list);
    });

    return Object.values(map)
      .filter(st => {
        if (!infSearch.trim()) return true;
        const term = infSearch.toLowerCase();
        return (
          st.name.toLowerCase().includes(term) ||
          st.nis.toLowerCase().includes(term) ||
          st.list.some(l => l.infractionType.toLowerCase().includes(term))
        );
      })
      .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  }, [infractionList, classStudents, currentTeacher.className, infSearch]);

  // Filtered Counseling Logs
  const filteredCounselingLogs = useMemo(() => {
    return counselingList.filter(log => {
      const matchSearch = log.studentName.toLowerCase().includes(counSearch.toLowerCase()) || 
                          log.topic.toLowerCase().includes(counSearch.toLowerCase()) ||
                          log.actionPlan.toLowerCase().includes(counSearch.toLowerCase()) ||
                          log.result.toLowerCase().includes(counSearch.toLowerCase());
      return matchSearch;
    });
  }, [counselingList, counSearch]);

  // Filtered Announcements
  const filteredAnnouncements = useMemo(() => {
    return announcementsList.filter(log => {
      const matchSearch = log.title.toLowerCase().includes(annSearch.toLowerCase()) || 
                          log.content.toLowerCase().includes(annSearch.toLowerCase()) ||
                          log.targetRecipient.toLowerCase().includes(annSearch.toLowerCase());
      return matchSearch;
    });
  }, [announcementsList, annSearch]);

  // Filtered Rapat / Koordinasi Logs
  const filteredMeetings = useMemo(() => {
    return meetingsList.filter(log => {
      const matchSearch = log.meetingType.toLowerCase().includes(meetSearch.toLowerCase()) || 
                          log.attendees.toLowerCase().includes(meetSearch.toLowerCase()) ||
                          log.agenda.toLowerCase().includes(meetSearch.toLowerCase()) ||
                          log.followUp.toLowerCase().includes(meetSearch.toLowerCase());
      return matchSearch;
    });
  }, [meetingsList, meetSearch]);

  // Copy WhatsApp Reminder for parents regarding outstanding bills
  const copyWaReminder = (student: Student, unpaidBills: SppBill[], unpaidMisc: MiscBill[] = []) => {
    const formattedSavings = new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(student.savingsBalance || 0);

    const totalUnpaid = unpaidBills.reduce((acc, curr) => acc + curr.amount, 0);
    const formattedUnpaid = new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(totalUnpaid);

    const totalUnpaidMisc = unpaidMisc.reduce((acc, curr) => acc + getMiscBillRemainingAmount(curr), 0);
    const formattedUnpaidMisc = new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(totalUnpaidMisc);

    const totalAllUnpaid = totalUnpaid + totalUnpaidMisc;
    const formattedAllUnpaid = new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(totalAllUnpaid);

    const monthsStr = sortSppBills(unpaidBills).map(b => `${b.month} ${b.year}`).join(', ');
    const fmtIdrShort = (val: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(val || 0);
    const miscsStr = unpaidMisc.map(b => {
      const paid = getMiscBillPaidAmount(b);
      const rem = getMiscBillRemainingAmount(b);
      return paid > 0
        ? `${b.title} (Sisa ${fmtIdrShort(rem)} dari ${fmtIdrShort(b.amount)})`
        : `${b.title} (${fmtIdrShort(rem)})`;
    }).join(', ');
    const schoolName = schoolIdentity?.name || "SMP Maarif";

    let billDetails = '';
    if (unpaidBills.length > 0) {
      billDetails += `\n*Tunggakan SPP Belum Lunas:* ${formattedUnpaid} (${monthsStr})`;
    }
    if (unpaidMisc.length > 0) {
      billDetails += `\n*Tunggakan Iuran Lain-lain:* ${formattedUnpaidMisc} (${miscsStr})`;
    }
    if (unpaidBills.length > 0 && unpaidMisc.length > 0) {
      billDetails += `\n*Total Seluruh Tunggakan:* ${formattedAllUnpaid}`;
    }

    const text = `Assalamualaikum Wr. Wb. Bapak/Ibu Wali Murid dari *${student.name}* (NIS: *${student.nis}*).

Kami dari pihak Wali Kelas *${currentTeacher.className}* ${schoolName} ingin menginfokan bahwa saat ini terdapat tagihan siswa yang belum dilunasi dengan rincian sebagai berikut:
${billDetails}
*Saldo Tabungan Saat Ini:* ${formattedSavings}

Bapak/Ibu dapat melakukan pelunasan tagihan ini secara online via Portal Pembayaran Siswa, atau dengan menyetorkan secara tunai melalui staf sekolah / teller keuangan.

Terima kasih banyak atas perhatian, kerja sama, dan support Bapak/Ibu sekalian.
Wassalamualaikum Wr. Wb.

-- Hormat kami,
*${currentTeacher.name}*
(Wali Kelas ${currentTeacher.className})`;

    navigator.clipboard.writeText(text);
    setCopiedStudentId(student.id);
    setTimeout(() => {
      setCopiedStudentId(null);
    }, 2000);
  };

  // Memoized Attendance Recap calculation in selected duration
  const rekapData = useMemo(() => {
    const startDate = rekapStartDate || getFirstDayOfMonth();
    const endDate = rekapEndDate || todayStr;

    return (classStudents || []).filter(Boolean).map((student, idx) => {
      // Filter logs for this student within date range (only Wali Kelas daily attendance logs)
      const sLogs = (attendanceLogs || []).filter(l => {
        if (!l || !isHomeroomAttendanceRecorded(l)) return false;
        const isStudentMatch = 
          (student.id && l.studentId === student.id) || 
          (student.nis && l.studentId === student.nis) || 
          (l.studentId && student.id && l.studentId.toLowerCase() === student.id.toLowerCase());
        if (!isStudentMatch) return false;

        let logDate = l.date ? l.date.substring(0, 10) : '';
        if (logDate.includes('/')) {
          const parts = logDate.split('/');
          if (parts.length === 3 && parts[2].length === 4) {
            logDate = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
          }
        }
        if (startDate && logDate < startDate) return false;
        if (endDate && logDate > endDate) return false;
        return true;
      });

      const countHadir = sLogs.filter(l => l.status === 'Hadir').length;
      const countTerlambat = sLogs.filter(l => l.status === 'Terlambat').length;
      const countSakit = sLogs.filter(l => l.status === 'Sakit').length;
      const countIzin = sLogs.filter(l => l.status === 'Izin').length;
      const countAlpa = sLogs.filter(l => l.status === 'Alpa').length;
      const totalDays = sLogs.length;

      // Rate of attendance (hadir and terlambat ratio of total sessions logged)
      const attendanceRate = totalDays > 0 
        ? Math.round(((countHadir + countTerlambat) / totalDays) * 100) 
        : 100;

      return {
        index: idx + 1,
        student,
        hadir: countHadir,
        terlambat: countTerlambat,
        sakit: countSakit,
        izin: countIzin,
        alpa: countAlpa,
        total: totalDays,
        rate: attendanceRate
      };
    });
  }, [classStudents, attendanceLogs, rekapStartDate, rekapEndDate]);

  const filteredRekapData = useMemo(() => {
    let list = rekapData || [];
    if (rekapStatusFilter !== 'all') {
      list = list.filter(r => {
        if (!r) return false;
        if (rekapStatusFilter === 'Hadir') return r.hadir > 0;
        if (rekapStatusFilter === 'Sakit') return r.sakit > 0;
        if (rekapStatusFilter === 'Izin') return r.izin > 0;
        if (rekapStatusFilter === 'Alpa') return r.alpa > 0;
        if (rekapStatusFilter === 'Terlambat') return r.terlambat > 0;
        return true;
      });
    }

    const sorted = [...list].sort((a, b) => {
      if (!a || !b) return 0;
      const compareClasses = (clsA: string = '', clsB: string = '') => {
        return clsA.localeCompare(clsB, 'id', { numeric: true, sensitivity: 'base' });
      };

      let valA: any = a[rekapSortBy];
      let valB: any = b[rekapSortBy];

      if (rekapSortBy === 'name') {
        const classA = a.student?.class || (a.student as any)?.className || '';
        const classB = b.student?.class || (b.student as any)?.className || '';
        const classComp = compareClasses(classA, classB);
        if (classComp !== 0) {
          return rekapSortOrder === 'asc' ? classComp : -classComp;
        }
        valA = a.student?.name || '';
        valB = b.student?.name || '';
        return rekapSortOrder === 'asc'
          ? valA.localeCompare(valB, 'id', { sensitivity: 'base' })
          : valB.localeCompare(valA, 'id', { sensitivity: 'base' });
      }

      if (valA === undefined || valA === null) valA = 0;
      if (valB === undefined || valB === null) valB = 0;

      if (valA === valB) {
        const classA = a.student?.class || (a.student as any)?.className || '';
        const classB = b.student?.class || (b.student as any)?.className || '';
        const classComp = compareClasses(classA, classB);
        if (classComp !== 0) return classComp;
        return (a.student?.name || '').localeCompare(b.student?.name || '', 'id', { sensitivity: 'base' });
      }

      return rekapSortOrder === 'desc' ? valB - valA : valA - valB;
    });

    return sorted.map((item, idx) => ({
      ...item,
      index: idx + 1
    }));
  }, [rekapData, rekapStatusFilter, rekapSortBy, rekapSortOrder]);

  // PDF Rekapitulasi Presensi Function
  const downloadPdfRekap = () => {
    const totalHadirClass = rekapData.reduce((acc, r) => acc + r.hadir, 0);
    const totalTerlambatClass = rekapData.reduce((acc, r) => acc + r.terlambat, 0);
    const totalSakitClass = rekapData.reduce((acc, r) => acc + r.sakit, 0);
    const totalIzinClass = rekapData.reduce((acc, r) => acc + r.izin, 0);
    const totalAlpaClass = rekapData.reduce((acc, r) => acc + r.alpa, 0);
    const totalPencatatanClass = rekapData.reduce((acc, r) => acc + r.total, 0);
    const avgRateClass = rekapData.length > 0
      ? Math.round(rekapData.reduce((acc, r) => acc + r.rate, 0) / rekapData.length)
      : 0;

    const schoolNameUpper = (schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN").toUpperCase();
    const schoolAddress = schoolIdentity?.address || "Jl. Niaga No. 05 Pandaan, Pasuruan";
    const schoolPhone = schoolIdentity?.phone || "(0343) 631456";
    const principalName = schoolIdentity?.principal || "H. Ahmad Fuad, S.Pd, M.PdI";

    const printWin = window.open("", "_blank");
    if (!printWin) return;

    let rowsHtml = '';
    rekapData.forEach((row, idx) => {
      rowsHtml += `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td style="text-align:center; font-family:monospace;">${row.student.nis || '-'}</td>
          <td style="text-align:left; font-weight:bold;">${row.student.name}</td>
          <td style="text-align:center;">${currentTeacher.className}</td>
          <td style="text-align:center; color:#16a34a; font-weight:bold;">${row.hadir}</td>
          <td style="text-align:center; color:#ca8a04;">${row.terlambat}</td>
          <td style="text-align:center; color:#2563eb;">${row.sakit}</td>
          <td style="text-align:center; color:#7c3aed;">${row.izin}</td>
          <td style="text-align:center; color:#db2777;">${row.alpa}</td>
          <td style="text-align:center; font-weight:bold;">${row.total}</td>
          <td style="text-align:center; font-weight:bold; color:#0f766e;">${row.rate}%</td>
        </tr>
      `;
    });

    printWin.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Rekap Presensi Kelas ${currentTeacher.className} (${rekapStartDate} - ${rekapEndDate})</title>
          <style>
            @page { size: A4 landscape; margin: 12mm; }
            body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 15px; color: #1e293b; font-size: 11px; line-height: 1.4; }
            .header-school { text-align: center; border-bottom: 3px double #0f172a; padding-bottom: 10px; margin-bottom: 15px; }
            .school-title { font-size: 18px; font-weight: 900; color: #15803d; letter-spacing: 0.5px; }
            .school-meta { font-size: 10px; color: #475569; margin-top: 2px; }
            .doc-title { text-align: center; font-size: 13px; font-weight: 800; text-transform: uppercase; margin-bottom: 12px; color: #0f172a; text-decoration: underline; }
            .meta-table { width: 100%; margin-bottom: 12px; border-collapse: collapse; font-size: 11px; }
            .meta-table td { padding: 3px 0; }
            .data-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 10.5px; }
            .data-table th, .data-table td { border: 1px solid #64748b; padding: 6px 8px; }
            .data-table th { background-color: #1e293b; color: #ffffff; font-weight: 700; text-transform: uppercase; font-size: 9.5px; }
            .data-table tbody tr:nth-child(even) { background-color: #f8fafc; }
            .summary-row { background-color: #e2e8f0 !important; font-weight: bold; }
            .summary-row td { border-top: 2px solid #0f172a; }
            .signatures { width: 100%; margin-top: 30px; page-break-inside: avoid; }
            .signatures td { text-align: center; width: 50%; vertical-align: top; }
          </style>
        </head>
        <body>
          ${schoolIdentity?.letterhead ? `
            <div style="width: 100%; text-align: center; margin-bottom: 15px; border-bottom: 2px solid #0f172a; padding-bottom: 6px;">
              <img src="${schoolIdentity.letterhead}" style="width: 100%; height: auto; display: block;" />
            </div>
          ` : `
            <div class="header-school">
              <div class="school-title">${schoolNameUpper}</div>
              <div class="school-meta">Alamat: ${schoolAddress} | Telepon: ${schoolPhone}</div>
            </div>
          `}

          <div class="doc-title">REKAPITULASI PRESENSI KEHADIRAN SISWA</div>

          <table class="meta-table">
            <tr>
              <td style="width: 12%; font-weight: bold;">Kelas</td>
              <td style="width: 38%;">: <strong>${currentTeacher.className}</strong></td>
              <td style="width: 15%; font-weight: bold;">Rentang Waktu</td>
              <td style="width: 35%;">: ${rekapStartDate} s.d. ${rekapEndDate}</td>
            </tr>
            <tr>
              <td style="font-weight: bold;">Wali Kelas</td>
              <td>: ${currentTeacher.name}</td>
              <td style="font-weight: bold;">Tanggal Cetak</td>
              <td>: ${new Date().toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' })}</td>
            </tr>
          </table>

          <table class="data-table">
            <thead>
              <tr>
                <th style="width: 35px;">No</th>
                <th style="width: 80px;">NIS</th>
                <th>Nama Siswa</th>
                <th style="width: 50px;">Kelas</th>
                <th style="width: 65px;">Hadir (H)</th>
                <th style="width: 75px;">Terlambat (T)</th>
                <th style="width: 65px;">Sakit (S)</th>
                <th style="width: 65px;">Izin (I)</th>
                <th style="width: 65px;">Alpa (A)</th>
                <th style="width: 70px;">Total Hari</th>
                <th style="width: 75px;">Kehadiran</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
              <tr class="summary-row">
                <td colspan="4" style="text-align: right; padding-right: 12px;">TOTAL / RATA-RATA KELAS</td>
                <td style="text-align: center; color: #16a34a;">${totalHadirClass}</td>
                <td style="text-align: center; color: #ca8a04;">${totalTerlambatClass}</td>
                <td style="text-align: center; color: #2563eb;">${totalSakitClass}</td>
                <td style="text-align: center; color: #7c3aed;">${totalIzinClass}</td>
                <td style="text-align: center; color: #db2777;">${totalAlpaClass}</td>
                <td style="text-align: center;">${totalPencatatanClass}</td>
                <td style="text-align: center; color: #0f766e;">${avgRateClass}%</td>
              </tr>
            </tbody>
          </table>

          <table class="signatures">
            <tr>
              <td>
                Mengetahui,<br/>
                Kepala Sekolah
                <div style="height: 60px;"></div>
                <strong><u>${principalName}</u></strong>
              </td>
              <td>
                Pasuruan, ${new Date().toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' })}<br/>
                Wali Kelas ${currentTeacher.className}
                <div style="height: 60px;"></div>
                <strong><u>${currentTeacher.name}</u></strong>
              </td>
            </tr>
          </table>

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

  // Excel (.xls format with clean XML and styles optimized for Microsoft Excel)
  const downloadExcelRekap = () => {
    const totalHadirClass = rekapData.reduce((acc, r) => acc + r.hadir, 0);
    const totalTerlambatClass = rekapData.reduce((acc, r) => acc + r.terlambat, 0);
    const totalSakitClass = rekapData.reduce((acc, r) => acc + r.sakit, 0);
    const totalIzinClass = rekapData.reduce((acc, r) => acc + r.izin, 0);
    const totalAlpaClass = rekapData.reduce((acc, r) => acc + r.alpa, 0);
    const totalPencatatanClass = rekapData.reduce((acc, r) => acc + r.total, 0);
    const avgRateClass = rekapData.length > 0
      ? Math.round(rekapData.reduce((acc, r) => acc + r.rate, 0) / rekapData.length)
      : 0;

    const schoolNameUpper = (schoolIdentity?.name || 'SMP MAARIF NU PANDAAN').toUpperCase();

    let excelHtml = `
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<!--[if gte mso 9]>
<xml>
  <x:ExcelWorkbook>
    <x:ExcelWorksheets>
      <x:ExcelWorksheet>
        <x:Name>Rekap Presensi</x:Name>
        <x:WorksheetOptions>
          <x:DisplayGridlines/>
        </x:WorksheetOptions>
      </x:ExcelWorksheet>
    </x:ExcelWorksheets>
  </x:ExcelWorkbook>
</xml>
<![endif]-->
<style>
  body {
    font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
    color: #1e293b;
  }
  .title-school {
    font-size: 15pt;
    font-weight: bold;
    color: #15803d; /* Emerald-700 green */
    text-align: left;
    height: 30px;
  }
  .title-report {
    font-size: 11pt;
    font-weight: bold;
    color: #334155;
    text-align: left;
    height: 22px;
  }
  .meta-label {
    font-size: 9pt;
    font-weight: bold;
    color: #475569;
    height: 18px;
  }
  .meta-value {
    font-size: 9pt;
    color: #0f172a;
    height: 18px;
  }
  .th-header {
    background-color: #1e293b; /* Slate-800 */
    color: #ffffff;
    font-weight: bold;
    font-size: 9.5pt;
    text-align: center;
    border: 1px solid #cbd5e1;
    height: 28px;
    vertical-align: middle;
  }
  .td-data {
    font-size: 9.5pt;
    border: 1px solid #e2e8f0;
    height: 22px;
    vertical-align: middle;
    padding: 2px 6px;
  }
  .td-center {
    text-align: center;
  }
  .td-left {
    text-align: left;
  }
  .zebra-even {
    background-color: #f8fafc; /* Slate-50 zebra pattern */
  }
  .summary-row {
    background-color: #f1f5f9; /* Slate-100 */
    font-weight: bold;
    font-size: 9.5pt;
    height: 24px;
  }
</style>
</head>
<body>
  <table>
    <!-- Header identity info block -->
    <tr>
      <td colspan="11" class="title-school">${schoolNameUpper}</td>
    </tr>
    <tr>
      <td colspan="11" class="title-report">LAPORAN REKAPITULASI PRESENSI KEHADIRAN SISWA</td>
    </tr>
    <tr>
      <td colspan="11" style="height: 6px;"></td>
    </tr>
    
    <!-- Meta/Context Details -->
    <tr>
      <td colspan="2" class="meta-label">Kelas:</td>
      <td colspan="9" class="meta-value">${currentTeacher.className}</td>
    </tr>
    <tr>
      <td colspan="2" class="meta-label">Wali Kelas:</td>
      <td colspan="9" class="meta-value">${currentTeacher.name}</td>
    </tr>
    <tr>
      <td colspan="2" class="meta-label">Rentang Waktu:</td>
      <td colspan="9" class="meta-value">${rekapStartDate} s.d. ${rekapEndDate}</td>
    </tr>
    <tr>
      <td colspan="2" class="meta-label">Tanggal Ekspor:</td>
      <td colspan="9" class="meta-value">${new Date().toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' })} WIB</td>
    </tr>
    <tr>
      <td colspan="11" style="height: 12px;"></td>
    </tr>

    <!-- Table Grid Heads -->
    <thead>
      <tr>
        <th class="th-header" style="width: 40px; background-color: #334155;">No</th>
        <th class="th-header" style="width: 100px; background-color: #334155;">NIS</th>
        <th class="th-header" style="width: 250px; background-color: #334155;">Nama Siswa</th>
        <th class="th-header" style="width: 70px; background-color: #334155;">Kelas</th>
        <th class="th-header" style="width: 85px; background-color: #16a34a;">Hadir (H)</th>
        <th class="th-header" style="width: 90px; background-color: #ca8a04;">Terlambat (T)</th>
        <th class="th-header" style="width: 85px; background-color: #2563eb;">Sakit (S)</th>
        <th class="th-header" style="width: 85px; background-color: #7c3aed;">Izin (I)</th>
        <th class="th-header" style="width: 90px; background-color: #db2777;">Alpa (A)</th>
        <th class="th-header" style="width: 100px; background-color: #475569;">Total Hari</th>
        <th class="th-header" style="width: 100px; background-color: #0f766e;">Persentase</th>
      </tr>
    </thead>
    <tbody>
`;

    rekapData.forEach((row, idx) => {
      const isEven = idx % 2 === 1;
      const zebraClass = isEven ? 'zebra-even' : '';
      const percentValue = row.rate / 100;
      
      excelHtml += `
      <tr class="${zebraClass}">
        <td class="td-data td-center">${idx + 1}</td>
        <!-- Force text formatting for NIS so leading zeroes are NOT dropped -->
        <td class="td-data td-center" style="mso-number-format:'@';">${row.student.nis}</td>
        <td class="td-data td-left" style="font-weight: 500;">${row.student.name}</td>
        <td class="td-data td-center">${currentTeacher.className}</td>
        <td class="td-data td-center" style="color: #16a34a; font-weight: bold;">${row.hadir}</td>
        <td class="td-data td-center" style="color: #ca8a04;">${row.terlambat}</td>
        <td class="td-data td-center" style="color: #2563eb;">${row.sakit}</td>
        <td class="td-data td-center" style="color: #7c3aed;">${row.izin}</td>
        <td class="td-data td-center" style="color: #db2777;">${row.alpa}</td>
        <td class="td-data td-center">${row.total}</td>
        <td class="td-data td-center" style="font-weight: bold; mso-number-format:'0%';">${percentValue}</td>
      </tr>
`;
    });

    excelHtml += `
      <!-- Table Footer Summary for Class averages and absolute totals -->
      <tr class="summary-row" style="background-color: #e2e8f0; font-weight: bold;">
        <td colspan="4" class="td-data" style="text-align: right; background-color: #cbd5e1; border-top: 2px solid #475569; padding-right: 12px;">TOTAL / RATA-RATA KELAS</td>
        <td class="td-data td-center" style="color: #16a34a; background-color: #e2e8f0; border-top: 2px solid #475569;">${totalHadirClass}</td>
        <td class="td-data td-center" style="color: #ca8a04; background-color: #e2e8f0; border-top: 2px solid #475569;">${totalTerlambatClass}</td>
        <td class="td-data td-center" style="color: #2563eb; background-color: #e2e8f0; border-top: 2px solid #475569;">${totalSakitClass}</td>
        <td class="td-data td-center" style="color: #7c3aed; background-color: #e2e8f0; border-top: 2px solid #475569;">${totalIzinClass}</td>
        <td class="td-data td-center" style="color: #db2777; background-color: #e2e8f0; border-top: 2px solid #475569;">${totalAlpaClass}</td>
        <td class="td-data td-center" style="background-color: #e2e8f0; border-top: 2px solid #475569;">${totalPencatatanClass}</td>
        <td class="td-data td-center" style="background-color: #cbd5e1; border-top: 2px solid #475569; mso-number-format:'0%';">${avgRateClass / 100}</td>
      </tr>
    </tbody>
  </table>
</body>
</html>
`;

    const blob = new Blob([excelHtml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Rekap_Presensi_Kelas_${currentTeacher.className}_${rekapStartDate}_to_${rekapEndDate}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Memoized school / student finance aggregate statistics for this class
  const classFinanceStats = useMemo(() => {
    let totalSavings = 0;
    let totalUnpaidSpp = 0;
    let totalInArrearsCount = 0;
    let totalUnpaidMisc = 0;
    let totalInArrearsMiscCount = 0;

    classStudents.forEach(student => {
      totalSavings += student.savingsBalance || 0;
      
      const sBills = bills.filter(b => b.studentId === student.id && (b.status === 'unpaid' || b.status === 'pending') && isSppBillOverdue(b) && (!isMutationStudent(student) || checkIsBillActiveInHomeroom(b, student.id, bills)));
      const unpaidSum = sBills.reduce((acc, curr) => acc + curr.amount, 0);
      totalUnpaidSpp += unpaidSum;
      if (sBills.length > 0) {
        totalInArrearsCount++;
      }

      const sMiscBills = (miscBills || []).filter(b => b.studentId === student.id && getMiscBillRemainingAmount(b) > 0);
      const unpaidMiscSum = sMiscBills.reduce((acc, curr) => acc + getMiscBillRemainingAmount(curr), 0);
      totalUnpaidMisc += unpaidMiscSum;
      if (sMiscBills.length > 0) {
        totalInArrearsMiscCount++;
      }
    });

    return {
      totalSavings,
      totalUnpaidSpp,
      totalInArrearsCount,
      totalUnpaidMisc,
      totalInArrearsMiscCount
    };
  }, [classStudents, bills, miscBills]);

  if (!currentTeacher) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-sm">
        <Loader2 className="w-8 h-8 text-emerald-600 animate-spin mb-3" />
        <h3 className="font-extrabold text-sm text-slate-800">Menyinkronkan Akun Wali Kelas...</h3>
        <p className="text-xs text-slate-500 mt-1 max-w-sm">Mohon tunggu sebentar, sistem sedang memverifikasi data kelas dari server.</p>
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
    <div id="homeroom-dashboard-root" className="flex flex-col gap-6 pb-24 md:pb-0 animate-fade-in">
      {/* Top Welcome Title Bar */}
      <div className={`bg-gradient-to-r from-emerald-900 to-indigo-950 text-white rounded-2xl p-6 shadow-md border border-emerald-950 relative overflow-hidden animate-fade-in ${
        activeSubTab === 'record' ? 'hidden md:block' : 'hidden'
      }`}>
        {/* Abstract shapes */}
        <div className="absolute right-0 top-0 w-64 h-64 bg-white/5 rounded-full -mr-16 -mt-16 pointer-events-none" />
        <div className="absolute left-1/3 bottom-0 w-48 h-48 bg-emerald-500/5 rounded-full pointer-events-none" />

        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-450/20 text-emerald-300 font-bold text-[10px] w-fit uppercase tracking-widest border border-emerald-500/30">
              <Sparkles size={11} className="text-yellow-400 animate-pulse" /> Portal Wali Kelas Resmi
            </span>
            <h1 className="text-xl md:text-2xl font-black tracking-tight">
              Selamat Bertugas, {currentTeacher.name}!
            </h1>
            <p className="text-xs text-slate-300 max-w-xl">
              Anda berhak mengontrol dan memasukkan rekaman kehadiran harian kelas <strong>{currentTeacher.className}</strong>. Data absensi ini langsung terhubung dengan login dashboard profil murid masing-masing.
            </p>
          </div>

          <div className="flex shrink-0 gap-3 items-center">
            <button
              onClick={onRefresh}
              className="px-3.5 py-1.5 bg-white/10 hover:bg-white/15 border border-white/20 rounded-xl text-xs font-bold transition-all text-white flex items-center gap-1.5 cursor-pointer"
            >
              🔄 Muat Ulang
            </button>
            <button
              onClick={onLogout}
              className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 rounded-xl text-xs font-bold transition-all text-white flex items-center gap-1.5 border border-rose-700 shadow-sm shadow-rose-950 cursor-pointer"
            >
              <LogOut size={13} />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </div>

      {/* Class Overview Cards - Compact & Clean Layout */}
      <div className={`grid grid-cols-2 lg:grid-cols-4 gap-3 animate-fade-in ${
        activeSubTab === 'record' ? 'grid' : 'hidden'
      }`}>
        <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center gap-3 shadow-xs">
          <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-700 shrink-0">
            <Users size={16} className="stroke-[2.5]" />
          </div>
          <div className="min-w-0">
            <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider leading-none">Total Murid</span>
            <span className="block text-sm md:text-base font-black text-slate-800 mt-0.5 whitespace-nowrap">{classStudents.length} Anak</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center gap-3 shadow-xs">
          <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-700 shrink-0">
            <ClipboardCheck size={16} className="stroke-[2.5]" />
          </div>
          <div className="min-w-0">
            <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider leading-none">Hadir Hari Ini</span>
            <span className="block text-sm md:text-base font-black text-slate-800 mt-0.5 whitespace-nowrap">{(stats.hadir + stats.terlambat)} / {stats.total}</span>
            {stats.terlambat > 0 && (
              <span className="block text-[8px] text-purple-600 font-bold leading-none mt-0.5">({stats.terlambat} Tlk)</span>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center gap-3 shadow-xs">
          <div className="p-2.5 rounded-lg bg-amber-50 text-amber-600 shrink-0">
            <Calendar size={16} />
          </div>
          <div className="min-w-0">
            <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider leading-none">Izin & Sakit</span>
            <span className="block text-sm md:text-base font-black text-slate-800 mt-0.5 whitespace-nowrap">{stats.sakit + stats.izin} Anak</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center gap-3 shadow-xs">
          <div className="p-2.5 rounded-lg bg-slate-900 text-white shrink-0">
            <BookOpen size={16} />
          </div>
          <div className="min-w-0">
            <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider leading-none">Total Log</span>
            <span className="block text-sm md:text-base font-black text-emerald-600 mt-0.5 whitespace-nowrap">{classLogs.length} Entri</span>
          </div>
        </div>
      </div>

      {/* Mobile Sub-Navigation Pills (Horizontal Scrollable for Fast Access on Mobile) */}
      <div className="flex md:hidden items-center gap-2 overflow-x-auto pb-1 no-scrollbar select-none">
        {[
          { id: 'record', label: 'Absensi', icon: '📝' },
          { id: 'jadwal', label: 'Jadwal Kelas', icon: '📅', highlight: true },
          { id: 'history', label: 'Jurnal', icon: '📊' },
          { id: 'rekap_absensi', label: 'Rekap', icon: '📉' },
          { id: 'finance', label: 'Keuangan', icon: '💳' },
          { id: 'perkembangan', label: 'Perkembangan', icon: '📈' },
          { id: 'poin_pelanggaran', label: 'Poin Pelanggaran', icon: '⚠️' },
          { id: 'kokurikuler', label: 'Penilaian', icon: '⭐' },
          { id: 'leger_nilai', label: 'Leger Nilai', icon: '📑', highlight: true },
          { id: 'ujian_online', label: 'Buat Soal CBT', icon: '📝', highlight: true },
          { id: 'buku_induk', label: 'Buku Induk', icon: '📗' },
          { id: 'pkg', label: 'PKG', icon: '🎖️' },
          { id: 'profile', label: 'Profil', icon: '👤' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveSubTab(tab.id as any)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition-all cursor-pointer shrink-0 border ${
              activeSubTab === tab.id
                ? tab.highlight
                  ? 'bg-purple-600 text-white border-purple-700 shadow-xs'
                  : 'bg-slate-900 text-white border-slate-900 shadow-xs'
                : tab.highlight
                  ? 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <span>{tab.icon}</span>
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Primary Workspace */}
      <div className="flex flex-col md:flex-row gap-6 items-start relative">
        {/* Left Control Column (Date and Subtabs selector) - Hidden on mobile, controlled via bottom nav */}
        <div
          className={`hidden md:flex flex-col gap-4 shrink-0 transition-all duration-300 ease-in-out print:hidden ${
            isSidebarCollapsed ? "md:w-[68px]" : "md:w-72"
          }`}
        >
          <div
            className={`bg-white border border-slate-200 rounded-2xl shadow-inner flex flex-col text-left overflow-hidden transition-all duration-300 ease-in-out ${
              isSidebarCollapsed ? "p-2.5 gap-2" : "p-4 gap-4"
            }`}
          >
            <div className="flex items-center px-1 pb-2.5 border-b border-slate-100">
              <button
                type="button"
                onClick={() => setIsSidebarCollapsed((prev) => !prev)}
                title={
                  isSidebarCollapsed
                    ? "Tampilkan Teks Side Menu"
                    : "Sembunyikan Teks Side Menu"
                }
                aria-label="Toggle Teks Side Menu"
                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-900 text-slate-700 hover:text-white flex items-center justify-center cursor-pointer transition-all duration-200 shrink-0 shadow-2xs"
              >
                <Menu size={17} />
              </button>
              <div
                className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                  isSidebarCollapsed
                    ? "max-w-0 opacity-0 -translate-x-4 ml-0 pointer-events-none"
                    : "max-w-[190px] opacity-100 translate-x-0 ml-2.5"
                }`}
              >
                <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                  Atur Parameter
                </span>
                <h3 className="text-slate-900 font-extrabold text-xs mt-0.5 truncate">
                  Absensi Kelas {currentTeacher.className}
                </h3>
              </div>
            </div>

            {/* Subtab selection */}
            <div className="flex flex-col gap-1.5 p-1 bg-slate-50 border border-slate-200 rounded-xl overflow-hidden">
              <button
                id="tab-btn-record"
                onClick={() => {
                  setActiveSubTab('record');
                  setRecordViewTab('form');
                }}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ease-in-out flex items-center justify-between whitespace-nowrap overflow-hidden focus:outline-none ${
                  activeSubTab === 'record'
                    ? 'bg-slate-900 text-white shadow-md'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
                title={unrecordedHomeroomDates.length > 0 ? `Pengisian Absensi (${unrecordedHomeroomDates.length} tanggal jadwal lewat belum diabsen)` : 'Pengisian Absensi'}
              >
                <div className="flex items-center min-w-0">
                  <span className="text-sm shrink-0 w-5 text-center relative">
                    📝
                    {isSidebarCollapsed && unrecordedHomeroomDates.length > 0 && (
                      <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white animate-pulse" />
                    )}
                  </span>
                  <span
                    className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                      isSidebarCollapsed
                        ? 'max-w-0 opacity-0 -translate-x-4 ml-0'
                        : 'max-w-[150px] opacity-100 translate-x-0 ml-2'
                    }`}
                  >
                    Pengisian Absensi
                  </span>
                </div>
                {!isSidebarCollapsed && unrecordedHomeroomDates.length > 0 && (
                  <span className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-black shrink-0 ${
                    activeSubTab === 'record'
                      ? 'bg-rose-500 text-white shadow-2xs'
                      : 'bg-rose-100 text-rose-700 border border-rose-200'
                  }`}>
                    {unrecordedHomeroomDates.length}
                  </span>
                )}
              </button>
              <button
                id="tab-btn-jadwal"
                onClick={() => setActiveSubTab('jadwal')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ease-in-out flex items-center whitespace-nowrap overflow-hidden focus:outline-none ${
                  activeSubTab === 'jadwal'
                    ? 'bg-indigo-600 text-white shadow-md'
                    : 'text-indigo-700 bg-indigo-50/60 hover:bg-indigo-100/60'
                }`}
                title="Matriks Jadwal Pelajaran Kelas & Guru"
              >
                <span className="text-sm shrink-0 w-5 text-center">📅</span>
                <span
                  className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                    isSidebarCollapsed
                      ? 'max-w-0 opacity-0 -translate-x-4 ml-0'
                      : 'max-w-[180px] opacity-100 translate-x-0 ml-2'
                  }`}
                >
                  Jadwal Pelajaran
                </span>
              </button>
              <button
                id="tab-btn-history"
                onClick={() => setActiveSubTab('history')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ease-in-out flex items-center whitespace-nowrap overflow-hidden focus:outline-none ${
                  activeSubTab === 'history'
                    ? 'bg-slate-900 text-white shadow-md'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Riwayat Jurnal Kelas"
              >
                <span className="text-sm shrink-0 w-5 text-center">📊</span>
                <span
                  className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                    isSidebarCollapsed
                      ? 'max-w-0 opacity-0 -translate-x-4 ml-0'
                      : 'max-w-[180px] opacity-100 translate-x-0 ml-2'
                  }`}
                >
                  Riwayat Jurnal
                </span>
              </button>
              <button
                id="tab-btn-rekap"
                onClick={() => setActiveSubTab('rekap_absensi')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ease-in-out flex items-center whitespace-nowrap overflow-hidden focus:outline-none ${
                  activeSubTab === 'rekap_absensi'
                    ? 'bg-slate-900 text-white shadow-md'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Rekap Absensi Kelas"
              >
                <span className="text-sm shrink-0 w-5 text-center">📉</span>
                <span
                  className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                    isSidebarCollapsed
                      ? 'max-w-0 opacity-0 -translate-x-4 ml-0'
                      : 'max-w-[180px] opacity-100 translate-x-0 ml-2'
                  }`}
                >
                  Rekap Absensi
                </span>
              </button>
              <button
                id="tab-btn-finance"
                onClick={() => setActiveSubTab('finance')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ease-in-out flex items-center whitespace-nowrap overflow-hidden focus:outline-none ${
                  activeSubTab === 'finance'
                    ? 'bg-slate-900 text-white shadow-md'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Tabungan & Tagihan SPP"
              >
                <span className="text-sm shrink-0 w-5 text-center">💳</span>
                <span
                  className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                    isSidebarCollapsed
                      ? 'max-w-0 opacity-0 -translate-x-4 ml-0'
                      : 'max-w-[180px] opacity-100 translate-x-0 ml-2'
                  }`}
                >
                  Tabungan &amp; SPP
                </span>
              </button>
              <button
                id="tab-btn-perkembangan"
                onClick={() => setActiveSubTab('perkembangan')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ease-in-out flex items-center whitespace-nowrap overflow-hidden focus:outline-none ${
                  activeSubTab === 'perkembangan'
                    ? 'bg-slate-900 text-white shadow-md'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Jurnal Perkembangan Siswa"
              >
                <span className="text-sm shrink-0 w-5 text-center">📈</span>
                <span
                  className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                    isSidebarCollapsed
                      ? 'max-w-0 opacity-0 -translate-x-4 ml-0'
                      : 'max-w-[180px] opacity-100 translate-x-0 ml-2'
                  }`}
                >
                  Jurnal Perkembangan
                </span>
              </button>
              <button
                id="tab-btn-poin-pelanggaran"
                onClick={() => {
                  setActiveSubTab('poin_pelanggaran');
                  fetchInfractions();
                }}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ease-in-out flex items-center whitespace-nowrap overflow-hidden focus:outline-none ${
                  activeSubTab === 'poin_pelanggaran'
                    ? 'bg-rose-600 text-white shadow-md'
                    : 'text-rose-700 bg-rose-50/70 hover:bg-rose-100'
                }`}
                title="Poin Pelanggaran Kelas"
              >
                <span className="text-sm shrink-0 w-5 text-center">⚠️</span>
                <span
                  className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                    isSidebarCollapsed
                      ? 'max-w-0 opacity-0 -translate-x-4 ml-0'
                      : 'max-w-[180px] opacity-100 translate-x-0 ml-2'
                  }`}
                >
                  Poin Pelanggaran
                </span>
              </button>
              <button
                id="tab-btn-profile"
                onClick={() => setActiveSubTab('profile')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ease-in-out flex items-center whitespace-nowrap overflow-hidden focus:outline-none ${
                  activeSubTab === 'profile'
                    ? 'bg-slate-900 text-white shadow-md'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Profil Wali Kelas & Ubah Sandi"
              >
                <span className="text-sm shrink-0 w-5 text-center">👤</span>
                <span
                  className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                    isSidebarCollapsed
                      ? 'max-w-0 opacity-0 -translate-x-4 ml-0'
                      : 'max-w-[180px] opacity-100 translate-x-0 ml-2'
                  }`}
                >
                  Profil &amp; Sandi
                </span>
              </button>

              <button
                id="tab-btn-kokurikuler"
                onClick={() => setActiveSubTab('kokurikuler')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ease-in-out flex items-center whitespace-nowrap overflow-hidden focus:outline-none ${
                  activeSubTab === 'kokurikuler'
                    ? 'bg-purple-600 text-white shadow-md'
                    : 'text-purple-700 bg-purple-50 hover:bg-purple-100'
                }`}
                title="Penilaian Kelas Binaan"
              >
                <span className="text-sm shrink-0 w-5 text-center">⭐</span>
                <span
                  className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                    isSidebarCollapsed
                      ? 'max-w-0 opacity-0 -translate-x-4 ml-0'
                      : 'max-w-[180px] opacity-100 translate-x-0 ml-2'
                  }`}
                >
                  Penilaian
                </span>
              </button>

              <button
                id="tab-btn-leger-nilai"
                onClick={() => setActiveSubTab('leger_nilai')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ease-in-out flex items-center whitespace-nowrap overflow-hidden focus:outline-none ${
                  activeSubTab === 'leger_nilai'
                    ? 'bg-emerald-600 text-white shadow-md'
                    : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                }`}
                title="Leger Nilai Kelas Binaan (Export Excel Rapi & PDF)"
              >
                <span className="text-sm shrink-0 w-5 text-center">📑</span>
                <span
                  className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                    isSidebarCollapsed
                      ? 'max-w-0 opacity-0 -translate-x-4 ml-0'
                      : 'max-w-[180px] opacity-100 translate-x-0 ml-2'
                  }`}
                >
                  Leger Nilai
                </span>
              </button>

              <button
                id="tab-btn-ujian-online"
                onClick={() => setActiveSubTab('ujian_online')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ease-in-out flex items-center whitespace-nowrap overflow-hidden focus:outline-none ${
                  activeSubTab === 'ujian_online'
                    ? 'bg-[#185abd] text-white shadow-md'
                    : 'text-[#185abd] bg-blue-50 hover:bg-blue-100'
                }`}
                title="Buat Soal Ujian Online (Lembar Kerja Microsoft Word)"
              >
                <span className="text-sm shrink-0 w-5 text-center">📝</span>
                <span
                  className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                    isSidebarCollapsed
                      ? 'max-w-0 opacity-0 -translate-x-4 ml-0'
                      : 'max-w-[180px] opacity-100 translate-x-0 ml-2'
                  }`}
                >
                  Buat Soal Ujian (CBT)
                </span>
              </button>

              <button
                id="tab-btn-pkg"
                onClick={() => setActiveSubTab('pkg')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ease-in-out flex items-center whitespace-nowrap overflow-hidden focus:outline-none ${
                  activeSubTab === 'pkg'
                    ? 'bg-amber-600 text-white shadow-md'
                    : 'text-amber-700 bg-amber-50 hover:bg-amber-100'
                }`}
                title="Evaluasi Penilaian Kinerja Guru oleh Kepala Sekolah"
              >
                <span className="text-sm shrink-0 w-5 text-center">🎖️</span>
                <span
                  className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                    isSidebarCollapsed
                      ? 'max-w-0 opacity-0 -translate-x-4 ml-0'
                      : 'max-w-[180px] opacity-100 translate-x-0 ml-2'
                  }`}
                >
                  Kinerja (PKG)
                </span>
              </button>

              <button
                id="tab-btn-buku-induk"
                onClick={() => setActiveSubTab('buku_induk')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ease-in-out flex items-center whitespace-nowrap overflow-hidden focus:outline-none ${
                  activeSubTab === 'buku_induk'
                    ? 'bg-slate-900 text-white shadow-md'
                    : 'text-slate-650 bg-slate-100 hover:bg-slate-200'
                }`}
                title="Buku Induk Kesiswaan Digital Kelas Binaan"
              >
                <span className="text-sm shrink-0 w-5 text-center">📗</span>
                <span
                  className={`overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                    isSidebarCollapsed
                      ? 'max-w-0 opacity-0 -translate-x-4 ml-0'
                      : 'max-w-[180px] opacity-100 translate-x-0 ml-2'
                  }`}
                >
                  Buku Induk Kelas
                </span>
              </button>
            </div>

            {/* Date Picker input widget */}
            {activeSubTab === 'record' && (
              <div
                className={`flex flex-col overflow-hidden transition-all duration-300 ease-in-out ${
                  isSidebarCollapsed
                    ? 'max-h-0 opacity-0 pt-0 border-t-0 pointer-events-none'
                    : 'max-h-32 opacity-100 gap-1.5 pt-3 border-t border-slate-100'
                }`}
              >
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Tanggal Kalender</label>
                <div className="relative">
                  <input
                    type="date"
                    required
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    max={todayStr}
                    className="w-full px-3 py-2 border border-slate-250 border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:border-slate-800"
                  />
                </div>
                <span className="text-[8.5px] text-slate-400">Pilih tanggal untuk melihat/menulis rekaman presensi.</span>
              </div>
            )}
          </div>

          {/* Unduh Aplikasi Mobile Block */}
          <div
            className={`bg-white rounded-xl border border-slate-200 shadow-sm text-xs flex flex-col text-left overflow-hidden transition-all duration-300 ease-in-out ${
              isSidebarCollapsed
                ? 'max-h-0 opacity-0 p-0 border-0 pointer-events-none'
                : 'max-h-48 opacity-100 p-4 gap-2'
            }`}
          >
            <h4 className="font-bold text-slate-800 text-[11px] uppercase tracking-wider flex items-center gap-1.5 whitespace-nowrap">
              <Smartphone size={14} className="text-emerald-700 shrink-0" /> Aplikasi Mobile Sekolah
            </h4>
            <div className="grid grid-cols-2 gap-2 mt-1">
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

        {/* Right Details/List/Form Column */}
        <div className="flex-1 min-w-0 w-full font-sans flex flex-col gap-4 transition-all duration-300 ease-in-out">
          {activeSubTab === 'record' && (
            <>
              {/* Navigasi Tab Internal Lembar Absensi & Notifikasi Tanggal Belum Diabsen Wali Kelas */}
              <div className="bg-white border border-slate-200 rounded-2xl shadow-xs p-3 flex flex-col gap-3 text-left">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setRecordViewTab('form')}
                      className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer flex items-center gap-2 ${
                        recordViewTab === 'form'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <span>📝 Lembar Absensi Harian</span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        recordViewTab === 'form' ? 'bg-slate-700 text-slate-100' : 'bg-slate-200 text-slate-700'
                      }`}>
                        {selectedDate}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRecordViewTab('unrecorded_dates')}
                      className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer flex items-center gap-2 ${
                        recordViewTab === 'unrecorded_dates'
                          ? 'bg-rose-600 text-white shadow-xs'
                          : unrecordedHomeroomDates.length > 0
                            ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <span className="relative flex items-center">
                        🔔
                        {unrecordedHomeroomDates.length > 0 && recordViewTab !== 'unrecorded_dates' && (
                          <span className=" -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-rose-500 animate-ping absolute" />
                        )}
                      </span>
                      <span>Tanggal Belum Diabsen Wali Kelas</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        recordViewTab === 'unrecorded_dates'
                          ? 'bg-white text-rose-700'
                          : unrecordedHomeroomDates.length > 0
                            ? 'bg-rose-600 text-white shadow-2xs'
                            : 'bg-emerald-100 text-emerald-700'
                      }`}>
                        {unrecordedHomeroomDates.length > 0 ? `${unrecordedHomeroomDates.length} Hari` : 'Lengkap'}
                      </span>
                    </button>
                  </div>

                  {selectedDateHolidayInfo ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-50 border border-red-300 text-red-800 text-[11px] font-extrabold shadow-2xs">
                      <Calendar size={13} className="text-red-600 shrink-0" />
                      <span>Tanggal Merah Kalender Masehi: Libur — {selectedDateHolidayInfo.name}</span>
                    </span>
                  ) : unrecordedHomeroomDates.some(d => d.date === selectedDate) && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-800 text-[11px] font-extrabold">
                      <AlertCircle size={13} className="text-amber-600 shrink-0" />
                      <span>Tanggal ini ({selectedDate}) belum diabsen Wali Kelas</span>
                    </span>
                  )}
                </div>

                {/* Banner Notifikasi Cepat saat berada di tab Lembar Absensi dan ada tanggal jadwal lewat yang belum diabsen */}
                {recordViewTab === 'form' && unrecordedHomeroomDates.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-gradient-to-r from-rose-50 via-amber-50/70 to-rose-50/60 border border-rose-200/90 flex flex-col gap-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-start gap-2.5">
                        <div className="w-7 h-7 rounded-lg bg-rose-600 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                          <AlertCircle size={15} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold text-rose-950 flex items-center gap-1.5 flex-wrap">
                            <span>Notifikasi Jadwal Absensi Terlewat:</span>
                            <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-black">
                              {unrecordedHomeroomDates.length} Tanggal Belum Diabsen Wali Kelas
                            </span>
                            {unrecordedStatsSummary.holidayCount > 0 && (
                              <span className="px-2 py-0.5 rounded-md bg-red-100 text-red-800 border border-red-300 text-[10px] font-black">
                                🗓️ {unrecordedStatsSummary.holidayCount} Tanggal Merah / Libur Nasional
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-rose-800/90 font-medium mt-0.5">
                            Klik langsung salah satu tanggal di bawah ini untuk membuka lembar absensi pada tanggal tersebut (otomatis menampilkan keterangan <strong className="font-extrabold text-red-700">Libur / Tanggal Merah Kalender Masehi</strong> jika bertepatan dengan hari libur):
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setRecordViewTab('unrecorded_dates')}
                        className="px-3 py-1.5 rounded-lg bg-white hover:bg-rose-100 text-rose-700 border border-rose-300 text-[11px] font-extrabold transition-all cursor-pointer shrink-0 self-start sm:self-center shadow-2xs"
                      >
                        Lihat Semua ({unrecordedHomeroomDates.length} Tanggal) &rarr;
                      </button>
                    </div>

                    {/* Daftar Chip Tanggal Klik Langsung (Menampilkan hingga 8 tanggal terbaru + Tanggal Merah yang terdeteksi) */}
                    <div className="flex items-center gap-1.5 flex-wrap pt-1">
                      {(() => {
                        const topRecent = unrecordedHomeroomDates.slice(0, 8);
                        const topDatesSet = new Set(topRecent.map(d => d.date));
                        const extraHolidays = unrecordedHomeroomDates.filter(d => d.holidayInfo && !topDatesSet.has(d.date));
                        const displayChips = [...topRecent, ...extraHolidays];
                        return displayChips.map((item) => {
                          const isCurrentlySelected = item.date === selectedDate;
                          const isHoliday = Boolean(item.holidayInfo);
                          return (
                            <button
                              key={item.date}
                              type="button"
                              onClick={() => handleJumpToUnrecordedDate(item.date)}
                              title={
                                item.holidayInfo
                                  ? `${item.formattedDate} — Keterangan Otomatis: LIBUR (${item.holidayInfo.category}: ${item.holidayInfo.name})`
                                  : `Klik untuk langsung mengisi absensi tanggal ${item.formattedDate}`
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer flex items-center gap-1.5 border ${
                                isCurrentlySelected
                                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs ring-2 ring-rose-400'
                                  : isHoliday
                                    ? 'bg-red-50 hover:bg-red-600 text-red-900 hover:text-white border-red-300 hover:border-red-600 shadow-2xs group'
                                    : 'bg-white hover:bg-rose-600 text-rose-900 hover:text-white border-rose-200 hover:border-rose-600 shadow-2xs group'
                              }`}
                            >
                              <Calendar size={11} className={isCurrentlySelected ? 'text-rose-300' : isHoliday ? 'text-red-600 group-hover:text-white' : 'text-rose-500 group-hover:text-white'} />
                              <span>{item.dayName}, {item.date}</span>
                              {item.holidayInfo ? (
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wide ${
                                  isCurrentlySelected
                                    ? 'bg-red-500 text-white'
                                    : 'bg-red-600 text-white group-hover:bg-white group-hover:text-red-700'
                                }`}>
                                  Libur: {item.holidayInfo.name}
                                </span>
                              ) : item.subjectTeachersRecordedCount > 0 ? (
                                <span className={`px-1.5 py-0.2 rounded text-[9px] font-black ${
                                  isCurrentlySelected
                                    ? 'bg-emerald-500 text-white'
                                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200 group-hover:bg-white/20 group-hover:text-white group-hover:border-transparent'
                                }`}>
                                  {item.subjectTeachersRecordedCount} Mapel Absen
                                </span>
                              ) : null}
                            </button>
                          );
                        });
                      })()}
                      {unrecordedHomeroomDates.length > 8 && (
                        <button
                          type="button"
                          onClick={() => setRecordViewTab('unrecorded_dates')}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 text-[10.5px] font-extrabold transition-all cursor-pointer"
                        >
                          Lihat seluruh {unrecordedHomeroomDates.length} tanggal...
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* TAMPILAN TAB DAFTAR TANGGAL BELUM DIABSEN WALI KELAS */}
              {recordViewTab === 'unrecorded_dates' && (
                <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden text-left flex flex-col">
                  <div className="px-6 py-4 border-b border-slate-100 bg-rose-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="font-extrabold text-slate-900 text-sm">
                          Daftar Tanggal Jadwal Lewat Belum Diabsen Wali Kelas — Kelas {currentTeacher.className}
                        </h2>
                        <span className="px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black">
                          {unrecordedHomeroomDates.length} Hari Belum Diabsen
                        </span>
                        {unrecordedStatsSummary.holidayCount > 0 && (
                          <span className="px-2.5 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-300 text-[10px] font-black">
                            🗓️ {unrecordedStatsSummary.holidayCount} Tanggal Merah (Otomatis Keterangan Libur)
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600 mt-0.5 font-medium">
                        Klik pada kartu tanggal mana saja di bawah ini untuk langsung membuka Lembar Absensi Harian Kelas. Tanggal yang bertepatan dengan tanggal merah kalender Masehi otomatis dilengkapi keterangan libur.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setRecordViewTab('form')}
                      className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold transition-all cursor-pointer shrink-0 self-start sm:self-center"
                    >
                      &larr; Kembali ke Lembar Absensi
                    </button>
                  </div>

                  {unrecordedHomeroomDates.length === 0 ? (
                    <div className="p-12 text-center flex flex-col items-center justify-center gap-2.5">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                        <CheckCircle size={26} />
                      </div>
                      <h3 className="text-sm font-extrabold text-slate-800">
                        Semua Jadwal Absensi Wali Kelas Sudah Lengkap!
                      </h3>
                      <p className="text-xs text-slate-500 max-w-md">
                        Tidak ada tanggal jadwal mengajar yang terlewat. Seluruh absensi harian siswa Kelas {currentTeacher.className} yang sudah lewat telah diisi oleh Wali Kelas.
                      </p>
                    </div>
                  ) : (
                    <div className="p-5 flex flex-col gap-4">
                      {/* Filter Bulan */}
                      <div className="flex items-center gap-1.5 flex-wrap pb-2 border-b border-slate-100">
                        <span className="text-[10.5px] font-extrabold text-slate-400 uppercase tracking-wider mr-1">
                          Filter Bulan:
                        </span>
                        <button
                          type="button"
                          onClick={() => setUnrecordedMonthFilter('ALL')}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                            unrecordedMonthFilter === 'ALL'
                              ? 'bg-slate-900 text-white shadow-2xs'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          Semua Bulan ({unrecordedHomeroomDates.length})
                        </button>
                        {unrecordedMonthsList.map((m) => (
                          <button
                            key={m.key}
                            type="button"
                            onClick={() => setUnrecordedMonthFilter(m.key)}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer flex items-center gap-1.5 ${
                              unrecordedMonthFilter === m.key
                                ? 'bg-rose-600 text-white shadow-2xs'
                                : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                            }`}
                          >
                            <span>{m.label} ({m.count})</span>
                            {m.holidayCount > 0 && (
                              <span className={`px-1.5 py-0.2 rounded text-[9px] font-black ${
                                unrecordedMonthFilter === m.key
                                  ? 'bg-white text-red-700'
                                  : 'bg-red-600 text-white'
                              }`}>
                                {m.holidayCount} Libur
                              </span>
                            )}
                          </button>
                        ))}
                      </div>

                      {/* Grid Kartu Tanggal yang Bisa Diklik Langsung */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {filteredUnrecordedHomeroomDates.map((item) => {
                          const isSelected = item.date === selectedDate;
                          const isHoliday = Boolean(item.holidayInfo);
                          return (
                            <div
                              key={item.date}
                              onClick={() => handleJumpToUnrecordedDate(item.date)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleJumpToUnrecordedDate(item.date);
                                }
                              }}
                              className={`p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-3 group ${
                                isSelected
                                  ? 'bg-indigo-50/70 border-indigo-400 ring-2 ring-indigo-300 shadow-xs'
                                  : isHoliday
                                    ? 'bg-red-50/60 hover:bg-red-50 border-red-300 hover:border-red-400 shadow-2xs hover:shadow-md'
                                    : 'bg-white hover:bg-rose-50/50 border-slate-200 hover:border-rose-300 shadow-2xs hover:shadow-md'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-3">
                                  <div className={`w-10 h-10 rounded-xl flex flex-col items-center justify-center shrink-0 transition-colors font-black ${
                                    isHoliday
                                      ? 'bg-red-600 text-white shadow-2xs'
                                      : 'bg-rose-100 group-hover:bg-rose-600 text-rose-700 group-hover:text-white'
                                  }`}>
                                    <span className="text-[9px] uppercase leading-none">{item.dayName.slice(0, 3)}</span>
                                    <span className="text-xs leading-tight mt-0.5">{item.date.split('-')[2]}</span>
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <h4 className={`text-xs font-extrabold transition-colors ${
                                        isHoliday ? 'text-red-800' : 'text-slate-900 group-hover:text-rose-700'
                                      }`}>
                                        {item.formattedDate}
                                      </h4>
                                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[9.5px] font-bold font-mono">
                                        {item.date}
                                      </span>
                                      {item.holidayInfo && (
                                        <span className="px-2 py-0.5 rounded-md bg-red-600 text-white text-[9.5px] font-black uppercase tracking-wider shadow-2xs">
                                          Tanggal Merah / Libur
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                                      <span className="text-[10px] font-bold text-rose-600">
                                        &bull; {item.daysAgo === 1 ? 'Kemarin (1 hari lalu)' : `${item.daysAgo} hari yang lalu`}
                                      </span>
                                      {item.holidayInfo ? (
                                        <span className="px-2 py-0.5 rounded-md bg-red-100 text-red-800 border border-red-300 text-[9.5px] font-extrabold">
                                          Keterangan Otomatis: Libur — {item.holidayInfo.name}
                                        </span>
                                      ) : item.subjectTeachersRecordedCount > 0 ? (
                                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9.5px] font-extrabold">
                                          {item.subjectTeachersRecordedCount} Guru Mapel Sudah Mengabsen
                                        </span>
                                      ) : (
                                        <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 text-[9.5px] font-bold">
                                          Belum Ada Absen Mapel
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <span className={`px-2.5 py-1.5 rounded-lg text-white text-[10px] font-extrabold shrink-0 transition-colors shadow-2xs ${
                                  isHoliday
                                    ? 'bg-red-600 group-hover:bg-red-700'
                                    : 'bg-slate-900 group-hover:bg-rose-600'
                                }`}>
                                  {isHoliday ? 'Lihat Tanggal &rarr;' : 'Isi Absen &rarr;'}
                                </span>
                              </div>

                              {/* Keterangan Otomatis Libur Kalender Masehi */}
                              {item.holidayInfo && (
                                <div className="p-2.5 rounded-lg bg-red-100/80 border border-red-300 flex items-center gap-2 text-red-900">
                                  <Calendar size={14} className="text-red-700 shrink-0" />
                                  <div className="text-[10.5px] font-bold leading-snug">
                                    <span className="font-black uppercase">Keterangan Libur Otomatis (Kalender Masehi):</span>{' '}
                                    Hari ini bertepatan dengan Tanggal Merah <strong className="underline">{item.holidayInfo.name}</strong> ({item.holidayInfo.category}). Kegiatan KBM &amp; Absensi Harian diliburkan.
                                  </div>
                                </div>
                              )}

                              {item.scheduledSubjects.length > 0 && (
                                <div className="pt-2 border-t border-slate-100 flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[9.5px] font-extrabold text-slate-400 uppercase tracking-wider">
                                    Jadwal Mapel ({item.dayName}):
                                  </span>
                                  {item.scheduledSubjects.map((subj, idx) => (
                                    <span
                                      key={idx}
                                      className={`px-2 py-0.5 rounded text-[9.5px] font-semibold ${
                                        isHoliday
                                          ? 'bg-red-100/70 text-red-700 line-through'
                                          : 'bg-slate-100 text-slate-700'
                                      }`}
                                    >
                                      {subj}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Dashboard Status Absensi Wali Kelas & Guru Mata Pelajaran di Kelas Ini */}
              <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden text-left">
                <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-extrabold text-slate-800 text-xs md:text-sm">
                        Status Absensi Wali Kelas &amp; Guru Mata Pelajaran — Kelas {currentTeacher.className}
                      </h3>
                      <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-black">
                        {classTeacherAttendanceStatuses.selectedDayName}, {selectedDate}
                      </span>
                      {selectedDateHolidayInfo && (
                        <span className="px-2 py-0.5 rounded-md bg-red-600 text-white text-[10px] font-black">
                          🗓️ LIBUR: {selectedDateHolidayInfo.name}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Menampilkan status absensi Wali Kelas dan Guru Mata Pelajaran yang memiliki jadwal mengajar di Kelas {currentTeacher.className} pada hari {classTeacherAttendanceStatuses.selectedDayName}.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] font-extrabold">
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Sudah Absen: {classTeacherAttendanceStatuses.attendedCount}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200">
                      Belum Absen: {classTeacherAttendanceStatuses.pendingCount}
                    </span>
                  </div>
                </div>

                <div className="p-4 flex flex-col gap-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {classTeacherAttendanceStatuses.allItems.map((item) => (
                      <div
                        key={item.key}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-3 transition-all ${
                          item.isHomeroomRole
                            ? item.hasAttended
                              ? 'bg-emerald-50/70 border-emerald-300 shadow-2xs'
                              : 'bg-indigo-50/60 border-indigo-200 shadow-2xs'
                            : item.hasAttended
                              ? 'bg-emerald-50/40 border-emerald-200'
                              : 'bg-amber-50/40 border-amber-200'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`text-[11px] font-extrabold truncate ${
                              item.isHomeroomRole ? 'text-indigo-950' : 'text-slate-800'
                            }`}>
                              {item.roleLabel}
                            </span>
                            {item.isHomeroomRole && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[8.5px] font-black uppercase tracking-wider shrink-0">
                                Utama
                              </span>
                            )}
                            {!item.isHomeroomRole && item.jamKeToday.length > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 border border-purple-200 text-[8.5px] font-bold shrink-0">
                                Jam Ke-{item.jamKeToday.join(', ')}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500 font-semibold truncate mt-0.5">
                            {item.teacherName}
                          </div>
                        </div>

                        <div className="shrink-0">
                          {item.hasAttended ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-black shadow-2xs">
                              <CheckCircle size={12} className="stroke-[2.5]" />
                              Sudah
                            </span>
                          ) : selectedDateHolidayInfo ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-100 text-red-700 border border-red-200 text-[10px] font-extrabold">
                              <Calendar size={12} className="stroke-[2.2]" />
                              Libur
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200 text-slate-700 text-[10px] font-extrabold">
                              <Clock size={12} className="stroke-[2.2]" />
                              Belum
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  {classTeacherAttendanceStatuses.subjectItems.length === 0 && (
                    <div className="text-[11px] text-slate-400 italic px-1">
                      Tidak ada jadwal Guru Mata Pelajaran untuk Kelas {currentTeacher.className} pada hari {classTeacherAttendanceStatuses.selectedDayName}.
                    </div>
                  )}
                </div>
              </div>

            <form id="lembar-absensi-harian-form" onSubmit={handleSubmitAttendance} className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden text-left flex flex-col">
              {/* Header */}
              <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between flex-wrap gap-2 select-none">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-extrabold text-slate-800 text-sm">Lembar Absensi Harian Kelas</h2>
                    {selectedDateHolidayInfo && (
                      <span className="px-2.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-black uppercase tracking-wide shadow-2xs">
                        Tanggal Merah: Libur — {selectedDateHolidayInfo.name}
                      </span>
                    )}
                  </div>
                  <p className="text-slate-450 text-[11px] mt-0.5 font-bold text-indigo-700">Tanggal: {new Date(selectedDate).toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
                </div>

                <div className="flex items-center gap-2 font-mono text-[9px] text-slate-400 border border-slate-250 bg-white px-2.5 py-1 rounded-lg">
                  <span>H:{stats.hadir}</span> &bull; <span>T:{stats.terlambat}</span> &bull; <span>S:{stats.sakit}</span> &bull; <span>I:{stats.izin}</span> &bull; <span>A:{stats.alpa}</span>
                </div>
              </div>

              {/* Banner Otomatis Keterangan Libur Kalender Masehi di Lembar Absensi */}
              {selectedDateHolidayInfo && (
                <div className="mx-6 mt-4 p-3.5 rounded-xl bg-red-50 border border-red-300 text-red-900 flex items-start gap-3 shadow-2xs">
                  <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Calendar size={16} />
                  </div>
                  <div className="text-xs leading-relaxed">
                    <div className="font-extrabold text-red-950 flex items-center gap-2 flex-wrap">
                      <span>Keterangan Otomatis Kalender Masehi: HARI LIBUR / TANGGAL MERAH</span>
                      <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-black">
                        {selectedDateHolidayInfo.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-red-800 font-semibold mt-0.5">
                      Tanggal <strong>{selectedDate}</strong> bertepatan dengan <strong>{selectedDateHolidayInfo.name}</strong> pada Kalender Masehi. Wali Kelas tidak wajib mengisi absensi pada hari libur ini, atau tetap dapat menyimpan catatan khusus jika diperlukan.
                    </p>
                  </div>
                </div>
              )}

              {/* Compact Date Picker for Mobile Screens inside Right Panel when sidebar is hidden */}
              <div className="md:hidden px-6 py-3.5 bg-slate-50 border-b border-slate-100 flex flex-col gap-1.5 text-left">
                <label className="text-[10.5px] font-extrabold text-slate-500 uppercase tracking-wider">Tanggal Kalender Absensi:</label>
                <input
                  type="date"
                  required
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  max={todayStr}
                  className="px-3.5 py-2 w-full bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-indigo-600 transition-all font-sans"
                />
              </div>

              {/* Status Alert or notification inside form code */}
              {notifMsg && (
                <div className={`m-6 mb-2 p-3 font-semibold text-xs rounded-xl flex items-center gap-2.5 animate-fade-in ${
                  notifMsg.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-100 border'
                    : 'bg-rose-50 text-rose-800 border border-rose-100'
                }`}>
                  <AlertCircle size={15} className="flex-shrink-0" />
                  <span>{notifMsg.text}</span>
                </div>
              )}

              {/* Students attendance rows list */}
              {classStudents.length === 0 ? (
                <div className="p-12 text-center text-slate-400 flex flex-col items-center justify-center gap-2">
                  <ErrorIcon size={24} />
                  <p className="font-bold text-xs text-slate-700">Belum Ada Siswa Di Kelas Ini</p>
                  <p className="text-[11px] text-slate-440 max-w-xs mt-0.5">Silakan tambahkan data murid ke kualifikasi kelas &ldquo;{currentTeacher.className}&rdquo; terlebih dahulu via panel Admin sekolah Anda.</p>
                </div>
              ) : (
                <div className="p-6 flex flex-col gap-4">
                  {/* Desktop Table View */}
                  <div className="hidden md:block border border-slate-100 rounded-xl overflow-hidden shadow-xs">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100 border-b border-slate-200 font-bold text-slate-500 text-[10px] uppercase tracking-wider select-none">
                          <th className="py-2.5 px-4">Informasi Murid</th>
                          <th className="py-2.5 px-4 text-center">Status Kehadiran</th>
                          <th className="py-2.5 px-4">Keterangan / Alasan Surat</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {classStudents.map((student) => {
                          const currentData = dailyStatusMap[student.id] || { status: 'Hadir', notes: '' };

                          return (
                            <tr key={student.id} className="hover:bg-slate-50/50">
                              <td className="py-3 px-4">
                                <div className="font-bold text-slate-800">{student.name}</div>
                                <div className="text-[10px] text-slate-400 font-mono mt-0.5">NIS: {student.nis}</div>
                                {(() => {
                                  const subjectNotesList = studentSubjectNotesByDateMap.get(student.id) || [];
                                  if (subjectNotesList.length === 0) return null;
                                  return (
                                    <div className="mt-2 flex flex-col gap-1 max-w-sm">
                                      <div className="text-[9px] font-black uppercase text-amber-600 tracking-wider">Catatan Guru Mapel:</div>
                                      {subjectNotesList.map((sn, sIdx) => (
                                        <div key={sIdx} className="bg-amber-50/60 border border-amber-100 rounded-lg p-2 text-[10px] text-amber-900 leading-tight">
                                          <div className="font-bold flex items-center justify-between gap-2">
                                            <span>{sn.subject} <span className="font-normal text-slate-500">({sn.status})</span></span>
                                            <span className="text-[8.5px] text-slate-400 font-normal">{sn.teacherName}</span>
                                          </div>
                                          {sn.notes && <div className="mt-1 text-slate-750 italic">" {sn.notes} "</div>}
                                        </div>
                                      ))}
                                    </div>
                                  );
                                })()}
                              </td>
                              
                              <td className="py-3 px-4">
                                <div className="flex items-center justify-center gap-1 bg-slate-50 p-1.5 border border-slate-200 rounded-lg w-fit mx-auto">
                                  {(['Hadir', 'Terlambat', 'Sakit', 'Izin', 'Alpa'] as const).map((st) => {
                                    const activeColors = {
                                      'Hadir': 'bg-emerald-600 border-emerald-700 text-white shadow-xs',
                                      'Terlambat': 'bg-purple-600 border-purple-700 text-white shadow-xs',
                                      'Sakit': 'bg-amber-500 border-amber-600 text-white shadow-xs',
                                      'Izin': 'bg-indigo-600 border-indigo-700 text-white shadow-xs',
                                      'Alpa': 'bg-rose-650 bg-rose-600 border-rose-700 text-white shadow-xs'
                                    };
                                    const defaultColors = 'bg-white hover:bg-slate-100 border-slate-200 text-slate-650 font-bold';
                                    const isActive = currentData.status === st;

                                    return (
                                      <button
                                        key={st}
                                        type="button"
                                        onClick={() => handleStatusChange(student.id, st)}
                                        className={`px-2 py-1 text-[10px] border font-bold uppercase tracking-wider rounded-md cursor-pointer transition-all min-w-[50px] text-center ${isActive ? activeColors[st] : defaultColors}`}
                                      >
                                        {st}
                                      </button>
                                    );
                                  })}
                                </div>
                              </td>

                              <td className="py-3 px-4">
                                <input
                                  type="text"
                                  value={currentData.notes}
                                  onChange={(e) => handleNotesChange(student.id, e.target.value)}
                                  placeholder="Sakit demam, izin keluar kota, alpa, dll"
                                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs placeholder:text-slate-300 focus:outline-none focus:border-slate-700 font-semibold"
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Touch-Friendly Card List View */}
                  <div className="block md:hidden flex flex-col gap-4">
                    {classStudents.map((student) => {
                      const currentData = dailyStatusMap[student.id] || { status: 'Hadir', notes: '' };

                      return (
                        <div key={`mob-att-${student.id}`} className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col gap-3">
                          <div className="flex flex-col gap-0.5 text-left">
                            <span className="font-bold text-slate-800 text-sm">{student.name}</span>
                            <span className="text-[10px] text-slate-400 font-mono font-medium">NIS: {student.nis}</span>
                            {(() => {
                              const subjectNotesList = studentSubjectNotesByDateMap.get(student.id) || [];
                              if (subjectNotesList.length === 0) return null;
                              return (
                                <div className="mt-2 flex flex-col gap-1">
                                  <div className="text-[9px] font-black uppercase text-amber-600 tracking-wider">Catatan Guru Mapel:</div>
                                  {subjectNotesList.map((sn, sIdx) => (
                                    <div key={sIdx} className="bg-amber-50/60 border border-amber-100 rounded-lg p-2 text-[10px] text-amber-900 leading-tight">
                                      <div className="font-bold flex items-center justify-between gap-2">
                                        <span>{sn.subject} <span className="font-normal text-slate-500">({sn.status})</span></span>
                                        <span className="text-[8.5px] text-slate-400 font-normal">{sn.teacherName}</span>
                                      </div>
                                      {sn.notes && <div className="mt-1 text-slate-755 italic">" {sn.notes} "</div>}
                                    </div>
                                  ))}
                                </div>
                              );
                            })()}
                          </div>

                          <div className="flex flex-col gap-1.5 text-left">
                            <div className="flex items-center justify-between">
                              <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Status Kehadiran:</span>
                              {(() => {
                                const activePillColors = {
                                  'Hadir': 'bg-emerald-50 text-emerald-700 border-emerald-250 text-[10px]',
                                  'Terlambat': 'bg-purple-50 text-purple-700 border-purple-250 text-[10px]',
                                  'Sakit': 'bg-amber-50 text-amber-700 border-amber-250 text-[10px]',
                                  'Izin': 'bg-indigo-50 text-indigo-700 border-indigo-250 text-[10px]',
                                  'Alpa': 'bg-rose-50 text-rose-700 border-rose-250 text-[10px]'
                                };
                                return (
                                  <span className={`font-black px-2 py-0.5 rounded-full border ${activePillColors[currentData.status]}`}>
                                    {currentData.status}
                                  </span>
                                );
                              })()}
                            </div>
                            <div className="grid grid-cols-5 gap-1 bg-slate-50 p-1 border border-slate-200 rounded-lg">
                              {(['Hadir', 'Terlambat', 'Sakit', 'Izin', 'Alpa'] as const).map((st) => {
                                const activeColors = {
                                  'Hadir': 'bg-emerald-600 text-white border-emerald-600 shadow-xs',
                                  'Terlambat': 'bg-purple-600 text-white border-purple-600 shadow-xs',
                                  'Sakit': 'bg-amber-500 text-white border-amber-500 shadow-xs',
                                  'Izin': 'bg-indigo-600 text-white border-indigo-600 shadow-xs',
                                  'Alpa': 'bg-rose-600 text-white border-rose-600 shadow-xs'
                                };
                                const defaultColors = 'bg-white hover:bg-slate-100 border-slate-200 text-slate-600 font-bold';
                                const isActive = currentData.status === st;
                                const shortLabel = st === 'Hadir' ? 'H' : st === 'Terlambat' ? 'T' : st === 'Sakit' ? 'S' : st === 'Izin' ? 'I' : 'A';

                                return (
                                  <button
                                    key={st}
                                    type="button"
                                    translate="no"
                                    onClick={() => handleStatusChange(student.id, st)}
                                    className={`notranslate py-2 px-0.5 text-xs border font-black uppercase tracking-wider rounded-md text-center cursor-pointer transition-all ${isActive ? activeColors[st] : defaultColors}`}
                                    title={st}
                                  >
                                    {shortLabel}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="flex flex-col gap-1.5 text-left">
                            <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Keterangan / Alasan Surat:</span>
                            <input
                              type="text"
                              value={currentData.notes}
                              onChange={(e) => handleNotesChange(student.id, e.target.value)}
                              placeholder="Sakit demam, izin keluar kota, dll"
                              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs placeholder:text-slate-300 focus:outline-none focus:border-slate-700 font-semibold"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="submit"
                    disabled={isSaving}
                    className="self-end mt-2 px-6 py-2.5 bg-emerald-650 bg-slate-900 border border-slate-950 hover:bg-slate-800 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-all shadow-md cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 size={13} className="animate-spin" />
                        <span>Menyimpan...</span>
                      </>
                    ) : (
                      <>
                        <Save size={14} />
                        <span>Simpan Rekap Absensi Kelas</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </form>
            </>
          )}

          {activeSubTab === 'history' && (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden text-left p-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 pb-4 border-b border-slate-100">
                <div>
                  <h3 className="text-slate-900 font-extrabold text-sm">Jurnal &amp; Riwayat Presensi Kelas / KBM</h3>
                  <p className="text-slate-450 text-xs mt-0.5">Koleksi ringkasan kehadiran seluruh siswa kelas {currentTeacher.className} dari waktu ke waktu dan log kegiatan pembelajaran harian.</p>
                </div>
                
                {/* Switcher Mode / Segmented Control */}
                <div className="flex gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 w-fit shrink-0 select-none">
                  <button
                    type="button"
                    onClick={() => setJournalViewMode('presensi')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${journalViewMode === 'presensi' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    📝 Kehadiran Harian
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setJournalViewMode('kbm');
                      fetchTeachingJournals();
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${journalViewMode === 'kbm' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    📖 Jurnal Pembelajaran (KBM)
                  </button>
                </div>
              </div>

              {journalViewMode === 'presensi' ? (
                classLogs.length === 0 ? (
                  <div className="p-12 text-center text-slate-400">
                    Belum ada sejarah pengisian jurnal absensi di kelas ini.
                  </div>
                ) : (
                  <div className="flex flex-col gap-6 animate-fade-in">
                    {/* Aggregate stats breakdown of current class logs ratio */}
                    {(() => {
                      const uniqueDates = Array.from(new Set(classLogs.map(l => l.date)));
                      const totalEntries = classLogs.length;
                      const h_total = classLogs.filter(l => l.status === 'Hadir').length;
                      const t_total = classLogs.filter(l => l.status === 'Terlambat').length;
                      const s_total = classLogs.filter(l => l.status === 'Sakit').length;
                      const i_total = classLogs.filter(l => l.status === 'Izin').length;
                      const a_total = classLogs.filter(l => l.status === 'Alpa').length;

                      return (
                        <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100 flex items-center justify-between flex-wrap gap-4 select-none">
                          <div>
                            <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest leading-none">Kehadiran Kumulatif</span>
                            <span className="block text-xl font-black text-slate-800 mt-1">{totalEntries > 0 ? Math.round(((h_total + t_total) / totalEntries) * 100) : 100}%</span>
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="text-center">
                              <span className="block text-[8px] font-bold text-emerald-600 uppercase">Hadir</span>
                              <span className="block text-sm font-semibold text-slate-700 mt-0.5">{h_total}</span>
                            </div>
                            <div className="border-l border-slate-200 h-6 shrink-0" />
                            <div className="text-center">
                              <span className="block text-[8px] font-bold text-purple-600 uppercase">Terlambat</span>
                              <span className="block text-sm font-semibold text-slate-700 mt-0.5">{t_total}</span>
                            </div>
                            <div className="border-l border-slate-200 h-6 shrink-0" />
                            <div className="text-center">
                              <span className="block text-[8px] font-bold text-amber-600 uppercase">Sakit</span>
                              <span className="block text-sm font-semibold text-slate-700 mt-0.5">{s_total}</span>
                            </div>
                            <div className="border-l border-slate-200 h-6 shrink-0" />
                            <div className="text-center">
                              <span className="block text-[8px] font-bold text-blue-600 uppercase">Izin</span>
                              <span className="block text-sm font-semibold text-slate-700 mt-0.5">{i_total}</span>
                            </div>
                            <div className="border-l border-slate-200 h-6 shrink-0" />
                            <div className="text-center">
                              <span className="block text-[8px] font-bold text-rose-600 uppercase">Alpa</span>
                              <span className="block text-sm font-semibold text-slate-700 mt-0.5">{a_total}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Date-wise journals listing */}
                    {(() => {
                      const uniqueDatesSorted = Array.from(new Set(classLogs.map(l => l.date))).sort((a,b) => b.localeCompare(a));

                      return (
                        <div className="flex flex-col gap-4">
                          {uniqueDatesSorted.map((date) => {
                            const dateLogs = classLogs.filter(l => l.date === date);
                            const total = classStudents.length;
                            const h = dateLogs.filter(l => l.status === 'Hadir').length;
                            const t = dateLogs.filter(l => l.status === 'Terlambat').length;
                            const s = dateLogs.filter(l => l.status === 'Sakit').length;
                            const i = dateLogs.filter(l => l.status === 'Izin').length;
                            const a = dateLogs.filter(l => l.status === 'Alpa').length;
                            const attendanceRate = total > 0 ? Math.round(((h + t) / total) * 100) : 100;

                            return (
                              <div key={date} className="bg-white border border-slate-200 hover:border-slate-300 transition-all rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="flex flex-col gap-1 text-left">
                                  <span className="text-xs font-black text-slate-800">
                                    {new Date(date).toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                                  </span>
                                  <span className="block text-[10px] text-slate-400 font-semibold uppercase font-mono tracking-wider">
                                    Persentase: {attendanceRate}% Hadir ({h + t} dari {total} Siswa)
                                  </span>
                                </div>

                                <div className="flex items-center gap-2 self-start sm:self-center">
                                  <div className="flex gap-1">
                                    {h > 0 && <span className="inline-flex px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 bg-emerald-50 rounded">H: {h}</span>}
                                    {t > 0 && <span className="inline-flex px-1.5 py-0.5 text-[9px] font-bold text-purple-700 bg-purple-50 rounded">T: {t}</span>}
                                    {s > 0 && <span className="inline-flex px-1.5 py-0.5 text-[9px] font-bold text-amber-700 bg-amber-50 rounded">S: {s}</span>}
                                    {i > 0 && <span className="inline-flex px-1.5 py-0.5 text-[9px] font-bold text-blue-700 bg-blue-50 rounded">I: {i}</span>}
                                    {a > 0 && <span className="inline-flex px-1.5 py-0.5 text-[9px] font-bold text-rose-700 bg-rose-50 rounded">A: {a}</span>}
                                  </div>
                                  
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedDate(date);
                                      setActiveSubTab('record');
                                    }}
                                    className="p-1 px-2.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md text-[9px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer text-center"
                                  >
                                    Edit Jurnal
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                )
              ) : (
                /* JOURNAL KBM FROM SUBJECT TEACHERS (LES / MAPEL) */
                <div className="flex flex-col gap-6 animate-fade-in">
                  <div className="flex justify-between items-center bg-indigo-50 border border-indigo-100 p-4 rounded-xl flex-wrap gap-4 select-none">
                    <div className="text-left">
                      <h4 className="text-indigo-950 font-black text-xs uppercase tracking-wider">
                        {kbmJournalSubTab === 'binaan' 
                          ? `Jurnal Kegiatan Belajar Mengajar (KBM) Kelas Binaan ${currentTeacher.className}`
                          : 'Jurnal KBM Mengajar di Kelas Lain'
                        }
                      </h4>
                      <p className="text-slate-500 text-[11px] mt-0.5 font-semibold">
                        {kbmJournalSubTab === 'binaan'
                          ? `Berikut adalah rincian materi pembelajaran dan administrasi presensi harian per jam mata pelajaran dari guru bidang studi di kelas binaan Anda (${currentTeacher.className}).`
                          : 'Berikut adalah rincian materi pelajaran yang Anda ampu sebagai guru mata pelajaran di kelas lain.'
                        }
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={fetchTeachingJournals}
                        disabled={loadingJournals}
                        className="px-3.5 py-2 border border-slate-300 hover:bg-white text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer transition-all bg-white/70"
                      >
                        🔄 {loadingJournals ? 'Memuat...' : 'Muat Ulang'}
                      </button>
                      {kbmJournalSubTab === 'binaan' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenAddJournalModal('binaan')}
                            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs border border-emerald-700 transition-all font-sans"
                          >
                            <Plus size={13} strokeWidth={2.5} />
                            <span>Isi Jurnal KBM Kelas Binaan</span>
                          </button>
                          {binaanJournals.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setCompiledJournalPrintType('binaan');
                                setCompiledJournalPrint(true);
                                // Trigger native browser printing immediately
                                setTimeout(() => {
                                  window.print();
                                }, 350);
                              }}
                              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs border border-indigo-700 transition-all"
                            >
                              <Printer size={13} strokeWidth={2.5} />
                              <span>Cetak Buku KBM Kelas Binaan</span>
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenAddJournalModal('kelas_lain')}
                            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs border border-indigo-700 transition-all font-sans"
                          >
                            <Plus size={13} strokeWidth={2.5} />
                            <span>Isi Jurnal KBM Kelas Lain</span>
                          </button>
                          {kelasLainJournals.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setCompiledJournalPrintType('kelas_lain');
                                setCompiledJournalPrint(true);
                                // Trigger native browser printing immediately
                                setTimeout(() => {
                                  window.print();
                                }, 350);
                              }}
                              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs border border-indigo-700 transition-all"
                            >
                              <Printer size={13} strokeWidth={2.5} />
                              <span>Cetak Buku KBM Kelas Lain</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Sub Tab Switcher for KBM Journal Types */}
                  <div className="flex border-b border-slate-200 select-none mb-3">
                    <button
                      type="button"
                      onClick={() => setKbmJournalSubTab('binaan')}
                      className={`px-4 py-2.5 text-xs font-black uppercase tracking-wider transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                        kbmJournalSubTab === 'binaan'
                          ? 'border-indigo-600 text-indigo-600 font-extrabold'
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Home size={14} />
                      <span>Jurnal KBM Kelas Binaan ({binaanJournals.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setKbmJournalSubTab('kelas_lain')}
                      className={`px-4 py-2.5 text-xs font-black uppercase tracking-wider transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                        kbmJournalSubTab === 'kelas_lain'
                          ? 'border-indigo-600 text-indigo-600 font-extrabold'
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <BookOpen size={14} />
                      <span>Jurnal Mengajar di Kelas Lain ({kelasLainJournals.length})</span>
                    </button>
                  </div>

                  {/* Filter Rentang Tanggal Jurnal KBM */}
                  <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                        <Calendar size={14} className="text-indigo-600 shrink-0" />
                        <span>Filter Rentang Tanggal:</span>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] font-extrabold uppercase text-slate-400">Dari</span>
                          <input
                            type="date"
                            value={kbmJournalStartDate}
                            onChange={(e) => setKbmJournalStartDate(e.target.value)}
                            className="text-xs font-semibold px-2.5 py-1 bg-white border border-slate-250 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                          />
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] font-extrabold uppercase text-slate-400">s.d</span>
                          <input
                            type="date"
                            value={kbmJournalEndDate}
                            onChange={(e) => setKbmJournalEndDate(e.target.value)}
                            className="text-xs font-semibold px-2.5 py-1 bg-white border border-slate-250 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 self-start sm:self-center flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          const today = getWIBDateStr();
                          setKbmJournalStartDate(today);
                          setKbmJournalEndDate(today);
                        }}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                          kbmJournalStartDate === getWIBDateStr() && kbmJournalEndDate === getWIBDateStr()
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        Hari Ini
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setKbmJournalStartDate(getFirstDayOfMonth());
                          setKbmJournalEndDate(getWIBDateStr());
                        }}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                          kbmJournalStartDate === getFirstDayOfMonth() && kbmJournalEndDate === getWIBDateStr()
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        Bulan Ini
                      </button>
                      {(kbmJournalStartDate || kbmJournalEndDate) && (
                        <button
                          type="button"
                          onClick={() => {
                            setKbmJournalStartDate('');
                            setKbmJournalEndDate('');
                          }}
                          className="px-2.5 py-1 bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 rounded-md text-[11px] font-extrabold transition-all cursor-pointer flex items-center gap-1"
                        >
                          <RotateCcw size={11} />
                          <span>Reset Filter</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {(() => {
                    const currentJournals = kbmJournalSubTab === 'binaan' ? binaanJournals : kelasLainJournals;

                    if (loadingJournals) {
                      return (
                        <div className="p-12 text-center text-slate-400 font-semibold flex flex-col items-center justify-center gap-3">
                          <Loader2 className="animate-spin text-indigo-600" size={26} />
                          <p className="text-xs">Menghubungkan ke pusat data KBM...</p>
                        </div>
                      );
                    }

                    if (currentJournals.length === 0) {
                      return (
                        <div className="p-12 text-center text-slate-400 bg-slate-50 border border-slate-150 rounded-2xl">
                          <BookOpen size={28} className="mx-auto text-slate-300 mb-2" />
                          <p className="text-xs font-bold text-slate-700">
                            {kbmJournalSubTab === 'binaan'
                              ? 'Belum ada Rekaman Jurnal Pembelajaran Kelas Binaan'
                              : 'Belum ada Rekaman Jurnal Mengajar Anda di Kelas Lain'
                            }
                          </p>
                          <p className="text-[11px] text-slate-440 max-w-sm mx-auto mt-0.5">
                            {kbmJournalSubTab === 'binaan'
                              ? `Guru bidang studi belum mengisi Jurnal KBM maupun absensi khusus jam pelajaran di kelas binaan Anda (${currentTeacher.className}).`
                              : 'Anda belum mencatatkan Jurnal KBM maupun presensi jam mata pelajaran yang Anda ampu di kelas lain.'
                            }
                          </p>
                        </div>
                      );
                    }

                    return (
                      <div className="flex flex-col gap-4">
                        {currentJournals
                          .sort((a,b) => b.date.localeCompare(a.date))
                          .map((journal) => {
                            const totalSiswa = journal.attendance?.length || 0;
                            const hadirCount = journal.attendance?.filter((a: any) => a.status === 'Hadir').length || 0;
                            const terlambatCount = journal.attendance?.filter((a: any) => a.status === 'Terlambat').length || 0;
                            const sakitCount = journal.attendance?.filter((a: any) => a.status === 'Sakit').length || 0;
                            const izinCount = journal.attendance?.filter((a: any) => a.status === 'Izin').length || 0;
                            const alpaCount = journal.attendance?.filter((a: any) => a.status === 'Alpa').length || 0;
                            const totalHadir = hadirCount + terlambatCount;
                            const totalAbsen = sakitCount + izinCount + alpaCount;

                            return (
                              <div key={journal.id} className="bg-white border border-slate-200 hover:border-indigo-200 hover:shadow-xs transition-all rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                                <div className="flex-grow min-w-0 flex gap-3 text-left">
                                  <div className="p-3 bg-indigo-50 text-indigo-700 rounded-xl hidden sm:block h-fit shrink-0">
                                    <FileText size={18} />
                                  </div>
                                  <div className="min-w-0 flex flex-col gap-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-extrabold text-sm text-slate-900">{journal.subject}</span>
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-100">
                                        {journal.teacherName}
                                      </span>
                                      <span className="text-[10px] text-slate-400 font-bold font-mono">
                                        {new Date(journal.date).toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                                      </span>
                                    </div>
                                    <p className="text-xs text-slate-700 font-semibold leading-tight"><strong className="text-slate-400 font-extrabold text-[10px] uppercase">Materi KBM:</strong> {journal.topic}</p>
                                    {journal.notes && (
                                      <p className="text-[11px] text-slate-500 italic mt-0.5">Catatan: &ldquo;{journal.notes}&rdquo;</p>
                                    )}
                                    <div className="flex gap-1.5 mt-2 flex-wrap">
                                      <span className="px-1.5 py-0.5 text-[9px] font-bold tracking-wider rounded bg-emerald-50 text-emerald-800 border border-emerald-100 uppercase">Hadir: {totalHadir}</span>
                                      {totalAbsen > 0 && (
                                        <span className="px-1.5 py-0.5 text-[9px] font-bold tracking-wider rounded bg-rose-50 text-rose-800 border border-rose-100 uppercase">Absen: {totalAbsen}</span>
                                      )}
                                      {sakitCount > 0 && <span className="px-1 py-0.5 text-[8.5px] font-semibold text-amber-600 font-mono">Sakit: {sakitCount}</span>}
                                      {izinCount > 0 && <span className="px-1 py-0.5 text-[8.5px] font-semibold text-blue-600 font-mono">Izin: {izinCount}</span>}
                                      {alpaCount > 0 && <span className="px-1 py-0.5 text-[8.5px] font-bold text-rose-600 font-mono">Alpa: {alpaCount}</span>}
                                    </div>

                                    {/* List of absent students */}
                                    {(() => {
                                      const nonPresent = (journal.attendance || []).filter((a: any) => a.status !== 'Hadir' && a.status !== 'Terlambat');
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
                                </div>

                                <div className="flex items-center gap-2 self-start md:self-center flex-wrap select-none">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditJournalModal(journal)}
                                    className="px-3 py-2 bg-slate-50 hover:bg-amber-50 border border-slate-200 hover:border-amber-200 text-slate-700 hover:text-amber-800 rounded-xl text-xs font-bold transition-all flex items-center gap-1 shadow-2xs cursor-pointer"
                                  >
                                    <Edit size={13} className="text-amber-600" />
                                    <span>Edit Jurnal</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={async () => {
                                      if (window.confirm("Apakah Anda yakin ingin menghapus jurnal pembelajaran ini?")) {
                                        try {
                                          const res = await fetch(`/api/teaching-journals/${journal.id}`, { method: 'DELETE' });
                                          if (res.ok) {
                                            setNotifMsg({ type: 'success', text: 'Jurnal pembelajaran berhasil dihapus.' });
                                            fetchTeachingJournals();
                                          } else {
                                            setNotifMsg({ type: 'error', text: 'Gagal menghapus jurnal.' });
                                          }
                                        } catch (err) {
                                          console.error(err);
                                          setNotifMsg({ type: 'error', text: 'Koneksi gagal saat menghapus jurnal.' });
                                        }
                                      }
                                    }}
                                    className="p-2 bg-slate-50 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-400 hover:text-rose-600 rounded-xl transition-all flex items-center shadow-2xs cursor-pointer"
                                    title="Hapus Jurnal"
                                  >
                                    <Trash2 size={13} />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedJournalToPrint(journal);
                                      setTimeout(() => {
                                        window.print();
                                      }, 350);
                                    }}
                                    className="px-3.5 py-2 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-slate-700 hover:text-indigo-700 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer"
                                  >
                                    <Printer size={13} />
                                    <span>Cetak Jurnal PDF</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {activeSubTab === 'rekap_absensi' && (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden text-left p-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                <div>
                  <h3 className="text-slate-900 font-extrabold text-sm">Rekapitulasi Presensi Kehadiran Siswa</h3>
                  <p className="text-slate-450 text-xs mt-0.5">Pantau rasio persentase absensi kelas {currentTeacher.className} pada rentang waktu terpilih.</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={downloadPdfRekap}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold shadow-sm transition-all focus:ring-2 focus:ring-rose-200 cursor-pointer"
                  >
                    <Printer size={14} />
                    Unduh PDF Rekap (.pdf)
                  </button>
                  <button
                    type="button"
                    onClick={downloadExcelRekap}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-sm transition-all focus:ring-2 focus:ring-emerald-200 cursor-pointer"
                  >
                    <Download size={14} />
                    Unduh Laporan Excel (.xls)
                  </button>
                </div>
              </div>

              {/* Date pickers for rekapitulasi & status filter */}
              <div className="flex flex-col gap-4 mb-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-slate-50 border border-slate-200 rounded-xl">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Tanggal Mulai</label>
                    <input
                      type="date"
                      value={rekapStartDate}
                      onChange={(e) => setRekapStartDate(e.target.value)}
                      className="w-full text-xs font-semibold px-3 py-2 bg-white border border-slate-250 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Tanggal Akhir</label>
                    <input
                      type="date"
                      value={rekapEndDate}
                      onChange={(e) => setRekapEndDate(e.target.value)}
                      className="w-full text-xs font-semibold px-3 py-2 bg-white border border-slate-250 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-200"
                    />
                  </div>
                </div>

                {/* Filter Status H S I A T */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-50 border border-slate-200 p-3 rounded-2xl">
                  <div className="text-[11px] font-extrabold text-slate-700 flex items-center gap-1.5 uppercase tracking-wide">
                    <Filter size={13} className="text-indigo-600" />
                    <span>Filter Siswa Berdasarkan Status Kehadiran (H / S / I / A / T):</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      translate="no"
                      onClick={() => {
                        setRekapStatusFilter('all');
                        setRekapSortBy('name');
                        setRekapSortOrder('asc');
                      }}
                      className={`notranslate px-3 py-1 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        rekapStatusFilter === 'all'
                          ? 'bg-slate-800 text-white shadow-2xs'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Semua Siswa
                    </button>
                    <button
                      type="button"
                      translate="no"
                      onClick={() => {
                        setRekapStatusFilter('Hadir');
                        setRekapSortBy('hadir');
                        setRekapSortOrder('desc');
                      }}
                      className={`notranslate px-2.5 py-1 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        rekapStatusFilter === 'Hadir'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                      }`}
                      title="Urutkan & Saring berdasarkan Hadir (H) Terbanyak"
                    >
                      H <span className="text-[10px] font-bold">(Hadir)</span>
                    </button>
                    <button
                      type="button"
                      translate="no"
                      onClick={() => {
                        setRekapStatusFilter('Sakit');
                        setRekapSortBy('sakit');
                        setRekapSortOrder('desc');
                      }}
                      className={`notranslate px-2.5 py-1 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        rekapStatusFilter === 'Sakit'
                          ? 'bg-indigo-600 text-white shadow-2xs'
                          : 'bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100'
                      }`}
                      title="Urutkan & Saring berdasarkan Sakit (S) Terbanyak"
                    >
                      S <span className="text-[10px] font-bold">(Sakit)</span>
                    </button>
                    <button
                      type="button"
                      translate="no"
                      onClick={() => {
                        setRekapStatusFilter('Izin');
                        setRekapSortBy('izin');
                        setRekapSortOrder('desc');
                      }}
                      className={`notranslate px-2.5 py-1 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        rekapStatusFilter === 'Izin'
                          ? 'bg-amber-600 text-white shadow-2xs'
                          : 'bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100'
                      }`}
                      title="Urutkan & Saring berdasarkan Izin (I) Terbanyak"
                    >
                      I <span className="text-[10px] font-bold">(Izin)</span>
                    </button>
                    <button
                      type="button"
                      translate="no"
                      onClick={() => {
                        setRekapStatusFilter('Alpa');
                        setRekapSortBy('alpa');
                        setRekapSortOrder('desc');
                      }}
                      className={`notranslate px-2.5 py-1 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        rekapStatusFilter === 'Alpa'
                          ? 'bg-rose-600 text-white shadow-2xs'
                          : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                      }`}
                      title="Urutkan & Saring berdasarkan Alpa (A) Terbanyak"
                    >
                      A <span className="text-[10px] font-bold">(Alpa)</span>
                    </button>
                    <button
                      type="button"
                      translate="no"
                      onClick={() => {
                        setRekapStatusFilter('Terlambat');
                        setRekapSortBy('terlambat');
                        setRekapSortOrder('desc');
                      }}
                      className={`notranslate px-2.5 py-1 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        rekapStatusFilter === 'Terlambat'
                          ? 'bg-purple-600 text-white shadow-2xs'
                          : 'bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100'
                      }`}
                      title="Urutkan & Saring berdasarkan Terlambat (T) Terbanyak"
                    >
                      T <span className="text-[10px] font-bold">(Terlambat)</span>
                    </button>
                    {(rekapStatusFilter !== 'all' || rekapStartDate !== getFirstDayOfMonth() || rekapEndDate !== todayStr || rekapSortBy !== 'name' || rekapSortOrder !== 'asc') && (
                      <button
                        type="button"
                        onClick={() => {
                          setRekapStartDate(getFirstDayOfMonth());
                          setRekapEndDate(todayStr);
                          setRekapStatusFilter('all');
                          setRekapSortBy('name');
                          setRekapSortOrder('asc');
                        }}
                        className="px-2.5 py-1 rounded-xl text-xs font-bold text-rose-600 bg-rose-50 border border-rose-200 hover:bg-rose-100 transition-all cursor-pointer flex items-center gap-1 shrink-0 ml-1"
                        title="Reset semua filter tanggal, status kehadiran, dan pengurutan ke default"
                      >
                        <RotateCcw size={12} />
                        <span>Reset Default</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Sorting Bar: Terbesar ke Terkecil / Terkecil ke Terbesar */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 bg-indigo-50/70 border border-indigo-150 p-3 rounded-2xl">
                  <div className="text-[11px] font-extrabold text-indigo-900 flex items-center gap-1.5 uppercase tracking-wide">
                    <ArrowUpDown size={13} className="text-indigo-600" />
                    <span>Urutkan Data Rekap (Sorting):</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 bg-white border border-indigo-200 rounded-xl px-2.5 py-1">
                      <span className="text-[10px] font-bold text-slate-500 uppercase">Kriteria:</span>
                      <select
                        value={rekapSortBy}
                        onChange={(e: any) => setRekapSortBy(e.target.value)}
                        className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none cursor-pointer"
                      >
                        <option value="name">Nama Siswa (A - Z)</option>
                        <option value="rate">Persentase Kehadiran (%)</option>
                        <option value="alpa">Jumlah Alpa (A)</option>
                        <option value="sakit">Jumlah Sakit (S)</option>
                        <option value="izin">Jumlah Izin (I)</option>
                        <option value="terlambat">Jumlah Terlambat (T)</option>
                        <option value="hadir">Jumlah Hadir (H)</option>
                        <option value="total">Total Hari Pencatatan</option>
                      </select>
                    </div>

                    <div className="flex items-center rounded-xl bg-white border border-indigo-200 p-0.5">
                      <button
                        type="button"
                        onClick={() => setRekapSortOrder('desc')}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                          rekapSortOrder === 'desc'
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                        title="Urutkan dari angka terbesar ke terkecil (Descending)"
                      >
                        <span>⬇️ Terbesar → Terkecil</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRekapSortOrder('asc')}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                          rekapSortOrder === 'asc'
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                        title="Urutkan dari angka terkecil ke terbesar (Ascending)"
                      >
                        <span>⬆️ Terkecil → Terbesar</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setRekapStartDate(getFirstDayOfMonth());
                        setRekapEndDate(todayStr);
                        setRekapStatusFilter('all');
                        setRekapSortBy('name');
                        setRekapSortOrder('asc');
                      }}
                      className="px-2.5 py-1 rounded-xl text-xs font-bold text-rose-600 bg-white border border-rose-200 hover:bg-rose-50 transition-all cursor-pointer flex items-center gap-1 shrink-0"
                      title="Reset semua filter tanggal, status kehadiran, dan urutan ke default"
                    >
                      <RotateCcw size={12} />
                      <span>Reset Filter & Urutan</span>
                    </button>
                  </div>
                </div>
              </div>

              {filteredRekapData.length === 0 ? (
                <div className="p-12 text-center text-slate-450 text-xs">
                  Tidak ada data siswa yang cocok dengan filter.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                        <th className="py-2.5 px-3 text-center w-12">No</th>
                        <th className="py-2.5 px-3">NIS</th>
                        <th 
                          onClick={() => {
                            if (rekapSortBy === 'name') setRekapSortOrder(rekapSortOrder === 'asc' ? 'desc' : 'asc');
                            else { setRekapSortBy('name'); setRekapSortOrder('asc'); }
                          }}
                          className="py-2.5 px-3 cursor-pointer hover:bg-slate-100 select-none"
                        >
                          <div className="flex items-center gap-1">
                            <span>Nama Siswa</span>
                            {rekapSortBy === 'name' && (<span>{rekapSortOrder === 'asc' ? '▲' : '▼'}</span>)}
                          </div>
                        </th>
                        <th 
                          onClick={() => {
                            if (rekapSortBy === 'hadir') setRekapSortOrder(rekapSortOrder === 'desc' ? 'asc' : 'desc');
                            else { setRekapSortBy('hadir'); setRekapSortOrder('desc'); }
                          }}
                          className="py-2.5 px-3 text-center text-emerald-700 bg-emerald-50/50 cursor-pointer hover:bg-emerald-100/60 select-none"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>Hadir</span>
                            {rekapSortBy === 'hadir' && (<span>{rekapSortOrder === 'desc' ? '▼' : '▲'}</span>)}
                          </div>
                        </th>
                        <th 
                          onClick={() => {
                            if (rekapSortBy === 'terlambat') setRekapSortOrder(rekapSortOrder === 'desc' ? 'asc' : 'desc');
                            else { setRekapSortBy('terlambat'); setRekapSortOrder('desc'); }
                          }}
                          className="py-2.5 px-3 text-center text-purple-700 bg-purple-50/50 cursor-pointer hover:bg-purple-100/60 select-none"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>Terlambat</span>
                            {rekapSortBy === 'terlambat' && (<span>{rekapSortOrder === 'desc' ? '▼' : '▲'}</span>)}
                          </div>
                        </th>
                        <th 
                          onClick={() => {
                            if (rekapSortBy === 'sakit') setRekapSortOrder(rekapSortOrder === 'desc' ? 'asc' : 'desc');
                            else { setRekapSortBy('sakit'); setRekapSortOrder('desc'); }
                          }}
                          className="py-2.5 px-3 text-center text-amber-700 bg-amber-50/50 cursor-pointer hover:bg-amber-100/60 select-none"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>Sakit</span>
                            {rekapSortBy === 'sakit' && (<span>{rekapSortOrder === 'desc' ? '▼' : '▲'}</span>)}
                          </div>
                        </th>
                        <th 
                          onClick={() => {
                            if (rekapSortBy === 'izin') setRekapSortOrder(rekapSortOrder === 'desc' ? 'asc' : 'desc');
                            else { setRekapSortBy('izin'); setRekapSortOrder('desc'); }
                          }}
                          className="py-2.5 px-3 text-center text-blue-700 bg-blue-50/50 cursor-pointer hover:bg-blue-100/60 select-none"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>Izin</span>
                            {rekapSortBy === 'izin' && (<span>{rekapSortOrder === 'desc' ? '▼' : '▲'}</span>)}
                          </div>
                        </th>
                        <th 
                          onClick={() => {
                            if (rekapSortBy === 'alpa') setRekapSortOrder(rekapSortOrder === 'desc' ? 'asc' : 'desc');
                            else { setRekapSortBy('alpa'); setRekapSortOrder('desc'); }
                          }}
                          className="py-2.5 px-3 text-center text-rose-700 bg-rose-50/50 cursor-pointer hover:bg-rose-100/60 select-none"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>Alpa</span>
                            {rekapSortBy === 'alpa' && (<span>{rekapSortOrder === 'desc' ? '▼' : '▲'}</span>)}
                          </div>
                        </th>
                        <th 
                          onClick={() => {
                            if (rekapSortBy === 'total') setRekapSortOrder(rekapSortOrder === 'desc' ? 'asc' : 'desc');
                            else { setRekapSortBy('total'); setRekapSortOrder('desc'); }
                          }}
                          className="py-2.5 px-3 text-center cursor-pointer hover:bg-slate-100 select-none"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>Total Hari</span>
                            {rekapSortBy === 'total' && (<span>{rekapSortOrder === 'desc' ? '▼' : '▲'}</span>)}
                          </div>
                        </th>
                        <th 
                          onClick={() => {
                            if (rekapSortBy === 'rate') setRekapSortOrder(rekapSortOrder === 'desc' ? 'asc' : 'desc');
                            else { setRekapSortBy('rate'); setRekapSortOrder('desc'); }
                          }}
                          className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-100 select-none"
                        >
                          <div className="flex items-center justify-end gap-1">
                            <span>Persentase</span>
                            {rekapSortBy === 'rate' && (<span>{rekapSortOrder === 'desc' ? '▼' : '▲'}</span>)}
                          </div>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRekapData.map((row) => (
                        <tr key={row.student.id} className="hover:bg-slate-50/55 transition-colors">
                          <td className="py-2 px-3 text-center font-semibold text-slate-400">{row.index}</td>
                          <td className="py-2 px-3 font-mono text-slate-500 font-bold">{row.student.nis}</td>
                          <td className="py-2 px-3 font-semibold text-slate-700">{row.student.name}</td>
                          <td className="py-2 px-3 text-center text-emerald-800 bg-emerald-50/20 font-bold">{row.hadir}</td>
                          <td className="py-2 px-3 text-center text-purple-800 bg-purple-50/20 font-bold">{row.terlambat}</td>
                          <td className="py-2 px-3 text-center text-amber-800 bg-amber-50/20 font-bold">{row.sakit}</td>
                          <td className="py-2 px-3 text-center text-blue-800 bg-blue-50/20 font-bold">{row.izin}</td>
                          <td className="py-2 px-3 text-center text-rose-800 bg-rose-50/20 font-bold">{row.alpa}</td>
                          <td className="py-2 px-3 text-center text-slate-500 font-medium">{row.total}</td>
                          <td className="py-2 px-3 text-right">
                            <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-black ${
                              row.rate >= 90 
                                ? 'bg-emerald-100 text-emerald-800' 
                                : row.rate >= 75 
                                ? 'bg-amber-100 text-amber-800' 
                                : 'bg-rose-100 text-rose-800'
                            }`}>
                              {row.rate}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeSubTab === 'finance' && (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden text-left p-6">
              <div className="mb-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h3 className="text-slate-900 font-extrabold text-sm">Monitoring Administrasi & Keuangan Kelas</h3>
                  <p className="text-slate-450 text-xs mt-0.5">Informasi rincian saldo tabungan, tunggakan tagihan SPP, dan iuran lain-lain murid untuk sinkronisasi pengingat (Reminder).</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleExportSppExcel}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs cursor-pointer transition-all shadow-xs uppercase tracking-wider font-sans"
                      title="Export Rekap SPP Kelas ke Excel"
                    >
                      <Download size={12} /> Rekap SPP 📊
                    </button>
                    <button
                      type="button"
                      onClick={handleExportMiscExcel}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs cursor-pointer transition-all shadow-xs uppercase tracking-wider font-sans"
                      title="Export Rekap Iuran Lain-lain ke Excel"
                    >
                      <Download size={12} /> Rekap Iuran 📊
                    </button>
                    <button
                      type="button"
                      onClick={handleExportSavingsExcel}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs cursor-pointer transition-all shadow-xs uppercase tracking-wider font-sans"
                      title="Export Rekap Tabungan Kelas ke Excel"
                    >
                      <Download size={12} /> Rekap Tabungan 📊
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintClassFinancePdf}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-xs cursor-pointer transition-all shadow-xs uppercase tracking-wider font-sans"
                      title="Cetak Rekap Keuangan Seluruh Siswa Kelas ke PDF"
                    >
                      <Printer size={12} /> Rekap Keuangan PDF 🖨️
                    </button>
                  </div>
                  {/* Search input inside Tab */}
                  <div className="relative w-full sm:w-auto">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Cari nama atau NIS siswa..."
                      value={financeSearch}
                      onChange={(e) => setFinanceSearch(e.target.value)}
                      className="w-full sm:w-56 pl-9 pr-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200 focus:bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* Class Aggregate widgets */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-6">
                <div className="bg-emerald-50/55 border border-emerald-100 rounded-xl p-4 flex flex-col justify-between">
                  <span className="block text-[9px] font-extrabold text-emerald-700 uppercase tracking-widest">Total Tabungan Kelas</span>
                  <div className="flex items-center gap-2 mt-1.5">
                    <Wallet size={16} className="text-emerald-600" />
                    <span className="block text-base font-black text-slate-800">
                      {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(classFinanceStats.totalSavings)}
                    </span>
                  </div>
                </div>

                <div className="bg-rose-50/55 border border-rose-100 rounded-xl p-4 flex flex-col justify-between">
                  <span className="block text-[9px] font-extrabold text-rose-700 uppercase tracking-widest">Tunggakan SPP Kelas</span>
                  <div className="flex items-center gap-2 mt-1.5">
                    <CreditCard size={16} className="text-rose-600" />
                    <span className="block text-base font-black text-rose-800">
                      {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(classFinanceStats.totalUnpaidSpp)}
                    </span>
                  </div>
                </div>

                <div className="bg-indigo-50/55 border border-indigo-100 rounded-xl p-4 flex flex-col justify-between">
                  <span className="block text-[9px] font-extrabold text-indigo-700 uppercase tracking-widest">Tunggakan Lain-lain Kelas</span>
                  <div className="flex items-center gap-2 mt-1.5">
                    <CreditCard size={16} className="text-indigo-600" />
                    <span className="block text-base font-black text-indigo-800">
                      {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(classFinanceStats.totalUnpaidMisc)}
                    </span>
                  </div>
                </div>

                <div className="bg-amber-50/55 border border-amber-100 rounded-xl p-4 flex flex-col justify-between">
                  <span className="block text-[9px] font-extrabold text-amber-700 uppercase tracking-widest">Siswa Menunggak SPP / Iuran</span>
                  <div className="flex items-center gap-2 mt-1.5">
                    <Users size={16} className="text-amber-600" />
                    <span className="block text-base font-black text-slate-800">
                      {classFinanceStats.totalInArrearsCount} / {classFinanceStats.totalInArrearsMiscCount} <span className="text-xs font-normal text-slate-500">Siswa</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Students administration table */}
              {(() => {
                const filteredClassStudents = classStudents.filter(
                  s => s.name.toLowerCase().includes(financeSearch.toLowerCase()) || 
                       s.nis.includes(financeSearch)
                );

                if (filteredClassStudents.length === 0) {
                  return (
                    <div className="p-12 text-center text-slate-450 text-xs">
                      Tidak ada data siswa yang cocok dengan filter pencarian.
                    </div>
                  );
                }

                return (
                  <div className="space-y-4">
                    {/* Desktop View (Table) */}
                    <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                            <th className="py-2.5 px-3">Nama Lengkap & NIS</th>
                            <th className="py-2.5 px-3">Saldo Tabungan</th>
                            <th className="py-2.5 px-3">Status Tagihan SPP (Unpaid)</th>
                            <th className="py-2.5 px-3">Tagihan Lain-lain (Misc)</th>
                            <th className="py-2.5 px-3">Bulan SPP Lunas</th>
                            <th className="py-2.5 px-3 text-right">Tindakan Pengingat</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredClassStudents.map((student) => {
                            const overdueBills = sortSppBills(bills.filter(b => b.studentId === student.id && (b.status === 'unpaid' || b.status === 'pending') && isSppBillOverdue(b) && (!isMutationStudent(student) || checkIsBillActiveInHomeroom(b, student.id, bills))));
                            const totalUnpaid = overdueBills.reduce((sum, b) => sum + b.amount, 0);
                            const paidBills = sortSppBills(bills.filter(b => b.studentId === student.id && b.status === 'paid'));

                            const studentMiscBills = (miscBills || []).filter(b => b.studentId === student.id);
                            const unpaidMisc = studentMiscBills.filter(b => getMiscBillRemainingAmount(b) > 0);
                            const totalUnpaidMisc = unpaidMisc.reduce((sum, b) => sum + getMiscBillRemainingAmount(b), 0);
                            const totalPartialPaidMisc = unpaidMisc.reduce((sum, b) => sum + getMiscBillPaidAmount(b), 0);
                            const hasInstallmentProgress = unpaidMisc.some(b => getMiscBillPaidAmount(b) > 0);

                            return (
                              <tr key={student.id} className="hover:bg-slate-50/30 transition-colors">
                                <td className="py-3 px-3">
                                  <div className="font-semibold text-slate-800">{student.name}</div>
                                  <div className="text-[10px] text-slate-400 font-bold font-mono">NIS: {student.nis}</div>
                                </td>
                                <td className="py-3 px-3 font-mono font-bold text-slate-700">
                                  {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(student.savingsBalance || 0)}
                                </td>
                                <td className="py-3 px-3">
                                  {overdueBills.length === 0 ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">
                                      <CheckCircle size={10} /> Lunas SPP
                                    </span>
                                  ) : (
                                    <div className="flex flex-col gap-1">
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-600 bg-rose-50 border border-rose-100 px-2 py-0.5 rounded-full w-max animate-pulse">
                                        ⚠️ Menunggak SPP
                                      </span>
                                      <span className="font-mono text-rose-700 font-semibold text-[10.5px]">
                                        Total: {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(totalUnpaid)}
                                      </span>
                                      <span className="text-[9px] text-rose-500 font-medium">
                                        Tunggakan: {overdueBills.map(b => `${b.month} ${b.year}`).join(', ')}
                                      </span>
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-3">
                                  {unpaidMisc.length === 0 ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">
                                      <CheckCircle size={10} /> Lunas Iuran
                                    </span>
                                  ) : (
                                    <div className="flex flex-col gap-1">
                                      <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full w-max border ${
                                        hasInstallmentProgress
                                          ? 'text-amber-700 bg-amber-50 border-amber-200'
                                          : 'text-indigo-600 bg-indigo-50 border-indigo-100'
                                      }`}>
                                        {hasInstallmentProgress ? `⏳ ${unpaidMisc.length} Belum Lunas (Cicilan)` : `⚠️ ${unpaidMisc.length} Tertunda`}
                                      </span>
                                      <span className="font-mono text-indigo-700 font-semibold text-[10.5px]">
                                        Sisa: {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(totalUnpaidMisc)}
                                      </span>
                                      {totalPartialPaidMisc > 0 && (
                                        <span className="font-mono text-emerald-600 font-semibold text-[9.5px]">
                                          Terbayar: {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(totalPartialPaidMisc)}
                                        </span>
                                      )}
                                      <span
                                        className="text-[9px] text-slate-500 font-medium truncate max-w-[180px]"
                                        title={unpaidMisc.map(b => {
                                          const paid = getMiscBillPaidAmount(b);
                                          const rem = getMiscBillRemainingAmount(b);
                                          const fmt = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(n);
                                          return paid > 0 ? `${b.title} (Sisa ${fmt(rem)} / Terbayar ${fmt(paid)})` : `${b.title} (${fmt(rem)})`;
                                        }).join(', ')}
                                      >
                                        Iuran: {unpaidMisc.map(b => b.title).join(', ')}
                                      </span>
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-3">
                                  {paidBills.length === 0 ? (
                                    <span className="text-[10px] text-slate-400 italic">Belum ada</span>
                                  ) : (
                                    <div className="flex flex-wrap gap-1 max-w-[200px]">
                                      {paidBills.map(b => (
                                        <span key={b.id} className="inline-flex items-center gap-0.5 text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-150 px-1.5 py-0.5 rounded-md">
                                          ✓ {b.month} {b.year}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-right">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setRecapModalStudent(student)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10.5px] font-extrabold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 shadow-2xs transition-all cursor-pointer shrink-0"
                                      title="Cetak Rekapitulasi Keuangan Siswa (PDF)"
                                    >
                                      <FileText size={12} /> Rekap PDF
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setPassbookStudent(student)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10.5px] font-extrabold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 shadow-2xs transition-all cursor-pointer shrink-0"
                                      title="Cetak Mutasi Buku Tabungan Siswa"
                                    >
                                      <Printer size={12} /> Cetak Mutasi
                                    </button>
                                    {(overdueBills.length > 0 || unpaidMisc.length > 0) ? (
                                      <button
                                        type="button"
                                        onClick={() => copyWaReminder(student, overdueBills, unpaidMisc)}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10.5px] font-extrabold shadow-xs transition-all cursor-pointer shrink-0 ${
                                          copiedStudentId === student.id
                                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-250 animate-pulse'
                                            : 'bg-indigo-50 border border-indigo-100 hover:bg-indigo-150 text-indigo-700 hover:text-indigo-850'
                                        }`}
                                      >
                                        {copiedStudentId === student.id ? (
                                          <>
                                            <Check size={12} className="text-emerald-600 font-black" />
                                            Reminder Tersalin!
                                          </>
                                        ) : (
                                          <>
                                            <Copy size={12} />
                                            Salin WA Reminder
                                          </>
                                        )}
                                      </button>
                                    ) : null}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile View (Bento Cards to avoid scroll completely) */}
                    <div className="block md:hidden space-y-4">
                      {filteredClassStudents.map((student) => {
                        const overdueBills = sortSppBills(bills.filter(b => b.studentId === student.id && (b.status === 'unpaid' || b.status === 'pending') && isSppBillOverdue(b) && (!isMutationStudent(student) || checkIsBillActiveInHomeroom(b, student.id, bills))));
                        const totalUnpaid = overdueBills.reduce((sum, b) => sum + b.amount, 0);
                        const paidBills = sortSppBills(bills.filter(b => b.studentId === student.id && b.status === 'paid'));

                        const studentMiscBills = (miscBills || []).filter(b => b.studentId === student.id);
                        const unpaidMisc = studentMiscBills.filter(b => getMiscBillRemainingAmount(b) > 0);
                        const totalUnpaidMisc = unpaidMisc.reduce((sum, b) => sum + getMiscBillRemainingAmount(b), 0);

                        return (
                          <div key={student.id} className="bg-slate-50/50 border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
                            {/* Header: Name and NIS */}
                            <div className="flex justify-between items-start gap-2 pb-2.5 border-b border-rose-100">
                              <div>
                                <div className="font-extrabold text-slate-800 text-xs sm:text-sm">{student.name}</div>
                                <div className="text-[10px] text-slate-400 font-bold font-mono mt-0.5">NIS: {student.nis}</div>
                              </div>
                              <div className="flex flex-col gap-1 items-end">
                                {overdueBills.length === 0 ? (
                                  <span className="inline-flex items-center gap-1 text-[9px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                    ✓ Lunas SPP
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[9px] font-black text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full animate-pulse">
                                    ⚠️ Tunggakan SPP
                                  </span>
                                )}
                                {unpaidMisc.length === 0 ? (
                                  <span className="inline-flex items-center gap-1 text-[9px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                    ✓ Lunas Iuran
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[9px] font-black text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
                                    ⚠️ {unpaidMisc.length} Iuran Tertunda
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Stats Grid */}
                            <div className="grid grid-cols-2 gap-3.5 text-left">
                              <div>
                                <span className="block text-[8px] font-extrabold text-slate-400 uppercase tracking-wider">Saldo Tabungan</span>
                                <span className="block font-mono font-bold text-xs text-slate-700 mt-1">
                                  {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(student.savingsBalance || 0)}
                                </span>
                              </div>
                              <div>
                                <span className="block text-[8px] font-extrabold text-slate-400 uppercase tracking-wider">Total Sisa Belum Bayar</span>
                                {overdueBills.length === 0 && unpaidMisc.length === 0 ? (
                                  <span className="block font-mono font-bold text-xs text-emerald-600 mt-1">Rp 0</span>
                                ) : (
                                  <span className="block font-mono font-bold text-xs text-rose-700 mt-1">
                                    {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(totalUnpaid + totalUnpaidMisc)}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Month details if overdue */}
                            {overdueBills.length > 0 && (
                              <div className="bg-rose-50/40 border border-rose-100/60 rounded-lg p-2 text-left">
                                <span className="block text-[8px] font-black text-rose-500 uppercase tracking-wider mb-0.5">Detail Bulan Menunggak:</span>
                                <p className="text-[9.5px] text-rose-650 font-semibold leading-relaxed">
                                  {overdueBills.map(b => `${b.month} ${b.year}`).join(', ')}
                                </p>
                              </div>
                            )}

                            {/* Unpaid Misc details if overdue */}
                            {unpaidMisc.length > 0 && (
                              <div className="bg-indigo-50/40 border border-indigo-100/60 rounded-lg p-2 text-left">
                                <span className="block text-[8px] font-black text-indigo-500 uppercase tracking-wider mb-0.5">Iuran Lain-lain Belum Lunas:</span>
                                <p className="text-[9.5px] text-indigo-650 font-semibold leading-relaxed">
                                  {unpaidMisc.map(b => {
                                    const paid = getMiscBillPaidAmount(b);
                                    const rem = getMiscBillRemainingAmount(b);
                                    const fmt = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(n);
                                    return paid > 0
                                      ? `${b.title} (Sisa ${fmt(rem)} | Terbayar ${fmt(paid)})`
                                      : `${b.title} (${fmt(rem)})`;
                                  }).join(', ')}
                                </p>
                              </div>
                            )}

                            {/* Paid Months Section */}
                            <div>
                              <span className="block text-[8px] font-extrabold text-slate-400 uppercase tracking-wider mb-1">Bulan SPP Lunas:</span>
                              {paidBills.length === 0 ? (
                                <span className="text-[10px] text-slate-400 italic">Belum ada bulan lunas</span>
                              ) : (
                                <div className="flex flex-wrap gap-1 mt-0.5">
                                  {paidBills.map(b => (
                                    <span key={b.id} className="inline-flex items-center gap-0.5 text-[8.5px] font-black text-emerald-700 bg-emerald-50/80 border border-emerald-150 px-1.5 py-0.5 rounded-md">
                                      ✓ {b.month} {b.year}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Action Buttons */}
                            <div className="mt-1 pt-2.5 border-t border-slate-150 flex flex-col gap-2">
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => setRecapModalStudent(student)}
                                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 shadow-2xs transition-all cursor-pointer"
                                  title="Cetak Rekapitulasi Keuangan Siswa (PDF)"
                                >
                                  <FileText size={13} /> Cetak Rekap PDF
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPassbookStudent(student)}
                                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 shadow-2xs transition-all cursor-pointer"
                                  title="Cetak Mutasi Buku Tabungan Siswa"
                                >
                                  <Printer size={13} /> Buku Tabungan
                                </button>
                              </div>

                              {/* Action WA Reminder */}
                              {(overdueBills.length > 0 || unpaidMisc.length > 0) && (
                                <button
                                  type="button"
                                  onClick={() => copyWaReminder(student, overdueBills, unpaidMisc)}
                                  className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-black shadow-xs transition-colors cursor-pointer ${
                                    copiedStudentId === student.id
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-250'
                                      : 'bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {copiedStudentId === student.id ? (
                                    <>
                                      <Check size={12} className="text-emerald-600 font-bold" />
                                      WA Reminder Tersalin!
                                    </>
                                  ) : (
                                    <>
                                      <Copy size={12} />
                                      Salin Pesan WA Reminder
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {activeSubTab === 'perkembangan' && (
            <div className="flex flex-col gap-6 text-left">
              {selectedJournalTab === 'menu' ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
                  <div className="pb-4 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                    <div>
                      <h3 className="text-slate-900 font-extrabold text-base flex items-center gap-2">
                        <span>📋</span> Sistem Jurnal & Layanan Kerja Wali Kelas
                      </h3>
                      <p className="text-slate-500 text-xs mt-1">
                        Pencatatan perkembangan, ketertiban, bimbingan, penyebaran informasi, dan aktivitas koordinasi kelas {currentTeacher.className}.
                      </p>
                    </div>
                    <div className="text-right text-[10px] font-mono text-slate-400 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0">
                      Kelas: {currentTeacher.className} • Wali: {currentTeacher.name}
                    </div>
                  </div>

                  {/* Visual list of 5 Journals resembling the requested screenshot */}
                  <div className="mt-6 flex flex-col divide-y divide-slate-150 border border-slate-200 rounded-2xl overflow-hidden bg-slate-50/20">
                    
                    {/* JOURNAL 1: Catatan Perkembangan Siswa */}
                    <div className="p-5 hover:bg-slate-50/50 transition-colors flex flex-col md:flex-row gap-5 items-start">
                      <div className="w-11 h-11 rounded-xl bg-orange-100/80 text-orange-600 flex items-center justify-center font-bold text-xl shrink-0 mt-1">
                        📈
                      </div>
                      <div className="flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-extrabold text-slate-900 text-sm hover:text-blue-600 cursor-pointer" onClick={() => setSelectedJournalTab('development')}>
                            Jurnal Catatan Perkembangan Siswa
                          </h4>
                          <span className="bg-green-600 text-white text-[9.5px] font-black uppercase px-2 py-0.5 rounded tracking-wide font-sans">
                            Wali Kelas
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1.5 leading-relaxed max-w-xl">
                          Mencatat perkembangan akademik, sikap, prestasi, minat, serta catatan kompetensi khusus siswa kelas secara periodik. Dilengkapi fitur rekap print per siswa.
                        </p>
                      </div>
                      <div className="w-full md:w-56 shrink-0 text-slate-600 text-[11px] leading-relaxed select-none">
                        <ul className="list-disc pl-4 space-y-0.5 font-medium">
                          <li>Nama siswa & NIS</li>
                          <li>Kategori (Sikap/Akademik)</li>
                          <li>Saran/Uraian perkembangan</li>
                          <li><strong>Cetak Gabungan Per Siswa</strong></li>
                        </ul>
                      </div>
                      <div className="shrink-0 mt-1">
                        <button
                          onClick={() => setSelectedJournalTab('development')}
                          className="w-full sm:w-auto px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-all shadow-sm cursor-pointer"
                        >
                          Masuk Jurnal →
                        </button>
                      </div>
                    </div>

                    {/* JOURNAL 2: Pelanggaran & Tindak Lanjut */}
                    <div className="p-5 hover:bg-slate-50/50 transition-colors flex flex-col md:flex-row gap-5 items-start">
                      <div className="w-11 h-11 rounded-xl bg-amber-100/85 text-amber-600 flex items-center justify-center font-bold text-xl shrink-0 mt-1">
                        ⚠️
                      </div>
                      <div className="flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-extrabold text-slate-900 text-sm hover:text-blue-600 cursor-pointer" onClick={() => setSelectedJournalTab('infraction')}>
                            Jurnal Pelanggaran & Tindak Lanjut
                          </h4>
                          <span className="bg-green-600 text-white text-[9.5px] font-black uppercase px-2 py-0.5 rounded tracking-wide font-sans">
                            Wali Kelas
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1.5 leading-relaxed max-w-xl">
                          Mencatat pelanggaran tata tertib sekolah, detail waktu/lokasi peristiwa, sanksi atau pembinaan yang diberikan, serta memantau status penyelesaiannya.
                        </p>
                      </div>
                      <div className="w-full md:w-56 shrink-0 text-slate-600 text-[11px] leading-relaxed select-none">
                        <ul className="list-disc pl-4 space-y-0.5 font-medium">
                          <li>Jenis Pelanggaran</li>
                          <li>Tanggal, Waktu, Tempat</li>
                          <li>Tindak Lanjut / Sanksi / Pembinaan</li>
                          <li>Status Penyelesaian</li>
                        </ul>
                      </div>
                      <div className="shrink-0 mt-1">
                        <button
                          onClick={() => setSelectedJournalTab('infraction')}
                          className="w-full sm:w-auto px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-all shadow-sm cursor-pointer"
                        >
                          Masuk Jurnal →
                        </button>
                      </div>
                    </div>

                    {/* JOURNAL 3: Bimbingan & Konseling */}
                    <div className="p-5 hover:bg-slate-50/50 transition-colors flex flex-col md:flex-row gap-5 items-start">
                      <div className="w-11 h-11 rounded-xl bg-purple-100/80 text-purple-600 flex items-center justify-center font-bold text-xl shrink-0 mt-1">
                        👥
                      </div>
                      <div className="flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-extrabold text-slate-900 text-sm hover:text-blue-600 cursor-pointer" onClick={() => setSelectedJournalTab('counseling')}>
                            Jurnal Bimbingan & Konseling
                          </h4>
                          <span className="bg-green-600 text-white text-[9.5px] font-black uppercase px-2 py-0.5 rounded tracking-wide font-sans">
                            Wali Kelas
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1.5 leading-relaxed max-w-xl">
                          Medokumentasikan jalannya bimbingan atau konseling personal yang diberikan kepada siswa bermasalah maupun konsultasi regulasi belajarnya.
                        </p>
                      </div>
                      <div className="w-full md:w-56 shrink-0 text-slate-600 text-[11px] leading-relaxed select-none">
                        <ul className="list-disc pl-4 space-y-0.5 font-medium">
                          <li>Nama Siswa Bimbingan</li>
                          <li>Topik / Permasalahan Utama</li>
                          <li>Tindakan / Solusi Solutif</li>
                          <li>Hasil dan Tindak Lanjut Nyata</li>
                        </ul>
                      </div>
                      <div className="shrink-0 mt-1">
                        <button
                          onClick={() => setSelectedJournalTab('counseling')}
                          className="w-full sm:w-auto px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-all shadow-sm cursor-pointer"
                        >
                          Masuk Jurnal →
                        </button>
                      </div>
                    </div>

                    {/* JOURNAL 4: Informasi & Pengumuman Kelas */}
                    <div className="p-5 hover:bg-slate-50/50 transition-colors flex flex-col md:flex-row gap-5 items-start">
                      <div className="w-11 h-11 rounded-xl bg-teal-100/80 text-teal-600 flex items-center justify-center font-bold text-xl shrink-0 mt-1">
                        📢
                      </div>
                      <div className="flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-extrabold text-slate-900 text-sm hover:text-blue-600 cursor-pointer" onClick={() => setSelectedJournalTab('announcement')}>
                            Jurnal Informasi & Pengumuman Kelas
                          </h4>
                          <span className="bg-green-600 text-white text-[9.5px] font-black uppercase px-2 py-0.5 rounded tracking-wide font-sans">
                            Wali Kelas
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1.5 leading-relaxed max-w-xl">
                          Menyimpan dan mempublikasi pengumuman penting/studi wisata/edukasi bagi siswa dewan kelas maupun informasi koordinasi langsung dengan wali murid.
                        </p>
                      </div>
                      <div className="w-full md:w-56 shrink-0 text-slate-600 text-[11px] leading-relaxed select-none">
                        <ul className="list-disc pl-4 space-y-0.5 font-medium">
                          <li>Judul & Isi Informasi Ringkas</li>
                          <li>Tanggal Efektif/Batas Kirim</li>
                          <li>Target Penerima (Siswa/Ortu/Semua)</li>
                          <li>Status Dibaca & Konfirmasi</li>
                        </ul>
                      </div>
                      <div className="shrink-0 mt-1">
                        <button
                          onClick={() => setSelectedJournalTab('announcement')}
                          className="w-full sm:w-auto px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-all shadow-sm cursor-pointer"
                        >
                          Masuk Jurnal →
                        </button>
                      </div>
                    </div>

                    {/* JOURNAL 5: Rapat / Koordinasi */}
                    <div className="p-5 hover:bg-slate-50/50 transition-colors flex flex-col md:flex-row gap-5 items-start">
                      <div className="w-11 h-11 rounded-xl bg-yellow-100/90 text-yellow-700 flex items-center justify-center font-bold text-xl shrink-0 mt-1">
                        📁
                      </div>
                      <div className="flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-extrabold text-slate-900 text-sm hover:text-blue-600 cursor-pointer" onClick={() => setSelectedJournalTab('meeting')}>
                            Jurnal Rapat / Koordinasi
                          </h4>
                          <span className="bg-green-600 text-white text-[9.5px] font-black uppercase px-2 py-0.5 rounded tracking-wide font-sans">
                            Wali Kelas
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1.5 leading-relaxed max-w-xl">
                          Mencatat notulensi rapat paguyuban, kordinasi komite sekolah, maupun rapat koordinasi dewan guru kelas untuk melacak kesepakatan eksternal.
                        </p>
                      </div>
                      <div className="w-full md:w-56 shrink-0 text-slate-600 text-[11px] leading-relaxed select-none">
                        <ul className="list-disc pl-4 space-y-0.5 font-medium">
                          <li>Jenis Rapat (Ortu, Guru, Komite, dll)</li>
                          <li>Tanggal & Jumlah Peserta</li>
                          <li>Agenda Utama & Hasil Keputusan</li>
                          <li>Rencana Tindak Lanjut Rapat</li>
                        </ul>
                      </div>
                      <div className="shrink-0 mt-1">
                        <button
                          onClick={() => setSelectedJournalTab('meeting')}
                          className="w-full sm:w-auto px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-all shadow-sm cursor-pointer"
                        >
                          Masuk Jurnal →
                        </button>
                      </div>
                    </div>

                  </div>
                </div>
              ) : null}

              {/* SECTION 1 WORKSPACE: Catatan Perkembangan Siswa */}
              {selectedJournalTab === 'development' && (
                <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-4 border-b border-slate-150">
                    <div>
                      <button
                        onClick={() => setSelectedJournalTab('menu')}
                        className="mb-2 px-2.5 py-1 text-xs font-extrabold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg flex items-center gap-1.5 transition-all focus:outline-none cursor-pointer"
                      >
                        <ArrowLeft size={12} />
                        <span>Kembali ke Hub Jurnal Wali Kelas</span>
                      </button>
                      <h3 className="text-slate-900 font-extrabold text-sm flex items-center gap-2 mt-1">
                        <span className="p-1 px-1.5 bg-orange-50 text-orange-600 rounded-lg text-xs">📈</span>
                        Jurnal Catatan Perkembangan Siswa
                      </h3>
                      <p className="text-slate-500 text-xs mt-0.5">
                        Mencatat perkembangan akademik, sikap, prestasi, minat, serta catatan penting khusus secara terpadu.
                      </p>
                    </div>
                    <div className="text-right text-[10px] font-mono text-slate-400 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0 select-none">
                      Wali Kelas: {currentTeacher.name} ({currentTeacher.className})
                    </div>
                  </div>

                  {/* COMPOSITE PRINT PER SISWA BANNER */}
                  <div className="mt-5 bg-orange-50 border border-orange-200 rounded-xl p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 shadow-2xs">
                    <div>
                      <h4 className="text-xs font-black text-orange-905 flex items-center gap-1.5">
                        🖨️ Cetak Jurnal Gabungan per Siswa
                      </h4>
                      <p className="text-[11px] text-orange-700 mt-1 leading-relaxed">
                        Pilih nama siswa dibawah ini untuk mengompilasi seluruh catatan jurnal perkembangan bersangkutan, memformat, dan mengunduh laporan rekap resmi secara instan.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 w-full md:w-auto shrink-0 mt-1 md:mt-0">
                      <select
                        value={printTargetStudentId}
                        onChange={(e) => setPrintTargetStudentId(e.target.value)}
                        className="bg-white border border-orange-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:outline-none cursor-pointer w-full md:w-48 shadow-xxs"
                      >
                        <option value="">-- Pilih Nama Siswa --</option>
                        {classStudents.sort((a,b)=>a.name.localeCompare(b.name)).map(student => (
                          <option key={student.id} value={student.id}>{student.name} ({student.nis})</option>
                        ))}
                      </select>
                      <button
                        onClick={handlePrintCombinedPerStudent}
                        disabled={!printTargetStudentId}
                        className="bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-bold px-3 py-1.5 rounded-lg whitespace-nowrap cursor-pointer flex items-center gap-1.5 shadow-xs transition-colors"
                      >
                        <Printer size={12} />
                        <span>Cetak Laporan</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 items-start">
                    {/* Form Perkembangan */}
                    <form onSubmit={handleSaveDevLog} className="lg:col-span-5 flex flex-col gap-4 border border-slate-200 bg-slate-50/50 p-5 rounded-2xl shadow-inner">
                      <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-widest block pb-1 border-b border-slate-200">
                        📝 Buat Catatan Jurnal Baru
                      </span>

                      {/* Siswa */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Nama Siswa Bimbingan</label>
                        <select
                          value={selectedLogStudentId}
                          onChange={(e) => setSelectedLogStudentId(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:ring-2 focus:ring-slate-900 focus:border-transparent focus:outline-none cursor-pointer"
                          required
                        >
                          <option value="">-- Pilih Siswa --</option>
                          {classStudents
                            .sort((a, b) => a.name.localeCompare(b.name))
                            .map(student => (
                              <option key={student.id} value={student.id}>
                                {student.name} ({student.nis})
                              </option>
                            ))}
                        </select>
                      </div>

                      {/* Tanggal & Kategori */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Tanggal</label>
                          <input
                            type="date"
                            value={logDate}
                            onChange={(e) => setLogDate(e.target.value)}
                            max={todayStr}
                            required
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 focus:ring-2 focus:ring-slate-900 focus:border-transparent focus:outline-none cursor-pointer"
                          />
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Kategori Perkembangan</label>
                          <select
                            value={logCategory}
                            onChange={(e) => setLogCategory(e.target.value as any)}
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 focus:ring-2 focus:ring-slate-900 focus:border-transparent focus:outline-none cursor-pointer"
                          >
                            <option value="Akademik">Akademik</option>
                            <option value="Sikap">Sikap / Perilaku</option>
                            <option value="Prestasi">Prestasi</option>
                            <option value="Minat">Minat & Bakat</option>
                            <option value="Catatan Khusus">Catatan Khusus</option>
                          </select>
                        </div>
                      </div>

                      {/* Rincian Notes */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Uraian / Rincian Catatan Jurnal</label>
                        <textarea
                          value={logNotes}
                          onChange={(e) => setLogNotes(e.target.value)}
                          placeholder="Uraikan catatan perkembangan, prestasi, atau evaluasi peristiwa..."
                          rows={4}
                          required
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 placeholder-slate-400 focus:ring-2 focus:ring-slate-900 focus:border-transparent focus:outline-none leading-relaxed"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={savingLog}
                        className="w-full mt-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl py-2 px-4 text-xs font-bold cursor-pointer transition-all flex items-center justify-center gap-2 shadow-sm disabled:opacity-50"
                      >
                        {savingLog ? (
                          <>
                            <Loader2 size={14} className="animate-spin" />
                            <span>Menyimpan...</span>
                          </>
                        ) : (
                          <>
                            <Plus size={14} className="stroke-[2.5px]" />
                            <span>Simpan Jurnal Perkembangan</span>
                          </>
                        )}
                      </button>
                    </form>

                    {/* Historical Logs List */}
                    <div className="lg:col-span-7 flex flex-col gap-4">
                      {/* Search & Filter bar perkembangan */}
                      <div className="flex flex-col sm:flex-row gap-2 bg-slate-50 border border-slate-200 p-3 rounded-xl">
                        <div className="relative flex-1">
                          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            value={devLogSearch}
                            onChange={(e) => setDevLogSearch(e.target.value)}
                            placeholder="Cari nama siswa..."
                            className="w-full bg-white border border-slate-200 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-900"
                          />
                        </div>
                        <select
                          value={devLogFilterCategory}
                          onChange={(e) => setDevLogFilterCategory(e.target.value)}
                          className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                        >
                          <option value="All">Semua Kategori</option>
                          <option value="Akademik">Akademik</option>
                          <option value="Sikap">Sikap</option>
                          <option value="Prestasi">Prestasi</option>
                          <option value="Minat">Minat</option>
                          <option value="Catatan Khusus">Catatan Khusus</option>
                        </select>
                      </div>

                      {loadingDevLogs ? (
                        <div className="py-20 text-center flex flex-col items-center justify-center gap-2 text-slate-400">
                          <Loader2 className="animate-spin" size={24} />
                          <span className="text-xs font-bold">Memuat riwayat...</span>
                        </div>
                      ) : filteredDevLogs.length === 0 ? (
                        <div className="p-12 border border-dashed border-slate-200 bg-slate-50/50 rounded-2xl text-center flex flex-col items-center justify-center gap-2 select-none">
                          <span className="text-2xl">📭</span>
                          <h4 className="text-slate-800 font-bold text-xs">Belum ada catatan ditemukan</h4>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-3 max-h-[500px] overflow-y-auto pr-1">
                          {filteredDevLogs.map((log) => {
                            const badgeClasses: Record<string, string> = {
                              'Akademik': 'bg-blue-50 text-blue-700 border-blue-200',
                              'Sikap': 'bg-emerald-50 text-emerald-700 border-emerald-200',
                              'Prestasi': 'bg-amber-50 text-amber-700 border-amber-200',
                              'Minat': 'bg-purple-50 text-purple-700 border-purple-200',
                              'Catatan Khusus': 'bg-rose-50 text-rose-700 border-rose-200'
                            };
                            return (
                              <div key={log.id} className="border border-slate-200 rounded-xl p-4 bg-white hover:border-slate-300 transition-all flex flex-col gap-2 relative shadow-xxs">
                                <div className="flex justify-between items-start gap-4">
                                  <div className="flex items-center gap-2.5">
                                    <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center shrink-0 font-bold text-slate-700 text-xs">
                                      {log.studentName.slice(0, 2)}
                                    </div>
                                    <div>
                                      <h4 className="text-xs font-black text-slate-900">{log.studentName}</h4>
                                      <span className="text-[9.5px] text-slate-400 font-bold block mt-0.5">Kelas {log.className} • {log.date}</span>
                                    </div>
                                  </div>
                                  <span className={`px-2 py-0.5 rounded-full border text-[8.5px] font-extrabold uppercase ${badgeClasses[log.category] || 'bg-slate-50'}`}>
                                    {log.category}
                                  </span>
                                </div>
                                <p className="text-[11px] leading-relaxed text-slate-700 italic bg-slate-50 p-2.5 rounded-lg border border-slate-100 mt-1">
                                  &ldquo;{log.notes}&rdquo;
                                </p>
                                <div className="flex justify-end gap-2 border-t border-slate-100 pt-2 pb-1 mt-1">
                                  <button
                                    onClick={() => printSingleDevelopmentLog(log, schoolIdentity, currentTeacher.name)}
                                    className="px-2 py-1 border border-slate-200 hover:bg-slate-50 text-[10px] rounded font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                                  >
                                    <Printer size={11} /> Cetak
                                  </button>
                                  <button
                                    onClick={() => handleDeleteDevLog(log.id)}
                                    className="px-2 py-1 border border-rose-100 hover:bg-rose-50 text-[10px] rounded font-bold text-rose-600 flex items-center gap-1 cursor-pointer"
                                  >
                                    <Trash2 size={11} /> Hapus
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* SECTION 2 WORKSPACE: Jurnal Pelanggaran & Tindak Lanjut */}
              {selectedJournalTab === 'infraction' && (
                <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-4 border-b border-slate-150">
                    <div>
                      <button
                        onClick={() => setSelectedJournalTab('menu')}
                        className="mb-2 px-2.5 py-1 text-xs font-extrabold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg flex items-center gap-1.5 transition-all focus:outline-none cursor-pointer"
                      >
                        <ArrowLeft size={12} />
                        <span>Kembali ke Hub Jurnal Wali Kelas</span>
                      </button>
                      <h3 className="text-slate-900 font-extrabold text-sm flex items-center gap-2 mt-1">
                        <span className="p-1 px-1.5 bg-rose-50 text-rose-600 rounded-lg text-xs">⚠️</span>
                        Jurnal Pelanggaran & Tindak Lanjut Siswa
                      </h3>
                      <p className="text-slate-500 text-xs mt-0.5">
                        Mendata pelanggaran tata tertib harian kelas beserta poin pelanggaran harian serta skema bimbingan kedisiplinan wali kelas.
                      </p>
                    </div>
                    <div className="text-right text-[10px] font-mono text-slate-400 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0 select-none">
                      Kelas: {currentTeacher.className}
                    </div>
                  </div>

                  {/* COMPOSITE PRINT PER SISWA BANNER */}
                  <div className="mt-5 bg-rose-50 border border-rose-200 rounded-xl p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 shadow-2xs">
                    <div>
                      <h4 className="text-xs font-black text-rose-950 flex items-center gap-1.5">
                        🖨️ Cetak Jurnal Gabungan per Siswa
                      </h4>
                      <p className="text-[11px] text-rose-700 mt-1 leading-relaxed">
                        Pilih nama siswa di bawah ini untuk mengompilasi seluruh catatan jurnal gabungan perkembangan, pelanggaran, bimbingan, pengumuman, dan rapat secara instan.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 w-full md:w-auto shrink-0 mt-1 md:mt-0">
                      <select
                        value={printTargetStudentId}
                        onChange={(e) => setPrintTargetStudentId(e.target.value)}
                        className="bg-white border border-rose-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:outline-none cursor-pointer w-full md:w-48 shadow-xxs"
                      >
                        <option value="">-- Pilih Nama Siswa --</option>
                        {classStudents.sort((a,b)=>a.name.localeCompare(b.name)).map(student => (
                          <option key={student.id} value={student.id}>{student.name} ({student.nis})</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handlePrintCombinedPerStudent}
                        disabled={!printTargetStudentId}
                        className="bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold px-3 py-1.5 rounded-lg whitespace-nowrap cursor-pointer flex items-center gap-1.5 shadow-xs transition-colors"
                      >
                        <Printer size={12} />
                        <span>Cetak Laporan</span>
                      </button>
                    </div>
                  </div>

                  {/* Toggle referensi aturan panel */}
                  <div className="mt-4 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setShowRuleCrudPanel(!showRuleCrudPanel);
                        fetchInfractionRules();
                      }}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg border border-slate-200 text-xs font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>{showRuleCrudPanel ? "❌ Tutup Rubrik Poin CRUD" : "⚙️ Kelola Rubrik Poin Pelanggaran (CRUD)"}</span>
                    </button>
                  </div>

                  {/* Panel CRUD Master Aturan Pelanggaran */}
                  {showRuleCrudPanel && (
                    <div className="mt-4 border border-rose-200 bg-rose-50/20 p-5 rounded-2xl shadow-xs flex flex-col gap-4">
                      <div className="flex justify-between items-center pb-2 border-b border-rose-100">
                        <h4 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                          ⚙️ Konfigurasi Rubrik & Referensi Poin Pelanggaran (CRUD)
                        </h4>
                        <span className="text-[10px] font-mono text-rose-700 bg-rose-100 px-2 py-0.5 rounded-md font-bold">
                          {infractionRules.length} Aturan Aktif
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                        {/* Form Tambah/Edit Aturan */}
                        <form onSubmit={handleSaveRule} className="md:col-span-4 bg-white border border-slate-100 p-4 rounded-xl flex flex-col gap-3 shadow-2xs">
                          <span className="text-[10px] font-black text-rose-800 uppercase tracking-widest block border-b border-slate-100 pb-1">
                            {editingRuleId ? "✏️ Edit Aturan" : "➕ Tambah Referensi Baru"}
                          </span>

                          <div className="flex flex-col gap-1.5">
                            <label className="text-[9.5px] font-bold text-slate-500 uppercase">Deskripsi Pelanggaran</label>
                            <textarea
                              value={ruleNameInput}
                              onChange={(e) => setRuleNameInput(e.target.value)}
                              placeholder="Misal: Tidak memakai atribut upacara lengkap..."
                              rows={2}
                              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none"
                              required
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div className="flex flex-col gap-1.5">
                              <label className="text-[9.5px] font-bold text-slate-500 uppercase">Bobot Poin</label>
                              <input
                                type="number"
                                value={rulePointsInput}
                                onChange={(e) => setRulePointsInput(Number(e.target.value) || 0)}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                                min={1}
                                required
                              />
                            </div>

                            <div className="flex flex-col gap-1.5">
                              <label className="text-[9.5px] font-bold text-slate-500 uppercase">Tingkatan</label>
                              <select
                                value={ruleCategoryInput}
                                onChange={(e) => setRuleCategoryInput(e.target.value)}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                              >
                                <option value="Ringan">Ringan</option>
                                <option value="Sedang">Sedang</option>
                                <option value="Berat">Berat</option>
                              </select>
                            </div>
                          </div>

                          <div className="flex gap-2 mt-1">
                            <button
                              type="submit"
                              className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs py-1.5 rounded-lg transition-colors cursor-pointer"
                            >
                              {editingRuleId ? "Simpan Perubahan" : "Simpan Aturan"}
                            </button>
                            {editingRuleId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingRuleId(null);
                                  setRuleNameInput('');
                                  setRulePointsInput(5);
                                  setRuleCategoryInput('Ringan');
                                }}
                                className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
                              >
                                Batal
                              </button>
                            )}
                          </div>
                        </form>

                        {/* Tabel / List Referensi */}
                        <div className="md:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-black text-[9px]">
                                <th className="p-2.5 pl-4">Deskripsi Pelanggaran / Aturan</th>
                                <th className="p-2.5 text-center">Poin</th>
                                <th className="p-2.5 text-center">Tingkat</th>
                                <th className="p-2.5 text-right pr-4">Aksi</th>
                              </tr>
                            </thead>
                            <tbody>
                              {loadingRules ? (
                                <tr>
                                  <td colSpan={4} className="p-8 text-center text-slate-400">Memuat acuan...</td>
                                </tr>
                              ) : infractionRules.length === 0 ? (
                                <tr>
                                  <td colSpan={4} className="p-8 text-center text-slate-400">Belum ada acuan aturan.</td>
                                </tr>
                              ) : (
                                infractionRules.map(rule => (
                                  <tr key={rule.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50">
                                    <td className="p-2.5 pl-4 font-medium text-slate-800 max-w-xs truncate">{rule.name}</td>
                                    <td className="p-2.5 text-center font-bold text-rose-600 font-mono">{rule.points} pt</td>
                                    <td className="p-2.5 text-center">
                                      <span className={`px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase ${
                                        rule.category === 'Ringan' ? 'bg-slate-100 text-slate-600' :
                                        rule.category === 'Sedang' ? 'bg-amber-50 text-amber-600 border border-amber-100' :
                                        'bg-red-50 text-red-600 border border-red-100'
                                      }`}>
                                        {rule.category}
                                      </span>
                                    </td>
                                    <td className="p-2.5 text-right pr-4 shrink-0 whitespace-nowrap font-bold">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingRuleId(rule.id);
                                          setRuleNameInput(rule.name);
                                          setRulePointsInput(rule.points);
                                          setRuleCategoryInput(rule.category);
                                        }}
                                        className="text-indigo-600 hover:text-indigo-800 font-extrabold mr-2 cursor-pointer"
                                      >
                                        Edit
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteRule(rule.id)}
                                        className="text-rose-600 hover:text-rose-800 font-extrabold cursor-pointer"
                                      >
                                        Hapus
                                      </button>
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 items-start">
                    {/* Form Input Pelanggaran */}
                    <form onSubmit={handleSaveInfraction} className="lg:col-span-5 flex flex-col gap-4 border border-slate-200 bg-slate-50/50 p-5 rounded-2xl shadow-inner">
                      <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-widest block pb-1 border-b border-slate-200">
                        🚨 Catat Kejadian Pelanggaran & Poin
                      </span>

                      {/* Siswa */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Nama Siswa Terkait</label>
                        <select
                          value={selectedInfStudentId}
                          onChange={(e) => setSelectedInfStudentId(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none"
                          required
                        >
                          <option value="">-- Pilih Siswa --</option>
                          {classStudents.sort((a,b)=>a.name.localeCompare(b.name)).map(s => (
                            <option key={s.id} value={s.id}>{s.name} ({s.nis})</option>
                          ))}
                        </select>
                      </div>

                      {/* Tanggal & Waktu */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Tanggal</label>
                          <input
                            type="date"
                            value={infDate}
                            onChange={(e) => setInfDate(e.target.value)}
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none h-8.5"
                            required
                          />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Waktu (Jam)</label>
                          <input
                            type="text"
                            value={infTime}
                            onChange={(e) => setInfTime(e.target.value)}
                            placeholder="07:15"
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none h-8.5"
                            required
                          />
                        </div>
                      </div>

                      {/* Lokasi Kejadian */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Tempat / Lokasi Kejadian</label>
                        <input
                          type="text"
                          value={infLocation}
                          onChange={(e) => setInfLocation(e.target.value)}
                          placeholder="Contoh: Kelas 7-A, Kantin, Gerbang Depan..."
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none"
                          required
                        />
                      </div>

                      {/* Referensi Aturan Pelanggaran */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Pilih Acuan Tata Tertib</label>
                        <select
                          value={selectedRuleId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSelectedRuleId(val);
                            if (val) {
                              const rule = infractionRules.find(r => r.id === val);
                              if (rule) {
                                setInfType(rule.name);
                                setInfPoints(rule.points);
                              }
                            } else {
                              setInfType('');
                              setInfPoints(0);
                            }
                          }}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 focus:outline-none cursor-pointer"
                        >
                          <option value="">-- Tulis Kustom / Tanpa Acuan --</option>
                          {infractionRules.map(rule => (
                            <option key={rule.id} value={rule.id}>
                              [{rule.category}] {rule.name} | {rule.points} pt
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Jenis Pelanggaran */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Jenis Pelanggaran / Kronik Perilaku</label>
                        <textarea
                          value={infType}
                          onChange={(e) => setInfType(e.target.value)}
                          placeholder="Sebutkan jenis tindakan pelanggaran siswa..."
                          rows={2}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none"
                          required
                        />
                      </div>

                      {/* Batas Poin Penalti */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Alokasi Poin Pelanggaran</label>
                        <input
                          type="number"
                          value={infPoints}
                          onChange={(e) => setInfPoints(Number(e.target.value) || 0)}
                          placeholder="Contoh: 10, 25..."
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none"
                          min={0}
                          required
                        />
                      </div>

                      {/* Tindak Lanjut Wali Kelas */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Tindak Lanjut / Sanksi / Pembinaan</label>
                        <textarea
                          value={infAction}
                          onChange={(e) => setInfAction(e.target.value)}
                          placeholder="Uraikan tindak lanjut, sanksi logis, konsultasi BK, pemanggilan ortu, atau skema mediasi..."
                          rows={3}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none"
                          required
                        />
                      </div>

                      {/* Status Penyelesaian */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Status Penyelesaian Tindak Lanjut</label>
                        <select
                          value={infResolution}
                          onChange={(e) => setInfResolution(e.target.value as any)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
                        >
                          <option value="Selesai">Selesai (Kasus Ditutup)</option>
                          <option value="Dalam Proses">Dalam Proses (Tindak Lanjut Lanjutan)</option>
                          <option value="Belum Selesai">Belum Selesai (Menunggu Tindakan)</option>
                        </select>
                      </div>

                      <button
                        type="submit"
                        disabled={savingInfraction}
                        className="w-full bg-rose-600 hover:bg-rose-700 text-white rounded-xl py-2 px-4 text-xs font-bold cursor-pointer transition-all flex items-center justify-center gap-2 shadow-xs"
                      >
                        {savingInfraction ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                        <span>Simpan Jurnal Pelanggaran</span>
                      </button>
                    </form>

                    {/* Riwayat Pelanggaran */}
                    <div className="lg:col-span-7 flex flex-col gap-4">
                      {/* Search & Filter status */}
                      <div className="flex flex-col sm:flex-row gap-2 bg-slate-50 border border-slate-200 p-3 rounded-xl">
                        <div className="relative flex-1">
                          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            value={infSearch}
                            onChange={(e) => setInfSearch(e.target.value)}
                            placeholder="Cari pelanggaran atau nama siswa..."
                            className="w-full bg-white border border-slate-200 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-800 focus:outline-none"
                          />
                        </div>
                        <select
                          value={infFilterStatus}
                          onChange={(e) => setInfFilterStatus(e.target.value)}
                          className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                        >
                          <option value="All">Semua Status</option>
                          <option value="Selesai">Selesai</option>
                          <option value="Dalam Proses">Dalam Proses</option>
                          <option value="Belum Selesai">Belum Selesai</option>
                        </select>
                      </div>

                      {loadingInfractions ? (
                        <div className="py-12 text-center text-slate-400 font-bold text-xs">Memuat data...</div>
                      ) : filteredInfractionLogs.length === 0 ? (
                        <div className="p-12 border border-dashed border-slate-200 rounded-xl text-center text-slate-400 font-bold text-xs">
                          Tidak ada catatan pelanggaran yang sesuai filter.
                        </div>
                      ) : (
                        <div className="flex flex-col gap-3 max-h-[600px] overflow-y-auto">
                          {filteredInfractionLogs.map(log => {
                            const statusColorColors: Record<string, string> = {
                              'Selesai': 'bg-green-50 text-green-700 border-green-200',
                              'Dalam Proses': 'bg-yellow-50 text-yellow-700 border-yellow-200',
                              'Belum Selesai': 'bg-red-50 text-red-700 border-red-200'
                            };
                            const isReduction = log.points !== undefined && log.points < 0;
                            return (
                              <div key={log.id} className={`border border-slate-200 rounded-xl p-4 bg-white flex flex-col gap-2 shadow-xxs ${isReduction ? 'bg-emerald-50/5 border-emerald-250' : ''}`}>
                                <div className="flex justify-between items-start gap-4">
                                  <div>
                                    <h4 className="text-xs font-black text-slate-900 flex items-center gap-2">
                                      <span>{log.studentName}</span>
                                      {log.points !== undefined && (
                                        <span className={`px-2 py-0.5 text-[9px] rounded-full font-black font-mono shrink-0 border ${isReduction ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 'bg-rose-100 text-rose-700 border-rose-200'}`}>
                                          {isReduction ? 'Pengurangan:' : 'Poin:'} {log.points} pt
                                        </span>
                                      )}
                                    </h4>
                                    <span className="text-[9.5px] text-slate-400 font-bold block mt-0.5">
                                      📍 {log.location} • {log.date} @ {log.time}
                                    </span>
                                  </div>
                                  <span className={`px-2 py-0.5 rounded-full border text-[8.5px] font-extrabold uppercase ${statusColorColors[log.resolutionStatus]}`}>
                                    {log.resolutionStatus}
                                  </span>
                                </div>
                                <div className="text-[11px] leading-relaxed mt-1 text-slate-700 grid grid-cols-1 md:grid-cols-2 gap-3.5 bg-slate-50 border border-slate-100 p-2.5 rounded-lg">
                                  <div>
                                    <span className={`text-[9.5px] font-bold block mb-0.5 ${isReduction ? 'text-emerald-700' : 'text-rose-600'}`}>
                                      {isReduction ? '❇️ ALASAN PENGURANGAN BK' : '⚠️ JENIS PELANGGARAN'}
                                    </span>
                                    {log.infractionType}
                                  </div>
                                  <div>
                                    <span className={`text-[9.5px] font-bold block mb-0.5 ${isReduction ? 'text-emerald-750' : 'text-emerald-600'}`}>
                                      {isReduction ? '🤝 STATUS APRESIASI' : '🤝 TINDAK LANJUT / SANKSI'}
                                    </span>
                                    {log.actionTaken}
                                  </div>
                                </div>
                                <div className="flex justify-end gap-2 border-t border-slate-100 pt-2 pb-1 mt-1">
                                  <button
                                    onClick={() => printSingleInfractionLog(log, schoolIdentity, currentTeacher.name)}
                                    className="px-2 py-1 border border-slate-200 hover:bg-slate-50 text-[10px] rounded font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                                  >
                                    <Printer size={11} /> Cetak
                                  </button>
                                  <button
                                    onClick={() => handleDeleteInfraction(log.id)}
                                    className="px-2 py-1 border border-rose-100 hover:bg-rose-50 text-[10px] rounded font-bold text-rose-600 flex items-center gap-1 cursor-pointer"
                                  >
                                    <Trash2 size={11} /> Hapus
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* SECTION 3 WORKSPACE: Jurnal Bimbingan & Konseling */}
              {selectedJournalTab === 'counseling' && (
                <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-4 border-b border-slate-150">
                    <div>
                      <button
                        onClick={() => setSelectedJournalTab('menu')}
                        className="mb-2 px-2.5 py-1 text-xs font-extrabold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg flex items-center gap-1.5 transition-all focus:outline-none cursor-pointer"
                      >
                        <ArrowLeft size={12} />
                        <span>Kembali ke Hub Jurnal Wali Kelas</span>
                      </button>
                      <h3 className="text-slate-900 font-extrabold text-sm flex items-center gap-2 mt-1">
                        <span className="p-1 px-1.5 bg-purple-50 text-purple-600 rounded-lg text-xs">👥</span>
                        Jurnal Bimbingan & Konseling (BK)
                      </h3>
                      <p className="text-slate-500 text-xs mt-0.5">
                        Merekam proses konseling interaktif wali kelas bersama siswa dewan bimbingan secara solutif.
                      </p>
                    </div>
                    <div className="text-right text-[10px] font-mono text-slate-400 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0 select-none">
                      Kelas: {currentTeacher.className}
                    </div>
                  </div>

                  {/* COMPOSITE PRINT PER SISWA BANNER */}
                  <div className="mt-5 bg-purple-50 border border-purple-200 rounded-xl p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 shadow-2xs">
                    <div>
                      <h4 className="text-xs font-black text-purple-950 flex items-center gap-1.5">
                        🖨️ Cetak Jurnal Gabungan per Siswa
                      </h4>
                      <p className="text-[11px] text-purple-700 mt-1 leading-relaxed">
                        Pilih nama siswa di bawah ini untuk mengompilasi seluruh catatan jurnal gabungan perkembangan, pelanggaran, bimbingan, pengumuman, dan rapat secara instan.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 w-full md:w-auto shrink-0 mt-1 md:mt-0">
                      <select
                        value={printTargetStudentId}
                        onChange={(e) => setPrintTargetStudentId(e.target.value)}
                        className="bg-white border border-purple-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:outline-none cursor-pointer w-full md:w-48 shadow-xxs"
                      >
                        <option value="">-- Pilih Nama Siswa --</option>
                        {classStudents.sort((a,b)=>a.name.localeCompare(b.name)).map(student => (
                          <option key={student.id} value={student.id}>{student.name} ({student.nis})</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handlePrintCombinedPerStudent}
                        disabled={!printTargetStudentId}
                        className="bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-xs font-bold px-3 py-1.5 rounded-lg whitespace-nowrap cursor-pointer flex items-center gap-1.5 shadow-xs transition-colors"
                      >
                        <Printer size={12} />
                        <span>Cetak Laporan</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 items-start">
                    {/* Form Bimbingan */}
                    <form onSubmit={handleSaveCounseling} className="lg:col-span-12 xl:col-span-5 flex flex-col gap-4 border border-slate-200 bg-slate-50/50 p-5 rounded-2xl shadow-inner">
                      <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-widest block pb-1 border-b border-slate-200">
                        🤝 Catat Sesi Layanan Bimbingan Siswa
                      </span>

                      {/* Siswa */}
                      <div className="flex flex-col gap-1.5">
                        <div className="flex justify-between items-center">
                          <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Pilih Siswa Terkonseling</label>
                          {counStudentSearch && (
                            <button
                              type="button"
                              onClick={() => setCounStudentSearch('')}
                              className="text-[9px] text-rose-500 hover:underline font-bold cursor-pointer"
                            >
                              Reset Pencarian
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          placeholder="🔍 Tulis nama siswa atau NIS untuk mencari..."
                          value={counStudentSearch}
                          onChange={(e) => setCounStudentSearch(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-[11px] font-semibold placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                        <select
                          value={selectedCounStudentId}
                          onChange={(e) => setSelectedCounStudentId(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none cursor-pointer"
                          required
                        >
                          <option value="">
                            {counStudentSearch 
                              ? `-- Pilih Hasil Pencarian (${classStudents.filter(s => s.name.toLowerCase().includes(counStudentSearch.toLowerCase()) || (s.nis && s.nis.toLowerCase().includes(counStudentSearch.toLowerCase()))).length} ditemukan) --` 
                              : "-- Pilih Siswa --"}
                          </option>
                          {classStudents
                            .filter(s => {
                              if (!counStudentSearch) return true;
                              const term = counStudentSearch.toLowerCase();
                              return s.name.toLowerCase().includes(term) || (s.nis && s.nis.toLowerCase().includes(term));
                            })
                            .sort((a,b)=>a.name.localeCompare(b.name)).map(s => (
                              <option key={s.id} value={s.id}>{s.name} ({s.nis})</option>
                            ))}
                        </select>
                      </div>

                      {/* Tanggal */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Tanggal Bimbingan</label>
                        <input
                          type="date"
                          value={counDate}
                          onChange={(e) => setCounDate(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none cursor-pointer"
                          required
                        />
                      </div>

                      {/* Permasalahan */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Topik Permasalahan / Pengaduan</label>
                        <textarea
                          value={counTopic}
                          onChange={(e) => setCounTopic(e.target.value)}
                          placeholder="Uraikan keluhan belajar, perselisihan pertemanan, masalah kehadiran, maupun topik krusial..."
                          rows={2}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none"
                          required
                        />
                      </div>

                      {/* Solusi/Tindakan */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Tindakan Advokasi / Rencana Solusi</label>
                        <textarea
                          value={counActionPlan}
                          onChange={(e) => setCounActionPlan(e.target.value)}
                          placeholder="Uraikan mediasi yang ditawarkan oleh guru wali kelas..."
                          rows={2}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none"
                          required
                        />
                      </div>

                      {/* Hasil bimbingan */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider font-extrabold text-slate-800">Hasil Sesi &amp; Komitmen Siswa</label>
                        <textarea
                          value={counResult}
                          onChange={(e) => setCounResult(e.target.value)}
                          placeholder="Bagaimana kesimpulan sesi bimbingan? Contoh: Siswa bersedia menandatangani sanksi, memperbaiki tingkat kehadirannya mulai besok..."
                          rows={2}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none"
                          required
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={savingCounseling}
                        className="w-full bg-purple-600 hover:bg-purple-750 text-white rounded-xl py-2 px-4 text-xs font-bold cursor-pointer transition-all flex items-center justify-center gap-2 shadow-xs"
                      >
                        {savingCounseling ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                        <span>Simpan Jurnal Bimbingan</span>
                      </button>
                    </form>

                    {/* Riwayat Bimbingan */}
                    <div className="lg:col-span-12 xl:col-span-7 flex flex-col gap-4">
                      {/* Search bar */}
                      <div className="flex bg-slate-50 border border-slate-200 p-3 rounded-xl">
                        <div className="relative flex-1">
                          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            value={counSearch}
                            onChange={(e) => setCounSearch(e.target.value)}
                            placeholder="Cari topik bimbingan atau nama bimbingan siswa..."
                            className="w-full bg-white border border-slate-200 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-800 focus:outline-none"
                          />
                        </div>
                      </div>

                      {loadingCounseling ? (
                        <div className="py-12 text-center text-slate-400 font-bold text-xs">Memuat riwayat bimbingan...</div>
                      ) : filteredCounselingLogs.length === 0 ? (
                        <div className="p-12 border border-dashed border-slate-200 rounded-xl text-center text-slate-400 font-bold text-xs">
                          Belum ada catatan bimbingan konseling terdokumentasikan.
                        </div>
                      ) : (
                        <div className="flex flex-col gap-3 max-h-[500px] overflow-y-auto pr-1">
                          {filteredCounselingLogs.map(log => (
                            <div key={log.id} className="border border-slate-200 rounded-xl p-4 bg-white hover:border-slate-300 transition-all flex flex-col gap-2 shadow-xxs">
                              <div>
                                <h4 className="text-xs font-black text-slate-900">{log.studentName}</h4>
                                <span className="text-[9.5px] text-slate-400 font-bold block mt-0.5">📅 Tanggal Bimbingan: {log.date}</span>
                              </div>
                              <div className="text-[11px] text-slate-700 leading-relaxed bg-slate-50 border border-slate-100 p-3 rounded-lg flex flex-col gap-2">
                                <div><strong>🤝 Masalah Bimbingan:</strong> "{log.topic}"</div>
                                <div><strong>🧭 Rencana tindakan:</strong> "{log.actionPlan}"</div>
                                <div><strong>🏆 Hasil &amp; Komitmen siswa:</strong> "{log.result}"</div>
                              </div>
                              {log.bkFeedback && (
                                <div className="mt-1 p-3 bg-indigo-50 border border-indigo-150 rounded-xl flex flex-col gap-1.5 animate-fade-in text-left">
                                  <div className="flex justify-between items-center text-[10px] font-black text-indigo-900 tracking-wide uppercase">
                                    <span className="flex items-center gap-1">🧠 SARAN &amp; INTERVENSI GURU BK:</span>
                                    {log.bkFeedbackAt && (
                                      <span className="text-[9px] text-indigo-400 font-mono font-medium lowercase">
                                        ({new Date(log.bkFeedbackAt).toLocaleDateString('id-ID')} {new Date(log.bkFeedbackAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})})
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-indigo-950 font-bold text-[11px] leading-relaxed italic">
                                    "{log.bkFeedback}"
                                  </p>
                                </div>
                              )}
                              <div className="flex justify-end gap-2 border-t border-slate-100 pt-2 pb-1 mt-1">
                                <button
                                  onClick={() => printSingleCounselingLog(log, schoolIdentity, currentTeacher.name)}
                                  className="px-2 py-1 border border-slate-200 hover:bg-slate-50 text-[10px] rounded font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                                >
                                  <Printer size={11} /> Cetak
                                </button>
                                <button
                                  onClick={() => handleDeleteCounseling(log.id)}
                                  className="px-2 py-1 border border-rose-100 hover:bg-rose-50 text-[10px] rounded font-bold text-rose-600 flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 size={11} /> Hapus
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

              {/* SECTION 4 WORKSPACE: Jurnal Informasi & Pengumuman Kelas */}
              {selectedJournalTab === 'announcement' && (
                <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-4 border-b border-slate-150">
                    <div>
                      <button
                        onClick={() => setSelectedJournalTab('menu')}
                        className="mb-2 px-2.5 py-1 text-xs font-extrabold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg flex items-center gap-1.5 transition-all focus:outline-none cursor-pointer"
                      >
                        <ArrowLeft size={12} />
                        <span>Kembali ke Hub Jurnal Wali Kelas</span>
                      </button>
                      <h3 className="text-slate-900 font-extrabold text-sm flex items-center gap-2 mt-1">
                        <span className="p-1 px-1.5 bg-teal-50 text-teal-600 rounded-lg text-xs">📢</span>
                        Jurnal Informasi &amp; Pengumuman Kelas
                      </h3>
                      <p className="text-slate-500 text-xs mt-0.5">
                        Menyiarkan agenda pengumuman atau pengumpulan berkas penting bagi siswa dewan kelas maupun wali murid.
                      </p>
                    </div>
                    <div className="text-right text-[10px] font-mono text-slate-400 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0 select-none">
                      Kelas: {currentTeacher.className}
                    </div>
                  </div>

                  {/* COMPOSITE PRINT PER SISWA BANNER */}
                  <div className="mt-5 bg-teal-50 border border-teal-200 rounded-xl p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 shadow-2xs">
                    <div>
                      <h4 className="text-xs font-black text-teal-950 flex items-center gap-1.5">
                        🖨️ Cetak Jurnal Gabungan per Siswa
                      </h4>
                      <p className="text-[11px] text-teal-700 mt-1 leading-relaxed">
                        Pilih nama siswa di bawah ini untuk mengompilasi seluruh catatan jurnal gabungan perkembangan, pelanggaran, bimbingan, pengumuman, dan rapat secara instan.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 w-full md:w-auto shrink-0 mt-1 md:mt-0">
                      <select
                        value={printTargetStudentId}
                        onChange={(e) => setPrintTargetStudentId(e.target.value)}
                        className="bg-white border border-teal-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:outline-none cursor-pointer w-full md:w-48 shadow-xxs"
                      >
                        <option value="">-- Pilih Nama Siswa --</option>
                        {classStudents.sort((a,b)=>a.name.localeCompare(b.name)).map(student => (
                          <option key={student.id} value={student.id}>{student.name} ({student.nis})</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handlePrintCombinedPerStudent}
                        disabled={!printTargetStudentId}
                        className="bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-bold px-3 py-1.5 rounded-lg whitespace-nowrap cursor-pointer flex items-center gap-1.5 shadow-xs transition-colors"
                      >
                        <Printer size={12} />
                        <span>Cetak Laporan</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 items-start">
                    {/* Form Post Pengumuman */}
                    <form onSubmit={handleSaveAnnouncement} className="lg:col-span-5 flex flex-col gap-4 border border-slate-200 bg-slate-50/50 p-5 rounded-2xl shadow-inner bg-slate-50">
                      <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-widest block pb-1 border-b border-slate-200">
                        📣 Posting Pengumuman Kelas Baru
                      </span>

                      {/* Judul */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Judul Pengumuman</label>
                        <input
                          type="text"
                          value={annTitle}
                          onChange={(e) => setAnnTitle(e.target.value)}
                          placeholder="Contoh: Jadwal Study Tour, Persiapan Try Out..."
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none"
                          required
                        />
                      </div>

                      {/* Konten */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Isi lengkap Pengumuman</label>
                        <textarea
                          value={annContent}
                          onChange={(e) => setAnnContent(e.target.value)}
                          placeholder="Uraikan perihal syarat-syarat, batas maksimal pengumpulan, penugasan penting untuk murid dewan kelas..."
                          rows={4}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none"
                          required
                        />
                      </div>

                      {/* Tanggal & Penerima */}
                      <div className="grid grid-cols-2 gap-35">
                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Tanggal Siar</label>
                          <input
                            type="date"
                            value={annDate}
                            onChange={(e) => setAnnDate(e.target.value)}
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none"
                            required
                          />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Target Penerima</label>
                          <select
                            value={annTarget}
                            onChange={(e) => setAnnTarget(e.target.value)}
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-850 cursor-pointer focus:outline-none"
                          >
                            <option value="Semua">Semua Siswa &amp; Ortu</option>
                            <option value="Siswa">Hanya Siswa Kelas</option>
                            <option value="Orang Tua">Khusus Orang Tua</option>
                          </select>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={savingAnnouncement}
                        className="w-full bg-teal-600 hover:bg-teal-700 text-white rounded-xl py-2 px-4 text-xs font-bold cursor-pointer transition-all flex items-center justify-center gap-2 shadow-xs"
                      >
                        {savingAnnouncement ? <Loader2 size={13} className="animate-spin" /> : <Megaphone size={13} />}
                        <span>Siarkan Pengumuman</span>
                      </button>
                    </form>

                    {/* Riwayat Pengumuman */}
                    <div className="lg:col-span-7 flex flex-col gap-4">
                      {/* Search Bar */}
                      <div className="flex bg-slate-50 border border-slate-200 p-3 rounded-xl">
                        <div className="relative flex-1">
                          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            value={annSearch}
                            onChange={(e) => setAnnSearch(e.target.value)}
                            placeholder="Cari pengumuman..."
                            className="w-full bg-white border border-slate-200 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-800 focus:outline-none"
                          />
                        </div>
                      </div>

                      {loadingAnnouncements ? (
                        <div className="py-12 text-center text-slate-400 font-bold text-xs">Memuat pengumuman...</div>
                      ) : filteredAnnouncements.length === 0 ? (
                        <div className="p-12 border border-dashed border-slate-200 rounded-xl text-center text-slate-400 font-bold text-xs">
                          Belum ada pengumuman kelas tersiar.
                        </div>
                      ) : (
                        <div className="flex flex-col gap-3 max-h-[500px] overflow-y-auto">
                          {filteredAnnouncements.map(log => {
                            const statusColorColors: Record<string, string> = {
                              'Belum Dibaca': 'bg-slate-100 text-slate-600',
                              'Sebagian Terbaca': 'bg-amber-50 text-amber-700 border-amber-200',
                              'Telah Dikonfirmasi': 'bg-green-50 text-green-700 border-green-200'
                            };
                            return (
                              <div key={log.id} className="border border-slate-200 rounded-xl p-4 bg-white flex flex-col gap-2 shadow-xxs">
                                <div className="flex justify-between items-start gap-3">
                                  <div>
                                    <h4 className="text-xs font-black text-slate-900">{log.title}</h4>
                                    <span className="text-[9px] text-slate-400 font-bold font-mono">📅 Tanggal: {log.date} • Penerima: <span className="text-indigo-600 font-extrabold uppercase">{log.targetRecipient}</span></span>
                                  </div>
                                  <button
                                    onClick={() => handleToggleAnnConfirmation(log.id, log.confirmationStatus)}
                                    className={`px-2 py-0.5 rounded border text-[8.5px] font-extrabold cursor-pointer hover:opacity-85 select-none transition-transform active:scale-95 ${statusColorColors[log.confirmationStatus]}`}
                                    title="Klik untuk mengubah status konfirmasi baca"
                                  >
                                    {log.confirmationStatus} 🔄
                                  </button>
                                </div>
                                <p className="text-[11px] leading-relaxed text-slate-700 font-medium whitespace-pre-wrap pl-2 border-l-2 border-teal-500 bg-teal-50/15 p-2 rounded-r-lg mt-1">
                                  {log.content}
                                </p>
                                <div className="flex justify-end gap-2 border-t border-slate-100 pt-2 pb-1 mt-1">
                                  <button
                                    onClick={() => printSingleAnnouncement(log, schoolIdentity, currentTeacher.className, currentTeacher.name)}
                                    className="px-2 py-1 border border-slate-200 hover:bg-slate-50 text-[10px] rounded font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                                  >
                                    <Printer size={11} /> Cetak Edaran
                                  </button>
                                  <button
                                    onClick={() => handleDeleteAnnouncement(log.id)}
                                    className="px-2 py-1 border border-rose-100 hover:bg-rose-50 text-[10px] rounded font-bold text-rose-600 flex items-center gap-1 cursor-pointer"
                                  >
                                    <Trash2 size={11} /> Hapus
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* SECTION 5 WORKSPACE: Jurnal Rapat / Koordinasi */}
              {selectedJournalTab === 'meeting' && (
                <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-4 border-b border-slate-150">
                    <div>
                      <button
                        onClick={() => setSelectedJournalTab('menu')}
                        className="mb-2 px-2.5 py-1 text-xs font-extrabold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg flex items-center gap-1.5 transition-all focus:outline-none cursor-pointer"
                      >
                        <ArrowLeft size={12} />
                        <span>Kembali ke Hub Jurnal Wali Kelas</span>
                      </button>
                      <h3 className="text-slate-900 font-extrabold text-sm flex items-center gap-2 mt-1">
                        <span className="p-1 px-1.5 bg-yellow-50 text-yellow-700 rounded-lg text-xs">📁</span>
                        Jurnal Rapat &amp; Koordinasi Wali Kelas
                      </h3>
                      <p className="text-slate-500 text-xs mt-0.5">
                        Mendokumentasikan agenda kesepakatan rapat komite sekolah, paguyuban orang tua kelas, dan koordinasi intern dewan guru.
                      </p>
                    </div>
                    <div className="text-right text-[10px] font-mono text-slate-400 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0 select-none">
                      Wali Kelas: {currentTeacher.name}
                    </div>
                  </div>

                  {/* COMPOSITE PRINT PER SISWA BANNER */}
                  <div className="mt-5 bg-yellow-50 border border-yellow-200 rounded-xl p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 shadow-2xs">
                    <div>
                      <h4 className="text-xs font-black text-yellow-950 flex items-center gap-1.5">
                        🖨️ Cetak Jurnal Gabungan per Siswa
                      </h4>
                      <p className="text-[11px] text-yellow-700 mt-1 leading-relaxed">
                        Pilih nama siswa di bawah ini untuk mengompilasi seluruh catatan jurnal gabungan perkembangan, pelanggaran, bimbingan, pengumuman, dan rapat secara instan.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 w-full md:w-auto shrink-0 mt-1 md:mt-0">
                      <select
                        value={printTargetStudentId}
                        onChange={(e) => setPrintTargetStudentId(e.target.value)}
                        className="bg-white border border-yellow-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:outline-none cursor-pointer w-full md:w-48 shadow-xxs"
                      >
                        <option value="">-- Pilih Nama Siswa --</option>
                        {classStudents.sort((a,b)=>a.name.localeCompare(b.name)).map(student => (
                          <option key={student.id} value={student.id}>{student.name} ({student.nis})</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handlePrintCombinedPerStudent}
                        disabled={!printTargetStudentId}
                        className="bg-yellow-600 hover:bg-yellow-750 disabled:opacity-50 text-white text-xs font-bold px-3 py-1.5 rounded-lg whitespace-nowrap cursor-pointer flex items-center gap-1.5 shadow-xs transition-colors"
                      >
                        <Printer size={12} />
                        <span>Cetak Laporan</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 items-start">
                    {/* Form Jurnal Rapat */}
                    <form onSubmit={handleSaveMeeting} className="lg:col-span-12 xl:col-span-5 flex flex-col gap-4 border border-slate-200 bg-slate-50/50 p-5 rounded-2xl shadow-inner bg-slate-50">
                      <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-widest block pb-1 border-b border-slate-200">
                        📄 Dokumentasi Jurnal Rapat Terdahulu
                      </span>

                      {/* Jenis Rapat */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Jenis / Kategori Pertemuan</label>
                        <select
                          value={meetType}
                          onChange={(e) => setMeetType(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 focus:outline-none cursor-pointer"
                        >
                          <option value="Rapat Orang Tua">Rapat Paguyuban Orang Tua Murid</option>
                          <option value="Rapat Dewan Guru">Rapat Koordinasi Dewan Kelas</option>
                          <option value="Koordinasi Komite">Koordinasi Komite Sekolah</option>
                          <option value="Lainnya">Lainnya / Ekstrakurikuler</option>
                        </select>
                      </div>

                      {/* Tanggal */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Tanggal Pelaksanaan</label>
                        <input
                          type="date"
                          value={meetDate}
                          onChange={(e) => setMeetDate(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none"
                          required
                        />
                      </div>

                      {/* Peserta */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Peserta / Kehadiran Rapat</label>
                        <input
                          type="text"
                          value={meetAttendees}
                          onChange={(e) => setMeetAttendees(e.target.value)}
                          placeholder="Contoh: Wali Kelas 7-A, Kepala Sekolah & 20 Orang Tua Murid..."
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none"
                          required
                        />
                      </div>

                      {/* Agenda & Hasil */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Agenda &amp; Hasil Keputusan Rapat</label>
                        <textarea
                          value={meetAgenda}
                          onChange={(e) => setMeetAgenda(e.target.value)}
                          placeholder="Uraikan dengan jelas hal-hal apa saja yang dibahas serta keputusan final rapat..."
                          rows={3}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none"
                          required
                        />
                      </div>

                      {/* Tindak Lanjut Rapat */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Poin Rencana Tindak Lanjut Rapat</label>
                        <textarea
                          value={meetFollowUp}
                          onChange={(e) => setMeetFollowUp(e.target.value)}
                          placeholder="Siapa pelaksana solusi dan target selesainya..."
                          rows={2}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none"
                          required
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={savingMeeting}
                        className="w-full bg-yellow-600 hover:bg-yellow-700 text-white rounded-xl py-2 px-4 text-xs font-bold cursor-pointer transition-all flex items-center justify-center gap-2 shadow-xs"
                      >
                        {savingMeeting ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                        <span>Simpan Notulensi Rapat</span>
                      </button>
                    </form>

                    {/* Riwayat Pertemuan / Rapat */}
                    <div className="lg:col-span-12 xl:col-span-7 flex flex-col gap-4">
                      {/* Search bar */}
                      <div className="flex bg-slate-50 border border-slate-200 p-3 rounded-xl">
                        <div className="relative flex-1">
                          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            value={meetSearch}
                            onChange={(e) => setMeetSearch(e.target.value)}
                            placeholder="Cari agenda atau peserta..."
                            className="w-full bg-white border border-slate-200 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-800 focus:outline-none"
                          />
                        </div>
                      </div>

                      {loadingMeetings ? (
                        <div className="py-12 text-center text-slate-400 font-bold text-xs">Memuat dokumen rapat...</div>
                      ) : filteredMeetings.length === 0 ? (
                        <div className="p-12 border border-dashed border-slate-200 rounded-xl text-center text-slate-400 font-bold text-xs">
                          Belum ada jurnal rapat yang direkam kelas ini.
                        </div>
                      ) : (
                        <div className="flex flex-col gap-3 max-h-[500px] overflow-y-auto pr-1">
                          {filteredMeetings.map(log => (
                            <div key={log.id} className="border border-slate-200 rounded-xl p-4 bg-white flex flex-col gap-2 shadow-xxs">
                              <div className="flex justify-between items-start gap-4">
                                <div>
                                  <h4 className="text-xs font-black text-slate-950">{log.meetingType}</h4>
                                  <span className="text-[9px] text-slate-400 font-bold block mt-0.5">📅 Tanggal: {log.date} • Peserta: {log.attendees}</span>
                                </div>
                              </div>
                              <div className="text-[11px] leading-relaxed mt-1 text-slate-700 bg-slate-50 border border-slate-100 p-3 rounded-lg flex flex-col gap-2">
                                <div><strong>📋 Agenda Utama &amp; Keputusan:</strong><br/>{log.agenda}</div>
                                <div className="border-t border-slate-200 pt-1.5 mt-1.5"><strong>🚀 Rencana Tindak Lanjut:</strong><br/>{log.followUp}</div>
                              </div>
                              <div className="flex justify-end gap-2 border-t border-slate-100 pt-2 pb-1 mt-1">
                                <button
                                  onClick={() => printSingleMeetingLog(log, schoolIdentity, currentTeacher.className, currentTeacher.name)}
                                  className="px-2 py-1 border border-slate-200 hover:bg-slate-50 text-[10px] rounded font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                                >
                                  <Printer size={11} /> Cetak Lembar Rapat
                                </button>
                                <button
                                  onClick={() => handleDeleteMeeting(log.id)}
                                  className="px-2 py-1 border border-rose-100 hover:bg-rose-50 text-[10px] rounded font-bold text-rose-600 flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 size={11} /> Hapus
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
            </div>
          )}

          {activeSubTab === 'poin_pelanggaran' && (
            <div className="flex flex-col gap-6 text-left animate-fade-in mb-12">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
                <div className="pb-4 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-slate-900 font-extrabold text-base flex items-center gap-2">
                        <span>⚠️</span> Poin Pelanggaran Siswa — Kelas {currentTeacher.className}
                      </h3>
                      <span className="px-2.5 py-0.5 text-[10px] rounded-full bg-rose-100 text-rose-800 border border-rose-200 font-extrabold">
                        {cumulativeClassInfractions.length} Siswa Tercatat
                      </span>
                      {isGrade7ClassHomeroom(currentTeacher.className) && grade7PointsEffectiveDate && (
                        <span className="px-2.5 py-0.5 text-[10px] rounded-full bg-amber-100 text-amber-900 border border-amber-250 font-extrabold">
                          📅 Berlaku Mulai: {grade7PointsEffectiveDate}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-500 text-xs mt-1">
                      Pilih tab di bawah untuk melihat rincian poin pelanggaran dalam bentuk kartu atau rekapitulasi komulatif poin pelanggaran kelas {currentTeacher.className}.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fetchInfractions()}
                    className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-extrabold cursor-pointer shrink-0 transition-colors"
                  >
                    🔄 Muat Ulang Poin
                  </button>
                </div>

                {/* 2 TAB NAVIGASI: 1. TABEL POIN PELANGGARAN & 2. TABEL KOMULATIF POIN PELANGGARAN */}
                <div className="mt-4 flex flex-wrap items-center gap-2 p-1.5 bg-slate-100/80 border border-slate-200 rounded-xl w-fit">
                  <button
                    type="button"
                    onClick={() => setPoinPelanggaranSubTab('tabel_poin')}
                    className={`px-4 py-2 rounded-lg text-xs font-extrabold transition-all flex items-center gap-2 cursor-pointer ${
                      poinPelanggaranSubTab === 'tabel_poin'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                    }`}
                  >
                    <span>📊</span>
                    <span>Tabel Poin Pelanggaran</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPoinPelanggaranSubTab('tabel_komulatif')}
                    className={`px-4 py-2 rounded-lg text-xs font-extrabold transition-all flex items-center gap-2 cursor-pointer ${
                      poinPelanggaranSubTab === 'tabel_komulatif'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                    }`}
                  >
                    <span>🏆</span>
                    <span>Tabel Komulatif Poin Pelanggaran</span>
                  </button>
                </div>

                <div className="mt-5">
                  {loadingInfractions ? (
                    <div className="py-16 text-center flex flex-col items-center justify-center gap-2 text-slate-400">
                      <Loader2 className="animate-spin" size={24} />
                      <span className="text-xs font-bold">Memuat data poin pelanggaran...</span>
                    </div>
                  ) : cumulativeClassInfractions.length === 0 ? (
                    <div className="py-12 text-center text-slate-400 font-medium italic bg-slate-50/50 rounded-2xl border border-dashed border-slate-200">
                      Belum ada catatan poin pelanggaran siswa di kelas {currentTeacher.className}.
                    </div>
                  ) : poinPelanggaranSubTab === 'tabel_poin' ? (
                    /* ================= TAB 1: TABEL POIN PELANGGARAN (BENTUK KARTU TANPA DIGESER) ================= */
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {cumulativeClassInfractions.map((st, idx) => {
                        const isSevere = st.points >= 15;
                        const isMedium = st.points >= 5 && st.points < 15;
                        return (
                          <div
                            key={st.id || idx}
                            className={`rounded-2xl border p-4 flex flex-col gap-3 shadow-2xs transition-all ${
                              isSevere
                                ? 'bg-rose-50/25 border-rose-200'
                                : isMedium
                                ? 'bg-amber-50/15 border-amber-200'
                                : 'bg-white border-slate-200'
                            }`}
                          >
                            {/* Header Kartu: Nomor, Nama, NIS, Kelas & Total Poin */}
                            <div className="flex justify-between items-start gap-2 pb-2.5 border-b border-slate-150">
                              <div className="flex items-start gap-2.5 min-w-0">
                                <span className="w-6 h-6 rounded-lg bg-slate-900 text-white font-mono font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                                  {idx + 1}
                                </span>
                                <div className="min-w-0">
                                  <div className="font-extrabold text-slate-900 text-xs sm:text-sm break-words leading-snug">
                                    {st.name}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                    {st.nis && st.nis !== '-' && (
                                      <span className="text-[10px] font-mono font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                                        NIS: {st.nis}
                                      </span>
                                    )}
                                    <span className="text-[10px] font-black text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-md">
                                      Kelas {st.className}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="shrink-0 text-right">
                                <div
                                  className={`inline-block px-3 py-1 rounded-xl font-mono font-black text-xs border ${
                                    isSevere
                                      ? 'bg-rose-100 text-rose-800 border-rose-300'
                                      : isMedium
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : 'bg-slate-100 text-slate-700 border-slate-200'
                                  }`}
                                >
                                  {st.points} Poin
                                </div>
                                <div className="text-[10px] text-slate-400 font-bold mt-1">
                                  {st.count} Pelanggaran
                                </div>
                              </div>
                            </div>

                            {/* Rincian Pelanggaran, Sanksi & Keterangan */}
                            <div className="flex flex-col gap-1.5">
                              <span className="text-[9.5px] font-black uppercase text-slate-500 tracking-wider">
                                Rincian Pelanggaran, Sanksi &amp; Keterangan ({st.list.length}):
                              </span>
                              <div className="flex flex-col gap-1.5">
                                {st.list.map((item, iIdx) => {
                                  const isAutoAlpa =
                                    item.source === 'auto_alpa_walas' ||
                                    (item.id && item.id.startsWith('sil-alpa-')) ||
                                    (item.infractionType && item.infractionType.toLowerCase().includes('alpa (a)'));
                                  const isReduction = (item.points || 0) < 0;
                                  return (
                                    <div
                                      key={item.id || iIdx}
                                      className="p-2.5 rounded-xl bg-slate-50/90 border border-slate-200/90 flex flex-col gap-1"
                                    >
                                      <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          <span className="text-[10px] font-black text-slate-500 font-mono">
                                            #{iIdx + 1} • {item.date}
                                          </span>
                                          {(item.bab || item.subBab) && (
                                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-150 text-[9px] font-bold">
                                              {[item.bab, item.subBab].filter(Boolean).join(' › ')}
                                            </span>
                                          )}
                                          {isAutoAlpa && (
                                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-250 text-[8.5px] font-black uppercase">
                                              ⚡ Otomatis Alpa (+5 Poin)
                                            </span>
                                          )}
                                          {isReduction && (
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-250 text-[8.5px] font-black uppercase">
                                              ❇️ Pengurangan Poin BK
                                            </span>
                                          )}
                                        </div>
                                        <span
                                          className={`px-2 py-0.5 rounded-lg font-mono font-black text-[10.5px] border shrink-0 ${
                                            isReduction
                                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                              : 'bg-rose-50 text-rose-700 border-rose-200'
                                          }`}
                                        >
                                          {(item.points || 0) > 0 ? `+${item.points}` : item.points} Poin
                                        </span>
                                      </div>
                                      <div className={`font-extrabold text-xs break-words ${isReduction ? 'text-emerald-800' : 'text-slate-900'}`}>
                                        {item.infractionType}
                                      </div>
                                      {item.sanction && (
                                        <div className="text-[10.5px] text-rose-700 font-semibold break-words">
                                          Sanksi: {item.sanction}
                                        </div>
                                      )}
                                      {item.notes && (
                                        <div className="text-[10.5px] text-slate-600 italic break-words">
                                          Ket: "{item.notes}"
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    /* ================= TAB 2: TABEL KOMULATIF POIN PELANGGARAN (SAMPAI PREDIKAT / BAHAYA) ================= */
                    <div className="border border-slate-200 rounded-2xl overflow-hidden">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 uppercase text-[10px] tracking-wider">
                            <th className="py-3 px-4 font-black w-12">No</th>
                            <th className="py-3 px-4 font-black">Nama Siswa</th>
                            <th className="py-3 px-4 font-black text-center">Kelas</th>
                            <th className="py-3 px-4 font-black text-center">Frekuensi Melanggar</th>
                            <th className="py-3 px-4 font-black text-center">Akumulasi Poin Sanksi</th>
                            <th className="py-3 px-4 font-black text-center">Predikat / Bahaya</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-semibold text-slate-700">
                          {cumulativeClassInfractions.map((st, idx) => {
                            const isSevere = st.points >= 15;
                            const isMedium = st.points >= 5 && st.points < 15;
                            return (
                              <tr key={st.id || idx} className={`hover:bg-slate-50 bg-white ${isSevere ? 'bg-rose-50/20' : ''}`}>
                                <td className="py-3 px-4 font-mono text-slate-400 text-[11px]">{idx + 1}</td>
                                <td className="py-3 px-4">
                                  <div className="font-extrabold text-slate-900">{st.name}</div>
                                  {st.nis && st.nis !== '-' && (
                                    <div className="text-[10px] font-mono text-slate-400">NIS: {st.nis}</div>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-center">Kelas {st.className}</td>
                                <td className="py-3 px-4 text-center">{st.count} Kali Kejadian</td>
                                <td className="py-3 px-4 text-center">
                                  <span
                                    className={`px-3 py-1 rounded-full font-mono text-xs border font-black ${
                                      isSevere
                                        ? 'bg-rose-100 text-rose-800 border-rose-300'
                                        : isMedium
                                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                                        : 'bg-slate-100 text-slate-700 border-slate-200'
                                    }`}
                                  >
                                    {st.points} Poin denda
                                  </span>
                                </td>
                                <td className="py-3 px-4 text-center">
                                  {isSevere ? (
                                    <span className="px-2.5 py-0.5 font-black text-[9.5px] bg-rose-50 text-rose-700 border border-rose-200 rounded-md uppercase">
                                      ⚠️ Urgen Advokasi
                                    </span>
                                  ) : isMedium ? (
                                    <span className="px-2.5 py-0.5 font-black text-[9.5px] bg-amber-50 text-amber-700 border border-amber-200 rounded-md uppercase">
                                      Peringatan Ringan
                                    </span>
                                  ) : (
                                    <span className="px-2.5 py-0.5 font-black text-[9.5px] bg-slate-50 text-slate-600 border border-slate-200 rounded-md uppercase">
                                      Wajar / Normal
                                    </span>
                                  )}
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
            </div>
          )}

          {activeSubTab === 'pkg' && (
            <div className="flex flex-col gap-6 text-left animate-fade-in mb-12">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm relative overflow-hidden">
                <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-amber-500 to-indigo-600" />
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-4 border-b border-slate-100">
                  <div>
                    <span className="text-[10px] font-black uppercase text-amber-600 tracking-wider">Hasil Evaluasi Resmi</span>
                    <h2 className="font-extrabold text-lg text-slate-900 mt-1 flex items-center gap-2">
                      🎖️ Penilaian Kinerja Guru (PKG) Saya
                    </h2>
                    <p className="text-slate-500 text-[11px] mt-0.5">
                      Hasil evaluasi kompetensi pendidik dan penilaian kinerja terintegrasi yang dirilis secara resmi oleh Kepala Sekolah.
                    </p>
                  </div>
                </div>

                {loadingEvaluations ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-slate-400">
                    <Loader2 className="animate-spin text-indigo-600" size={32} />
                    <span className="text-xs font-bold">Menjaring data penilaian resmi...</span>
                  </div>
                ) : evaluations.length === 0 ? (
                  <div className="py-12 flex flex-col items-center justify-center text-center p-6 border-2 border-dashed border-slate-200 rounded-xl bg-slate-50/50 mt-6 gap-3">
                    <span className="text-4xl text-slate-300">📭</span>
                    <div>
                      <h4 className="font-bold text-slate-800 text-sm">Belum Ada Penilaian PKG</h4>
                      <p className="text-slate-500 text-xs mt-1 max-w-md">
                        Kepala Sekolah belum menerbitkan atau mensinkronkan laporan penilaian kinerja (PKG) berkala untuk akun pendidik Anda.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-6 mt-6">
                    {evaluations.map((ev) => {
                      const avgScore = Math.round((Number(ev.pedagogicScore) + Number(ev.professionalScore) + Number(ev.personalScore) + Number(ev.socialScore)) / 4);
                      return (
                        <div key={ev.id} className="bg-slate-50 border border-slate-200 rounded-xl p-6 flex flex-col gap-6 hover:shadow-md transition-all">
                          {/* Header section of evaluation */}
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

                          {/* Score grid metrics */}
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

                          {/* Notes recommendations */}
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

          {activeSubTab === 'jadwal' && (
            <div className="w-full text-left">
              <ScheduleView
                role="homeroom"
                userClass={currentTeacher.className}
                userTeacherId={currentTeacher.id}
                userTeacherName={currentTeacher.name}
                schedules={classSchedules}
                onRefreshSchedule={onRefresh}
                availableClasses={Array.from(new Set(students.map(s => s.class))).filter(Boolean).sort()}
                subjectTeachers={subjectTeachers}
                homerooms={homerooms}
                academicYear={selectedAcademicYear || schoolIdentity?.activeAcademicYear || '2026/2027'}
              />
            </div>
          )}

          {activeSubTab === 'ujian_online' && (
            <div className="w-full min-w-0 text-left">
              <OnlineExamWordEditor
                creatorId={currentTeacher.id}
                creatorName={currentTeacher.name}
                creatorRole="Wali Kelas"
                curriculumSubjects={[]}
                defaultClassName={currentTeacher.className}
                availableClasses={Array.from(
                  new Set([
                    currentTeacher.className,
                    ...students.map(s => s.class)
                  ].filter(Boolean))
                ).sort()}
                onRefreshData={onRefresh}
              />
            </div>
          )}

          {activeSubTab === 'buku_induk' && (
            <div className="w-full">
              <BukuIndukManagement
                students={classStudents}
                onUpdateStudent={async (id, data) => {
                  if (onUpdateStudent) {
                    return await onUpdateStudent(id, data);
                  }
                  return false;
                }}
                onRefresh={onRefresh}
              />
            </div>
          )}


          {activeSubTab === 'profile' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start text-left">
              {/* Left Column: Profil & password */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm flex flex-col gap-6">
                <div>
                  <h3 className="text-slate-900 font-extrabold text-lg flex items-center gap-2">
                    <span className="p-1 px-2 rounded-lg bg-indigo-50 text-indigo-700">👤</span> Profil Wali Kelas
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Detail informasi akun kedinasan Anda dan pengaturan privasi kata sandi.
                  </p>
                </div>

                {/* Profile Card details */}
                <div className="bg-gradient-to-br from-indigo-900 to-slate-900 text-white rounded-xl p-5 shadow-sm border border-slate-950 relative overflow-hidden">
                  <div className="absolute right-0 bottom-0 translate-x-1/4 translate-y-1/4 opacity-10">
                    <User size={150} />
                  </div>
                  <div className="flex items-center gap-4 relative z-10">
                    <div className="p-4 bg-white/10 backdrop-blur-md rounded-xl text-3xl font-extrabold">
                      🏫
                    </div>
                    <div className="flex-1">
                      <span className="block text-[10px] uppercase font-bold text-indigo-200 tracking-wider">Wali Kelas Aktif</span>
                      <h4 className="text-lg font-bold tracking-tight">{currentTeacher.name}</h4>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-indigo-150 mt-1 border-t border-white/10 pt-1.5 font-medium">
                        <span>Kelas Binaan: <strong className="text-white font-extrabold">{currentTeacher.className}</strong></span>
                        <span className="opacity-40">•</span>
                        <span>Username: <strong className="text-white font-mono font-bold">@{currentTeacher.username}</strong></span>
                        <span className="opacity-40">•</span>
                        <span>Mata Pelajaran: <strong className="text-emerald-300 font-extrabold">{currentTeacher.subject || 'Belum Ditugaskan Admin'}</strong></span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/20 backdrop-blur-sm text-[11px] font-bold text-white border border-white/25">
                          <BookOpen size={12} className="text-emerald-300" />
                          <span>Mapel KBM: {currentTeacher.subject || 'Belum Ditugaskan (Hubungi Admin)'}</span>
                        </span>
                        {currentTeacher.subject && (
                          <span className="text-[10px] text-emerald-300 font-extrabold bg-emerald-950/80 border border-emerald-500/50 px-2.5 py-0.5 rounded-full">
                            ✓ Akun Pendidik &amp; KBM Terverifikasi
                          </span>
                        )}
                      </div>
                      {currentTeacher.skUrl && (
                        <div className="mt-3">
                          <a
                            href={currentTeacher.skUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-black transition-all shadow-xs"
                          >
                            <Download size={12} />
                            Unduh SK Penugasan 📋
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Password Change Form Section */}
                <div className="border-t border-slate-100 pt-5">
                  <h4 className="text-slate-900 font-extrabold text-sm flex items-center gap-2 mb-4">
                    <span className="p-1 rounded-md bg-amber-50 text-amber-700">🔐</span> Ubah Kata Sandi Akun
                  </h4>

                  <form onSubmit={handleTeacherPasswordChange} className="flex flex-col gap-4">
                    {passwordError && (
                      <div className="p-3 bg-rose-50 border border-rose-150 text-rose-700 text-xs font-semibold rounded-xl flex items-center gap-2 animate-fade-in">
                        <AlertCircle size={14} className="shrink-0" />
                        <span>{passwordError}</span>
                      </div>
                    )}

                    {passwordSuccess && (
                      <div className="p-3 bg-emerald-50 border border-emerald-150 border-emerald-200 text-emerald-850 text-xs font-semibold rounded-xl flex items-center gap-2 animate-fade-in">
                        <Check size={14} className="shrink-0" />
                        <span>{passwordSuccess}</span>
                      </div>
                    )}

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-bold text-slate-600">Kata Sandi Saat Ini</label>
                      <div className="relative">
                        <input
                          type="password"
                          required
                          placeholder="Masukkan sandi lama wali kelas"
                          value={oldPassword}
                          onChange={(e) => setOldPassword(e.target.value)}
                          className="w-full p-2.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none focus:border-indigo-650 focus:ring-1 focus:ring-indigo-600 text-slate-800"
                        />
                        <Key size={14} className="absolute right-3.5 top-3.5 text-slate-400" />
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-bold text-slate-600">Kata Sandi Baru</label>
                      <div className="relative">
                        <input
                          type="password"
                          required
                          placeholder="Masukkan sandi baru (minimal 6 karakter)"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="w-full p-2.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none focus:border-indigo-650 focus:ring-1 focus:ring-indigo-600 text-slate-800"
                        />
                        <Key size={14} className="absolute right-3.5 top-3.5 text-slate-400" />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={changingPassword}
                      className="mt-2 w-full sm:w-auto self-start px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs rounded-xl shadow-md cursor-pointer transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {changingPassword ? (
                        <>
                          <Loader2 size={13} className="animate-spin" />
                          Sedang Menyimpan...
                        </>
                      ) : (
                        <>Ubah Sandi Akun 🔐</>
                      )}
                    </button>
                  </form>
                </div>
              </div>

              {/* Right Column: Program Kerja Kepala Sekolah synced with staff */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm flex flex-col gap-4">
                <div>
                  <div className="flex justify-between items-center">
                    <h3 className="text-slate-900 font-extrabold text-lg flex items-center gap-2">
                      <span className="p-1 px-2 rounded-lg bg-teal-50 text-teal-700">📢</span> Program Kerja Kepala Sekolah
                    </h3>
                    <span className="text-[10px] uppercase font-bold text-slate-400 font-mono tracking-wider">
                      Instruksi Resmi Pendidik
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Berikut adalah daftar rencana strategis &amp; program kerja yang disinkronkan langsung oleh Kepala Sekolah ({schoolIdentity?.principal || "H. Achmad Fauzi, M.Pd"}).
                  </p>
                </div>

                <div className="flex flex-col gap-3.5 max-h-[500px] overflow-y-auto pr-1">
                  {loadingWorkPrograms ? (
                    <div className="flex flex-col items-center justify-center p-12 text-slate-400 text-xs font-semibold">
                      <Loader2 size={16} className="animate-spin text-indigo-500 mb-2" />
                      Memuat program kerja Kepala Sekolah...
                    </div>
                  ) : workPrograms.filter(p => p.syncWithStaff).length === 0 ? (
                    <div className="p-12 text-center text-slate-400 border border-dashed border-slate-200 rounded-xl bg-slate-50/50 text-xs italic">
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
                        <div key={p.id} className="p-4 border border-slate-150 rounded-xl bg-slate-50/50 flex flex-col gap-2 shadow-xxs text-left">
                          <div className="flex justify-between items-start gap-4">
                            <h4 className="font-extrabold text-slate-900 text-xs leading-tight">{p.title}</h4>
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
          )}

          {activeSubTab === 'leger_nilai' && (
            <div className="mb-12 animate-fade-in">
              <GradeLedgerView
                role="homeroom"
                students={students}
                homerooms={homerooms.length > 0 ? homerooms : [currentTeacher]}
                merdekaAssessments={merdekaAssessments}
                curriculumSubjects={masterCurriculumSubjects}
                attendanceLogs={attendanceLogs}
                schoolIdentity={schoolIdentity}
                lockedClassName={currentTeacher.className}
                semester={kokurikulerSemester}
                academicYear={kokurikulerYear}
                onSemesterChange={setKokurikulerSemester}
                onAcademicYearChange={setKokurikulerYear}
                onRefresh={() => {
                  fetchMerdekaAssessments();
                  onRefresh();
                }}
                isRefreshing={loadingAssessments}
              />
            </div>
          )}

          {activeSubTab === 'kokurikuler' && (
            <div className="flex flex-col gap-6 text-left animate-fade-in mb-12">
              {/* Sub Navigation Bar: Input Penilaian & Kokurikuler vs Bank TP Bersama */}
              <div className="flex items-center gap-2 border-b border-slate-200 pb-3 flex-wrap">
                <button
                  type="button"
                  onClick={() => setHomeroomPenilaianSubTab('input_nilai')}
                  className={`px-4 py-2.5 rounded-2xl text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer ${
                    homeroomPenilaianSubTab === 'input_nilai'
                      ? 'bg-purple-600 text-white shadow-md shadow-purple-600/25'
                      : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
                  }`}
                >
                  <ClipboardCheck size={15} />
                  <span>Input Penilaian & Kokurikuler</span>
                </button>

                <button
                  type="button"
                  onClick={() => setHomeroomPenilaianSubTab('bank_tp')}
                  className={`px-4 py-2.5 rounded-2xl text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer ${
                    homeroomPenilaianSubTab === 'bank_tp'
                      ? 'bg-purple-600 text-white shadow-md shadow-purple-600/25'
                      : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
                  }`}
                >
                  <BookOpen size={15} />
                  <span>Bank TP Bersama (Kurikulum Merdeka)</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    homeroomPenilaianSubTab === 'bank_tp' ? 'bg-purple-700 text-purple-100' : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  }`}>
                    Tersinkron Otomatis
                  </span>
                </button>
              </div>

              {/* VIEW 1: BANK TP BERSAMA */}
              {homeroomPenilaianSubTab === 'bank_tp' && (
                <SharedTpBankView
                  isWaka={false}
                  currentUser={{
                    id: currentTeacher.id,
                    name: currentTeacher.name,
                    role: currentTeacher.role || `Wali Kelas ${currentTeacher.className}`
                  }}
                  initialSubject={selectedSubjectForGrading}
                  initialGradeLevel={gradingGradeLevel}
                  initialSemester={kokurikulerSemester}
                  initialAcademicYear={kokurikulerYear}
                  activeClass={selectedGradingClass || currentTeacher.className}
                  onUseTp={(tp, slot) => {
                    handleSelectSharedTp(tp, slot);
                    setHomeroomPenilaianSubTab('input_nilai');
                  }}
                  embedded={true}
                />
              )}

              {/* VIEW 2: FORM PENILAIAN */}
              {homeroomPenilaianSubTab === 'input_nilai' && (
                <div className="flex flex-col gap-6">
                  {/* Header Card */}
              <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm relative overflow-hidden">
                <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-purple-600 to-indigo-600" />
                <span className="text-[10px] font-black uppercase text-purple-600 tracking-wider">Khusus Wali Kelas ({currentTeacher.className})</span>
                <h2 className="font-extrabold text-lg text-slate-900 mt-1 flex items-center gap-2">
                  ⭐ Input Penilaian Rapor Merdeka & Kokurikuler
                </h2>
                <p className="text-slate-500 text-[11px] mt-0.5">
                  Input nilai TP 1 s.d. TP 4 (Tugas, UH), Rata-rata TP, Nilai Kokurikuler, PTS, dan PAS. Nilai Kokurikuler otomatis terhitung ke Nilai Akhir Mapel Rapor.
                </p>

                {/* Filter Row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 mt-4 pt-4 border-t border-slate-100">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[10px] font-black uppercase text-slate-400 tracking-wider">Pilih Kelas Penilaian</label>
                      <span className="text-[9px] font-bold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded">Kelas Diajar ({homeroomGradingClasses.length})</span>
                    </div>
                    <select
                      value={selectedGradingClass || currentTeacher.className}
                      onChange={(e) => setSelectedGradingClass(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 hover:border-slate-300 focus:border-purple-600 focus:bg-white rounded-xl px-3 py-2 text-xs font-bold text-slate-800 transition-colors cursor-pointer"
                    >
                      {homeroomGradingClasses.map(cls => (
                        <option key={cls} value={cls}>
                          Kelas {cls} {cls.toLowerCase() === currentTeacher.className.toLowerCase() ? '(Kelas Binaan Anda)' : '(Jadwal Mengajar)'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[10px] font-black uppercase text-slate-400 tracking-wider">Mata Pelajaran</label>
                      <span className="text-[9px] font-bold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded">Jadwal Mengajar</span>
                    </div>
                    <select
                      value={selectedSubjectForGrading}
                      onChange={(e) => setSelectedSubjectForGrading(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 hover:border-slate-300 focus:border-purple-600 focus:bg-white rounded-xl px-3 py-2 text-xs font-bold text-slate-800 transition-colors cursor-pointer"
                    >
                      {homeroomGradingSubjects.map(subj => (
                        <option key={subj} value={subj}>{subj}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 tracking-wider mb-1.5">Semester</label>
                    <select
                      value={kokurikulerSemester}
                      onChange={(e) => setKokurikulerSemester(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 hover:border-slate-300 focus:border-purple-600 focus:bg-white rounded-xl px-3 py-2 text-xs font-bold text-slate-800 transition-colors"
                    >
                      <option value="Ganjil">Semester Ganjil</option>
                      <option value="Genap">Semester Genap</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 tracking-wider mb-1.5">Tahun Ajaran</label>
                    <select
                      value={kokurikulerYear}
                      onChange={(e) => setKokurikulerYear(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 hover:border-slate-300 focus:border-purple-600 focus:bg-white rounded-xl px-3 py-2 text-xs font-bold text-slate-800 transition-colors"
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

              {/* Uraian TP Accordion */}
              <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-100">
                  <div>
                    <h3 className="font-extrabold text-xs text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <span>Deskripsi Tujuan Pembelajaran (TP 1 - TP 4)</span>
                      <span className="text-purple-600 font-black">({selectedSubjectForGrading})</span>
                    </h3>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      Hubungkan judul TP langsung dengan Jurnal Pembelajaran Guru/Wali Kelas melalui pilihan dropdown & pencarian kata kunci.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
                    {/* Keterangan Pengedit / Pengisi */}
                    {(tpEditedBy || tpFilledBy) && (
                      <div className="flex items-center gap-1.5 bg-purple-50 border border-purple-200/70 px-3 py-1.5 rounded-xl text-purple-900 text-[10.5px] font-semibold">
                        <User size={12} className="text-purple-600 shrink-0" />
                        <span>
                          {tpEditedBy ? (
                            <>Terakhir diedit oleh <strong className="font-extrabold text-purple-950">{tpEditedBy}</strong></>
                          ) : (
                            <>Diisi oleh <strong className="font-extrabold text-purple-950">{tpFilledBy}</strong></>
                          )}
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleSaveHomeroomTp}
                      disabled={isSavingTp}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-extrabold text-[10.5px] transition-all cursor-pointer flex items-center gap-1.5 shadow-xs whitespace-nowrap"
                      title={`Simpan Deskripsi TP untuk seluruh rombel tingkat ini`}
                    >
                      {isSavingTp ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                      <span>Simpan Deskripsi TP ({selectedSubjectForGrading})</span>
                    </button>

                    {/* Quick Auto-fill TP Button */}
                    <button
                      type="button"
                      onClick={handleAutoFillAllTpsFromJournals}
                      className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-extrabold text-[10.5px] transition-all cursor-pointer flex items-center gap-1.5 shadow-xs whitespace-nowrap"
                      title="Ambil otomatis 4 TP dari jurnal pembelajaran terawal untuk mapel dan kelas ini"
                    >
                      <Sparkles size={13} className="text-amber-300" />
                      <span>Link Otomatis Semua TP dari Jurnal</span>
                    </button>
                  </div>
                </div>

                {/* Quick Auto-matching Shared TP Selector */}
                <SharedTpQuickSelector
                  selectedSubject={selectedSubjectForGrading}
                  selectedClass={selectedGradingClass || currentTeacher.className}
                  semester={kokurikulerSemester}
                  academicYear={kokurikulerYear}
                  tp1Id={tp1Id}
                  tp2Id={tp2Id}
                  tp3Id={tp3Id}
                  tp4Id={tp4Id}
                  tp1Name={tp1InputName}
                  tp2Name={tp2InputName}
                  tp3Name={tp3InputName}
                  tp4Name={tp4InputName}
                  onSelectTp={handleSelectSharedTp}
                  onOpenFullBank={() => setHomeroomPenilaianSubTab('bank_tp')}
                  onOpenAddTpModal={() => setHomeroomPenilaianSubTab('bank_tp')}
                />

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                    <TpJournalSelector
                      label="Judul TP-1"
                      tpNumber={1}
                      value={tp1InputName}
                      onChange={setTp1InputName}
                      journals={allTeachingJournalsList.length > 0 ? allTeachingJournalsList : teachingJournalsList}
                      selectedSubject={selectedSubjectForGrading}
                      selectedClass={selectedGradingClass || currentTeacher.className}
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

                  <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                    <TpJournalSelector
                      label="Judul TP-2 (Opsional)"
                      tpNumber={2}
                      value={tp2InputName}
                      onChange={setTp2InputName}
                      journals={allTeachingJournalsList.length > 0 ? allTeachingJournalsList : teachingJournalsList}
                      selectedSubject={selectedSubjectForGrading}
                      selectedClass={selectedGradingClass || currentTeacher.className}
                      placeholder="Uraian TP-2 (opsional)..."
                      filledBy={tpFilledBy}
                      filledAt={tpFilledAt}
                      editedBy={tpEditedBy}
                      editedAt={tpEditedAt}
                      editedByRole={tpEditedByRole}
                      linkedTpId={tp2Id}
                    />
                  </div>

                  <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                    <TpJournalSelector
                      label="Judul TP-3 (Opsional)"
                      tpNumber={3}
                      value={tp3InputName}
                      onChange={setTp3InputName}
                      journals={allTeachingJournalsList.length > 0 ? allTeachingJournalsList : teachingJournalsList}
                      selectedSubject={selectedSubjectForGrading}
                      selectedClass={selectedGradingClass || currentTeacher.className}
                      placeholder="Uraian TP-3 (opsional)..."
                      filledBy={tpFilledBy}
                      filledAt={tpFilledAt}
                      editedBy={tpEditedBy}
                      editedAt={tpEditedAt}
                      editedByRole={tpEditedByRole}
                      linkedTpId={tp3Id}
                    />
                  </div>

                  <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                    <TpJournalSelector
                      label="Judul TP-4 (Opsional)"
                      tpNumber={4}
                      value={tp4InputName}
                      onChange={setTp4InputName}
                      journals={allTeachingJournalsList.length > 0 ? allTeachingJournalsList : teachingJournalsList}
                      selectedSubject={selectedSubjectForGrading}
                      selectedClass={selectedGradingClass || currentTeacher.className}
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

              {/* Input Form Table */}
              <form onSubmit={handleSaveFullGrades} className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm flex flex-col gap-4">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="font-extrabold text-sm text-slate-900">
                      Tabel Penilaian Rapor Merdeka & Kokurikuler ({gradingStudents.length} Siswa) - Kelas {selectedGradingClass || currentTeacher.className}
                    </h3>
                    <p className="text-slate-500 text-[10.5px]">
                      Formula: Nilai TP = (Tugas × 70%) + (UH × 30%) | NA = ((3 × Rata TP) + Kokurikuler + PTS + PAS) / 6
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 self-end sm:self-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setExcelPasteContent('');
                        setExcelParseError(null);
                        setExcelParsedPreview([]);
                        setShowExcelModal(true);
                      }}
                      className="px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-extrabold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                      title="Import Nilai dari file Excel (.xlsx) atau tempel data spreadsheet"
                    >
                      <Upload size={14} className="text-emerald-600" />
                      <span>Import dari MS Excel</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadHomeroomExcelTemplate}
                      className="px-3 py-2 rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-800 font-extrabold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                      title="Unduh format template Excel resmi dengan daftar nama & NIS siswa kelas ini"
                    >
                      <Download size={14} className="text-teal-600" />
                      <span>Unduh Template Excel</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleExportHomeroomExcelRapi}
                      className="px-3 py-2 rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-extrabold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                      title="Ekspor seluruh rekap penilaian kelas ke file Excel (.xlsx)"
                    >
                      <FileSpreadsheet size={14} className="text-indigo-600" />
                      <span>Export Excel Rapi</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleFillSampleGrades}
                      className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                      <span>✨ Isi Contoh Nilai</span>
                    </button>

                    <button
                      type="submit"
                      disabled={isSavingFullGrades || loadingAssessments || gradingStudents.length === 0}
                      className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs flex items-center gap-2 shadow-md hover:shadow-lg transition-all cursor-pointer"
                    >
                      {isSavingFullGrades ? (
                        <>
                          <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          <span>Menyimpan...</span>
                        </>
                      ) : loadingAssessments ? (
                        <>
                          <Loader2 size={14} className="animate-spin" />
                          <span>Memuat Nilai...</span>
                        </>
                      ) : (
                        <>
                          <span>💾 Simpan Penilaian & Kokurikuler</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Anti-Wipe Protection Banner & Unsaved Changes Alert for Wali Kelas */}
                <div className="mb-2">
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
                            Nilai tersimpan lokal pada peramban Anda dan dilindungi dari refresh / sinkronisasi background otomatis. Klik Simpan untuk memperbarui database MySQL.
                          </div>
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={isSavingFullGrades || loadingAssessments || gradingStudents.length === 0}
                        className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs rounded-xl transition-all shadow-md shadow-amber-600/20 cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        {isSavingFullGrades || loadingAssessments ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                        <span>{loadingAssessments ? 'Memuat Nilai...' : `Simpan Sekarang (${unsavedCount} Siswa)`}</span>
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
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-rose-50 border border-rose-200 rounded-2xl text-xs">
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

                {gradingStudents.length === 0 ? (
                  <div className="py-12 text-center text-slate-400 font-semibold text-xs">
                    Tidak ada siswa terdaftar pada kelas {selectedGradingClass || currentTeacher.className}.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-2xl shadow-inner">
                    <table className="w-full text-left text-[11px] border-collapse min-w-[1160px]">
                      <thead>
                        <tr className="bg-slate-800 text-white font-black border-b border-slate-700 uppercase text-[9.5px] tracking-wider">
                          <th className="py-3 px-2 w-10 text-center border-r border-slate-700 sticky left-0 z-20 bg-slate-800">
                            <input
                              type="checkbox"
                              checked={gradingStudents.length > 0 && selectedGradeStudentIds.length === gradingStudents.length}
                              onChange={toggleSelectAllGradeStudents}
                              title="Pilih semua siswa"
                              className="w-3.5 h-3.5 rounded accent-rose-500 cursor-pointer"
                            />
                          </th>
                          <th className="py-3 px-2 w-10 text-center border-r border-slate-700 sticky left-10 z-20 bg-slate-800">No</th>
                          <th className="py-3 px-3 w-48 border-r border-slate-700 sticky left-20 z-20 bg-slate-800 shadow-[3px_0_5px_-2px_rgba(0,0,0,0.3)]">NIS / Nama Siswa</th>
                          <th className="py-3 px-2 text-center border-r border-slate-700 bg-slate-700/60" colSpan={2}>TP 1</th>
                          <th className="py-3 px-2 text-center border-r border-slate-700 bg-slate-700/60" colSpan={2}>TP 2</th>
                          <th className="py-3 px-2 text-center border-r border-slate-700 bg-slate-700/60" colSpan={2}>TP 3</th>
                          <th className="py-3 px-2 text-center border-r border-slate-700 bg-slate-700/60" colSpan={2}>TP 4</th>
                          <th className="py-3 px-3 text-center border-r border-slate-700 bg-indigo-900/80">Rata TP</th>
                          <th
                            className={`py-3 px-3 text-center border-r border-slate-700 ${canEditKokurikuler ? 'bg-purple-900/80 text-amber-300' : 'bg-slate-700/80 text-slate-400'}`}
                            title={canEditKokurikuler ? `Aktif untuk pengisian Kokurikuler kelas binaan ${currentTeacher.className}` : `Non-aktif. Pilih mapel Kokurikuler pada kelas binaan (${currentTeacher.className}) untuk mengedit.`}
                          >
                            {canEditKokurikuler ? '⭐ Kokurikuler' : '🔒 Kokurikuler'}
                          </th>
                          <th className="py-3 px-3 text-center border-r border-slate-700 bg-slate-700/60">PTS</th>
                          <th className="py-3 px-3 text-center border-r border-slate-700 bg-slate-700/60">PAS</th>
                          <th className="py-3 px-3 text-center border-r border-slate-700 bg-emerald-900/90 text-emerald-200">NA Mapel</th>
                          <th className="py-3 px-2 text-center bg-slate-800 text-rose-300 w-12">Hapus</th>
                        </tr>
                        <tr className="bg-slate-700 text-slate-300 font-bold border-b border-slate-600 text-[9px]">
                          <th className="py-1 px-1 border-r border-slate-600 sticky left-0 z-20 bg-slate-700"></th>
                          <th className="py-1 px-1 border-r border-slate-600 sticky left-10 z-20 bg-slate-700"></th>
                          <th className="py-1 px-1 border-r border-slate-600 sticky left-20 z-20 bg-slate-700 shadow-[3px_0_5px_-2px_rgba(0,0,0,0.3)]"></th>
                          <th className="py-1 px-1 text-center w-11 border-r border-slate-600">Tugas</th>
                          <th className="py-1 px-1 text-center w-11 border-r border-slate-600">UH</th>
                          <th className="py-1 px-1 text-center w-11 border-r border-slate-600">Tugas</th>
                          <th className="py-1 px-1 text-center w-11 border-r border-slate-600">UH</th>
                          <th className="py-1 px-1 text-center w-11 border-r border-slate-600">Tugas</th>
                          <th className="py-1 px-1 text-center w-11 border-r border-slate-600">UH</th>
                          <th className="py-1 px-1 text-center w-11 border-r border-slate-600">Tugas</th>
                          <th className="py-1 px-1 text-center w-11 border-r border-slate-600">UH</th>
                          <th className="py-1 px-1 text-center w-12 border-r border-slate-600">Formative</th>
                          <th className={`py-1 px-1 text-center w-20 border-r border-slate-600 ${canEditKokurikuler ? 'text-amber-300' : 'text-slate-400'}`}>
                            {canEditKokurikuler ? 'Aktif' : 'Terkunci'}
                          </th>
                          <th className="py-1 px-1 text-center w-12 border-r border-slate-600">Mid</th>
                          <th className="py-1 px-1 text-center w-12 border-r border-slate-600">Final</th>
                          <th className="py-1 px-1 text-center w-14 border-r border-slate-600">Rapor</th>
                          <th className="py-1 px-1 text-center w-12">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
                        {gradingStudents.map((st, idx) => {
                          const state = gradeInputMap[st.id] || {
                            tp1Tugas1: '', tp1Tugas2: '', tp1Uh: '',
                            tp2Tugas1: '', tp2Tugas2: '', tp2Uh: '',
                            tp3Tugas1: '', tp3Tugas2: '', tp3Uh: '',
                            tp4Tugas1: '', tp4Tugas2: '', tp4Uh: '',
                            kokurikuler: kokurikulerScores[st.id] || '0',
                            pts: '', pas: ''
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

                          const tp1 = calcTp(state.tp1Tugas1, state.tp1Uh);
                          const tp2 = calcTp(state.tp2Tugas1, state.tp2Uh);
                          const tp3 = calcTp(state.tp3Tugas1, state.tp3Uh);
                          const tp4 = calcTp(state.tp4Tugas1, state.tp4Uh);

                          const validTps = [tp1, tp2, tp3, tp4].filter((x): x is number => x !== null);
                          const avgTp = validTps.length > 0 ? Math.round(validTps.reduce((a, b) => a + b, 0) / validTps.length) : null;

                          const koku = Number(state.kokurikuler) || Number(kokurikulerScores[st.id]) || 0;
                          const pts = state.pts !== '' && !isNaN(Number(state.pts)) ? Number(state.pts) : 0;
                          const pas = state.pas !== '' && !isNaN(Number(state.pas)) ? Number(state.pas) : 0;

                          const finalMapel = avgTp !== null 
                            ? Math.round(((avgTp * 3) + koku + pts + pas) / 6) 
                            : null;

                          const updateField = (field: string, val: string) => {
                            if (field === 'kokurikuler' && !canEditKokurikuler) return;
                            if (!explicitlyClearedFieldsRef.current[st.id]) {
                              explicitlyClearedFieldsRef.current[st.id] = new Set<string>();
                            }
                            if (val.trim() === '') {
                              explicitlyClearedFieldsRef.current[st.id].add(field);
                            } else {
                              explicitlyClearedFieldsRef.current[st.id].delete(field);
                            }
                            dirtyStudentsRef.current.add(st.id);
                            setHasUnsavedGrades(true);
                            setUnsavedCount(dirtyStudentsRef.current.size);

                            setGradeInputMap(prev => {
                              const updatedStudent = {
                                ...(prev[st.id] || {}),
                                [field]: val
                              };
                              const nextMap = {
                                ...prev,
                                [st.id]: updatedStudent
                              };
                              try {
                                localStorage.setItem(`draft_grades_homeroom_${lastGradingScopeRef.current}`, JSON.stringify(nextMap));
                              } catch (e) {}
                              return nextMap;
                            });
                            if (field === 'kokurikuler') {
                              setKokurikulerScores(prev => ({
                                ...prev,
                                [st.id]: val
                              }));
                            }
                          };

                          const matchedAss = merdekaAssessments.find(a =>
                            a.studentId === st.id &&
                            isSameSubject(a.subject, selectedSubjectForGrading) &&
                            (a.semester || '').toLowerCase() === kokurikulerSemester.toLowerCase() &&
                            (a.academicYear || '').toLowerCase() === kokurikulerYear.toLowerCase()
                          );
                          const isSelectedRow = selectedGradeStudentIds.includes(st.id);
                          const hasAnyGradeData = Boolean(
                            matchedAss?.id ||
                            state.tp1Tugas1 || state.tp1Uh ||
                            state.tp2Tugas1 || state.tp2Uh ||
                            state.tp3Tugas1 || state.tp3Uh ||
                            state.tp4Tugas1 || state.tp4Uh ||
                            (state.kokurikuler && String(state.kokurikuler) !== '0') ||
                            state.pts || state.pas
                          );

                          return (
                            <tr key={st.id} className={`hover:bg-purple-50/40 transition-colors group ${isSelectedRow ? 'bg-rose-50/50' : ''}`}>
                              <td className={`py-2 px-2 text-center border-r border-slate-100 sticky left-0 z-10 ${isSelectedRow ? 'bg-rose-50' : 'bg-white group-hover:bg-purple-50/90'}`}>
                                <input
                                  type="checkbox"
                                  checked={isSelectedRow}
                                  onChange={() => toggleSelectGradeStudent(st.id)}
                                  title={`Pilih ${st.name}`}
                                  className="w-3.5 h-3.5 rounded accent-rose-600 cursor-pointer"
                                />
                              </td>
                              <td className={`py-2 px-2 text-center font-mono text-[11px] text-slate-400 border-r border-slate-100 sticky left-10 z-10 ${isSelectedRow ? 'bg-rose-50' : 'bg-white group-hover:bg-purple-50/90'}`}>{idx + 1}</td>
                              <td className={`py-2 px-3 border-r border-slate-100 sticky left-20 z-10 shadow-[3px_0_5px_-2px_rgba(0,0,0,0.12)] min-w-[140px] max-w-[180px] ${isSelectedRow ? 'bg-rose-50' : 'bg-white group-hover:bg-purple-50/90'}`}>
                                <div className="font-bold text-slate-900 leading-tight truncate" title={st.name}>{st.name}</div>
                                <div className="text-[10px] font-mono text-slate-400">{st.nis || st.id}</div>
                              </td>

                              {/* TP1 */}
                              <td className="p-1 border-r border-slate-100 text-center">
                                <input type="number" min={0} max={100} value={state.tp1Tugas1} onChange={e => updateField('tp1Tugas1', e.target.value)} className="w-10 text-center font-bold text-slate-800 bg-slate-50 border border-slate-200 focus:border-purple-600 rounded px-0.5 py-1 text-[11px]" />
                              </td>
                              <td className="p-1 border-r border-slate-100 text-center">
                                <input type="number" min={0} max={100} value={state.tp1Uh} onChange={e => updateField('tp1Uh', e.target.value)} className="w-10 text-center font-bold text-slate-800 bg-slate-50 border border-slate-200 focus:border-purple-600 rounded px-0.5 py-1 text-[11px]" />
                              </td>

                              {/* TP2 */}
                              <td className="p-1 border-r border-slate-100 text-center">
                                <input type="number" min={0} max={100} value={state.tp2Tugas1} onChange={e => updateField('tp2Tugas1', e.target.value)} className="w-10 text-center font-bold text-slate-800 bg-slate-50 border border-slate-200 focus:border-purple-600 rounded px-0.5 py-1 text-[11px]" />
                              </td>
                              <td className="p-1 border-r border-slate-100 text-center">
                                <input type="number" min={0} max={100} value={state.tp2Uh} onChange={e => updateField('tp2Uh', e.target.value)} className="w-10 text-center font-bold text-slate-800 bg-slate-50 border border-slate-200 focus:border-purple-600 rounded px-0.5 py-1 text-[11px]" />
                              </td>

                              {/* TP3 */}
                              <td className="p-1 border-r border-slate-100 text-center">
                                <input type="number" min={0} max={100} value={state.tp3Tugas1} onChange={e => updateField('tp3Tugas1', e.target.value)} className="w-10 text-center font-bold text-slate-800 bg-slate-50 border border-slate-200 focus:border-purple-600 rounded px-0.5 py-1 text-[11px]" />
                              </td>
                              <td className="p-1 border-r border-slate-100 text-center">
                                <input type="number" min={0} max={100} value={state.tp3Uh} onChange={e => updateField('tp3Uh', e.target.value)} className="w-10 text-center font-bold text-slate-800 bg-slate-50 border border-slate-200 focus:border-purple-600 rounded px-0.5 py-1 text-[11px]" />
                              </td>

                              {/* TP4 */}
                              <td className="p-1 border-r border-slate-100 text-center">
                                <input type="number" min={0} max={100} value={state.tp4Tugas1} onChange={e => updateField('tp4Tugas1', e.target.value)} className="w-10 text-center font-bold text-slate-800 bg-slate-50 border border-slate-200 focus:border-purple-600 rounded px-0.5 py-1 text-[11px]" />
                              </td>
                              <td className="p-1 border-r border-slate-100 text-center">
                                <input type="number" min={0} max={100} value={state.tp4Uh} onChange={e => updateField('tp4Uh', e.target.value)} className="w-10 text-center font-bold text-slate-800 bg-slate-50 border border-slate-200 focus:border-purple-600 rounded px-0.5 py-1 text-[11px]" />
                              </td>

                              {/* Rata TP */}
                              <td className="p-1 border-r border-slate-100 text-center bg-indigo-50/50 font-black text-indigo-700">
                                {avgTp !== null ? avgTp : '-'}
                              </td>

                              {/* KOKURIKULER (Hanya aktif jika Wali Kelas memilih mapel Kokurikuler pada kelas binaannya) */}
                              <td className={`p-1 border-r border-slate-100 text-center ${canEditKokurikuler ? 'bg-purple-50/80' : 'bg-slate-50/80'}`}>
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={state.kokurikuler}
                                  disabled={!canEditKokurikuler}
                                  readOnly={!canEditKokurikuler}
                                  onChange={e => {
                                    if (!canEditKokurikuler) return;
                                    updateField('kokurikuler', e.target.value);
                                  }}
                                  title={canEditKokurikuler
                                    ? `Input Nilai Kokurikuler Kelas Binaan ${currentTeacher.className}`
                                    : `Kolom non-aktif. Pilih mapel "Kokurikuler" pada kelas binaan (${currentTeacher.className}) untuk mengisi nilai Kokurikuler.`}
                                  className={`w-16 text-center rounded-lg px-1 py-1 text-xs ${
                                    canEditKokurikuler
                                      ? 'font-black text-purple-900 bg-white border border-purple-300 focus:border-purple-600 shadow-sm'
                                      : 'font-semibold text-slate-400 bg-slate-100 border border-slate-200 cursor-not-allowed'
                                  }`}
                                  placeholder={canEditKokurikuler ? '0-100' : '-'}
                                />
                              </td>

                              {/* PTS */}
                              <td className="p-1 border-r border-slate-100 text-center">
                                <input type="number" min={0} max={100} value={state.pts} onChange={e => updateField('pts', e.target.value)} className="w-11 text-center font-bold text-slate-800 bg-slate-50 border border-slate-200 focus:border-purple-600 rounded px-0.5 py-1 text-[11px]" placeholder="PTS" />
                              </td>

                              {/* PAS */}
                              <td className="p-1 border-r border-slate-100 text-center">
                                <input type="number" min={0} max={100} value={state.pas} onChange={e => updateField('pas', e.target.value)} className="w-11 text-center font-bold text-slate-800 bg-slate-50 border border-slate-200 focus:border-purple-600 rounded px-0.5 py-1 text-[11px]" placeholder="PAS" />
                              </td>

                              {/* Nilai Akhir Mapel */}
                              <td className="p-1 border-r border-slate-100 text-center bg-emerald-50 font-black text-emerald-800 text-xs">
                                {finalMapel !== null ? finalMapel : '-'}
                              </td>

                              {/* Hapus 1 Nilai */}
                              <td className="p-1 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSingleStudentGrade(st, matchedAss)}
                                  disabled={isDeletingGrades || !hasAnyGradeData}
                                  title={hasAnyGradeData ? `Hapus nilai ${st.name}` : 'Belum ada nilai untuk dihapus'}
                                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-100 disabled:text-slate-300 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  </div>

      {/* ================= PERSISTENT BOTTOM NAVIGATION BAR (Selaras di Semua Akun) ================= */}
      <div 
        style={{ contentVisibility: 'auto' }}
        className="fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 shadow-[0_-4px_12px_rgba(0,0,0,0.05)] px-4 py-2 flex md:hidden justify-around items-center h-16"
      >
        {/* Menu 1 (Home - paling kiri) */}
        <button
          type="button"
          onClick={() => {
            setActiveSubTab('record');
            setShowMoreMenu(false);
          }}
          className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
        >
          <div className={`p-1.5 rounded-xl transition-colors ${activeSubTab === 'record' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
            <Home size={20} className={activeSubTab === 'record' ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
          </div>
          <span className={`text-[9.5px] leading-none ${activeSubTab === 'record' ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Home</span>
        </button>

        {/* Menu 2 (Jurnal Kelas) */}
        <button
          type="button"
          onClick={() => {
            setActiveSubTab('history');
            setShowMoreMenu(false);
          }}
          className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
        >
          <div className={`p-1.5 rounded-xl transition-colors ${activeSubTab === 'history' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
            <BookOpen size={20} className={activeSubTab === 'history' ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
          </div>
          <span className={`text-[9.5px] leading-none ${activeSubTab === 'history' ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Jurnal</span>
        </button>

        {/* Menu 3 (Rekap Absensi) */}
        <button
          type="button"
          onClick={() => {
            setActiveSubTab('rekap_absensi');
            setShowMoreMenu(false);
          }}
          className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
        >
          <div className={`p-1.5 rounded-xl transition-colors ${activeSubTab === 'rekap_absensi' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
            <Calendar size={20} className={activeSubTab === 'rekap_absensi' ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
          </div>
          <span className={`text-[9.5px] leading-none ${activeSubTab === 'rekap_absensi' ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Rekap</span>
        </button>

        {/* Menu 4 (Keuangan SPP & Tabungan) */}
        <button
          type="button"
          onClick={() => {
            setActiveSubTab('finance');
            setShowMoreMenu(false);
          }}
          className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
        >
          <div className={`p-1.5 rounded-xl transition-colors ${activeSubTab === 'finance' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
            <Wallet size={20} className={activeSubTab === 'finance' ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
          </div>
          <span className={`text-[9.5px] leading-none ${activeSubTab === 'finance' ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Keuangan</span>
        </button>

        {/* Menu 5 (Lainnya - 4 kotak, paling kanan) */}
        <button
          type="button"
          onClick={() => setShowMoreMenu(prev => !prev)}
          className="flex-1 py-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all"
        >
          <div className={`p-1.5 rounded-xl transition-colors ${(['perkembangan', 'poin_pelanggaran', 'profile', 'pkg', 'kokurikuler', 'leger_nilai', 'buku_induk', 'jadwal'].includes(activeSubTab) || showMoreMenu) ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400'}`}>
            <LayoutGrid size={20} className={(['perkembangan', 'poin_pelanggaran', 'profile', 'pkg', 'kokurikuler', 'leger_nilai', 'buku_induk', 'jadwal'].includes(activeSubTab) || showMoreMenu) ? 'stroke-[2.5px]' : 'stroke-[1.8px]'} />
          </div>
          <span className={`text-[9.5px] leading-none ${(['perkembangan', 'poin_pelanggaran', 'profile', 'pkg', 'kokurikuler', 'leger_nilai', 'buku_induk', 'jadwal'].includes(activeSubTab) || showMoreMenu) ? 'text-indigo-650 font-bold' : 'text-slate-400'}`}>Lainnya</span>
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

                {/* 2. Kokurikuler */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('kokurikuler');
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-purple-500 to-indigo-600 shadow-md shadow-purple-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    ⭐
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Penilaian
                  </span>
                </button>

                {/* 2b. Leger Nilai */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('leger_nilai');
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-green-600 shadow-md shadow-emerald-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    📑
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Leger Nilai
                  </span>
                </button>

                {/* Buat Soal Ujian Online (MS Word) */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('ujian_online');
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 shadow-md shadow-blue-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    📝
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Buat Soal Ujian
                  </span>
                </button>

                {/* 3. Buku Induk */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('buku_induk');
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-600 to-green-700 shadow-md shadow-emerald-600/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    📗
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Buku Induk
                  </span>
                </button>

                {/* 4. Perkembangan */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('perkembangan');
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-orange-400 to-red-500 shadow-md shadow-orange-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    📈
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Perkembangan
                  </span>
                </button>

                {/* 4b. Tabel Poin Pelanggaran */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('poin_pelanggaran');
                    fetchInfractions();
                    setShowMoreMenu(false);
                  }}
                  className="flex flex-col items-center justify-start text-center p-2 rounded-2xl active:scale-90 transition-transform cursor-pointer group"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-rose-500 to-red-600 shadow-md shadow-rose-500/20 flex items-center justify-center text-white text-2xl group-hover:scale-105 transition-transform">
                    ⚠️
                  </div>
                  <span className="text-[11px] font-semibold text-slate-800 text-center leading-tight mt-1.5 line-clamp-2 max-w-[85px]">
                    Poin Pelanggaran
                  </span>
                </button>

                {/* 5. Profil */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('profile');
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

                {/* 6. PKG */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('pkg');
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

                {/* 7. Unduh APK */}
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

                {/* 8. Unduh iOS */}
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
              </div>
            </motion.div>
          </>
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
              <div className="absolute top-0 inset-x-0 h-2 bg-gradient-to-r from-emerald-400 via-teal-500 to-emerald-600" />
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
                Absensi Berhasil Disimpan!
              </h3>
              <p className="text-slate-500 text-[11px] leading-relaxed mt-2 px-1">
                Rekap absensi kelas <span className="font-extrabold text-slate-800">Kelas {currentTeacher.className}</span> untuk tanggal <span className="font-bold text-slate-800">{new Date(selectedDate).toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' })}</span> telah sukses disimpan & disinkronkan.
              </p>

              {/* Micro stats review */}
              <div className="mt-5 w-full bg-slate-50/80 border border-slate-100 rounded-2xl p-3.5 flex flex-col gap-2 relative z-10">
                <div className="flex justify-between items-center text-xs text-slate-650">
                  <span className="font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    Hadir
                  </span>
                  <span className="font-black text-slate-900 font-sans">{currentDailyStats.hadir} Siswa</span>
                </div>
                <div className="flex justify-between items-center text-xs text-slate-650">
                  <span className="font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    Terlambat
                  </span>
                  <span className="font-black text-slate-900 font-sans">{currentDailyStats.terlambat} Siswa</span>
                </div>
                <div className="flex justify-between items-center text-xs text-slate-650">
                  <span className="font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-sky-500" />
                    Sakit / Izin
                  </span>
                  <span className="font-black text-slate-900 font-sans">{currentDailyStats.sakit + currentDailyStats.izin} Siswa</span>
                </div>
                <div className="flex justify-between items-center text-xs text-slate-650">
                  <span className="font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-500" />
                    Tanpa Keterangan
                  </span>
                  <span className="font-black text-rose-600 font-sans">{currentDailyStats.alpa} Siswa</span>
                </div>
                <div className="border-t border-slate-200/60 my-0.5 pt-1.5 flex justify-between items-center text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                  <span>Total Murid</span>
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

      {/* MODAL VISUALISASI KHUSUS SIMPAN NILAI WALI KELAS (BERBEDA DARI ABSENSI) */}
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

              {/* Distinct Badge & Animated Icon: Indigo-Violet Theme */}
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
                Data penilaian mata pelajaran <strong className="text-slate-900">{gradeSuccessSummary?.subject}</strong> untuk <strong className="text-slate-900">Kelas {gradeSuccessSummary?.className}</strong> telah sukses tersimpan dan disinkronkan ke database MySQL.
              </p>

              {/* Detail Ringkasan Nilai */}
              <div className="mt-4 w-full bg-gradient-to-b from-slate-50 to-indigo-50/30 border border-slate-200/80 rounded-2xl p-3.5 flex flex-col gap-2 relative z-10 text-xs">
                <div className="flex justify-between items-center text-slate-600">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Users size={13} className="text-indigo-600" />
                    Jumlah Siswa
                  </span>
                  <span className="font-black text-slate-900 font-sans">
                    {gradeSuccessSummary?.count} Murid
                  </span>
                </div>
                <div className="flex justify-between items-center text-slate-600">
                  <span className="font-semibold flex items-center gap-1.5">
                    <BookOpen size={13} className="text-violet-600" />
                    Format Kurikulum
                  </span>
                  <span className="font-black text-indigo-700 font-sans">
                    Kurikulum Merdeka + Kokurikuler
                  </span>
                </div>
                <div className="border-t border-slate-200/80 my-0.5 pt-1.5 flex justify-between items-center text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                  <span>Status Database</span>
                  <span className="font-black text-emerald-700 flex items-center gap-1">
                    <CheckCircle size={11} />
                    MySQL Database OK
                  </span>
                </div>
              </div>

              {/* Action Button */}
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

      {/* MODAL PRINT OUT JURNAL INDIVIDUAL */}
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
                    <h2 className="text-sm font-extrabold uppercase tracking-widest underline">
                      Jurnal Pembelajaran &amp; Presensi Mata Pelajaran
                    </h2>
                    <p className="text-[9px] text-slate-500 font-semibold font-mono mt-1">
                      Kelas: {selectedJournalToPrint.className} &bull; Semester {selectedJournalToPrint.semester || getSemesterFromDate(selectedJournalToPrint.date)} &bull; Tahun Ajaran {schoolIdentity?.activeAcademicYear || "2026/2027"}
                    </p>
                  </div>

                  {/* Meta Information Field */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border border-slate-200 p-4 rounded-xl bg-slate-50/50">
                    <div className="flex flex-col gap-2">
                      <div className="grid grid-cols-[120px_10px_1fr] text-[11px]">
                        <span className="font-bold text-slate-500">Mata Pelajaran</span>
                        <span>:</span>
                        <span className="font-extrabold text-slate-900">{selectedJournalToPrint.subject}</span>
                      </div>
                      <div className="grid grid-cols-[120px_10px_1fr] text-[11px]">
                        <span className="font-bold text-slate-500">Guru Pengampu</span>
                        <span>:</span>
                        <span className="font-bold text-slate-800">{selectedJournalToPrint.teacherName}</span>
                      </div>
                      <div className="grid grid-cols-[120px_10px_1fr] text-[11px]">
                        <span className="font-bold text-slate-500">Hari &amp; Tanggal</span>
                        <span>:</span>
                        <span className="font-bold text-slate-800">
                          {new Date(selectedJournalToPrint.date).toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                        </span>
                      </div>
                      <div className="grid grid-cols-[120px_10px_1fr] text-[11px]">
                        <span className="font-bold text-slate-500">Pertemuan Ke</span>
                        <span>:</span>
                        <span className="font-bold text-slate-800">{selectedJournalToPrint.pertemuanKe || "-"}</span>
                      </div>
                      <div className="grid grid-cols-[120px_10px_1fr] text-[11px]">
                        <span className="font-bold text-slate-500">Jam Ke</span>
                        <span>:</span>
                        <span className="font-bold text-slate-800">{selectedJournalToPrint.jamKe || "-"}</span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2">
                      <div className="grid grid-cols-[120px_10px_1fr] text-[11px]">
                        <span className="font-bold text-slate-500">Materi / Bahasan</span>
                        <span>:</span>
                        <span className="font-bold text-slate-900">{selectedJournalToPrint.topic}</span>
                      </div>
                      <div className="grid grid-cols-[120px_10px_1fr] text-[11px]">
                        <span className="font-bold text-slate-500">Catatan KBM</span>
                        <span>:</span>
                        <span className="font-medium text-slate-700 italic">{selectedJournalToPrint.notes || "-"}</span>
                      </div>
                      <div className="grid grid-cols-[120px_10px_1fr] text-[11px]">
                        <span className="font-bold text-slate-500">Alokasi Waktu</span>
                        <span>:</span>
                        <span className="font-bold text-slate-800">
                          {selectedJournalToPrint.alokasiWaktu 
                            ? (String(selectedJournalToPrint.alokasiWaktu).toLowerCase().includes('jp')
                              ? selectedJournalToPrint.alokasiWaktu 
                              : `${selectedJournalToPrint.alokasiWaktu} JP`)
                            : "-"}
                        </span>
                      </div>
                      <div className="grid grid-cols-[120px_10px_1fr] text-[11px]">
                        <span className="font-bold text-slate-500">Tingkat Absensi</span>
                        <span>:</span>
                        <span className="font-bold text-slate-800">
                          {(() => {
                            const total = selectedJournalToPrint.attendance?.length || 0;
                            const hadir = selectedJournalToPrint.attendance?.filter((a: any) => a.status === 'Hadir' || a.status === 'Terlambat').length || 0;
                            return `${hadir} dari ${total} Siswa Hadir (${total > 0 ? Math.round((hadir / total) * 100) : 100}%)`;
                          })()}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Attendance Recap */}
                  <div className="flex flex-col gap-2">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      Rekapitulasi Kehadiran Siswa Jam Pelajaran:
                    </span>
                    <div className="grid grid-cols-4 gap-4 p-4 border border-slate-300 rounded-xl bg-slate-50/50">
                      <div className="text-center">
                        <span className="block text-[9px] font-bold text-emerald-800 uppercase">Hadir</span>
                        <span className="block text-base font-extrabold text-emerald-950 mt-1">
                          {selectedJournalToPrint.attendance?.filter((a: any) => a.status === 'Hadir' || a.status === 'Terlambat').length || 0}
                        </span>
                      </div>
                      <div className="text-center">
                        <span className="block text-[9px] font-bold text-amber-800 uppercase">Sakit</span>
                        <span className="block text-base font-extrabold text-amber-950 mt-1">
                          {selectedJournalToPrint.attendance?.filter((a: any) => a.status === 'Sakit').length || 0}
                        </span>
                      </div>
                      <div className="text-center">
                        <span className="block text-[9px] font-bold text-indigo-800 uppercase">Izin</span>
                        <span className="block text-base font-extrabold text-indigo-950 mt-1">
                          {selectedJournalToPrint.attendance?.filter((a: any) => a.status === 'Izin').length || 0}
                        </span>
                      </div>
                      <div className="text-center">
                        <span className="block text-[9px] font-bold text-rose-800 uppercase">Alpa</span>
                        <span className="block text-base font-extrabold text-rose-950 mt-1">
                          {selectedJournalToPrint.attendance?.filter((a: any) => a.status === 'Alpa').length || 0}
                        </span>
                      </div>
                    </div>

                    {/* Non-present list for the printout */}
                    {(() => {
                      const nonPresent = selectedJournalToPrint.attendance?.filter((a: any) => a.status !== 'Hadir' && a.status !== 'Terlambat') || [];
                      if (nonPresent.length > 0) {
                        return (
                          <div className="p-3 border border-slate-300 rounded-xl bg-white text-[10px] leading-relaxed text-slate-750">
                            <span className="font-extrabold text-slate-800 block mb-1">Rincian Siswa Tidak Hadir:</span>
                            {nonPresent.map((a: any, i: number) => (
                              <div key={i} className="flex justify-between border-b border-dashed border-slate-100 py-0.5">
                                <span>{a.studentName}</span>
                                <span className="font-bold text-slate-900 uppercase">
                                  {a.status} {a.notes ? `(${a.notes})` : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        );
                      }
                      return (
                        <div className="p-3 border border-slate-300 rounded-xl bg-emerald-50 text-emerald-800 text-[10px] text-center font-bold">
                          Nihil (Semua siswa hadir penuh pada jam pelajaran).
                        </div>
                      );
                    })()}
                  </div>

                  {/* Signatures section */}
                  <div className="grid grid-cols-2 gap-8 mt-12 mb-4 text-center">
                    <div className="flex flex-col items-center">
                      <span className="text-[10px] text-slate-500">Mengetahui,</span>
                      <span className="text-xs font-bold text-slate-800 mt-0.5">Wali Kelas {selectedJournalToPrint.className}</span>
                      <div className="h-16" />
                      <span className="text-xs font-bold text-slate-900 border-b border-slate-900 pb-0.5 min-w-[180px]">{currentTeacher.name}</span>
                      <span className="text-[8px] text-slate-400 font-mono mt-0.5">WALI KELAS RESMI</span>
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

      {/* MODAL PRINT OUT JURNAL REKAPITULASI COMPILED */}
      <AnimatePresence>
        {compiledJournalPrint && (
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
                  <span className="font-extrabold text-slate-800 text-sm">
                    {compiledJournalPrintType === 'binaan' 
                      ? 'Pratinjau PDF Buku Rekap Jurnal Pembelajaran KBM Kelas' 
                      : 'Pratinjau PDF Buku Rekap Jurnal Mengajar di Kelas Lain'
                    }
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3 py-1 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs uppercase tracking-wider rounded-lg border border-slate-950 cursor-pointer shadow-xs transition-colors flex items-center gap-1.5"
                  >
                    <Printer size={13} />
                    <span>Cetak Sekarang (PDF)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompiledJournalPrint(false)}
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
                        <span className="text-[9px] font-black text-slate-800">
                          {compiledJournalPrintType === 'binaan' 
                            ? 'REKAPITULASI JURNAL MENGAJAR KBM KELAS' 
                            : 'REKAPITULASI JURNAL MENGAJAR KELAS LAIN'
                          }
                        </span>
                        <span>Dicetak: {new Date().toLocaleDateString('id-ID')}</span>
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
                        <span className="text-xs font-black text-slate-800">
                          {compiledJournalPrintType === 'binaan' ? 'BUKU KBM KELAS' : 'BUKU JURNAL MENGAJAR'}
                        </span>
                        <span className="text-[8px] text-slate-400 block mt-1">Dicetak: {new Date().toLocaleDateString('id-ID')}</span>
                      </div>
                    </div>
                  )}

                  {/* Title of Document */}
                  <div className="text-center my-1 text-slate-900">
                    <h2 className="text-sm font-extrabold uppercase tracking-widest underline">
                      {compiledJournalPrintType === 'binaan' 
                        ? 'Buku Rekapitulasi Jurnal Mengajar & KBM Kelas' 
                        : 'Buku Rekapitulasi Jurnal Mengajar di Kelas Lain'
                      }
                    </h2>
                    <p className="text-[9px] text-slate-500 font-semibold font-mono mt-1">
                      {compiledJournalPrintType === 'binaan'
                        ? `Kelas Rujukan: ${currentTeacher.className} • Wali Kelas: ${currentTeacher.name} • Semester ${getSemesterFromDate()} • Tahun Ajaran ${schoolIdentity?.activeAcademicYear || "2026/2027"}`
                        : `Guru Pengampu: ${currentTeacher.name} • Wali Kelas Rujukan • Semester ${getSemesterFromDate()} • Tahun Ajaran ${schoolIdentity?.activeAcademicYear || "2026/2027"}`
                      }
                      {(kbmJournalStartDate || kbmJournalEndDate) && (
                        <span className="block font-bold text-indigo-900 mt-0.5">
                          Periode Tanggal: {kbmJournalStartDate ? new Date(kbmJournalStartDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Awal'} s.d. {kbmJournalEndDate ? new Date(kbmJournalEndDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Sekarang'}
                        </span>
                      )}
                    </p>
                  </div>

                  {/* Summary counts panel */}
                  <div className="p-3 border border-slate-200 rounded-xl bg-slate-50/50 flex justify-between items-center text-[10px] text-slate-600 font-bold uppercase tracking-wider">
                    {compiledJournalPrintType === 'binaan' ? (
                      <>
                        <span>Nama Kelas: {currentTeacher.className}</span>
                        <span>Total Jurnal Terdaftar: {binaanJournals.length} Entri Kegiatan</span>
                      </>
                    ) : (
                      <>
                        <span>Guru Pengampu: {currentTeacher.name}</span>
                        <span>Total Jurnal Terdaftar: {kelasLainJournals.length} Entri Kegiatan</span>
                      </>
                    )}
                    <span>Tanggal Dicetak: {new Date().toLocaleDateString('id-ID', { dateStyle: 'long' })}</span>
                  </div>

                  {/* Rationale and Instruction */}
                  <div className="flex flex-col gap-2">
                    <table className="w-full border-collapse border border-slate-300 text-[10px] text-slate-800">
                      <thead>
                        <tr className="bg-slate-100 font-extrabold uppercase tracking-wider text-slate-700 text-center">
                          <th className="border border-slate-300 px-2 py-2" style={{ width: '4%' }}>No</th>
                          <th className="border border-slate-300 px-2 py-2" style={{ width: '12%' }}>Hari &amp; Tanggal</th>
                          {compiledJournalPrintType === 'binaan' ? (
                            <>
                              <th className="border border-slate-300 px-2 py-2" style={{ width: '15%' }}>Mata Pelajaran</th>
                              <th className="border border-slate-300 px-2 py-2" style={{ width: '15%' }}>Guru Pengampu</th>
                            </>
                          ) : (
                            <>
                              <th className="border border-slate-300 px-2 py-2" style={{ width: '10%' }}>Kelas</th>
                              <th className="border border-slate-300 px-2 py-2" style={{ width: '17%' }}>Mata Pelajaran</th>
                            </>
                          )}
                          <th className="border border-slate-300 px-1 py-2" style={{ width: '5%' }}>Jam Ke</th>
                          <th className="border border-slate-300 px-1 py-2" style={{ width: '6%' }}>Alokasi</th>
                          <th className="border border-slate-300 px-1 py-2" style={{ width: '7%' }}>Pertemuan Ke</th>
                          <th className="border border-slate-300 px-2.5 py-2 text-left" style={{ width: '23%' }}>Materi / Pembahasan Belajar</th>
                          <th className="border border-slate-300 px-2 py-2" style={{ width: '13%' }}>Kehadiran Jam Mapel</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(compiledJournalPrintType === 'binaan' ? binaanJournals : kelasLainJournals)
                          .sort((a,b) => a.date.localeCompare(b.date) || (new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()))
                          .map((journal, idx) => {
                            const total = journal.attendance?.length || 0;
                            const h = journal.attendance?.filter((a: any) => a.status === 'Hadir').length || 0;
                            const t = journal.attendance?.filter((a: any) => a.status === 'Terlambat').length || 0;
                            const sakit = journal.attendance?.filter((a: any) => a.status === 'Sakit').length || 0;
                            const izin = journal.attendance?.filter((a: any) => a.status === 'Izin').length || 0;
                            const alpa = journal.attendance?.filter((a: any) => a.status === 'Alpa').length || 0;

                            const isAllHadir = sakit + izin + alpa === 0;

                            return (
                              <tr key={journal.id} className="hover:bg-slate-50/50">
                                <td className="border border-slate-300 px-3 py-1.5 text-center">{idx + 1}</td>
                                <td className="border border-slate-300 px-3 py-1.5 text-center font-bold">
                                  {new Date(journal.date).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' })}
                                </td>
                                {compiledJournalPrintType === 'binaan' ? (
                                  <>
                                    <td className="border border-slate-300 px-3 py-1.5 text-center font-extrabold text-slate-900">{journal.subject}</td>
                                    <td className="border border-slate-300 px-3 py-1.5 text-center font-medium text-slate-700">{journal.teacherName}</td>
                                  </>
                                ) : (
                                  <>
                                    <td className="border border-slate-300 px-3 py-1.5 text-center font-extrabold text-indigo-950 uppercase">{journal.className}</td>
                                    <td className="border border-slate-300 px-3 py-1.5 text-center font-bold text-slate-900">{journal.subject}</td>
                                  </>
                                )}
                                <td className="border border-slate-300 px-1 py-1.5 text-center font-mono">{journal.jamKe || "-"}</td>
                                <td className="border border-slate-300 px-1 py-1.5 text-center font-mono">
                                  {journal.alokasiWaktu 
                                    ? (String(journal.alokasiWaktu).toLowerCase().includes('jp') 
                                      ? journal.alokasiWaktu 
                                      : `${journal.alokasiWaktu} JP`)
                                    : "-"}
                                </td>
                                <td className="border border-slate-300 px-1 py-1.5 text-center font-mono">{journal.pertemuanKe || "-"}</td>
                                <td className="border border-slate-300 px-3 py-1.5 text-left leading-relaxed font-semibold">
                                  <div>{journal.topic}</div>
                                  {journal.notes && <div className="text-[8.5px] italic text-slate-400 mt-0.5">Note: &ldquo;{journal.notes}&rdquo;</div>}
                                </td>
                                <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-[9px]">
                                  {isAllHadir ? (
                                    <span className="text-emerald-700 font-bold">LENGKAP ({total})</span>
                                  ) : (
                                    <div className="flex flex-wrap gap-1 justify-center max-w-[120px] mx-auto">
                                      {h + t > 0 && <span className="text-emerald-600 font-semibold text-[8px]">H:{h+t}</span>}
                                      {sakit > 0 && <span className="text-amber-500 font-semibold text-[8px]">S:{sakit}</span>}
                                      {izin > 0 && <span className="text-blue-600 font-semibold text-[8px]">I:{izin}</span>}
                                      {alpa > 0 && <span className="text-rose-600 font-bold text-[8.5px]">A:{alpa}</span>}
                                      {journal.attendance && journal.attendance.filter((st: any) => st.status === 'Sakit' || st.status === 'Izin' || st.status === 'Alpa').length > 0 && (
                                        <div className="w-full text-[7.5px] leading-tight text-slate-500 mt-1 pb-0.5 font-sans border-t border-slate-200/40 pt-1 text-center font-normal">
                                          {journal.attendance
                                            .filter((st: any) => st.status === 'Sakit' || st.status === 'Izin' || st.status === 'Alpa')
                                            .map((st: any) => `${st.studentName} (${st.status.substring(0, 1)})`)
                                            .join(', ')
                                          }
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        }
                      </tbody>
                    </table>
                  </div>

                  {/* Signatures section */}
                  <div className="grid grid-cols-2 gap-8 mt-12 mb-4 text-center">
                    <div className="flex flex-col items-center">
                      <span className="text-[10px] text-slate-500">Mengesahkan Rekap,</span>
                      <span className="text-xs font-bold text-slate-800 mt-0.5">
                        {compiledJournalPrintType === 'binaan' 
                          ? `Wali Kelas ${currentTeacher.className}`
                          : "Guru Mata Pelajaran"
                        }
                      </span>
                      <div className="h-16" />
                      <span className="text-xs font-bold text-slate-900 border-b border-slate-900 pb-0.5 min-w-[180px]">{currentTeacher.name}</span>
                      <span className="text-[8px] text-slate-400 font-mono mt-0.5">
                        {compiledJournalPrintType === 'binaan' ? 'WALI KELAS KBM RESMI' : 'GURU MATA PELAJARAN'}
                      </span>
                    </div>

                    <div className="flex flex-col items-center">
                      <span className="text-[10px] text-slate-500">Mengetahui,</span>
                      <span className="text-xs font-bold text-slate-800 mt-0.5">Kepala Sekolah {schoolIdentity?.name || "SMP Maarif NU Pandaan"}</span>
                      <div className="h-16" />
                      <span className="text-xs font-bold text-slate-900 border-b border-slate-900 pb-0.5 min-w-[180px]">{schoolIdentity?.principal || "H. Achmad Fauzi, M.Pd"}</span>
                      <span className="text-[8px] text-slate-400 font-mono mt-0.5">KEPALA SEKOLAH</span>
                    </div>
                  </div>

                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL TAMBAH JURNAL MENGAJAR WALI KELAS */}
      <AnimatePresence>
        {isAddJournalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto font-sans">
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 15 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 15 }}
              className="bg-slate-50 w-full max-w-6xl rounded-3xl overflow-hidden shadow-2xl flex flex-col my-8 max-h-[90vh]"
            >
              {/* Header */}
              <div className="px-6 py-4 border-b border-slate-200 bg-white flex items-center justify-between">
                <div className="text-left animate-fade-in">
                  <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 font-extrabold text-[9px] rounded-full uppercase tracking-wider">
                    {journalModalMode === 'binaan' ? 'Jurnal KBM Kelas Binaan' : 'Jurnal KBM Kelas Lain'}
                  </span>
                  <h3 className="font-extrabold text-slate-950 text-base mt-0.5">
                    {editingJournalId ? "Edit Jurnal & Presensi Kelas" : (journalModalMode === 'binaan' ? "Form Jurnal KBM Kelas Binaan" : "Form Jurnal KBM Kelas Lain")} {journalClassName}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddJournalOpen(false)}
                  className="p-1 px-2.5 text-slate-400 hover:text-slate-800 font-bold transition-all hover:bg-slate-100 rounded-lg cursor-pointer text-xs"
                >
                  Tutup
                </button>
              </div>

              {/* Form Content Scrollable */}
              <div className="flex-1 overflow-y-auto p-6 flex flex-col lg:grid lg:grid-cols-12 gap-6">
                
                {/* Left side: Meta details */}
                <div className="lg:col-span-4 flex flex-col gap-4 text-left">
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col gap-3.5 shadow-2xs">
                    <h4 className="font-bold text-slate-900 text-xs border-b border-slate-100 pb-2 flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-black">
                        <FileText size={14} className="text-emerald-600" />
                        <span>Detail KBM / Bimbingan</span>
                      </span>
                      {activeSchedules.length > 0 && (
                        <span className="text-[10px] font-black text-emerald-800 bg-emerald-50 border border-emerald-150 px-2 py-0.5 rounded-full flex items-center gap-1">
                          <Sparkles size={11} className="text-emerald-600" /> Waka Kurikulum
                        </span>
                      )}
                    </h4>

                    {/* Sesi Jadwal dari Waka Kurikulum (jika tersedia) */}
                    {activeSchedules.length > 0 && (
                      <div className="flex flex-col gap-1.5 bg-emerald-50/60 p-3 rounded-2xl border border-emerald-100">
                        <label className="text-xs font-black text-emerald-950 flex items-center gap-1.5">
                          <Calendar size={13} className="text-emerald-600" />
                          <span>Jadwal Mengajar ({journalModalMode === 'binaan' ? 'Kelas Binaan' : 'Kelas Lain'} - Waka Kurikulum)</span>
                        </label>
                        <select
                          value={selectedScheduleId}
                          onChange={(e) => handleScheduleSelect(e.target.value)}
                          className="px-3 py-2 border border-emerald-200 rounded-xl font-extrabold text-emerald-950 text-xs bg-white focus:outline-none focus:border-emerald-600 cursor-pointer shadow-2xs"
                        >
                          {activeSchedules.map(s => (
                            <option key={s.id} value={s.id}>
                              [{s.day}] Kelas {s.className} - Jam {s.jamKe} ({s.subject})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Kelas yang Diajarkan */}
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-black text-slate-650 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <span>Kelas yang Diajarkan</span>
                          <span className="text-red-500 font-bold">*</span>
                        </span>
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-md flex items-center gap-1">
                          <Sparkles size={10} /> Otomatis (Dapat Diubah)
                        </span>
                      </label>
                      <select
                        value={journalClassName}
                        onChange={(e) => setJournalClassName(e.target.value)}
                        className="px-3.5 py-2.5 border border-slate-200 bg-white text-slate-800 font-extrabold rounded-xl text-xs focus:outline-none focus:border-emerald-600 shadow-2xs cursor-pointer"
                      >
                        {allClassNames.map(c => (
                          <option key={c} value={c}>Kelas {c}</option>
                        ))}
                        {!allClassNames.includes(journalClassName) && journalClassName && (
                          <option value={journalClassName}>Kelas {journalClassName}</option>
                        )}
                      </select>
                    </div>

                    {/* Mata Pelajaran / Kegiatan */}
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-black text-slate-650 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <span>Mata Pelajaran / Kegiatan</span>
                          <span className="text-red-500 font-bold">*</span>
                        </span>
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-md flex items-center gap-1">
                          <Sparkles size={10} /> Otomatis (Dapat Diubah)
                        </span>
                      </label>
                      <input
                        type="text"
                        value={journalSubject}
                        onChange={(e) => setJournalSubject(e.target.value)}
                        placeholder="Bimbingan Wali Kelas / Mapel..."
                        className="px-3.5 py-2.5 border border-slate-200 bg-white text-slate-800 font-extrabold rounded-xl text-xs focus:outline-none focus:border-emerald-600 shadow-2xs"
                      />
                    </div>

                    {/* Tanggal */}
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-black text-slate-650 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <span>Tanggal Pembelajaran</span>
                          <span className="text-red-500 font-bold">*</span>
                        </span>
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-md flex items-center gap-1">
                          <Sparkles size={10} /> Otomatis (Dapat Diubah)
                        </span>
                      </label>
                      <input
                        type="date"
                        value={journalDate}
                        onChange={(e) => setJournalDate(e.target.value)}
                        className="px-3.5 py-2.5 border border-slate-200 bg-white text-slate-800 font-extrabold rounded-xl text-xs focus:outline-none focus:border-emerald-600 shadow-2xs cursor-pointer"
                      />
                    </div>

                    {/* Grid Meta */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="flex flex-col gap-1.5">
                        <label className="text-xs font-black text-slate-650 flex items-center justify-between">
                          <span>Fase</span>
                          <span className="text-[9px] text-emerald-700 font-bold">Otomatis</span>
                        </label>
                        <select
                          value={journalFase}
                          onChange={(e) => setJournalFase(e.target.value)}
                          className="px-3 py-2 border border-slate-200 bg-white text-slate-800 font-extrabold rounded-xl text-xs focus:outline-none focus:border-emerald-600 shadow-2xs cursor-pointer"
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
                          <span className="text-[9px] text-emerald-700 font-bold">Otomatis</span>
                        </label>
                        <select
                          value={journalSemester}
                          onChange={(e) => setJournalSemester(e.target.value as "Ganjil" | "Genap")}
                          className="px-3 py-2 border border-slate-200 bg-white text-slate-800 font-extrabold rounded-xl text-xs focus:outline-none focus:border-emerald-600 shadow-2xs cursor-pointer"
                        >
                          <option value="1">Semester 1 (Ganjil)</option>
                          <option value="2">Semester 2 (Genap)</option>
                          <option value="Ganjil">Semester Ganjil</option>
                          <option value="Genap">Semester Genap</option>
                        </select>
                      </div>
                    </div>

                    {/* Meta Numbers */}
                    <div className="grid grid-cols-3 gap-2">
                      <div className="flex flex-col gap-1.5 col-span-1">
                        <label className="text-[10px] font-black text-slate-650 flex items-center justify-between">
                          <span>Pertemuan</span>
                          <span className="text-[9px] text-emerald-700 font-bold">Otomatis</span>
                        </label>
                        <input
                          type="text"
                          value={journalPertemuanKe}
                          onChange={(e) => setJournalPertemuanKe(e.target.value)}
                          placeholder="1"
                          className="px-2.5 py-2 border border-slate-200 bg-white text-slate-800 font-black rounded-xl text-xs text-center focus:outline-none focus:border-emerald-600 shadow-2xs"
                        />
                      </div>

                      <div className="flex flex-col gap-1.5 col-span-1">
                        <label className="text-[10px] font-black text-slate-650 flex items-center justify-between">
                          <span>Jam Ke</span>
                          <span className="text-[9px] text-emerald-700 font-bold">Otomatis</span>
                        </label>
                        <input
                          type="text"
                          value={journalJamKe}
                          onChange={(e) => setJournalJamKe(e.target.value)}
                          placeholder="Jam 1 - 2"
                          className="px-2.5 py-2 border border-slate-200 bg-white text-slate-800 font-black rounded-xl text-xs text-center focus:outline-none focus:border-emerald-600 shadow-2xs"
                        />
                      </div>

                      <div className="flex flex-col gap-1.5 col-span-1">
                        <label className="text-[10px] font-black text-slate-650 flex items-center justify-between">
                          <span>Alokasi</span>
                          <span className="text-[9px] text-emerald-700 font-bold">Otomatis</span>
                        </label>
                        <input
                          type="text"
                          value={journalAlokasiWaktu}
                          onChange={(e) => setJournalAlokasiWaktu(e.target.value)}
                          placeholder="2"
                          className="px-2.5 py-2 border border-slate-200 bg-white text-slate-800 font-black rounded-xl text-xs text-center focus:outline-none focus:border-emerald-600 shadow-2xs"
                        />
                      </div>
                    </div>

                    {/* Topic */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase flex items-center gap-1">
                        <span>Topik / Pokok Bahasan</span>
                        <span className="text-red-500 font-bold">*</span>
                      </label>
                      <input
                        type="text"
                        value={journalTopic}
                        onChange={(e) => setJournalTopic(e.target.value)}
                        placeholder="Materi utama atau pembahasan..."
                        className="px-3 py-2 border border-slate-200 focus:outline-none focus:border-slate-800 rounded-xl font-bold text-xs text-slate-800 bg-white"
                        required
                      />
                    </div>

                    {/* Tujuan Pembelajaran */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase">Tujuan Pembelajaran</label>
                      <textarea
                        value={journalTujuanPembelajaran}
                        onChange={(e) => setJournalTujuanPembelajaran(e.target.value)}
                        placeholder="Tuliskan tujuan pencapaian KBM hari ini..."
                        rows={2}
                        className="px-3 py-2 border border-slate-200 focus:outline-none focus:border-slate-800 rounded-xl font-semibold text-xs text-slate-805 resize-none font-sans bg-white"
                      />
                    </div>

                    {/* Pencapaian KKTP */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase">Pecapaian KKTP</label>
                      <select
                        value={journalPencapaianKktp}
                        onChange={(e) => setJournalPencapaianKktp(e.target.value)}
                        className="px-2 py-1.5 border border-slate-200 rounded-xl font-bold text-xs text-slate-800 bg-white cursor-pointer"
                      >
                        <option value="Tercapai">Tercapai</option>
                        <option value="Sebagian Tercapai">Sebagian Tercapai</option>
                        <option value="Belum Tercapai">Belum Tercapai</option>
                      </select>
                    </div>

                    {/* Catatan / Notes */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase">Catatan KBM Tambahan</label>
                      <textarea
                        value={journalNotes}
                        onChange={(e) => setJournalNotes(e.target.value)}
                        placeholder="Hambatan, tugas, atau rekap khusus..."
                        rows={2}
                        className="px-3 py-2 border border-slate-200 focus:outline-none focus:border-slate-800 rounded-xl font-semibold text-xs text-slate-805 resize-none font-sans bg-white"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={handleSaveHomeroomJournal}
                      disabled={savingJournal || journalStudents.length === 0}
                      className="w-full mt-1.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-100 disabled:text-slate-400 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer shadow-md shadow-emerald-50 border border-emerald-700 flex items-center justify-center gap-1.5"
                    >
                      {savingJournal ? (
                        <>
                          <Loader2 size={13} className="animate-spin" />
                          <span>Menyimpan Jurnal...</span>
                        </>
                      ) : (
                        <>
                          <Save size={13} />
                          <span>{editingJournalId ? "Update Jurnal & Absensi" : "Simpan Jurnal & Absensi"}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Right side: Student Roster with attendance choices */}
                <div className="lg:col-span-8 flex flex-col gap-4 text-left">
                  <div className="bg-white border border-slate-200 rounded-2xl shadow-3xs overflow-hidden h-fit flex flex-col">
                    <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between flex-wrap gap-4 select-none">
                      <div>
                        <h4 className="font-extrabold text-slate-900 text-xs flex items-center gap-1.5">
                          <Users size={14} className="text-emerald-500" />
                          Roster Absensi Presensi Siswa
                        </h4>
                        <p className="text-[10px] text-slate-400 font-semibold mt-0.5">
                          Tentukan status kehadiran untuk {journalStudents.length} siswa kelas {journalClassName}.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const initialMap: Record<string, { status: 'Hadir' | 'Terlambat' | 'Sakit' | 'Izin' | 'Alpa'; notes: string }> = {};
                          journalStudents.forEach(st => {
                            initialMap[st.id] = { status: 'Hadir', notes: '' };
                          });
                          setJournalAttendanceMap(initialMap);
                        }}
                        className="px-2.5 py-1 bg-emerald-50 border border-emerald-100 hover:bg-emerald-100 text-emerald-800 font-bold text-[9px] uppercase tracking-wider rounded-lg transition-all cursor-pointer flex items-center gap-1"
                      >
                        <Check size={11} strokeWidth={3} />
                        Hadir Semua
                      </button>
                    </div>

                    {/* Simple search bar */}
                    <div className="p-3 border-b border-slate-100 bg-white">
                      <div className="relative">
                        <input
                          type="text"
                          placeholder="Cari nama siswa..."
                          value={journalSearchQuery}
                          onChange={(e) => setJournalSearchQuery(e.target.value)}
                          className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-xl focus:outline-none focus:border-slate-800 text-[11px] font-semibold text-slate-805"
                        />
                        <div className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400">
                          <Search size={11} />
                        </div>
                      </div>
                    </div>

                    {/* List */}
                    <div className="max-h-[350px] overflow-y-auto divide-y divide-slate-100 bg-white">
                      {journalStudents
                        .filter(s => s.name?.toLowerCase().includes(journalSearchQuery.toLowerCase()) || s.nis?.toLowerCase().includes(journalSearchQuery.toLowerCase()))
                        .map((student, idx) => {
                          const record = journalAttendanceMap[student.id] || { status: 'Hadir', notes: '' };
                          
                          const changeStatus = (newStatus: 'Hadir' | 'Terlambat' | 'Sakit' | 'Izin' | 'Alpa') => {
                            setJournalAttendanceMap(prev => ({
                              ...prev,
                              [student.id]: {
                                ...record,
                                status: newStatus
                              }
                            }));
                          };

                          const changeNote = (newNote: string) => {
                            setJournalAttendanceMap(prev => ({
                              ...prev,
                              [student.id]: {
                                ...record,
                                notes: newNote
                              }
                            }));
                          };

                          return (
                            <div key={student.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/40 transition-colors">
                              <div className="flex items-start gap-2.5 min-w-0 md:w-1/3">
                                <span className="font-bold text-slate-300 text-[10px] w-4 mt-0.5 shrink-0">{idx + 1}</span>
                                <div className="min-w-0">
                                  <p className="font-extrabold text-slate-900 text-xs truncate leading-tight">{student.name}</p>
                                  <p className="text-[9.5px] text-slate-400 font-mono font-bold mt-0.5">NIS: {student.nis}</p>
                                </div>
                              </div>

                              {/* Toggle items */}
                              <div className="flex items-center gap-1 bg-slate-50 border border-slate-150 p-1 rounded-xl w-fit shrink-0">
                                {(['Hadir', 'Terlambat', 'Sakit', 'Izin', 'Alpa'] as const).map(st => {
                                  let bgClass = 'hover:bg-white text-slate-600';
                                  if (record.status === st) {
                                    if (st === 'Hadir') bgClass = 'bg-emerald-600 text-white shadow-xs';
                                    else if (st === 'Terlambat') bgClass = 'bg-amber-500 text-white shadow-xs';
                                    else if (st === 'Sakit') bgClass = 'bg-sky-500 text-white shadow-xs';
                                    else if (st === 'Izin') bgClass = 'bg-indigo-600 text-white shadow-xs';
                                    else if (st === 'Alpa') bgClass = 'bg-rose-500 text-white shadow-xs';
                                  }
                                  return (
                                    <button
                                      key={st}
                                      type="button"
                                      onClick={() => changeStatus(st)}
                                      className={`px-1.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all cursor-pointer ${bgClass}`}
                                    >
                                      {st}
                                    </button>
                                  );
                                })}
                              </div>

                              {/* Notes Input */}
                              <div className="md:w-1/3 min-w-0">
                                <input
                                  type="text"
                                  value={record.notes}
                                  onChange={(e) => changeNote(e.target.value)}
                                  placeholder={
                                    record.status === 'Sakit' ? 'Sakit apa (demam dll)...' :
                                    record.status === 'Izin' ? 'Keterangan izin...' :
                                    record.status === 'Terlambat' ? 'Alasan terlambat...' :
                                    'Catatan opsional...'
                                  }
                                  className="w-full px-2.5 py-1 border border-slate-200 focus:outline-none focus:border-slate-800 rounded-lg text-[10px] text-slate-800 bg-white"
                                />
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                </div>

              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL IMPORT EXCEL PENILAIAN WALI KELAS */}
      <AnimatePresence>
        {showExcelModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-md no-print p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl overflow-hidden shadow-2xl border border-slate-200 flex flex-col max-w-4xl w-full text-left relative"
            >
              {/* Modal Header */}
              <div className="px-6 py-4 bg-emerald-700 text-white flex justify-between items-center select-none">
                <div>
                  <h4 className="font-extrabold text-sm uppercase text-white tracking-wider flex items-center gap-2">
                    <FileSpreadsheet size={18} />
                    Import Nilai Penilaian Merdeka & Kokurikuler dari MS Excel
                  </h4>
                  <p className="text-[11px] text-emerald-100 mt-0.5">
                    Kelas {selectedGradingClass || currentTeacher.className} &bull; Mapel {selectedSubjectForGrading} &bull; Pemetaan otomatis berdasar NIS atau Nama Siswa.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowExcelModal(false)}
                  className="p-1.5 hover:bg-emerald-800 rounded-lg text-emerald-100 hover:text-white transition-all cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Modal Content */}
              <div className="p-6 overflow-y-auto max-h-[75vh] flex flex-col gap-4">
                {/* Instructions */}
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 text-[11px] leading-relaxed text-emerald-900 flex flex-col gap-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-200/60 pb-2">
                    <div>
                      <span className="font-black text-xs block text-emerald-950">Panduan Penggunaan Template Excel Wali Kelas:</span>
                      <p className="text-[10px] text-emerald-700 mt-0.5">
                        Mendukung file Excel langsung (.xlsx, .xls) atau Salin-Tempel (Copy-Paste) tabel data.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadHomeroomExcelTemplate}
                      className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs rounded-xl shadow-xs transition-colors flex items-center gap-1.5 shrink-0 self-start sm:self-auto cursor-pointer"
                    >
                      <Download size={13} />
                      <span>Unduh Template Excel (.xlsx)</span>
                    </button>
                  </div>

                  <ol className="list-decimal pl-4 flex flex-col gap-1 text-[10.5px]">
                    <li>Unduh <strong>Template Excel</strong> di atas yang telah terisi otomatis dengan seluruh nama & NIS siswa di kelas.</li>
                    <li>
                      Urutan kolom template standar:
                      <div className="py-1.5 px-2.5 border border-emerald-200 bg-emerald-100/60 rounded-lg font-mono text-[9px] mt-1 text-slate-800 overflow-x-auto whitespace-nowrap">
                        No | NIS | Nama Siswa | TP1_Tugas | TP1_UH | TP2_Tugas | TP2_UH | TP3_Tugas | TP3_UH | TP4_Tugas | TP4_UH | Kokurikuler | PTS | PAS
                      </div>
                    </li>
                    <li>Isi nilai-nilai pada file Excel, lalu <strong>unggah berkas Excel (.xlsx / .xls)</strong> di bawah atau cukup <strong>blok & salin tabel nilai lalu tempel (Ctrl+V)</strong> ke kotak teks.</li>
                    <li>Sistem otomatis mendeteksi baris siswa dan mencocokkan data secara cerdas berdasar NIS atau Nama Siswa.</li>
                    <li><strong>Mode Aman (Anti-Timpa):</strong> Kolom yang dikosongkan pada file import <strong>tidak akan menghapus</strong> nilai yang sudah terinput sebelumnya (hanya kolom yang terisi angka yang diperbarui).</li>
                  </ol>
                </div>

                {/* Upload file or Paste Area */}
                <div className="grid grid-cols-1 gap-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">
                      Unggah File Excel (.xlsx / .xls) atau Tempel Teks
                    </span>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 rounded-xl text-xs font-bold cursor-pointer transition-colors">
                      <Upload size={14} className="text-indigo-600" />
                      <span>{isProcessingExcelFile ? "Membaca Berkas..." : "Pilih File Excel (.xlsx / .xls / .csv)"}</span>
                      <input
                        type="file"
                        accept=".xlsx,.xls,.csv,.tsv,.txt"
                        className="hidden"
                        onChange={handleHomeroomExcelFileUpload}
                        disabled={isProcessingExcelFile}
                      />
                    </label>
                  </div>

                  <textarea
                    rows={6}
                    value={excelPasteContent}
                    onChange={(e) => setExcelPasteContent(e.target.value)}
                    placeholder="Contoh salin-tempel dari spreadsheet:&#10;No&#9;NIS&#9;Nama Siswa&#9;TP1_Tugas&#9;TP1_UH&#9;TP2_Tugas&#9;TP2_UH&#9;TP3_Tugas&#9;TP3_UH&#9;TP4_Tugas&#9;TP4_UH&#9;Kokurikuler&#9;PTS&#9;PAS&#10;1&#9;24001&#9;Achmad Fauzi&#9;85&#9;88&#9;90&#9;85&#9;88&#9;92&#9;80&#9;85&#9;90&#9;86&#9;88"
                    className="w-full border border-slate-200 focus:border-emerald-600 focus:outline-none rounded-2xl p-3 font-mono text-xs bg-slate-50/50 leading-relaxed"
                  />
                </div>

                {excelParseError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-xs font-semibold flex items-center gap-2">
                    <AlertCircle size={15} className="text-rose-600 shrink-0" />
                    <span>{excelParseError}</span>
                  </div>
                )}

                {/* Parse Action Button */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleParseHomeroomPastedExcel}
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs tracking-wider rounded-xl transition-all cursor-pointer flex items-center gap-1.5"
                  >
                    <Check size={14} />
                    <span>PROSES & TINJAU DATA EXCEL</span>
                  </button>
                  {excelPasteContent && (
                    <button
                      type="button"
                      onClick={() => {
                        setExcelPasteContent('');
                        setExcelParseError(null);
                        setExcelParsedPreview([]);
                      }}
                      className="px-3 py-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl text-xs font-bold transition-all"
                    >
                      Bersihkan Kotak
                    </button>
                  )}
                </div>

                {/* Matches Preview Table */}
                {excelParsedPreview.length > 0 && (
                  <div className="border border-slate-200 rounded-2xl overflow-hidden mt-1 shadow-sm">
                    <div className="bg-slate-100 px-4 py-2.5 border-b border-slate-200 flex justify-between items-center">
                      <span className="text-[10px] font-black uppercase text-slate-700 tracking-wider">
                        Hasil Pemetaan Siswa ({excelParsedPreview.filter(p => p.matched).length} dari {excelParsedPreview.length} Baris Cocok)
                      </span>
                      <span className="text-[10.5px] font-bold text-slate-500">
                        {excelParsedPreview.filter(p => p.matched).length === gradingStudents.length 
                          ? '✅ Seluruh siswa kelas cocok' 
                          : `${excelParsedPreview.filter(p => p.matched).length} siswa teridentifikasi`}
                      </span>
                    </div>
                    <div className="max-h-[240px] overflow-y-auto">
                      <table className="w-full text-[11px] border-collapse text-left">
                        <thead className="bg-slate-50 text-slate-600 sticky top-0 font-bold border-b border-slate-200 text-[10px]">
                          <tr>
                            <th className="py-2 px-3">NIS</th>
                            <th className="py-2 px-3">Nama Siswa</th>
                            <th className="py-2 px-2 text-center">TP 1</th>
                            <th className="py-2 px-2 text-center">TP 2</th>
                            <th className="py-2 px-2 text-center">TP 3</th>
                            <th className="py-2 px-2 text-center">TP 4</th>
                            <th className="py-2 px-2 text-center text-purple-700 font-extrabold">Kokurikuler</th>
                            <th className="py-2 px-2 text-center">PTS</th>
                            <th className="py-2 px-2 text-center">PAS</th>
                            <th className="py-2 px-3 text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {excelParsedPreview.map((item, idx) => (
                            <tr key={idx} className={`transition-colors ${item.matched ? 'bg-emerald-50/30 hover:bg-emerald-50/60' : 'bg-rose-50/40 hover:bg-rose-50/70'}`}>
                              <td className="py-1.5 px-3 font-mono font-medium">{item.nis || "-"}</td>
                              <td className="py-1.5 px-3 font-bold text-slate-900">
                                <div>{item.studentName}</div>
                                {item.inputName && item.inputName !== item.studentName && (
                                  <div className="text-[9.5px] text-slate-400 font-normal">Input: {item.inputName}</div>
                                )}
                              </td>
                              <td className="py-1.5 px-2 text-center font-mono">
                                {item.tp1Tugas1 || item.tp1Uh ? `${item.tp1Tugas1 || '-'}/${item.tp1Uh || '-'}` : '-'}
                              </td>
                              <td className="py-1.5 px-2 text-center font-mono">
                                {item.tp2Tugas1 || item.tp2Uh ? `${item.tp2Tugas1 || '-'}/${item.tp2Uh || '-'}` : '-'}
                              </td>
                              <td className="py-1.5 px-2 text-center font-mono">
                                {item.tp3Tugas1 || item.tp3Uh ? `${item.tp3Tugas1 || '-'}/${item.tp3Uh || '-'}` : '-'}
                              </td>
                              <td className="py-1.5 px-2 text-center font-mono">
                                {item.tp4Tugas1 || item.tp4Uh ? `${item.tp4Tugas1 || '-'}/${item.tp4Uh || '-'}` : '-'}
                              </td>
                              <td className="py-1.5 px-2 text-center font-bold text-purple-800">
                                {item.kokurikuler || '-'}
                              </td>
                              <td className="py-1.5 px-2 text-center font-mono">{item.pts || '-'}</td>
                              <td className="py-1.5 px-2 text-center font-mono">{item.pas || '-'}</td>
                              <td className="py-1.5 px-3 text-right">
                                {item.matched ? (
                                  <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 font-black text-[9px] rounded-md uppercase">
                                    Cocok
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 bg-rose-100 text-rose-800 font-black text-[9px] rounded-md uppercase">
                                    Tidak Ditemukan
                                  </span>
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
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-between items-center">
                <div className="text-[11px] text-slate-500 font-medium">
                  {excelParsedPreview.filter(p => p.matched).length > 0 && (
                    <span>Siap menerapkan nilai untuk <strong>{excelParsedPreview.filter(p => p.matched).length} siswa</strong> terverifikasi.</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowExcelModal(false)}
                    className="px-4 py-2 border border-slate-200 text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl font-bold text-xs cursor-pointer transition-all"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={isApplyingExcelImport || excelParsedPreview.filter(p => p.matched).length === 0}
                    onClick={applyHomeroomExcelImportToState}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-xs tracking-wider rounded-xl cursor-pointer transition-all flex items-center gap-1.5 shadow-md shadow-emerald-600/20"
                  >
                    {isApplyingExcelImport ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                    <span>{isApplyingExcelImport ? 'MENYIMPAN IMPORT...' : 'TERAPKAN & SIMPAN NILAI'}</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <SavingsPassbookModal
        isOpen={!!passbookStudent}
        onClose={() => setPassbookStudent(null)}
        student={passbookStudent}
        transactions={transactions}
        schoolIdentity={schoolIdentity}
      />

      <StudentFinancialRecapModal
        isOpen={!!recapModalStudent}
        onClose={() => setRecapModalStudent(null)}
        student={recapModalStudent}
        bills={bills}
        miscBills={miscBills}
        transactions={transactions}
        schoolIdentity={schoolIdentity}
        homeroomTeacherName={currentTeacher.name}
        className={currentTeacher.className}
      />
    </div>
  );
}
