"use client";

import { errorMessage } from "@/lib/http";
import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Notice, Select, TextInput } from "@/components/ui";
import type { Job } from "@/lib/autoOrder";
import { B2B_OPTIONS, B2B_STATUS_TEXT, findOption, shippingFee, suggestOption, won, type B2bOrder, type B2bStatus } from "@/lib/b2b/order";

export type B2bStatusRes = {
  operator: boolean;
  bank: string;
  payer: string;
  links: Record<string, string>;
  orders: B2bOrder[];
  admin?: { bank: string; orders: B2bOrder[]; counts: Record<"wait" | "paid" | "sent", number>; log: { at: string; text: string }[] };
  error?: string;
  result?: Record<string, number> & { errors?: string[] };
  sheet?: { rows: string[][]; count: number; errors: string[] };
};

export const B2B_TONE: Record<B2bStatus, "default" | "good" | "warn" | "loss" | "info"> = { wait: "warn", paid: "info", sent: "info", done: "good", cancel: "default" };

const GROUPS = Map.groupBy(B2B_OPTIONS, (o) => o.product);

export async function b2bCall(body?: Record<string, unknown>): Promise<B2bStatusRes> {
  const res = await fetch("/api/b2b", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  return res.json();
}

/** 턴업 옵션 고르기 (상품별로 묶음) */
export function OptionSelect({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <Select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="w-full text-sm">
      <option value="">— 턴업 상품 고르기 —</option>
      {[...GROUPS].map(([product, opts]) => (
        <optgroup key={product} label={product}>
          {opts.map((o) => (
            <option key={o.key} value={o.key}>
              {o.name} · {won(o.price)}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}

/** 수강생: 모은 쿠팡 주문을 턴업 상품과 연결해 발주하고 입금 */
export function TurnupOrder({ jobs, reload, disabled }: { jobs: Job[]; reload: () => void; disabled?: boolean }) {
  const [d, setD] = useState<B2bStatusRes | null>(null);
  const [busy, setBusy] = useState(false);
  const [payer, setPayer] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "loss"; text: string } | null>(null);

  const run = useCallback(async (body: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      const j = await b2bCall(body);
      if (j.orders) setD(j);
      if (j.error) setMsg({ tone: "loss", text: j.error });
      return j;
    } catch (err) {
      setMsg({ tone: "loss", text: errorMessage(err, "처리하지 못했어요. 다시 시도해 주세요.") });
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    b2bCall()
      .then((j) => (j.orders ? setD(j) : setMsg({ tone: "loss", text: j.error ?? "턴업 발주를 불러오지 못했어요." })))
      .catch(() => {});
  }, []);

  if (!d) return <p className="text-sm text-stone-500">불러오는 중…</p>;

  // 저장된 연결이 없으면 이름이 비슷한 턴업 상품을 추천해 둔다 (발주할 때 함께 저장)
  const pick = (vid: string, name: string) => d.links[vid] ?? suggestOption(name);
  const items = jobs.flatMap((j) => j.items);
  const ready = jobs.filter((j) => j.items.every((it) => findOption(pick(it.vendorItemId, it.name))));
  const total = ready.reduce((n, j) => {
    const opts = j.items.map((it) => ({ ...findOption(pick(it.vendorItemId, it.name))!, qty: it.qty }));
    return n + opts.reduce((m, o) => m + o.price * o.qty, 0) + shippingFee(opts, false);
  }, 0);
  const waiting = d.orders.filter((o) => o.status === "wait");

  const submit = async () => {
    if (!d.payer) return setMsg({ tone: "loss", text: "입금자명을 먼저 적고 저장해 주세요." });
    if (!confirm(`턴업에 ${ready.length}건을 발주할까요?\n\n약 ${won(total)} (제주·도서산간은 배송비가 더 붙어요)\n발주 뒤 안내된 계좌로 입금하면 턴업이 출고해요.`)) return;
    for (const it of items) {
      const key = pick(it.vendorItemId, it.name);
      if (key && d.links[it.vendorItemId] !== key) await b2bCall({ action: "link", vendorItemId: it.vendorItemId, option: key });
    }
    const j = await run({ action: "submit" });
    if (j?.result) {
      setMsg({ tone: "good", text: `턴업에 ${j.result.count}건을 발주했어요. ${won(j.result.total)}을 입금해 주세요.${j.result.unlinked ? ` 턴업 상품을 못 고른 ${j.result.unlinked}건은 남겨 뒀어요.` : ""}` });
      reload();
    }
  };

  return (
    <div className="space-y-3">
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-stone-700">입금자명</span>
        <TextInput value={payer ?? d.payer} onChange={(e) => setPayer(e.target.value)} placeholder="입금할 때 쓰는 이름" className="max-w-48" />
        <Button variant="secondary" disabled={busy || payer === null || !payer.trim()} onClick={() => run({ action: "payer", payer }).then(() => setPayer(null))}>
          저장
        </Button>
        {!d.payer && <span className="text-xs text-rose-600">처음 한 번만 적으면 돼요. 턴업이 이 이름으로 입금을 확인해요.</span>}
      </div>
      {jobs.length ? (
        <ul className="space-y-2">
          {jobs.map((j) =>
            j.items.map((it) => {
              const key = pick(it.vendorItemId, it.name);
              return (
                <li key={`${j.box}-${it.vendorItemId}`} className="grid gap-2 rounded-lg bg-white p-3 text-sm sm:grid-cols-2 sm:items-center">
                  <span className="text-stone-700">
                    {it.name} <b>×{it.qty}</b>
                    {key && !d.links[it.vendorItemId] && <span className="ml-1 text-xs text-emerald-700">(추천)</span>}
                  </span>
                  <OptionSelect value={key} disabled={busy || disabled} onChange={(v) => run({ action: "link", vendorItemId: it.vendorItemId, option: v })} />
                </li>
              );
            }),
          )}
        </ul>
      ) : (
        <p className="text-sm text-stone-500">발주할 새 주문이 없어요. 1단계에서 주문을 모아 주세요.</p>
      )}
      <p className="text-xs text-stone-500">한 번 고른 상품은 기억해서 다음 주문부터 자동으로 연결돼요. 쿠팡 1개 = 턴업 1개로 발주해요.</p>
      <Button disabled={busy || disabled || !ready.length} onClick={submit}>
        {busy ? "처리하는 중…" : ready.length ? `🧺 턴업에 발주하기 (${ready.length}건 · 약 ${won(total)})` : "🧺 발주할 주문 없음"}
      </Button>

      {!!waiting.length && (
        <Notice tone="warn">
          입금할 금액: <b>{won(waiting.reduce((n, o) => n + o.total, 0))}</b> ({waiting.length}건)
          <br />
          {d.bank || "입금 계좌는 턴업에 문의해 주세요."}
        </Notice>
      )}

      {!!d.orders.length && (
        <details className="text-sm" open={!!waiting.length}>
          <summary className="cursor-pointer text-stone-600">내 턴업 발주 {d.orders.length}건</summary>
          <ul className="mt-2 divide-y divide-stone-100">
            {d.orders.slice(0, 30).map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-2 py-2">
                <Badge tone={B2B_TONE[o.status]}>{B2B_STATUS_TEXT[o.status]}</Badge>
                <span className="text-stone-700">{o.items.map((it) => `${it.optionName} ×${it.qty}`).join(", ")}</span>
                <b>{won(o.total)}</b>
                {o.invoice && <span className="text-xs text-stone-500">{o.courier} {o.invoice}</span>}
                {o.status === "wait" && (
                  <button type="button" disabled={busy} className="text-xs text-stone-500 underline" onClick={() => confirm("이 발주를 취소할까요?") && run({ action: "cancel", id: o.id }).then(reload)}>
                    취소
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
