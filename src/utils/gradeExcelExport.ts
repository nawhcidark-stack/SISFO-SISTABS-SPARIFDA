import ExcelJS from 'exceljs';

export interface GradeTemplateStudentRow {
  nis: string;
  name: string;
}

export interface GradeExportStudentRow {
  nis: string;
  name: string;
  tp1Tugas1?: string | number | null;
  tp1Uh?: string | number | null;
  tp2Tugas1?: string | number | null;
  tp2Uh?: string | number | null;
  tp3Tugas1?: string | number | null;
  tp3Uh?: string | number | null;
  tp4Tugas1?: string | number | null;
  tp4Uh?: string | number | null;
  avgTp?: number | null;
  kokurikuler?: string | number | null;
  pts?: string | number | null;
  pas?: string | number | null;
  finalMapel?: number | null;
}

function toNumericOrEmpty(val: string | number | null | undefined): number | string {
  if (val === undefined || val === null || val === '') return '';
  const n = Number(val);
  return Number.isFinite(n) ? n : '';
}

function triggerXlsxBlobDownload(buffer: ArrayBuffer | Uint8Array, filename: string) {
  const safeName = filename.toLowerCase().endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
};

/**
 * Generate and download official .xlsx Grade Input Template (Template Nilai).
 * Row 1 contains exact headers so it works directly with Excel, Google Sheets, and app re-import.
 */
