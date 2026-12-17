"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Field, Notice, Select } from "@/components/ui";
import type { LoadedTable } from "@/components/TableLoader";
import type { WingOrdersResponse } from "@/lib/coupangWing";
import { errorMessage } from "@/lib/http";

const DAY_OPTIONS = [1, 3, 7, 14, 30];

/** 쿠팡 윙 Open API로 아직 발송 안 한 주문(결제완료·상품준비중)을 가져와 주문 표로 넘긴다 */
export function CoupangOrderLoader({ onLoad }: { onLoad: (table: LoadedTable) => void }) {
  const [days, setDays] = useState(7);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ tone: "warn" | "loss"; text: React.ReactNode } | null>(null);

  const load = async () => {
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/coupang/orders?days=${days}`, { cache: "no-store" });
      const data = (await res.json()) as WingOrdersResponse;
      if (!data.configured) {
        setMessage({
          tone: "warn",
          text: (
            <>
              쿠팡 윙 API 키가 없어요.{" "}
              <Link href="/settings" className="font-medium underline">
                설정 → 연결 상태
              </Link>
              에서 쿠팡 윙 Open API 키 3개를 넣어 주세요.
            </>
          ),
        });
      } else if ("error" in data) {
        setMessage({ tone: "loss", text: data.error });
      } else if (data.rows.length < 2) {
        setMessage({ tone: "warn", text: `${data.from} ~ ${data.to}에 발주할 새 주문이 없어요.` });
      } else {
        onLoad({ name: `쿠팡 주문 ${data.from} ~ ${data.to}`, rows: data.rows });
      }
    } catch (err) {
      setMessage({ tone: "loss", text: errorMessage(err, "주문을 가져오지 못했어요.") });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-600">쿠팡에서 결제완료·상품준비중인 주문을 바로 가져와요. 파일을 내려받을 필요 없어요.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="기간 (오늘 포함)">
          <Select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {DAY_OPTIONS.map((d) => (
              <option key={d} value={d}>
                최근 {d}일
              </option>
            ))}
          </Select>
        </Field>
        <Button onClick={load} disabled={loading}>
          {loading ? "가져오는 중…" : "쿠팡 주문 가져오기"}
        </Button>
      </div>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <p className="text-xs text-stone-500">
        이미 발송한 주문은 빠져요. 송장 등록은 아직 자동이 아니라서, 송장 회신 탭에서 만든 파일을 쿠팡 윙에 올려 주세요.
      </p>
    </div>
  );
}
