import test from 'node:test';
import assert from 'node:assert/strict';
import { createGas } from './helpers/gas-harness.mjs';
import { taskItemId } from '../collector/parsers/task-queue.mjs';

const item = (id, extra = {}) => ({
  id, ai_id: 'agy', status: 'waiting', summary: 'demo',
  updated_at: '2026-12-16T01:00:00Z', task_ref: `taskq:${id}`, ...extra
});
const upsert = (gas, ...items) => gas.post({ action: 'upsert_status', items });

test('手機歸檔後，同一狀態再次同步不會還原', () => {
  const gas = createGas();
  upsert(gas, item('a'));
  gas.post({ action: 'mark_status', id: 'a', archived: true });
  upsert(gas, item('a'));
  upsert(gas, item('a', { updated_at: '2099-01-01T00:00:00Z' }));
  assert.equal(gas.rows()[0].archived, 'TRUE');
});

test('手機標記完成後，較舊的快照不會還原', () => {
  const gas = createGas();
  upsert(gas, item('a'));
  gas.post({ action: 'mark_status', id: 'a', status: 'done' });
  upsert(gas, item('a'));
  assert.equal(gas.rows()[0].status, 'done');
});

test('已歸檔的項目狀態真的改變時會重新出現', () => {
  const gas = createGas();
  upsert(gas, item('a'));
  gas.post({ action: 'mark_status', id: 'a', archived: true });
  upsert(gas, item('a', { status: 'done', updated_at: '2099-01-01T00:00:00Z' }));
  assert.equal(gas.rows()[0].archived, 'FALSE');
});

test('較舊的狀態不會覆蓋較新的狀態', () => {
  const gas = createGas();
  upsert(gas, item('a', { status: 'done', updated_at: '2026-12-16T05:00:00Z' }));
  const res = upsert(gas, item('a'));
  assert.equal(res.skipped, 1);
  assert.equal(gas.rows()[0].status, 'done');
});

test('Drive 同步落後的電腦不會讓任務卡倒退，但 Claude 對話可以', () => {
  const gas = createGas();
  upsert(gas, item('a', { status: 'done', updated_at: '2026-12-16T05:00:00Z' }));
  upsert(gas, item('a', { status: 'in_progress', updated_at: '2026-12-16T06:00:00Z' }));
  assert.equal(gas.rows()[0].status, 'done');

  const s = { ai_id: 'claude', task_ref: 'claude_code:s1' };
  upsert(gas, item('s1', { ...s, status: 'done' }));
  upsert(gas, item('s1', { ...s, status: 'in_progress', updated_at: '2026-12-16T06:00:00Z' }));
  assert.equal(gas.rows()[1].status, 'in_progress');
});

test('任務卡換 id 或更正 AI 歸屬時沿用原本那一列', () => {
  const gas = createGas();
  upsert(gas, item('old', { task_ref: 'taskq:x' }));
  upsert(gas, item('new', { task_ref: 'taskq:x', ai_id: 'claude', status: 'done', updated_at: '2026-12-16T02:00:00Z' }));
  assert.equal(gas.rows().length, 1);
  assert.equal(gas.rows()[0].id, 'new');
  assert.equal(gas.rows()[0].ai_id, 'claude');
});

test('批次中只拒絕疑似 PHI 的那一筆', () => {
  const gas = createGas();
  const res = upsert(gas, item('a'), item('b', { summary: 'MRN12345678' }), item('c'));
  assert.equal(res.ok, true);
  assert.deepEqual(res.rejected, [{ index: 1, error: 'PHI_REJECTED' }]);
  assert.deepEqual(gas.rows().map((r) => r.id), ['a', 'c']);
});

test('手機單筆新增含 PHI 時仍回傳錯誤', () => {
  const gas = createGas();
  const res = gas.post({ action: 'upsert_status', item: item('a', { summary: '病歷 1234567' }) });
  assert.deepEqual([res.ok, res.error], [false, 'PHI_REJECTED']);
});

test('source_host 與 display_name 也要過 PHI 檢查', () => {
  const gas = createGas();
  const res = upsert(gas, item('a', { source_host: 'MRN12345678' }), item('b', { display_name: 'A123456789' }));
  assert.equal(res.rejected.length, 2);
  assert.equal(gas.rows().length, 0);
});

test('公式開頭的內容一律以純文字寫入，重寫整列後仍是純文字', () => {
  const gas = createGas();
  upsert(gas, item('a', { source_host: '=1+1', summary: '+1+1' }));
  gas.post({ action: 'mark_status', id: 'a', status: 'done' });
  const row = gas.raw.status_feed[1];
  assert.equal(row[6], "'=1+1");
  assert.equal(row[4], "'+1+1");
  assert.equal(gas.rows()[0].source_host, '=1+1');
});

