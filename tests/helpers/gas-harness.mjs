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

/** 用記憶體試算表執行真正的 gas/Code.gs（只用假資料）。 */
export function createGas({ lockAvailable = true } = {}) {
  const raw = {};
  const calls = [];
  // Google Sheets 會把開頭的單引號當成「純文字」標記，讀回時不含單引號
  const read = (v) => (typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v);
  const sheets = {};
  for (const [name, headers] of Object.entries(HEADERS)) {
    const grid = [headers.slice()];
    if (name === 'config') {
      for (const row of DEFAULT_CONFIG_ROWS) grid.push([...row]);
    }
    raw[name] = grid;
    sheets[name] = {
      getLastRow: () => grid.length,
      getLastColumn: () => headers.length,
      appendRow: (r) => { grid.push([...r]); },
      getRange: (row, _col, n) => ({
        getValues: () => grid.slice(row - 1, row - 1 + n).map((r) => r.map(read)),
        setValues: (v) => { grid[row - 1] = [...v[0]]; }
      })
    };
  }
  const ctx = {
    Utilities: { formatDate: (d) => d.toISOString() },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'test-token' }) },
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
    raw,
    containsSuspectedPhi: (t) => ctx.containsSuspectedPhi(t),
    get: (params = {}) => JSON.parse(ctx.doGet({ parameter: { token: 'test-token', ...params } })),
    post: (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ token: 'test-token', ...body }) } })),
    rows: (name = 'status_feed') => raw[name].slice(1).map((r) => Object.fromEntries(HEADERS[name].map((h, i) => [h, read(r[i])])))
  };
}
