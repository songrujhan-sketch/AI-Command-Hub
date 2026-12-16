import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPhi, sanitizeSummary } from '../collector/phi-guard.mjs';
import { createGas } from './helpers/gas-harness.mjs';

const gas = createGas();

// 全部是假資料。採集器與 GAS 各有一份規則，兩邊必須同步。
const BLOCK = [
  '病患 A123456789 檢查報告', 'A800000014', '請確認 MRN 12345678', 'MRN12345678', 'MRN_12345678', 'DOB19600102',
  '病歷號更新', '病歷 1234567', '病歷:12345', 'Chart No. 987654', '生日 1960/01/02', '出生 1960-01-02',
  '王小明 12345678 CT', '王小明 19600102', 'pt 1234567', 'pt_20261216', 'MRN１２３４５６７８', '檢查 202612169999'
];
const ALLOW = [
  '已完成 AI Command Hub MVP 與 PR #9 審查', 'prompt_20261216', 'script_20261216', 'receipt 20261216',
  '20261216_0858_claude_host_filter_pc1', '排程 202612160858 完成', '病歷模板修改', 'PMID 38123456 查證',
  'claude_code:12345678-1234-4234-8234-a12345678901', 'DESKTOP-ABC1234'
];

test('攔截病人識別資料格式', () => {
  for (const t of BLOCK) assert.equal(checkPhi(t).safe, false, `collector 應攔截：${t}`);
  for (const t of BLOCK) assert.equal(gas.containsSuspectedPhi(t), true, `GAS 應攔截：${t}`);
});

test('放行一般工作內容', () => {
  for (const t of ALLOW) assert.equal(checkPhi(t).safe, true, `collector 應放行：${t}`);
  for (const t of ALLOW) assert.equal(gas.containsSuspectedPhi(t), false, `GAS 應放行：${t}`);
});

test('sanitizeSummary 攔截 PHI 並整理換行', () => {
  assert.equal(sanitizeSummary('A123456789 待審核'), null);
  assert.equal(sanitizeSummary('# 標題\n第二行'), '標題 第二行');
});

test('超長摘要正確裁切', () => {
  const out = sanitizeSummary('A'.repeat(150), 50);
  assert.equal(out.length, 50);
  assert.ok(out.endsWith('…'));
});
