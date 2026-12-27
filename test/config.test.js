import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOB_TIMEOUT_MS, loadConfig, parseAllowedUserIds } from '../src/config.js';

test('loadConfig memakai default yang aman', () => {
  const config = loadConfig({ TELEGRAM_BOT_TOKEN: '123:abc' });
  assert.equal(config.token, '123:abc');
  assert.equal(config.allowedUserIds, null);
  assert.equal(config.concurrency, 2);
  assert.equal(config.maxPending, 20);
  assert.equal(config.timeoutMs, JOB_TIMEOUT_MS);
});

test('loadConfig membaca whitelist dan concurrency', () => {
  const config = loadConfig({
    TELEGRAM_BOT_TOKEN: ' 123:abc ',
    ALLOWED_USER_IDS: '111, 222\n333',
    MAX_CONCURRENT_JOBS: '4',
  });
  assert.equal(config.token, '123:abc');
  assert.deepEqual([...config.allowedUserIds], [111, 222, 333]);
  assert.equal(config.concurrency, 4);
});

test('loadConfig menolak token kosong dan nilai tidak valid', () => {
  assert.throws(() => loadConfig({}), /TELEGRAM_BOT_TOKEN/);
  assert.throws(() => loadConfig({ TELEGRAM_BOT_TOKEN: 'x', ALLOWED_USER_IDS: '123, abc' }), /ALLOWED_USER_IDS/);
  for (const value of ['0', '11', '-1', '1.5', 'abc']) {
    assert.throws(
      () => loadConfig({ TELEGRAM_BOT_TOKEN: 'x', MAX_CONCURRENT_JOBS: value }),
      /MAX_CONCURRENT_JOBS/,
    );
  }
});

test('parseAllowedUserIds mengabaikan string kosong', () => {
  assert.equal(parseAllowedUserIds('').size, 0);
  assert.equal(parseAllowedUserIds('  ,  ').size, 0);
});
