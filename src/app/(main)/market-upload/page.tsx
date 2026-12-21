"use client";

import { useEffect, useState } from "react";
import { Badge, Button, Card, Field, Notice, PageHeader, TextArea, TextInput } from "@/components/ui";
import { cleanTags, listPriceFor, priceFor, type MarketResult } from "@/lib/market";

type Status = { coupang: boolean; naver: boolean; images: boolean; supplier: "api" | "web" | null };
type Product = { code: string; optionCode: string; name: string; option: string; price: number; soldout: boolean };
type Cat = { id: string; name: string };

const won = (n: number) => `${n.toLocaleString()}원`;

/** 이미지 고르기 — 끌어다 놓거나 눌러서 */
function ImagePick({ label, hint, multiple, files, onChange }: { label: string; hint: string; multiple?: boolean; files: File[]; onChange: (f: File[]) => void }) {
  const add = (list: FileList | null) => list && onChange(multiple ? [...files, ...Array.from(list)] : Array.from(list).slice(0, 1));
  return (
    <div>
      <p className="mb-1 text-sm font-semibold text-stone-700">{label}</p>
      <label
        className="flex min-h-24 cursor-pointer flex-wrap items-center gap-2 rounded-xl border-2 border-dashed border-stone-300 p-3 text-sm text-stone-500 hover:border-emerald-400"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          add(e.dataTransfer.files);
        }}
      >
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple={multiple} className="hidden" onChange={(e) => add(e.target.files)} />
        {files.length ? (
          files.map((f, i) => (
            <span key={i} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={URL.createObjectURL(f)} alt={f.name} className="size-20 rounded-lg object-cover" />
              <button type="button" aria-label="빼기" onClick={(e) => { e.preventDefault(); onChange(files.filter((_, j) => j !== i)); }} className="absolute -right-1 -top-1 rounded-full bg-stone-800 px-1.5 text-xs text-white">
                ✕
              </button>
            </span>
          ))
        ) : (
          <span>{hint}</span>
        )}
      </label>
    </div>
  );
}