test('額度批次只拒絕疑似 PHI 的那一筆', () => {
  const gas = createGas();
  const q = (key, label) => ({ key, provider: 'agy', label, remaining_pct: 50, updated_at: '2026-12-16T01:00:00Z' });
  const res = gas.post({ action: 'upsert_quotas', quotas: [q('a', 'ok'), q('b', 'MRN12345678'), q('c', 'ok')] });
  assert.equal(res.ok, true);
  assert.deepEqual(gas.rows('quota_snapshot').map((r) => r.key), ['a', 'c']);
});

test('釋放 Lock 前先 flush', () => {
  const gas = createGas();
  upsert(gas, item('a'));
  assert.deepEqual(gas.calls, ['lock', 'flush', 'release']);
});

test('已完成並歸檔的任務卡，不會被同步落後的電腦重新開啟', () => {
  const gas = createGas();
  upsert(gas, item('a', { status: 'done', updated_at: '2026-12-16T05:00:00Z' }));
  gas.post({ action: 'mark_status', id: 'a', archived: true });
  upsert(gas, item('a', { status: 'in_progress', updated_at: '2099-01-01T00:00:00Z' }));
  assert.deepEqual([gas.rows()[0].status, gas.rows()[0].archived], ['done', 'TRUE']);
});

test('任務卡往前走時，即使時間較舊也要接受，且時間不倒退', () => {
  const gas = createGas();
  upsert(gas, item('a', { status: 'in_progress', updated_at: '2026-12-16T10:06:00Z' }));
  const res = upsert(gas, item('a', { status: 'done', updated_at: '2026-12-16T10:05:00Z' }));
  assert.equal(res.skipped, 0);
  assert.deepEqual([gas.rows()[0].status, gas.rows()[0].updated_at], ['done', '2026-12-16T10:06:00Z']);
});

test('自動歸檔時，雲端狀態已被別台電腦更新就略過', () => {
  const gas = createGas();
  upsert(gas, item('a', { status: 'in_progress' }));
  const res = gas.post({ action: 'mark_status', id: 'a', archived: true, if_status: 'waiting' });
  assert.deepEqual([res.ok, res.skipped, gas.rows()[0].archived], [true, true, 'FALSE']);
  gas.post({ action: 'mark_status', id: 'a', archived: true, if_status: 'in_progress' });
  assert.equal(gas.rows()[0].archived, 'TRUE');
});

test('等不到 Lock 時回傳 JSON 錯誤，且不寫入', () => {
  const gas = createGas({ lockAvailable: false });
  assert.equal(upsert(gas, item('a')).error, 'LOCK_TIMEOUT');
  assert.equal(gas.rows().length, 0);
});

test('公式前面有空白時也以純文字寫入', () => {
  const gas = createGas();
  upsert(gas, item('a', { source_host: '\t=1+1' }));
  assert.equal(gas.raw.status_feed[1][6], "'\t=1+1");
});

test('dashboard 回傳 latest_per_slot：不同電腦同 Agent 不互蓋，同槽位 waiting 優先於 done', () => {
  const gas = createGas();
  upsert(
    gas,
    item('c_pc1_wait', { ai_id: 'claude', source_host: 'PC-A', status: 'waiting', updated_at: '2026-12-21T01:00:00Z' }),
    item('c_pc1_done', { ai_id: 'claude', source_host: 'PC-A', status: 'done', updated_at: '2026-12-21T02:00:00Z' }),
    item('c_pc2_done', { ai_id: 'claude', source_host: 'PC-B', status: 'done', updated_at: '2026-12-21T01:30:00Z' }),
    item('m_cloud_done', { ai_id: 'muse', source_host: 'CLOUD', status: 'done', updated_at: '2026-12-21T01:40:00Z' })
  );
  const dash = gas.get({ action: 'dashboard' });
  assert.equal(dash.ok, true);
  assert.equal(dash.latest_per_slot.length, 3);
  const bySlot = Object.fromEntries(dash.latest_per_slot.map((x) => [`${x.source_host}::${x.ai_id}`, x]));
  assert.equal(bySlot['PC-A::claude'].id, 'c_pc1_wait');
  assert.equal(bySlot['PC-B::claude'].id, 'c_pc2_done');
  assert.equal(bySlot['CLOUD::muse'].id, 'm_cloud_done');
});

test('syncTaskQueueFromDrive 未設 TASKQUEUE_FOLDER_ID 時安全回傳錯誤', () => {
  const gas = createGas();
  const res = gas.syncTaskQueueFromDrive();
  assert.deepEqual(res, { ok: false, error: 'MISSING_TASKQUEUE_FOLDER_ID' });
});

