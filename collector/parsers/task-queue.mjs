import fs from 'node:fs/promises';
import path from 'node:path';
import { checkPhi, sanitizeSummary } from '../phi-guard.mjs';

const FOLDER_STATUS_MAP = {
  '01_inbox': { status: 'waiting', prefix: '[待領任務] ' },
  '02_in_progress': { status: 'in_progress', prefix: '[執行中] ' },
  '03_done': { status: 'done', prefix: '[已完成] ' }
};

/**
 * 解析 TASK_TEMPLATE.md 格式的 YAML frontmatter 與標題。
 * @param {string} content
 * @param {string} fileName
 * @param {'01_inbox'|'02_in_progress'|'03_done'} folderName
 * @param {{ includeCodex?: boolean, mtimeIso?: string }} [options]
 */
export function parseTaskMarkdown(content, fileName, folderName, options = {}) {
  const folderMeta = FOLDER_STATUS_MAP[folderName];
  if (!folderMeta) return null;
  if (!fileName.toLowerCase().endsWith('.md') || fileName.includes('.bak')) {
    return null;
  }
  if (folderName === '03_done' && !fileName.toLowerCase().endsWith('_result.md')) {
    return null;
  }

  const raw = String(content || '');
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const fm = {};
  if (fmMatch) {
    for (const line of fmMatch[1].split(/\r?\n/)) {
      const cleaned = line.replace(/\s+#.*$/, '').trim();
      const idx = cleaned.indexOf(':');
      if (idx === -1) continue;
      const k = cleaned.slice(0, idx).trim().toLowerCase();
      const v = cleaned.slice(idx + 1).trim();
      fm[k] = v;
    }
  }

  const toVal = String(fm.to || '').toLowerCase();
  const fromVal = String(fm.from || '').toLowerCase();

  // 停用的 Codex 舊單預設略過
  if (toVal === 'codex' && !options.includeCodex) {
    return null;
  }

  let aiId = 'agy';
  let displayName = 'AGY';
  if (toVal === 'claude' || (folderName === '03_done' && fromVal === 'claude' && !toVal)) {
    aiId = 'claude';
    displayName = 'Claude';
  } else if (toVal === 'codex') {
    aiId = 'codex';
    displayName = 'Codex';
  } else if (toVal === 'gemini' || toVal === 'antigravity') {
    aiId = 'agy';
    displayName = 'AGY';
  }

  const bodyWithoutFm = fmMatch ? raw.slice(fmMatch[0].length) : raw;
  const titleMatch = bodyWithoutFm.match(/^#\s+(.+)$/m);
  const rawTitle = titleMatch ? titleMatch[1].trim() : fileName.replace(/(_result)?\.md$/i, '');

  const phiWhole = checkPhi(`${rawTitle}\n${fm.host || ''}`);
  if (!phiWhole.safe) {
    return { phiBlocked: true, reason: phiWhole.reason, fileName };
  }

  const summary = sanitizeSummary(`${folderMeta.prefix}${rawTitle}`, 110);
  if (summary === null) {
    return { phiBlocked: true, reason: '摘要觸發 PHI 防護', fileName };
  }

  const updatedAt = parseTaskTimestamp(fm.created_at, options.mtimeIso);
  const taskRef = `taskq:${fileName.replace(/(_result)?\.md$/i, '')}`;

  return {
    id: `tq_${taskRef.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)}`,
    ai_id: aiId,
    display_name: displayName,
    status: folderMeta.status,
    summary,
    updated_at: updatedAt,
    source_host: fm.host || options.hostName || '',
    action_url: '',
    task_ref: taskRef,
    archived: false
  };
}

function parseTaskTimestamp(createdAt, fallbackIso) {
  if (createdAt) {
    const normalized = createdAt.replace(' ', 'T');
    const candidate = /[+-]\d{2}:\d{2}|Z$/i.test(normalized)
      ? normalized
      : `${normalized}:00+08:00`;
    if (!Number.isNaN(Date.parse(candidate))) {
      return candidate;
    }
  }
  return fallbackIso || new Date().toISOString();
}

/**
 * 掃描本機 / Google Drive 同步的 AI_TaskQueue 目錄。
 * @param {string} taskQueueDir
 * @param {string} hostName
 * @param {{ includeCodex?: boolean, maxDoneAgeHours?: number }} [options]
 */
export async function collectTaskQueue(taskQueueDir, hostName, options = {}) {
  const items = [];
  const warnings = [];
  if (!taskQueueDir) return { items, warnings };

  const maxDoneAgeMs = (options.maxDoneAgeHours ?? 72) * 60 * 60 * 1000;
  const nowMs = Date.now();

  for (const folderName of ['01_inbox', '02_in_progress', '03_done']) {
    const dirPath = path.join(taskQueueDir, folderName);
    let entries;
    try {
      entries = await fs.readdir(dirPath, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!entry.name.toLowerCase().endsWith('.md') || entry.name.includes('.bak')) continue;
      if (folderName === '03_done' && !entry.name.toLowerCase().endsWith('_result.md')) continue;

      const fullPath = path.join(dirPath, entry.name);
      try {
        const stat = await fs.stat(fullPath);
        if (folderName === '03_done' && nowMs - stat.mtimeMs > maxDoneAgeMs) {
          continue;
        }
        const content = await fs.readFile(fullPath, 'utf8');
        const parsed = parseTaskMarkdown(content, entry.name, folderName, {
          includeCodex: Boolean(options.includeCodex),
          mtimeIso: stat.mtime.toISOString(),
          hostName
        });
        if (!parsed) continue;
        if (parsed.phiBlocked) {
          warnings.push(`略過疑似含 PHI 任務檔：${entry.name}（${parsed.reason}）`);
          continue;
        }
        items.push(parsed);
      } catch (err) {
        warnings.push(`讀取任務檔失敗 ${entry.name}: ${err?.message || err}`);
      }
    }
  }

  return { items, warnings };
}
