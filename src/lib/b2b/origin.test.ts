import assert from 'node:assert/strict'
import { test } from 'node:test'
import { originOf, parseOrigin, searchKeywords } from './origin.ts'
import { products } from './products.ts'

test('러시아산 상품에는 국내산이 어디에도 붙지 않는다', () => {
  const russian = products.filter((p) => p.name.includes('러시아') || originOf(p) === '러시아')
  assert.ok(russian.some((p) => p.id === 'P075'))
  for (const p of russian) {
    const origin = originOf(p)
    assert.ok(!origin?.includes('국내산'), `${p.id} ${origin}`)
    assert.ok(!searchKeywords('대게', origin).includes('국내산'), p.id)
  }
})

test('원산지 데이터가 없으면 null (직접 입력해야 등록)', () => {
  assert.equal(originOf(products.find((p) => p.id === 'P075')!), null)
  assert.equal(parseOrigin('상세페이지 참고'), null)
  assert.equal(parseOrigin('  '), null)
})

test('국내산 검색어는 국내산 상품에만 붙는다', () => {
  assert.ok(searchKeywords('키위', '국내산').includes('국내산'))
  assert.ok(searchKeywords('바지락', '국내산 서해안 일대').includes('국내산'))
  assert.ok(!searchKeywords('과메기', '꽁치_원양산 / 야채_국내산').includes('국내산'))
  assert.ok(!searchKeywords('김치', '전남(고춧가루 국산,베트남산 혼합)').includes('국내산'))
})
