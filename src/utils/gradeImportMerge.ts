export interface GradeHeaderMap {
  nis?: number;
  name?: number;
  tp1Tugas1?: number;
  tp1Uh?: number;
  tp1Single?: number;
  tp2Tugas1?: number;
  tp2Uh?: number;
  tp2Single?: number;
  tp3Tugas1?: number;
  tp3Uh?: number;
  tp3Single?: number;
  tp4Tugas1?: number;
  tp4Uh?: number;
  tp4Single?: number;
  kokurikuler?: number;
  pts?: number;
  pas?: number;
  hasAnyGradeColumn: boolean;
}

export interface ExtractedImportedGrades {
  tp1Tugas1: string;
  tp1Uh: string;
  tp2Tugas1: string;
  tp2Uh: string;
  tp3Tugas1: string;
  tp3Uh: string;
  tp4Tugas1: string;
  tp4Uh: string;
  kokurikuler: string;
  pts: string;
  pas: string;
}

const EMPTY_PLACEHOLDERS = new Set(['', '-', '–', '—', 'null', 'undefined', 'n/a', 'na', '#n/a']);

/**
 * Normalize an imported spreadsheet cell for a numeric grade field.
 * Empty cells and placeholder dashes ("-", "–", etc.) return "".
 */
export function cleanImportedGradeCell(val: unknown): string {
  if (val === undefined || val === null) return '';
  let str = String(val).trim().replace(/^["']|["']$/g, '').trim();
  if (EMPTY_PLACEHOLDERS.has(str.toLowerCase())) return '';
  // Normalize Indonesian decimal comma (e.g. "85,5" -> "85.5") when value is numeric
  if (/^\d+,\d+$/.test(str)) {
    str = str.replace(',', '.');
  }
  return str;
}

/**
 * Returns true only if the imported cell genuinely contains a filled grade value.
 */
export function isImportedGradeFilled(val: unknown): boolean {
  return cleanImportedGradeCell(val) !== '';
}

/**
 * Non-destructive merge: use the imported value ONLY when filled;
 * otherwise preserve the existing value so previously entered grades are never lost.
 */
export function pickImportedGradeValue(importedVal: unknown, existingVal: unknown): string {
  const cleanedImported = cleanImportedGradeCell(importedVal);
  if (cleanedImported !== '') {
    return cleanedImported;
  }
  if (existingVal === undefined || existingVal === null) return '';
  return String(existingVal);
}

/**
 * Non-destructive merge of grade fields (used for local draft restoration so empty strings
 * in a stale draft never wipe out grades that already exist on the server).
 */
export function mergeNonEmptyGradeFields<T extends Record<string, any>>(base: T, overlay?: Partial<T> | null): T {
  if (!overlay) return { ...base };
  const result: Record<string, any> = { ...base };
  Object.keys(overlay).forEach((key) => {
    const val = overlay[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      result[key] = val;
    }
  });
  return result as T;
}

/**
 * Detect grade columns from a spreadsheet header row so both full templates
 * and partial sheets (e.g., only TP2 or only PTS) map accurately without
 * disturbing unrelated TP columns.
 */
export function detectGradeHeaderMap(headerRow?: any[] | null): GradeHeaderMap | null {
  if (!Array.isArray(headerRow) || headerRow.length === 0) return null;

  const map: GradeHeaderMap = { hasAnyGradeColumn: false };

  headerRow.forEach((rawCell, idx) => {
    const norm = String(rawCell ?? '')
      .toLowerCase()
      .replace(/["']/g, '')
      .replace(/[_\-/.()]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!norm) return;

    // Ignore aggregate / summary columns so they don't collide with TP/PTS/PAS
    if (norm.includes('rata') || norm.includes('akhir') || norm.includes('rapor') || norm.includes('nilai tp')) {
      return;
    }

    if (norm === 'nis' || norm === 'nisn' || norm === 'no induk' || norm.startsWith('nis ')) {
      if (map.nis === undefined) map.nis = idx;
      return;
    }
    if (norm === 'nama' || norm.includes('nama siswa') || norm.includes('nama lengkap')) {
      if (map.name === undefined) map.name = idx;
      return;
    }

    const matchTp = (num: '1' | '2' | '3' | '4') => {
      const hasTp = new RegExp(`\\btp\\s*0?${num}\\b`).test(norm) || norm.startsWith(`tp${num}`);
      if (!hasTp) return false;
      const isUh = /\buh\b|\bulangan\b|\bsumatif\b/.test(norm);
      const isTugas = /\btugas\b|\bt1\b|\bt\b|\bformatif\b|\bpr\b/.test(norm);
      if (num === '1') {
        if (isUh && map.tp1Uh === undefined) { map.tp1Uh = idx; map.hasAnyGradeColumn = true; return true; }
        if (isTugas && map.tp1Tugas1 === undefined) { map.tp1Tugas1 = idx; map.hasAnyGradeColumn = true; return true; }
        if (!isUh && !isTugas && map.tp1Single === undefined) { map.tp1Single = idx; map.hasAnyGradeColumn = true; return true; }
      } else if (num === '2') {
        if (isUh && map.tp2Uh === undefined) { map.tp2Uh = idx; map.hasAnyGradeColumn = true; return true; }
        if (isTugas && map.tp2Tugas1 === undefined) { map.tp2Tugas1 = idx; map.hasAnyGradeColumn = true; return true; }
        if (!isUh && !isTugas && map.tp2Single === undefined) { map.tp2Single = idx; map.hasAnyGradeColumn = true; return true; }
      } else if (num === '3') {
        if (isUh && map.tp3Uh === undefined) { map.tp3Uh = idx; map.hasAnyGradeColumn = true; return true; }
        if (isTugas && map.tp3Tugas1 === undefined) { map.tp3Tugas1 = idx; map.hasAnyGradeColumn = true; return true; }
        if (!isUh && !isTugas && map.tp3Single === undefined) { map.tp3Single = idx; map.hasAnyGradeColumn = true; return true; }
      } else if (num === '4') {
        if (isUh && map.tp4Uh === undefined) { map.tp4Uh = idx; map.hasAnyGradeColumn = true; return true; }
        if (isTugas && map.tp4Tugas1 === undefined) { map.tp4Tugas1 = idx; map.hasAnyGradeColumn = true; return true; }
        if (!isUh && !isTugas && map.tp4Single === undefined) { map.tp4Single = idx; map.hasAnyGradeColumn = true; return true; }
      }
      return false;
    };

    if (matchTp('1') || matchTp('2') || matchTp('3') || matchTp('4')) return;

    if (norm.includes('koku') || norm.includes('p5') || norm.includes('projek')) {
      if (map.kokurikuler === undefined) { map.kokurikuler = idx; map.hasAnyGradeColumn = true; }
      return;
    }
    if (/\bpts\b|\basts\b|\buts\b|\btengah semester\b/.test(norm)) {
      if (map.pts === undefined) { map.pts = idx; map.hasAnyGradeColumn = true; }
      return;
    }
    if (/\bpas\b|\bsas\b|\buas\b|\bakhir semester\b/.test(norm)) {
      if (map.pas === undefined) { map.pas = idx; map.hasAnyGradeColumn = true; }
      return;
    }
  });

  return map.hasAnyGradeColumn ? map : null;
}

/**
 * Extract grade values from a single parsed row using header column positions if available,
 * or falling back to standard positional template layouts.
 */
export function extractGradeFieldsFromRow(
  cells: string[],
  shift: number,
  headerMap: GradeHeaderMap | null
): ExtractedImportedGrades {
  if (headerMap && headerMap.hasAnyGradeColumn) {
    const get = (idx?: number) => (idx !== undefined ? cleanImportedGradeCell(cells[idx]) : '');
    const tp1Single = get(headerMap.tp1Single);
    const tp2Single = get(headerMap.tp2Single);
    const tp3Single = get(headerMap.tp3Single);
    const tp4Single = get(headerMap.tp4Single);

    return {
      tp1Tugas1: headerMap.tp1Tugas1 !== undefined ? get(headerMap.tp1Tugas1) : tp1Single,
      tp1Uh: headerMap.tp1Uh !== undefined ? get(headerMap.tp1Uh) : tp1Single,
      tp2Tugas1: headerMap.tp2Tugas1 !== undefined ? get(headerMap.tp2Tugas1) : tp2Single,
      tp2Uh: headerMap.tp2Uh !== undefined ? get(headerMap.tp2Uh) : tp2Single,
      tp3Tugas1: headerMap.tp3Tugas1 !== undefined ? get(headerMap.tp3Tugas1) : tp3Single,
      tp3Uh: headerMap.tp3Uh !== undefined ? get(headerMap.tp3Uh) : tp3Single,
      tp4Tugas1: headerMap.tp4Tugas1 !== undefined ? get(headerMap.tp4Tugas1) : tp4Single,
      tp4Uh: headerMap.tp4Uh !== undefined ? get(headerMap.tp4Uh) : tp4Single,
      kokurikuler: get(headerMap.kokurikuler),
      pts: get(headerMap.pts),
      pas: get(headerMap.pas),
    };
  }

  const gradeCells = cells.slice(shift + 2).map(cleanImportedGradeCell);

  let tp1Tugas1 = '', tp1Uh = '';
  let tp2Tugas1 = '', tp2Uh = '';
  let tp3Tugas1 = '', tp3Uh = '';
  let tp4Tugas1 = '', tp4Uh = '';
  let kokurikuler = '';
  let pts = '';
  let pas = '';

  if (gradeCells.length >= 13) {
    // Format with Rata_TP: TP1_T, TP1_UH, TP2_T, TP2_UH, TP3_T, TP3_UH, TP4_T, TP4_UH, Rata_TP, Kokurikuler, PTS, PAS
    tp1Tugas1 = gradeCells[0] || ''; tp1Uh = gradeCells[1] || '';
    tp2Tugas1 = gradeCells[2] || ''; tp2Uh = gradeCells[3] || '';
    tp3Tugas1 = gradeCells[4] || ''; tp3Uh = gradeCells[5] || '';
    tp4Tugas1 = gradeCells[6] || ''; tp4Uh = gradeCells[7] || '';
    kokurikuler = gradeCells[9] || '';
    pts = gradeCells[10] || '';
    pas = gradeCells[11] || '';
  } else if (gradeCells.length >= 11) {
    // Standard template format: TP1_Tugas, TP1_UH, TP2_Tugas, TP2_UH, TP3_Tugas, TP3_UH, TP4_Tugas, TP4_UH, Kokurikuler, PTS, PAS
    tp1Tugas1 = gradeCells[0] || ''; tp1Uh = gradeCells[1] || '';
    tp2Tugas1 = gradeCells[2] || ''; tp2Uh = gradeCells[3] || '';
    tp3Tugas1 = gradeCells[4] || ''; tp3Uh = gradeCells[5] || '';
    tp4Tugas1 = gradeCells[6] || ''; tp4Uh = gradeCells[7] || '';
    kokurikuler = gradeCells[8] || '';
    pts = gradeCells[9] || '';
    pas = gradeCells[10] || '';
  } else if (gradeCells.length >= 8) {
    // 8 columns TP: TP1_T, TP1_UH, TP2_T, TP2_UH, TP3_T, TP3_UH, TP4_T, TP4_UH
    tp1Tugas1 = gradeCells[0] || ''; tp1Uh = gradeCells[1] || '';
    tp2Tugas1 = gradeCells[2] || ''; tp2Uh = gradeCells[3] || '';
    tp3Tugas1 = gradeCells[4] || ''; tp3Uh = gradeCells[5] || '';
    tp4Tugas1 = gradeCells[6] || ''; tp4Uh = gradeCells[7] || '';
  } else if (gradeCells.length >= 4) {
    // Simple 4 TP columns (TP1, TP2, TP3, TP4, optional PTS, PAS)
    tp1Tugas1 = gradeCells[0] || ''; tp1Uh = gradeCells[0] || '';
    tp2Tugas1 = gradeCells[1] || ''; tp2Uh = gradeCells[1] || '';
    tp3Tugas1 = gradeCells[2] || ''; tp3Uh = gradeCells[2] || '';
    tp4Tugas1 = gradeCells[3] || ''; tp4Uh = gradeCells[3] || '';
    pts = gradeCells[4] || '';
    pas = gradeCells[5] || '';
  } else {
    tp1Tugas1 = gradeCells[0] || ''; tp1Uh = gradeCells[0] || '';
    tp2Tugas1 = gradeCells[1] || ''; tp2Uh = gradeCells[1] || '';
  }

  return {
    tp1Tugas1, tp1Uh,
    tp2Tugas1, tp2Uh,
    tp3Tugas1, tp3Uh,
    tp4Tugas1, tp4Uh,
    kokurikuler, pts, pas,
  };
}
