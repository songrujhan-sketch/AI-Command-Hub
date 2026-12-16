#!/usr/bin/env node
/**
 * Claude Code 官方 Stop / Notification / UserPromptSubmit Hook 腳本
 * 更新 %USERPROFILE%\.ai-command-hub\claude-state.json 的對話狀態（含 PHI 過濾）。
 * 用法：node notify-hook.mjs --event notification|stop|prompt
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sanitizeSummary } from '../phi-guard.mjs';

function parseEventArg() {
  const idx = process.argv.indexOf('--event');
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1].toLowerCase();
  }
  return 'notification';
}

async function readStdinSafe() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8').trim();
}

async function main() {
  const eventType = parseEventArg();
  const raw = await readStdinSafe();
  let hookPayload = {};
  if (raw) {
    try {
      hookPayload = JSON.parse(raw);
    } catch {
      hookPayload = {};
    }
  }

  const baseDir = path.join(os.homedir(), '.ai-command-hub');
  const statePath = path.join(baseDir, 'claude-state.json');

  let existing = {};
  try {
    existing = JSON.parse(await fs.readFile(statePath, 'utf8'));
  } catch {
    existing = {};
  }

  const cwdName = hookPayload.cwd ? path.basename(hookPayload.cwd) : 'Claude Code';
  let status = 'waiting';
  let defaultMsg = `${cwdName} 等待你的回覆`;

  if (eventType === 'prompt') {
    status = 'in_progress';
    defaultMsg = `${cwdName} 處理指令中`;
  } else if (eventType === 'stop') {
    status = 'done';
    defaultMsg = `${cwdName} 已完成本輪回應`;
  } else if (eventType === 'notification') {
    status = 'waiting';
    defaultMsg = hookPayload.message || `${cwdName} 需要你的確認或輸入`;
  }

  const safeSummary = sanitizeSummary(defaultMsg, 100) || `${cwdName} 狀態更新（詳細內容已依隱私規則略過）`;
  const nowIso = new Date().toISOString();

  const nextState = {
    ...existing,
    source_host: os.hostname(),
    updated_at: nowIso,
    latest_status: {
      session_id: hookPayload.session_id || existing.session_id || 'local',
      status,
      summary: safeSummary,
      updated_at: nowIso
    }
  };

  await fs.mkdir(baseDir, { recursive: true });
  await fs.writeFile(statePath, JSON.stringify(nextState, null, 2), 'utf8');
}

main().catch(() => {
  // Hook 失敗不應阻擋 Claude Code 主流程
  process.exit(0);
});
