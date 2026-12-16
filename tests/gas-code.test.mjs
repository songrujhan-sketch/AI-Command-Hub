import test from 'node:test';
import assert from 'node:assert/strict';
import { createGas } from './helpers/gas-harness.mjs';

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
