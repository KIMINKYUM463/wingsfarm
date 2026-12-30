/** 데이터랩: NAVER API HUB 키는 HUB로, 예전 개발자센터 키는 401 뒤 개발자센터로 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const calls: string[] = [];
globalThis.fetch = (async (url: string, init: RequestInit) => {
  const h = new Headers(init.headers);
  const hub = url.startsWith('https://naverapihub.apigw.ntruss.com/shopping/v1/');
  calls.push(`${hub ? 'hub' : 'old'} ${new URL(url).pathname}`);
  const ok = hub ? h.get('X-NCP-APIGW-API-KEY-ID') === 'hub-id' : h.get('X-Naver-Client-Id') === 'old-id';
  return ok ? Response.json({ results: [{ title: '사과', data: [{ period: '2026-12-01', ratio: 100, group: 'f' }] }] }) : new Response('{"error":{}}', { status: 401 });
}) as typeof fetch;

const { datalabKeywords, datalabBreakdown, NaverApiError } = await import('./naver');
const range = { startDate: '2026-11-01', endDate: '2026-11-30' };

test('HUB 키는 HUB로 한 번에', async () => {
  calls.length = 0;
  assert.equal((await datalabKeywords({ id: 'hub-id', secret: 's' }, range, 'week', [{ name: '사과', query: '사과' }]))[0].name, '사과');
  assert.deepEqual(calls, ['hub /shopping/v1/category/keywords']);
});

test('예전 키는 HUB 401 뒤 개발자센터로, 다음부터는 바로 개발자센터로', async () => {
  calls.length = 0;
  await datalabBreakdown({ id: 'old-id', secret: 's' }, range, 'gender', '사과');
  await datalabBreakdown({ id: 'old-id', secret: 's' }, range, 'age', '사과');
  assert.deepEqual(calls, ['hub /shopping/v1/category/keyword/gender', 'old /v1/datalab/shopping/category/keyword/gender', 'old /v1/datalab/shopping/category/keyword/age']);
});

test('둘 다 틀리면 401 오류', async () => {
  await assert.rejects(datalabKeywords({ id: 'bad', secret: 's' }, range, 'week', [{ name: 'a', query: 'a' }]), (e) => e instanceof NaverApiError && e.status === 401);
});
