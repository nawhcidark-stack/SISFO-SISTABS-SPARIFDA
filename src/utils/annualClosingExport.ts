import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable, { RowInput } from 'jspdf-autotable';
import {
  TreasurerTransaction,
  TeacherSalary,
  SchoolIdentity
} from '../types';

export type ClosingPeriodMode = 'calendar_year' | 'academic_year' | 'custom';

export interface MonthlyCashflowRow {
  monthKey: string; // YYYY-MM
  label: string; // e.g. "Januari 2026"
  shortLabel: string; // e.g. "Jan 2026"
  txCount: number;
  incoming: number;
  outgoing: number;
  net: number;
  cashIncoming: number;
  cashOutgoing: number;
  bankIncoming: number;
  bankOutgoing: number;
  closingBalance: number;
}

export interface CategorySummaryRow {
  category: string;
  kodeRekening: string;
  txCount: number;
  incoming: number;
  outgoing: number;
  net: number;
  shareOfIncomePct: number;
  shareOfExpensePct: number;
}

export interface AnnualClosingReportData {
  periodMode: ClosingPeriodMode;
  periodLabel: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  totalTransactions: number;
  openingBalance: number;
  openingCashBalance: number;
  openingBankBalance: number;
  totalIncoming: number;
  totalOutgoing: number;
  surplusDeficit: number;
  closingBalance: number;
  cashIncoming: number;
  cashOutgoing: number;
  closingCashBalance: number;
  bankIncoming: number;
  bankOutgoing: number;
  closingBankBalance: number;
  sourceBreakdown: {
    sppIncoming: number;
    sppTxCount: number;
    savingsDeposit: number;
    savingsWithdrawal: number;
    savingsNet: number;
    savingsTxCount: number;
    customIncoming: number;
    customOutgoing: number;
    customNet: number;
    customTxCount: number;
  };
  salarySummary: {
    totalRecords: number;
    paidCount: number;
    unpaidCount: number;
    paidAmount: number;
    unpaidAmount: number;
  };
  monthlyRows: MonthlyCashflowRow[];
  categoryRows: CategorySummaryRow[];
  topIncomeCategories: CategorySummaryRow[];
  topExpenseCategories: CategorySummaryRow[];
}

export interface AnnualClosingExportOptions {
  schoolIdentity?: SchoolIdentity;
  treasurerName?: string;
  treasurerTitle?: string;
  principalName?: string;
  foundationName?: string;
  closingPlace?: string;
  closingDateStr?: string;
  closingNotes?: string;
  fileName?: string;
}

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember'
];

const MONTH_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agt',
  'Sep',
  'Okt',
  'Nov',
  'Des'
];

export function isCashTreasurerTx(t: TreasurerTransaction): boolean {
  if (t.source === 'spp') {
    const pm = (t.createdBy || '').toLowerCase();
    return (
      pm.includes('manual') ||
      pm.includes('teller') ||
      pm.includes('cash') ||
      pm.includes('tunai') ||
      pm === ''
    );
  }
  if (t.source === 'savings') {
    const pm = (t.createdBy || '').toLowerCase();
    return (
      pm.includes('teller') ||
      pm.includes('penyamaan saldo') ||
      pm.includes('manual') ||
      pm.includes('tunai') ||
      pm === ''
    );
  }
  if (t.source === 'custom') {
    if (t.paymentMethod === 'bank') return false;
    if (t.paymentMethod === 'kas') return true;
    const desc = (t.description || '').toLowerCase();
    const fund = (t.fundingSource || '').toLowerCase();
    if (
      desc.includes('transfer') ||
      desc.includes('bank') ||
      desc.includes('midtrans') ||
      desc.includes('online') ||
      fund.includes('bank') ||
      fund.includes('transfer') ||
      fund.includes('midtrans')
    ) {
      return false;
    }
    return true;
  }
  const creator = (t.createdBy || '').toLowerCase();
  return (
    creator.includes('manual') ||
    creator.includes('teller') ||
    creator.includes('cash') ||
    creator.includes('tunai') ||
    creator === ''
  );
}

export function resolveKodeRekening(tx: TreasurerTransaction): string {
  if (tx.kodeRekening) return tx.kodeRekening;
  if (tx.source === 'spp') return '4.1.01.01';
  if (tx.source === 'savings') return '2.1.01.01';
  const cat = (tx.category || '').toLowerCase();
  if (tx.type === 'incoming') {
    if (cat.includes('bos')) return '4.2.01.01';
    if (cat.includes('hibah') || cat.includes('sumbangan') || cat.includes('donatur')) return '4.3.01.01';
    if (cat.includes('koperasi')) return '4.1.02.01';
    return '4.1.01.99';
  }
  if (cat.includes('gaji') || cat.includes('honor') || cat.includes('tunjangan')) return '5.1.01.01';
  if (cat.includes('operasional') || cat.includes('belanja')) return '5.2.01.01';
  if (cat.includes('pembangunan') || cat.includes('gedung')) return '5.3.01.01';
  if (cat.includes('koperasi')) return '5.2.02.01';
  return '5.1.01.99';
}

function normalizeDateYmd(dateStr?: string): string {
  if (!dateStr) return '';
  const trimmed = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.substring(0, 10);
  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  return '';
}

function enumerateMonthKeys(startDate: string, endDate: string): string[] {
  const sParts = startDate.split('-').map(Number);
  const eParts = endDate.split('-').map(Number);
  if (sParts.length < 2 || eParts.length < 2) return [];
  let y = sParts[0];
  let m = sParts[1];
  const endY = eParts[0];
  const endM = eParts[1];
  const keys: string[] = [];
  let guard = 0;
  while ((y < endY || (y === endY && m <= endM)) && guard < 36) {
    keys.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
    guard++;
  }
  return keys;
}

export function formatRp(num: number): string {
  const val = Math.round(Number(num) || 0);
  const abs = Math.abs(val).toLocaleString('id-ID');
  return val < 0 ? `-Rp ${abs}` : `Rp ${abs}`;
}

export function formatDateLongId(dateStr?: string): string {
  if (!dateStr) {
    return new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  }
  const ymd = normalizeDateYmd(dateStr);
  if (!ymd) return dateStr;
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return `${d} ${MONTH_NAMES_ID[m - 1] || ''} ${y}`;
}

