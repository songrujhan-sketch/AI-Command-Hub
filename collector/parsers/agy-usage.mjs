import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const BUCKET_MAP = {
  'gemini-5h': {
    key: 'agy_gemini_5h',
    bucket: '5h',
    label: 'AGY Gemini (5h)',
    note: 'Gemini 4 Neon / Carbon / Hydrogen'
  },
  'gemini-weekly': {
    key: 'agy_gemini_weekly',
    bucket: 'weekly',
    label: 'AGY Gemini (7d)',
    note: 'Weekly quota'
  },
  '3p-5h': {
    key: 'agy_3p_5h',
    bucket: '5h',
    label: 'AGY Claude/GPT (5h)',
    note: 'Claude Opus/Sonnet 5.5 on AGY'
  },
  '3p-weekly': {
    key: 'agy_3p_weekly',
    bucket: 'weekly',
    label: 'AGY Claude/GPT (7d)',
    note: 'Weekly quota'
  }
};

/**
 * 解析 `agy usage --json` 輸出字串為標準 quota 陣列。
 * @param {string} jsonString
 * @param {string} hostName
 * @param {string} [nowIso]
 * @returns {Array<object>}
 */
export function parseAgyUsageOutput(jsonString, hostName, nowIso = new Date().toISOString()) {
  if (!jsonString || !String(jsonString).trim()) {
    return [];
  }
  const parsed = JSON.parse(jsonString);
  const groups = parsed?.command?.data?.groups;
  if (!Array.isArray(groups)) {
    return [];
  }

  const results = [];
  for (const group of groups) {
    const buckets = Array.isArray(group?.buckets) ? group.buckets : [];
    for (const bucket of buckets) {
      const meta = BUCKET_MAP[bucket?.id];
      if (!meta) continue;

      const frac = Number(bucket.remaining_fraction);
      const remainingPct = Number.isFinite(frac)
        ? Math.max(0, Math.min(100, Math.round(frac * 100)))
        : null;

      results.push({
        key: meta.key,
        provider: 'agy',
        bucket: meta.bucket,
        label: meta.label,
        remaining_pct: remainingPct,
        reset_at: bucket.reset_time ? String(bucket.reset_time) : '',
        updated_at: nowIso,
        source_host: hostName,
        note: meta.note
      });
    }
  }
  return results;
}

/**
 * 在本機呼叫官方 `agy usage --json` 取得即時額度。
 * @param {string} hostName
 * @param {string} [nowIso]
 * @returns {Promise<{ quotas: Array<object>, error: string | null }>}
 */
export async function collectAgyUsage(hostName, nowIso = new Date().toISOString()) {
  try {
    const cmd = process.platform === 'win32' ? 'cmd.exe' : 'agy';
    const args = process.platform === 'win32' ? ['/d', '/s', '/c', 'agy usage --json'] : ['usage', '--json'];
    const { stdout } = await execFileAsync(cmd, args, {
      timeout: 15000,
      windowsHide: true
    });
    const quotas = parseAgyUsageOutput(stdout, hostName, nowIso);
    return { quotas, error: null };
  } catch (err) {
    return { quotas: [], error: err?.message || 'agy usage execution failed' };
  }
}
