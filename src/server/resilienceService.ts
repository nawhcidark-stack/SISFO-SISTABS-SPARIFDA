import fs from 'fs';
import path from 'path';

export interface PendingMysqlWrite {
  queueId: string;
  action: 'upsert_one' | 'upsert_batch' | 'delete_one' | 'delete_batch' | 'save_config';
  entityType: string;
  entityId?: string;
  payload: any;
  createdAt: string;
  updatedAt: string;
  attempts: number;
  lastError?: string;
}

export interface DatabaseWatermark {
  host: string;
  database: string;
  studentCount: number;
  sppPaidCount: number;
  savingsCount: number;
  treasurerCount: number;
  attendanceCount: number;
  miscCount: number;
  spmbCount: number;
  maxStudentCreatedAt: string | null;
  maxSppPaidAt: string | null;
  maxSavingsCreatedAt: string | null;
  maxTreasurerDate: string | null;
  maxAttendanceDate: string | null;
  recordedAt: string;
}

export interface MigrationDriftAlert {
  active: boolean;
  detectedAt: string;
  severity: 'critical' | 'warning';
  reasons: string[];
  hostChanged: boolean;
  previousHost?: string;
  currentHost?: string;
  expected: DatabaseWatermark;
  observed: DatabaseWatermark;
}

export interface DiskBackupMeta {
  id: string;
  createdAt: string;
  type: 'auto' | 'manual' | 'daily';
  description: string;
  sizeBytes: number;
  collections: Record<string, number>;
  filePath: string;
  protectedDaily?: boolean;
}

export interface PendingWriteExecutors {
  saveOne: (entityType: string, data: any) => Promise<{ success: boolean; error?: string; message?: string }>;
  saveBatch: (entityType: string, items: any[]) => Promise<{ success: boolean; error?: string; count?: number }>;
  deleteOne: (entityType: string, id: string) => Promise<{ success: boolean; error?: string; message?: string }>;
  deleteBatch: (entityType: string, ids: string[]) => Promise<{ success: boolean; error?: string; count?: number }>;
  saveConfig: (key: string, data: any) => Promise<{ success: boolean; error?: string; message?: string }>;
}

const BACKUPS_DIR = process.env.BACKUP_DIR && process.env.BACKUP_DIR.trim()
  ? path.resolve(process.env.BACKUP_DIR.trim())
  : path.resolve(process.cwd(), 'backups');
const QUEUE_FILE = path.join(BACKUPS_DIR, 'pending_mysql_queue.json');
const WATERMARK_FILE = path.join(BACKUPS_DIR, 'db_watermark.json');
const BACKUPS_INDEX_FILE = path.join(BACKUPS_DIR, 'backups_index.json');
const MAX_PENDING_QUEUE_ITEMS = 5000;
const DAILY_BACKUP_RETENTION_DAYS = 14;

let pendingQueue: PendingMysqlWrite[] = [];
let queueLoaded = false;
let isFlushingQueue = false;
let lastFlushAt: string | null = null;
let lastWriteError: string | null = null;
let lastFailoverEvent: {
  at: string;
  fromHost: string;
  toHost: string;
  reason: string;
} | null = null;

let storedWatermark: DatabaseWatermark | null = null;
let activeDriftAlert: MigrationDriftAlert | null = null;
let intentionalStudentDeletionsSinceWatermark = 0;

function ensureBackupsDir(): void {
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  }
}

export function resolveSafeBackupFile(filename: string): string | null {
  if (!filename || typeof filename !== 'string') return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return null;
  ensureBackupsDir();
  const resolved = path.resolve(BACKUPS_DIR, filename);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) return null;
  return resolved;
}

function atomicWriteJson(filePath: string, data: any): void {
  try {
    ensureBackupsDir();
    const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err: any) {
    console.warn(`[Resilience] Gagal menulis file ${path.basename(filePath)}:`, err?.message || err);
  }
}

function sanitizeErrorMessage(err: any): string {
  const raw = String(err?.message || err || 'Unknown MySQL error');
  // Strip any accidental password/secret fragments
  return raw.replace(/password\s*[:=]\s*[^\s,;]+/gi, 'password=***').slice(0, 300);
}

