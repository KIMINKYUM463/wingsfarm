"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, Notice, TextInput } from "@/components/ui";
import { STATE_TEXT, type AutoSettings, type Job, type Match } from "@/lib/autoOrder";

type Status = {
  supplier: "api" | "web" | null;
  coupang: boolean;
  settings: AutoSettings;
  matches: Record<string, Match>;
  jobs: Job[];
  waitingPay: { count: number; total: number };
  log: { at: string; text: string }[];
  running: string | null;
  error?: string;
};
type Product = { code: string; optionCode: string; name: string; option: string; price: number; image?: string; soldout: boolean };

const won = (n: number) => `${n.toLocaleString()}원`;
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

const STATE_TONE: Record<Job["state"], "default" | "good" | "warn" | "loss" | "info"> = { unmatched: "warn", failed: "loss", check: "loss", ordered: "info", paid: "info", invoiced: "good" };

export function AutoOrderPanel() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ tone: "good" | "loss"; text: string } | null>(null);

  const post = useCallback(async (body: Record<string, unknown>, label = "") => {
    setBusy(label || String(body.action));
    setMsg(null);
    try {
      const res = await fetch("/api/auto-order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = (await res.json()) as Status & { error?: string; products?: Product[] };
      if (json.settings) setS(json);
      if (json.error) setMsg({ tone: "loss", text: json.error });
      else if (label) setMsg({ tone: "good", text: `${label} 완료 — 아래 진행 기록을 확인하세요` });
      return json;
    } finally {
      setBusy("");
    }
  }, []);

  useEffect(() => {
    const load = () => fetch("/api/auto-order").then((r) => r.json()).then(setS).catch(() => {});
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);

  if (!s) return <Card>불러오는 중…</Card>;
  const set = (patch: Partial<AutoSettings>) => post({ action: "settings", settings: patch });
  const ready = s.supplier && s.coupang;

  // 연결이 필요한 쿠팡 옵션 (주문에서 처음 보인 것)
  const needMatch = new Map<string, string>();
  for (const j of s.jobs) for (const it of j.items) if (!s.matches[it.vendorItemId]) needMatch.set(it.vendorItemId, it.name);

  return (
    <div className="space-y-5">
      {!ready && (
        <Notice tone="warn">
          {!s.coupang && "쿠팡 윙 Open API 키가 없어요. "}
          {!s.supplier && "어드민플러스 연결(OPEN API 키 또는 사이트·아이디·비밀번호)이 없어요. "}
          설정 → 연결 상태에서 넣어 주세요.
        </Notice>
      )}
      {s.supplier === "web" && (
        <Notice tone="warn">아이디·비밀번호 방식은 지금 상품 찾기만 돼요. 자동 발주·결제·운송장은 곧 추가돼요. OPEN API 키가 있으면 바로 모두 쓸 수 있어요.</Notice>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <Card title="예약 실행">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-stone-200 p-4">
            <div className="mb-2 flex items-center justify-between">
              <b className="text-stone-800">매일 자동 발주</b>
              <Switch on={s.settings.orderOn} onChange={(v) => set({ orderOn: v })} label="자동 발주 예약" />
            </div>
            <p className="mb-3 text-sm text-stone-600">쿠팡 결제완료 주문을 거래처에 발주하고 쿠팡은 상품준비중으로 바꿔요.</p>
            <label className="flex items-center gap-2 text-sm">
              실행 시각
              <input type="time" value={s.settings.orderTime} onChange={(e) => e.target.value && set({ orderTime: e.target.value })} className="rounded-lg border border-stone-300 px-2 py-1" />
            </label>
          </div>
          <div className="rounded-xl border border-stone-200 p-4">
            <div className="mb-2 flex items-center justify-between">
              <b className="text-stone-800">매일 자동 송장 입력</b>
              <Switch on={s.settings.invoiceOn} onChange={(v) => set({ invoiceOn: v })} label="자동 송장 입력 예약" />
            </div>
            <p className="mb-3 text-sm text-stone-600">거래처에 운송장이 나온 주문을 쿠팡에 입력해요. 여러 번 돌려도 이미 입력한 건은 건너뛰어요.</p>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              실행 시각
              {s.settings.invoiceTimes.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2 py-1">
                  {t}
                  <button type="button" aria-label={`${t} 빼기`} className="text-stone-400 hover:text-rose-600" onClick={() => set({ invoiceTimes: s.settings.invoiceTimes.filter((x) => x !== t) })}>
                    ✕
                  </button>
                </span>
              ))}
              <input type="time" aria-label="송장 입력 시각 추가" onChange={(e) => e.target.value && set({ invoiceTimes: [...s.settings.invoiceTimes, e.target.value] })} value="" className="rounded-lg border border-stone-300 px-2 py-1" />
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-stone-200 p-4">
          <b className="text-stone-800">예치금 결제</b>
          <div className="mt-2 flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" checked={s.settings.payMode === "confirm"} onChange={() => set({ payMode: "confirm" })} className="accent-emerald-600" />
              확인 후 결제 — 발주 뒤 이 화면에서 금액을 보고 한 번 눌러 결제
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={s.settings.payMode === "auto"} onChange={() => set({ payMode: "auto" })} className="accent-emerald-600" />
              완전 자동 — 발주하면 바로 결제
            </label>
          </div>
          {s.settings.payMode === "auto" && (
            <label className="mt-3 flex items-center gap-2 text-sm">
              하루 최대
              <TextInput type="number" min={0} step={10000} defaultValue={s.settings.dailyCap} onBlur={(e) => set({ dailyCap: Number(e.target.value) })} className="w-36" />
              원 — 넘으면 자동 결제를 멈추고 확인을 기다려요
            </label>
          )}
        </div>
        <p className="mt-3 text-xs text-stone-500">예약은 윙스팜 서버가 켜져 있을 때 돌아요. 꺼져 있던 동안의 예약은 켜지면 바로 한 번 돌아요.</p>
      </Card>

      <Card title="지금 실행">
        <div className="flex flex-wrap gap-2">
          <Button disabled={!ready || !!busy || !!s.running} onClick={() => post({ action: "order" }, "발주")}>
            {busy === "발주" ? "발주 중…" : "📦 지금 발주"}
          </Button>
          <Button variant="secondary" disabled={!ready || !!busy || !!s.running} onClick={() => post({ action: "invoice" }, "송장 입력")}>
            {busy === "송장 입력" ? "입력 중…" : "🚚 지금 송장 입력"}
          </Button>
          {s.running && <Badge tone="info">{s.running} 진행 중</Badge>}
        </div>
        {s.waitingPay.count > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 p-4">
            <span className="text-sm text-amber-900">
              결제 대기 <b>{s.waitingPay.count}건</b> · <b>{won(s.waitingPay.total)}</b> — 결제해야 거래처가 출고해요
            </span>
            <Button
              disabled={!!busy}
              onClick={() => confirm(`예치금으로 ${s.waitingPay.count}건, ${won(s.waitingPay.total)}을 결제할까요?`) && post({ action: "pay", total: s.waitingPay.total }, "결제")}
            >
              {busy === "결제" ? "결제 중…" : "💳 예치금으로 결제"}
            </Button>
          </div>
        )}
      </Card>

      <MatchCard s={s} needMatch={needMatch} post={post} />

      <Card title={`진행 상황 (${s.jobs.length})`}>
        {s.jobs.length ? (
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white text-left text-stone-500">
                <tr>
                  <th className="py-2">상태</th>
                  <th>주문</th>
                  <th>상품</th>
                  <th className="text-right">금액</th>
                  <th>송장</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {s.jobs.map((j) => (
                  <tr key={j.box} className="border-t border-stone-100 align-top">
                    <td className="py-2">
                      <Badge tone={STATE_TONE[j.state]}>{STATE_TEXT[j.state]}</Badge>
                    </td>
                    <td className="text-xs text-stone-500">
                      {when(j.at)}
                      <br />
                      {j.box}
                    </td>
                    <td>
                      {j.items.map((it) => `${it.name} × ${it.qty}`).join(", ")}
                      {j.message && <div className="text-xs text-rose-600">{j.message}</div>}
                    </td>
                    <td className="text-right">{j.amount ? won(j.amount) : ""}</td>
                    <td className="text-xs">{j.invoice ? `${j.courier} ${j.invoice}` : ""}</td>
                    <td className="text-right">
                      {(j.state === "check" || j.state === "failed") && (
                        <Button variant="ghost" className="text-xs" onClick={() => confirm("거래처 사이트에서 이 주문이 들어가지 않은 걸 확인했나요? 다음 발주 때 다시 넣어요.") && post({ action: "reset", box: j.box, to: "failed" })}>
                          다시 발주
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-stone-500">아직 없어요. ‘지금 발주’를 누르거나 예약을 켜 두세요.</p>
        )}
      </Card>

      <Card title="진행 기록">
        <ul className="max-h-60 space-y-1 overflow-auto text-sm">
          {s.log.length ? s.log.map((l, i) => (
            <li key={i} className="flex gap-3">
              <span className="shrink-0 text-xs text-stone-400">{when(l.at)}</span>
              <span className="text-stone-700">{l.text}</span>
            </li>
          )) : <li className="text-stone-500">기록이 없어요.</li>}
        </ul>
      </Card>
    </div>
  );
}

function MatchCard({ s, needMatch, post }: { s: Status; needMatch: Map<string, string>; post: (b: Record<string, unknown>, label?: string) => Promise<{ products?: Product[] }> }) {
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [qty, setQty] = useState(1);
  const [found, setFound] = useState<Product[]>([]);
  const rows = [...[...needMatch].map(([id, name]) => ({ id, name, m: undefined as Match | undefined })), ...Object.entries(s.matches).map(([id, m]) => ({ id, name: m.label, m }))];

  const search = async () => setFound((await post({ action: "search", q })).products ?? []);

  return (
    <Card title="상품 연결 (쿠팡 옵션 → 거래처 상품)">
      <p className="mb-3 text-sm text-stone-600">한 번 연결하면 그 쿠팡 옵션 주문은 계속 자동 발주돼요. 처음 들어온 주문은 ‘상품 연결 필요’로 남으니 여기서 거래처 상품을 골라 주세요.</p>
      {rows.length ? (
        <ul className="divide-y divide-stone-100 text-sm">
          {rows.map(({ id, name, m }) => (
            <li key={id} className="py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {!m && <Badge tone="warn">연결 필요</Badge>} <b>{name}</b> <span className="text-xs text-stone-400">옵션ID {id}</span>
                  {m && (
                    <span className="ml-2 text-stone-600">
                      → {m.name} {m.option} × {m.qty}
                    </span>
                  )}
                </span>
                <span className="flex gap-1">
                  <Button variant="secondary" className="text-xs" onClick={() => { setOpen(open === id ? null : id); setQ(name.split(" / ")[0]); setFound([]); setQty(m?.qty ?? 1); }}>
                    {m ? "바꾸기" : "연결하기"}
                  </Button>
                  {m && (
                    <Button variant="ghost" className="text-xs" onClick={() => post({ action: "unmatch", vendorItemId: id })}>
                      해제
                    </Button>
                  )}
                </span>
              </div>
              {open === id && (
                <div className="mt-2 rounded-xl bg-stone-50 p-3">
                  <div className="flex flex-wrap gap-2">
                    <TextInput value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} placeholder="거래처 상품명" className="w-60" />
                    <Button variant="secondary" onClick={search}>
                      찾기
                    </Button>
                    <label className="flex items-center gap-1 text-sm">
                      쿠팡 1개당
                      <TextInput type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))} className="w-16" />개 발주
                    </label>
                  </div>
                  <ul className="mt-2 max-h-56 overflow-auto">
                    {found.map((p) => (
                      <li key={`${p.code}-${p.optionCode}`}>
                        <button
                          type="button"
                          disabled={p.soldout}
                          className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-white disabled:opacity-40"
                          onClick={async () => {
                            await post({ action: "match", vendorItemId: id, match: { label: name, code: p.code, optionCode: p.optionCode, name: p.name, option: p.option, qty } });
                            setOpen(null);
                          }}
                        >
                          {p.name} {p.option && <span className="text-stone-500">· {p.option}</span>} {p.price ? <span className="text-stone-500">· {won(p.price)}</span> : null} {p.soldout && "· 품절"}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-stone-500">‘지금 발주’를 한 번 누르면 들어온 주문의 쿠팡 옵션이 여기에 나와요.</p>
      )}
    </Card>
  );
}
