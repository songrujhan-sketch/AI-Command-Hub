import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { checkPhi, sanitizeSummary } from '../phi-guard.mjs';
import { normalizeHost } from '../host-utils.mjs';

const FOLDER_STATUS_MAP = {
  '01_inbox': { status: 'waiting', kind: 'task_inbox', prefix: '[待領任務] ' },
  '02_in_progress': { status: 'in_progress', kind: 'task_running', prefix: '[執行中] ' },
  '03_done': { status: 'done', kind: 'task_done', prefix: '[已完成] ' }
};

const ACTOR_LABELS = {
  claude: 'Claude',
  duet: 'Claude Duet',
  antigravity: 'AGY',
  agy: 'AGY',
  gemini: 'AGY',
  'gemini-app': 'Gemini App',
  gemini_app: 'Gemini App',
  'gemini app': 'Gemini App',
  muse: 'Muse',
  codex: 'Codex',
  user: '你'
};

export function normalizeActorLabel(rawActor) {
  const trimmed = String(rawActor || '').trim();
  if (!trimmed) return '';
  return ACTOR_LABELS[trimmed.toLowerCase()] || trimmed;
}

const GEMINI_RESULT_RE = /^GEMINI_RESULT_/i;
const isGdocFile = (fileName) => fileName.toLowerCase().endsWith('.gdoc');
const isGeminiResultFile = (fileName) => GEMINI_RESULT_RE.test(fileName);
const isResultFile = (fileName) => {
  const lower = fileName.toLowerCase();
  if (lower.includes('.bak')) return false;
  if (lower.endsWith('_result.md')) return true;
  if (isGeminiResultFile(fileName) && (lower.endsWith('.gdoc') || lower.endsWith('.md'))) return true;
  return false;
};

const baseName = (fileName) => fileName
  .replace(GEMINI_RESULT_RE, '')
  .replace(/(_result)?\.(md|gdoc)$/i, '');

/** 用檔名雜湊當 id，中文或過長的檔名才不會互撞。原卡與結果檔共用同一個 id。 */
export function taskItemId(fileName) {
  return `tq_${createHash('sha256').update(baseName(fileName)).digest('hex').slice(0, 16)}`;
}

function parseFrontmatterLines(lines) {
  const fm = {};
  for (const line of lines) {
    const cleaned = line.replace(/\s+#.*$/, '').trim();
    const idx = cleaned.indexOf(':');
    if (idx === -1) continue;
    fm[cleaned.slice(0, idx).trim().toLowerCase()] = cleaned.slice(idx + 1).trim();
  }
  return fm;
}

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (match) {
    return { fm: parseFrontmatterLines(match[1].split(/\r?\n/)), body: raw.slice(match[0].length) };
  }

  // 支援沒有 --- 分隔線的裸 header（例如部分 Muse 任務單）
  const lines = raw.split(/\r?\n/);
  const headerLines = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) break;
    if (!/^[a-zA-Z_][a-zA-Z0-9_-]*\s*:/.test(line.trim())) break;
    headerLines.push(line);
    i += 1;
  }
  if (headerLines.length > 0) {
    return { fm: parseFrontmatterLines(headerLines), body: lines.slice(i).join('\n') };
  }
  return { fm: {}, body: raw };
}

/**
 * 解析 TASK_TEMPLATE.md 格式的 YAML frontmatter 與標題。
 * @param {string} content
 * @param {string} fileName
 * @param {'01_inbox'|'02_in_progress'|'03_done'} folderName
 * @param {{ includeCodex?: boolean, mtimeIso?: string, hostName?: string, hostAliases?: Record<string, string>, originalContent?: string }} [options]
 *   originalContent：結果檔沒有 frontmatter 時，用來取得收件人與主機的原任務卡
 */
