"use client";

import { errorMessage } from "@/lib/http";
import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, Notice } from "@/components/ui";
import { parseTrackingSheet, STATE_TEXT, type AutoSettings, type Job } from "@/lib/autoOrder";
import { readXlsx } from "@/lib/xlsx";

type Status = {
  coupang: boolean;
  settings: AutoSettings;
  counts: { new: number; check: number };
  jobs: Job[];
  log: { at: string; text: string }[];
  running: string | null;
  setup?: string[];
  error?: string;
};

const ADMINPLUS = "https://table063.adminplus.co.kr/partner-app/";
const when = (iso: string) => new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** 켜짐/꺼짐이 한눈에 보이는 스위치 */
function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className="inline-flex items-center gap-3">
      <span className={`relative h-7 w-12 rounded-full transition-colors ${on ? "bg-emerald-500" : "bg-stone-300"}`}>
        <span className={`absolute top-1 size-5 rounded-full bg-white shadow transition-all ${on ? "left-6" : "left-1"}`} />
      </span>
      <span className={`text-sm font-semibold ${on ? "text-emerald-700" : "text-stone-500"}`}>{on ? "켜짐" : "꺼짐"}</span>
    </button>
  );
}

const STATE_TONE: Record<Job["state"], "default" | "good" | "warn" | "loss" | "info"> = { new: "info", check: "loss", invoiced: "good" };

/** 위에서 아래로 이어지는 단계 — 왼쪽 번호와 세로줄이 순서를 보여 준다 */
function Step({ n, who, title, badge, last, children }: { n: number; who: "auto" | "me"; title: string; badge?: string; last?: boolean; children: React.ReactNode }) {
  return (
    <li className="relative flex gap-4">
      <div className="flex flex-col items-center">
        <span className={`z-10 flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${who === "me" ? "bg-amber-500" : "bg-emerald-600"}`}>{n}</span>
        {!last && <span className="mt-1 w-0.5 flex-1 bg-stone-200" aria-hidden />}
      </div>
      <div className={`mb-4 flex-1 rounded-xl border p-4 ${who === "me" ? "border-amber-300 bg-amber-50/60" : "border-stone-200"}`}>
        <div className="mb-2 flex items-center gap-2">
          <b className="text-stone-800">{title}</b>
          <Badge tone={who === "me" ? "warn" : "good"}>{badge ?? (who === "me" ? "직접" : "자동")}</Badge>
        </div>
        {children}
      </div>
    </li>
  );
}

