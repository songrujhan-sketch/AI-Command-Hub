import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { planSync, commitSent, commitArchived, loadState } from '../collector/sync-state.mjs';

const T0 = '2026-12-16T01:00:00.000Z';
const NOW = '2026-12-16T09:00:00.000Z';
const card = (extra = {}) => ({ id: 'tq_a', ai_id: 'agy', status: 'waiting', summary: 's', updated_at: T0, source_host: 'H', ...extra });
const opts = (extra = {}) => ({ seenIds: new Set(), complete: { taskq: true, claude: true }, nowIso: NOW, ...extra });

function sentState(...items) {
  const plan = planSync({}, items, opts());
  return commitSent(plan.state, plan.toSend, []);
}

test('第一次上傳使用原始時間，之後沒變就不再上傳', () => {
  const plan = planSync({}, [card()], opts());
  assert.equal(plan.toSend[0].updated_at, T0);
  const state = commitSent(plan.state, plan.toSend, []);
  assert.equal(planSync(state, [card()], opts()).toSend.length, 0);
});

test('狀態改變但卡片時間沒變時，改用偵測時間', () => {
  const plan = planSync(sentState(card()), [card({ status: 'in_progress' })], opts());
  assert.equal(plan.toSend[0].updated_at, NOW);
});

test('來源時間已經更新時保留來源時間', () => {
  const t = '2026-12-16T03:00:00.000Z';
  const plan = planSync(sentState(card()), [card({ status: 'done', updated_at: t })], opts());
  assert.equal(plan.toSend[0].updated_at, t);
});

test('連續兩次找不到才歸檔', () => {
  const first = planSync(sentState(card()), [], opts());
  assert.deepEqual(first.toArchive, []);
  const second = planSync(first.state, [], opts());
  assert.deepEqual(second.toArchive, [{ id: 'tq_a', status: 'waiting' }]);
  const closed = commitArchived(second.state, 'tq_a', NOW);
  assert.deepEqual(planSync(closed, [], opts()).toArchive, []);
});

test('資料夾讀取不完整，或檔案還在但無法解析時，不歸檔', () => {
  for (const o of [opts({ complete: { taskq: false, claude: true } }), opts({ seenIds: new Set(['tq_a']) })]) {
    let state = sentState(card());
    for (let i = 0; i < 3; i += 1) {
      const plan = planSync(state, [], o);
      assert.deepEqual(plan.toArchive, []);
      state = plan.state;
    }
  }
});

test('歸檔後又出現的卡會重新開啟', () => {
  const state = commitArchived(sentState(card()), 'tq_a', NOW);
  const plan = planSync(state, [card()], opts());
  assert.equal(plan.toSend[0].archived, false);
  assert.equal(plan.toSend[0].updated_at, NOW);
});

test('被 GAS 拒絕的項目不記為已上傳', () => {
  const plan = planSync({}, [card(), card({ id: 'tq_b' })], opts());
  const state = commitSent(plan.state, plan.toSend, [{ index: 0 }]);
  assert.deepEqual(planSync(state, [card(), card({ id: 'tq_b' })], opts()).toSend.map((i) => i.id), ['tq_a']);
});

test('狀態檔內容是 null 時當成空白', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-hub-ss-'));
  try {
    const p = path.join(dir, 'sync-state.json');
    await fs.writeFile(p, 'null');
    assert.deepEqual(await loadState(p), {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
