"use client";

import { errorMessage } from "@/lib/http";
import { useEffect, useRef, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Field,
  Notice,
  NumberInput,
  PageHeader,
  RequiredMark,
  TextArea,
  TextInput,
} from "@/components/ui";
import {
  cleanTags,
  listPriceFor,
  priceFor,
  type MarketResult,
} from "@/lib/market";
import { DetailPhotoPicker } from "@/components/market/DetailPhotoPicker";
import { copyRich } from "@/lib/copyRich";
import { downloadBlob } from "@/lib/file";
import { usePostingGuard } from "@/components/marketing/studioUi";
import { uid } from "@/lib/format";
import { listMarketDrafts, loadMarketDraft, removeMarketDraft, saveMarketDraft, type MarketDraft } from "@/lib/marketDraft";
import { takeMarketHandoff } from "@/lib/marketHandoff";
import type { ThumbnailPlan } from "@/lib/thumbnailAi";

type Status = { coupang: boolean; naver: boolean; images: boolean };
type Cat = { id: string; name: string };

const won = (n: number) => `${n.toLocaleString()}원`;

const postJson = async (url: string, body: unknown) => {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error ?? "요청 실패");
  return j;
};
const jpg = (b: Blob, name: string) =>
  new File([b], name, { type: "image/jpeg" });
const dataUrlOf = (file: File) =>
  new Promise<string>((ok, fail) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result));
    fr.onerror = fail;
    fr.readAsDataURL(file);
  });

/** 대표·추가: 자르지 않고 흰 여백을 채워 1000×1000 정사각으로. 상세페이지(width): 그 마켓의 권장 가로로 줄인다 (작은 사진은 늘리면 흐려져서 그대로) */
const SQUARE = 1000;
async function fitForMarket(file: File, label: string, width?: number) {
  const img = await createImageBitmap(file).catch(() => {
    throw new Error(`${label}: 열 수 없는 사진이에요. JPG나 PNG로 바꿔 주세요.`);
  });
  if (!width && Math.max(img.width, img.height) < 500) throw new Error(`${label}: 사진이 너무 작아요. 500px 이상으로 넣어 주세요 (지금 ${img.width}×${img.height}).`);
  const scale = width ? Math.min(1, width / img.width) : SQUARE / Math.max(img.width, img.height);
  const [w, h] = [Math.round(img.width * scale), Math.round(img.height * scale)];
  const [cw, ch] = width ? [w, h] : [SQUARE, SQUARE];
  if (img.width === cw && img.height === ch && file.size <= 10 * 1024 * 1024) return file;
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; // 투명 PNG가 검게 나오지 않게
  ctx.fillRect(0, 0, cw, ch);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, Math.round((cw - w) / 2), Math.round((ch - h) / 2), w, h);
  img.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.92));
  if (!blob) throw new Error(`${label}: 사진 크기를 바꾸지 못했어요.`);
  return jpg(blob, file.name.replace(/\.\w+$/, "") + ".jpg");
}

type SentPhotos = { main: File[]; extra: File[]; detail: File[] };

/** 한 장씩 — 큰 원본을 한꺼번에 열면 메모리를 많이 쓴다 */
async function fitAll(files: File[], label: string, width?: number) {
  const out: File[] = [];
  for (const [i, x] of files.entries()) out.push(await fitForMarket(x, `${label} ${i + 1}번`, width));
  return out;
}

// ponytail: 마켓 가이드 기준 권장값을 직접 적어 둠 — 마켓 정책이 바뀌면 여기만 고치면 된다
const IMAGE_SPECS = [
  { market: "coupang", label: "🟥 쿠팡", main: "1000×1000px 정사각 (최소 500×500)", extra: "최대 9장", detail: "가로 780px 권장", detailWidth: 780 },
  { market: "naver", label: "🟩 스마트스토어", main: "1000×1000px 정사각 (최소 640×640)", extra: "최대 9장", detail: "가로 860px 권장", detailWidth: 860 },
] as const;

type PrepState = "…" | "✓" | "✕";

// 마켓별 필수 항목 — 쿠팡 윙·스마트스토어 센터 상품등록 화면의 * 항목 기준 (고시정보·구매옵션은 이 값으로 자동 작성)
type Need =
  | "name"
  | "weight"
  | "count"
  | "origin"
  | "phone"
  | "salePrice"
  | "stock"
  | "deliveryFee"
  | "returnFee"
  | "shipDays"
  | "main"
  | "detail";
const NEED: Record<"coupang" | "naver", Need[]> = {
  coupang: [
    "name",
    "weight",
    "count",
    "origin",
    "phone",
    "salePrice",
    "stock",
    "deliveryFee",
    "returnFee",
    "shipDays",
    "main",
    "detail",
  ],
  naver: [
    "name",
    "origin",
    "phone",
    "salePrice",
    "stock",
    "deliveryFee",
    "returnFee",
    "main",
    "detail",
  ],
};
const PREP_STEPS = [
  "상세페이지 이미지",
  "대표 이미지",
  "상품명",
  "검색어",
  "쿠팡 카테고리",
  "스마트스토어 카테고리",
] as const;