export function AutoOrderPanel() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ tone: "good" | "loss"; text: string } | null>(null);

  const post = useCallback(async (body: Record<string, unknown>, label = "") => {
    setBusy(label || String(body.action));
    setMsg(null);
    try {
      const res = await fetch("/api/auto-order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = (await res.json()) as Status & { error?: string; result?: Record<string, number> };
      if (json.settings) setS(json);
      if (json.error) setMsg({ tone: "loss", text: json.error });
      return json;
    } catch (err) {
      setMsg({ tone: "loss", text: errorMessage(err, "처리하지 못했어요. 다시 시도해 주세요.") });
      return null;
    } finally {
      setBusy("");
    }
  }, []);

  useEffect(() => {
    const load = () => fetch("/api/auto-order")
        .then((r) => r.json())
        .then((j: Status) => (j.settings ? setS(j) : setMsg({ tone: "loss", text: j.error ?? "자동 발주 상태를 불러오지 못했어요." })))
        .catch(() => {});
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);

  const uploadTracking = async (file: File) => {
    try {
      const parsed = parseTrackingSheet(await readXlsx(await file.arrayBuffer()));
      if (parsed.error) return setMsg({ tone: "loss", text: parsed.error });
      const j = await post({ action: "tracking", rows: parsed.rows }, "송장 입력");
      const r = j?.result;
      // 하나도 안 맞으면 주문번호 열을 잘못 읽은 것 — 조용히 '건너뜀'으로 끝내지 않는다
      if (r && r.unknown === parsed.rows.length) return setMsg({ tone: "loss", text: `엑셀의 ${r.unknown}건이 쿠팡 진행 중 주문과 하나도 맞지 않아요(주문번호·받는 분 이름+연락처 모두). 모두 이미 출고된 주문이면 괜찮아요.` });
      if (r) setMsg({ tone: r.failed ? "loss" : "good", text: `쿠팡 송장 입력 ${r.uploaded}건${r.failed ? ` · 실패 ${r.failed}건(아래 '확인 필요')` : ""}${r.skipped + r.unknown ? ` · 이미 끝난 주문 ${r.skipped + r.unknown}건은 건너뜀` : ""}` });
    } catch (err) {
      setMsg({ tone: "loss", text: errorMessage(err, "처리하지 못했어요. 다시 시도해 주세요.") });
    }
  };

  if (!s) return msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : <Card>불러오는 중…</Card>;
  const set = (patch: Partial<AutoSettings>) => post({ action: "settings", settings: patch });

  return (
    <div className="space-y-5">
      {!s.coupang && <Notice tone="warn">쿠팡 윙 Open API 키가 없어요. 설정 → 연결 상태에서 넣어 주세요.</Notice>}
      {!!s.setup?.length && <Notice tone="warn">Vercel 환경변수에 넣고 다시 배포해 주세요: {s.setup.join(", ")}</Notice>}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <Card title="하루 흐름">
        <p className="mb-4 text-sm text-stone-600">어드민플러스는 공식 API 말고는 자동 접근을 막고 있어서, 노란 단계만 직접 하고 나머지는 윙스팜이 해요.</p>
        <ol className="max-w-3xl">
          <Step n={1} who="auto" title="쿠팡 주문 모으기">
            <p className="mb-3 text-sm text-stone-600">결제완료 주문을 모아 쿠팡에서 상품준비중으로 바꿔요. 고객 단순 취소를 막아 줘요. 두 가지 방법 중 편한 걸 쓰세요.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-stone-200 p-4">
                <p className="mb-1 font-semibold text-stone-800">⏰ 예약으로 자동 모으기</p>
                <p className="mb-3 text-xs text-stone-500">켜 두면 정한 시각마다 알아서 모아요.</p>
                <Switch on={s.settings.orderOn} onChange={(v) => set({ orderOn: v })} label="주문 모으기 예약" />
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-stone-600">시각</span>
                  {s.settings.orderTimes.map((t) => (
                    <span key={t} className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2 py-1">
                      {t}
                      <button type="button" aria-label={`${t} 빼기`} className="text-stone-400 hover:text-rose-600" onClick={() => set({ orderTimes: s.settings.orderTimes.filter((x) => x !== t) })}>
                        ✕
                      </button>
                    </span>
                  ))}
                  <input type="time" aria-label="예약 시각 추가" title="시각 추가" onChange={(e) => e.target.value && set({ orderTimes: [...s.settings.orderTimes, e.target.value] })} value="" className="rounded-lg border border-stone-300 px-2 py-1" />
                </div>
              </div>
              <div className="flex flex-col rounded-xl border border-stone-200 p-4">
                <p className="mb-1 font-semibold text-stone-800">▶ 지금 바로 모으기</p>
                <p className="mb-3 text-xs text-stone-500">예약과 상관없이 누르면 바로 모아요.</p>
                <Button className="mt-auto w-full" disabled={!!busy || !s.coupang} onClick={() => post({ action: "collect" }, "주문 모으기").then((j) => j?.result && setMsg({ tone: "good", text: `새 주문 ${j.result.added}건을 모았어요.` }))}>
                  {busy === "주문 모으기" ? "모으는 중…" : "지금 모으기"}
                </Button>
              </div>
            </div>
          </Step>

          <Step n={2} who="me" title="쿠팡 주문 엑셀을 어드민플러스에 올리고 결제">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-stone-700">
              <li>
                <a href="https://wing.coupang.com/" target="_blank" rel="noreferrer" className="font-semibold text-emerald-700 underline">
                  쿠팡 윙
                </a>{" "}
                → 배송관리에서 상품준비중 주문 엑셀 받기
              </li>
              <li>
                <a href={ADMINPLUS} target="_blank" rel="noreferrer" className="font-semibold text-emerald-700 underline">
                  어드민플러스
                </a>{" "}
                → 주문입력 → <b>대량 주문입력(엑셀)</b>에 그 엑셀 그대로 올리기
              </li>
              <li>처음 보는 상품만 거래처 상품과 매칭 (다음부터는 기억해요)</li>
              <li>주문서 생성 → 예치금으로 결제</li>
            </ol>
          </Step>

          <Step n={3} who="auto" title="송장 엑셀 올리기" badge="올리면 쿠팡에 자동 입력" last>
            <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-stone-700">
              <li>어드민플러스에서 운송장이 나온 주문의 <b>송장 엑셀</b>을 받아요.</li>
              <li>아래 버튼을 눌러 그 엑셀을 올려요.</li>
              <li>
                끝! <b>쿠팡 윙에 송장이 자동으로 입력</b>돼요.
              </li>
            </ol>
            <label className={`inline-flex cursor-pointer items-center rounded-xl bg-stone-800 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700 ${busy || !s.coupang ? "pointer-events-none opacity-50" : ""}`}>
              <input
                type="file"
                accept=".xlsx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) uploadTracking(f);
                }}
              />
              {busy === "송장 입력" ? "쿠팡에 입력하는 중…" : `🚚 송장 엑셀 올리기${s.counts.new ? ` (운송장 대기 ${s.counts.new}건)` : ""}`}
            </label>
            <p className="mt-2 text-xs text-stone-500">기간 전체 엑셀을 올려도 돼요. 이미 송장이 들어간 주문은 건너뛰고, 빠진 주문만 쿠팡에 입력해요.</p>
          </Step>
        </ol>
        <p className="mt-1 text-xs text-stone-500">{s.setup ? "예약은 정한 시각이 지나고 10분 안에 돌아요." : "예약은 윙스팜 서버가 켜져 있을 때 돌아요. 꺼져 있던 동안의 예약은 켜지면 바로 한 번 돌아요."}</p>
      </Card>

      <Card title={`진행 상황${s.counts.check ? ` · 확인 필요 ${s.counts.check}건` : ""}`}>
        {s.jobs.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-stone-500">
                <tr>
                  <th className="py-2 pr-3">들어온 때</th>
                  <th className="pr-3">상품</th>
                  <th className="pr-3">상태</th>
                  <th className="pr-3">운송장</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {s.jobs.map((j) => (
                  <tr key={j.box} className="border-t border-stone-100 align-top">
                    <td className="whitespace-nowrap py-2 pr-3 text-stone-500">{when(j.at)}</td>
                    <td className="pr-3">
                      {j.items.map((it) => `${it.name} ×${it.qty}`).join(", ")}
                      {j.message && <p className="text-xs text-rose-600">{j.message}</p>}
                    </td>
                    <td className="whitespace-nowrap pr-3">
                      <Badge tone={STATE_TONE[j.state]}>{STATE_TEXT[j.state]}</Badge>
                    </td>
                    <td className="whitespace-nowrap pr-3 text-xs text-stone-500">{j.invoice ? `${j.courier} ${j.invoice}` : ""}</td>
                    <td className="whitespace-nowrap text-xs">
                      {j.state === "new" && (
                        <button
                          type="button"
                          disabled={!!busy}
                          className="text-stone-500 underline"
                          onClick={() => confirm("이 주문을 목록에서 숨길까요?\n쿠팡 주문은 그대로 남아요.") && post({ action: "hide", box: j.box })}
                        >
                          숨기기
                        </button>
                      )}
                      {j.state === "check" && (
                        <>
                          <button type="button" disabled={!!busy} className="mr-2 text-stone-500 underline" onClick={() => post({ action: "reset", box: j.box, to: "new" })}>
                            운송장 대기로
                          </button>
                          <button type="button" disabled={!!busy} className="text-stone-500 underline" onClick={() => post({ action: "reset", box: j.box, to: "invoiced" })}>
                            처리 끝
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-stone-500">아직 모은 주문이 없어요. ‘지금 모으기’를 눌러 보세요.</p>
        )}
      </Card>

      <Card title="진행 기록">
        {s.log.length ? (
          <ul className="space-y-1 text-sm">
            {s.log.map((l, i) => (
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