test('syncTaskQueueFromDrive 24/7 掃描 Drive：與本機 SHA-256 id 一致、支援 Google Doc 不讀內容、套用別名與自動歸檔', () => {
  const now = Date.now();
  const gappBase = '20261221_0105_claude_verify_gapp';
  const gas = createGas({
    scriptProperties: {
      TASKQUEUE_FOLDER_ID: 'folder-tq-1',
      HOST_ALIASES: JSON.stringify({ 'PC-RAW-2': 'PC-2' })
    },
    driveFolders: {
      'folder-tq-1': {
        folders: {
          '01_inbox': {
            files: [
              { name: 'muse_card.md', content: 'from: claude\nto: muse\ncreated: 2026-12-20 08:00 (Asia/Taipei)\n\n# 排程清單\n', mtimeMs: now },
              { name: `${gappBase}.md`, content: '---\nfrom: claude\nto: gemini-app\ncreated_at: 2026-12-21 01:05\n---\n# 文獻查核\n', mtimeMs: now },
              { name: 'pc2_card.md', content: '---\nfrom: claude\nto: antigravity\nhost: PC-RAW-2\n---\n# 本機檢查\n', mtimeMs: now },
              { name: 'duet_card.md', content: '---\nfrom: claude\nto: claude\nhost: CLOUD\n---\n# 雲端彙整\n', mtimeMs: now },
              { name: 'codex_old.md', content: '---\nfrom: claude\nto: codex\n---\n# 停用舊卡\n', mtimeMs: now },
              { name: 'phi_card.md', content: '---\nfrom: claude\nto: antigravity\n---\n# 病歷號 1234567\n', mtimeMs: now }
            ]
          },
          '02_in_progress': { files: [] },
          '03_done': {
            files: [
              {
                name: `GEMINI_RESULT_${gappBase}`,
                mimeType: 'application/vnd.google-apps.document',
                forbidRead: true,
                mtimeMs: now
              }
            ]
          }
        }
      }
    }
  });

  // 預先放一筆已不存在的舊任務卡，以及一筆不應被動到的本機 Claude 對話
  upsert(
    gas,
    item('tq_old_gone', { task_ref: 'taskq:old_gone', status: 'done' }),
    item('claude_s1', { ai_id: 'claude', task_ref: 'claude_code:PC-1:s1', status: 'done' })
  );

  const res = gas.syncTaskQueueFromDrive();
  assert.equal(res.ok, true);
  assert.equal(res.scanned, 4);
  assert.equal(res.archived, 1);
  assert.equal(res.warnings.length, 1);

  const byRef = Object.fromEntries(gas.rows().map((r) => [r.task_ref, r]));
  assert.equal(byRef[`taskq:${gappBase}`].id, taskItemId(`${gappBase}.md`));
  assert.equal(byRef[`taskq:${gappBase}`].ai_id, 'gemini');
  assert.equal(byRef[`taskq:${gappBase}`].source_host, 'CLOUD');
  assert.equal(byRef[`taskq:${gappBase}`].status, 'done');
  assert.ok(byRef[`taskq:${gappBase}`].summary.includes('文獻查核'));

  assert.equal(byRef['taskq:muse_card'].ai_id, 'muse');
  assert.equal(byRef['taskq:muse_card'].source_host, 'CLOUD');
  assert.equal(byRef['taskq:pc2_card'].source_host, 'PC-2');
  assert.equal(byRef['taskq:duet_card'].ai_id, 'duet');
  assert.equal(byRef['taskq:duet_card'].source_host, 'CLOUD');

  assert.equal(byRef['taskq:old_gone'].archived, 'TRUE');
  assert.equal(byRef['claude_code:PC-1:s1'].archived, 'FALSE');
});

test('setupCloudTaskQueueTrigger 重複呼叫只保留 1 個每 5 分鐘觸發器', () => {
  const gas = createGas({
    scriptProperties: { TASKQUEUE_FOLDER_ID: 'folder-tq-1' },
    driveFolders: { 'folder-tq-1': { folders: { '01_inbox': {}, '02_in_progress': {}, '03_done': {} } } }
  });
  gas.setupCloudTaskQueueTrigger();
  gas.setupCloudTaskQueueTrigger();
  assert.equal(gas.triggers.length, 1);
  assert.equal(gas.triggers[0].getHandlerFunction(), 'syncTaskQueueFromDrive');
  assert.equal(gas.triggers[0].minutes, 5);
});

