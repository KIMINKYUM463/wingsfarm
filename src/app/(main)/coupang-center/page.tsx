"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Automation from "./Automation";

/**
 * 윙스팜 쿠팡센터 — 쿠팡 주문·송장·CS를 웹에서 바로.
 * 쿠팡 호출은 서버(/api/coupang-center) → 고정 IP 중계 서버 → 쿠팡. 키는 이 브라우저 쿠키에 암호화 저장.
 */
type Conn = { connected: boolean; businessName?: string; vendorId?: string; access?: string; wingId?: string; ip: string; message?: string };
type Row = {
  shipmentBoxId: number; orderId: number; orderedAt: string; status: string; vendorItemId: number;
  productName: string; optionName: string; qty: number; price: number; sku: string;
  receiver: { name: string; phone: string; zip: string; address: string }; memo: string; carrier: string; invoiceNumber: string;
};
type Inquiry = { kind: "product" | "center"; id: string; at: string; content: string; product: string; orderId: string; parentAnswerId?: string };

const STATUS = [
  ["ACCEPT", "결제완료"],
  ["INSTRUCT", "상품준비중"],
  ["DEPARTURE", "배송지시"],
  ["DELIVERING", "배송중"],
  ["FINAL_DELIVERY", "배송완료"],
] as const;
const CARRIERS = [
  ["CJGLS", "CJ대한통운"], ["HANJIN", "한진택배"], ["HYUNDAI", "롯데택배"], ["EPOST", "우체국택배"],
  ["LOGEN", "로젠택배"], ["KDEXP", "경동택배"], ["CHUNIL", "천일택배"], ["DAESIN", "대신택배"], ["ILYANG", "일양로지스"],
] as const;
const carrierCode = (name: string) => CARRIERS.find(([c, n]) => c === name.trim() || n === name.trim() || n.startsWith(name.trim()))?.[0] ?? "";

const today = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() + 9 * 36e5 - n * 864e5).toISOString().slice(0, 10);
const rowKey = (r: Pick<Row, "shipmentBoxId" | "vendorItemId">) => `${r.shipmentBoxId}-${r.vendorItemId}`;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `오류(${r.status})`);
  return j as T;
}

/** 엑셀에서 바로 열리는 CSV (한글 깨짐 방지 BOM) */
function downloadCsv(name: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const blob = new Blob(["﻿" + rows.map((r) => r.map(esc).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  a.click();
  URL.revokeObjectURL(a.href);
}

function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); out.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.map((r) => r.map((c) => c.replace(/^﻿/, "").trim()));
}

const Btn = ({ tone = "ghost", className = "", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "primary" | "ghost" }) => (
  <button
    {...p}
    className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-40 ${
      tone === "primary" ? "bg-emerald-700 text-white shadow-sm hover:bg-emerald-800" : "border border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50"
    } ${className}`}
  />
);
const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <section className={`rounded-2xl border border-stone-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,.03),0_12px_32px_-20px_rgba(20,33,26,.2)] md:p-6 ${className}`}>{children}</section>
);
const Note = ({ tone, children }: { tone: "ok" | "bad"; children: React.ReactNode }) => (
  <p className={`rounded-xl px-4 py-3 text-sm ${tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"}`}>{children}</p>
);

