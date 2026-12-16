/**
 * 記錄這台電腦上次上傳了什麼，讓採集器只上傳有變化的項目：
 * - 手機上的歸檔或標記完成，不會被沒有變化的舊資料蓋掉。
 * - 這台電腦回報過、後來從來源消失的項目會自動歸檔。
 */
import fs from 'node:fs/promises';
import path from 'node:path';

// Drive 移動檔案時可能短暫看不到，連續兩次同步都找不到才歸檔
const MISSING_LIMIT = 2;
const KEEP_CLOSED_MS = 30 * 24 * 3600000;

const fingerprint = (i) => JSON.stringify([i.ai_id, i.status, i.summary, i.source_host, i.updated_at]);
const sourceOf = (id) => (id.startsWith('tq_') ? 'taskq' : 'claude');

/**
 * @param {Record<string, object>} state
 * @param {object[]} items 目前來源中的所有項目
 * @param {{ seenIds: Set<string>, complete: { taskq: boolean, claude: boolean }, nowIso: string }} options
 * @returns {{ state: Record<string, object>, toSend: object[], toArchive: { id: string, status: string }[] }}
 */
export function planSync(state, items, { seenIds, complete, nowIso }) {
  const next = {};
  const toSend = [];
  const toArchive = [];
  const current = new Map(items.map((i) => [i.id, i]));

  for (const item of items) {
    const prev = state[item.id];
    if (prev) next[item.id] = { ...prev, missing: 0 };
    if (prev && !prev.closed_at && prev.fingerprint === fingerprint(item)) continue;

    // 任務卡的 created_at 移動後不會變，這時改用偵測到變化的時間，雲端才會接受
    const isNewer = !prev || Date.parse(item.updated_at) > Date.parse(prev.updated_at);
    const outgoing = { ...item, updated_at: isNewer ? item.updated_at : nowIso };
    if (prev?.closed_at) outgoing.archived = false;
    toSend.push(outgoing);
  }

  for (const [id, prev] of Object.entries(state)) {
    if (current.has(id)) continue;
    if (prev.closed_at) {
      if (Date.parse(nowIso) - Date.parse(prev.closed_at) < KEEP_CLOSED_MS) next[id] = prev;
      continue;
    }
    if (seenIds.has(id) || !complete[sourceOf(id)]) {
      next[id] = prev;
      continue;
    }
    const missing = (prev.missing || 0) + 1;
    next[id] = { ...prev, missing };
    if (missing >= MISSING_LIMIT) toArchive.push({ id, status: prev.status });
  }

  // 指紋以來源內容計算，不受改寫後的上傳時間影響
  for (const out of toSend) {
    Object.defineProperty(out, 'sourceFingerprint', { value: fingerprint(current.get(out.id)), enumerable: false });
  }
  return { state: next, toSend, toArchive };
}

/** 上傳成功後記錄；被 GAS 拒絕的項目不記錄，下次會再試並再次警告。 */
export function commitSent(state, sent, rejected = []) {
  const next = { ...state };
  const rejectedIdx = new Set(rejected.map((r) => r.index));
  sent.forEach((item, idx) => {
    if (rejectedIdx.has(idx)) return;
    next[item.id] = { fingerprint: item.sourceFingerprint, status: item.status, updated_at: item.updated_at, missing: 0 };
  });
  return next;
}

export function commitArchived(state, id, nowIso) {
  return { ...state, [id]: { ...state[id], updated_at: nowIso, closed_at: nowIso } };
}

/** 別台電腦已有更新的狀態而沒有歸檔：忘掉這筆，之後再看到時當成新項目。 */
export function forget(state, id) {
  const { [id]: _removed, ...rest } = state;
  return rest;
}

export async function loadState(statePath) {
  try {
    return JSON.parse(await fs.readFile(statePath, 'utf8')) || {};
  } catch {
    return {}; // 第一次執行或檔案損毀：全部重新上傳，由雲端擋下較舊的資料
  }
}

export async function saveState(statePath, state) {
  await fs.mkdir(path.dirname(statePath), { recursive: true });
  const tmp = `${statePath}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(state, null, 2), 'utf8');
  await fs.rename(tmp, statePath);
}
