import { products } from './products'
import type { AddressBookEntry, BulkRow, Order, OrderItem, Product, ProductMapping } from './types'
import { todayInput } from './utils'

export const CHANNELS = ['스마트스토어', '쿠팡', '자사몰', '전화주문', '엑셀'] as const

export const ZIP_DB = [
  { zip: '06164', addr: '서울 강남구 테헤란로' },
  { zip: '06236', addr: '서울 강남구 테헤란로 152' },
  { zip: '05510', addr: '서울 송파구 올림픽로' },
  { zip: '05551', addr: '서울 송파구 올림픽로 300' },
  { zip: '03722', addr: '서울 서대문구 연세로' },
  { zip: '04524', addr: '서울 중구 세종대로' },
  { zip: '48058', addr: '부산 해운대구 센텀동로' },
  { zip: '48947', addr: '부산 중구 중앙대로' },
  { zip: '34126', addr: '대전 유성구 대학로' },
  { zip: '21990', addr: '인천 연수구 컨벤시아대로' },
  { zip: '21998', addr: '인천 연수구 송도과학로' },
  { zip: '41560', addr: '대구 동구 동대구로' },
  { zip: '61475', addr: '광주 동구 금남로' },
  { zip: '63122', addr: '제주 제주시 중앙로' },
  { zip: '63218', addr: '제주 제주시 연동' },
  { zip: '63594', addr: '제주 서귀포시 중문관광로' },
  { zip: '40220', addr: '경북 울릉군 울릉읍 도동길' },
  { zip: '23006', addr: '인천 강화군 강화읍' },
  { zip: '23100', addr: '인천 옹진군 백령면' },
  { zip: '53021', addr: '경남 통영시 중앙로' },
  { zip: '59771', addr: '전남 여수시 중앙로' },
]

export function normalizeName(value: string) {
  return value
    .toLowerCase()
    .replace(/[\s\[\]()★⭐*\-_./]/g, '')
    .replace(/키로/g, 'kg')
    .replace(/킬로/g, 'kg')
}

export function formatPhone(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 11)
  if (digits.length < 4) return digits
  if (digits.length < 8) return `${digits.slice(0, 3)}-${digits.slice(3)}`
  if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`
  return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`
}

export function isIslandAddress(address: string) {
  return /제주|서귀포|도서|울릉|백령|옹진|강화/.test(address)
}

export function hasAddressIssue(zipcode: string, address: string) {
  return !/^\d{5}$/.test(zipcode.trim()) || address.trim().length < 7
}

export function validateRecipient(input: {
  customerName: string
  phone: string
  zipcode: string
  address: string
}) {
  const errors: string[] = []
  if (input.customerName.trim().length < 2) errors.push('수령인은 2자 이상이어야 합니다.')
  if (!/^01[016789]-\d{3,4}-\d{4}$/.test(input.phone.trim())) errors.push('전화번호는 010-0000-0000 형식이어야 합니다.')
  if (!/^\d{5}$/.test(input.zipcode.trim())) errors.push('우편번호 5자리를 입력해 주세요. 미기입 시 출고가 불가합니다.')
  if (input.address.trim().length < 7 || /^\d+$/.test(input.address.trim())) errors.push('주소는 시/군/구를 포함한 7자 이상이어야 합니다.')
  return errors
}

export function parseDeadline(raw: string) {
  const m = raw.trim().match(/^(\d{1,2})\s*:\s*(\d{2})$/)
  if (!m) return null
  return { h: Number(m[1]), min: Number(m[2]) }
}

export function deadlineWarning(product: Product, requestDate: string) {
  const parsed = parseDeadline(product.deadline)
  if (!parsed || requestDate !== todayInput()) return ''
  const now = new Date()
  const limit = new Date()
  limit.setHours(parsed.h, parsed.min, 0, 0)
  const soon = new Date(limit.getTime() - 30 * 60 * 1000)
  if (now >= limit) return `${product.name} 발주마감 ${product.deadline}이 지났습니다. 내일 출고로 접수됩니다.`
  if (now >= soon) return `${product.name} 발주마감 ${product.deadline}까지 얼마 남지 않았습니다.`
  return ''
}

