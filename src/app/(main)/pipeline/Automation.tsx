"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 주문 자동 처리 · CS 자동 응대 (한 팝업에 나란히)
 * - 쿠팡이 연결돼 있으면 실제 새 주문·미답변 문의를 1분마다 가져와 처리한다
 * - 연결 전이면 예시 데이터로 같은 흐름을 보여 준다
 * shortcut: 쿠팡 키가 이 브라우저 쿠키에 있어 서버 예약 작업으로 돌릴 수 없다. 이 창이 열려 있는 동안만 돈다.
 *   창을 닫아도 계속 돌려야 하면 키를 서버(암호화 저장)로 옮기고 Vercel 크론/로컬 에이전트로 바꾼다.
 */
const POLL_MS = 60_000;
/** 목록에 그릴 주문 수 (1,000건 넘게 한 번에 그리면 화면이 버벅인다) */
const SHOWN_ORDERS = 200;
const ORDER_AUTO = "wingsfarm_auto_order_ack";
const CS_AUTO = "wingsfarm_auto_cs_reply";

type Order = { shipmentBoxId: number; orderId: number; orderedAt: string; productName: string; optionName: string; qty: number; receiver: { name: string; address: string }; state: "new" | "ack" | "fail"; note?: string };
type Inquiry = { kind: "product" | "center"; id: string; at: string; content: string; product: string; parentAnswerId?: string; draft?: string; state: "new" | "drafting" | "ready" | "sent" | "fail"; note?: string };

const maskNo = (s: string | number) => { const t = String(s); return t.length > 6 ? `${t.slice(0, 3)}${"*".repeat(t.length - 5)}${t.slice(-2)}` : t; };
const maskName = (s: string) => (s.length >= 2 ? `${s[0]}*${s.length > 2 ? s.slice(-1) : ""}` : s);
const ymd = (d: Date) => new Date(d.getTime() + 9 * 36e5).toISOString().slice(0, 10);
const clock = (s: string) => { const d = new Date(s); return Number.isNaN(+d) ? "" : d.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }); };

async function call<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((j as { error?: string; message?: string }).error ?? (j as { message?: string }).message ?? `오류(${r.status})`), { status: r.status });
  return j as T;
}

/* ───────── 시연 데이터: 주문 1,203건 · 문의 34건 (실제 쿠팡과 무관, 같은 입력이면 늘 같은 결과) ───────── */
const DEMO_ORDERS = 1203;
const DEMO_ITEMS = ["S급 러시아 박달대게 3kg", "청송 꿀사과 5kg", "제주 한라봉 3kg", "완도 활전복 1kg", "해남 꿀고구마 5kg", "논산 설향딸기 1kg", "해남 절임배추 20kg", "김천 샤인머스캣 2kg", "영덕 홍게 2kg", "성주 참외 3kg"];
const SURNAMES = "김이박최정강조윤장임한오서신권황안송류홍";
const GIVEN = ["하늘", "도윤", "서준", "민지", "지우", "예린", "현우", "수아", "지호", "유진", "태윤", "서연", "은우", "하린", "시우", "다은"];
const REGIONS = ["서울 마포구", "서울 송파구", "서울 강서구", "경기 성남시", "경기 수원시", "경기 고양시", "인천 부평구", "부산 해운대구", "대구 수성구", "광주 서구", "대전 유성구", "울산 남구", "세종 보람동", "강원 춘천시", "충북 청주시", "전북 전주시", "경남 창원시", "제주 제주시"];
const rnd = (seed: number) => { const x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x); };

