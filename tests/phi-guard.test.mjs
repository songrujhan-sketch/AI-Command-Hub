import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPhi, sanitizeSummary } from '../collector/phi-guard.mjs';

test('攔截台灣身分證字號格式', () => {
  const res = checkPhi('病患 A123456789 檢查報告');
  assert.equal(res.safe, false);
  assert.equal(sanitizeSummary('A123456789 待審核'), null);
});

test('攔截 MRN 與病歷號關鍵字', () => {
  assert.equal(checkPhi('請確認 MRN 12345678').safe, false);
  assert.equal(checkPhi('病歷號更新').safe, false);
  assert.equal(checkPhi('Chart No. 987654').safe, false);
});

test('放行一般 AI 工作與投資追蹤摘要', () => {
  const msg = '已完成 AI Command Hub MVP 與 PR #9 審查';
  assert.equal(checkPhi(msg).safe, true);
  assert.equal(sanitizeSummary(`# ${msg}\n第二行`), '已完成 AI Command Hub MVP 與 PR #9 審查 第二行');
});

test('超長摘要正確裁切', () => {
  const longText = 'A'.repeat(150);
  const out = sanitizeSummary(longText, 50);
  assert.equal(out.length, 50);
  assert.ok(out.endsWith('…'));
});
