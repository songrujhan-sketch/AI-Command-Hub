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
