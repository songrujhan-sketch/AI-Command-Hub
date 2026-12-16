import fs from 'node:fs/promises';
import { sanitizeSummary } from '../phi-guard.mjs';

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

/**
 * 解析本機 claude-state.json（由官方 Claude Code statusLine / Hooks 產生）。
 * 絕不讀取瀏覽器 Cookie、OAuth token 或 .env。
 * @param {string} statePath
 * @param {string} hostName
 * @param {string} [nowIso]
 */
export async function readClaudeLocalState(statePath, hostName, nowIso = new Date().toISOString()) {
  if (!statePath) return { quotas: [], items: [] };

  let raw;
  try {
    raw = await fs.readFile(statePath, 'utf8');
  } catch {
    return { quotas: [], items: [] };
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { quotas: [], items: [] };
  }

  const stateUpdatedAt = data.updated_at || nowIso;
  const host = data.source_host || hostName;
  const quotas = [];

  const rl = data.rate_limits || {};
  const fiveHourPct = extractRemainingPct(rl.five_hour);
  if (fiveHourPct !== null) {
    quotas.push({
      key: 'claude_5h',
      provider: 'claude',
      bucket: '5h',
      label: '目前工作階段',
      remaining_pct: fiveHourPct,
      reset_at: toIsoReset(rl.five_hour?.resets_at),
      updated_at: stateUpdatedAt,
      source_host: host,
      note: 'Claude Code statusLine snapshot'
    });
  }

  const sevenDayPct = extractRemainingPct(rl.seven_day);
  if (sevenDayPct !== null) {
    quotas.push({
      key: 'claude_7d',
      provider: 'claude',
      bucket: 'weekly',
      label: '每週 · 所有模型',
      remaining_pct: sevenDayPct,
      reset_at: toIsoReset(rl.seven_day?.resets_at),
      updated_at: stateUpdatedAt,
      source_host: host,
      note: 'Claude Code statusLine snapshot'
    });
  }

  const duetBucket = rl.seven_day_fable || rl.seven_day_duet || rl.fable || rl.duet;
  const duetPct = extractRemainingPct(duetBucket);
  if (duetPct !== null) {
    quotas.push({
      key: 'claude_duet_7d',
      provider: 'claude',
      bucket: 'weekly',
      label: '每週 · Duet / Fable',
      remaining_pct: duetPct,
      reset_at: toIsoReset(duetBucket?.resets_at),
      updated_at: stateUpdatedAt,
      source_host: host,
      note: 'Claude Duet / Fable weekly quota'
    });
  }

  const items = [];
  if (data.latest_status && data.latest_status.summary) {
    const safeSummary = sanitizeSummary(data.latest_status.summary, 110);
    if (safeSummary) {
      const st = ['waiting', 'in_progress', 'done'].includes(data.latest_status.status)
        ? data.latest_status.status
        : 'waiting';
      const sessionId = String(data.latest_status.session_id || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
      items.push({
        id: `claude_${host}_${sessionId}`.slice(0, 64),
        ai_id: 'claude',
        display_name: 'Claude',
        status: st,
        summary: safeSummary,
        updated_at: data.latest_status.updated_at || stateUpdatedAt,
        source_host: host,
        action_url: 'claude://',
        task_ref: `claude_code:${sessionId}`,
        archived: false
      });
    }
  }

  return { quotas, items };
}
