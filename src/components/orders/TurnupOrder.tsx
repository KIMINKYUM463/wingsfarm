"use client";

import Link from "next/link";
import { errorMessage } from "@/lib/http";
import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Notice, Select, Switch } from "@/components/ui";
import type { Job } from "@/lib/autoOrder";
import { aliasOf, optionFor, orderTotal, type TurnupMapping, type TurnupOption, type TurnupOrder as PortalOrder } from "@/lib/turnup";

type Status =
  | { configured: false; url: string; error?: string }
  | { configured: true; url: string; user: string; deposit: number; options: TurnupOption[]; mappings: TurnupMapping[]; orders: PortalOrder[]; self?: string[]; error?: string };
type Res = Status & { error?: string; result?: { count?: number; unlinked?: number; self?: number; failed?: number; errors?: string[]; uploaded?: number } };

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

async function call(body?: Record<string, unknown>): Promise<Res> {
  const res = await fetch("/api/b2b", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  return res.json();
}

/** 수강생: 모은 쿠팡 주문을 내 턴업팜 계정으로 발주. 예치금 충전·결제는 턴업팜에서 */
export function TurnupOrder({ jobs, reload, disabled, auto, setAuto }: { jobs: Job[]; reload: () => void; disabled?: boolean; auto: boolean; setAuto: (v: boolean) => void }) {
  const [d, setD] = useState<Res | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "loss"; text: string } | null>(null);

  const run = useCallback(async (body?: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      const j = await call(body);
      if ("configured" in j) setD(j);
      if (j.error) setMsg({ tone: "loss", text: j.error });
      return j;
    } catch (err) {
      setMsg({ tone: "loss", text: errorMessage(err, "턴업팜에 연결하지 못했어요. 다시 시도해 주세요.") });
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    call()
      .then((j) => ("configured" in j ? setD(j) : setMsg({ tone: "loss", text: (j as { error?: string }).error ?? "턴업팜에 연결하지 못했어요." })))
      .catch(() => setMsg({ tone: "loss", text: "턴업팜에 연결하지 못했어요." }));
  }, []);

  if (!d) return <p className="text-sm text-stone-500">{msg ? msg.text : "턴업팜에 연결하는 중…"}</p>;
  if (!d.configured)
    return (
      <Notice tone="warn">
        {d.error ?? (
          <>
            턴업팜 아이디·비밀번호를 <Link href="/keys" className="font-medium underline">내 API 키</Link>에 넣으면 여기서 바로 발주돼요.
          </>
        )}
      </Notice>
    );

  const items = [...new Map(jobs.flatMap((j) => j.items).map((it) => [aliasOf(it.name), it])).values()];
  const isSelf = (name: string) => (d.self ?? []).includes(aliasOf(name));
  const linked = (name: string) => (isSelf(name) ? undefined : optionFor(name, d.options, d.mappings));
  const ready = jobs.filter((j) => j.items.every((it) => linked(it.name)));
  const goods = ready.reduce((n, j) => n + j.items.reduce((m, it) => m + (linked(it.name)?.price ?? 0) * it.qty, 0), 0);
  const unpaid = d.orders.filter((o) => o.status === "결제대기" || o.status === "예치금미입금");

  const submit = async () => {
    if (!confirm(`턴업팜에 ${ready.length}건을 발주할까요?\n\n상품 약 ${won(goods)} + 배송비\n예치금이 모자라면 턴업팜에서 충전한 뒤 결제해 주세요.`)) return;
    const j = await run({ action: "submit" });
    const r = j?.result;
    if (r) {
      setMsg({ tone: r.failed ? "loss" : "good", text: `턴업팜에 ${r.count}건을 발주했어요.${r.unlinked ? ` 상품을 못 고른 ${r.unlinked}건은 남겨 뒀어요.` : ""}${r.self ? ` 직접 소싱 상품이 든 ${r.self}건은 발주하지 않았어요.` : ""}${r.failed ? ` 실패 ${r.failed}건: ${r.errors?.join(" / ")}` : ""}` });
      reload();
    }
  };

  const link = async (name: string, option: string) => {
    const j = await run({ action: "link", name, option });
    if (j && !j.error && option === "self") setMsg({ tone: "good", text: "직접 소싱 상품으로 표시했어요. 이 상품이 든 주문은 턴업팜에 발주하지 않아요." });
    else if (j && !j.error) setMsg({ tone: "good", text: auto ? "연결했어요. 자동 발주가 켜져 있어 20분 안에 턴업팜에 발주돼요. 지금 하려면 아래 발주하기를 눌러 주세요." : "연결했어요. 아래 발주하기를 누르면 턴업팜에 발주돼요." });
  };

  const tracking = async () => {
    const j = await run({ action: "tracking" });
    if (j?.result) {
      const n = j.result.uploaded ?? 0;
      setMsg({ tone: "good", text: n ? `턴업팜 운송장 ${n}건을 쿠팡에 넣었어요.` : "아직 턴업팜에 나온 운송장이 없어요. 관리자가 송장을 등록하면 들어와요." });
      reload();
    }
  };

  return (
    <div className="space-y-3">
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="text-stone-600">
          턴업팜 <b className="text-stone-800">{d.user}</b> · 예치금 <b className="text-stone-800">{won(d.deposit)}</b>
        </span>
        <a href={`${d.url}/payments`} target="_blank" rel="noreferrer" className="text-emerald-700 underline">
          예치금 충전·결제 ↗
        </a>
      </div>
      <Switch on={auto} onChange={setAuto} label="주문을 모으면 턴업팜에 자동 발주하고, 운송장은 쿠팡에 자동 입력" />

      {items.length ? (
        <ul className="space-y-2">
          {items.map((it) => {
            const o = linked(it.name);
            return (
              <li key={it.vendorItemId + it.name} className="grid gap-2 rounded-lg bg-white p-3 text-sm sm:grid-cols-2 sm:items-center">
                <span className="text-stone-700">{it.name}</span>
                <Select value={isSelf(it.name) ? "self" : (o?.id ?? "")} disabled={busy || disabled} onChange={(e) => e.target.value && link(it.name, e.target.value)} className="w-full text-sm">
                  <option value="">— 턴업 상품 고르기 —</option>
                  <option value="self">직접 소싱 (턴업팜 발주 안 함)</option>
                  {[...Map.groupBy(d.options, (x) => x.productName)].map(([product, opts]) => (
                    <optgroup key={product} label={product}>
                      {opts.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name} · {won(x.price)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </Select>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-stone-500">발주할 새 주문이 없어요. 1단계에서 주문을 모아 주세요.</p>
      )}
      <p className="text-xs text-stone-500">한 번 고른 상품은 턴업팜에 기억돼 다음 주문부터 자동으로 연결돼요.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || disabled || !ready.length} onClick={submit}>
          {busy ? "처리하는 중…" : ready.length ? `🧺 턴업팜에 발주하기 (${ready.length}건)` : "🧺 발주할 주문 없음"}
        </Button>
        <Button variant="secondary" disabled={busy || disabled} onClick={tracking}>
          운송장 가져오기
        </Button>
      </div>

      {!!unpaid.length && (
        <Notice tone="warn">
          결제할 발주 {unpaid.length}건 · 약 <b>{won(unpaid.reduce((n, o) => n + orderTotal(o), 0))}</b>
          <br />
          턴업팜 <b>예치금·결제</b>에서 충전(입금)하고 결제해야 출고돼요.
        </Notice>
      )}

      {!!d.orders.length && (
        <details className="text-sm">
          <summary className="cursor-pointer text-stone-600">턴업팜 쿠팡 발주 {d.orders.length}건</summary>
          <ul className="mt-2 divide-y divide-stone-100">
            {d.orders.slice(0, 30).map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-2 py-2">
                <Badge tone={o.status === "취소" ? "default" : o.trackingNo ? "good" : unpaid.includes(o) ? "warn" : "info"}>{o.status}</Badge>
                <span className="text-stone-700">{o.items.map((it) => `${it.productName ?? ""} ${it.optionName ?? ""} ×${it.qty}`).join(", ")}</span>
                <b>{won(orderTotal(o))}</b>
                {o.trackingNo && (
                  <span className="text-xs text-stone-500">
                    {o.carrier} {o.trackingNo}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
