import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { sign } from './server.mjs';

test('쿠팡 서명 날짜 형식과 HMAC', () => {
  const now = new Date('2026-12-05T01:02:03.456Z');
  const { signed, sig } = sign('secret', 'GET', '/v2/providers/x/apis/api/v1/a', 'b=1', now);
  assert.equal(signed, '261205T010203Z');
  assert.equal(sig, crypto.createHmac('sha256', 'secret').update('261205T010203ZGET/v2/providers/x/apis/api/v1/ab=1').digest('hex'));
});