export async function downloadGradeTemplateExcel(options: {
  students: GradeTemplateStudentRow[];
  filename: string;
}): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SMP Ma'arif NU Pandaan";
  wb.created = new Date();

  const ws = wb.addWorksheet('Template Penilaian', {
    views: [{ state: 'frozen', ySplit: 1 }]
  });

  const headers = [
    'No', 'NIS', 'Nama Siswa',
    'TP1_Tugas', 'TP1_UH',
    'TP2_Tugas', 'TP2_UH',
    'TP3_Tugas', 'TP3_UH',
    'TP4_Tugas', 'TP4_UH',
    'Kokurikuler', 'PTS', 'PAS'
  ];

  ws.columns = [
    { key: 'no', width: 6 },
    { key: 'nis', width: 16 },
    { key: 'name', width: 34 },
    { key: 'tp1t', width: 12 },
    { key: 'tp1u', width: 11 },
    { key: 'tp2t', width: 12 },
    { key: 'tp2u', width: 11 },
    { key: 'tp3t', width: 12 },
    { key: 'tp3u', width: 11 },
    { key: 'tp4t', width: 12 },
    { key: 'tp4u', width: 11 },
    { key: 'koku', width: 14 },
    { key: 'pts', width: 10 },
    { key: 'pas', width: 10 }
  ];

  const headerRow = ws.addRow(headers);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = THIN_BORDER;
  });

  options.students.forEach((st, idx) => {
    const row = ws.addRow([
      idx + 1,
      String(st.nis || ''),
      st.name || '',
      '', '',
      '', '',
      '', '',
      '', '',
      '', '', ''
    ]);
    row.height = 20;
    row.eachCell((cell, colNumber) => {
      cell.font = { size: 10, color: { argb: 'FF0F172A' } };
      cell.border = THIN_BORDER;
      if (colNumber === 1) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colNumber === 2) {
        cell.numFmt = '@';
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colNumber === 3) {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }
      if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  triggerXlsxBlobDownload(buffer as ArrayBuffer, options.filename);
}

/**
 * Generate and download neat styled .xlsx Grade Export (Export Nilai Rapi).
 */
export async function downloadGradeExportExcel(options: {
  title?: string;
  schoolName: string;
  className: string;
  subjectName: string;
  semester: string;
  academicYear: string;
  teacherLabel?: string;
  teacherName?: string;
  rows: GradeExportStudentRow[];
  filename: string;
}): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = options.schoolName || "SMP Ma'arif NU Pandaan";
  wb.created = new Date();

  const ws = wb.addWorksheet('Rekap Penilaian', {
    views: [{ state: 'frozen', ySplit: 5 }]
  });

  ws.columns = [
    { key: 'no', width: 6 },
    { key: 'nis', width: 16 },
    { key: 'name', width: 32 },
    { key: 'tp1t', width: 11 },
    { key: 'tp1u', width: 10 },
    { key: 'tp2t', width: 11 },
    { key: 'tp2u', width: 10 },
    { key: 'tp3t', width: 11 },
    { key: 'tp3u', width: 10 },
    { key: 'tp4t', width: 11 },
    { key: 'tp4u', width: 10 },
    { key: 'avgTp', width: 11 },
    { key: 'koku', width: 13 },
    { key: 'pts', width: 10 },
    { key: 'pas', width: 10 },
    { key: 'final', width: 16 }
  ];

  // Title & Metadata block (Rows 1..4)
  const r1 = ws.addRow([options.title || 'REKAP NILAI PENILAIAN KURIKULUM MERDEKA']);
  ws.mergeCells('A1:P1');
  r1.height = 24;
  r1.getCell(1).font = { bold: true, size: 13, color: { argb: 'FF0F172A' } };
  r1.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };

  const r2 = ws.addRow([`Sekolah: ${options.schoolName}   |   Mata Pelajaran: ${options.subjectName}`]);
  ws.mergeCells('A2:P2');
  r2.height = 18;
  r2.getCell(1).font = { bold: true, size: 10, color: { argb: 'FF334155' } };

  const teacherPart = options.teacherName ? `   |   ${options.teacherLabel || 'Guru'}: ${options.teacherName}` : '';
  const r3 = ws.addRow([`Kelas: ${options.className}   |   Semester: ${options.semester}   |   Tahun Ajaran: ${options.academicYear}${teacherPart}`]);
  ws.mergeCells('A3:P3');
  r3.height = 18;
  r3.getCell(1).font = { size: 10, color: { argb: 'FF475569' } };

  ws.addRow([]); // Blank Row 4

  // Header Row 5
  const headers = [
    'No', 'NIS', 'Nama Siswa',
    'TP1_Tugas', 'TP1_UH',
    'TP2_Tugas', 'TP2_UH',
    'TP3_Tugas', 'TP3_UH',
    'TP4_Tugas', 'TP4_UH',
    'Rata_TP', 'Kokurikuler', 'PTS', 'PAS', 'Nilai_Akhir_Mapel'
  ];
  const headerRow = ws.addRow(headers);
  headerRow.height = 24;
  headerRow.eachCell((cell, colNumber) => {
    const isHighlight = colNumber === 12 || colNumber === 16;
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isHighlight ? 'FF312E81' : 'FF1E293B' }
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = THIN_BORDER;
  });

  // Data rows
  options.rows.forEach((item, idx) => {
    const row = ws.addRow([
      idx + 1,
      String(item.nis || ''),
      item.name || '',
      toNumericOrEmpty(item.tp1Tugas1),
      toNumericOrEmpty(item.tp1Uh),
      toNumericOrEmpty(item.tp2Tugas1),
      toNumericOrEmpty(item.tp2Uh),
      toNumericOrEmpty(item.tp3Tugas1),
      toNumericOrEmpty(item.tp3Uh),
      toNumericOrEmpty(item.tp4Tugas1),
      toNumericOrEmpty(item.tp4Uh),
      item.avgTp !== null && item.avgTp !== undefined ? item.avgTp : '',
      toNumericOrEmpty(item.kokurikuler),
      toNumericOrEmpty(item.pts),
      toNumericOrEmpty(item.pas),
      item.finalMapel !== null && item.finalMapel !== undefined ? item.finalMapel : ''
    ]);
    row.height = 20;

    row.eachCell((cell, colNumber) => {
      cell.border = THIN_BORDER;
      const isSummaryCol = colNumber === 12 || colNumber === 16;
      cell.font = {
        size: 10,
        bold: isSummaryCol,
        color: { argb: colNumber === 16 ? 'FF1E3A8A' : 'FF0F172A' }
      };

      if (colNumber === 1) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colNumber === 2) {
        cell.numFmt = '@';
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colNumber === 3) {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }

      if (colNumber === 16) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF2FF' } };
      } else if (colNumber === 12) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0FDF4' } };
      } else if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  triggerXlsxBlobDownload(buffer as ArrayBuffer, options.filename);
}