/** 이미지 고르기 — 끌어다 놓거나 눌러서 */
function ImagePick({
  label,
  hint,
  multiple,
  required,
  files,
  onChange,
}: {
  label: string;
  hint: string;
  multiple?: boolean;
  required?: boolean;
  files: File[];
  onChange: (f: File[]) => void;
}) {
  const add = (list: FileList | null) =>
    list &&
    onChange(
      multiple ? [...files, ...Array.from(list)] : Array.from(list).slice(0, 1),
    );
  return (
    <div>
      <p className="mb-1 text-sm font-semibold text-stone-700">
        {label}
        {required && <RequiredMark />}
      </p>
      <label
        className="flex min-h-24 cursor-pointer flex-wrap items-center gap-2 rounded-xl border-2 border-dashed border-stone-300 p-3 text-sm text-stone-500 hover:border-emerald-400"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          add(e.dataTransfer.files);
        }}
      >
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple={multiple}
          className="hidden"
          onChange={(e) => add(e.target.files)}
        />
        {files.length ? (
          files.map((f, i) => (
            <span key={i} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={URL.createObjectURL(f)}
                alt={f.name}
                className="size-20 rounded-lg object-cover"
              />
              <button
                type="button"
                aria-label="빼기"
                onClick={(e) => {
                  e.preventDefault();
                  onChange(files.filter((_, j) => j !== i));
                }}
                className="absolute -right-1 -top-1 rounded-full bg-stone-800 px-1.5 text-xs text-white"
              >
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

/** 쿠팡 임시저장 뒤 윙에서 할 일 */
function CoupangNextSteps({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-3 space-y-3 border-t border-emerald-200 pt-3">
      <p>
        <b>⏸️ 아직 판매 중이 아니에요.</b>
        <br />
        사진까지 모두 넣어 임시저장된 상태예요.
      </p>
      <div>
        <b>📌 쿠팡 윙에서 마무리하는 방법</b>
        <ol className="mt-1 list-decimal space-y-1 pl-5">
          <li>
            <a href="https://wing.coupang.com" target="_blank" rel="noreferrer" className="font-semibold underline">
              쿠팡 윙 열기
            </a>
          </li>
          <li>
            <b>상품관리 → 상품 조회/수정</b>으로 들어가기
          </li>
          <li>
            등록상품ID <b className="select-all">{id}</b> 넣고 검색{" "}
            <button
              type="button"
              className="rounded border border-emerald-300 bg-white px-2 text-xs font-semibold"
              onClick={() => setCopied(copyRich(id))}
            >
              {copied ? "복사됨 ✓" : "번호 복사"}
            </button>
          </li>
          <li>상품을 열어 사진과 전체 내용을 확인하고 승인 요청하기</li>
        </ol>
      </div>
      <p>
        <b>⚠️ 등록하기 전에 전체 내용이 맞는지 꼭 확인해 주세요.</b>
        <br />
        승인되면 바로 판매가 시작돼요.
      </p>
    </div>
  );
}

const EMPTY_FORM = {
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
};

/** 임시저장하는 내용 — 이 화면에서 채운 것 전부 */
type Work = {
  f: typeof EMPTY_FORM;
  coupangCat: Cat | null;
  naverQ: string;
  naverCat: Cat | null;
  main: File[];
  extra: File[];
  detail: File[];
  markets: { coupang: boolean; naver: boolean };
  projectId: string;
  titleIdeas: string[];
};

/** 임시저장한 상품 목록 */
function DraftList({ drafts, current, disabled, onOpen, onRemove }: { drafts: MarketDraft<Work>[]; current: string; disabled: boolean; onOpen: (d: MarketDraft<Work>) => void; onRemove: (d: MarketDraft<Work>) => void }) {
  if (!drafts.length) return null;
  return (
    <Card title={`💾 임시저장한 상품 ${drafts.length}개`} className="mb-5">
      <ul className="max-h-60 divide-y divide-stone-100 overflow-y-auto">
        {drafts.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-stone-800">
                {d.data.f.name || "이름 없는 상품"} {d.uploaded && <Badge tone="good">마켓에 올림</Badge>}
              </p>
              <p className="text-xs text-stone-500">
                {new Date(d.createdAt).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })} · 사진{" "}
                {d.photos.main.length + d.photos.extra.length + d.photos.detail.length}장
                {d.expiresAt && ` · ${new Date(d.expiresAt).toLocaleDateString("ko-KR", { month: "long", day: "numeric" })}까지 보관`}
              </p>
            </div>
            <div className="flex shrink-0 gap-1">
              {d.id === current ? (
                <span className="px-3 py-2 text-sm font-semibold text-emerald-700">작성 중</span>
              ) : (
                <Button variant="secondary" disabled={disabled} onClick={() => onOpen(d)}>
                  이어서 쓰기
                </Button>
              )}
              <Button variant="danger" disabled={disabled} onClick={() => onRemove(d)}>
                삭제
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function MarketUploadPage() {
  const [st, setSt] = useState<Status | null>(null);
  const [f, setF] = useState(EMPTY_FORM);
  const [coupangCat, setCoupangCat] = useState<Cat | null>(null);
  const [naverQ, setNaverQ] = useState("");
  const [naverCats, setNaverCats] = useState<Cat[]>([]);
  const [naverCat, setNaverCat] = useState<Cat | null>(null);
  const [main, setMain] = useState<File[]>([]);
  const [extra, setExtra] = useState<File[]>([]);
  const [detail, setDetail] = useState<File[]>([]);
  const [markets, setMarkets] = useState({ coupang: true, naver: false });
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [results, setResults] = useState<MarketResult[]>([]);
  const [sentPhotos, setSentPhotos] = useState<SentPhotos | null>(null);
  const [projectId, setProjectId] = useState("");
  const [saved, setSaved] = useState<{ expiresAt: string | null } | null>(null);
  // 상세페이지에서 넘어왔을 때 자동 준비 진행 상황
  const [prep, setPrep] = useState<
    Partial<Record<(typeof PREP_STEPS)[number], PrepState>>
  >({});
  const [titleIdeas, setTitleIdeas] = useState<string[]>([]);

  const work: Work = { f, coupangCat, naverQ, naverCat, main, extra, detail, markets, projectId, titleIdeas };
  const [base, setBase] = useState(work); // 마지막으로 저장한(또는 처음) 상태
  const [draftId, setDraftId] = useState("");
  const [draftSavedAt, setDraftSavedAt] = useState(0);
  const [drafts, setDrafts] = useState<MarketDraft<Work>[]>([]);
  const dirty = (["f", "coupangCat", "naverCat", "main", "extra", "detail"] as const).some((k) => work[k] !== base[k]);
  const preparing = Object.values(prep).includes("…");
  usePostingGuard(dirty);

  const refreshDrafts = () => listMarketDrafts<Work>().then(setDrafts);
  const wasUploaded = drafts.some((d) => d.id === draftId && d.uploaded);
  const showWork = (w: Work, id: string, savedAt: number) => {
    setF(w.f);
    setCoupangCat(w.coupangCat);
    setNaverQ(w.naverQ);
    setNaverCat(w.naverCat);
    setNaverCats([]);
    setMain(w.main);
    setExtra(w.extra);
    setDetail(w.detail);
    setMarkets(w.markets);
    setProjectId(w.projectId);
    setTitleIdeas(w.titleIdeas);
    setPrep({});
    setResults([]);
    setSaved(null);
    setErr("");
    setNote("");
    setBase(w);
    setDraftId(id);
    setDraftSavedAt(savedAt);
  };
  const saving = useRef(false); // 연달아 눌러도 한 번만
  const saveDraft = async (uploaded = wasUploaded) => {
    if (saving.current) return;
    saving.current = true;
    const id = draftId || uid();
    setNote("");
    try {
      const { draft, copied } = await saveMarketDraft(id, work, uploaded, draftSavedAt);
      setDraftId(draft?.id ?? id);
      if (!draft) return setNote("서버에 연결되지 않아 이 브라우저에만 보관했어요. 서버가 켜진 뒤 이 화면을 다시 열면 서버로 옮겨서 다른 PC에서도 보여요.");
      if (copied) setNote("다른 PC에서 먼저 저장한 내용이 있어요. 덮어쓰지 않고 지금 내용을 새 임시저장으로 따로 남겼어요.");
      setBase(work);
      setDraftSavedAt(draft.createdAt);
      await refreshDrafts().catch(() => {});
    } catch {
      setErr("임시저장하지 못했어요. 서버가 켜져 있는지 확인하고 다시 눌러 주세요.");
    } finally {
      saving.current = false;
    }
  };
  const openDraft = (d: MarketDraft<Work>) => {
    if (dirty && !confirm("지금 쓰던 내용은 저장되지 않았어요. 버리고 임시저장한 상품을 열까요?")) return;
    void guard("불러오기", async () => showWork(await loadMarketDraft(d), d.id, d.createdAt));
  };
  const newWork = () => {
    if (dirty && !confirm("지금 쓰던 내용은 저장되지 않았어요. 버리고 새로 쓸까요?")) return;
    showWork({ f: EMPTY_FORM, coupangCat: null, naverQ: "", naverCat: null, main: [], extra: [], detail: [], markets, projectId: "", titleIdeas: [] }, "", 0);
  };
  const removeDraft = (d: MarketDraft<Work>) => {
    if (!confirm(`임시저장한 ‘${d.data.f.name || "이름 없는 상품"}’을(를) 삭제할까요? 다른 PC에서도 사라지고 되돌릴 수 없어요.`)) return;
    void guard("삭제", async () => {
      await removeMarketDraft(d.id);
      if (d.id === draftId) {
        setDraftId("");
        setDraftSavedAt(0);
        setBase({ ...work, f: EMPTY_FORM }); // 화면에 남은 내용은 다시 저장할 수 있게
      }
      await refreshDrafts();
    });
  };

  // 저장하지 않고 다른 메뉴로 가면 자동으로 임시저장한다 (올리는 중이면 두 번 올리지 않게 남기지 않는다)
  const leave = useRef<() => void>(() => {});
  useEffect(() => {
    leave.current = () => {
      if (dirty && busy !== "등록" && busy !== "임시저장" && (f.name.trim() || main.length || detail.length)) void saveMarketDraft(draftId || uid(), work, wasUploaded, draftSavedAt).catch(() => {});
    };
  });
  useEffect(() => () => leave.current(), []);

  useEffect(() => {
    const refresh = () => void listMarketDrafts<Work>().then(setDrafts, () => {});
    refresh();
    // 다른 PC에서 저장하고 돌아왔을 때 목록을 새로 본다
    window.addEventListener("focus", refresh);
    const mark = (k: (typeof PREP_STEPS)[number], v: PrepState) =>
      setPrep((p) => ({ ...p, [k]: v }));
    const step = async (
      k: (typeof PREP_STEPS)[number],
      fn: () => Promise<void>,
    ) => {
      mark(k, "…");
      try {
        await fn();
        mark(k, "✓");
      } catch {
        mark(k, "✕");
      }
    };
    void (async () => {
      const s: Status = await fetch("/api/market").then((r) => r.json());
      setSt(s);
      setMarkets({
        coupang: s.coupang || !s.naver,
        naver: s.naver && !s.coupang,
      });
      if (!window.location.search.includes("from=detail")) return;
      const h = await takeMarketHandoff();
      if (!h) return;
      window.history.replaceState(null, "", "/market-upload");
      setProjectId(h.projectId ?? "");
      setDetail(
        h.detail.map((b, i) =>
          jpg(b, `detail-${String(i + 1).padStart(2, "0")}.jpg`),
        ),
      );
      setMain([jpg(h.main, "main.jpg")]);
      mark("상세페이지 이미지", "✓");
      mark("대표 이미지", "✓");
      const keyword = h.name.trim();
      setF((x) => ({ ...x, name: keyword }));
      setNaverQ(keyword);
      if (!keyword) return;
      let name = keyword;
      await Promise.all([
        step("상품명", async () => {
          const j = (await postJson("/api/titles/ai", { keyword })) as {
            titles: { title: string }[];
          };
          const titles = j.titles.map((t) => t.title);
          setTitleIdeas(titles);
          if (titles[0]) setF((x) => ({ ...x, name: (name = titles[0]) }));
        }),
        step("검색어", async () => {
          const j = (await postJson("/api/tags", {
            product: keyword,
            channel: "coupang",
          })) as { tags: string[] };
          setF((x) => ({ ...x, tags: j.tags.join(", ") }));
        }),
        s.naver &&
          step("스마트스토어 카테고리", async () => {
            const cats = (
              await postJson("/api/market", {
                action: "naverCategory",
                q: keyword,
              })
            ).categories as Cat[];
            if (!cats.length) throw new Error("없음");
            setNaverCats(cats);
            setNaverCat(cats[0]);
          }),
      ]);
      if (s.coupang)
        await step("쿠팡 카테고리", async () => {
          const j = await postJson("/api/market", {
            action: "coupangCategory",
            name,
          });
          if (!j.category) throw new Error("없음");
          setCoupangCat(j.category);
        });
    })();
    return () => window.removeEventListener("focus", refresh);
  }, []);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) =>
    setF((x) => ({ ...x, [k]: v }));
  const json = postJson;
  const guard = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(errorMessage(e, "처리하지 못했어요. 다시 시도해 주세요."));
    } finally {
      setBusy("");
    }
  };

  // 대표 이미지를 AI 썸네일로 (이미지 생성 비용이 드니 버튼으로만)
  const aiThumbnail = () =>
    guard("AI 썸네일", async () => {
      if (!main[0] || !f.name)
        throw new Error("대표 이미지와 상품명이 필요해요.");
      const image = await dataUrlOf(main[0]);
      const plan = (await json("/api/thumbnails/plan", {
        image,
        product: f.name.slice(0, 60),
        note: "",
        includeMain: true,
        subCount: 0,
      })) as ThumbnailPlan;
      if (!plan.main) throw new Error("썸네일 구성을 만들지 못했어요.");
      const out = await json("/api/thumbnails/generate", {
        image,
        product: f.name.slice(0, 60),
        shot: plan.main,
      });
      setMain([
        jpg(await fetch(out.image).then((r) => r.blob()), "main-ai.jpg"),
      ]);
    });

  // 쿠팡 윙 상품등록에서 * 표시된 항목과 같게 (상품고시정보·구매옵션은 아래 값으로 자동 작성)
  const need = (k: Need) =>
    (markets.coupang && NEED.coupang.includes(k)) ||
    (markets.naver && NEED.naver.includes(k));
  const missing = [
    !f.name.trim() && "상품명",
    need("weight") && !f.weight.trim() && "중량·용량",
    !f.origin.trim() && "원산지",
    need("phone") && !f.phone.trim() && "고객센터 전화",
    f.salePrice < 100 && "판매가",
    f.count < 1 && "개수",
    markets.coupang && f.shipDays < 1 && "출고일",
    f.stock < 1 && "재고",
    !main.length && "대표 이미지",
    !detail.length && "상세페이지 이미지",
    markets.coupang && !coupangCat && "쿠팡 카테고리",
    markets.naver && !naverCat && "스마트스토어 카테고리",
  ].filter((x): x is string => Boolean(x));

  const suggested = priceFor(f.cost, f.margin, f.fee, f.deliveryFee);
  const listPrice = listPriceFor(f.salePrice, f.discount);
  const profit = f.salePrice
    ? Math.round(f.salePrice * (1 - f.fee / 100) - f.cost - f.deliveryFee)
    : 0;

  const submit = () =>
    guard("등록", async () => {
      setResults([]);
      setSaved(null);
      // 하나라도 보내기 전에 모두 변환해 둔다 (사진 문제로 한 마켓에만 올라가는 일이 없게)
      const square = { main: await fitAll(main.slice(0, 1), "대표 이미지"), extra: await fitAll(extra, "추가 이미지") };
      const targets: { market: MarketResult["market"]; detail: File[] }[] = [];
      for (const x of IMAGE_SPECS) if (markets[x.market]) targets.push({ market: x.market, detail: await fitAll(detail, "상세페이지", x.detailWidth) });

      const done: MarketResult[] = [];
      for (const t of targets) {
        const form = new FormData();
        form.set(
          "input",
          JSON.stringify({
            ...f,
            originalPrice: listPrice,
            tags: cleanTags(f.tags),
            coupangCategory: coupangCat?.id ?? "",
            naverCategory: naverCat?.id ?? "",
          }),
        );
        form.set("markets", t.market);
        square.main.forEach((x) => form.append("main", x));
        square.extra.forEach((x) => form.append("extra", x));
        t.detail.forEach((x) => form.append("detail", x));
        try {
          const r = await fetch("/api/market", { method: "POST", body: form });
          const j = (await r.json()) as { results?: MarketResult[]; error?: string };
          done.push(...(j.error ? [{ market: t.market, ok: false, message: j.error }] : (j.results ?? [])));
        } catch {
          done.push({ market: t.market, ok: false, message: "응답을 받지 못했어요. 이미 올라갔을 수 있으니 다시 누르기 전에 판매자센터에서 확인해 주세요." });
        }
        setResults([...done]);
      }
      if (!done.some((x) => x.ok)) return;
      // 두 마켓에 올렸으면 상세페이지는 더 큰 쪽(스마트스토어용)을 저장한다
      const sent = { ...square, detail: targets.at(-1)!.detail };
      // 임시저장해 둔 상품이면 올렸다고 표시한다
      if (draftId) await saveDraft(wasUploaded || done.every((x) => x.ok));
      else if (done.every((x) => x.ok)) setBase(work);
      setSentPhotos(sent);
      await savePhotos(sent);
      // 등록한 때부터 다시 3일 보관한다 (Supabase에 있을 때만 지워진다)
      const mark = projectId
        ? await fetch(`/api/lever/functions/v1/projects/${projectId}/market-saved`, { method: "POST" })
            .then((x) => x.json())
            .catch(() => null)
        : null;
      setSaved({ expiresAt: mark?.data?.expiresAt ?? null });
    });

  /** 등록에 쓴 사진을 ZIP 하나로 내 컴퓨터에 저장 */
  async function savePhotos({ main, extra, detail }: SentPhotos) {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    const put = (label: string, files: File[]) =>
      files.forEach((x, i) => zip.file(`${label}/${label}_${String(i + 1).padStart(2, "0")}.${x.type.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg"}`, x));
    put("썸네일", main);
    put("추가이미지", extra);
    put("상세페이지", detail);
    const d = new Date();
    const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    downloadBlob(await zip.generateAsync({ type: "blob" }), `${day} ${f.name.replace(/[<>:"/\\|?*]/g, "").trim()}.zip`);
  }

  if (!st) return <PageHeader title="마켓 상품 등록" />;

  const saveButton = (
    <Button variant="secondary" disabled={!!busy || preparing || !dirty} onClick={() => void guard("임시저장", () => saveDraft())}>
      {busy === "임시저장" ? "저장 중…" : !dirty && draftSavedAt ? `✓ 임시저장됨 ${new Date(draftSavedAt).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" })}` : "💾 임시저장"}
    </Button>
  );

  return (
    <>
      <PageHeader
        title="마켓 상품 등록"
        description="상세페이지·썸네일·가격을 한 번 넣으면 쿠팡에는 임시저장, 스마트스토어에는 바로 등록돼요. 빨간 필수 표시는 고른 마켓의 상품등록 화면에서 꼭 넣어야 하는 항목과 같아요."
        actions={
          <>
            {draftId && (
              <Button
                variant="ghost"
                disabled={!!busy}
                onClick={newWork}
              >
                ＋ 새 상품 쓰기
              </Button>
            )}
            {saveButton}
          </>
        }
      />

      <DraftList drafts={drafts} current={draftId} disabled={!!busy || preparing} onOpen={openDraft} onRemove={removeDraft} />
      {note && <p role="status" className="mb-5 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">{note}</p>}

      <Card title="어디에 올릴까요?" className="mb-5">
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ["coupang", "🟥 쿠팡", st.coupang],
              ["naver", "🟩 스마트스토어", st.naver],
            ] as const
          ).map(([k, label, ok]) => (
            <button
              key={k}
              type="button"
              aria-pressed={markets[k]}
              onClick={() => setMarkets((m) => (m[k] && !m[k === "coupang" ? "naver" : "coupang"] ? m : { ...m, [k]: !m[k] }))}
              className={`flex items-center justify-between rounded-xl border-2 px-4 py-3 text-left ${markets[k] ? "border-emerald-500 bg-emerald-50" : "border-stone-200 hover:border-stone-400"}`}
            >
              <span className="font-semibold text-stone-800">{label}</span>
              <span className="text-xs text-stone-500">
                {markets[k] ? "✓ 선택됨" : "누르면 선택"}
                {!ok && " · 키 필요"}
              </span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-stone-500">
          둘 다 고르면 한 번에 두 곳에 올라가요. 최소 한 곳은 골라져 있어야 해요. 고른 마켓에 맞춰 아래 양식과
          필수 표시가 바뀌어요.
        </p>
      </Card>

      {(!st.coupang || !st.naver || !st.images) && (
        <Notice tone="warn" className="mb-5">
          {!st.coupang &&
            "쿠팡: 설정 → 연결 상태에 쿠팡 윙 Open API 키와 윙 로그인 아이디가 필요해요. "}
          {!st.naver && "스마트스토어: 커머스API 키가 필요해요. "}
          {!st.images &&
            "쿠팡에 사진을 넣으려면 Supabase 저장소 또는 스마트스토어 키가 필요해요."}
        </Notice>
      )}

      {Object.keys(prep).length > 0 && (
        <Card title="🪄 상세페이지에서 자동으로 채웠어요" className="mb-5">
          <ul className="flex flex-wrap gap-2 text-sm">
            {PREP_STEPS.filter((k) => prep[k]).map((k) => (
              <li key={k}>
                <Badge
                  tone={
                    prep[k] === "✓"
                      ? "good"
                      : prep[k] === "✕"
                        ? "loss"
                        : "default"
                  }
                >
                  {prep[k] === "…" ? "⏳" : prep[k]} {k}
                </Badge>
              </li>
            ))}
          </ul>
          {titleIdeas.length > 1 && (
            <div className="mt-3">
              <p className="mb-1 text-xs text-stone-500">
                다른 상품명 후보 — 누르면 바뀌어요
              </p>
              <div className="flex flex-wrap gap-1.5">
                {titleIdeas.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => set("name", t)}
                    className={`rounded-full border px-3 py-1 text-xs ${f.name === t ? "border-emerald-500 bg-emerald-50 text-emerald-800" : "border-stone-200 text-stone-600 hover:border-stone-400"}`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="mt-3 text-sm text-stone-600">
            ✕ 표시는 직접 채워 주세요. 이제 <b>원가·옵션·중량</b>만 넣고 맨 아래{" "}
            <b>등록</b>을 누르면 끝이에요.
          </p>
        </Card>
      )}

      <div className="space-y-5">
        <div className="space-y-5">
          <Card title="1. 상품 정보">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="상품명 (최대 100자)" required={need("name")}>
                <TextInput
                  value={f.name}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder="예: 가정용 꿀사과 5kg 산지직송"
                />
              </Field>
              <Field label="옵션 이름">
                <TextInput
                  value={f.optionName}
                  onChange={(e) => set("optionName", e.target.value)}
                  placeholder="예: 5kg 가정용 (중과)"
                />
              </Field>
              <Field
                label="중량·용량"
                required={need("weight")}
                hint={
                  markets.coupang
                    ? "쿠팡 필수 구매옵션에 들어가요. 예: 5kg"
                    : "상품정보 고시에 들어가요. 예: 5kg"
                }
              >
                <TextInput
                  value={f.weight}
                  onChange={(e) => set("weight", e.target.value)}
                  placeholder="5kg"
                />
              </Field>
              <Field label="개수 (한 상자에 든 수)" required={need("count")}>
                <NumberInput value={f.count} onValueChange={(v) => set("count", v)} />
              </Field>
              <Field label="원산지" required={need("origin")}>
                <TextInput
                  value={f.origin}
                  onChange={(e) => set("origin", e.target.value)}
                  placeholder="국산(경북 청송)"
                />
              </Field>
              <Field
                label="고객센터 전화"
                required={need("phone")}
                hint={
                  markets.naver
                    ? "스마트스토어 A/S·고객센터 번호로 들어가요"
                    : "쿠팡 상품정보 고시의 소비자상담 전화로 들어가요"
                }
              >
                <TextInput
                  value={f.phone}
                  onChange={(e) => set("phone", e.target.value)}
                  placeholder="010-0000-0000"
                />
              </Field>
            </div>
            <div className="mt-3 flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={f.taxFree}
                  onChange={(e) => set("taxFree", e.target.checked)}
                  className="accent-emerald-600"
                />{" "}
                면세 (농산물)
              </label>
              {markets.coupang && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={f.coldFresh}
                    onChange={(e) => set("coldFresh", e.target.checked)}
                    className="accent-emerald-600"
                  />{" "}
                  쿠팡 신선냉동 배송
                </label>
              )}
            </div>
            <Field
              label={`검색어 (쉼표로 나눠서, 최대 ${markets.coupang ? 20 : 10}개${markets.coupang && markets.naver ? " · 스마트스토어엔 앞 10개" : ""})`}
            >
              <TextArea
                rows={2}
                value={f.tags}
                onChange={(e) => set("tags", e.target.value)}
                placeholder="꿀사과, 사과5kg, 청송사과, 가정용사과"
              />
            </Field>
          </Card>

          <Card title="2. 이미지">
            <div className="mb-4 overflow-x-auto rounded-xl bg-stone-50 p-3">
              <p className="mb-2 text-sm font-semibold text-stone-700">📐 마켓별 권장 이미지</p>
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-stone-500">
                  <tr>
                    <th className="py-1 pr-3 font-medium"></th>
                    <th className="py-1 pr-3 font-medium">대표 이미지</th>
                    <th className="py-1 pr-3 font-medium">추가 이미지</th>
                    <th className="py-1 font-medium">상세페이지</th>
                  </tr>
                </thead>
                <tbody className="text-stone-700">
                  {IMAGE_SPECS.filter((x) => markets[x.market]).map((x) => (
                    <tr key={x.market} className="border-t border-stone-200 align-top">
                      <td className="py-1.5 pr-3 font-semibold whitespace-nowrap">{x.label}</td>
                      <td className="py-1.5 pr-3">{x.main}</td>
                      <td className="py-1.5 pr-3">{x.extra}</td>
                      <td className="py-1.5">{x.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-sm font-semibold text-emerald-700">✓ 등록할 때 이 크기로 자동 변환돼요.</p>
              <p className="mt-1 text-xs text-stone-500">
                공통: JPG·PNG, 한 장 10MB 이하. 대표 이미지는 흰 배경에 상품이 화면의 80% 이상 차게, 글자·워터마크·테두리는 넣지 않는 게 좋아요 (검색 노출 제한 사유).
              </p>
            </div>
            <div className="space-y-4">
              <ImagePick
                required={need("main")}
                label="대표 이미지 (썸네일)"
                hint="썸네일 제조기에서 받은 이미지를 끌어다 놓으세요"
                files={main}
                onChange={setMain}
              />
              {main[0] && (
                <Button
                  variant="secondary"
                  disabled={!f.name || !!busy}
                  onClick={aiThumbnail}
                >
                  {busy === "AI 썸네일"
                    ? "만드는 중… (1분쯤)"
                    : "🎨 이 사진으로 AI 썸네일 만들기 (이미지 생성 비용 발생)"}
                </Button>
              )}
              <ImagePick
                label="추가 이미지 (선택, 최대 9장)"
                hint="다른 각도 사진"
                multiple
                files={extra}
                onChange={(files) => setExtra(files.slice(0, 9))}
              />
              <DetailPhotoPicker
                room={9 - extra.length}
                onPick={(files) => setExtra((x) => [...x, ...files].slice(0, 9))}
              />
              <ImagePick
                required={need("detail")}
                label="상세페이지 이미지 (위에서부터 순서대로)"
                hint="상세페이지에서 내려받은 이미지를 순서대로 끌어다 놓으세요"
                multiple
                files={detail}
                onChange={setDetail}
              />
            </div>
          </Card>

          <Card title="3. 카테고리">
            <div className="grid gap-4 md:grid-cols-2">
              {markets.coupang && (
                <div>
                  <p className="mb-1 text-sm font-semibold text-stone-700">
                    쿠팡
                    <RequiredMark />
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      disabled={!st.coupang || !f.name || !!busy}
                      onClick={() =>
                        guard("쿠팡 카테고리", async () => {
                          const j = await json("/api/market", {
                            action: "coupangCategory",
                            name: f.name,
                          });
                          if (!j.category)
                            throw new Error(
                              "쿠팡이 카테고리를 추천하지 못했어요. 상품명을 더 자세히 써 주세요.",
                            );
                          setCoupangCat(j.category);
                        })
                      }
                    >
                      상품명으로 자동 추천
                    </Button>
                  </div>
                  {coupangCat && (
                    <p className="mt-2 text-sm">
                      <Badge tone="good">{coupangCat.name}</Badge>{" "}
                      <span className="text-xs text-stone-400">
                        {coupangCat.id}
                      </span>
                    </p>
                  )}
                </div>
              )}
              {markets.naver && (
                <div>
                  <p className="mb-1 text-sm font-semibold text-stone-700">
                    스마트스토어
                    <RequiredMark />
                  </p>
                  <div className="flex gap-2">
                    <TextInput
                      value={naverQ}
                      onChange={(e) => setNaverQ(e.target.value)}
                      placeholder="예: 사과"
                      className="w-40"
                    />
                    <Button
                      variant="secondary"
                      disabled={!st.naver || !naverQ || !!busy}
                      onClick={() =>
                        guard("네이버 카테고리", async () =>
                          setNaverCats(
                            (
                              await json("/api/market", {
                                action: "naverCategory",
                                q: naverQ,
                              })
                            ).categories,
                          ),
                        )
                      }
                    >
                      찾기
                    </Button>
                  </div>
                  {naverCat ? (
                    <p className="mt-2 text-sm">
                      <Badge tone="good">{naverCat.name}</Badge>{" "}
                      <button
                        type="button"
                        className="text-xs text-stone-400 underline"
                        onClick={() => setNaverCat(null)}
                      >
                        바꾸기
                      </button>
                    </p>
                  ) : (
                    <ul className="mt-2 max-h-40 overflow-auto text-sm">
                      {naverCats.map((c) => (
                        <li key={c.id}>
                          <button
                            type="button"
                            className="w-full rounded px-2 py-1 text-left hover:bg-stone-100"
                            onClick={() => setNaverCat(c)}
                          >
                            {c.name}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="4. 가격">
            <div className="grid grid-cols-3 gap-2">
              <Field label="원가 (거래처 공급가)">
                <NumberInput value={f.cost} onValueChange={(v) => set("cost", v)} />
              </Field>
              <Field label="마진 %">
                <NumberInput value={f.margin} onValueChange={(v) => set("margin", v)} />
              </Field>
              <Field label="수수료 %">
                <NumberInput step={0.1} value={f.fee} onValueChange={(v) => set("fee", v)} />
              </Field>
            </div>
            {suggested > 0 && (
              <Button
                variant="ghost"
                className="text-sm"
                onClick={() => set("salePrice", suggested)}
              >
                추천 판매가 {won(suggested)} 넣기
              </Button>
            )}
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Field label="판매가" required={need("salePrice")}>
                <NumberInput value={f.salePrice} onValueChange={(v) => set("salePrice", v)} />
              </Field>
              <Field label="할인율 표시 %">
                <NumberInput value={f.discount} onValueChange={(v) => set("discount", v)} />
              </Field>
            </div>
            {f.salePrice > 0 && (
              <p className="text-sm text-stone-600">
                정가 {won(listPrice)} → 판매가 {won(f.salePrice)} · 1개 팔면 약{" "}
                <b
                  className={profit > 0 ? "text-emerald-700" : "text-rose-600"}
                >
                  {won(profit)}
                </b>{" "}
                남아요
              </p>
            )}
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Field label="배송비 (0=무료)" required={need("deliveryFee")}>
                <NumberInput value={f.deliveryFee} onValueChange={(v) => set("deliveryFee", v)} />
              </Field>
              <Field label="반품배송비" required={need("returnFee")}>
                <NumberInput placeholder="5000" value={f.returnFee} onValueChange={(v) => set("returnFee", v)} />
              </Field>
              {markets.coupang && (
                <Field label="출고일" required={need("shipDays")}>
                  <NumberInput value={f.shipDays} onValueChange={(v) => set("shipDays", v)} />
                </Field>
              )}
            </div>
            <Field label="재고" required={need("stock")}>
              <NumberInput value={f.stock} onValueChange={(v) => set("stock", v)} />
            </Field>
          </Card>

          <Card title="5. 올리기">
            <p className="text-sm text-stone-600">
              올릴 곳:{" "}
              <b>
                {[markets.coupang && "쿠팡", markets.naver && "스마트스토어"]
                  .filter(Boolean)
                  .join(" + ") || "없음"}
              </b>{" "}
              <span className="text-xs text-stone-400">(맨 위에서 바꿔요)</span>
            </p>
            {missing.length > 0 && (
              <Notice tone="warn" className="mt-3">
                아직 비어 있는 <b>필수</b> 항목: {missing.join(", ")}
              </Notice>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {saveButton}
              <span className="text-xs text-stone-500">다 못 채워도 저장돼요. 다른 PC에서도 이어 쓸 수 있고, 마켓에는 보내지 않아요.</span>
            </div>
            <Button
              className="mt-3 w-full"
              disabled={
                !!busy ||
                missing.length > 0 ||
                (!markets.coupang && !markets.naver)
              }
              onClick={submit}
            >
              {busy === "등록"
                ? "올리는 중… (1분 안팎)"
                : markets.naver ? "🛒 선택한 마켓에 올리기" : "🛒 쿠팡에 올리기 (쿠팡 윙에 임시저장)"}
            </Button>
            {busy && busy !== "등록" && (
              <p className="mt-2 text-xs text-stone-500">{busy} 중…</p>
            )}
            {err && (
              <Notice tone="loss" className="mt-3">
                {err}
              </Notice>
            )}
            {saved && (
              <Notice tone="info" className="mt-3">
                💾 <b>상세페이지와 사진을 내 컴퓨터에 저장했어요.</b>
                <br />
                다운로드 폴더의 ZIP 파일을 확인해 주세요.{" "}
                <button type="button" className="font-semibold underline" onClick={() => sentPhotos && void savePhotos(sentPhotos)}>
                  다시 저장
                </button>
                {saved.expiresAt && (
                  <>
                    <br />
                    윙스팜에 있는 상세페이지는{" "}
                    <b>{new Date(saved.expiresAt).toLocaleDateString("ko-KR", { month: "long", day: "numeric" })}</b>에 자동으로
                    지워져요. 그 전에 다시 열면 그날부터 3일 더 보관해요.
                  </>
                )}
              </Notice>
            )}
            {results.map((r) => (
              <Notice
                key={r.market}
                tone={r.ok ? "good" : "loss"}
                className="mt-3"
              >
                <b>{r.market === "coupang" ? "쿠팡" : "스마트스토어"}</b>{" "}
                {r.message}
                {r.market === "coupang" && r.ok && r.id && <CoupangNextSteps id={r.id} />}
              </Notice>
            ))}
          </Card>
        </div>
      </div>
    </>
  );
}