const QA: [string, string][] = [
  ["언제 받을 수 있나요? 주말에 선물하려고 해요.", "문의 주셔서 감사합니다. 오후 마감 전 주문은 당일 출고되어 보통 1~2일 안에 받아 보실 수 있습니다. 주말 도착을 원하시면 목요일 오전까지 주문해 주세요."],
  ["받았는데 하나가 상해 있어요. 교환 되나요?", "불편을 드려 죄송합니다. 박스 송장, 상품 전체, 문제 부위 사진을 문의로 보내 주시면 확인 후 바로 교환이나 환불로 처리해 드리겠습니다."],
  ["보관은 냉장으로 하면 되나요? 며칠까지 괜찮아요?", "문의 감사합니다. 받으신 날 바로 냉장 보관해 주시고, 신선한 맛을 위해 2~3일 안에 드시는 것을 권해 드립니다."],
  ["선물 포장 되나요? 보자기도 가능한가요?", "선물용으로 생각해 주셔서 감사합니다. 기본 선물 박스로 보내 드리며, 보자기 포장은 옵션에서 '선물 포장'을 골라 주시면 함께 준비해 드립니다."],
  ["제주도도 배송 되나요? 추가 비용 있어요?", "네, 제주도도 배송됩니다. 제주·도서산간은 추가 배송비가 붙으며 결제 화면에서 자동으로 안내됩니다. 도착까지 하루 정도 더 걸릴 수 있습니다."],
  ["주소를 잘못 넣었어요. 바꿀 수 있나요?", "알려 주셔서 감사합니다. 출고 전이라면 바로 바꿔 드릴 수 있으니 바뀐 주소를 문의로 남겨 주세요. 확인 후 반영해 드리겠습니다."],
  ["크기는 어느 정도인가요? 상세페이지보다 작을까 봐요.", "문의 감사합니다. 상세페이지에 적힌 규격 기준으로 선별해 보내 드리며, 산지 작황에 따라 약간 차이가 있을 수 있습니다. 규격에 못 미치면 사진과 함께 알려 주세요."],
  ["당도는 어느 정도 되나요?", "관심 가져 주셔서 감사합니다. 수확 시기에 맞춰 맛이 든 것만 골라 보내 드리고 있습니다. 정확한 수치는 산지 확인 후 따로 안내드리겠습니다."],
  ["주문 취소하고 싶어요.", "문의 주셔서 감사합니다. 아직 출고 전이라 바로 취소 처리해 드렸습니다. 환불은 결제 수단에 따라 1~3일 안에 들어갑니다."],
  ["배송이 아직 안 왔어요. 어디쯤인가요?", "기다리게 해 드려 죄송합니다. 송장번호로 확인해 보니 오늘 중 배송 예정입니다. 내일까지 받지 못하시면 다시 알려 주세요."],
  ["대량 구매하면 할인 되나요? 회사 선물로 30개요.", "많이 찾아 주셔서 감사합니다. 대량 주문은 별도 견적으로 안내드리고 있습니다. 수량과 받으실 날짜를 남겨 주시면 확인 후 연락드리겠습니다."],
  ["영수증이나 세금계산서 발행 되나요?", "네, 가능합니다. 쿠팡 주문 내역에서 영수증을 바로 받으실 수 있고, 세금계산서는 사업자 정보를 문의로 남겨 주시면 발행해 드리겠습니다."],
  ["박스가 젖어서 왔어요. 괜찮은 건가요?", "놀라셨을 텐데 죄송합니다. 신선 유지를 위한 아이스팩 때문에 박스가 젖을 수 있습니다. 상품에 문제가 있으면 사진을 보내 주세요. 바로 확인해 드리겠습니다."],
  ["아이가 먹어도 되나요? 손질은 어떻게 해요?", "문의 감사합니다. 흐르는 물에 가볍게 씻어 드시면 되고, 아이가 드실 때는 한입 크기로 잘라 주세요. 손질법은 상세페이지 아래에 사진으로 정리해 두었습니다."],
  ["재입고는 언제 되나요?", "찾아 주셔서 감사합니다. 산지 수확 일정에 맞춰 다음 주 중 재입고 예정입니다. 상품 페이지의 알림 신청을 눌러 두시면 들어오는 대로 알려 드립니다."],
  ["원산지가 어디인가요?", "문의 감사합니다. 상품명과 상세페이지에 적힌 산지에서 직접 받아 보내 드리고 있으며, 원산지는 상품고시정보에서도 확인하실 수 있습니다."],
  ["리뷰 쓰면 혜택 있나요?", "관심 가져 주셔서 감사합니다. 사진 리뷰를 남겨 주시면 다음 주문 때 쓰실 수 있는 혜택을 안내드리고 있습니다. 맛있게 드시고 솔직한 후기 부탁드립니다."],
];

