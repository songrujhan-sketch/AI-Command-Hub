import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAgyUsageOutput } from '../collector/parsers/agy-usage.mjs';

test('正確解析 agy usage --json 與缺 reset_time 的 100% 項目', () => {
  const sample = JSON.stringify({
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [
          {
            name: 'Gemini Models',
            buckets: [
              { id: 'gemini-weekly', remaining_fraction: 0.7946, reset_time: '2026-12-20T21:30:18Z' },
              { id: 'gemini-5h', remaining_fraction: 0.9798, reset_time: '2026-12-16T07:58:25Z' }
            ]
          },
          {
            name: 'Claude and GPT models',
            buckets: [
              { id: '3p-weekly', remaining_fraction: 0.5648, reset_time: '2026-12-19T14:21:29Z' },
              { id: '3p-5h', remaining_fraction: 1 }
            ]
          }
        ]
      }
    }
  });

  const quotas = parseAgyUsageOutput(sample, 'TEST-HOST', '2026-12-16T11:30:00+08:00');
  assert.equal(quotas.length, 3);

  const gemW = quotas.find((q) => q.key === 'agy_gemini_weekly');
  assert.equal(gemW.remaining_pct, 79);
  assert.equal(gemW.reset_at, '2026-12-20T21:30:18Z');
  assert.equal(gemW.source_host, 'TEST-HOST');

  const thirdPartyWeekly = quotas.find((q) => q.key === 'agy_3p_weekly');
  assert.equal(thirdPartyWeekly.remaining_pct, 56);
  assert.equal(quotas.some((q) => q.key === 'agy_3p_5h'), false);
});

test('空字串回傳空陣列', () => {
  assert.deepEqual(parseAgyUsageOutput('', 'TEST-HOST'), []);
});