export function buildAnnualClosingReport(params: {
  transactions: TreasurerTransaction[];
  salaries?: TeacherSalary[];
  periodMode: ClosingPeriodMode;
  calendarYear: number;
  academicYear: string; // e.g. "2026/2027"
  customStartDate?: string;
  customEndDate?: string;
}): AnnualClosingReportData {
  const {
    transactions,
    salaries = [],
    periodMode,
    calendarYear,
    academicYear,
    customStartDate,
    customEndDate
  } = params;

  let startDate = `${calendarYear}-01-01`;
  let endDate = `${calendarYear}-12-31`;
  let periodLabel = `Tahun Buku ${calendarYear} (Januari – Desember ${calendarYear})`;

  if (periodMode === 'academic_year') {
    const m = String(academicYear || '').match(/(\d{4})\s*\/\s*(\d{4})/);
    const startY = m ? Number(m[1]) : calendarYear;
    const endY = m ? Number(m[2]) : startY + 1;
    startDate = `${startY}-07-01`;
    endDate = `${endY}-06-30`;
    periodLabel = `Tahun Pelajaran ${startY}/${endY} (Juli ${startY} – Juni ${endY})`;
  } else if (periodMode === 'custom') {
    startDate = normalizeDateYmd(customStartDate) || `${calendarYear}-01-01`;
    endDate = normalizeDateYmd(customEndDate) || `${calendarYear}-12-31`;
    if (startDate > endDate) {
      const tmp = startDate;
      startDate = endDate;
      endDate = tmp;
    }
    periodLabel = `Periode ${formatDateLongId(startDate)} s.d. ${formatDateLongId(endDate)}`;
  }

  let openingCashBalance = 0;
  let openingBankBalance = 0;

  let totalIncoming = 0;
  let totalOutgoing = 0;
  let cashIncoming = 0;
  let cashOutgoing = 0;
  let bankIncoming = 0;
  let bankOutgoing = 0;

  let sppIncoming = 0;
  let sppTxCount = 0;
  let savingsDeposit = 0;
  let savingsWithdrawal = 0;
  let savingsTxCount = 0;
  let customIncoming = 0;
  let customOutgoing = 0;
  let customTxCount = 0;
  let totalTransactions = 0;

  const monthKeys = enumerateMonthKeys(startDate, endDate);
  const monthMap = new Map<string, MonthlyCashflowRow>();
  monthKeys.forEach(mk => {
    const [yStr, mStr] = mk.split('-');
    const mIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
    monthMap.set(mk, {
      monthKey: mk,
      label: `${MONTH_NAMES_ID[mIdx]} ${yStr}`,
      shortLabel: `${MONTH_SHORT_ID[mIdx]} ${yStr}`,
      txCount: 0,
      incoming: 0,
      outgoing: 0,
      net: 0,
      cashIncoming: 0,
      cashOutgoing: 0,
      bankIncoming: 0,
      bankOutgoing: 0,
      closingBalance: 0
    });
  });

  const catMap = new Map<
    string,
    { category: string; kodeRekening: string; txCount: number; incoming: number; outgoing: number }
  >();

  transactions.forEach(tx => {
    const ymd = normalizeDateYmd(tx.date);
    if (!ymd) return;
    const amt = Number(tx.amount) || 0;
    if (amt === 0) return;
    const isCash = isCashTreasurerTx(tx);
    const signed = tx.type === 'incoming' ? amt : -amt;

    // Transactions before startDate build the exact Opening Balance (Saldo Awal)
    if (ymd < startDate) {
      if (isCash) openingCashBalance += signed;
      else openingBankBalance += signed;
      return;
    }

    // Ignore transactions after endDate
    if (ymd > endDate) return;

    totalTransactions++;
    if (tx.type === 'incoming') {
      totalIncoming += amt;
      if (isCash) cashIncoming += amt;
      else bankIncoming += amt;
    } else {
      totalOutgoing += amt;
      if (isCash) cashOutgoing += amt;
      else bankOutgoing += amt;
    }

    // Source breakdown
    if (tx.source === 'spp') {
      sppTxCount++;
      if (tx.type === 'incoming') sppIncoming += amt;
    } else if (tx.source === 'savings') {
      savingsTxCount++;
      if (tx.type === 'incoming') savingsDeposit += amt;
      else savingsWithdrawal += amt;
    } else {
      customTxCount++;
      if (tx.type === 'incoming') customIncoming += amt;
      else customOutgoing += amt;
    }

    // Monthly bucket
    const mk = ymd.substring(0, 7);
    let mRec = monthMap.get(mk);
    if (!mRec) {
      const [yStr, mStr] = mk.split('-');
      const mIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
      mRec = {
        monthKey: mk,
        label: `${MONTH_NAMES_ID[mIdx]} ${yStr}`,
        shortLabel: `${MONTH_SHORT_ID[mIdx]} ${yStr}`,
        txCount: 0,
        incoming: 0,
        outgoing: 0,
        net: 0,
        cashIncoming: 0,
        cashOutgoing: 0,
        bankIncoming: 0,
        bankOutgoing: 0,
        closingBalance: 0
      };
      monthMap.set(mk, mRec);
    }
    mRec.txCount++;
    if (tx.type === 'incoming') {
      mRec.incoming += amt;
      if (isCash) mRec.cashIncoming += amt;
      else mRec.bankIncoming += amt;
    } else {
      mRec.outgoing += amt;
      if (isCash) mRec.cashOutgoing += amt;
      else mRec.bankOutgoing += amt;
    }

    // Category / POS bucket
    const catName = (tx.category || (tx.source === 'spp' ? 'SPP' : tx.source === 'savings' ? 'Tabungan' : 'Operasional Lainnya')).trim();
    let cRec = catMap.get(catName);
    if (!cRec) {
      cRec = {
        category: catName,
        kodeRekening: resolveKodeRekening(tx),
        txCount: 0,
        incoming: 0,
        outgoing: 0
      };
      catMap.set(catName, cRec);
    }
    cRec.txCount++;
    if (tx.type === 'incoming') cRec.incoming += amt;
    else cRec.outgoing += amt;
  });

  const openingBalance = openingCashBalance + openingBankBalance;
  const surplusDeficit = totalIncoming - totalOutgoing;
  const closingCashBalance = openingCashBalance + cashIncoming - cashOutgoing;
  const closingBankBalance = openingBankBalance + bankIncoming - bankOutgoing;
  const closingBalance = closingCashBalance + closingBankBalance;

  // Compute running balance across chronological months
  const monthlyRows = Array.from(monthMap.values()).sort((a, b) =>
    a.monthKey.localeCompare(b.monthKey)
  );
  let running = openingBalance;
  monthlyRows.forEach(row => {
    row.net = row.incoming - row.outgoing;
    running += row.net;
    row.closingBalance = running;
  });

  // Build category rows with proportions
  const categoryRows: CategorySummaryRow[] = Array.from(catMap.values())
    .map(c => ({
      ...c,
      net: c.incoming - c.outgoing,
      shareOfIncomePct:
        totalIncoming > 0 ? Number(((c.incoming / totalIncoming) * 100).toFixed(1)) : 0,
      shareOfExpensePct:
        totalOutgoing > 0 ? Number(((c.outgoing / totalOutgoing) * 100).toFixed(1)) : 0
    }))
    .sort((a, b) => b.incoming + b.outgoing - (a.incoming + a.outgoing));

  const topIncomeCategories = categoryRows
    .filter(c => c.incoming > 0)
    .sort((a, b) => b.incoming - a.incoming);
  const topExpenseCategories = categoryRows
    .filter(c => c.outgoing > 0)
    .sort((a, b) => b.outgoing - a.outgoing);

  // Salary summary within period YYYY-MM range
  const startYm = startDate.substring(0, 7);
  const endYm = endDate.substring(0, 7);
  let paidCount = 0;
  let unpaidCount = 0;
  let paidAmount = 0;
  let unpaidAmount = 0;

  salaries.forEach(s => {
    const ym = String(s.month || '').substring(0, 7);
    if (!ym || ym < startYm || ym > endYm) return;
    if (s.status === 'paid') {
      paidCount++;
      paidAmount += Number(s.totalAmount) || 0;
    } else {
      unpaidCount++;
      unpaidAmount += Number(s.totalAmount) || 0;
    }
  });

  return {
    periodMode,
    periodLabel,
    startDate,
    endDate,
    totalTransactions,
    openingBalance,
    openingCashBalance,
    openingBankBalance,
    totalIncoming,
    totalOutgoing,
    surplusDeficit,
    closingBalance,
    cashIncoming,
    cashOutgoing,
    closingCashBalance,
    bankIncoming,
    bankOutgoing,
    closingBankBalance,
    sourceBreakdown: {
      sppIncoming,
      sppTxCount,
      savingsDeposit,
      savingsWithdrawal,
      savingsNet: savingsDeposit - savingsWithdrawal,
      savingsTxCount,
      customIncoming,
      customOutgoing,
      customNet: customIncoming - customOutgoing,
      customTxCount
    },
    salarySummary: {
      totalRecords: paidCount + unpaidCount,
      paidCount,
      unpaidCount,
      paidAmount,
      unpaidAmount
    },
    monthlyRows,
    categoryRows,
    topIncomeCategories,
    topExpenseCategories
  };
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
 * Export Ringkasan Laporan Keuangan Tutup Buku Tahunan ke Excel (.xlsx) rapi multi-sheet:
 * Sheet 1: Ringkasan Tutup Buku (Kop, Rekonsiliasi Kas & Bank, Sumber Dana, Pengesahan)
 * Sheet 2: Rekap Bulanan (Arus kas 12 bulan & Saldo Berjalan)
 * Sheet 3: Rekap POS & Kategori (Penerimaan, Pengeluaran, Netto, Proporsi %)
 * Sheet 4: Kas Tunai vs Bank (Rekonsiliasi Buku Pembantu Kas & Bank bulanan)
 */
export async function exportAnnualClosingToExcel(
  report: AnnualClosingReportData,
  options: AnnualClosingExportOptions = {}
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const schoolName = (options.schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN").toUpperCase();
  const schoolAddress = options.schoolIdentity?.address || 'Pandaan, Pasuruan';
  const principalName = options.principalName || options.schoolIdentity?.principal || 'Kepala Sekolah';
  const treasurerName = options.treasurerName || options.schoolIdentity?.treasurer || 'Bendahara Sekolah';
  const treasurerTitle = options.treasurerTitle || 'Bendahara Sekolah';
  const closingPlace = options.closingPlace || 'Pandaan';
  const closingDate = options.closingDateStr || formatDateLongId();

  wb.creator = schoolName;
  wb.created = new Date();

  const rpFmt = '"Rp "#,##0;-"Rp "#,##0;"-"';
  const pctFmt = '0.0"%"';
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF94A3B8' } },
    left: { style: 'thin', color: { argb: 'FF94A3B8' } },
    bottom: { style: 'thin', color: { argb: 'FF94A3B8' } },
    right: { style: 'thin', color: { argb: 'FF94A3B8' } }
  };
  const darkBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF1E293B' } },
    left: { style: 'thin', color: { argb: 'FF1E293B' } },
    bottom: { style: 'thin', color: { argb: 'FF1E293B' } },
    right: { style: 'thin', color: { argb: 'FF1E293B' } }
  };

  const writeSheetKop = (ws: ExcelJS.Worksheet, title: string, maxCol: number) => {
    ws.mergeCells(1, 1, 1, maxCol);
    ws.getCell(1, 1).value = title;
    ws.getCell(1, 1).font = { name: 'Calibri', size: 13.5, bold: true, color: { argb: 'FF0F172A' } };
    ws.getCell(1, 1).alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 24;

    ws.mergeCells(2, 1, 2, maxCol);
    ws.getCell(2, 1).value = schoolName;
    ws.getCell(2, 1).font = { name: 'Calibri', size: 11.5, bold: true, color: { argb: 'FF1E3A8A' } };
    ws.getCell(2, 1).alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(2).height = 20;

    ws.mergeCells(3, 1, 3, maxCol);
    ws.getCell(3, 1).value = `${schoolAddress}  •  ${report.periodLabel}`;
    ws.getCell(3, 1).font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FF475569' } };
    ws.getCell(3, 1).alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(3).height = 17;
  };

  const styleHeaderRow = (ws: ExcelJS.Worksheet, rowIdx: number, labels: string[], bg = 'FF1E293B') => {
    const r = ws.getRow(rowIdx);
    r.height = 24;
    labels.forEach((lbl, i) => {
      const c = r.getCell(i + 1);
      c.value = lbl;
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      c.border = darkBorder;
    });
  };

  // ================= SHEET 1: RINGKASAN TUTUP BUKU =================
  const ws1 = wb.addWorksheet('Ringkasan Tutup Buku', {
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.45, right: 0.45, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 }
    }
  });
  writeSheetKop(ws1, 'LAPORAN RINGKASAN KEUANGAN TUTUP BUKU TAHUNAN', 5);

  // Section I: Ikhtisar Posisi Kas & Bank
  ws1.mergeCells('A5:E5');
  ws1.getCell('A5').value = 'I. IKHTISAR POSISI KAS & BANK (REKONSILIASI BUKU KAS UMUM)';
  ws1.getCell('A5').font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF1E3A8A' } };
  ws1.getRow(5).height = 20;

  styleHeaderRow(ws1, 6, ['NO', 'URAIAN POSISI KEUANGAN', 'KAS TUNAI', 'KAS BANK', 'TOTAL (BKU)']);

  const positionRows: Array<[number, string, number, number, number, string?, boolean?]> = [
    [1, `Saldo Awal Periode (sebelum ${formatDateLongId(report.startDate)})`, report.openingCashBalance, report.openingBankBalance, report.openingBalance, undefined, false],
    [2, 'Total Penerimaan / Pemasukan Tahun Berjalan (Debet)', report.cashIncoming, report.bankIncoming, report.totalIncoming, 'FFECFDF5', false],
    [3, 'Total Pengeluaran / Belanja Tahun Berjalan (Kredit)', report.cashOutgoing, report.bankOutgoing, report.totalOutgoing, 'FFFEF2F2', false],
    [4, 'Surplus / (Defisit) Tahun Berjalan', report.cashIncoming - report.cashOutgoing, report.bankIncoming - report.bankOutgoing, report.surplusDeficit, 'FFF8FAFC', true],
    [5, `SALDO AKHIR TUTUP BUKU (per ${formatDateLongId(report.endDate)})`, report.closingCashBalance, report.closingBankBalance, report.closingBalance, 'FFEFF6FF', true]
  ];

  positionRows.forEach((pr, idx) => {
    const r = ws1.getRow(7 + idx);
    r.height = 21;
    const [no, desc, kasVal, bankVal, totVal, bg, bold] = pr;
    [no, desc, kasVal, bankVal, totVal].forEach((val, ci) => {
      const c = r.getCell(ci + 1);
      c.value = val;
      c.font = {
        name: 'Calibri',
        size: bold ? 10.5 : 10,
        bold: Boolean(bold) || ci === 4,
        color: { argb: idx === 4 ? 'FF1E3A8A' : idx === 2 ? 'FFB91C1C' : idx === 1 ? 'FF047857' : 'FF0F172A' }
      };
      c.alignment = { horizontal: ci === 0 ? 'center' : ci === 1 ? 'left' : 'right', vertical: 'middle' };
      c.border = bold ? darkBorder : thinBorder;
      if (bg) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      if (ci >= 2) c.numFmt = rpFmt;
    });
  });

  // Section II: Ringkasan Sumber Dana
  const sec2Row = 14;
  ws1.mergeCells(sec2Row, 1, sec2Row, 5);
  ws1.getCell(sec2Row, 1).value = 'II. RINGKASAN ARUS KAS PER SUMBER DANA';
  ws1.getCell(sec2Row, 1).font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF1E3A8A' } };
  ws1.getRow(sec2Row).height = 20;

  styleHeaderRow(ws1, sec2Row + 1, ['SUMBER DANA', 'JML TRANSAKSI', 'PENERIMAAN (DEBET)', 'PENGELUARAN (KREDIT)', 'SALDO BERSIH'], 'FF0F766E');

  const srcRows: Array<[string, number, number, number, number]> = [
    ['Pembayaran SPP Siswa', report.sourceBreakdown.sppTxCount, report.sourceBreakdown.sppIncoming, 0, report.sourceBreakdown.sppIncoming],
    ['Tabungan Siswa (Setoran & Penarikan)', report.sourceBreakdown.savingsTxCount, report.sourceBreakdown.savingsDeposit, report.sourceBreakdown.savingsWithdrawal, report.sourceBreakdown.savingsNet],
    ['Operasional, POS Anggaran, Koperasi & Lainnya', report.sourceBreakdown.customTxCount, report.sourceBreakdown.customIncoming, report.sourceBreakdown.customOutgoing, report.sourceBreakdown.customNet]
  ];
  srcRows.forEach((sr, idx) => {
    const r = ws1.getRow(sec2Row + 2 + idx);
    r.height = 20;
    sr.forEach((v, ci) => {
      const c = r.getCell(ci + 1);
      c.value = v;
      c.font = { name: 'Calibri', size: 10, bold: ci === 0 || ci === 4 };
      c.alignment = { horizontal: ci === 0 ? 'left' : ci === 1 ? 'center' : 'right', vertical: 'middle' };
      c.border = thinBorder;
      if (idx % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      if (ci >= 2) c.numFmt = rpFmt;
    });
  });

  const srcTotRow = ws1.getRow(sec2Row + 5);
  srcTotRow.height = 22;
  ['TOTAL ARUS KAS TAHUN BERJALAN', report.totalTransactions, report.totalIncoming, report.totalOutgoing, report.surplusDeficit].forEach((v, ci) => {
    const c = srcTotRow.getCell(ci + 1);
    c.value = v;
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    c.alignment = { horizontal: ci === 0 ? 'left' : ci === 1 ? 'center' : 'right', vertical: 'middle' };
    c.border = darkBorder;
    if (ci >= 2) c.numFmt = rpFmt;
  });

  // Section III: Catatan & Berita Acara Tutup Buku
  let nextRow = sec2Row + 7;
  if (report.salarySummary.totalRecords > 0) {
    ws1.mergeCells(nextRow, 1, nextRow, 5);
    ws1.getCell(nextRow, 1).value = `III. REALISASI PENGGAJIAN GURU & PEGAWAI (Terbayar: ${report.salarySummary.paidCount} slip = ${formatRp(report.salarySummary.paidAmount)} | Belum Bayar: ${report.salarySummary.unpaidCount} slip = ${formatRp(report.salarySummary.unpaidAmount)})`;
    ws1.getCell(nextRow, 1).font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF334155' } };
    ws1.getRow(nextRow).height = 20;
    nextRow += 2;
  }

  ws1.mergeCells(nextRow, 1, nextRow + 1, 5);
  const noteText =
    options.closingNotes?.trim() ||
    `Pada hari ini, ${closingDate}, telah dilaksanakan pemeriksaan dan penutupan buku kas tahunan (${report.periodLabel}) dengan Saldo Akhir sebesar ${formatRp(report.closingBalance)} yang terdiri dari Kas Tunai ${formatRp(report.closingCashBalance)} dan Saldo Bank ${formatRp(report.closingBankBalance)}.`;
  ws1.getCell(nextRow, 1).value = `Catatan / Berita Acara Tutup Buku:\n${noteText}`;
  ws1.getCell(nextRow, 1).font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FF334155' } };
  ws1.getCell(nextRow, 1).alignment = { horizontal: 'left', vertical: 'top', wrapText: true };
  ws1.getRow(nextRow).height = 22;
  ws1.getRow(nextRow + 1).height = 22;

  // Signature block
  const sigRow = nextRow + 3;
  ws1.mergeCells(sigRow, 1, sigRow, 2);
  ws1.getCell(sigRow, 1).value = 'Mengetahui,';
  ws1.getCell(sigRow, 1).alignment = { horizontal: 'center' };
  ws1.getCell(sigRow, 1).font = { name: 'Calibri', size: 10 };

  ws1.mergeCells(sigRow, 4, sigRow, 5);
  ws1.getCell(sigRow, 4).value = `${closingPlace}, ${closingDate}`;
  ws1.getCell(sigRow, 4).alignment = { horizontal: 'center' };
  ws1.getCell(sigRow, 4).font = { name: 'Calibri', size: 10 };

  ws1.mergeCells(sigRow + 1, 1, sigRow + 1, 2);
  ws1.getCell(sigRow + 1, 1).value = 'Kepala Sekolah';
  ws1.getCell(sigRow + 1, 1).alignment = { horizontal: 'center' };
  ws1.getCell(sigRow + 1, 1).font = { name: 'Calibri', size: 10, bold: true };

  ws1.mergeCells(sigRow + 1, 4, sigRow + 1, 5);
  ws1.getCell(sigRow + 1, 4).value = treasurerTitle;
  ws1.getCell(sigRow + 1, 4).alignment = { horizontal: 'center' };
  ws1.getCell(sigRow + 1, 4).font = { name: 'Calibri', size: 10, bold: true };

  ws1.mergeCells(sigRow + 5, 1, sigRow + 5, 2);
  ws1.getCell(sigRow + 5, 1).value = principalName;
  ws1.getCell(sigRow + 5, 1).alignment = { horizontal: 'center' };
  ws1.getCell(sigRow + 5, 1).font = { name: 'Calibri', size: 10, bold: true, underline: true };

  ws1.mergeCells(sigRow + 5, 4, sigRow + 5, 5);
  ws1.getCell(sigRow + 5, 4).value = treasurerName;
  ws1.getCell(sigRow + 5, 4).alignment = { horizontal: 'center' };
  ws1.getCell(sigRow + 5, 4).font = { name: 'Calibri', size: 10, bold: true, underline: true };

  ws1.columns = [
    { width: 22 },
    { width: 34 },
    { width: 20 },
    { width: 20 },
    { width: 22 }
  ];

  // ================= SHEET 2: REKAP BULANAN =================
  const ws2 = wb.addWorksheet('Rekap Bulanan', {
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0
    }
  });
  writeSheetKop(ws2, 'REKAPITULASI ARUS KAS BULANAN (TUTUP BUKU TAHUNAN)', 7);
  styleHeaderRow(ws2, 5, ['NO', 'BULAN', 'JML TX', 'PENERIMAAN (DEBET)', 'PENGELUARAN (KREDIT)', 'SURPLUS / (DEFISIT)', 'SALDO BERJALAN']);

  // Opening balance row
  const obRow = ws2.getRow(6);
  obRow.height = 20;
  ['-', 'SALDO AWAL PERIODE', '-', 0, 0, 0, report.openingBalance].forEach((v, ci) => {
    const c = obRow.getCell(ci + 1);
    c.value = v;
    c.font = { name: 'Calibri', size: 10, bold: true, italic: true };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    c.alignment = { horizontal: ci <= 2 && ci !== 1 ? 'center' : ci === 1 ? 'left' : 'right', vertical: 'middle' };
    c.border = thinBorder;
    if (ci >= 3) c.numFmt = rpFmt;
  });

  report.monthlyRows.forEach((mr, idx) => {
    const r = ws2.getRow(7 + idx);
    r.height = 19;
    [idx + 1, mr.label, mr.txCount, mr.incoming, mr.outgoing, mr.net, mr.closingBalance].forEach((v, ci) => {
      const c = r.getCell(ci + 1);
      c.value = v;
      c.font = {
        name: 'Calibri',
        size: 10,
        bold: ci === 6,
        color: { argb: ci === 5 && mr.net < 0 ? 'FFB91C1C' : ci === 6 ? 'FF1E3A8A' : 'FF0F172A' }
      };
      c.alignment = { horizontal: ci === 0 || ci === 2 ? 'center' : ci === 1 ? 'left' : 'right', vertical: 'middle' };
      c.border = thinBorder;
      if (idx % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      if (ci >= 3) c.numFmt = rpFmt;
    });
  });

  const mTotRow = ws2.getRow(7 + report.monthlyRows.length);
  mTotRow.height = 23;
  ['', 'TOTAL / SALDO AKHIR TUTUP BUKU', report.totalTransactions, report.totalIncoming, report.totalOutgoing, report.surplusDeficit, report.closingBalance].forEach((v, ci) => {
    const c = mTotRow.getCell(ci + 1);
    c.value = v;
    c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF1E3A8A' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
    c.alignment = { horizontal: ci === 0 || ci === 2 ? 'center' : ci === 1 ? 'left' : 'right', vertical: 'middle' };
    c.border = darkBorder;
    if (ci >= 3) c.numFmt = rpFmt;
  });

  ws2.views = [{ state: 'frozen', ySplit: 5 }];
  ws2.columns = [
    { width: 6 },
    { width: 22 },
    { width: 10 },
    { width: 22 },
    { width: 22 },
    { width: 22 },
    { width: 24 }
  ];

  // ================= SHEET 3: REKAP POS & KATEGORI =================
  const ws3 = wb.addWorksheet('Rekap POS & Kategori', {
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0
    }
  });
  writeSheetKop(ws3, 'REKAPITULASI PENERIMAAN & PENGELUARAN PER POS ANGGARAN / KATEGORI', 8);
  styleHeaderRow(ws3, 5, ['NO', 'KODE REK', 'POS ANGGARAN / KATEGORI', 'JML TX', 'PENERIMAAN (DEBET)', 'PENGELUARAN (KREDIT)', 'SALDO / NETTO POS', '% PENGELUARAN'], 'FF1E3A8A');

  report.categoryRows.forEach((cr, idx) => {
    const r = ws3.getRow(6 + idx);
    r.height = 19;
    [idx + 1, cr.kodeRekening, cr.category, cr.txCount, cr.incoming, cr.outgoing, cr.net, cr.shareOfExpensePct].forEach((v, ci) => {
      const c = r.getCell(ci + 1);
      c.value = v;
      c.font = {
        name: 'Calibri',
        size: 10,
        bold: ci === 2 || ci === 6,
        color: { argb: ci === 6 && cr.net < 0 ? 'FFB91C1C' : 'FF0F172A' }
      };
      c.alignment = {
        horizontal: ci === 0 || ci === 1 || ci === 3 || ci === 7 ? 'center' : ci === 2 ? 'left' : 'right',
        vertical: 'middle'
      };
      c.border = thinBorder;
      if (idx % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      if (ci >= 4 && ci <= 6) c.numFmt = rpFmt;
      if (ci === 7) c.numFmt = pctFmt;
    });
  });

  const cTotRow = ws3.getRow(6 + report.categoryRows.length);
  cTotRow.height = 23;
  ['', '', 'TOTAL KESELURUHAN POS', report.totalTransactions, report.totalIncoming, report.totalOutgoing, report.surplusDeficit, 100].forEach((v, ci) => {
    const c = cTotRow.getCell(ci + 1);
    c.value = v;
    c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF1E3A8A' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
    c.alignment = {
      horizontal: ci === 0 || ci === 1 || ci === 3 || ci === 7 ? 'center' : ci === 2 ? 'left' : 'right',
      vertical: 'middle'
    };
    c.border = darkBorder;
    if (ci >= 4 && ci <= 6) c.numFmt = rpFmt;
    if (ci === 7) c.numFmt = pctFmt;
  });

  ws3.views = [{ state: 'frozen', ySplit: 5 }];
  ws3.columns = [
    { width: 6 },
    { width: 13 },
    { width: 32 },
    { width: 10 },
    { width: 22 },
    { width: 22 },
    { width: 22 },
    { width: 15 }
  ];

  // ================= SHEET 4: KAS TUNAI VS BANK =================
  const ws4 = wb.addWorksheet('Kas Tunai vs Bank', {
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0
    }
  });
  writeSheetKop(ws4, 'REKONSILIASI BULANAN BUKU PEMBANTU KAS TUNAI VS BANK', 7);
  styleHeaderRow(ws4, 5, ['NO', 'BULAN', 'KAS MASUK', 'KAS KELUAR', 'BANK MASUK', 'BANK KELUAR', 'TOTAL NETTO'], 'FF0F766E');

  report.monthlyRows.forEach((mr, idx) => {
    const r = ws4.getRow(6 + idx);
    r.height = 19;
    [idx + 1, mr.label, mr.cashIncoming, mr.cashOutgoing, mr.bankIncoming, mr.bankOutgoing, mr.net].forEach((v, ci) => {
      const c = r.getCell(ci + 1);
      c.value = v;
      c.font = { name: 'Calibri', size: 10, bold: ci === 6 };
      c.alignment = { horizontal: ci === 0 ? 'center' : ci === 1 ? 'left' : 'right', vertical: 'middle' };
      c.border = thinBorder;
      if (idx % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      if (ci >= 2) c.numFmt = rpFmt;
    });
  });

  const kbTotRow = ws4.getRow(6 + report.monthlyRows.length);
  kbTotRow.height = 23;
  ['', 'TOTAL MUTASI TAHUN BERJALAN', report.cashIncoming, report.cashOutgoing, report.bankIncoming, report.bankOutgoing, report.surplusDeficit].forEach((v, ci) => {
    const c = kbTotRow.getCell(ci + 1);
    c.value = v;
    c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F766E' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
    c.alignment = { horizontal: ci === 0 ? 'center' : ci === 1 ? 'left' : 'right', vertical: 'middle' };
    c.border = darkBorder;
    if (ci >= 2) c.numFmt = rpFmt;
  });

  ws4.views = [{ state: 'frozen', ySplit: 5 }];
  ws4.columns = [
    { width: 6 },
    { width: 22 },
    { width: 20 },
    { width: 20 },
    { width: 20 },
    { width: 20 },
    { width: 22 }
  ];

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const safeRange = `${report.startDate}_sd_${report.endDate}`;
  triggerBlobDownload(
    blob,
    options.fileName || `Laporan_Tutup_Buku_Tahunan_${safeRange}.xlsx`
  );
}

