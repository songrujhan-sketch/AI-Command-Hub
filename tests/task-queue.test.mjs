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
