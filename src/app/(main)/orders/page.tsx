"use client";

import { Fragment, useState } from "react";
import { Button, Card, Notice, PageHeader, Tabs } from "@/components/ui";
import { AutoOrderPanel } from "@/components/orders/AutoOrderPanel";
import { CoupangOrderLoader } from "@/components/orders/CoupangOrderLoader";
import { InvoiceMatcher } from "@/components/orders/InvoiceMatcher";
import { OrderBuilder, type OrderSource } from "@/components/orders/OrderBuilder";
import { TableLoader, type LoadedTable } from "@/components/TableLoader";
import { detectMapping, findHeaderRow, toOrders } from "@/lib/orders";
import { matchSku } from "@/lib/skuMatch";
import { useAppStore } from "@/store/useAppStore";

const MAIN_TABS = [{ id: "auto", label: "⚡ 자동 발주·송장" }] as const;
// 자동 발주에 다 들어 있지만, 쿠팡 키 없이 엑셀로 하나씩 할 때 쓰는 단계
const SINGLE_TABS = [
  { id: "purchase", label: "📦 발주서 만들기" },
  { id: "invoice", label: "🚚 송장 파일 바꾸기" },
] as const;
type Tab = (typeof MAIN_TABS)[number]["id"] | (typeof SINGLE_TABS)[number]["id"];

const LOAD_TABS = [
  { id: "coupang", label: "쿠팡에서 가져오기" },
  { id: "file", label: "마켓 주문 파일" },
] as const;
type LoadTab = (typeof LOAD_TABS)[number]["id"];

function toSource(table: LoadedTable, warnings: string[] = []): OrderSource {
  const headerRow = findHeaderRow(table.rows);
  const headers = table.rows[headerRow];
  return { name: table.name, headers, body: table.rows.slice(headerRow + 1), mapping: detectMapping(headers), warnings };
}

export default function OrdersPage() {
  const skus = useAppStore((s) => s.skus);
  const [tab, setTab] = useState<Tab>("auto");
  const [loadTab, setLoadTab] = useState<LoadTab>("coupang");
  const [source, setSource] = useState<OrderSource | null>(null);

  const orders = source ? toOrders(source.body, source.mapping).map((o) => ({ ...o, sku: matchSku(o, skus) })) : [];

  const orderLoader = (title: string, intro?: string) => (
    <Card title={title}>
      {intro && <p className="mb-3 text-sm text-stone-600">{intro}</p>}
      <Tabs tabs={LOAD_TABS} value={loadTab} onChange={setLoadTab} className="mb-4" />
      {loadTab === "coupang" ? (
        <CoupangOrderLoader onLoad={(table) => setSource(toSource(table))} />
      ) : (
        <TableLoader
          onLoad={([table]) => setSource(toSource(table))}
          hint="스마트스토어 '주문 엑셀 다운로드'·쿠팡 'DeliveryList' 등 그대로. 암호가 걸린 파일은 엑셀에서 암호를 풀고 저장해 주세요."
        />
      )}
      <Notice className="mt-4">
        주문(고객 이름·연락처·주소)은 이 브라우저 안에서만 처리되고 어디에도 저장되지 않아요. 새로고침하면 다시 불러와야 해요.
      </Notice>
    </Card>
  );

  return (
    <>
      <PageHeader
        title="발주 자동화"
        description="쿠팡 주문을 모으고, 송장 엑셀만 올리면 쿠팡에 자동 입력해요."
      />
      {/* 한 줄 탭 — 자동 | 구분선 | 개별 작업 두 개 */}
      <div role="tablist" className="mb-5 inline-flex flex-wrap items-center rounded-xl border border-stone-200 bg-white p-1">
        {[...MAIN_TABS, ...SINGLE_TABS].map((t, i) => (
          <Fragment key={t.id}>
            {i === MAIN_TABS.length && (
              <span className="mx-2 flex items-center gap-2 text-xs text-stone-400">
                <span className="h-5 w-px bg-stone-200" />
                개별 작업
              </span>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-4 py-2 text-sm font-medium transition ${tab === t.id ? "bg-emerald-600 text-white shadow-sm" : "text-stone-600 hover:bg-stone-50"}`}
            >
              {t.label}
            </button>
          </Fragment>
        ))}
      </div>

      {source && tab !== "auto" && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-100 px-4 py-2 text-sm text-stone-600">
          <span>
            불러온 주문: <b className="text-stone-800">{source.name}</b> · {orders.length}건
          </span>
          <Button variant="ghost" onClick={() => setSource(null)}>
            다른 주문 불러오기
          </Button>
        </div>
      )}

      <div hidden={tab !== "auto"}>
        <AutoOrderPanel />
      </div>
      <div hidden={tab !== "purchase"}>
        {source ? (
          <OrderBuilder source={source} orders={orders} onMappingChange={(mapping) => setSource({ ...source, mapping })} />
        ) : (
          orderLoader("1. 오늘 주문 불러오기")
        )}
      </div>
      <div hidden={tab !== "invoice"}>
        {/* 송장 탭은 송장 파일이 먼저 — 주문은 맞추는 데만 쓴다 */}
        <InvoiceMatcher orders={orders} headers={source?.headers ?? []} orderLoader={source ? null : orderLoader("2. 송장과 맞출 주문 불러오기", "쿠팡이면 아래 버튼만 누르세요. 아직 발송 안 한 주문을 가져와 송장 파일과 주문번호로 맞춰요.")} />
      </div>
    </>
  );
}
