import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readClaudeLocalState } from '../collector/parsers/claude-local.mjs';
import { mergeRateLimits } from '../collector/claude-hooks/statusline-hook.mjs';

test('claude-state.json 不存在時安靜回傳空資料', async () => {
  const res = await readClaudeLocalState('Z:\\nonexistent\\claude-state.json', 'TEST-HOST');
  assert.deepEqual(res, { quotas: [], items: [] });
});

test('正確解析 Claude Code statusLine 額度與對話狀態', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-hub-cl-'));
  const statePath = path.join(tmpDir, 'claude-state.json');
  try {
    await fs.writeFile(statePath, JSON.stringify({
      source_host: 'TEST-HOST',
      updated_at: '2026-12-16T11:20:00+08:00',
      rate_limits: {
        five_hour: { used_percentage: 18.4, resets_at: 1797400000 },
        seven_day: { used_percentage: 35.0, resets_at: '2026-12-21T00:00:00Z' },
        seven_day_fable: { used_percentage: 57.0, resets_at: '2026-12-23T00:00:00Z' }
      },
      latest_status: {
        session_id: 'sess-001',
        status: 'waiting',
        summary: '等待確認是否合併設定',
        updated_at: '2026-12-16T11:20:00+08:00'
      }
    }));

    const res = await readClaudeLocalState(statePath, 'TEST-HOST');
    assert.equal(res.quotas.length, 3);
    assert.equal(res.quotas[0].key, 'claude_5h');
    assert.equal(res.quotas[0].remaining_pct, 82);
    assert.equal(res.quotas[1].key, 'claude_7d');
    assert.equal(res.quotas[1].remaining_pct, 65);
    assert.equal(res.quotas[2].key, 'claude_duet_7d');
    assert.equal(res.quotas[2].remaining_pct, 43);

    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].ai_id, 'claude');
    assert.equal(res.items[0].status, 'waiting');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('mergeRateLimits 收到空物件時保留既有有效額度（含 Fable/Duet），收到新數值時覆寫', () => {
  const existing = {
    five_hour: { used_percentage: 22, resets_at: 1797400000 },
    seven_day: { used_percentage: 40, resets_at: 1797800000 },
    seven_day_fable: { used_percentage: 57, resets_at: 1797900000 }
  };

  assert.deepEqual(mergeRateLimits(existing, {}), existing);

  const partial = mergeRateLimits(existing, {
    five_hour: { used_percentage: 35, resets_at: 1797403600 }
  });
  assert.equal(partial.five_hour.used_percentage, 35);
  assert.equal(partial.seven_day.used_percentage, 40);
  assert.equal(partial.seven_day_fable.used_percentage, 57);
});