export function itemDeadlines(items: OrderItem[], requestDate: string) {
  return items
    .map((item) => {
      const product = products.find((p) => p.id === item.productId)
      return product ? deadlineWarning(product, requestDate) : ''
    })
    .filter(Boolean)
}

export function estimateShipping(items: OrderItem[], address: string) {
  if (items.length === 0) return 0
  const island = isIslandAddress(address)
  const allFree = items.every((item) => item.shipping === '무료')
  if (allFree) return island ? 5000 : 0
  return island ? 9000 : 4000
}

export function taxSplit(items: OrderItem[]) {
  return items.reduce(
    (acc, item) => {
      const amount = item.price * item.qty
      if (item.tax === '과세') acc.taxable += amount
      else acc.free += amount
      return acc
    },
    { taxable: 0, free: 0 },
  )
}

export function marginOf(items: OrderItem[]) {
  return items.reduce((sum, item) => {
    if (item.sellPrice == null) return sum
    return sum + (item.sellPrice - item.price) * item.qty
  }, 0)
}

export function matchProduct(query: string, mappings: ProductMapping[]) {
  const q = query.trim()
  if (!q) return null
  const mapped = mappings.find((m) => normalizeName(m.alias) === normalizeName(q))
  if (mapped) {
    const product = products.find((p) => p.id === mapped.productId && !p.soldOut)
    const option = product?.options.find((o) => o.name === mapped.optionName) ?? product?.options[0]
    if (product && option) {
      return { product, option, score: 100 }
    }
  }
  const needle = normalizeName(q)
  let best: { product: Product; option: (typeof products)[0]['options'][0]; score: number } | null = null
  for (const product of products) {
    if (product.soldOut) continue
    for (const option of product.options) {
      const hay = normalizeName(`${product.name}${option.name}`)
      let score = 0
      if (hay === needle) score = 95
      else if (hay.includes(needle) || needle.includes(hay)) score = 80
      else if (needle.length >= 2 && hay.includes(needle.slice(0, Math.min(6, needle.length)))) score = 55
      if (score && (!best || score > best.score)) best = { product, option, score }
    }
  }
  return best
}

export function toOrderItem(
  product: Product,
  optionName?: string,
  qty = 1,
  extra: Partial<OrderItem> = {},
): OrderItem {
  const option = product.options.find((o) => o.name === optionName) ?? product.options[0]
  return {
    productId: product.id,
    productName: product.name,
    optionName: option.name,
    image: product.image,
    qty,
    price: option.price,
    tax: option.tax,
    shipping: product.shipping,
    ...extra,
  }
}

export function mergeItem(list: OrderItem[], item: OrderItem) {
  const exists = list.find((row) => row.productId === item.productId && row.optionName === item.optionName)
  if (!exists) return [...list, item]
  return list.map((row) =>
    row.productId === item.productId && row.optionName === item.optionName
      ? { ...row, qty: row.qty + item.qty, sellPrice: item.sellPrice ?? row.sellPrice }
      : row,
  )
}

function splitLine(line: string) {
  if (line.includes('\t')) return line.split('\t').map((c) => c.trim())
  const cells: string[] = []
  let cur = ''
  let quoted = false
  for (const ch of line) {
    if (ch === '"') {
      quoted = !quoted
      continue
    }
    if (ch === ',' && !quoted) {
      cells.push(cur.trim())
      cur = ''
      continue
    }
    cur += ch
  }
  cells.push(cur.trim())
  return cells
}