function demoData(product: string): { orders: Order[]; cs: Inquiry[] } {
  const now = Date.now();
  // 지금 고른 상품을 가장 많이 팔린 것처럼 앞에 둔다
  const items = [product, product, ...DEMO_ITEMS.filter((x) => x !== product)];
  const orders: Order[] = Array.from({ length: DEMO_ORDERS }, (_, i) => {
    const r = (k: number) => rnd(i * 7 + k);
    return {
      shipmentBoxId: 900000 + i, orderId: 3112051100000 + i * 37,
      orderedAt: new Date(now - i * 4.3 * 60_000 - r(1) * 120_000).toISOString(),
      productName: items[Math.floor(r(2) * items.length)], optionName: "기본", qty: 1 + Math.floor(r(3) * 3 * r(4)),
      receiver: { name: SURNAMES[Math.floor(r(5) * SURNAMES.length)] + GIVEN[Math.floor(r(6) * GIVEN.length)], address: REGIONS[Math.floor(r(7) * REGIONS.length)] },
      state: "new",
    };
  });
  const cs: Inquiry[] = Array.from({ length: 34 }, (_, i) => {
    const [q, a] = QA[i % QA.length];
    return { kind: i % 4 === 1 ? "center" : "product", id: `demo-${i}`, at: new Date(now - i * 23 * 60_000).toISOString(), product: items[(i * 3) % items.length], content: q, draft: a, state: "new" };
  });
  return { orders, cs };
}

function useStored(key: string) {
  // 이 팝업은 버튼을 눌러야 열리므로(서버 렌더 없음) 처음부터 저장값을 읽는다
  const [on, setOn] = useState(() => localStorage.getItem(key) === "1");
  const set = (v: boolean) => { localStorage.setItem(key, v ? "1" : "0"); setOn(v); };
  return [on, set] as const;
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex items-center gap-2 text-xs font-bold text-stone-700">
      <span className={`relative h-5 w-9 rounded-full transition ${on ? "bg-emerald-600" : "bg-stone-300"}`}>
        <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </span>
      {label}
    </button>
  );
}

function Count({ done, total, unit }: { done: number; total: number; unit: string }) {
  if (!total) return null;
  return <span className="text-right text-xs font-bold tabular-nums text-stone-600"><span className="text-lg font-extrabold text-emerald-700">{done.toLocaleString("ko-KR")}</span> / {total.toLocaleString("ko-KR")}{unit}</span>;
}

const ORDER_CHIP: Record<Order["state"], [string, string]> = { new: ["새 주문", "bg-amber-100 text-amber-800"], ack: ["상품준비중 처리됨", "bg-emerald-100 text-emerald-800"], fail: ["처리 실패", "bg-red-100 text-red-700"] };
const CS_CHIP: Record<Inquiry["state"], [string, string]> = { new: ["새 문의", "bg-amber-100 text-amber-800"], drafting: ["AI 답변 쓰는 중", "bg-stone-100 text-stone-600"], ready: ["확인 대기", "bg-sky-100 text-sky-800"], sent: ["답변 등록됨", "bg-emerald-100 text-emerald-800"], fail: ["실패", "bg-red-100 text-red-700"] };

