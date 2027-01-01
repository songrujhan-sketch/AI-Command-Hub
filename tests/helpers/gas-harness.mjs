import { createHash } from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';

const HEADERS = {
  status_feed: ['id', 'ai_id', 'display_name', 'status', 'summary', 'updated_at', 'source_host', 'action_url', 'task_ref', 'archived'],
  quota_snapshot: ['key', 'provider', 'bucket', 'label', 'remaining_pct', 'reset_at', 'updated_at', 'source_host', 'note'],
  config: ['ai_id', 'display_name', 'enabled', 'track_quota', 'icon_color', 'app_scheme', 'notes']
};

const DEFAULT_CONFIG_ROWS = [
  ['claude', 'Claude', 'TRUE', 'TRUE', '#D97757', 'claude://', ''],
  ['duet', 'Duet', 'TRUE', 'FALSE', '#7C83FD', 'claude://', ''],
  ['agy', 'AGY', 'TRUE', 'TRUE', '#38BDF8', '', ''],
  ['gemini', 'Gemini App', 'TRUE', 'FALSE', '#4ADE80', 'googlegemini://', ''],
  ['muse', 'Muse', 'TRUE', 'FALSE', '#F472B6', '', '']
];

function makeIterator(items) {
  let idx = 0;
  return {
    hasNext: () => idx < items.length,
    next: () => items[idx++]
  };
}

function makeDriveFolder(spec = {}) {
  const folders = spec.folders || {};
  const files = (spec.files || []).map((f) => ({
    getId: () => f.id || f.name,
    getName: () => f.name,
    getMimeType: () => f.mimeType || 'text/markdown',
    getSize: () => (f.content ? Buffer.byteLength(f.content, 'utf8') : 0),
    getLastUpdated: () => new Date(f.mtimeMs ?? Date.now()),
    getBlob: () => {
      if (f.forbidRead) throw new Error(`SHOULD_NOT_READ_BLOB:${f.name}`);
      f.reads = (f.reads || 0) + 1;
      return { getDataAsString: () => String(f.content || '') };
    }
  }));
  return {
    getFoldersByName: (name) => makeIterator(folders[name] ? [makeDriveFolder(folders[name])] : []),
    getFiles: () => makeIterator(files)
  };
}

/** 用記憶體試算表執行真正的 gas/Code.gs（只用假資料）。 */
export function createGas({ lockAvailable = true, scriptProperties = {}, driveFolders = {}, omitFromActorHeader = false } = {}) {
  const raw = {};
  const calls = [];
  const triggers = [];
  const props = { HUB_TOKEN: 'test-token', ...scriptProperties };
  // Google Sheets 會把開頭的單引號當成「純文字」標記，讀回時不含單引號
  const read = (v) => (typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v);
  const sheets = {};
  for (const [name, baseHeaders] of Object.entries(HEADERS)) {
    const headers = name === 'status_feed' && omitFromActorHeader
      ? baseHeaders.slice()
      : name === 'status_feed'
        ? [...baseHeaders, 'from_actor']
        : baseHeaders.slice();
    const grid = [headers.slice()];
    if (name === 'config') {
      for (const row of DEFAULT_CONFIG_ROWS) grid.push([...row]);
    }
    raw[name] = grid;
    sheets[name] = {
      getLastRow: () => grid.length,
      getLastColumn: () => grid[0].length,
      appendRow: (r) => { grid.push([...r]); },
      getRange: (row, col, n) => ({
        getValues: () => grid.slice(row - 1, row - 1 + n).map((r) => r.map(read)),
        setValues: (v) => { calls.push('write'); grid[row - 1] = [...v[0]]; },
        setValue: (v) => {
          while (grid[row - 1].length < col) grid[row - 1].push('');
          grid[row - 1][col - 1] = v;
        }
      })
    };
  }
  const cache = new Map();
  const ctx = {
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cache.has(k) ? cache.get(k) : null),
        put: (k, v) => {
          if (Buffer.byteLength(v, 'utf8') > 100 * 1024) throw new Error('Argument too large');
          cache.set(k, v);
        },
        remove: (k) => { cache.delete(k); }
      })
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      formatDate: (d) => d.toISOString(),
      computeDigest: (_alg, str) => {
        const buf = createHash('sha256').update(String(str), 'utf8').digest();
        return Array.from(buf, (b) => (b > 127 ? b - 256 : b));
      }
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null)
      })
    },
    DriveApp: {
      getFolderById: (id) => {
        if (!driveFolders[id]) throw new Error(`Folder not found: ${id}`);
        return makeDriveFolder(driveFolders[id]);
      }
    },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => {
        const idx = triggers.indexOf(t);
        if (idx !== -1) triggers.splice(idx, 1);
      },
      newTrigger: (fnName) => ({
        timeBased: () => ({
          everyMinutes: (mins) => ({
            create: () => {
              const t = { getHandlerFunction: () => fnName, minutes: mins };
              triggers.push(t);
              return t;
            }
          })
        })
      })
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => t }) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets[n] || null }),
      flush: () => calls.push('flush')
    },
    LockService: { getScriptLock: () => ({ tryLock: () => { calls.push('lock'); return lockAvailable; }, waitLock: () => { calls.push('lock'); if (!lockAvailable) throw new Error('timeout'); }, releaseLock: () => calls.push('release') }) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../../gas/Code.gs', import.meta.url), 'utf8'), ctx);
  return {
    calls,
    cache,
    raw,
    triggers,
    containsSuspectedPhi: (t) => ctx.containsSuspectedPhi(t),
    get: (params = {}) => JSON.parse(ctx.doGet({ parameter: { token: 'test-token', ...params } })),
    post: (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ token: 'test-token', ...body }) } })),
    syncTaskQueueFromDrive: () => JSON.parse(JSON.stringify(ctx.syncTaskQueueFromDrive())),
    setupCloudTaskQueueTrigger: () => JSON.parse(JSON.stringify(ctx.setupCloudTaskQueueTrigger())),
    rows: (name = 'status_feed') => raw[name].slice(1).map((r) => Object.fromEntries(HEADERS[name].map((h, i) => [h, read(r[i])])))
  };
}
