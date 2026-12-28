export type TaxType = '과세' | '비과세'

export type ProductOption = {
  name: string
  price: number
  tax: TaxType
}

export type Product = {
  id: string
  name: string
  image: string
  category: string
  deadline: string
  tax: TaxType
  shipping: string
  note: string
  origin?: string
  carrier: string
  description: string
  options: ProductOption[]
  baseShipping: string
  islandShipping: string
  soldOut?: boolean
}

export type OrderStatus = '결제대기' | '예치금미입금' | '발주완료' | '출고중' | '배송완료' | '취소'

export type PaymentMethod = '예치금' | '무통장입금'

export type OrderItem = {
  productId: string
  productName: string
  optionName: string
  image: string
  qty: number
  price: number
  tax: TaxType
  shipping: string
  sellPrice?: number
  itemMemo?: string
  externalName?: string
}

export type OrderSource = '단건' | '엑셀' | '재주문'

export type Order = {
  id: string
  createdAt: string
  customerName: string
  phone: string
  zipcode: string
  address: string
  addressDetail: string
  requestDate: string
  items: OrderItem[]
  shippingFee: number
  memo: string
  status: OrderStatus
  paymentMethod: PaymentMethod
  paidAt?: string
  channel?: string
  externalId?: string
  trackingNo?: string
  carrier?: string
  source?: OrderSource
  addressIssue?: boolean
}

export type AddressBookEntry = {
  id: string
  label: string
  customerName: string
  phone: string
  zipcode: string
  address: string
  addressDetail: string
}

export type ProductMapping = {
  alias: string
  productId: string
  optionName: string
}

export type DraftOrder = {
  customerName: string
  phone: string
  zipcode: string
  address: string
  addressDetail: string
  requestDate: string
  memo: string
  paymentMethod: PaymentMethod
  channel: string
  externalId: string
  items: OrderItem[]
  savedAt: string
}

export type BulkMatch = {
  productId: string
  productName: string
  optionName: string
  price: number
  tax: TaxType
  shipping: string
  image: string
  score: number
}

export type BulkRow = {
  line: number
  customerName: string
  phone: string
  zipcode: string
  address: string
  addressDetail: string
  productQuery: string
  qty: number
  memo: string
  channel: string
  requestDate: string
  externalId: string
  match?: BulkMatch
  errors: string[]
}

export type Inquiry = {
  id: string
  orderId?: string
  title: string
  body: string
  createdAt: string
  status: '대기' | '답변완료'
  replies: { id: string; body: string; from: 'seller' | 'cs'; createdAt: string }[]
}

export type ClaimType = '취소' | '교환' | '반품'

export type Claim = {
  id: string
  orderId: string
  type: ClaimType
  reason: string
  status: '접수' | '처리중' | '완료' | '거절'
  createdAt: string
}

export type LedgerType = '충전' | '사용' | '환불'

export type Ledger = {
  id: string
  type: LedgerType
  amount: number
  memo: string
  createdAt: string
}

export type Notice = {
  id: string
  title: string
  body: string
  pinned?: boolean
  createdAt: string
}

export type AppNotification = {
  id: string
  title: string
  body: string
  read: boolean
  href: string
  createdAt: string
}

export type User = {
  company: string
  role: string
  manager: string
  phone: string
  email: string
}

export type AppState = {
  user: User | null
  deposit: number
  orders: Order[]
  inquiries: Inquiry[]
  claims: Claim[]
  ledger: Ledger[]
  notices: Notice[]
  notifications: AppNotification[]
  draftItems: OrderItem[]
  addressBook: AddressBookEntry[]
  mappings: ProductMapping[]
  draftOrder: DraftOrder | null
}
