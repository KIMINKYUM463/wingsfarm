import type { ReactNode } from "react"
import { Black_Han_Sans, IBM_Plex_Sans_KR, Noto_Serif_KR } from "next/font/google"
import "@/app/WingsAIStudioShotForm/wings-shopping-v2/wings-shopping-v2.css"

const display = Black_Han_Sans({ weight: "400", subsets: ["latin"], variable: "--font-display", preload: false })
const serif = Noto_Serif_KR({ weight: ["500", "700", "900"], subsets: ["latin"], variable: "--font-serif-kr", preload: false })
const body = IBM_Plex_Sans_KR({
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  variable: "--font-body",
  preload: false,
})

export default function RemixShoppingV2Layout({ children }: { children: ReactNode }) {
  return (
    <div className={`${display.variable} ${body.variable} ${serif.variable} wings-shopping-v2 min-h-screen antialiased`}>
      {children}
    </div>
  )
}
