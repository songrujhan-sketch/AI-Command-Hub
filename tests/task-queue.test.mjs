import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseTaskMarkdown, collectTaskQueue } from '../collector/parsers/task-queue.mjs';

test('解析 TASK_TEMPLATE frontmatter 與標題', () => {
  const md = `---
from: claude
to: antigravity
host: TEST-HOST
created_at: 2026-12-16 10:30
mode: read-only
---

# PR #9 差異審查
`;
  const item = parseTaskMarkdown(md, '20261216_1030_claude_review_pr9.md', '01_inbox');
  assert.equal(item.ai_id, 'agy');
  assert.equal(item.status, 'waiting');
  assert.equal(item.source_host, 'TEST-HOST');
  assert.ok(item.summary.includes('[待領任務] PR #9 差異審查'));
});

test('預設過濾 to: codex 舊任務並攔截含 PHI 任務', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-hub-tq-'));
  try {
    await fs.mkdir(path.join(tmpDir, '01_inbox'));
    await fs.mkdir(path.join(tmpDir, '02_in_progress'));
    await fs.mkdir(path.join(tmpDir, '03_done'));

    await fs.writeFile(
      path.join(tmpDir, '01_inbox', 'codex_old.md'),
      '---\nfrom: claude\nto: codex\n---\n# 舊任務\n'
    );
    await fs.writeFile(
      path.join(tmpDir, '02_in_progress', 'phi_task.md'),
      '---\nfrom: claude\nto: antigravity\n---\n# 病歷號 1234567 檢查\n'
    );
    await fs.writeFile(
      path.join(tmpDir, '03_done', '20261216_task_result.md'),
      '---\nfrom: claude\nto: gemini\n---\n# 完成週報整理\n'
    );
    await fs.writeFile(
      path.join(tmpDir, '03_done', '20261216_task.md'),
      '---\nfrom: claude\nto: gemini\n---\n# 非 result 檔應忽略\n'
    );

    const { items, warnings } = await collectTaskQueue(tmpDir, 'TEST-HOST');
    assert.equal(items.length, 1);
    assert.equal(items[0].status, 'done');
    assert.ok(items[0].summary.includes('完成週報整理'));
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0].includes('PHI'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

async function withQueue(files, fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-hub-tq-'));
  try {
    for (const d of ['01_inbox', '02_in_progress', '03_done']) await fs.mkdir(path.join(dir, d));
    for (const [name, body] of Object.entries(files)) await fs.writeFile(path.join(dir, name), body);
    await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

test('中文檔名不會撞 id，且原卡與結果檔 id 相同', () => {
  const id = (name, folder) => parseTaskMarkdown('# t', name, folder).id;
  assert.notEqual(id('20261216_週報整理.md', '01_inbox'), id('20261216_論文審查.md', '01_inbox'));
  assert.equal(id('20261216_週報整理.md', '01_inbox'), id('20261216_週報整理_result.md', '03_done'));
});

test('檔名含疑似 PHI 時攔截', () => {
  assert.equal(parseTaskMarkdown('# ok', 'MRN12345678.md', '01_inbox').phiBlocked, true);
});

test('結果檔沒有 frontmatter 時，沿用原任務卡的收件人與主機', async () => {
  await withQueue({
    '03_done/a.md': '---\nfrom: claude\nto: claude\nhost: OTHER-PC\n---\n# 原卡\n',
    '03_done/a_result.md': '# 完成\n',
    '03_done/b.md': '---\nfrom: claude\nto: antigravity\n---\n# 原卡\n',
    '03_done/b_result.md': '# 完成\n'
  }, async (dir) => {
    const { items, complete } = await collectTaskQueue(dir, 'TEST-HOST');
    const by = Object.fromEntries(items.map((i) => [i.task_ref, i]));
    assert.equal(by['taskq:a'].ai_id, 'claude');
    assert.equal(by['taskq:a'].source_host, 'OTHER-PC');
    assert.equal(by['taskq:b'].ai_id, 'agy');
    assert.equal(complete, true);
  });
});

test('原卡仍在執行中而結果已寫出時，只回報完成', async () => {
  await withQueue({
    '02_in_progress/a.md': '---\nto: antigravity\n---\n# 原卡\n',
    '03_done/a_result.md': '# 完成\n'
  }, async (dir) => {
    const { items } = await collectTaskQueue(dir, 'TEST-HOST');
    assert.deepEqual(items.map((i) => i.status), ['done']);
  });
});

test('任一資料夾讀不到時標記為不完整', async () => {
  await withQueue({}, async (dir) => {
    await fs.rmdir(path.join(dir, '02_in_progress'));
    assert.equal((await collectTaskQueue(dir, 'TEST-HOST')).complete, false);
  });
});

test('支援無 --- 分隔線的 Muse 任務單與 (Asia/Taipei) 時間格式', () => {
  const md = `from: claude
to: muse
mode: read-only
created: 2026-12-20 08:00 (Asia/Taipei)

# 任務：匯報你目前所有的排程任務
`;
  const item = parseTaskMarkdown(md, '20261220_0800_claude_report_schedules_muse.md', '01_inbox');
  assert.equal(item.ai_id, 'muse');
  assert.equal(item.display_name, 'Muse');
  assert.equal(item.status, 'waiting');
  assert.equal(item.updated_at, '2026-12-20T08:00:00+08:00');
  assert.ok(item.summary.includes('匯報你目前所有的排程任務'));
});

test('支援 Gemini App 任務單與 03_done 的 .gdoc 結果檔（不讀取 .gdoc 內容且共用同 id）', async () => {
  const base = '20261221_0105_claude_verify_gapp';
  await withQueue({
    [`01_inbox/${base}.md`]: '---\nfrom: claude\nto: gemini-app\ncreated_at: 2026-12-21 01:05\n---\n# 文獻對照查核\n'
  }, async (dir) => {
    const waitingRes = await collectTaskQueue(dir, 'TEST-HOST');
    assert.equal(waitingRes.items.length, 1);
    assert.equal(waitingRes.items[0].ai_id, 'gemini');
    assert.equal(waitingRes.items[0].display_name, 'Gemini App');
    assert.equal(waitingRes.items[0].status, 'waiting');

    // 寫入含敏感關鍵字/假 email 的 .gdoc，驗證不會被讀取（也不觸發 PHI 攔截）
    await fs.writeFile(
      path.join(dir, '03_done', `GEMINI_RESULT_${base}.gdoc`),
      '{"doc_id":"dummy","email":"secret@example.com","note":"病歷號 12345678"}'
    );
    const doneRes = await collectTaskQueue(dir, 'TEST-HOST');
    assert.equal(doneRes.items.length, 1);
    assert.equal(doneRes.items[0].id, waitingRes.items[0].id);
    assert.equal(doneRes.items[0].ai_id, 'gemini');
    assert.equal(doneRes.items[0].display_name, 'Gemini App');
    assert.equal(doneRes.items[0].status, 'done');
    assert.ok(doneRes.items[0].summary.includes('文獻對照查核'));
    assert.equal(doneRes.warnings.length, 0);
  });
});

test('環境歸屬：雲端強制 CLOUD、to:claude+CLOUD 轉 duet、未填 host 歸 ANY、支援 hostAliases', () => {
  const museItem = parseTaskMarkdown('from: claude\nto: muse\n\n# 排程', 'm.md', '01_inbox', { hostName: 'PC-1' });
  assert.equal(museItem.source_host, 'CLOUD');

  const duetItem = parseTaskMarkdown('---\nfrom: claude\nto: claude\nhost: CLOUD\n---\n# 彙整\n', 'd.md', '01_inbox', { hostName: 'PC-1' });
  assert.equal(duetItem.ai_id, 'duet');
  assert.equal(duetItem.display_name, 'Claude Duet');
  assert.equal(duetItem.source_host, 'CLOUD');

  const sharedItem = parseTaskMarkdown('---\nfrom: claude\nto: antigravity\n---\n# 不限電腦\n', 'a.md', '01_inbox', { hostName: 'PC-1' });
  assert.equal(sharedItem.source_host, 'ANY');

  const aliasedItem = parseTaskMarkdown('---\nfrom: claude\nto: antigravity\nhost: PC-RAW-2\n---\n# 特定電腦\n', 'b.md', '01_inbox', {
    hostName: 'PC-1',
    hostAliases: { 'PC-RAW-2': 'PC-2' }
  });
  assert.equal(aliasedItem.source_host, 'PC-2');
});

test('解析發起人 from_actor 與 item_kind，並檢查 from_actor PHI', () => {
  const inbox = parseTaskMarkdown('---\nfrom: antigravity\nto: antigravity\nhost: PC-2\n---\n# 安裝設定\n', 't1.md', '01_inbox');
  assert.equal(inbox.from_actor, 'AGY');
  assert.equal(inbox.item_kind, 'task_inbox');

  const done = parseTaskMarkdown('---\nfrom: user\nto: muse\n---\n# 完成清單\n', 't2_result.md', '03_done');
  assert.equal(done.from_actor, '你');
  assert.equal(done.item_kind, 'task_done');

  const phiFrom = parseTaskMarkdown('---\nfrom: MRN12345678\nto: claude\n---\n# ok\n', 't3.md', '01_inbox');
  assert.equal(phiFrom.phiBlocked, true);
});
