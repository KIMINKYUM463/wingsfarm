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

