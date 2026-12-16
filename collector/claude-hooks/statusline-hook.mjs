#!/usr/bin/env node
/**
 * Claude Code 官方 statusLine 整合腳本
 * 接收 stdin JSON，更新 %USERPROFILE%\.ai-command-hub\claude-state.json，並輸出簡潔狀態列給終端機。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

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
  const nextState = {
    ...existing,
    source_host: os.hostname(),
    updated_at: nowIso,
    session_id: payload.session_id || existing.session_id || 'local',
    model: payload.model?.display_name || payload.model?.id || existing.model || '',
    rate_limits: payload.rate_limits || existing.rate_limits || {}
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
  const fiveUsed = payload.rate_limits?.five_hour?.used_percentage;
  if (typeof fiveUsed === 'number') parts.push(`5h rem ${Math.round(100 - fiveUsed)}%`);
  const weekUsed = payload.rate_limits?.seven_day?.used_percentage;
  if (typeof weekUsed === 'number') parts.push(`7d rem ${Math.round(100 - weekUsed)}%`);

  if (parts.length > 0) {
    process.stdout.write(parts.join(' | '));
  }
}

main();
