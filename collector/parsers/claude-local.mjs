import fs from 'node:fs/promises';
import path from 'node:path';
import { sanitizeSummary } from '../phi-guard.mjs';
import { normalizeHost } from '../host-utils.mjs';

function toIsoReset(val) {
  if (val === undefined || val === null || val === '') return '';
  if (typeof val === 'number' && Number.isFinite(val)) {
    const ms = val < 1e12 ? val * 1000 : val;
    return new Date(ms).toISOString();
  }
  const parsed = Date.parse(String(val));
  return Number.isNaN(parsed) ? '' : new Date(parsed).toISOString();
}

function extractRemainingPct(bucket) {
  if (!bucket || typeof bucket !== 'object') return null;
  if (typeof bucket.remaining_percentage === 'number' && Number.isFinite(bucket.remaining_percentage)) {
    return Math.max(0, Math.min(100, Math.round(bucket.remaining_percentage)));
  }
  if (typeof bucket.used_percentage === 'number' && Number.isFinite(bucket.used_percentage)) {
    return Math.max(0, Math.min(100, Math.round(100 - bucket.used_percentage)));
  }
  return null;
}

const QUOTA_SPECS = [
  {
    key: 'claude_5h',
    bucket: '5h',
    label: '目前工作階段',
    note: 'Claude Code statusLine snapshot',
    pick: (rl) => rl.five_hour
  },
  {
    key: 'claude_7d',
    bucket: 'weekly',
    label: '每週 · 所有模型',
    note: 'Claude Code statusLine snapshot',
    pick: (rl) => rl.seven_day
  },
  {
    key: 'claude_duet_7d',
    bucket: 'weekly',
    label: '每週 · Duet / Fable',
    note: 'Claude Duet / Fable weekly quota',
    pick: (rl) => rl.seven_day_fable || rl.seven_day_duet || rl.fable || rl.duet
  }
];

async function readQuotas(statePath, hostName, nowMs) {
  let data;
  try {
    data = JSON.parse(await fs.readFile(statePath, 'utf8'));
  } catch {
    return [];
  }

  const quotas = [];
  for (const spec of QUOTA_SPECS) {
    const bucket = spec.pick(data?.rate_limits || {});
    const pct = extractRemainingPct(bucket);
    // 沒有收到時間就無法判斷新舊，不上傳
    if (pct === null || !bucket.seen_at) continue;
    const resetAt = toIsoReset(bucket.resets_at);
    // 已過重置時間，舊百分比不再有意義
    if (resetAt && Date.parse(resetAt) <= nowMs) continue;
    quotas.push({
      key: spec.key,
      provider: 'claude',
      bucket: spec.bucket,
      label: spec.label,
      remaining_pct: pct,
      reset_at: resetAt,
      updated_at: bucket.seen_at,
      source_host: data.source_host || hostName,
      note: spec.note
    });
  }
  return quotas;
}

async function readSessions(sessionsDir, hostName, nowMs, maxAgeHours, hostAliases = {}) {
  let names;
  try {
    names = (await fs.readdir(sessionsDir)).filter((n) => n.endsWith('.json'));
  } catch {
    return { items: [], complete: false };
  }

  const items = [];
  let complete = true;
  for (const name of names) {
    let data;
    try {
      data = JSON.parse(await fs.readFile(path.join(sessionsDir, name), 'utf8'));
    } catch {
      complete = false; // 可能剛好在寫入，下次同步再讀
      continue;
    }
    if (nowMs - Date.parse(data.updated_at) > maxAgeHours * 3600000) continue;
    const summary = sanitizeSummary(data.summary, 110);
    if (!summary || !['waiting', 'in_progress', 'done'].includes(data.status)) continue;

    const host = normalizeHost(data.source_host || hostName, hostAliases) || hostName;
    const sessionId = path.basename(name, '.json');
    items.push({
      id: `claude_${host}_${sessionId}`.slice(0, 64),
      ai_id: 'claude',
      display_name: 'Claude',
      status: data.status,
      item_kind: 'chat',
      from_actor: '',
      summary,
      updated_at: data.updated_at,
      source_host: host,
      action_url: 'claude://',
      task_ref: `claude_code:${host}:${sessionId}`
    });
  }
  return { items, complete };
}

/**
 * 解析官方 Claude Code statusLine（claude-state.json）與 Hooks（claude-sessions/）產生的本機檔案。
 * 絕不讀取瀏覽器 Cookie、OAuth token 或 .env。
 * @param {string} statePath claude-state.json 路徑；claude-sessions/ 在同一個資料夾
 * @param {string} hostName
 * @param {string} [nowIso]
 * @param {number} [maxAgeHours=72] 超過這個時間沒有動靜的對話不再回報
 */
export async function readClaudeLocalState(statePath, hostName, nowIso = new Date().toISOString(), maxAgeHours = 72, hostAliases = {}) {
  if (!statePath) return { quotas: [], items: [], complete: false };
  const nowMs = Date.parse(nowIso);
  const resolvedHost = normalizeHost(hostName, hostAliases) || hostName;
  const quotas = await readQuotas(statePath, resolvedHost, nowMs);
  const sessionsDir = path.join(path.dirname(statePath), 'claude-sessions');
  return { quotas, ...await readSessions(sessionsDir, resolvedHost, nowMs, maxAgeHours, hostAliases) };
}