test('status_feed 缺少 from_actor 欄時自動補上，且 dashboard 回傳流向統計與項目類別', () => {
  const gas = createGas({ omitFromActorHeader: true });
  upsert(
    gas,
    item('tq_1', { ai_id: 'agy', task_ref: 'taskq:c1', status: 'waiting', from_actor: 'AGY', source_host: 'PC-2' }),
    item('tq_2', { ai_id: 'muse', task_ref: 'taskq:c2', status: 'done', from_actor: 'Claude', source_host: 'CLOUD' }),
    item('claude_chat', { ai_id: 'claude', task_ref: 'claude_code:PC-1:s1', status: 'waiting', source_host: 'PC-1' })
  );

  assert.equal(gas.raw.status_feed[0].includes('from_actor'), true);

  const dash = gas.get({ action: 'dashboard' });
  assert.equal(dash.ok, true);
  assert.equal(dash.counts.waiting, 2);
  assert.equal(dash.counts.task_inbox, 1);
  assert.equal(dash.counts.chat_waiting, 1);
  assert.equal(dash.counts.task_done, 1);

  const byId = Object.fromEntries(dash.items.map((x) => [x.id, x]));
  assert.equal(byId.tq_1.from_actor, 'AGY');
  assert.equal(byId.tq_1.item_kind, 'task_inbox');
  assert.equal(byId.tq_2.from_actor, 'Claude');
  assert.equal(byId.tq_2.item_kind, 'task_done');
  assert.equal(byId.claude_chat.item_kind, 'chat');

  const phiRes = upsert(gas, item('tq_phi', { task_ref: 'taskq:c3', from_actor: 'MRN12345678' }));
  assert.equal(phiRes.rejected.length, 1);
});

test('看板快取：寫入後讀取不開試算表也拿到新資料，fresh=1 略過快取', () => {
  const gas = createGas();
  gas.post({ action: 'upsert_status', items: [{ id: 'c1', ai_id: 'claude', status: 'waiting', summary: 'A', updated_at: '2026-12-20T00:00:00Z' }] });
  assert.equal(gas.get().items[0].status, 'waiting');
  const marked = gas.post({ action: 'mark_status', id: 'c1', status: 'done', return_dashboard: true });
  assert.equal(marked.dashboard.items[0].status, 'done');
  assert.equal(gas.get().items[0].status, 'done');

  gas.raw.status_feed[1][4] = '直接改試算表';
  assert.equal(gas.get().items[0].summary, 'A');
  assert.equal(gas.get({ fresh: '1' }).items[0].summary, '直接改試算表');
});

test('看板超過快取上限時清掉舊快取，讀取仍正確', () => {
  const gas = createGas();
  const item = (i, summary) => ({ id: `c${i}`, ai_id: 'claude', status: 'done', summary, updated_at: '2026-12-20T00:00:00Z' });
  gas.post({ action: 'upsert_status', items: [item(0, '短')] });
  gas.post({ action: 'upsert_status', items: Array.from({ length: 60 }, (_, i) => item(i, '長'.repeat(900))) });
  assert.equal(gas.cache.has('dashboard_v1'), false);
  assert.equal(gas.get().items.length, 60);
});

test('沒有 token 時不會拿到快取', () => {
  const gas = createGas();
  gas.post({ action: 'toggle_ai', ai_id: 'claude', enabled: true });
  assert.equal(gas.get({ token: 'wrong' }).error, 'UNAUTHORIZED');
});

test('雲端掃描：沒變的任務卡不重讀也不重寫', () => {
  const card = { name: '20261230_a.md', content: '---\nto: claude\nhost: PC-1\n---\n內文\n# 標題 A\n不該進快取的內文', mtimeMs: 1000 };
  const gas = createGas({
    scriptProperties: { TASKQUEUE_FOLDER_ID: 'root' },
    driveFolders: { root: { folders: { '01_inbox': { files: [card] }, '02_in_progress': {}, '03_done': {} } } }
  });
  assert.equal(gas.syncTaskQueueFromDrive().upserted, 1);
  assert.ok(![...gas.cache.values()].some((v) => v.includes('不該進快取')));
  gas.calls.length = 0;
  assert.equal(gas.syncTaskQueueFromDrive().upserted, 0);
  assert.equal(card.reads, 1);
  assert.ok(!gas.calls.includes('write'));
  assert.equal(gas.get().items[0].summary, '[待領任務] 標題 A');

  card.mtimeMs = 2000;
  card.content = card.content.replace('標題 A', '標題 B');
  gas.syncTaskQueueFromDrive();
  assert.equal(gas.get().items[0].summary, '[待領任務] 標題 B');
});

test('原任務卡檔名是 .md 但實際為 Google 文件時不讀內容', () => {
  const now = Date.now();
  const gas = createGas({
    scriptProperties: { TASKQUEUE_FOLDER_ID: 'root' },
    driveFolders: { root: { folders: { '01_inbox': {}, '02_in_progress': {
      files: [{ name: 't1.md', mimeType: 'application/vnd.google-apps.document', content: '# 亂碼', mtimeMs: now }]
    }, '03_done': { files: [{ name: 't1_result.md', content: '完成', mtimeMs: now }] } } } }
  });
  gas.syncTaskQueueFromDrive();
  assert.equal(gas.rows()[0].summary, '[已完成] t1');
});