export function parseTaskMarkdown(content, fileName, folderName, options = {}) {
  const folderMeta = FOLDER_STATUS_MAP[folderName];
  if (!folderMeta) return null;
  const lowerName = fileName.toLowerCase();
  if (lowerName.includes('.bak')) return null;
  if (folderName === '03_done') {
    if (!isResultFile(fileName)) return null;
  } else if (!lowerName.endsWith('.md')) {
    return null;
  }

  const { fm, body } = parseFrontmatter(String(content || ''));
  const origParsed = parseFrontmatter(String(options.originalContent || ''));
  const original = origParsed.fm;

  const isGeminiRes = isGeminiResultFile(fileName);
  const toVal = String(fm.to || original.to || '').toLowerCase();
  const rawHost = fm.host || original.host || '';
  const normalizedCardHost = normalizeHost(rawHost, options.hostAliases);
  const rawFrom = fm.from || original.from || '';
  const fromVal = String(rawFrom).toLowerCase();
  const fromActor = normalizeActorLabel(rawFrom);

  // 停用的 Codex 舊單預設略過
  if (toVal === 'codex' && !options.includeCodex) {
    return null;
  }

  let aiId = 'agy';
  let displayName = 'AGY';
  let isCloudAgent = false;
  if (toVal === 'muse') {
    aiId = 'muse';
    displayName = 'Muse';
    isCloudAgent = true;
  } else if (toVal === 'gemini-app' || toVal === 'gemini_app' || toVal === 'gemini app' || (isGeminiRes && !toVal)) {
    aiId = 'gemini';
    displayName = 'Gemini App';
    isCloudAgent = true;
  } else if (toVal === 'duet' || ((toVal === 'claude' || (folderName === '03_done' && fromVal === 'claude' && !toVal && !isGeminiRes)) && normalizedCardHost === 'CLOUD')) {
    aiId = 'duet';
    displayName = 'Claude Duet';
    isCloudAgent = true;
  } else if (toVal === 'claude' || (folderName === '03_done' && fromVal === 'claude' && !toVal && !isGeminiRes)) {
    aiId = 'claude';
    displayName = 'Claude';
  } else if (toVal === 'codex') {
    aiId = 'codex';
    displayName = 'Codex';
  } else if (toVal === 'gemini' || toVal === 'antigravity') {
    aiId = 'agy';
    displayName = 'AGY';
  }

  const sourceHost = isCloudAgent ? 'CLOUD' : (normalizedCardHost || 'ANY');

  const titleMatch = body.match(/^#\s+(.+)$/m) || origParsed.body.match(/^#\s+(.+)$/m);
  const rawTitle = titleMatch ? titleMatch[1].trim() : baseName(fileName);

  const phiWhole = checkPhi(`${rawTitle}\n${sourceHost}\n${fromActor}\n${baseName(fileName)}`);
  if (!phiWhole.safe) {
    return { phiBlocked: true, reason: phiWhole.reason, fileName };
  }

  const summary = sanitizeSummary(`${folderMeta.prefix}${rawTitle}`, 110);
  if (summary === null) {
    return { phiBlocked: true, reason: '摘要觸發 PHI 防護', fileName };
  }

  const updatedAt = parseTaskTimestamp(fm.created_at || fm.created || original.created_at || original.created, options.mtimeIso);

  return {
    id: taskItemId(fileName),
    ai_id: aiId,
    display_name: displayName,
    status: folderMeta.status,
    item_kind: folderMeta.kind,
    from_actor: fromActor,
    summary,
    updated_at: updatedAt,
    source_host: sourceHost,
    action_url: '',
    task_ref: `taskq:${baseName(fileName)}`
  };
}

function parseTaskTimestamp(createdAt, fallbackIso) {
  if (createdAt) {
    const cleaned = String(createdAt).replace(/\s*\([^)]*\)\s*$/, '').trim();
    const normalized = cleaned.replace(' ', 'T');
    const candidate = /[+-]\d{2}:\d{2}|Z$/i.test(normalized)
      ? normalized
      : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized)
        ? `${normalized}:00+08:00`
        : `${normalized}+08:00`;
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
 * @returns {Promise<{ items: object[], warnings: string[], seenIds: Set<string>, complete: boolean }>}
 *   seenIds：檔案還在（含被 PHI 攔截或讀取失敗）的 id；complete：三個資料夾是否都讀取成功
 */
export async function collectTaskQueue(taskQueueDir, hostName, options = {}) {
  const itemsById = new Map();
  const warnings = [];
  const seenIds = new Set();
  let complete = true;
  if (!taskQueueDir) return { items: [], warnings, seenIds, complete: false };

  const maxDoneAgeMs = (options.maxDoneAgeHours ?? 72) * 60 * 60 * 1000;
  const nowMs = Date.now();

  for (const folderName of ['01_inbox', '02_in_progress', '03_done']) {
    const dirPath = path.join(taskQueueDir, folderName);
    let entries;
    try {
      entries = await fs.readdir(dirPath, { withFileTypes: true });
    } catch {
      complete = false;
      continue;
    }

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (entry.name.toLowerCase().includes('.bak')) continue;
      if (folderName === '03_done') {
        if (!isResultFile(entry.name)) continue;
      } else if (!entry.name.toLowerCase().endsWith('.md')) {
        continue;
      }

      const fullPath = path.join(dirPath, entry.name);
      try {
        const stat = await fs.stat(fullPath);
        if (folderName === '03_done' && nowMs - stat.mtimeMs > maxDoneAgeMs) {
          continue;
        }
        seenIds.add(taskItemId(entry.name));
        // 絕不讀取 .gdoc 內容（可能含帳號 email），僅透過原任務卡解析標題與收件人
        const content = isGdocFile(entry.name) ? '' : await fs.readFile(fullPath, 'utf8');
        const originalContent = folderName === '03_done'
          ? await readOriginalCard(taskQueueDir, entry.name)
          : '';
        const parsed = parseTaskMarkdown(content, entry.name, folderName, {
          includeCodex: Boolean(options.includeCodex),
          mtimeIso: stat.mtime.toISOString(),
          hostName,
          hostAliases: options.hostAliases,
          originalContent
        });
        if (!parsed) continue;
        if (parsed.phiBlocked) {
          warnings.push(`略過疑似含 PHI 任務檔：${entry.name}（${parsed.reason}）`);
          continue;
        }
        itemsById.set(parsed.id, parsed); // 依 inbox → in_progress → done 掃描，同一張卡以最後的狀態為準
      } catch (err) {
        seenIds.add(taskItemId(entry.name));
        warnings.push(`讀取任務檔失敗 ${entry.name}: ${err?.message || err}`);
      }
    }
  }

  return { items: [...itemsById.values()], warnings, seenIds, complete };
}

/** 結果檔先寫入、原卡後移動（且 Gemini App 不搬卡），所以三個資料夾都要找。 */
async function readOriginalCard(taskQueueDir, resultName) {
  for (const folder of ['03_done', '02_in_progress', '01_inbox']) {
    try {
      return await fs.readFile(path.join(taskQueueDir, folder, `${baseName(resultName)}.md`), 'utf8');
    } catch {
      // 找下一個資料夾
    }
  }
  return '';
}