export default function CoupangCenterPage() {
  const [tab, setTab] = useState<"auto" | "orders" | "cs" | "setup">("auto");
  const [autoOrders, setAutoOrders] = useState<Parameters<typeof Automation>[0]["orders"]>(null);
  const [conn, setConn] = useState<Conn | null>(null);
  const loadConn = useCallback(() => api<Conn>("/api/coupang-center/connect").then(setConn).catch(() => setConn({ connected: false, ip: "34.64.109.137" })), []);
  useEffect(() => void loadConn(), [loadConn]);
  useEffect(() => { if (conn && !conn.connected) setTab("setup"); }, [conn]);
  // 자동화 시연에 쓸 실제 쿠팡 결제완료 주문 (읽기만)
  useEffect(() => {
    if (!conn?.connected) return;
    api<{ rows: Row[] }>(`/api/coupang-center/orders?from=${daysAgo(3)}&to=${today()}&status=ACCEPT`)
      .then((r) => setAutoOrders(r.rows.map((x) => ({ key: rowKey(x), orderId: x.orderId, productName: x.productName, optionName: x.optionName, qty: x.qty, receiver: x.receiver.name, address: x.receiver.address.split(" ").slice(0, 3).join(" ") }))))
      .catch(() => setAutoOrders([]));
  }, [conn?.connected]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-700/80">Wingsfarm Coupang Center</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-stone-900">윙스팜 쿠팡센터</h1>
          <p className="mt-1 text-sm text-stone-500">쿠팡 주문 확인 · 발주서 · 송장 등록 · 고객 문의 답변을 한 곳에서</p>
        </div>
        {conn?.connected && (
          <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-100">
            ● {conn.businessName || "쿠팡"} 연결됨 · {conn.vendorId}
          </span>
        )}
      </header>

      <nav className="inline-flex rounded-2xl bg-stone-100 p-1">
        {([["auto", "⚡ 자동화"], ["orders", "주문 · 송장"], ["cs", "고객 문의(CS)"], ["setup", "쿠팡 연결 설정"]] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${tab === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800"}`}>
            {label}
          </button>
        ))}
      </nav>

      {tab === "auto" && <Automation orders={autoOrders} />}
      {tab === "orders" && <Orders connected={!!conn?.connected} />}
      {tab === "cs" && <Cs conn={conn} />}
      {tab === "setup" && <Setup conn={conn} onChange={setConn} />}
    </div>
  );
}

