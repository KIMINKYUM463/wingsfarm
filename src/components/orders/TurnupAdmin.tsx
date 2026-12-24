"use client";

import { errorMessage } from "@/lib/http";
import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, Notice, TextInput } from "@/components/ui";
import { downloadBlob } from "@/lib/file";
import { toDateKey } from "@/lib/format";
import { parseTrackingSheet } from "@/lib/autoOrder";
import { readXlsx, writeXlsx } from "@/lib/xlsx";
import { B2B_STATUS_TEXT, won, type B2bOrder } from "@/lib/b2b/order";
import { B2B_TONE, b2bCall, type B2bStatusRes } from "./TurnupOrder";

const ADMINPLUS = "https://table063.adminplus.co.kr/partner-app/";
const when = (iso: string) => new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** 운영자: 수강생 발주 입금 확인 → 어드민플러스 발주 엑셀 → 송장 엑셀을 올리면 수강생별 쿠팡에 입력 */
export function TurnupAdmin() {
  const [d, setD] = useState<B2bStatusRes | null>(null);
  const [bank, setBank] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ tone: "good" | "loss"; text: string } | null>(null);

  const run = useCallback(async (body: Record<string, unknown>, label = String(body.action)) => {
    setBusy(label);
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
      setBusy("");
    }
  }, []);

  useEffect(() => {
    const load = () =>
      b2bCall()
        .then((j) => (j.admin ? setD(j) : setMsg({ tone: "loss", text: j.error ?? "운영자만 볼 수 있어요." })))
        .catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);

  if (!d?.admin) return msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : <Card>불러오는 중…</Card>;
  const a = d.admin;
  const open = a.orders.filter((o) => o.status !== "done" && o.status !== "cancel");
  const waitBy = Map.groupBy(
    open.filter((o) => o.status === "wait"),
    (o) => o.email,
  );
  const paidTotal = open.filter((o) => o.status === "paid").reduce((n, o) => n + o.total, 0);

  const sheet = async () => {
    const j = await run({ action: "sheet" }, "발주 엑셀");
    const sh = j?.sheet;
    if (!sh) return;
    const errs = sh.errors.length ? ` 문제: ${sh.errors.join(" / ")}` : "";
    if (!sh.count) return setMsg({ tone: "loss", text: `엑셀로 받을 발주가 없어요.${errs}` });
    try {
      downloadBlob(await writeXlsx(sh.rows, "주문"), `턴업발주_${toDateKey(new Date())}_${sh.count}건.xlsx`);
      setMsg({ tone: errs ? "loss" : "good", text: `어드민플러스 발주 엑셀 ${sh.count}건을 받았어요.${errs}` });
    } catch (err) {
      setMsg({ tone: "loss", text: errorMessage(err, "엑셀을 만들지 못했어요.") });
    }
  };

  const tracking = async (file: File) => {
    try {
      const parsed = parseTrackingSheet(await readXlsx(await file.arrayBuffer()));
      if (parsed.error) return setMsg({ tone: "loss", text: parsed.error });
      const r = (await run({ action: "tracking", rows: parsed.rows }, "송장 입력"))?.result;
      if (r) setMsg({ tone: r.failed ? "loss" : "good", text: `수강생 쿠팡에 송장 ${r.done}건 입력${r.failed ? ` · 실패 ${r.failed}건(아래 목록)` : ""}${r.unknown ? ` · 턴업 발주가 아닌 줄 ${r.unknown}건은 건너뜀` : ""}${r.errors?.length ? ` · ${r.errors.join(" / ")}` : ""}` });
    } catch (err) {
      setMsg({ tone: "loss", text: errorMessage(err, "처리하지 못했어요. 다시 시도해 주세요.") });
    }
  };

  const row = (o: B2bOrder) => (
    <tr key={o.id} className="border-t border-stone-100 align-top">
      <td className="whitespace-nowrap py-2 pr-3 text-stone-500">{when(o.at)}</td>
      <td className="pr-3">{o.email}</td>
      <td className="min-w-64 pr-3">
        {o.items.map((it) => `${it.optionName} ×${it.qty}`).join(", ")}
        {o.message && <p className="text-xs text-rose-600">{o.message}</p>}
      </td>
      <td className="whitespace-nowrap pr-3 text-right">{won(o.total)}</td>
      <td className="whitespace-nowrap pr-3">
        <Badge tone={B2B_TONE[o.status]}>{B2B_STATUS_TEXT[o.status]}</Badge>
      </td>
      <td className="whitespace-nowrap text-xs">
        {o.status === "wait" && (
          <button type="button" disabled={!!busy} className="mr-2 text-emerald-700 underline" onClick={() => run({ action: "paid", ids: [o.id] })}>
            입금 확인
          </button>
        )}
        {o.status === "paid" && (
          <button type="button" disabled={!!busy} className="mr-2 text-stone-500 underline" onClick={() => run({ action: "unpaid", ids: [o.id] })}>
            입금 확인 취소
          </button>
        )}
        {(o.status === "wait" || o.status === "paid") && (
          <button type="button" disabled={!!busy} className="text-stone-500 underline" onClick={() => confirm(`${o.email}의 발주를 취소할까요?\n입금을 받았다면 따로 돌려줘야 해요.`) && run({ action: "opcancel", id: o.id })}>
            취소
          </button>
        )}
        {o.invoice && <span className="text-stone-500">{o.courier} {o.invoice}</span>}
      </td>
    </tr>
  );

  return (
    <div className="space-y-5">
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <Card title="입금 계좌 안내">
        <p className="mb-2 text-sm text-stone-600">수강생이 발주하면 이 문구가 보여요.</p>
        <div className="flex gap-2">
          <TextInput value={bank ?? a.bank} onChange={(e) => setBank(e.target.value)} placeholder="예: 농협 000-0000-0000-00 (예금주 턴업팜)" />
          <Button variant="secondary" disabled={!!busy || bank === null} onClick={() => run({ action: "bank", bank }).then(() => setBank(null))}>
            저장
          </Button>
        </div>
      </Card>

      <Card title="오늘 할 일">
        <ol className="space-y-4 text-sm">
          <li>
            <b>1. 입금 확인</b> <span className="text-stone-500">· 입금 대기 {a.counts.wait}건</span>
            {waitBy.size ? (
              <ul className="mt-2 space-y-1">
                {[...waitBy].map(([email, list]) => (
                  <li key={email} className="flex flex-wrap items-center gap-2">
                    <span>{email}</span>
                    <b>{won(list.reduce((n, o) => n + o.total, 0))}</b>
                    <span className="text-stone-500">({list.length}건)</span>
                    <Button variant="secondary" disabled={!!busy} onClick={() => run({ action: "paid", ids: list.map((o) => o.id) })}>
                      입금 확인
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-stone-500">입금을 기다리는 발주가 없어요.</p>
            )}
          </li>
          <li>
            <b>2. 어드민플러스에 발주</b> <span className="text-stone-500">· 입금 확인 {a.counts.paid}건 · {won(paidTotal)}</span>
            <div className="mt-2">
              <Button disabled={!!busy || !a.counts.paid} onClick={sheet}>
                {busy === "발주 엑셀" ? "수강생 쿠팡에서 읽는 중…" : `📥 어드민플러스 발주 엑셀 받기 (${a.counts.paid}건)`}
              </Button>
            </div>
            <p className="mt-1 text-stone-500">
              받은 엑셀을{" "}
              <a href={ADMINPLUS} target="_blank" rel="noreferrer" className="font-semibold text-emerald-700 underline">
                어드민플러스
              </a>{" "}
              → 주문입력 → 대량 주문입력(엑셀)에 올리고 결제하세요.
            </p>
          </li>
          <li>
            <b>3. 송장 나눠 주기</b> <span className="text-stone-500">· 송장 대기 {a.counts.sent}건</span>
            <div className="mt-2">
              <label className={`inline-flex cursor-pointer items-center rounded-xl bg-stone-800 px-4 py-2 font-semibold text-white hover:bg-stone-700 ${busy ? "pointer-events-none opacity-50" : ""}`}>
                <input
                  type="file"
                  accept=".xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void tracking(f);
                  }}
                />
                {busy === "송장 입력" ? "수강생 쿠팡에 넣는 중…" : "🚚 어드민플러스 송장 엑셀 올리기"}
              </label>
            </div>
            <p className="mt-1 text-stone-500">거래처 주문번호로 수강생을 찾아, 각자의 쿠팡 윙에 송장을 넣어요.</p>
          </li>
        </ol>
      </Card>

      <Card title={`진행 중 발주 ${open.length}건`}>
        {open.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-stone-500">
                <tr>
                  <th className="py-2 pr-3">발주한 때</th>
                  <th className="pr-3">수강생</th>
                  <th className="pr-3">상품</th>
                  <th className="pr-3 text-right">금액</th>
                  <th className="pr-3">상태</th>
                  <th />
                </tr>
              </thead>
              <tbody>{open.map(row)}</tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-stone-500">진행 중인 발주가 없어요.</p>
        )}
        {a.orders.length > open.length && (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-stone-600">끝난 발주 {a.orders.length - open.length}건</summary>
            <table className="mt-2 w-full">
              <tbody>{a.orders.filter((o) => !open.includes(o)).slice(0, 200).map(row)}</tbody>
            </table>
          </details>
        )}
      </Card>

      <Card title="진행 기록">
        {a.log.length ? (
          <ul className="space-y-1 text-sm">
            {a.log.map((l, i) => (
              <li key={i}>
                <span className="mr-2 text-xs text-stone-400">{when(l.at)}</span>
                {l.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-stone-500">기록이 없어요.</p>
        )}
      </Card>
    </div>
  );
}