const HEADER_MAP: Record<string, keyof BulkRow | 'skip'> = {
  수령인: 'customerName',
  주문자: 'customerName',
  주문자명: 'customerName',
  이름: 'customerName',
  전화번호: 'phone',
  연락처: 'phone',
  휴대폰: 'phone',
  우편번호: 'zipcode',
  주소: 'address',
  상세주소: 'addressDetail',
  상품명: 'productQuery',
  옵션명: 'productQuery',
  품목명: 'productQuery',
  수량: 'qty',
  배송메모: 'memo',
  메모: 'memo',
  판매채널: 'channel',
  채널: 'channel',
  수령희망일: 'requestDate',
  출고희망일: 'requestDate',
  외부주문번호: 'externalId',
  쇼핑몰주문번호: 'externalId',
}

export function parseBulkText(text: string, mappings: ProductMapping[]): BulkRow[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length < 2) return []
  const headers = splitLine(lines[0]).map((h) => h.replace(/\s/g, ''))
  const keys = headers.map((h) => HEADER_MAP[h] ?? null)
  return lines.slice(1).map((line, idx) => {
    const cells = splitLine(line)
    const row: BulkRow = {
      line: idx + 2,
      customerName: '',
      phone: '',
      zipcode: '',
      address: '',
      addressDetail: '',
      productQuery: '',
      qty: 1,
      memo: '',
      channel: '엑셀',
      requestDate: todayInput(),
      externalId: '',
      errors: [],
    }
    keys.forEach((key, i) => {
      if (!key || key === 'skip') return
      const value = cells[i] ?? ''
      if (key === 'qty') row.qty = Math.max(1, Number(value.replace(/\D/g, '')) || 1)
      else if (key === 'phone') row.phone = formatPhone(value)
      else (row[key] as string) = value
    })
    const matched = matchProduct(row.productQuery, mappings)
    if (matched) {
      row.match = {
        productId: matched.product.id,
        productName: matched.product.name,
        optionName: matched.option.name,
        price: matched.option.price,
        tax: matched.option.tax,
        shipping: matched.product.shipping,
        image: matched.product.image,
        score: matched.score,
      }
    }
    row.errors = validateRecipient(row)
    if (!row.productQuery) row.errors.push('상품명이 비어 있습니다.')
    if (!row.match) row.errors.push('상품을 매칭하지 못했습니다. 아래 목록에서 선택해 주세요.')
    if (row.match && products.find((p) => p.id === row.match?.productId)?.soldOut) row.errors.push('품절 상품입니다.')
    return row
  })
}

export function groupBulkRows(rows: BulkRow[]) {
  const groups = new Map<string, BulkRow[]>()
  for (const row of rows) {
    const key = `${row.phone}|${row.address}|${row.addressDetail}|${row.requestDate}`
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  return [...groups.values()]
}

export function recipientKey(entry: Pick<AddressBookEntry, 'phone' | 'address' | 'addressDetail'>) {
  return `${entry.phone}|${entry.address}|${entry.addressDetail}`
}

export function isDuplicateOrder(orders: Order[], phone: string, items: OrderItem[]) {
  const today = todayInput()
  const names = items.map((i) => i.optionName).sort().join('|')
  return orders.some(
    (o) =>
      o.createdAt.slice(0, 10) === today &&
      o.phone.replace(/\D/g, '') === phone.replace(/\D/g, '') &&
      o.status !== '취소' &&
      o.items
        .map((i) => i.optionName)
        .sort()
        .join('|') === names,
  )
}

export const EXCEL_TEMPLATE = [
  ['수령인', '전화번호', '우편번호', '주소', '상세주소', '상품명', '수량', '배송메모', '판매채널', '수령희망일', '외부주문번호'],
  ['한신영', '010-3344-7788', '05510', '서울 송파구 올림픽로 300', '잠실점', '골드키위', '2', '문앞', '스마트스토어', todayInput(), 'NS-1001'],
  ['한신영', '010-3344-7788', '05510', '서울 송파구 올림픽로 300', '잠실점', '조생 노지감귤', '1', '문앞', '스마트스토어', todayInput(), 'NS-1001'],
  ['오바다', '010-2222-3333', '63122', '제주 제주시 중앙로 2', '동문시장', '신안 활 흰다리새우', '3', '아이스팩', '쿠팡', todayInput(), 'CP-8821'],
]