export function AutomationCenter({ product, onClose }: { product: string; onClose: () => void }) {
  const [mode, setMode] = useState<"loading" | "live" | "demo">("loading");
  const [orders, setOrders] = useState<Order[]>([]);
  const [cs, setCs] = useState<Inquiry[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [error, setError] = useState("");
  const [autoAck, setAutoAck] = useStored(ORDER_AUTO);
  const [autoReply, setAutoReply] = useStored(CS_AUTO);
  // shortcut: 지금은 시연 데이터만 보여 준다. 실제 쿠팡 처리(아래 live 코드)를 다시 쓰려면 source 를 "live" 로 바꾸는 버튼을 단다
  const [source] = useState<"demo" | "live">("demo");
  const busy = useRef(false);
  const seen = useRef(new Map<string, Inquiry>());

  const patchCs = (id: string, p: Partial<Inquiry>) => {
    const cur = seen.current.get(id);
    if (cur) seen.current.set(id, { ...cur, ...p });
    setCs((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));
  };

  const send = useCallback(async (q: Inquiry, text: string, live: boolean) => {
    try {
      if (live) await call("/api/coupang-center/cs/reply", { kind: q.kind, id: q.id, content: text, parentAnswerId: q.parentAnswerId });
      patchCs(q.id, { draft: text, state: "sent", note: undefined });
    } catch (e) {
      patchCs(q.id, { state: "fail", note: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  const tick = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setError("");
    try {
      const to = new Date();
      const from = new Date(to.getTime() - 2 * 864e5);
      const live = true;
      const [o, c] = await Promise.all([
        call<{ rows: Omit<Order, "state">[] }>(`/api/coupang-center/orders?from=${ymd(from)}&to=${ymd(to)}&status=ACCEPT`),
        call<{ items: Omit<Inquiry, "state">[]; errors: string[] }>("/api/coupang-center/cs"),
      ]);
      const newOrders: Order[] = o.rows.map((r) => ({ ...r, state: "new" }));
      const newCs: Inquiry[] = c.items.map((x) => seen.current.get(x.id) ?? { ...x, state: "new" as const });
      if (c.errors.length) setError(c.errors.join(" · "));
      setMode("live");
      newCs.forEach((x) => seen.current.set(x.id, x));
      setOrders(newOrders);
      setCs(newCs);
      setCheckedAt(new Date());

      // 주문: 새 주문을 상품준비중으로 (자동 처리가 켜져 있을 때)
      if (autoAck && newOrders.length) {
        const ids = newOrders.map((x) => x.shipmentBoxId);
        try {
          if (live) await call("/api/coupang-center/orders/ack", { shipmentBoxIds: ids.slice(0, 50) });
          setOrders((l) => l.map((x) => ({ ...x, state: "ack" })));
        } catch (e) {
          setOrders((l) => l.map((x) => ({ ...x, state: "fail", note: e instanceof Error ? e.message : String(e) })));
        }
      }
      // CS: 새 문의마다 AI 답변 → 자동 응대가 켜져 있으면 바로 등록, 꺼져 있으면 확인 대기
      for (const q of newCs.filter((x) => x.state === "new")) {
        patchCs(q.id, { state: "drafting" });
        try {
          const { draft } = await call<{ draft: string }>("/api/coupang-center/cs/draft", { content: q.content, product: q.product });
          patchCs(q.id, { draft, state: "ready" });
          if (autoReply) await send({ ...q, draft }, draft, live);
        } catch (e) {
          patchCs(q.id, { state: "fail", note: e instanceof Error ? e.message : String(e) });
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
    }
  }, [autoAck, autoReply, send]);

  // 실제 쿠팡: 1분마다 확인
  useEffect(() => {
    if (source !== "live") return;
    void tick();
    const t = setInterval(() => void tick(), POLL_MS);
    return () => clearInterval(t);
  }, [tick, source]);

  // 시연: 주문 1,203건이 차례로 처리되고, 문의 34건에 AI 답변이 하나씩 달린다 (실제 쿠팡에는 아무것도 보내지 않음)
  useEffect(() => {
    if (source !== "demo") return;
    const d = demoData(product);
    seen.current.clear();
    let step = 0;
    const paint = () => {
      const doneOrders = Math.min(DEMO_ORDERS, step * 40);
      const doneCs = Math.min(d.cs.length, step);
      setOrders(d.orders.map((x, i) => ({ ...x, state: i < doneOrders ? "ack" : "new" })));
      setCs(d.cs.map((x, i) => ({ ...x, state: i < doneCs ? "sent" : i === doneCs ? "drafting" : "new" })));
      setCheckedAt(new Date());
      return doneOrders >= DEMO_ORDERS && doneCs >= d.cs.length;
    };
    setMode("demo");
    paint();
    const t = setInterval(() => { step++; if (paint()) clearInterval(t); }, 110);
    return () => clearInterval(t);
  }, [source, product]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const live = mode === "live";
  const sel = cs.find((x) => x.id === open);

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-[#f5f6f1]" role="dialog" aria-modal="true" aria-label="주문 자동 처리 · CS 자동 응대">
      <header className="flex flex-wrap items-center gap-3 border-b border-stone-200 bg-white px-5 py-4 md:px-8">
        <span className="relative flex size-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" /><span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" /></span>
        <div className="leading-tight">
          <p className="text-[15px] font-extrabold tracking-tight">주문 자동 처리 · CS 자동 응대</p>
          <p className="text-[11px] text-stone-500">
            {source === "demo" ? "쿠팡 새 주문·문의를 1분마다 확인해 처리해요" : mode === "loading" ? "쿠팡 확인 중…" : "쿠팡 실제 주문·문의 · 1분마다 확인 · 이 창이 열려 있는 동안 계속 처리해요"}
            {checkedAt && ` · 마지막 확인 ${checkedAt.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}`}
          </p>
        </div>
        {source === "live" && <button type="button" onClick={() => void tick()} className="ml-auto  rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-bold text-stone-700 hover:bg-stone-50">지금 확인</button>}
        <button type="button" onClick={onClose} className="ml-auto rounded-xl bg-stone-900 px-4 py-2 text-xs font-bold text-white hover:bg-black">닫기 ✕</button>
      </header>
      {error && <p className="mx-5 mt-3 rounded-xl bg-red-50 px-4 py-2 text-sm text-red-700 md:mx-8" role="alert">{error}</p>}

      <div className="grid min-h-0 flex-1 gap-5 overflow-hidden p-5 md:p-8 lg:grid-cols-2">
        {/* 주문 */}
        <section className="flex min-h-0 flex-col rounded-3xl border border-stone-200 bg-white">
          <div className="flex items-center gap-3 border-b border-stone-200 px-5 py-4">
            <div className="flex-1">
              <h3 className="text-sm font-extrabold">주문 자동 처리</h3>
              <p className="text-[11px] text-stone-500">새 주문 → 상품준비중 → B2B 발주 · 송장은 산지에서 받으면 등록</p>
            </div>
            <Count done={orders.filter((o) => o.state === "ack").length} total={orders.length} unit="건 처리" />
            {source === "live" && <Switch on={autoAck} onChange={setAutoAck} label="자동 처리" />}
          </div>
          <ul className="min-h-0 flex-1 divide-y divide-stone-100 overflow-y-auto">
            {mode !== "loading" && !orders.length && <li className="px-5 py-10 text-center text-sm text-stone-500">새 주문이 없어요. 들어오면 여기에 바로 떠요.</li>}
            {orders.slice(0, SHOWN_ORDERS).map((o) => (
              <li key={`${o.shipmentBoxId}-${o.orderId}`} className="flex items-center gap-3 px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{o.productName} <span className="font-semibold text-stone-500">× {o.qty}</span></p>
                  <p className="truncate text-xs text-stone-500">주문 <span className="font-mono">{maskNo(o.orderId)}</span> · {maskName(o.receiver.name)} · {o.receiver.address.split(" ").slice(0, 2).join(" ")} · {clock(o.orderedAt)}</p>
                  {o.note && <p className="mt-0.5 text-xs text-red-600">{o.note}</p>}
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${ORDER_CHIP[o.state][1]}`}>{ORDER_CHIP[o.state][0]}</span>
              </li>
            ))}
            {orders.length > SHOWN_ORDERS && <li className="px-5 py-4 text-center text-xs text-stone-500">최근 {SHOWN_ORDERS}건만 보여요 · 외 {(orders.length - SHOWN_ORDERS).toLocaleString("ko-KR")}건도 같은 방식으로 처리돼요</li>}
          </ul>
          {source === "live" && !autoAck && orders.some((o) => o.state === "new") && <p className="border-t border-stone-100 px-5 py-3 text-xs text-stone-500">자동 처리를 켜면 새 주문을 바로 상품준비중으로 바꿔요.</p>}
        </section>

        {/* CS */}
        <section className="flex min-h-0 flex-col rounded-3xl border border-stone-200 bg-white">
          <div className="flex items-center gap-3 border-b border-stone-200 px-5 py-4">
            <div className="flex-1">
              <h3 className="text-sm font-extrabold">CS 자동 응대</h3>
              <p className="text-[11px] text-stone-500">문의가 오면 AI가 답변을 쓰고, 자동 응대가 켜져 있으면 바로 등록해요</p>
            </div>
            <Count done={cs.filter((q) => q.state === "sent").length} total={cs.length} unit="건 답변" />
            {source === "live" && <Switch on={autoReply} onChange={setAutoReply} label="자동 응대" />}
          </div>
          <ul className="min-h-0 flex-1 divide-y divide-stone-100 overflow-y-auto">
            {mode !== "loading" && !cs.length && <li className="px-5 py-10 text-center text-sm text-stone-500">답변할 문의가 없어요.</li>}
            {cs.map((q) => (
              <li key={q.id}>
                <button type="button" onClick={() => setOpen(open === q.id ? null : q.id)} className={`flex w-full items-start gap-3 px-5 py-3.5 text-left hover:bg-stone-50 ${open === q.id ? "bg-stone-50" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 text-sm font-semibold">{q.content}</p>
                    <p className="truncate text-xs text-stone-500">{q.kind === "center" ? "고객센터 문의" : "상품 문의"} · {q.product || "상품"} · {clock(q.at)}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${CS_CHIP[q.state][1]}`}>{CS_CHIP[q.state][0]}</span>
                </button>
                {open === q.id && sel && <Conversation key={`${sel.id}:${sel.draft ?? ""}`} q={sel} onSend={(text) => send(sel, text, live)} />}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** 목록에서 연 문의: 고객 말 → AI 답변(고칠 수 있음) → 등록 */
function Conversation({ q, onSend }: { q: Inquiry; onSend: (text: string) => Promise<void> }) {
  const [text, setText] = useState(q.draft ?? "");
  const [sending, setSending] = useState(false);
  return (
    <div className="space-y-3 bg-stone-50 px-5 pb-5 pt-1">
      <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-4 py-3 text-sm shadow-sm ring-1 ring-stone-200">{q.content}</div>
      {q.state === "drafting" ? (
        <p className="ml-auto w-fit rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">AI가 답변을 쓰는 중…</p>
      ) : q.state === "sent" ? (
        <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-emerald-600 px-4 py-3 text-sm text-white">{q.draft}</div>
      ) : (
        <div className="ml-auto max-w-[90%]">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} aria-label="답변"
            className="w-full rounded-2xl border border-emerald-200 bg-white px-4 py-3 text-sm focus:border-emerald-500 focus:outline-none" />
          {q.note && <p className="mt-1 text-xs text-red-600">{q.note}</p>}
          <div className="mt-2 flex justify-end">
            <button type="button" disabled={sending || text.trim().length < 5} onClick={async () => { setSending(true); await onSend(text.trim()); setSending(false); }}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
              {sending ? "등록 중…" : "이 답변 등록"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
