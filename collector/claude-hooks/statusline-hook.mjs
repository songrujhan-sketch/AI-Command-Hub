#!/usr/bin/env node
/**
 * Claude Code 官方 statusLine 整合腳本
 * 接收 stdin JSON，更新 %USERPROFILE%\.ai-command-hub\claude-state.json，並輸出簡潔狀態列給終端機。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TRACKED_KEYS = [
  'five_hour',
  'seven_day',
  'seven_day_fable',
  'seven_day_duet',
  'fable',
  'duet'
];

function hasValidQuotaBucket(bucket) {
  return Boolean(
    bucket &&
    typeof bucket === 'object' &&
    (typeof bucket.used_percentage === 'number' || typeof bucket.remaining_percentage === 'number')
  );
}

/**
 * 合併既有與新傳入的 rate_limits：新 session 首輪尚未帶入有效額度時，保留上次有效快照。
 * 每個額度各自記錄收到時間 seen_at，舊快照才不會被當成最新資料。
 */
export function mergeRateLimits(existingRl = {}, incomingRl = {}, nowIso = new Date().toISOString()) {
  const prev = existingRl && typeof existingRl === 'object' ? existingRl : {};
  const next = incomingRl && typeof incomingRl === 'object' ? incomingRl : {};
  const merged = { ...prev };

  for (const k of TRACKED_KEYS) {
    if (hasValidQuotaBucket(next[k])) {
      merged[k] = { ...next[k], seen_at: nowIso };
    }
  }
  return merged;
}

function getStatePath() {
  const baseDir = path.join(os.homedir(), '.ai-command-hub');
  return { baseDir, statePath: path.join(baseDir, 'claude-state.json') };
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8').trim();
}

async function main() {
  const raw = await readStdin();
  if (!raw) return;

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return;
  }

  const { baseDir, statePath } = getStatePath();
  let existing = {};
  try {
    existing = JSON.parse(await fs.readFile(statePath, 'utf8'));
  } catch {
    existing = {};
  }

  const nowIso = new Date().toISOString();
  const mergedRateLimits = mergeRateLimits(existing.rate_limits, payload.rate_limits, nowIso);
  const nextState = {
    ...existing,
    source_host: os.hostname(),
    updated_at: nowIso,
    session_id: payload.session_id || existing.session_id || 'local',
    model: payload.model?.display_name || payload.model?.id || existing.model || '',
    rate_limits: mergedRateLimits
  };

  try {
    await fs.mkdir(baseDir, { recursive: true });
    await fs.writeFile(statePath, JSON.stringify(nextState, null, 2), 'utf8');
  } catch {
    // statusLine 不可因本機寫檔失敗而中斷終端顯示
  }

  const parts = [];
  if (nextState.model) parts.push(nextState.model);
  const ctxPct = payload.context_window?.used_percentage;
  if (typeof ctxPct === 'number') parts.push(`ctx ${Math.round(ctxPct)}%`);
  const fiveUsed = mergedRateLimits?.five_hour?.used_percentage;
  if (typeof fiveUsed === 'number') parts.push(`5h rem ${Math.round(100 - fiveUsed)}%`);
  const weekUsed = mergedRateLimits?.seven_day?.used_percentage;
  if (typeof weekUsed === 'number') parts.push(`7d rem ${Math.round(100 - weekUsed)}%`);

  if (parts.length > 0) {
    process.stdout.write(parts.join(' | '));
  }
}

const currentFile = path.resolve(fileURLToPath(import.meta.url));
if (process.argv[1] && path.resolve(process.argv[1]) === currentFile) {
  main();
}
