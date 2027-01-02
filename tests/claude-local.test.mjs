import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readClaudeLocalState } from '../collector/parsers/claude-local.mjs';
import { mergeRateLimits } from '../collector/claude-hooks/statusline-hook.mjs';

const HOOK = fileURLToPath(new URL('../collector/claude-hooks/notify-hook.mjs', import.meta.url));
const NOW = '2026-12-16T12:00:00.000Z';

async function withTmp(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-hub-cl-'));
  try {
    await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

test('狀態檔不存在時安靜回傳空資料，且標記為不完整', async () => {
  const res = await readClaudeLocalState('Z:\\nonexistent\\claude-state.json', 'TEST-HOST');
  assert.deepEqual(res, { quotas: [], items: [], complete: false });
});

test('額度使用各自的收到時間，略過已過重置時間或來源時間不明的額度', async () => {
  await withTmp(async (dir) => {
    const statePath = path.join(dir, 'claude-state.json');
    await fs.writeFile(statePath, JSON.stringify({
      updated_at: NOW,
      rate_limits: {
        five_hour: { used_percentage: 90, resets_at: '2026-12-16T11:00:00Z', seen_at: '2026-12-16T08:00:00Z' },
        seven_day: { used_percentage: 35, resets_at: '2026-12-21T00:00:00Z', seen_at: '2026-12-16T08:00:00Z' },
        seven_day_fable: { used_percentage: 57, resets_at: '2026-12-23T00:00:00Z' }
      }
    }));
    const { quotas } = await readClaudeLocalState(statePath, 'TEST-HOST', NOW);
    assert.deepEqual(quotas.map((q) => [q.key, q.remaining_pct, q.updated_at]), [['claude_7d', 65, '2026-12-16T08:00:00Z']]);
  });
});

test('mergeRateLimits 保留舊額度的收到時間，只更新新收到的', () => {
  const existing = {
    five_hour: { used_percentage: 22, resets_at: 1797400000, seen_at: 'old' },
    seven_day: { used_percentage: 40, resets_at: 1797800000, seen_at: 'old' }
  };
  assert.deepEqual(mergeRateLimits(existing, {}, NOW), existing);
  const merged = mergeRateLimits(existing, { five_hour: { used_percentage: 35, resets_at: 1797403600 } }, NOW);
  assert.deepEqual([merged.five_hour.used_percentage, merged.five_hour.seen_at], [35, NOW]);
  assert.deepEqual(merged.seven_day, existing.seven_day);
});

test('多個 session 各自保留狀態；不需回覆的通知不會改成等你回覆', async () => {
  await withTmp(async (home) => {
    const fire = (event, payload) => {
      const r = spawnSync(process.execPath, [HOOK, '--event', event], {
        input: JSON.stringify({ cwd: 'C:/x/demo', ...payload }),
        env: { ...process.env, USERPROFILE: home, HOME: home }
      });
      assert.equal(r.status, 0);
      assert.equal(r.stdout.toString(), '');
    };
    fire('prompt', { session_id: 's1' });
    fire('stop', { session_id: 's1' });
    fire('prompt', { session_id: 's2' });
    fire('notification', { session_id: 's1', notification_type: 'idle_prompt', message: 'idle' });
    fire('notification', { session_id: 's1', notification_type: 'auth_success', message: 'ok' });
    fire('notification', { session_id: 's3', notification_type: 'permission_prompt', message: '需要權限' });

    for (const event of ['prompt', 'notification', 'stop']) fire(event, { session_id: 'bg', cwd: 'C:/Temp/te-side-05xt9mi5' });

    const statePath = path.join(home, '.ai-command-hub', 'claude-state.json');
    const res = await readClaudeLocalState(statePath, 'TEST-HOST');
    const host = os.hostname();
    const byRef = Object.fromEntries(res.items.map((i) => [i.task_ref, i.status]));
    assert.deepEqual(byRef, { [`claude_code:${host}:s1`]: 'done', [`claude_code:${host}:s2`]: 'in_progress', [`claude_code:${host}:s3`]: 'waiting' });
    assert.equal(res.complete, true);

    const later = new Date(Date.now() + 73 * 3600000).toISOString();
    assert.equal((await readClaudeLocalState(statePath, 'TEST-HOST', later)).items.length, 0);
  });
});