export default function MarketUploadPage() {
  const [st, setSt] = useState<Status | null>(null);
  const [f, setF] = useState({
    name: "",
    optionName: "",
    weight: "",
    count: 1,
    cost: 0,
    margin: 15,
    fee: 10.8,
    salePrice: 0,
    discount: 30,
    stock: 999,
    origin: "국산",
    taxFree: true,
    deliveryFee: 0,
    returnFee: 5000,
    shipDays: 1,
    tags: "",
    phone: "",
    coldFresh: false,
  });
  const [coupangCat, setCoupangCat] = useState<Cat | null>(null);
  const [naverQ, setNaverQ] = useState("");
  const [naverCats, setNaverCats] = useState<Cat[]>([]);
  const [naverCat, setNaverCat] = useState<Cat | null>(null);
  const [sup, setSup] = useState<(Product & { qty: number }) | null>(null);
  const [supQ, setSupQ] = useState("");
  const [supFound, setSupFound] = useState<Product[]>([]);
  const [main, setMain] = useState<File[]>([]);
  const [extra, setExtra] = useState<File[]>([]);
  const [detail, setDetail] = useState<File[]>([]);
  const [markets, setMarkets] = useState({ coupang: true, naver: true });
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [results, setResults] = useState<MarketResult[]>([]);

  useEffect(() => {
    fetch("/api/market").then((r) => r.json()).then((s: Status) => {
      setSt(s);
      setMarkets({ coupang: s.coupang, naver: s.naver });
    });
  }, []);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const json = async (url: string, body: unknown) => {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    return j;
  };
  const guard = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const suggested = priceFor(f.cost, f.margin, f.fee, f.deliveryFee);
  const listPrice = listPriceFor(f.salePrice, f.discount);
  const profit = f.salePrice ? Math.round(f.salePrice * (1 - f.fee / 100) - f.cost - f.deliveryFee) : 0;

  const submit = () =>
    guard("등록", async () => {
      const form = new FormData();
      form.set(
        "input",
        JSON.stringify({
          ...f,
          originalPrice: listPrice,
          tags: cleanTags(f.tags),
          coupangCategory: coupangCat?.id ?? "",
          naverCategory: naverCat?.id ?? "",
          supplier: sup ? { code: sup.code, optionCode: sup.optionCode, name: sup.name, option: sup.option, qty: sup.qty } : undefined,
        }),
      );
      form.set("markets", [markets.coupang && "coupang", markets.naver && "naver"].filter(Boolean).join(","));
      main.slice(0, 1).forEach((x) => form.append("main", x));
      extra.forEach((x) => form.append("extra", x));
      detail.forEach((x) => form.append("detail", x));
      const r = await fetch("/api/market", { method: "POST", body: form });
      const j = (await r.json()) as { results?: MarketResult[]; error?: string };
      if (j.error) throw new Error(j.error);
      setResults(j.results ?? []);
    });

  if (!st) return <PageHeader title="마켓 상품 등록" />;

  return (
    <>
      <PageHeader title="마켓 상품 등록" description="상세페이지·썸네일·가격을 한 번 넣으면 쿠팡과 스마트스토어에 바로 올려요. 거래처 상품을 골라 두면 그 상품 주문은 자동 발주돼요." />

      {(!st.coupang || !st.naver || !st.images) && (
        <Notice tone="warn" className="mb-5">
          {!st.coupang && "쿠팡: 설정 → 연결 상태에 쿠팡 윙 Open API 키와 윙 로그인 아이디가 필요해요. "}
          {!st.naver && "스마트스토어: 커머스API 키가 필요해요. "}
          {!st.images && "쿠팡 이미지 주소를 만들려면 스마트스토어 키 또는 Supabase 저장소가 필요해요."}
        </Notice>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <Card title="1. 상품 정보">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="상품명 (최대 100자)">
                <TextInput value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="예: 가정용 꿀사과 5kg 산지직송" />
              </Field>
              <Field label="옵션 이름">
                <TextInput value={f.optionName} onChange={(e) => set("optionName", e.target.value)} placeholder="예: 5kg 가정용 (중과)" />
              </Field>
              <Field label="중량·용량" hint="쿠팡 필수 구매옵션에 들어가요. 예: 5kg">
                <TextInput value={f.weight} onChange={(e) => set("weight", e.target.value)} placeholder="5kg" />
              </Field>
              <Field label="개수 (한 상자에 든 수)">
                <TextInput type="number" min={1} value={f.count} onChange={(e) => set("count", Number(e.target.value) || 1)} />
              </Field>
              <Field label="원산지">
                <TextInput value={f.origin} onChange={(e) => set("origin", e.target.value)} placeholder="국산(경북 청송)" />
              </Field>
              <Field label="고객센터 전화">
                <TextInput value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="010-0000-0000" />
              </Field>
            </div>
            <div className="mt-3 flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={f.taxFree} onChange={(e) => set("taxFree", e.target.checked)} className="accent-emerald-600" /> 면세 (농산물)
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={f.coldFresh} onChange={(e) => set("coldFresh", e.target.checked)} className="accent-emerald-600" /> 쿠팡 신선냉동 배송
              </label>
            </div>
            <Field label="검색어 (쉼표로 나눠서, 최대 20개)">
              <TextArea rows={2} value={f.tags} onChange={(e) => set("tags", e.target.value)} placeholder="꿀사과, 사과5kg, 청송사과, 가정용사과" />
            </Field>
          </Card>

          <Card title="2. 이미지">
            <div className="space-y-4">
              <ImagePick label="대표 이미지 (썸네일, 정사각형 500px 이상)" hint="썸네일 제조기에서 받은 이미지를 끌어다 놓으세요" files={main} onChange={setMain} />
              <ImagePick label="추가 이미지 (선택, 최대 9장)" hint="다른 각도 사진" multiple files={extra} onChange={setExtra} />
              <ImagePick label="상세페이지 이미지 (위에서부터 순서대로)" hint="상세페이지에서 내려받은 이미지를 순서대로 끌어다 놓으세요" multiple files={detail} onChange={setDetail} />
            </div>
          </Card>

          <Card title="3. 카테고리">
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <p className="mb-1 text-sm font-semibold text-stone-700">쿠팡</p>
                <div className="flex gap-2">
                  <Button variant="secondary" disabled={!st.coupang || !f.name || !!busy} onClick={() => guard("쿠팡 카테고리", async () => {
                    const j = await json("/api/market", { action: "coupangCategory", name: f.name });
                    if (!j.category) throw new Error("쿠팡이 카테고리를 추천하지 못했어요. 상품명을 더 자세히 써 주세요.");
                    setCoupangCat(j.category);
                  })}>
                    상품명으로 자동 추천
                  </Button>
                </div>
                {coupangCat && (
                  <p className="mt-2 text-sm">
                    <Badge tone="good">{coupangCat.name}</Badge> <span className="text-xs text-stone-400">{coupangCat.id}</span>
                  </p>
                )}
              </div>
              <div>
                <p className="mb-1 text-sm font-semibold text-stone-700">스마트스토어</p>
                <div className="flex gap-2">
                  <TextInput value={naverQ} onChange={(e) => setNaverQ(e.target.value)} placeholder="예: 사과" className="w-40" />
                  <Button variant="secondary" disabled={!st.naver || !naverQ || !!busy} onClick={() => guard("네이버 카테고리", async () => setNaverCats((await json("/api/market", { action: "naverCategory", q: naverQ })).categories))}>
                    찾기
                  </Button>
                </div>
                {naverCat ? (
                  <p className="mt-2 text-sm">
                    <Badge tone="good">{naverCat.name}</Badge>{" "}
                    <button type="button" className="text-xs text-stone-400 underline" onClick={() => setNaverCat(null)}>
                      바꾸기
                    </button>
                  </p>
                ) : (
                  <ul className="mt-2 max-h-40 overflow-auto text-sm">
                    {naverCats.map((c) => (
                      <li key={c.id}>
                        <button type="button" className="w-full rounded px-2 py-1 text-left hover:bg-stone-100" onClick={() => setNaverCat(c)}>
                          {c.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="4. 거래처 상품 · 가격">
            {st.supplier ? (
              <>
                <div className="flex gap-2">
                  <TextInput value={supQ} onChange={(e) => setSupQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.currentTarget.nextElementSibling as HTMLButtonElement)?.click()} placeholder="거래처 상품명" />
                  <Button variant="secondary" disabled={!supQ || !!busy} onClick={() => guard("거래처 찾기", async () => setSupFound((await json("/api/auto-order", { action: "search", q: supQ })).products ?? []))}>
                    찾기
                  </Button>
                </div>
                {sup ? (
                  <div className="mt-2 rounded-xl bg-emerald-50 p-3 text-sm">
                    <b>{sup.name}</b> {sup.option} {sup.price ? `· ${won(sup.price)}` : ""}
                    <label className="mt-1 flex items-center gap-1">
                      쿠팡 1개 주문당 <TextInput type="number" min={1} value={sup.qty} onChange={(e) => setSup({ ...sup, qty: Math.max(1, Number(e.target.value) || 1) })} className="w-16" /> 개 발주
                    </label>
                    <button type="button" className="mt-1 text-xs text-stone-500 underline" onClick={() => setSup(null)}>
                      연결 안 함
                    </button>
                  </div>
                ) : (
                  <ul className="mt-2 max-h-48 overflow-auto text-sm">
                    {supFound.map((p) => (
                      <li key={`${p.code}-${p.optionCode}`}>
                        <button type="button" disabled={p.soldout} className="w-full rounded px-2 py-1 text-left hover:bg-stone-100 disabled:opacity-40" onClick={() => { setSup({ ...p, qty: 1 }); if (p.price) set("cost", p.price); }}>
                          {p.name} {p.option && `· ${p.option}`} {p.price ? `· ${won(p.price)}` : ""}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1 text-xs text-stone-500">고르면 쿠팡에 등록된 이 상품의 주문이 자동 발주돼요 (발주 자동화 탭).</p>
              </>
            ) : (
              <p className="text-sm text-stone-500">어드민플러스를 연결하면 거래처 상품을 골라 원가를 채우고 자동 발주를 연결할 수 있어요.</p>
            )}

            <div className="mt-4 grid grid-cols-3 gap-2">
              <Field label="원가">
                <TextInput type="number" value={f.cost || ""} onChange={(e) => set("cost", Number(e.target.value) || 0)} />
              </Field>
              <Field label="마진 %">
                <TextInput type="number" value={f.margin} onChange={(e) => set("margin", Number(e.target.value) || 0)} />
              </Field>
              <Field label="수수료 %">
                <TextInput type="number" step={0.1} value={f.fee} onChange={(e) => set("fee", Number(e.target.value) || 0)} />
              </Field>
            </div>
            {suggested > 0 && (
              <Button variant="ghost" className="text-sm" onClick={() => set("salePrice", suggested)}>
                추천 판매가 {won(suggested)} 넣기
              </Button>
            )}
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Field label="판매가">
                <TextInput type="number" value={f.salePrice || ""} onChange={(e) => set("salePrice", Number(e.target.value) || 0)} />
              </Field>
              <Field label="할인율 표시 %">
                <TextInput type="number" value={f.discount} onChange={(e) => set("discount", Number(e.target.value) || 0)} />
              </Field>
            </div>
            {f.salePrice > 0 && (
              <p className="text-sm text-stone-600">
                정가 {won(listPrice)} → 판매가 {won(f.salePrice)} · 1개 팔면 약 <b className={profit > 0 ? "text-emerald-700" : "text-rose-600"}>{won(profit)}</b> 남아요
              </p>
            )}
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Field label="배송비 (0=무료)">
                <TextInput type="number" value={f.deliveryFee} onChange={(e) => set("deliveryFee", Number(e.target.value) || 0)} />
              </Field>
              <Field label="반품배송비">
                <TextInput type="number" value={f.returnFee} onChange={(e) => set("returnFee", Number(e.target.value) || 0)} />
              </Field>
              <Field label="출고일">
                <TextInput type="number" min={1} value={f.shipDays} onChange={(e) => set("shipDays", Number(e.target.value) || 1)} />
              </Field>
            </div>
            <Field label="재고">
              <TextInput type="number" value={f.stock} onChange={(e) => set("stock", Number(e.target.value) || 1)} />
            </Field>
          </Card>

          <Card title="5. 올리기">
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={markets.coupang} disabled={!st.coupang} onChange={(e) => setMarkets({ ...markets, coupang: e.target.checked })} className="accent-emerald-600" /> 쿠팡
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={markets.naver} disabled={!st.naver} onChange={(e) => setMarkets({ ...markets, naver: e.target.checked })} className="accent-emerald-600" /> 스마트스토어
              </label>
            </div>
            <Button className="mt-3 w-full" disabled={!!busy || (!markets.coupang && !markets.naver)} onClick={submit}>
              {busy === "등록" ? "올리는 중… (이미지 업로드 포함 1분 안팎)" : "🛒 선택한 마켓에 올리기"}
            </Button>
            {busy && busy !== "등록" && <p className="mt-2 text-xs text-stone-500">{busy} 중…</p>}
            {err && <Notice tone="loss" className="mt-3">{err}</Notice>}
            {results.map((r) => (
              <Notice key={r.market} tone={r.ok ? "good" : "loss"} className="mt-3">
                <b>{r.market === "coupang" ? "쿠팡" : "스마트스토어"}</b> {r.message}
              </Notice>
            ))}
          </Card>
        </div>
      </div>
    </>
  );
}
