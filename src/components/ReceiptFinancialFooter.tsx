import React, { useState, useEffect, useMemo } from 'react';
import QRCode from 'qrcode';
import { Student, SppBill, MiscBill, SavingsTransaction } from '../types';

export interface UnpaidMiscItemSummary {
  id: string;
  title: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  isInstallment: boolean;
  installmentCount: number;
}

export interface StudentFinancialSummary {
  paidMonthsText: string;
  paidMonthsCount: number;
  endingSavingsBalance: number;
  totalOutstandingMisc: number;
  unpaidMiscCount: number;
  unpaidMiscTitles: string;
  unpaidMiscItems: UnpaidMiscItemSummary[];
  studentNis: string;
}

export function getStudentFinancialSummary({
  student,
  bills = [],
  miscBills = [],
  allStudents = [],
  currentReceipt,
}: {
  student: Student;
  bills?: SppBill[];
  miscBills?: MiscBill[];
  allStudents?: Student[];
  currentReceipt?: {
    type: string;
    detail: any;
  } | null;
}): StudentFinancialSummary {
  // 1. List bulan SPP Lunas (bulan dipisahkan koma)
  const ACADEMIC_MONTH_ORDER: Record<string, number> = {
    Juli: 1,
    Agustus: 2,
    September: 3,
    Oktober: 4,
    November: 5,
    Desember: 6,
    Januari: 7,
    Februari: 8,
    Maret: 9,
    April: 10,
    Mei: 11,
    Juni: 12,
  };

  const matchedStudent =
    (allStudents || []).find((s) => s.id === student?.id || (student?.nis && s.nis === student.nis)) || student;

  const studentIds = new Set<string>();
  if (student?.id) studentIds.add(String(student.id));
  if (student?.nis) studentIds.add(String(student.nis));
  if (matchedStudent?.id) studentIds.add(String(matchedStudent.id));
  if (matchedStudent?.nis) studentIds.add(String(matchedStudent.nis));
  if (currentReceipt?.detail?.studentId) studentIds.add(String(currentReceipt.detail.studentId));
  if (currentReceipt?.detail?.student?.id) studentIds.add(String(currentReceipt.detail.student.id));
  if (currentReceipt?.detail?.student?.nis) studentIds.add(String(currentReceipt.detail.student.nis));

  // Extract receipt payment date / today date (YYYY-MM-DD)
  const receiptDateStr = (() => {
    const raw =
      currentReceipt?.detail?.paidAt ||
      currentReceipt?.detail?.createdAt ||
      currentReceipt?.detail?.date ||
      currentReceipt?.detail?.time;
    if (raw) {
      try {
        const d = new Date(raw);
        if (!isNaN(d.getTime())) {
          return d.toISOString().split('T')[0];
        }
      } catch {
        // fallback
      }
    }
    return new Date().toISOString().split('T')[0];
  })();
  const todayStr = new Date().toISOString().split('T')[0];

  const studentSppBills = (bills || []).filter(
    (b) => studentIds.has(String(b.studentId)) || b.studentId === student?.id
  );

  interface PaidMonthItem {
    month: string;
    year?: number;
  }

  const collectedPaid: PaidMonthItem[] = [];

  // 1A. Kumpulkan dari studentSppBills
  studentSppBills.forEach((b) => {
    let isPaid = b.status === 'paid' || !!b.paidAt;

    // Jika dibayar pada hari ini atau tanggal kuitansi
    if (!isPaid && b.paidAt) {
      try {
        const pd = new Date(b.paidAt).toISOString().split('T')[0];
        if (pd === receiptDateStr || pd === todayStr) isPaid = true;
      } catch {
        // ignore
      }
    }

    // Jika kuitansi yang sedang dicetak adalah SPP untuk bulan/bill ini
    if (
      currentReceipt?.type === 'spp' &&
      (currentReceipt.detail?.id === b.id ||
        (currentReceipt.detail?.month &&
          b.month &&
          String(currentReceipt.detail.month).toLowerCase() === b.month.toLowerCase() &&
          (!currentReceipt.detail?.year || String(currentReceipt.detail.year) === String(b.year))))
    ) {
      isPaid = true;
    }

    // Jika kuitansi konsolidasi memuat tagihan SPP ini
    if (currentReceipt?.type === 'consolidated' && Array.isArray(currentReceipt.detail?.items)) {
      if (
        currentReceipt.detail.items.some((it: any) => {
          if (it.billId && String(it.billId) === String(b.id)) return true;
          if (it.id && String(it.id) === String(b.id)) return true;
          if (
            it.month &&
            b.month &&
            String(it.month).toLowerCase() === b.month.toLowerCase() &&
            (!it.year || String(it.year) === String(b.year))
          ) {
            return true;
          }
          const text = `${it.name || ''} ${it.title || ''} ${it.desc || ''}`;
          if (text.toLowerCase().includes('spp') && b.month) {
            if (new RegExp(`\\b${b.month}\\b`, 'i').test(text)) {
              if (b.year) {
                const yearMatch = text.match(/\b(20\d{2})\b/);
                if (yearMatch) {
                  return String(yearMatch[1]) === String(b.year);
                }
              }
              return true;
            }
          }
          return false;
        })
      ) {
        isPaid = true;
      }
    }

    if (isPaid && b.month) {
      collectedPaid.push({
        month: b.month,
        year: typeof b.year === 'number' ? b.year : (b.year ? parseInt(String(b.year), 10) : undefined),
      });
    }
  });

  // 1B. Jika kuitansi SPP sedang dicetak, pastikan bulan pada kuitansi otomatis masuk
  // (termasuk jika state bills belum sempat re-render setelah pembayaran diproses)
  if (currentReceipt?.type === 'spp' && currentReceipt.detail?.month) {
    const rawMonth = String(currentReceipt.detail.month);
    const months = rawMonth.split(',').map((m) => m.trim()).filter(Boolean);
    const yr = typeof currentReceipt.detail.year === 'number'
      ? currentReceipt.detail.year
      : (currentReceipt.detail.year ? parseInt(String(currentReceipt.detail.year), 10) : undefined);
    
    months.forEach((m) => {
      collectedPaid.push({ month: m, year: yr });
    });
  }

  // 1C. Jika kuitansi konsolidasi memuat item SPP, masukkan bulan-bulan yang dibayar
  if (currentReceipt?.type === 'consolidated' && Array.isArray(currentReceipt.detail?.items)) {
    currentReceipt.detail.items.forEach((it: any) => {
      // Pastikan item ditujukan untuk siswa ini jika ada atribut studentId/studentNis
      const itStudentId = it.studentId || it.student?.id;
      const itStudentNis = it.studentNis || it.student?.nis;
      if (itStudentId && !studentIds.has(String(itStudentId))) return;
      if (itStudentNis && !studentIds.has(String(itStudentNis))) return;

      const itemName = String(it.name || it.title || '');
      const itemDesc = String(it.desc || '');
      const isSpp =
        it.type === 'spp' ||
        Boolean(it.month) ||
        itemName.toLowerCase().includes('spp') ||
        itemDesc.toLowerCase().includes('spp') ||
        (it.billId && String(it.billId).startsWith('spp'));

      if (!isSpp) return;

      if (it.month) {
        const rawMonth = String(it.month);
        const months = rawMonth.split(',').map((m) => m.trim()).filter(Boolean);
        const yr = typeof it.year === 'number'
          ? it.year
          : (it.year ? parseInt(String(it.year), 10) : undefined);
        months.forEach((m) => {
          collectedPaid.push({ month: m, year: yr });
        });
      } else {
        // Ekstrak bulan dan tahun dari nama atau deskripsi item
        const combinedText = `${itemName} ${itemDesc}`;
        for (const [mName] of Object.entries(ACADEMIC_MONTH_ORDER)) {
          if (new RegExp(`\\b${mName}\\b`, 'i').test(combinedText)) {
            const yearMatch = combinedText.match(/\b(20\d{2})\b/);
            const yr = yearMatch ? parseInt(yearMatch[1], 10) : undefined;
            collectedPaid.push({ month: mName, year: yr });
          }
        }
      }
    });
  }

  // Deduplikasi bulan & tahun
  const uniqueKeyMap = new Map<string, PaidMonthItem>();
  collectedPaid.forEach((item) => {
    const cleanMonth = item.month.trim();
    if (!cleanMonth) return;
    const capitalizedMonth =
      cleanMonth.charAt(0).toUpperCase() + cleanMonth.slice(1).toLowerCase();
    const key = `${capitalizedMonth}-${item.year || ''}`;
    if (!uniqueKeyMap.has(key)) {
      uniqueKeyMap.set(key, { month: capitalizedMonth, year: item.year });
    }
  });

  const uniquePaidItems = Array.from(uniqueKeyMap.values());

  // Urutkan secara kronologis (Tahun dan Siklus Kalender Akademik: Juli -> Juni)
  uniquePaidItems.sort((a, b) => {
    const yrA = a.year || 0;
    const yrB = b.year || 0;
    if (yrA !== yrB && yrA !== 0 && yrB !== 0) {
      return yrA - yrB;
    }
    const orderA = ACADEMIC_MONTH_ORDER[a.month] || 99;
    const orderB = ACADEMIC_MONTH_ORDER[b.month] || 99;
    return orderA - orderB;
  });

  const distinctYears = Array.from(
    new Set(uniquePaidItems.map((it) => it.year).filter((y): y is number => typeof y === 'number' && !isNaN(y)))
  );
  const multipleYears = distinctYears.length > 1;

  let paidMonthStrings: string[] = uniquePaidItems.map((it) =>
    multipleYears && it.year ? `${it.month} ${it.year}` : it.month
  );

  const paidMonthsText =
    paidMonthStrings.length > 0 ? paidMonthStrings.join(', ') : '- (Belum ada)';

  // 2. Saldo akhir tabungan
  let endingSavingsBalance = matchedStudent?.savingsBalance ?? student?.savingsBalance ?? 0;

  if (
    currentReceipt?.type === 'savings' &&
    typeof currentReceipt.detail?.balanceAfter === 'number'
  ) {
    endingSavingsBalance = currentReceipt.detail.balanceAfter;
  } else if (currentReceipt?.type === 'consolidated' && Array.isArray(currentReceipt.detail?.items)) {
    // A. Cek apakah ada item tabungan dalam keranjang yang memiliki balanceAfter eksplisit
    const savingsWithBalance = currentReceipt.detail.items.find(
      (it: any) =>
        (it.type === 'savings_deposit' ||
          it.type === 'savings' ||
          String(it.name || it.title || '').toLowerCase().includes('tabungan')) &&
        typeof it.balanceAfter === 'number' &&
        (!it.studentId || studentIds.has(String(it.studentId)))
    );

    if (savingsWithBalance && typeof savingsWithBalance.balanceAfter === 'number') {
      endingSavingsBalance = savingsWithBalance.balanceAfter;
    } else {
      // B. Hitung seluruh setoran tabungan di dalam keranjang untuk siswa ini
      const cartSavingsDeposits = currentReceipt.detail.items
        .filter((it: any) => {
          const isSav =
            it.type === 'savings_deposit' ||
            it.type === 'savings' ||
            String(it.name || it.title || '').toLowerCase().includes('tabungan');
          if (!isSav) return false;
          const itStudentId = it.studentId || it.student?.id;
          const itStudentNis = it.studentNis || it.student?.nis;
          if (itStudentId && !studentIds.has(String(itStudentId))) return false;
          if (itStudentNis && !studentIds.has(String(itStudentNis))) return false;
          return true;
        })
        .reduce((sum: number, it: any) => sum + (Number(it.amount) || 0), 0);

      const receiptStudentBal =
        currentReceipt.detail?.student?.savingsBalance ??
        (currentReceipt as any)?.student?.savingsBalance;

      if (typeof receiptStudentBal === 'number' && receiptStudentBal > endingSavingsBalance) {
        endingSavingsBalance = receiptStudentBal;
      } else if (cartSavingsDeposits > 0) {
        endingSavingsBalance =
          Math.max(matchedStudent?.savingsBalance ?? 0, student?.savingsBalance ?? 0) + cartSavingsDeposits;
      }
    }
  }

  // Jika kuitansi membawa saldo tabungan akhir eksplisit (misal setelah Potong Tabungan), gunakan nilai tersebut
  if (typeof currentReceipt?.detail?.studentSavingsAfter === 'number') {
    endingSavingsBalance = currentReceipt.detail.studentSavingsAfter;
  } else {
    // Jika objek student pada kuitansi membawa saldo tabungan lebih tinggi (setelah mutasi/setoran), pakai yang tertinggi
    const directReceiptStudentBal =
      currentReceipt?.detail?.student?.savingsBalance ??
      (currentReceipt as any)?.student?.savingsBalance;
    if (typeof directReceiptStudentBal === 'number' && directReceiptStudentBal > endingSavingsBalance) {
      endingSavingsBalance = directReceiptStudentBal;
    }
    if (typeof student?.savingsBalance === 'number' && student.savingsBalance > endingSavingsBalance) {
      endingSavingsBalance = student.savingsBalance;
    }
  }

  // 3. Tunggakan lain-lain & kekurangan/sisa cicilan belum terbayar
  const studentMisc = (miscBills || []).filter(
    (b) =>
      studentIds.has(String(b.studentId)) ||
      (b.studentId && b.studentId === student?.id) ||
      (b.studentId && matchedStudent?.id && b.studentId === matchedStudent.id) ||
      (student?.nis && String(b.studentId) === String(student.nis)) ||
      (matchedStudent?.nis && String(b.studentId) === String(matchedStudent.nis))
  );

  const unpaidMiscItems: UnpaidMiscItemSummary[] = [];
  const processedBillIds = new Set<string>();

  studentMisc.forEach((b) => {
    const billIdStr = String(b.id);
    const baseTotal = Math.max(0, Number(b.amount) || 0);
    const basePaid = Math.max(0, Number(b.paidAmount) || 0);
    const baseInstallmentCount = Array.isArray(b.installments) ? b.installments.length : (basePaid > 0 ? 1 : 0);

    // Cek apakah tagihan ini sedang dibayar pada kuitansi misc yang sedang dicetak
    const isMatchedCurrentMisc =
      currentReceipt?.type === 'misc' &&
      (String(currentReceipt.detail?.billId || '') === billIdStr ||
        String(currentReceipt.detail?.id || '') === billIdStr ||
        (currentReceipt.detail?.originalTitle &&
          b.title &&
          String(currentReceipt.detail.originalTitle).toLowerCase().trim() === b.title.toLowerCase().trim()) ||
        (currentReceipt.detail?.title &&
          b.title &&
          String(currentReceipt.detail.title).toLowerCase().trim() === b.title.toLowerCase().trim() &&
          Number(currentReceipt.detail.amount) === baseTotal));

    if (isMatchedCurrentMisc) {
      processedBillIds.add(billIdStr);
      const det = currentReceipt!.detail || {};
      const totalAmt = Math.max(0, Number(det.billTotalAmount ?? baseTotal) || 0);

      if (typeof det.remainingAmount === 'number') {
        const rem = Math.max(0, Number(det.remainingAmount));
        if (rem > 0) {
          const paidNow = Math.max(0, Number(det.paidAmount ?? (totalAmt - rem)));
          unpaidMiscItems.push({
            id: billIdStr,
            title: String(det.originalTitle || b.title || det.title || 'Tagihan Lain-lain'),
            totalAmount: totalAmt,
            paidAmount: paidNow,
            remainingAmount: rem,
            isInstallment: Boolean(det.isInstallmentPayment || det.allowInstallment || b.allowInstallment || paidNow > 0),
            installmentCount: Number(det.installmentNumber || (Array.isArray(det.installments) ? det.installments.length : 0) || baseInstallmentCount),
          });
        }
        return;
      }

      if (det.status === 'paid') {
        return; // Lunas penuh
      }

      if (b.allowInstallment || det.allowInstallment || det.isInstallmentPayment) {
        const paidNow = Math.max(basePaid, Number(det.paidAmount || 0));
        const rem = Math.max(0, totalAmt - paidNow);
        if (rem > 0) {
          unpaidMiscItems.push({
            id: billIdStr,
            title: String(det.originalTitle || b.title || det.title || 'Tagihan Lain-lain'),
            totalAmount: totalAmt,
            paidAmount: paidNow,
            remainingAmount: rem,
            isInstallment: true,
            installmentCount: Number(det.installmentNumber || (Array.isArray(det.installments) ? det.installments.length : 0) || baseInstallmentCount),
          });
        }
        return;
      }

      // Tagihan non-cicilan yang sedang dicetak kuitansinya dianggap lunas pada nota saat ini
      return;
    }

    // Cek apakah tagihan ini termasuk dalam daftar item kuitansi konsolidasi (keranjang)
    if (currentReceipt?.type === 'consolidated' && Array.isArray(currentReceipt.detail?.items)) {
      const matchedItem = currentReceipt.detail.items.find(
        (it: any) =>
          String(it.billId || '') === billIdStr ||
          String(it.id || '') === billIdStr ||
          (it.title &&
            b.title &&
            String(it.title).toLowerCase().trim() === b.title.toLowerCase().trim() &&
            Number(it.amount) === baseTotal)
      );
      if (matchedItem) {
        processedBillIds.add(billIdStr);
        if (typeof matchedItem.remainingAmount === 'number' && matchedItem.remainingAmount > 0) {
          const rem = Math.max(0, Number(matchedItem.remainingAmount));
          const totalAmt = Math.max(0, Number(matchedItem.billTotalAmount ?? baseTotal));
          unpaidMiscItems.push({
            id: billIdStr,
            title: b.title || String(matchedItem.title || matchedItem.name || 'Tagihan Lain-lain'),
            totalAmount: totalAmt,
            paidAmount: Math.max(0, totalAmt - rem),
            remainingAmount: rem,
            isInstallment: true,
            installmentCount: baseInstallmentCount,
          });
        }
        return;
      }
    }

    // Status 'paid' berarti lunas penuh
    if (b.status === 'paid') {
      return;
    }

    // Tagihan non-cicilan yang memiliki paidAt dan tidak punya sisa dianggap lunas
    const remainingAmt = Math.max(0, baseTotal - basePaid);
    if (remainingAmt <= 0) {
      return;
    }
    if (!b.allowInstallment && !!b.paidAt && basePaid === 0) {
      return;
    }

    processedBillIds.add(billIdStr);
    unpaidMiscItems.push({
      id: billIdStr,
      title: b.title || 'Tagihan Lain-lain',
      totalAmount: baseTotal,
      paidAmount: basePaid,
      remainingAmount: remainingAmt,
      isInstallment: Boolean(b.allowInstallment || basePaid > 0 || baseInstallmentCount > 0),
      installmentCount: baseInstallmentCount,
    });
  });

  // Fallback: jika kuitansi cicilan saat ini memiliki sisa namun bill belum masuk list studentMisc (mis. state belum refresh)
  if (
    currentReceipt?.type === 'misc' &&
    typeof currentReceipt.detail?.remainingAmount === 'number' &&
    currentReceipt.detail.remainingAmount > 0
  ) {
    const det = currentReceipt.detail;
    const detBillId = String(det.billId || det.id || 'current-misc');
    if (!processedBillIds.has(detBillId)) {
      const rem = Math.max(0, Number(det.remainingAmount));
      const totalAmt = Math.max(rem, Number(det.billTotalAmount ?? (Number(det.paidAmount || 0) + rem)));
      const paidNow = Math.max(0, Number(det.paidAmount ?? (totalAmt - rem)));
      unpaidMiscItems.push({
        id: detBillId,
        title: String(det.originalTitle || det.title || 'Tagihan Lain-lain'),
        totalAmount: totalAmt,
        paidAmount: paidNow,
        remainingAmount: rem,
        isInstallment: true,
        installmentCount: Number(det.installmentNumber || (Array.isArray(det.installments) ? det.installments.length : 1)),
      });
    }
  }

  const totalOutstandingMisc = unpaidMiscItems.reduce((sum, item) => sum + item.remainingAmount, 0);
  const unpaidMiscTitles = unpaidMiscItems
    .map((item) =>
      item.paidAmount > 0
        ? `${item.title} (Sisa/Kurang: Rp ${item.remainingAmount.toLocaleString('id-ID')})`
        : item.title
    )
    .filter(Boolean)
    .join(', ');

  return {
    paidMonthsText,
    paidMonthsCount: paidMonthStrings.length,
    endingSavingsBalance,
    totalOutstandingMisc,
    unpaidMiscCount: unpaidMiscItems.length,
    unpaidMiscTitles,
    unpaidMiscItems,
    studentNis: String(student?.nis || matchedStudent?.nis || ''),
  };
}

