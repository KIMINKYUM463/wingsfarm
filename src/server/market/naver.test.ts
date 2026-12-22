import { it } from 'node:test';
import assert from 'node:assert/strict';
import { unitCapacityOf } from './naver.ts';
import { adProblem } from '../../lib/searchAd.ts';

it('스마트스토어 단위가격: 중량 글에서 총 용량', () => {
  assert.deepEqual(unitCapacityOf('5kg', 2), { unitPriceYn: true, totalCapacityValue: 10000, unitCapacity: 100, indicationUnit: 'g' });
  assert.deepEqual(unitCapacityOf('1.5 L', 1), { unitPriceYn: true, totalCapacityValue: 1500, unitCapacity: 100, indicationUnit: 'ml' });
  assert.equal(unitCapacityOf('10개', 1)!.indicationUnit, '개');
  assert.equal(unitCapacityOf('대용량', 1), null);
});

it('파워링크 소재 검사', () => {
  const ok = { headline: '산지직송 사과', description: '오늘 딴 사과를 보내요', url: 'https://a.co.kr/1' };
  assert.equal(adProblem(ok), '');
  assert.match(adProblem({ ...ok, headline: '가'.repeat(16) }), /15자/);
  assert.match(adProblem({ ...ok, description: '사과🍎' }), /이모지/);
  assert.match(adProblem({ ...ok, url: 'a.co.kr' }), /https/);
});

it('스마트스토어 등록 요청: 농수축산물 고시 칸, 원산지 직접 입력, 단위가격', async () => {
  const { default: bcrypt } = await import('bcryptjs');
  const { naverCreateProduct } = await import('./naver.ts');
  Object.assign(process.env, { NAVER_COMMERCE_CLIENT_ID: 'id', NAVER_COMMERCE_CLIENT_SECRET: bcrypt.genSaltSync(4) });
  const real = globalThis.fetch;
  let sent: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (url.endsWith('/token')) return Response.json({ access_token: 't' });
    if (url.includes('/v1/categories/')) return Response.json({ exceptionalCategories: ['UNIT_PRICE'] });
    if (url.endsWith('/product-origin-areas')) return Response.json({ originAreaCodeNames: [{ code: '00', name: '국산' }, { code: '99', name: '기타-직접 입력' }] });
    sent = JSON.parse(String(init?.body));
    return Response.json({ smartstoreChannelProductNo: 7 });
  }) as typeof fetch;
  try {
    const input = { name: '감귤', optionName: '', weight: '5kg', count: 1, salePrice: 10000, originalPrice: 12000, stock: 9, origin: '제주', taxFree: true, deliveryFee: 0, returnFee: 3000, shipDays: 1, tags: ['귤'], phone: '010', coupangCategory: '', naverCategory: '5', coldFresh: false };
    assert.equal(await naverCreateProduct(input, { main: 'm', extra: [], detail: ['d'] }), '7');
    const a = sent.originProduct.detailAttribute;
    assert.deepEqual(a.originAreaInfo, { originAreaCode: '99', content: '제주' });
    assert.equal(a.unitCapacity.totalCapacityValue, 5000);
    // 공식 요청 예시(#1758)에 있는 칸만 보낸다
    const official = 'returnCostReason noRefundReason qualityAssuranceStandard compensationProcedure troubleShootingContents foodItem weight amount size packDate packDateText consumptionDate consumptionDateText producer relevantLawContent productComposition keep adCaution customerServicePhoneNumber'.split(' ');
    assert.deepEqual(Object.keys(a.productInfoProvidedNotice.food).filter((k) => !official.includes(k)), []);
    await assert.rejects(naverCreateProduct({ ...input, weight: '' }, { main: 'm', extra: [], detail: ['d'] }), /단위가격/);
  } finally {
    globalThis.fetch = real;
  }
});