/**
 * Export Ringkasan Laporan Keuangan Tutup Buku Tahunan ke PDF A4 Portrait siap cetak & audit.
 */
export function exportAnnualClosingToPdf(
  report: AnnualClosingReportData,
  options: AnnualClosingExportOptions = {}
): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const schoolName = (options.schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN").toUpperCase();
  const schoolAddress = options.schoolIdentity?.address || 'Pandaan, Pasuruan';
  const schoolPhone = options.schoolIdentity?.phone || '';
  const principalName = options.principalName || options.schoolIdentity?.principal || 'Kepala Sekolah';
  const treasurerName = options.treasurerName || options.schoolIdentity?.treasurer || 'Bendahara Sekolah';
  const treasurerTitle = options.treasurerTitle || 'Bendahara Sekolah';
  const foundationName = options.foundationName?.trim() || '';
  const closingPlace = options.closingPlace || 'Pandaan';
  const closingDate = options.closingDateStr || formatDateLongId();

  // Official Kop Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(schoolName, pageWidth / 2, 14, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    schoolPhone ? `${schoolAddress}  |  Telp. ${schoolPhone}` : schoolAddress,
    pageWidth / 2,
    19,
    { align: 'center' }
  );

  // Double horizontal rule
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.7);
  doc.line(marginX, 22, pageWidth - marginX, 22);
  doc.setLineWidth(0.2);
  doc.line(marginX, 23, pageWidth - marginX, 23);

  // Report Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(30, 58, 138);
  doc.text('RINGKASAN LAPORAN KEUANGAN TUTUP BUKU TAHUNAN', pageWidth / 2, 29.5, {
    align: 'center'
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(report.periodLabel, pageWidth / 2, 34.5, { align: 'center' });

  // Section I: Ikhtisar Posisi Kas & Bank
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('I. IKHTISAR POSISI KAS & BANK (REKONSILIASI BUKU KAS UMUM)', marginX, 42);

  autoTable(doc, {
    startY: 44.5,
    margin: { left: marginX, right: marginX },
    head: [['No', 'Uraian Posisi Keuangan', 'Kas Tunai', 'Kas Bank', 'Total (BKU)']],
    body: [
      [
        '1',
        `Saldo Awal Periode (sebelum ${formatDateLongId(report.startDate)})`,
        formatRp(report.openingCashBalance),
        formatRp(report.openingBankBalance),
        formatRp(report.openingBalance)
      ],
      [
        '2',
        'Total Penerimaan / Pemasukan Tahun Berjalan (Debet)',
        formatRp(report.cashIncoming),
        formatRp(report.bankIncoming),
        { content: formatRp(report.totalIncoming), styles: { textColor: [4, 120, 87], fontStyle: 'bold' } }
      ],
      [
        '3',
        'Total Pengeluaran / Belanja Tahun Berjalan (Kredit)',
        formatRp(report.cashOutgoing),
        formatRp(report.bankOutgoing),
        { content: formatRp(report.totalOutgoing), styles: { textColor: [185, 28, 28], fontStyle: 'bold' } }
      ],
      [
        '4',
        'Surplus / (Defisit) Tahun Berjalan',
        formatRp(report.cashIncoming - report.cashOutgoing),
        formatRp(report.bankIncoming - report.bankOutgoing),
        {
          content: formatRp(report.surplusDeficit),
          styles: {
            fontStyle: 'bold',
            textColor: report.surplusDeficit < 0 ? [185, 28, 28] : [30, 58, 138]
          }
        }
      ],
      [
        { content: '5', styles: { fontStyle: 'bold', fillColor: [239, 246, 255] } },
        { content: `SALDO AKHIR TUTUP BUKU (per ${formatDateLongId(report.endDate)})`, styles: { fontStyle: 'bold', fillColor: [239, 246, 255], textColor: [30, 58, 138] } },
        { content: formatRp(report.closingCashBalance), styles: { fontStyle: 'bold', fillColor: [239, 246, 255] } },
        { content: formatRp(report.closingBankBalance), styles: { fontStyle: 'bold', fillColor: [239, 246, 255] } },
        { content: formatRp(report.closingBalance), styles: { fontStyle: 'bold', fillColor: [239, 246, 255], textColor: [30, 58, 138] } }
      ]
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2,
      lineColor: [148, 163, 184],
      lineWidth: 0.15,
      textColor: [15, 23, 42]
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center'
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { halign: 'left' },
      2: { cellWidth: 32, halign: 'right' },
      3: { cellWidth: 32, halign: 'right' },
      4: { cellWidth: 34, halign: 'right' }
    }
  });

  // Section II: Ringkasan Arus Kas per Sumber Dana
  let curY = ((doc as any).lastAutoTable?.finalY || 90) + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('II. RINGKASAN ARUS KAS PER SUMBER DANA', marginX, curY);

  autoTable(doc, {
    startY: curY + 2.5,
    margin: { left: marginX, right: marginX },
    head: [['Sumber Dana', 'Jml Tx', 'Penerimaan', 'Pengeluaran', 'Saldo Bersih']],
    body: [
      [
        'Pembayaran SPP Siswa',
        String(report.sourceBreakdown.sppTxCount),
        formatRp(report.sourceBreakdown.sppIncoming),
        formatRp(0),
        formatRp(report.sourceBreakdown.sppIncoming)
      ],
      [
        'Tabungan Siswa (Setoran & Penarikan)',
        String(report.sourceBreakdown.savingsTxCount),
        formatRp(report.sourceBreakdown.savingsDeposit),
        formatRp(report.sourceBreakdown.savingsWithdrawal),
        formatRp(report.sourceBreakdown.savingsNet)
      ],
      [
        'Operasional, POS Anggaran, Koperasi & Lainnya',
        String(report.sourceBreakdown.customTxCount),
        formatRp(report.sourceBreakdown.customIncoming),
        formatRp(report.sourceBreakdown.customOutgoing),
        formatRp(report.sourceBreakdown.customNet)
      ],
      [
        { content: 'TOTAL ARUS KAS TAHUN BERJALAN', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
        { content: String(report.totalTransactions), styles: { fontStyle: 'bold', fillColor: [241, 245, 249], halign: 'center' } },
        { content: formatRp(report.totalIncoming), styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
        { content: formatRp(report.totalOutgoing), styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
        { content: formatRp(report.surplusDeficit), styles: { fontStyle: 'bold', fillColor: [241, 245, 249], textColor: [30, 58, 138] } }
      ]
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 1.9,
      lineColor: [148, 163, 184],
      lineWidth: 0.15,
      textColor: [15, 23, 42]
    },
    headStyles: {
      fillColor: [15, 118, 110],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center'
    },
    columnStyles: {
      0: { halign: 'left' },
      1: { cellWidth: 16, halign: 'center' },
      2: { cellWidth: 32, halign: 'right' },
      3: { cellWidth: 32, halign: 'right' },
      4: { cellWidth: 34, halign: 'right' }
    }
  });

  // Section III: Rekapitulasi Bulanan
  curY = ((doc as any).lastAutoTable?.finalY || 140) + 7;
  if (curY > pageHeight - 70) {
    doc.addPage();
    curY = 16;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('III. REKAPITULASI ARUS KAS BULANAN', marginX, curY);

  const monthlyBody: RowInput[] = [
    [
      { content: 'Saldo Awal Periode', styles: { fontStyle: 'italic', fillColor: [248, 250, 252] } },
      { content: '-', styles: { halign: 'center', fillColor: [248, 250, 252] } },
      { content: '-', styles: { fillColor: [248, 250, 252] } },
      { content: '-', styles: { fillColor: [248, 250, 252] } },
      { content: '-', styles: { fillColor: [248, 250, 252] } },
      { content: formatRp(report.openingBalance), styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } }
    ],
    ...report.monthlyRows.map<RowInput>(mr => [
      mr.label,
      String(mr.txCount),
      formatRp(mr.incoming),
      formatRp(mr.outgoing),
      {
        content: formatRp(mr.net),
        styles: mr.net < 0 ? { textColor: [185, 28, 28] as [number, number, number] } : {}
      },
      { content: formatRp(mr.closingBalance), styles: { fontStyle: 'bold' as const } }
    ]),
    [
      { content: 'TOTAL / SALDO AKHIR', styles: { fontStyle: 'bold', fillColor: [239, 246, 255], textColor: [30, 58, 138] } },
      { content: String(report.totalTransactions), styles: { fontStyle: 'bold', halign: 'center', fillColor: [239, 246, 255] } },
      { content: formatRp(report.totalIncoming), styles: { fontStyle: 'bold', fillColor: [239, 246, 255] } },
      { content: formatRp(report.totalOutgoing), styles: { fontStyle: 'bold', fillColor: [239, 246, 255] } },
      { content: formatRp(report.surplusDeficit), styles: { fontStyle: 'bold', fillColor: [239, 246, 255] } },
      { content: formatRp(report.closingBalance), styles: { fontStyle: 'bold', fillColor: [239, 246, 255], textColor: [30, 58, 138] } }
    ]
  ];

  autoTable(doc, {
    startY: curY + 2.5,
    margin: { left: marginX, right: marginX },
    head: [['Bulan', 'Tx', 'Penerimaan', 'Pengeluaran', 'Surplus/(Defisit)', 'Saldo Berjalan']],
    body: monthlyBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.6,
      cellPadding: 1.6,
      lineColor: [148, 163, 184],
      lineWidth: 0.15,
      textColor: [15, 23, 42]
    },
    headStyles: {
      fillColor: [30, 58, 138],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center'
    },
    columnStyles: {
      0: { cellWidth: 32, halign: 'left' },
      1: { cellWidth: 12, halign: 'center' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' }
    }
  });

  // Section IV: Rekapitulasi per POS Anggaran / Kategori
  curY = ((doc as any).lastAutoTable?.finalY || 200) + 7;
  if (curY > pageHeight - 60) {
    doc.addPage();
    curY = 16;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('IV. REKAPITULASI PER POS ANGGARAN / KATEGORI', marginX, curY);

  const categoryBody: RowInput[] = [
    ...report.categoryRows.map<RowInput>(cr => [
      cr.kodeRekening,
      cr.category,
      String(cr.txCount),
      formatRp(cr.incoming),
      formatRp(cr.outgoing),
      {
        content: formatRp(cr.net),
        styles: {
          fontStyle: 'bold' as const,
          textColor: (cr.net < 0 ? [185, 28, 28] : [15, 23, 42]) as [number, number, number]
        }
      }
    ]),
    [
      { content: '', styles: { fillColor: [241, 245, 249] } },
      { content: 'TOTAL KESELURUHAN POS', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
      { content: String(report.totalTransactions), styles: { fontStyle: 'bold', halign: 'center', fillColor: [241, 245, 249] } },
      { content: formatRp(report.totalIncoming), styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
      { content: formatRp(report.totalOutgoing), styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
      { content: formatRp(report.surplusDeficit), styles: { fontStyle: 'bold', fillColor: [241, 245, 249], textColor: [30, 58, 138] } }
    ]
  ];

  autoTable(doc, {
    startY: curY + 2.5,
    margin: { left: marginX, right: marginX },
    head: [['Kode', 'POS Anggaran / Kategori', 'Tx', 'Penerimaan', 'Pengeluaran', 'Saldo / Netto']],
    body: categoryBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.7,
      cellPadding: 1.7,
      lineColor: [148, 163, 184],
      lineWidth: 0.15,
      textColor: [15, 23, 42]
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center'
    },
    columnStyles: {
      0: { cellWidth: 20, halign: 'center' },
      1: { halign: 'left' },
      2: { cellWidth: 12, halign: 'center' },
      3: { cellWidth: 31, halign: 'right' },
      4: { cellWidth: 31, halign: 'right' },
      5: { cellWidth: 31, halign: 'right' }
    }
  });

  // Berita Acara & Signature Block
  curY = ((doc as any).lastAutoTable?.finalY || 220) + 7;
  const noteText =
    options.closingNotes?.trim() ||
    `Berita Acara Tutup Buku: Pada tanggal ${closingDate}, buku kas tahunan (${report.periodLabel}) telah diperiksa dan ditutup dengan Saldo Akhir sebesar ${formatRp(report.closingBalance)} (Kas Tunai: ${formatRp(report.closingCashBalance)} + Kas Bank: ${formatRp(report.closingBankBalance)}).`;
  const wrappedNotes = doc.splitTextToSize(noteText, pageWidth - marginX * 2);
  const blockNeededHeight = wrappedNotes.length * 4 + (foundationName ? 54 : 38);

  if (curY + blockNeededHeight > pageHeight - 14) {
    doc.addPage();
    curY = 18;
  }

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(marginX, curY, pageWidth - marginX * 2, wrappedNotes.length * 4.2 + 5, 2, 2, 'FD');
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(wrappedNotes, marginX + 3, curY + 4.8);

  const sigY = curY + wrappedNotes.length * 4.2 + 12;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(15, 23, 42);

  const leftCenter = marginX + 35;
  const rightCenter = pageWidth - marginX - 35;

  doc.text('Mengetahui,', leftCenter, sigY, { align: 'center' });
  doc.text(`${closingPlace}, ${closingDate}`, rightCenter, sigY, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.text('Kepala Sekolah', leftCenter, sigY + 4.8, { align: 'center' });
  doc.text(treasurerTitle, rightCenter, sigY + 4.8, { align: 'center' });

  doc.text(principalName, leftCenter, sigY + 23, { align: 'center' });
  doc.text(treasurerName, rightCenter, sigY + 23, { align: 'center' });

  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.25);
  doc.line(leftCenter - 26, sigY + 24.2, leftCenter + 26, sigY + 24.2);
  doc.line(rightCenter - 26, sigY + 24.2, rightCenter + 26, sigY + 24.2);

  if (foundationName) {
    const midY = sigY + 33;
    doc.setFont('helvetica', 'normal');
    doc.text('Menyetujui,', pageWidth / 2, midY, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.text('Pengurus Yayasan / Komite Sekolah', pageWidth / 2, midY + 4.5, { align: 'center' });
    doc.text(foundationName, pageWidth / 2, midY + 20, { align: 'center' });
    doc.line(pageWidth / 2 - 28, midY + 21.2, pageWidth / 2 + 28, midY + 21.2);
  }

  // Page footer numbering
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Laporan Tutup Buku Tahunan • ${schoolName} • Dicetak ${closingDate}`,
      marginX,
      pageHeight - 7
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - marginX, pageHeight - 7, {
      align: 'right'
    });
  }

  const safeRange = `${report.startDate}_sd_${report.endDate}`;
  doc.save(options.fileName || `Laporan_Tutup_Buku_Tahunan_${safeRange}.pdf`);
}