export function ReceiptQrCode({ nis, size = 80 }: { nis: string; size?: number }) {
  const [qrUrl, setQrUrl] = useState<string>('');

  useEffect(() => {
    let isMounted = true;
    if (!nis) return;
    QRCode.toDataURL(String(nis), {
      margin: 1,
      width: size * 2, // Hi-DPI scaling for sharp thermal & standard print
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (isMounted) setQrUrl(url);
      })
      .catch((err) => console.error('Error generating receipt QR code:', err));

    return () => {
      isMounted = false;
    };
  }, [nis, size]);

  if (!qrUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="bg-slate-100 border border-slate-200 rounded flex items-center justify-center text-[8px] font-mono text-slate-400"
      >
        QR...
      </div>
    );
  }

  return (
    <img
      src={qrUrl}
      alt={`QR Code NIS ${nis}`}
      style={{ width: size, height: size }}
      className="object-contain block"
      referrerPolicy="no-referrer"
    />
  );
}

interface ReceiptFinancialFooterProps {
  student: Student;
  bills?: SppBill[];
  miscBills?: MiscBill[];
  allStudents?: Student[];
  currentReceipt?: {
    type: string;
    detail: any;
  } | null;
  format: 'standard' | 'thermal';
}

export default function ReceiptFinancialFooter({
  student,
  bills = [],
  miscBills = [],
  allStudents = [],
  currentReceipt,
  format,
}: ReceiptFinancialFooterProps) {
  const summary = useMemo(() => {
    return getStudentFinancialSummary({
      student,
      bills,
      miscBills,
      allStudents,
      currentReceipt,
    });
  }, [student, bills, miscBills, allStudents, currentReceipt]);

  if (format === 'thermal') {
    return (
      <div className="border-t border-dashed border-slate-900 pt-2 pb-1 flex flex-col gap-1 text-[8px] text-left uppercase print:border-black">
        <div className="font-bold border-b border-dotted border-slate-500 pb-0.5 text-[8.5px] text-center tracking-wider">
          * INFORMASI KEUANGAN SISWA *
        </div>

        <div className="flex flex-col gap-1 pt-1 normal-case text-slate-900">
          <div className="leading-tight">
            <span className="font-bold uppercase text-[7.5px] text-slate-700 block">
              1. SPP Lunas:
            </span>
            <span className="font-mono text-[8px] font-bold block mt-0.5 leading-snug">
              {summary.paidMonthsText}
            </span>
          </div>

          <div className="flex justify-between items-baseline pt-0.5 border-t border-dotted border-slate-300">
            <span className="font-bold uppercase text-[7.5px] text-slate-700">
              2. Saldo Tabungan:
            </span>
            <span className="font-mono font-bold text-[8.5px]">
              Rp {summary.endingSavingsBalance.toLocaleString('id-ID')}
            </span>
          </div>

          <div className="flex flex-col gap-0.5 pt-0.5 border-t border-dotted border-slate-300">
            <div className="flex justify-between items-baseline">
              <span className="font-bold uppercase text-[7.5px] text-slate-700">
                3. Tunggakan Lain:
              </span>
              <span className="font-mono font-bold text-[8.5px]">
                {summary.totalOutstandingMisc === 0
                  ? 'Rp 0 (Nihil / Lunas)'
                  : `Rp ${summary.totalOutstandingMisc.toLocaleString('id-ID')}`}
              </span>
            </div>
            {summary.unpaidMiscItems.length > 0 && (
              <div className="pl-1.5 flex flex-col gap-0.5 text-[7.5px] text-slate-800">
                {summary.unpaidMiscItems.map((item) => (
                  <div key={item.id} className="leading-tight">
                    <div className="flex justify-between gap-1">
                      <span className="truncate font-semibold">- {item.title}</span>
                      <span className="font-mono font-bold shrink-0">
                        {item.paidAmount > 0 ? 'Sisa ' : ''}Rp {item.remainingAmount.toLocaleString('id-ID')}
                      </span>
                    </div>
                    {item.paidAmount > 0 && (
                      <div className="pl-2 text-[7px] text-slate-600 font-mono">
                        Terbayar Rp {item.paidAmount.toLocaleString('id-ID')} / Rp {item.totalAmount.toLocaleString('id-ID')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 4. QR code NIS siswa */}
        <div className="flex flex-col items-center justify-center pt-2 pb-0.5 border-t border-dashed border-slate-900">
          <div className="p-1 bg-white border border-slate-400 rounded inline-block">
            <ReceiptQrCode nis={summary.studentNis} size={64} />
          </div>
          <span className="text-[7.5px] font-mono font-bold tracking-wider mt-1 text-slate-900 uppercase">
            NIS: {summary.studentNis}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-4 pt-3 border-t-2 border-dashed border-slate-300 bg-slate-50/80 p-3.5 rounded-xl border border-slate-200 text-slate-800 text-left">
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-center">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 pb-1 border-b border-slate-200">
            <span className="font-extrabold uppercase text-[10px] tracking-wider text-slate-700">
              Informasi Status Keuangan Siswa
            </span>
            <span className="text-[9px] text-slate-400 font-mono">
              &bull; NIS: {summary.studentNis}
            </span>
          </div>

          <div className="grid grid-cols-[145px_10px_1fr] text-[10.5px] items-baseline leading-relaxed">
            <span className="text-slate-600 font-medium">1. SPP Lunas</span>
            <span className="text-slate-400 font-bold">:</span>
            <span className="font-semibold text-slate-900 font-mono">
              {summary.paidMonthsText}
            </span>
          </div>

          <div className="grid grid-cols-[145px_10px_1fr] text-[10.5px] items-baseline leading-relaxed">
            <span className="text-slate-600 font-medium">2. Saldo Akhir Tabungan</span>
            <span className="text-slate-400 font-bold">:</span>
            <span className="font-bold text-emerald-700 font-mono">
              Rp {summary.endingSavingsBalance.toLocaleString('id-ID')},00
            </span>
          </div>

          <div className="grid grid-cols-[145px_10px_1fr] text-[10.5px] items-baseline leading-relaxed">
            <span className="text-slate-600 font-medium">3. Tunggakan Lain-lain</span>
            <span className="text-slate-400 font-bold">:</span>
            <div className="flex flex-col gap-1">
              <span
                className={`font-bold font-mono ${
                  summary.totalOutstandingMisc > 0 ? 'text-rose-600' : 'text-slate-800'
                }`}
              >
                {summary.totalOutstandingMisc === 0
                  ? 'Rp 0,00 (Nihil / Lunas)'
                  : `Rp ${summary.totalOutstandingMisc.toLocaleString('id-ID')},00`}
              </span>
              {summary.unpaidMiscItems.length > 0 && (
                <div className="flex flex-col gap-0.5 text-[9.5px] leading-snug">
                  {summary.unpaidMiscItems.map((item) => (
                    <div key={item.id} className="text-slate-700">
                      <span className="font-semibold">&bull; {item.title}:</span>{' '}
                      {item.paidAmount > 0 ? (
                        <>
                          <span className="font-mono font-bold text-rose-600">
                            Kekurangan/Sisa Cicilan Rp {item.remainingAmount.toLocaleString('id-ID')},00
                          </span>{' '}
                          <span className="text-[9px] text-slate-500 font-mono">
                            (Terbayar Rp {item.paidAmount.toLocaleString('id-ID')} dari Rp {item.totalAmount.toLocaleString('id-ID')})
                          </span>
                        </>
                      ) : (
                        <span className="font-mono font-semibold text-rose-600">
                          Rp {item.remainingAmount.toLocaleString('id-ID')},00
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 4. QR code NIS siswa */}
        <div className="flex flex-col items-center justify-center sm:pl-3 sm:border-l sm:border-slate-200 shrink-0 pt-2 sm:pt-0">
          <div className="p-1.5 bg-white border border-slate-300 rounded-lg shadow-xs">
            <ReceiptQrCode nis={summary.studentNis} size={76} />
          </div>
          <span className="text-[9px] font-mono font-bold text-slate-800 mt-1">
            NIS: {summary.studentNis}
          </span>
          <span className="text-[7.5px] text-slate-400 uppercase font-semibold tracking-wider">
            QR Code Siswa
          </span>
        </div>
      </div>
    </div>
  );
}
