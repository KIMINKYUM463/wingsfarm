"use client";

import { AppLink } from "@/components/AppLink";

/**
 * 윙스팜 B2B — 수강생이 상품을 보고 발주를 넣는 도매몰. 사이드바 없이 전체 화면.
 * shortcut: 지금은 wingsfarmb2b 데모(public/b2b-app, 브라우저 저장)를 그대로 띄운다. 실제 운영은 supabase/b2b.sql(예치금 차감)로 서버에 옮길 때.
 */
export default function OrderPage() {
  return (
    <div className="fixed inset-0 z-50 bg-white">
      <iframe title="윙스팜 B2B" src="/b2b-app/index.html" className="h-full w-full border-0" allow="clipboard-read; clipboard-write" />
      <AppLink
        href="/"
        className="fixed bottom-4 left-4 z-[60] rounded-full bg-stone-900/85 px-4 py-2 text-sm font-semibold text-white shadow-lg backdrop-blur hover:bg-stone-900"
      >
        ← 윙스팜AI
      </AppLink>
    </div>
  );
}
