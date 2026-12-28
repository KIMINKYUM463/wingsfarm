import type { Order, Product } from './types'

export const IMG_BASE = 'https://cdn3.yourlove.co.kr/table063/img/prtimg/'

export const PLACEHOLDER =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 300'><rect fill='%23eef2ea' width='400' height='300'/><text x='200' y='158' text-anchor='middle' fill='%237d8a80' font-size='18' font-family='sans-serif'>턴업팜</text></svg>"

export function won(n: number) {
  return `￦${n.toLocaleString('ko-KR')}`
}

export function formatDate(iso: string) {
  const d = new Date(iso)
  const pad = (v: number) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function todayInput() {
  const d = new Date()
  const pad = (v: number) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function phoneTail(phone: string) {
  return phone.replace(/\D/g, '').slice(-4)
}

export function matchesOrderQuery(order: Order, q: string) {
  const query = q.trim().toLowerCase()
  if (!query) return true
  return (
    order.customerName.toLowerCase().includes(query) ||
    order.phone.replace(/\D/g, '').includes(query.replace(/\D/g, '')) ||
    phoneTail(order.phone) === query ||
    order.id.toLowerCase().includes(query)
  )
}

export function productPrice(product: Product) {
  return Math.min(...product.options.map((option) => option.price))
}

export function imageUrl(file: string) {
  return IMG_BASE + file
}

export { estimateShipping, isIslandAddress, taxSplit, marginOf } from './orderEngine'

export function orderGoodsTotal(order: Pick<Order, 'items'>) {
  return order.items.reduce((sum, item) => sum + item.price * item.qty, 0)
}

export function orderTotal(order: Pick<Order, 'items' | 'shippingFee'>) {
  return orderGoodsTotal(order) + order.shippingFee
}

export function nextId(prefix: string) {
  const stamp = todayInput().replaceAll('-', '')
  const rand = String(Math.floor(Math.random() * 900) + 100)
  return `${prefix}-${stamp}-${rand}`
}

export function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
    .join('\n')
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function statusClass(status: string) {
  if (status === '발주완료' || status === '답변완료' || status === '완료') return 'ok'
  if (status === '출고중' || status === '처리중') return 'warn'
  if (status === '배송완료') return 'done'
  if (status === '취소' || status === '거절') return 'bad'
  return 'wait'
}
