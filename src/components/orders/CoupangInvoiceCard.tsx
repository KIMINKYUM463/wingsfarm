"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, Button, Card, Notice, Table } from "@/components/ui";
import { buildWingInvoices, type WingInvoiceBox, type WingInvoiceResponse } from "@/lib/coupangWing";
import { errorMessage } from "@/lib/http";
import type { InvoiceResult } from "@/lib/orders";

/** 쿠팡에서 가져온 주문이면, 준비된 송장을 쿠팡 윙 API로 바로 등록한다 */
export function CoupangInvoiceCard({ results, headers }: { results: InvoiceResult[]; headers: string[] }) {
  const { items, skipped, coupang } = buildWingInvoices(results, headers);
  const [sending, setSending] = useState(false);
  const [boxes, setBoxes] = useState<WingInvoiceBox[] | null>(null);
  const [error, setError] = useState<React.ReactNode>("");

  if (!coupang) return null;
  const boxCount = new Set(items.map((i) => i.shipmentBoxId)).size;
  const ackCount = new Set(items.filter((i) => i.accept).map((i) => i.shipmentBoxId)).size;

  const send = async () => {
    if (!window.confirm(`쿠팡에 송장 ${boxCount}건을 등록할까요?\n등록하면 '배송지시'로 바뀌고 고객에게 배송 조회가 열려요. 되돌리려면 쿠팡 윙에서 송장 수정을 해야 해요.`)) return;
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/coupang/invoices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) });
      const data = (await res.json()) as WingInvoiceResponse;
      if (!data.configured)
        setError(
          <>
            쿠팡 윙 API 키가 없어요.{" "}
            <Link href="/settings" className="font-medium underline">
              설정 → 연결 상태
            </Link>
            에서 넣어 주세요.
          </>,
        );
      else if ("error" in data) setError(data.error);
      else setBoxes(data.boxes);
    } catch (err) {
      setError(errorMessage(err, "쿠팡에 보내지 못했어요. 일부는 등록됐을 수 있으니 쿠팡 윙에서 확인해 주세요."));
    } finally {
      setSending(false);
    }
  };

  const okCount = boxes?.filter((b) => b.ok).length ?? 0;

  return (
    <Card title="쿠팡에 송장 바로 등록">
      <p className="text-sm text-stone-600">
        준비된 송장 {boxCount}건(배송번호 기준)을 쿠팡 윙에 등록해요.
        {ackCount > 0 && ` 이 중 ${ackCount}건은 아직 결제완료라 상품준비중으로 먼저 바꿔요.`}
      </p>
      {skipped.length > 0 && (
        <Notice tone="warn" className="mt-3">
          <p className="font-medium">보내지 않는 {skipped.length}건 — 확인 뒤 쿠팡 윙에서 직접 처리하세요</p>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {skipped.slice(0, 20).map((s, i) => (
              <li key={i}>
                {s.label} — {s.reason}
              </li>
            ))}
          </ul>
        </Notice>
      )}
      <div className="mt-3 flex items-center gap-2">
        <Button onClick={send} disabled={sending || boxCount === 0 || boxes !== null}>
          {sending ? "쿠팡에 보내는 중…" : boxes ? `보냄 (${okCount}/${boxes.length} 성공)` : `쿠팡에 ${boxCount}건 등록`}
        </Button>
      </div>
      {error && (
        <Notice tone="loss" className="mt-3">
          {error}
        </Notice>
      )}
      {boxes && (
        <div className="mt-3 max-h-72 overflow-y-auto">
          <Table>
            <thead>
              <tr>
                <th>결과</th>
                <th>배송번호</th>
                <th>내용</th>
              </tr>
            </thead>
            <tbody>
              {[...boxes]
                .sort((a, b) => Number(a.ok) - Number(b.ok))
                .map((b) => (
                  <tr key={b.shipmentBoxId}>
                    <td>
                      <Badge tone={b.ok ? "good" : "loss"}>{b.ok ? "성공" : "실패"}</Badge>
                    </td>
                    <td className="text-xs tabular-nums">{b.shipmentBoxId}</td>
                    <td className="text-xs">{b.message}</td>
                  </tr>
                ))}
            </tbody>
          </Table>
        </div>
      )}
    </Card>
  );
}