// ==========================================================
// 1. WRITE-AHEAD PENDING MYSQL QUEUE (ANTI SILENT WRITE LOSS)
// ==========================================================
export function loadPendingQueueFromDisk(): PendingMysqlWrite[] {
  if (queueLoaded) return pendingQueue;
  queueLoaded = true;
  try {
    if (fs.existsSync(QUEUE_FILE)) {
      const raw = fs.readFileSync(QUEUE_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        pendingQueue = parsed;
      }
    }
  } catch (err: any) {
    console.warn('[Resilience] Gagal memuat antrean MySQL dari disk:', err?.message || err);
    pendingQueue = [];
  }
  return pendingQueue;
}

function savePendingQueueToDisk(): void {
  atomicWriteJson(QUEUE_FILE, pendingQueue);
}

export function enqueuePendingMysqlWrite(params: {
  action: PendingMysqlWrite['action'];
  entityType: string;
  entityId?: string;
  payload: any;
  error?: any;
}): void {
  loadPendingQueueFromDisk();
  const now = new Date().toISOString();
  const errStr = params.error ? sanitizeErrorMessage(params.error) : undefined;
  if (errStr) lastWriteError = errStr;

  const dedupKey = params.entityId
    ? `${params.action}:${params.entityType}:${params.entityId}`
    : null;

  if (dedupKey) {
    const existingIdx = pendingQueue.findIndex(
      (item) => `${item.action}:${item.entityType}:${item.entityId || ''}` === dedupKey
    );
    if (existingIdx !== -1) {
      pendingQueue[existingIdx] = {
        ...pendingQueue[existingIdx],
        payload: params.payload,
        updatedAt: now,
        lastError: errStr || pendingQueue[existingIdx].lastError
      };
      savePendingQueueToDisk();
      return;
    }
  }

  pendingQueue.push({
    queueId: `wal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    payload: params.payload,
    createdAt: now,
    updatedAt: now,
    attempts: 1,
    lastError: errStr
  });

  if (pendingQueue.length > MAX_PENDING_QUEUE_ITEMS) {
    pendingQueue = pendingQueue.slice(pendingQueue.length - MAX_PENDING_QUEUE_ITEMS);
  }

  savePendingQueueToDisk();
}

export async function flushPendingMysqlQueue(
  executors: PendingWriteExecutors
): Promise<{
  flushed: number;
  remaining: number;
  failed: number;
  lastError: string | null;
}> {
  loadPendingQueueFromDisk();
  if (isFlushingQueue || pendingQueue.length === 0) {
    return {
      flushed: 0,
      remaining: pendingQueue.length,
      failed: 0,
      lastError: lastWriteError
    };
  }

  isFlushingQueue = true;
  let flushed = 0;
  let failed = 0;
  let stopEarlyDueToConnectivity = false;
  const remainingItems: PendingMysqlWrite[] = [];

  try {
    const snapshot = [...pendingQueue];
    for (const item of snapshot) {
      if (stopEarlyDueToConnectivity) {
        remainingItems.push(item);
        continue;
      }

      try {
        let res: { success: boolean; error?: string; message?: string } = { success: false };
        if (item.action === 'upsert_one') {
          res = await executors.saveOne(item.entityType, item.payload);
        } else if (item.action === 'upsert_batch') {
          res = await executors.saveBatch(item.entityType, Array.isArray(item.payload) ? item.payload : [item.payload]);
        } else if (item.action === 'delete_one') {
          res = await executors.deleteOne(item.entityType, String(item.entityId || item.payload));
        } else if (item.action === 'delete_batch') {
          res = await executors.deleteBatch(item.entityType, Array.isArray(item.payload) ? item.payload : []);
        } else if (item.action === 'save_config') {
          res = await executors.saveConfig(item.entityType, item.payload);
        }

        if (res && res.success) {
          flushed++;
        } else {
          failed++;
          const msg = sanitizeErrorMessage(res?.error || res?.message || 'Gagal menulis ulang ke MySQL');
          lastWriteError = msg;
          remainingItems.push({
            ...item,
            attempts: (item.attempts || 0) + 1,
            updatedAt: new Date().toISOString(),
            lastError: msg
          });
          if (/ECONN|ETIMEDOUT|ENOTFOUND|ACCESS_DENIED|USER_LIMIT_REACHED|max_connections/i.test(msg)) {
            stopEarlyDueToConnectivity = true;
          }
        }
      } catch (err: any) {
        failed++;
        const msg = sanitizeErrorMessage(err);
        lastWriteError = msg;
        remainingItems.push({
          ...item,
          attempts: (item.attempts || 0) + 1,
          updatedAt: new Date().toISOString(),
          lastError: msg
        });
        stopEarlyDueToConnectivity = true;
      }
    }

    // Preserve any newly enqueued items appended while flushing
    const processedIds = new Set(snapshot.map((i) => i.queueId));
    const newlyAdded = pendingQueue.filter((i) => !processedIds.has(i.queueId));
    pendingQueue = [...remainingItems, ...newlyAdded];
    savePendingQueueToDisk();

    if (flushed > 0) {
      lastFlushAt = new Date().toISOString();
      if (pendingQueue.length === 0) {
        lastWriteError = null;
      }
    }
  } finally {
    isFlushingQueue = false;
  }

  return {
    flushed,
    remaining: pendingQueue.length,
    failed,
    lastError: lastWriteError
  };
}

export function getPendingQueueSummary(): {
  pendingWritesCount: number;
  pendingByType: Record<string, number>;
  oldestPendingAt: string | null;
  lastFlushAt: string | null;
  lastWriteError: string | null;
  sampleItems: Array<{
    queueId: string;
    action: string;
    entityType: string;
    entityId?: string;
    createdAt: string;
    attempts: number;
    lastError?: string;
  }>;
} {
  loadPendingQueueFromDisk();
  const pendingByType: Record<string, number> = {};
  for (const item of pendingQueue) {
    pendingByType[item.entityType] = (pendingByType[item.entityType] || 0) + 1;
  }
  return {
    pendingWritesCount: pendingQueue.length,
    pendingByType,
    oldestPendingAt: pendingQueue.length > 0 ? pendingQueue[0].createdAt : null,
    lastFlushAt,
    lastWriteError,
    sampleItems: pendingQueue.slice(0, 15).map((item) => ({
      queueId: item.queueId,
      action: item.action,
      entityType: item.entityType,
      entityId: item.entityId,
      createdAt: item.createdAt,
      attempts: item.attempts,
      lastError: item.lastError
    }))
  };
}

export function recordFailoverEvent(fromHost: string, toHost: string, reason: string): void {
  lastFailoverEvent = {
    at: new Date().toISOString(),
    fromHost,
    toHost,
    reason: sanitizeErrorMessage(reason)
  };
}

export function getLastFailoverEvent() {
  return lastFailoverEvent;
}

// ==========================================================
// 2. WATERMARK & ROLLBACK / HOSTINGER MIGRATION DRIFT DETECTOR
// ==========================================================
function maxIsoDate(values: Array<string | undefined | null>): string | null {
  let best: string | null = null;
  let bestMs = -1;
  for (const val of values) {
    if (!val) continue;
    const str = String(val).trim();
    if (!str) continue;
    const ms = Date.parse(str);
    if (!Number.isNaN(ms) && ms > bestMs) {
      bestMs = ms;
      best = str;
    } else if (Number.isNaN(ms) && (!best || str > best)) {
      best = str;
    }
  }
  return best;
}

function extractStdTimestampIso(id?: string): string | null {
  if (!id) return null;
  const m = /^std-(\d{12,14})/.exec(String(id));
  if (!m) return null;
  const ms = Number(m[1]);
  if (Number.isNaN(ms) || ms < 1500000000000) return null;
  return new Date(ms).toISOString();
}

export function computeDatabaseWatermark(params: {
  host: string;
  database: string;
  students: any[];
  sppBills: any[];
  savingsTransactions: any[];
  treasurerTransactions: any[];
  attendanceLogs: any[];
  miscBills: any[];
  spmbCandidates: any[];
}): DatabaseWatermark {
  const paidBills = params.sppBills.filter((b) => b && b.status === 'paid');
  return {
    host: params.host,
    database: params.database,
    studentCount: params.students.length,
    sppPaidCount: paidBills.length,
    savingsCount: params.savingsTransactions.length,
    treasurerCount: params.treasurerTransactions.length,
    attendanceCount: params.attendanceLogs.length,
    miscCount: params.miscBills.length,
    spmbCount: params.spmbCandidates.length,
    maxStudentCreatedAt: maxIsoDate(
      params.students.map((s) => s?.createdAt || s?.created_at || extractStdTimestampIso(s?.id))
    ),
    maxSppPaidAt: maxIsoDate(paidBills.map((b) => b?.paidAt || b?.paid_at)),
    maxSavingsCreatedAt: maxIsoDate(params.savingsTransactions.map((t) => t?.createdAt || t?.created_at)),
    maxTreasurerDate: maxIsoDate(params.treasurerTransactions.map((t) => t?.createdAt || t?.created_at || t?.date)),
    maxAttendanceDate: maxIsoDate(params.attendanceLogs.map((a) => a?.date)),
    recordedAt: new Date().toISOString()
  };
}

export function loadStoredWatermark(): DatabaseWatermark | null {
  if (storedWatermark) return storedWatermark;
  try {
    if (fs.existsSync(WATERMARK_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(WATERMARK_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object' && typeof parsed.studentCount === 'number') {
        storedWatermark = parsed;
      }
    }
  } catch (err: any) {
    console.warn('[Resilience] Gagal membaca db_watermark.json:', err?.message || err);
  }
  return storedWatermark;
}

export function recordIntentionalStudentDeletion(count: number = 1): void {
  intentionalStudentDeletionsSinceWatermark += Math.max(1, count);
}

function isSignificantlyOlder(observedIso: string | null, expectedIso: string | null, minGapMs: number): boolean {
  if (!expectedIso) return false;
  if (!observedIso) return true;
  const obsMs = Date.parse(observedIso);
  const expMs = Date.parse(expectedIso);
  if (Number.isNaN(obsMs) || Number.isNaN(expMs)) {
    return observedIso < expectedIso;
  }
  return expMs - obsMs > minGapMs;
}

export function evaluateAndUpdateWatermark(observed: DatabaseWatermark): {
  driftAlert: MigrationDriftAlert | null;
  watermark: DatabaseWatermark;
} {
  // Never evaluate or persist an empty/unhydrated state as a valid watermark
  if (observed.studentCount === 0 && observed.sppPaidCount === 0 && observed.savingsCount === 0) {
    return {
      driftAlert: activeDriftAlert,
      watermark: loadStoredWatermark() || observed
    };
  }

  const prev = loadStoredWatermark();
  if (!prev) {
    storedWatermark = observed;
    intentionalStudentDeletionsSinceWatermark = 0;
    activeDriftAlert = null;
    atomicWriteJson(WATERMARK_FILE, observed);
    return { driftAlert: null, watermark: observed };
  }

  const reasons: string[] = [];
  const hostChanged = Boolean(prev.host && observed.host && prev.host !== observed.host);

  const allowedDrop = intentionalStudentDeletionsSinceWatermark;
  if (observed.studentCount + allowedDrop < prev.studentCount) {
    reasons.push(
      `Jumlah siswa turun dari ${prev.studentCount} menjadi ${observed.studentCount} (selisih ${prev.studentCount - observed.studentCount} siswa hilang).`
    );
  }

  const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  if (isSignificantlyOlder(observed.maxSppPaidAt, prev.maxSppPaidAt, SIX_HOURS_MS)) {
    reasons.push(
      `Pembayaran SPP terbaru mundur dari ${prev.maxSppPaidAt?.slice(0, 10)} ke ${observed.maxSppPaidAt?.slice(0, 10) || 'kosong'}.`
    );
  }
  if (isSignificantlyOlder(observed.maxSavingsCreatedAt, prev.maxSavingsCreatedAt, SIX_HOURS_MS)) {
    reasons.push(
      `Transaksi tabungan terbaru mundur dari ${prev.maxSavingsCreatedAt?.slice(0, 10)} ke ${observed.maxSavingsCreatedAt?.slice(0, 10) || 'kosong'}.`
    );
  }
  if (isSignificantlyOlder(observed.maxTreasurerDate, prev.maxTreasurerDate, ONE_DAY_MS)) {
    reasons.push(
      `Transaksi kas bendahara terbaru mundur dari ${prev.maxTreasurerDate?.slice(0, 10)} ke ${observed.maxTreasurerDate?.slice(0, 10) || 'kosong'}.`
    );
  }
  if (isSignificantlyOlder(observed.maxAttendanceDate, prev.maxAttendanceDate, ONE_DAY_MS)) {
    reasons.push(
      `Data absensi terbaru mundur dari ${prev.maxAttendanceDate?.slice(0, 10)} ke ${observed.maxAttendanceDate?.slice(0, 10) || 'kosong'}.`
    );
  }
  if (observed.savingsCount + 5 < prev.savingsCount) {
    reasons.push(
      `Jumlah riwayat tabungan turun dari ${prev.savingsCount} menjadi ${observed.savingsCount}.`
    );
  }
  if (observed.treasurerCount + 5 < prev.treasurerCount) {
    reasons.push(
      `Jumlah transaksi kas turun dari ${prev.treasurerCount} menjadi ${observed.treasurerCount}.`
    );
  }

  if (reasons.length > 0) {
    if (hostChanged) {
      reasons.unshift(
        `Host MySQL berubah dari "${prev.host}" ke "${observed.host}" dengan data yang lebih lama.`
      );
    }
    activeDriftAlert = {
      active: true,
      detectedAt: new Date().toISOString(),
      severity: 'critical',
      reasons,
      hostChanged,
      previousHost: prev.host,
      currentHost: observed.host,
      expected: prev,
      observed
    };
    console.error('[RESILIENCE DRIFT ALERT] Terdeteksi rollback / ketidaksinkronan database:', reasons.join(' | '));
    // DO NOT overwrite storedWatermark so the true high-water mark is preserved!
    return { driftAlert: activeDriftAlert, watermark: prev };
  }

  // Healthy state: advance watermark
  storedWatermark = observed;
  intentionalStudentDeletionsSinceWatermark = 0;
  activeDriftAlert = null;
  atomicWriteJson(WATERMARK_FILE, observed);
  return { driftAlert: null, watermark: observed };
}

export function acknowledgeMigrationDrift(newBaseline: DatabaseWatermark): DatabaseWatermark {
  storedWatermark = newBaseline;
  intentionalStudentDeletionsSinceWatermark = 0;
  activeDriftAlert = null;
  atomicWriteJson(WATERMARK_FILE, newBaseline);
  return newBaseline;
}

export function getActiveDriftAlert(): MigrationDriftAlert | null {
  return activeDriftAlert;
}

// ==========================================================
// 3. PERSISTENT DISK BACKUPS DISCOVERY & PROTECTED DAILY SNAPSHOTS
// ==========================================================
function saveBackupsIndex(list: DiskBackupMeta[]): void {
  const safeList = list.map((b) => ({
    id: b.id,
    createdAt: b.createdAt,
    type: b.type,
    description: b.description,
    sizeBytes: b.sizeBytes,
    collections: b.collections,
    filePath: b.filePath,
    protectedDaily: Boolean(b.protectedDaily)
  }));
  atomicWriteJson(BACKUPS_INDEX_FILE, safeList);
}

export function discoverDiskBackups(): DiskBackupMeta[] {
  ensureBackupsDir();
  const byId = new Map<string, DiskBackupMeta>();

  // 1. Load metadata sidecar first (fast)
  try {
    if (fs.existsSync(BACKUPS_INDEX_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(BACKUPS_INDEX_FILE, 'utf-8'));
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item?.id) continue;
          const filePath = item.filePath && fs.existsSync(item.filePath)
            ? item.filePath
            : resolveSafeBackupFile(`${item.id}.json`);
          if (filePath && fs.existsSync(filePath)) {
            const st = fs.statSync(filePath);
            byId.set(item.id, {
              id: item.id,
              createdAt: item.createdAt || st.mtime.toISOString(),
              type: item.type || (String(item.id).startsWith('daily-') ? 'daily' : 'auto'),
              description: item.description || 'Snapshot Database',
              sizeBytes: item.sizeBytes || st.size,
              collections: item.collections || {},
              filePath,
              protectedDaily: Boolean(item.protectedDaily || String(item.id).startsWith('daily-'))
            });
          }
        }
      }
    }
  } catch (err: any) {
    console.warn('[Resilience] Gagal memuat backups_index.json:', err?.message || err);
  }

  // 2. Scan backups directory for any JSON snapshots not yet in index (e.g. restored via Hostinger File Manager!)
  try {
    const entries = fs.readdirSync(BACKUPS_DIR);
    for (const file of entries) {
      if (!file.endsWith('.json')) continue;
      if (
        file === 'pending_mysql_queue.json' ||
        file === 'db_watermark.json' ||
        file === 'backups_index.json' ||
        file.includes('.tmp-')
      ) {
        continue;
      }
      const id = file.replace(/\.json$/i, '');
      if (byId.has(id)) continue;

      const resolved = resolveSafeBackupFile(file);
      if (!resolved || !fs.existsSync(resolved)) continue;

      const st = fs.statSync(resolved);
      const isDaily = id.startsWith('daily-');
      let collections: Record<string, number> = {};
      // Parse lightweight counts only if file is <= 80MB
      if (st.size > 0 && st.size <= 80 * 1024 * 1024) {
        try {
          const parsed = JSON.parse(fs.readFileSync(resolved, 'utf-8'));
          const root = parsed?.snapshot || parsed?.data || parsed;
          if (root && typeof root === 'object') {
            collections = {
              students: Array.isArray(root.students) ? root.students.length : 0,
              sppBills: Array.isArray(root.sppBills) ? root.sppBills.length : 0,
              miscBills: Array.isArray(root.miscBills) ? root.miscBills.length : 0,
              savingsTransactions: Array.isArray(root.savingsTransactions) ? root.savingsTransactions.length : 0,
              midtransTransactions: Array.isArray(root.midtransTransactions) ? root.midtransTransactions.length : 0,
              treasurerTransactions: Array.isArray(root.treasurerTransactions) ? root.treasurerTransactions.length : 0,
              attendanceLogs: Array.isArray(root.attendanceLogs) ? root.attendanceLogs.length : 0,
              merdekaAssessments: Array.isArray(root.merdekaAssessments) ? root.merdekaAssessments.length : 0,
              spmbCandidates: Array.isArray(root.spmbCandidates) ? root.spmbCandidates.length : 0
            };
          }
        } catch (_) {}
      }

      byId.set(id, {
        id,
        createdAt: st.mtime.toISOString(),
        type: isDaily ? 'daily' : 'auto',
        description: isDaily
          ? `Backup Harian Terproteksi (${id.replace('daily-', '')})`
          : 'Snapshot Backup Ditemukan di Disk Server',
        sizeBytes: st.size,
        collections,
        filePath: resolved,
        protectedDaily: isDaily
      });
    }
  } catch (err: any) {
    console.warn('[Resilience] Gagal memindai folder backups/:', err?.message || err);
  }

  const list = Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  saveBackupsIndex(list);
  return list;
}

export function persistBackupSnapshotToDisk(params: {
  id: string;
  type: 'auto' | 'manual' | 'daily';
  description: string;
  snapshotStr: string;
  sizeBytes: number;
  collections: Record<string, number>;
  maxPeriodicBackups: number;
  currentList: DiskBackupMeta[];
}): { entry: DiskBackupMeta; updatedList: DiskBackupMeta[] } {
  const filePath = resolveSafeBackupFile(`${params.id}.json`);
  if (!filePath) {
    throw new Error('ID backup tidak valid.');
  }

  ensureBackupsDir();
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, params.snapshotStr, 'utf-8');
  fs.renameSync(tmpPath, filePath);

  const entry: DiskBackupMeta = {
    id: params.id,
    createdAt: new Date().toISOString(),
    type: params.type,
    description: params.description,
    sizeBytes: params.sizeBytes,
    collections: params.collections,
    filePath,
    protectedDaily: params.type === 'daily'
  };

  // Replace if same ID (e.g. updating today's daily snapshot safely)
  const filtered = params.currentList.filter((b) => b.id !== params.id);
  filtered.unshift(entry);

  // Separate retention:
  // 1) Protected daily backups kept for DAILY_BACKUP_RETENTION_DAYS
  const dailies = filtered
    .filter((b) => b.protectedDaily || b.type === 'daily' || b.id.startsWith('daily-'))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const keptDailies = dailies.slice(0, DAILY_BACKUP_RETENTION_DAYS);
  const removedDailies = dailies.slice(DAILY_BACKUP_RETENTION_DAYS);

  // 2) Periodic / manual backups rotated independently by maxPeriodicBackups
  const nonDailies = filtered
    .filter((b) => !(b.protectedDaily || b.type === 'daily' || b.id.startsWith('daily-')))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const maxKeep = Math.max(2, Number(params.maxPeriodicBackups) || 10);
  const keptNonDailies = nonDailies.slice(0, maxKeep);
  const removedNonDailies = nonDailies.slice(maxKeep);

  for (const item of [...removedDailies, ...removedNonDailies]) {
    try {
      if (item.filePath && item.filePath.startsWith(BACKUPS_DIR + path.sep) && fs.existsSync(item.filePath)) {
        fs.unlinkSync(item.filePath);
      }
    } catch (_) {}
  }

  const updatedList = [...keptDailies, ...keptNonDailies].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  saveBackupsIndex(updatedList);
  return { entry, updatedList };
}

export function removeDiskBackupFile(id: string, currentList: DiskBackupMeta[]): DiskBackupMeta[] {
  const filePath = resolveSafeBackupFile(`${id}.json`);
  if (filePath && fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch (_) {}
  }
  const updated = currentList.filter((b) => b.id !== id);
  saveBackupsIndex(updated);
  return updated;
}

export function readDiskBackupFileById(id: string): string | null {
  const filePath = resolveSafeBackupFile(`${id}.json`);
  if (!filePath || !fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath, 'utf-8');
}

export function getTodayWibDateKey(): string {
  // WIB = UTC+7
  const wib = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return wib.toISOString().slice(0, 10);
}

// ==========================================================
// 4. SMART NON-DESTRUCTIVE MERGE RESTORE ENGINE
// ==========================================================
export interface SmartMergeReport {
  mode: 'merge';
  added: Record<string, number>;
  updated: Record<string, number>;
  totalAdded: number;
  totalUpdated: number;
}

function getRecordTimestampMs(item: any): number {
  if (!item || typeof item !== 'object') return 0;
  const candidate = item.updatedAt || item.updated_at || item.paidAt || item.paid_at || item.createdAt || item.created_at;
  if (!candidate) return 0;
  const ms = Date.parse(String(candidate));
  return Number.isNaN(ms) ? 0 : ms;
}

export function mergeArrayCollection(params: {
  target: any[];
  incoming: any[] | null;
  keyFn?: (item: any) => string | null;
  shouldUpgradeExisting?: (current: any, incoming: any) => boolean;
}): { addedItems: any[]; updatedItems: any[] } {
  const addedItems: any[] = [];
  const updatedItems: any[] = [];
  if (!Array.isArray(params.incoming) || params.incoming.length === 0) {
    return { addedItems, updatedItems };
  }

  const keyGetter = params.keyFn || ((item: any) => (item?.id ? String(item.id) : null));
  const indexByKey = new Map<string, number>();
  params.target.forEach((item, idx) => {
    const k = keyGetter(item);
    if (k) indexByKey.set(k, idx);
  });

  for (const inc of params.incoming) {
    if (!inc || typeof inc !== 'object') continue;
    const key = keyGetter(inc);
    if (!key) continue;

    if (!indexByKey.has(key)) {
      params.target.push(inc);
      indexByKey.set(key, params.target.length - 1);
      addedItems.push(inc);
    } else if (params.shouldUpgradeExisting) {
      const idx = indexByKey.get(key)!;
      const cur = params.target[idx];
      if (params.shouldUpgradeExisting(cur, inc)) {
        params.target[idx] = { ...cur, ...inc };
        updatedItems.push(params.target[idx]);
      }
    }
  }

  return { addedItems, updatedItems };
}

export function shouldUpgradeBill(cur: any, inc: any): boolean {
  if (!cur || !inc) return false;
  // Never un-void an admin-voided bill
  if (cur.isVoidedByAdmin) return false;
  // Upgrade unpaid -> paid or waived if backup has paid/waived
  if (cur.status === 'unpaid' && (inc.status === 'paid' || inc.status === 'waived')) {
    return true;
  }
  return getRecordTimestampMs(inc) > getRecordTimestampMs(cur);
}

export function shouldUpgradeNewerTimestamp(cur: any, inc: any): boolean {
  return getRecordTimestampMs(inc) > getRecordTimestampMs(cur);
}
