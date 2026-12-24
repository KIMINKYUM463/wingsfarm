"use client";

import { useEffect, useState } from "react";
import { Button, Card, Notice, PageHeader, Tabs } from "@/components/ui";
import { AutoOrderPanel } from "@/components/orders/AutoOrderPanel";
import { TurnupAdmin } from "@/components/orders/TurnupAdmin";
import { b2bCall } from "@/components/orders/TurnupOrder";
import { CoupangOrderLoader } from "@/components/orders/CoupangOrderLoader";
import { InvoiceMatcher } from "@/components/orders/InvoiceMatcher";
import { OrderBuilder, type OrderSource } from "@/components/orders/OrderBuilder";
import { TableLoader, type LoadedTable } from "@/components/TableLoader";
import { detectMapping, findHeaderRow, toOrders } from "@/lib/orders";
import { matchSku } from "@/lib/skuMatch";
import { useAppStore } from "@/store/useAppStore";

// 개별 작업: 자동 발주에 다 들어 있지만, 쿠팡 키 없이 엑셀로 하나씩 할 때 쓴다
const TABS = [
  { id: "auto", label: "⚡ 자동 발주·송장" },
  { id: "manual", label: "🧾 개별 작업" },
] as const;
const ADMIN_TAB = { id: "turnup", label: "🏢 턴업 발주 관리" } as const;
type Tab = (typeof TABS)[number]["id"] | typeof ADMIN_TAB.id;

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
  const [operator, setOperator] = useState(false);
  useEffect(() => {
    b2bCall()
      .then((j) => setOperator(!!j.operator))
      .catch(() => {});
  }, []);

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
        고객 정보는 이 브라우저에서만 쓰고 저장하지 않아요.
        <br />
        새로고침하면 다시 불러와 주세요.
      </Notice>
    </Card>
  );

  return (
    <>
      <PageHeader
        title="발주 자동화"
        description="쿠팡 주문을 모아 턴업에 발주하면, 송장은 턴업이 쿠팡에 넣어 줘요."
      />
      <Tabs tabs={operator ? [...TABS, ADMIN_TAB] : TABS} value={tab} onChange={setTab} className="mb-5" />

      {source && tab === "manual" && (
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
      {tab === ADMIN_TAB.id && <TurnupAdmin />}
      <div hidden={tab !== "manual"} className="grid items-start gap-5 lg:grid-cols-2">
        <section className="min-w-0">
          <h2 className="mb-3 text-lg font-bold text-stone-800">📦 발주서 만들기</h2>
          {source ? (
            <OrderBuilder source={source} orders={orders} onMappingChange={(mapping) => setSource({ ...source, mapping })} />
          ) : (
            orderLoader("1. 주문 불러오기")
          )}
        </section>
        <section className="min-w-0">
          <h2 className="mb-3 text-lg font-bold text-stone-800">🚚 송장 파일 바꾸기</h2>
          <InvoiceMatcher
            orders={orders}
            headers={source?.headers ?? []}
            orderLoader={source ? null : <Notice tone="warn">왼쪽에서 주문을 먼저 불러와 주세요.<br />송장과 주문번호로 맞춰요.</Notice>}
          />
        </section>
      </div>
    </>
  );
}