function Orders({ connected }: { connected: boolean }) {
  const [from, setFrom] = useState(daysAgo(3));
  const [to, setTo] = useState(today());
  const [status, setStatus] = useState("ACCEPT");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [hidden, setHidden] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [inv, setInv] = useState<Record<string, { carrier: string; no: string }>>({});
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const load = useCallback(async () => {
    setBusy("load"); setMsg(null);
    try {
      const r = await api<{ rows: Row[]; hidden: number }>(`/api/coupang-center/orders?from=${from}&to=${to}&status=${status}`);
      setRows(r.rows); setHidden(r.hidden ?? 0); setPicked(new Set());
    } catch (e) { setMsg({ tone: "bad", text: (e as Error).message }); }
    setBusy("");
  }, [from, to, status]);
  useEffect(() => { if (connected) void load(); }, [connected]); // eslint-disable-line react-hooks/exhaustive-deps

  const sel = useMemo(() => (rows ?? []).filter((r) => picked.has(rowKey(r))), [rows, picked]);
  const all = rows?.length ? picked.size === rows.length : false;

  const ack = async () => {
    const ids = [...new Set(sel.map((r) => r.shipmentBoxId))];
    if (!confirm(`주문 ${ids.length}건을 쿠팡에서 '상품준비중'으로 바꿀까요?`)) return;
    setBusy("ack");
    try { await api("/api/coupang-center/orders/ack", { method: "POST", body: JSON.stringify({ shipmentBoxIds: ids }) }); setMsg({ tone: "ok", text: `${ids.length}건을 상품준비중으로 바꿨어요.` }); await load(); }
    catch (e) { setMsg({ tone: "bad", text: (e as Error).message }); }
    setBusy("");
  };

  const exportPo = () => {
    const list = sel.length ? sel : rows ?? [];
    downloadCsv(`발주서_${today()}.csv`, [
      ["묶음배송번호", "주문번호", "상품명", "옵션", "수량", "받는분", "연락처", "우편번호", "주소", "배송메모", "택배사", "송장번호"],
      ...list.map((r) => [r.shipmentBoxId, r.orderId, r.productName, r.optionName, r.qty, r.receiver.name, r.receiver.phone, r.receiver.zip, r.receiver.address, r.memo, "", ""]),
    ]);
  };

  const importInvoices = async (file: File) => {
    const table = parseCsv(await file.text());
    const head = table[0] ?? [];
    const col = (name: string) => head.findIndex((h) => h.includes(name));
    const [cBox, cCar, cNo] = [col("묶음배송번호"), col("택배사"), col("송장")];
    if (cBox < 0 || cCar < 0 || cNo < 0) return setMsg({ tone: "bad", text: "엑셀(CSV)에 '묶음배송번호·택배사·송장번호' 열이 있어야 해요. 발주서로 받은 파일에 채워 올려 주세요." });
    const next = { ...inv };
    let n = 0;
    for (const line of table.slice(1)) {
      const box = Number(line[cBox]);
      for (const r of rows ?? []) if (r.shipmentBoxId === box && line[cNo]) { next[rowKey(r)] = { carrier: carrierCode(line[cCar]) || line[cCar], no: line[cNo] }; n++; }
    }
    setInv(next);
    setMsg({ tone: n ? "ok" : "bad", text: n ? `송장 ${n}개를 채웠어요. 확인한 뒤 '송장 등록'을 눌러 주세요.` : "지금 목록과 맞는 묶음배송번호가 없어요." });
  };

  const filled = (rows ?? []).filter((r) => inv[rowKey(r)]?.no && inv[rowKey(r)]?.carrier);
  const sendInvoices = async () => {
    if (!confirm(`송장 ${filled.length}개를 쿠팡에 등록할까요? 등록하면 고객에게 배송 안내가 나가요.`)) return;
    setBusy("inv");
    try {
      await api("/api/coupang-center/orders/invoice", {
        method: "POST",
        body: JSON.stringify({ rows: filled.map((r) => ({ shipmentBoxId: r.shipmentBoxId, orderId: r.orderId, vendorItemId: r.vendorItemId, deliveryCompanyCode: inv[rowKey(r)].carrier, invoiceNumber: inv[rowKey(r)].no })) }),
      });
      setMsg({ tone: "ok", text: `송장 ${filled.length}개를 쿠팡에 보냈어요.` }); setInv({}); await load();
    } catch (e) { setMsg({ tone: "bad", text: (e as Error).message }); }
    setBusy("");
  };

  if (!connected) return <Card><p className="text-sm text-stone-600">먼저 <b>쿠팡 연결 설정</b>에서 쿠팡 키를 등록해 주세요.</p></Card>;

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-semibold text-stone-500">시작일<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 block rounded-xl border border-stone-200 px-3 py-2 text-sm" /></label>
          <label className="text-xs font-semibold text-stone-500">종료일<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 block rounded-xl border border-stone-200 px-3 py-2 text-sm" /></label>
          <label className="text-xs font-semibold text-stone-500">주문 상태
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="mt-1 block rounded-xl border border-stone-200 px-3 py-2 text-sm">
              {STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <Btn tone="primary" onClick={load} disabled={busy !== ""}>{busy === "load" ? "불러오는 중…" : "쿠팡 주문 불러오기"}</Btn>
        </div>
        <p className="mt-3 text-xs text-stone-500">순서: 결제완료 주문 확인 → <b>상품준비중 처리</b> → <b>발주서 엑셀</b>을 거래처에 보내기 → 거래처가 채워 준 송장 엑셀 올리기 → <b>송장 등록</b></p>
      </Card>

      {msg && <Note tone={msg.tone}>{msg.text}</Note>}

      {rows && (
        <Card className="p-0 md:p-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-stone-100 p-4">
            <p className="mr-auto text-sm font-semibold text-stone-800">주문 {new Set(rows.map((r) => r.shipmentBoxId)).size}건 · 상품 {rows.length}줄 {picked.size > 0 && <span className="text-emerald-700">· {picked.size}줄 선택</span>}{hidden > 0 && <span className="ml-2 text-xs font-medium text-stone-400">농수산물이 아닌 주문 {hidden}줄은 숨겼어요</span>}</p>
            {status === "ACCEPT" && <Btn onClick={ack} disabled={!sel.length || busy !== ""}>{busy === "ack" ? "처리 중…" : "선택 → 상품준비중"}</Btn>}
            <Btn onClick={exportPo} disabled={!rows.length}>발주서 엑셀 받기</Btn>
            <label className={`inline-flex cursor-pointer items-center rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50 ${status !== "INSTRUCT" ? "pointer-events-none opacity-40" : ""}`}>
              송장 엑셀 올리기
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importInvoices(f); e.target.value = ""; }} />
            </label>
            {status === "INSTRUCT" && <Btn tone="primary" onClick={sendInvoices} disabled={!filled.length || busy !== ""}>{busy === "inv" ? "등록 중…" : `송장 등록 (${filled.length})`}</Btn>}
          </div>
          {rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-stone-500">이 기간·상태의 주문이 없어요.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-left text-xs text-stone-500">
                  <tr>
                    <th className="w-10 p-3"><input type="checkbox" checked={all} onChange={() => setPicked(all ? new Set() : new Set(rows.map(rowKey)))} aria-label="전체 선택" /></th>
                    <th className="p-3">주문</th><th className="p-3">상품 · 옵션</th><th className="p-3 text-right">수량</th><th className="p-3">받는 분</th><th className="p-3">송장</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {rows.map((r) => {
                    const k = rowKey(r);
                    const v = inv[k] ?? { carrier: "", no: "" };
                    return (
                      <tr key={k} className={picked.has(k) ? "bg-emerald-50/40" : ""}>
                        <td className="p-3 align-top"><input type="checkbox" checked={picked.has(k)} onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; })} aria-label="선택" /></td>
                        <td className="p-3 align-top text-xs text-stone-500"><p className="font-mono text-stone-700">{r.orderId}</p><p>{r.orderedAt.slice(0, 16).replace("T", " ")}</p></td>
                        <td className="p-3 align-top"><p className="font-medium text-stone-900">{r.productName}</p><p className="text-xs text-stone-500">{r.optionName}</p></td>
                        <td className="p-3 text-right align-top font-semibold">{r.qty}</td>
                        <td className="p-3 align-top text-xs text-stone-600"><p className="font-semibold text-stone-800">{r.receiver.name}</p><p>{r.receiver.phone}</p><p className="max-w-[16rem] truncate" title={r.receiver.address}>{r.receiver.address}</p></td>
                        <td className="p-3 align-top">
                          {r.invoiceNumber ? (
                            <p className="text-xs text-stone-600">{r.carrier} <span className="font-mono">{r.invoiceNumber}</span></p>
                          ) : status === "INSTRUCT" ? (
                            <div className="flex gap-1.5">
                              <select value={v.carrier} onChange={(e) => setInv((s) => ({ ...s, [k]: { ...v, carrier: e.target.value } }))} className="rounded-lg border border-stone-200 px-2 py-1.5 text-xs" aria-label="택배사">
                                <option value="">택배사</option>
                                {CARRIERS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
                              </select>
                              <input value={v.no} onChange={(e) => setInv((s) => ({ ...s, [k]: { ...v, no: e.target.value } }))} placeholder="송장번호" className="w-32 rounded-lg border border-stone-200 px-2 py-1.5 text-xs" aria-label="송장번호" />
                            </div>
                          ) : <span className="text-xs text-stone-400">상품준비중에서 입력</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function Cs({ conn }: { conn: Conn | null }) {
  const [items, setItems] = useState<Inquiry[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const load = useCallback(async () => {
    setBusy("load"); setMsg(null);
    try { const r = await api<{ items: Inquiry[]; errors: string[] }>("/api/coupang-center/cs"); setItems(r.items); setErrors(r.errors); }
    catch (e) { setMsg({ tone: "bad", text: (e as Error).message }); }
    setBusy("");
  }, []);
  useEffect(() => { if (conn?.connected) void load(); }, [conn?.connected, load]);

  const draft = async (q: Inquiry) => {
    setBusy(`d${q.id}`);
    try { const r = await api<{ draft: string }>("/api/coupang-center/cs/draft", { method: "POST", body: JSON.stringify({ content: q.content, product: q.product, business: conn?.businessName }) }); setDrafts((d) => ({ ...d, [q.id]: r.draft })); }
    catch (e) { setMsg({ tone: "bad", text: (e as Error).message }); }
    setBusy("");
  };
  const reply = async (q: Inquiry) => {
    if (!confirm("이 답변을 쿠팡 고객에게 등록할까요? 등록하면 고객에게 바로 보여요.")) return;
    setBusy(`r${q.id}`);
    try {
      await api("/api/coupang-center/cs/reply", { method: "POST", body: JSON.stringify({ kind: q.kind, id: q.id, content: drafts[q.id], parentAnswerId: q.parentAnswerId }) });
      setItems((l) => l?.filter((x) => x.id !== q.id) ?? null);
      setMsg({ tone: "ok", text: "쿠팡에 답변을 등록했어요." });
    } catch (e) { setMsg({ tone: "bad", text: (e as Error).message }); }
    setBusy("");
  };

  if (!conn?.connected) return <Card><p className="text-sm text-stone-600">먼저 <b>쿠팡 연결 설정</b>에서 쿠팡 키를 등록해 주세요.</p></Card>;

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <p className="mr-auto text-sm text-stone-600">최근 7일 동안 <b>답변하지 않은</b> 상품문의·고객센터 문의를 모아요. AI가 초안을 쓰고, <b>확인한 뒤 등록</b>해야 고객에게 나가요.</p>
          <Btn tone="primary" onClick={load} disabled={busy !== ""}>{busy === "load" ? "불러오는 중…" : "문의 새로 불러오기"}</Btn>
        </div>
      </Card>
      {msg && <Note tone={msg.tone}>{msg.text}</Note>}
      {errors.map((e) => <Note key={e} tone="bad">{e}</Note>)}
      {items && items.length === 0 && <Card><p className="text-center text-sm text-stone-500">답변할 문의가 없어요.</p></Card>}
      {items?.map((q) => (
        <Card key={`${q.kind}${q.id}`}>
          <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
            <span className={`rounded-full px-2.5 py-1 font-semibold ${q.kind === "product" ? "bg-sky-50 text-sky-800" : "bg-amber-50 text-amber-800"}`}>{q.kind === "product" ? "상품문의" : "고객센터 문의"}</span>
            {q.product && <span className="font-medium text-stone-700">{q.product}</span>}
            {q.orderId && <span>주문 {q.orderId}</span>}
            <span className="ml-auto">{q.at.slice(0, 16).replace("T", " ")}</span>
          </div>
          <p className="mt-3 whitespace-pre-wrap rounded-xl bg-stone-50 p-4 text-sm leading-relaxed text-stone-800">{q.content || "(내용 없음)"}</p>
          <textarea value={drafts[q.id] ?? ""} onChange={(e) => setDrafts((d) => ({ ...d, [q.id]: e.target.value }))} rows={4} placeholder="답변을 쓰거나 'AI 초안 만들기'를 눌러 주세요"
            className="mt-3 w-full rounded-xl border border-stone-200 p-3 text-sm leading-relaxed focus:border-emerald-600 focus:outline-none focus:ring-4 focus:ring-emerald-600/10" />
          <div className="mt-2 flex justify-end gap-2">
            <Btn onClick={() => draft(q)} disabled={busy !== ""}>{busy === `d${q.id}` ? "쓰는 중…" : "AI 초안 만들기"}</Btn>
            <Btn tone="primary" onClick={() => reply(q)} disabled={busy !== "" || (drafts[q.id]?.trim().length ?? 0) < 5}>{busy === `r${q.id}` ? "등록 중…" : "확인했어요 · 쿠팡에 등록"}</Btn>
          </div>
        </Card>
      ))}
    </div>
  );
}

function Setup({ conn, onChange }: { conn: Conn | null; onChange: (c: Conn) => void }) {
  const [f, setF] = useState({ businessName: "", vendorId: "", accessKey: "", secretKey: "", wingId: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [edit, setEdit] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const ip = conn?.ip ?? "34.64.109.137";
  useEffect(() => { api<{ available: boolean }>("/api/coupang-center/connect/import").then((r) => setLegacy(r.available)).catch(() => {}); }, []);
  const importLegacy = async () => {
    setBusy(true); setMsg(null);
    try { const r = await api<Conn>("/api/coupang-center/connect/import", { method: "POST" }); onChange(r); setMsg({ tone: "ok", text: r.message ?? "가져왔어요" }); setEdit(false); }
    catch (err) { setMsg({ tone: "bad", text: (err as Error).message }); }
    setBusy(false);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try { const r = await api<Conn>("/api/coupang-center/connect", { method: "POST", body: JSON.stringify(f) }); onChange(r); setMsg({ tone: "ok", text: r.message ?? "저장했어요" }); setEdit(false); setF((x) => ({ ...x, accessKey: "", secretKey: "" })); }
    catch (err) { setMsg({ tone: "bad", text: (err as Error).message }); }
    setBusy(false);
  };
  const remove = async () => {
    if (!confirm("이 브라우저에 저장한 쿠팡 키를 지울까요?")) return;
    onChange(await api<Conn>("/api/coupang-center/connect", { method: "DELETE" }));
  };
  const input = (k: keyof typeof f, label: string, ph: string, type = "text") => (
    <label className="block text-xs font-semibold text-stone-500">{label}
      <input type={type} value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} placeholder={ph} autoComplete="off" spellCheck={false}
        className="mt-1 block w-full rounded-xl border border-stone-200 px-3 py-2.5 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none focus:ring-4 focus:ring-emerald-600/10" />
    </label>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <Card>
        <h2 className="text-lg font-bold text-stone-900">쿠팡 API 설정</h2>
        {conn?.connected && !edit ? (
          <div className="mt-4 space-y-2 text-sm">
            <p className="font-semibold text-emerald-800">● 연결됨</p>
            <dl className="grid grid-cols-[7rem_1fr] gap-y-1.5 text-stone-700">
              <dt className="text-stone-500">사업자 이름</dt><dd>{conn.businessName || "-"}</dd>
              <dt className="text-stone-500">업체코드</dt><dd className="font-mono">{conn.vendorId}</dd>
              <dt className="text-stone-500">Access Key</dt><dd className="font-mono">{conn.access}</dd>
              <dt className="text-stone-500">쿠팡윙 아이디</dt><dd>{conn.wingId || <span className="text-amber-700">없음 (CS 답변에 필요)</span>}</dd>
            </dl>
            <div className="flex gap-2 pt-3"><Btn onClick={() => { setEdit(true); setF({ businessName: conn.businessName ?? "", vendorId: conn.vendorId ?? "", accessKey: "", secretKey: "", wingId: conn.wingId ?? "" }); }}>키 다시 등록</Btn><Btn onClick={remove}>연결 지우기</Btn></div>
          </div>
        ) : (
          <>
          {legacy && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-emerald-50 px-4 py-3">
              <p className="mr-auto text-sm text-emerald-900">이 PC에 <b>예전 쿠팡센터에서 등록한 쿠팡 키</b>가 있어요. 다시 입력하지 않고 가져올 수 있어요.</p>
              <Btn tone="primary" onClick={importLegacy} disabled={busy}>{busy ? "쿠팡에 확인하는 중…" : "예전 설정 가져오기"}</Btn>
            </div>
          )}
          <form onSubmit={save} className="mt-4 grid gap-3 sm:grid-cols-2">
            {input("businessName", "사업자 이름", "예: 주식회사 윙스비즈")}
            {input("vendorId", "업체코드 (Vendor ID)", "예: A00123456")}
            {input("accessKey", "Access Key", "OPEN API Access Key", "password")}
            {input("secretKey", "Secret Key", "OPEN API Secret Key", "password")}
            {input("wingId", "쿠팡윙 아이디 (선택)", "비워 두면 자동으로 찾아요")}
            <div className="flex items-end"><Btn tone="primary" type="submit" disabled={busy} className="w-full">{busy ? "쿠팡에 확인하는 중…" : "확인하고 저장"}</Btn></div>
          </form>
          </>
        )}
        {msg && <div className="mt-4"><Note tone={msg.tone}>{msg.text}</Note></div>}
        <p className="mt-4 text-xs leading-relaxed text-stone-500">키는 쿠팡에 맞는지 확인한 뒤에만 <b>이 브라우저에 암호화해서</b> 저장돼요. 다른 PC·브라우저에서는 다시 등록해야 해요.</p>
      </Card>
      <Card className="bg-amber-50/40">
        <h3 className="text-sm font-bold text-stone-900">처음 한 번: 허용 IP 등록</h3>
        <ol className="mt-3 list-decimal space-y-1.5 pl-4 text-sm text-stone-700">
          <li>쿠팡윙 로그인</li>
          <li>판매자정보 → 추가판매정보</li>
          <li>OPEN API 키 발급 (이미 있으면 <b>[수정]</b>)</li>
          <li>허용 IP에 아래 주소 입력</li>
        </ol>
        <button type="button" onClick={() => void navigator.clipboard?.writeText(ip)} className="mt-3 w-full rounded-xl border border-amber-200 bg-white px-3 py-3 font-mono text-lg font-bold tracking-wide text-stone-900 hover:border-amber-300" title="눌러서 복사">
          {ip}
        </button>
        <p className="mt-2 text-xs text-stone-500">눌러서 복사 · 키를 <b>재발급하지 말고</b> 기존 키의 [수정]에서 IP만 추가하세요.</p>
      </Card>
    </div>
  );
}
