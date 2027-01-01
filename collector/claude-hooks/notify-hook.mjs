#!/usr/bin/env node
/**
 * Claude Code 官方 Stop / Notification / UserPromptSubmit Hook 腳本
 * 更新 %USERPROFILE%\.ai-command-hub\claude-sessions\<session_id>.json（含 PHI 過濾）。
 * 每個對話各用一個檔案，多個對話同時進行才不會互相覆蓋。
 * 用法：node notify-hook.mjs --event notification|stop|prompt
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sanitizeSummary } from '../phi-guard.mjs';

// 只有這些通知需要使用者處理；idle_prompt、auth_success 等不算「等你回覆」
const WAITING_NOTIFICATIONS = ['permission_prompt', 'elicitation_dialog', 'agent_needs_input'];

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

  const notificationType = hookPayload.notification_type;
  if (eventType === 'notification' && notificationType && !WAITING_NOTIFICATIONS.includes(notificationType)) {
    return;
  }

  const cwdName = hookPayload.cwd ? path.basename(hookPayload.cwd) : 'Claude Code';
  // 背景工具在暫存資料夾（Temp/te-side-xxxx）開的對話，不是使用者的對話，不回報
  if (cwdName.startsWith('te-side-')) return;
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

  const sessionId = String(hookPayload.session_id || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
  const sessionsDir = path.join(os.homedir(), '.ai-command-hub', 'claude-sessions');
  await fs.mkdir(sessionsDir, { recursive: true });
  await fs.writeFile(path.join(sessionsDir, `${sessionId}.json`), JSON.stringify({
    source_host: os.hostname(),
    status,
    summary: sanitizeSummary(defaultMsg, 100) || 'Claude 狀態更新（詳細內容已依隱私規則略過）',
    updated_at: new Date().toISOString()
  }, null, 2), 'utf8');
}

main().catch(() => {
  // Hook 失敗不應阻擋 Claude Code 主流程
  process.exit(0);
});
