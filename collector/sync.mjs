#!/usr/bin/env node
/**
 * AI Command Hub — Windows 本機同步採集器
 * 用法：
 *   node collector/sync.mjs --dry-run
 *   node collector/sync.mjs --config %USERPROFILE%\.ai-command-hub\config.json
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { collectAgyUsage } from './parsers/agy-usage.mjs';
import { collectTaskQueue } from './parsers/task-queue.mjs';
import { readClaudeLocalState } from './parsers/claude-local.mjs';
import { collectCodexStub } from './parsers/codex-stub.mjs';
import { normalizeHost } from './host-utils.mjs';
import { planSync, commitSent, commitArchived, forget, loadState, saveState } from './sync-state.mjs';

function parseArgs(argv) {
  const args = { dryRun: false, configPath: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') {
      args.dryRun = true;
    } else if (a === '--config' && argv[i + 1]) {
      args.configPath = argv[i + 1];
      i += 1;
    }
  }
  if (!args.configPath) {
    args.configPath = path.join(os.homedir(), '.ai-command-hub', 'config.json');
  }
  return args;
}

async function loadConfig(configPath) {
  const defaultConfig = {
    gasUrl: '',
    token: '',
    hostName: os.hostname(),
    taskQueueDir: process.env.AI_TASKQUEUE || '',
    claudeStatePath: path.join(os.homedir(), '.ai-command-hub', 'claude-state.json'),
    syncStatePath: path.join(os.homedir(), '.ai-command-hub', 'sync-state.json'),
    maxDoneAgeHours: 72,
    codexEnabled: false,
    scanTaskQueue: false, // 任務匣由 GAS 雲端排程掃描，電腦關機也會更新
    hostAliases: {}
  };

  try {
    const raw = await fs.readFile(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      ...defaultConfig,
      ...parsed,
      taskQueueDir: parsed.taskQueueDir || defaultConfig.taskQueueDir
    };
  } catch {
    return defaultConfig;
  }
}

// 設定檔仍是範本的佔位文字時要明講，否則排程會一直失敗卻看不出原因
const isConfigured = (cfg) => /^https:\/\/script\.google\.com\/macros\/s\/(?!YOUR_)[^<>]+\/exec/.test(cfg.gasUrl)
  && Boolean(cfg.token) && !/^(<|REPLACE_)/.test(cfg.token);

// 重試也不會成功的錯誤
const PERMANENT_ERRORS = new Set(['UNAUTHORIZED', 'NOT_FOUND', 'UNKNOWN_ACTION', 'INVALID_JSON', 'MISSING_STATUS_SHEET', 'MISSING_QUOTA_SHEET']);

async function postToGas(gasUrl, bodyObj) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    try {
      const res = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(bodyObj),
        signal: AbortSignal.timeout(25000) // GAS 等 Lock 最多 10 秒，再加冷啟動
      });
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(`GAS 回傳非 JSON (HTTP ${res.status}): ${text.slice(0, 120)}`);
      }
      if (!res.ok || !json?.ok) {
        const err = new Error(`GAS 請求失敗 (${json?.error || res.status})`);
        err.code = json?.error;
        throw err;
      }
      return json;
    } catch (err) {
      lastErr = err;
      if (PERMANENT_ERRORS.has(err.code)) break;
    }
  }
  throw lastErr;
}

export async function runSync(options = {}) {
  const nowIso = new Date().toISOString();
  const cfg = await loadConfig(options.configPath);
  const hostAliases = cfg.hostAliases || {};
  const hostName = normalizeHost(cfg.hostName || os.hostname(), hostAliases) || os.hostname();

  const scanTaskQueue = cfg.scanTaskQueue === true;
  const [agyResult, taskResult, claudeResult, codexResult] = await Promise.all([
    collectAgyUsage(hostName, nowIso),
    scanTaskQueue
      ? collectTaskQueue(cfg.taskQueueDir, hostName, {
          includeCodex: Boolean(cfg.codexEnabled),
          maxDoneAgeHours: cfg.maxDoneAgeHours,
          hostAliases
        })
      : Promise.resolve({ items: [], warnings: [], seenIds: new Set(), complete: false }),
    readClaudeLocalState(cfg.claudeStatePath, hostName, nowIso, cfg.maxDoneAgeHours, hostAliases),
    collectCodexStub({ enabled: Boolean(cfg.codexEnabled) })
  ]);

  const quotas = [
    ...agyResult.quotas,
    ...claudeResult.quotas,
    ...codexResult.quotas
  ];

  const items = [
    ...taskResult.items,
    ...claudeResult.items,
    ...codexResult.items
  ];

  const warnings = [...taskResult.warnings];
  if (agyResult.error) warnings.push(`AGY 額度讀取異常：${agyResult.error}`);

  const plan = planSync(await loadState(cfg.syncStatePath), items, {
    seenIds: taskResult.seenIds,
    complete: { taskq: taskResult.complete, claude: claudeResult.complete },
    nowIso
  });

  if (options.dryRun) {
    return {
      mode: 'dry-run',
      hostName,
      generatedAt: nowIso,
      quotasCount: quotas.length,
      itemsCount: items.length,
      quotas,
      items,
      changedIds: plan.toSend.map((i) => i.id),
      archiveIds: plan.toArchive.map((a) => a.id),
      warnings
    };
  }

  if (!isConfigured(cfg)) {
    throw new Error(`gasUrl 或 token 尚未填寫（或仍是範本文字），請先設定 ${options.configPath}`);
  }

  const results = {};
  if (quotas.length > 0) {
    results.quotas = await postToGas(cfg.gasUrl, {
      action: 'upsert_quotas',
      token: cfg.token,
      quotas
    });
    for (const r of results.quotas.rejected || []) warnings.push(`雲端拒絕疑似含 PHI 的額度：${quotas[r.index]?.key}`);
  }

  let state = plan.state;
  if (plan.toSend.length > 0) {
    results.status = await postToGas(cfg.gasUrl, {
      action: 'upsert_status',
      token: cfg.token,
      items: plan.toSend
    });
    const rejected = results.status.rejected || [];
    for (const r of rejected) warnings.push(`雲端拒絕疑似含 PHI 的項目：${plan.toSend[r.index]?.id}`);
    state = commitSent(state, plan.toSend, rejected);
  }
  await saveState(cfg.syncStatePath, state);

  let archivedCount = 0;
  for (const { id, status } of plan.toArchive) {
    let skipped = false;
    try {
      const res = await postToGas(cfg.gasUrl, {
        action: 'mark_status',
        token: cfg.token,
        id,
        archived: true,
        if_status: status
      });
      skipped = Boolean(res.skipped);
    } catch (err) {
      if (err.code !== 'NOT_FOUND') throw err; // Sheet 上已經沒有這一列，視為完成
    }
    state = skipped ? forget(state, id) : commitArchived(state, id, nowIso);
    if (!skipped) archivedCount += 1;
    await saveState(cfg.syncStatePath, state);
  }

  return {
    mode: 'live',
    hostName,
    generatedAt: nowIso,
    quotasCount: quotas.length,
    itemsCount: items.length,
    sentCount: plan.toSend.length,
    archivedCount,
    results,
    warnings
  };
}

const isDirectRun = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isDirectRun || process.argv[1]?.endsWith('sync.mjs')) {
  const args = parseArgs(process.argv.slice(2));
  runSync(args)
    .then((summary) => {
      console.log(JSON.stringify(summary, null, 2));
    })
    .catch((err) => {
      console.error(`[AI-Command-Hub] 同步失敗: ${err?.message || err}`);
      process.exit(1);
    });
}
