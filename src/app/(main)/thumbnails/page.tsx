"use client";

import { errorMessage } from "@/lib/http";
import { useRef, useState, type DragEvent } from "react";
import { ThumbnailEditor } from "@/components/thumbnails/ThumbnailEditor";
import { Button, Card, EmptyState, Field, PageHeader, TextArea, TextInput } from "@/components/ui";
import { SEASON_ITEMS } from "@/lib/data/season";
import {
  SUB_COUNTS,
  THUMB_LIMIT,
  addSubShot,
  allShots,
  editShot,
  planLabel,
  totalShotCount,
  type SubCount,
  type ThumbnailPlan,
  type ThumbnailShot,
} from "@/lib/thumbnailAi";
import { downloadBlob } from "@/lib/file";
import { toDateKey } from "@/lib/format";
import { dataUrlExt, downloadDataUrl, toResizedDataUrl } from "@/lib/image";
import { tryPatchArchiveImage, trySaveArchive } from "@/lib/archive";
import { useAppStore } from "@/store/useAppStore";

type ShotResult = { id: string; title: string; image: string; error?: string; pending?: boolean };

const planText = (plan: ThumbnailPlan) =>
  [plan.productSummary, ...allShots(plan).map((s) => `■ ${s.title}\n${s.scene}`)].join("\n\n");

export default function ThumbnailsPage() {
  const month = new Date().getMonth() + 1;
  const inSeason = SEASON_ITEMS.filter((s) => s.months.includes(month)).slice(0, 8);
  const fileInput = useRef<HTMLInputElement>(null);

  const product = useAppStore((s) => s.workingProduct);
  const setProduct = useAppStore((s) => s.setWorkingProduct);
  /** 이 구성의 보관함 기록 (첫 이미지를 만들 때 생긴다) */
  const archiveRef = useRef<Promise<string | null> | null>(null);
  const [note, setNote] = useState("");
  const [includeMain, setIncludeMain] = useState(true);
  const [subCount, setSubCount] = useState<SubCount>(5);
  const [source, setSource] = useState<string>("");
  const [dragging, setDragging] = useState(false);
  const [plan, setPlan] = useState<ThumbnailPlan | null>(null);
  const [results, setResults] = useState<Record<string, ShotResult>>({});
  const [phase, setPhase] = useState<"idle" | "planning" | "ready" | "generating">("idle");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [editing, setEditing] = useState<{ shotId: string; title: string; image: string } | null>(null);
  const [naming, setNaming] = useState(false);
  /** 구성을 바꾸거나 중단하면 올라간다 — 늦게 온 옛 이미지가 새 구성에 끼지 않게 */
  const runRef = useRef(0);

  const shotOpts = { includeMain, subCount };
  const total = totalShotCount(shotOpts);

  /** 구성을 비운다. 고친 내용이 사라지므로 먼저 묻는다 */
  const clearPlan = () => {
    if (plan && !window.confirm("지금 구성과 고친 내용이 지워져요. 계속할까요?")) return false;
    runRef.current++;
    archiveRef.current = null;
    setPlan(null);
    setResults({});
    setPhase("idle");
    return true;
  };

  const addFile = async (file: Blob | undefined) => {
    if (!file || !file.type.startsWith("image/") || !clearPlan()) return;
    setError("");
    try {
      // 이미지 생성 API용으로 긴 변 1280 이하로 줄여 전송
      setSource(await toResizedDataUrl(file, 1280, 0.88));
    } catch {
      setError("사진을 불러오지 못했습니다. JPG·PNG로 다시 올려 주세요.");
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void addFile(e.dataTransfer.files[0]);
  };

  const fillProductName = async () => {
    if (!source) return setError("먼저 상품 사진을 올려 주세요.");
    setNaming(true);
    setError("");
    try {
      const res = await fetch("/api/thumbnails/name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: source }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setProduct(String(json.product ?? "").trim());
    } catch (err) {
      setError(errorMessage(err, "상품명 자동 채우기에 실패했습니다."));
    } finally {
      setNaming(false);
    }
  };

  const makePlan = async () => {
    if (!source || !product.trim()) return setError("상품 사진과 상품명을 넣어 주세요.");
    if (total < 1) return setError("메인 또는 서브 썸네일을 하나 이상 선택해 주세요.");
    if (!clearPlan()) return;
    const run = runRef.current;
    setPhase("planning");
    setError("");
    try {
      const res = await fetch("/api/thumbnails/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: source,
          product: product.trim(),
          note,
          includeMain,
          subCount,
        }),
      });
      const json = await res.json();
      if (run !== runRef.current) return;
      if (!res.ok) throw new Error(json.error);
      setPlan(json);
      setPhase("ready");
    } catch (err) {
      if (run !== runRef.current) return;
      setError(errorMessage(err, "구성에 실패했습니다."));
      setPhase("idle");
    }
  };

  const generateOne = async (shot: ThumbnailShot): Promise<ShotResult> => {
    const res = await fetch("/api/thumbnails/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: source, product: product.trim(), shot }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "생성 실패");
    return { id: json.id, title: json.title, image: json.image };
  };

  const updateShot = (id: string, patch: { title?: string; scene?: string }) =>
    setPlan((p) => p && { ...p, main: p.main?.id === id ? editShot(p.main, patch) : p.main, subs: p.subs.map((s) => (s.id === id ? editShot(s, patch) : s)) });

  const removeShot = (id: string) => {
    if (results[id]?.image && !window.confirm("이 장면과 만든 이미지를 뺄까요?")) return;
    setPlan((p) => p && { ...p, main: p.main?.id === id ? null : p.main, subs: p.subs.filter((s) => s.id !== id) });
    setResults((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => k !== id)));
  };

  /** 한 장 만들어 화면과 보관함에 넣는다 */
  const generateShot = async (shot: ThumbnailShot, run = runRef.current) => {
    const put = (r: ShotResult) => run === runRef.current && setResults((prev) => ({ ...prev, [shot.id]: r }));
    const empty = { id: shot.id, title: shot.title, image: "" };
    put({ ...empty, pending: true });
    archiveRef.current ??= trySaveArchive({ kind: "thumbnail", title: `썸네일 ${plannedTotal}장`, product: product.trim(), text: planText(plan!) });
    const archive = archiveRef.current;
    try {
      const result = await generateOne(shot);
      if (run !== runRef.current) return;
      put(result);
      void tryPatchArchiveImage(await archive, shot.id, result.image);
    } catch (err) {
      put({ ...empty, error: errorMessage(err, "생성 실패") });
    }
  };

  const generateAll = async () => {
    if (!plan || !source) return;
    if (allShots(plan).some((s) => !s.scene.trim())) return setError("설명이 빈 장면이 있어요. 설명을 쓰거나 장면을 빼 주세요.");
    const redo = !remaining.length;
    if (redo && !window.confirm(`${plannedTotal}장을 모두 다시 만들까요? 요금이 다시 나가요.`)) return;
    // 이미 만든 이미지는 그대로 두고 남은 것만 — 요금이 두 번 나가지 않게
    const shots = redo ? allShots(plan) : remaining;
    if (redo) archiveRef.current = null;
    const run = ++runRef.current;
    setError("");
    setPhase("generating");
    setProgress({ done: 0, total: shots.length });
    setResults((prev) => ({ ...prev, ...Object.fromEntries(shots.map((s) => [s.id, { id: s.id, title: s.title, image: "", pending: true }])) }));

    // 동시에 5장씩. OpenAI 한도는 가장 낮은 유료 등급도 분당 20장, 브라우저는 한 주소에 6개까지만 동시에 연결한다
    const queue = [...shots];
    let done = 0;
    const workers = Array.from({ length: 5 }, async () => {
      while (queue.length && run === runRef.current) {
        await generateShot(queue.shift()!, run);
        if (run === runRef.current) setProgress({ done: ++done, total: shots.length });
      }
    });
    await Promise.all(workers);
    if (run === runRef.current) setPhase("ready");
  };

  const stop = () => {
    runRef.current++;
    // 멈춘 장면이 계속 '생성 중'으로 보이지 않게
    setResults((prev) => Object.fromEntries(Object.entries(prev).filter(([, r]) => !r.pending)));
    setPhase("ready");
  };

  const mainResult = plan?.main ? results[plan.main.id] : undefined;
  const plannedTotal = plan ? allShots(plan).length : total;
  /** 아직 이미지가 없는 장면 */
  const remaining = plan ? allShots(plan).filter((s) => !results[s.id]?.image) : [];
  const anyPending = Object.values(results).some((r) => r.pending);
  const finished = plan ? allShots(plan).filter((s) => results[s.id]?.image) : [];

  /** 만든 이미지를 모두 ZIP 하나로 — 파일 이름은 화면의 순서 그대로 */
  const downloadAll = async () => {
    if (!plan) return;
    setError("");
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      const add = (folder: string, name: string, image?: string) =>
        image && zip.file(`${folder}/${name}.${dataUrlExt(image)}`, image.split(",")[1], { base64: true });
      if (plan.main) add("메인 썸네일", "메인", results[plan.main.id]?.image);
      plan.subs.forEach((s, i) => add("서브 썸네일", `서브_${String(i + 1).padStart(2, "0")}`, results[s.id]?.image));
      const name = product.replace(/[<>:"/\\|?*]/g, "").trim() || "상품";
      downloadBlob(await zip.generateAsync({ type: "blob" }), `${toDateKey(new Date())} ${name} 썸네일.zip`);
    } catch (err) {
      setError(errorMessage(err, "다운로드 파일을 만들지 못했어요. 다시 눌러 주세요."));
    }
  };

  const cardProps = (shot: ThumbnailShot) => ({
    shot,
    result: results[shot.id],
    locked: phase === "generating" || !!results[shot.id]?.pending,
    onEditText: (patch: { title?: string; scene?: string }) => updateShot(shot.id, patch),
    onRemove: plannedTotal > 1 ? () => removeShot(shot.id) : undefined,
  });

  return (
    <>
      <PageHeader
        title="썸네일 제조기"
        description="상품 사진 한 장을 올리면, 메인·서브 장수를 골라 AI가 구성을 잡고 참고 사진 기반으로 이미지를 만듭니다."
      />

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <Card title="입력">
          <div className="space-y-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              onClick={() => fileInput.current?.click()}
              className={`flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-4 text-center transition ${
                dragging ? "border-emerald-500 bg-emerald-50" : "border-stone-300 hover:border-emerald-400 hover:bg-stone-50"
              }`}
            >
              {source ? (
                // eslint-disable-next-line @next/next/no-img-element -- data URL 미리보기
                <img src={source} alt="업로드한 상품" className="max-h-44 rounded-lg object-contain" />
              ) : (
                <>
                  <p className="text-3xl" aria-hidden>
                    📷
                  </p>
                  <p className="mt-2 text-sm font-medium text-stone-700">상품 사진 1장 올리기</p>
                  <p className="mt-1 text-xs text-stone-400">드래그 또는 클릭 · JPG/PNG</p>
                </>
              )}
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void addFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
            {source && (
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => clearPlan() && setSource("")}
              >
                사진 다시 고르기
              </Button>
            )}

            <Field label="상품명">
              <div className="flex gap-2">
                <TextInput maxLength={60}
                  value={product}
                  onChange={(e) => setProduct(e.target.value)}
                  placeholder="예: 제주 감귤, 해남 절임배추"
                  className="flex-1"
                />
                <Button
                  type="button"
                  variant="secondary"
                  className="shrink-0 whitespace-nowrap"
                  onClick={fillProductName}
                  disabled={!source || naming || phase === "planning" || phase === "generating"}
                >
                  {naming ? "분석 중…" : "AI 채우기"}
                </Button>
              </div>
            </Field>
            <div className="flex flex-wrap gap-1.5">
              {inSeason.map((s) => (
                <button
                  key={s.name}
                  type="button"
                  onClick={() => setProduct(s.name)}
                  className={`rounded-full px-2.5 py-1 text-xs ${product === s.name ? "bg-emerald-600 text-white" : "bg-stone-100 text-stone-600"}`}
                >
                  {s.name}
                </button>
              ))}
            </div>

            <div>
              <p className="mb-2 text-sm font-medium text-stone-700">메인 썸네일</p>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { v: true, label: "만들기", hint: "히어로 컷 1장" },
                    { v: false, label: "안 함", hint: "서브만 제작" },
                  ] as const
                ).map((o) => (
                  <button
                    key={String(o.v)}
                    type="button"
                    onClick={() => includeMain !== o.v && clearPlan() && setIncludeMain(o.v)}
                    className={`rounded-xl border px-3 py-2.5 text-left transition ${
                      includeMain === o.v ? "border-transparent bg-[#07140f] text-amber-100" : "border-stone-200 bg-white text-stone-700 hover:border-stone-400"
                    }`}
                  >
                    <span className="block text-sm font-semibold">{o.label}</span>
                    <span className={`text-xs ${includeMain === o.v ? "text-white/70" : "text-stone-500"}`}>{o.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 text-sm font-medium text-stone-700">
                서브 썸네일 <span className="font-normal text-stone-400">({subCount}장)</span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {SUB_COUNTS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => subCount !== n && clearPlan() && setSubCount(n)}
                    className={`min-w-9 rounded-lg px-2.5 py-1.5 text-sm font-semibold transition ${
                      subCount === n ? "bg-emerald-600 text-white shadow-sm" : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-stone-500">0이면 서브 없이 메인만 만듭니다. 장수가 많을수록 시간·요금이 늘어납니다.</p>
            </div>

            <Field label="참고 메모 (선택)" hint="예: 선물용, 사람이 들고 있는 메인 원함">
              <TextInput maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="강조하고 싶은 연출" />
            </Field>

            <Button className="w-full py-3" variant={plan ? "secondary" : "primary"} onClick={makePlan} disabled={!source || !product.trim() || total < 1 || phase === "planning" || phase === "generating"}>
              {phase === "planning" ? "구성 잡는 중…" : `① 썸네일 구성 잡기 (${planLabel(shotOpts)})`}
            </Button>
            {plan && (
              <Button className="w-full py-3" variant={phase === "generating" || !remaining.length ? "secondary" : "primary"} onClick={phase === "generating" ? stop : generateAll} disabled={phase !== "generating" && anyPending}>
                {phase === "generating"
                  ? `생성 중 ${progress.done}/${progress.total} · 중단`
                  : !remaining.length
                    ? `② 모두 다시 만들기 (${plannedTotal}장)`
                    : `② ${remaining.length < plannedTotal ? "남은 이미지 만들기" : "이미지 생성하기"} (${remaining.length}장)`}
              </Button>
            )}
            {plan && remaining.length > 0 && (
              <p className="rounded-lg bg-amber-50 p-3 text-sm leading-relaxed text-amber-900">
                ⏳ <b>이미지를 만드는 데 시간이 좀 걸려요.</b>
                <br />한 장에 2분 정도 걸리고, 한 번에 5장씩 만들어요.
                <br />다 만들 때까지 이 화면을 닫지 마세요.
              </p>
            )}
            {finished.length > 0 && (
              <Button className="w-full py-3" variant={remaining.length ? "secondary" : "primary"} onClick={() => void downloadAll()}>
                ⬇ 전체 다운로드 ({finished.length}장)
              </Button>
            )}
            {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
          </div>
        </Card>

        <div className="space-y-6">
          {!plan && phase !== "planning" && (
            <EmptyState>왼쪽에서 상품 사진을 올리고 메인·서브 장수를 고른 뒤 구성을 잡으면, 장면 목록과 생성된 이미지가 여기에 표시됩니다.</EmptyState>
          )}
          {phase === "planning" && (
            <Card>
              <div className="flex min-h-48 flex-col items-center justify-center gap-3 text-sm text-stone-500">
                <div className="size-8 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-600" />
                상품 사진을 읽고 {planLabel(shotOpts)} 장면을 짜는 중…
              </div>
            </Card>
          )}

          {plan && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm leading-relaxed text-emerald-900">
                <p>
                  <b>만들기 전에 구성을 고칠 수 있어요.</b>
                  <br />
                  제목과 설명을 눌러 고치면 그대로 그려요. 필요 없는 장면은 ✕로 빼세요.
                </p>
                {finished.length > 0 && (
                  <Button className="shrink-0" onClick={() => void downloadAll()}>
                    ⬇ 전체 다운로드 ({finished.length}장)
                  </Button>
                )}
              </div>
              {plan.main && (
                <Card title="메인 썸네일" actions={<span className="text-xs text-stone-400">{plan.productSummary}</span>}>
                  <ShotCard
                    {...cardProps(plan.main)}
                    onGenerate={() => void generateShot(plan.main!)}
                    badge="MAIN"
                    onDownload={() => mainResult?.image && downloadDataUrl(mainResult.image, `${product || "product"}-main.png`)}
                    onEdit={() =>
                      mainResult?.image && setEditing({ shotId: plan.main!.id, title: plan.main!.title, image: mainResult.image })
                    }
                  />
                </Card>
              )}

              {(plan.subs.length > 0 || phase !== "generating") && (
                <Card
                  title={`서브 썸네일 ${plan.subs.length}장`}
                  actions={
                    phase === "generating" ? (
                      <span className="text-xs text-emerald-700">
                        {progress.done}/{progress.total}
                      </span>
                    ) : !plan.main ? (
                      <span className="text-xs text-stone-400">{plan.productSummary}</span>
                    ) : undefined
                  }
                >
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {plan.subs.map((shot, i) => (
                      <ShotCard
                        key={shot.id}
                        {...cardProps(shot)}
                        onGenerate={() => void generateShot(shot)}
                        badge={`${i + 1}`}
                        compact
                        onDownload={() => results[shot.id]?.image && downloadDataUrl(results[shot.id].image, `${product || "product"}-sub${i + 1}.png`)}
                        onEdit={() =>
                          results[shot.id]?.image && setEditing({ shotId: shot.id, title: shot.title, image: results[shot.id].image })
                        }
                      />
                    ))}
                    {plan.subs.length < THUMB_LIMIT.sub && phase !== "generating" && (
                      <button
                        type="button"
                        onClick={() => setPlan(addSubShot(plan))}
                        className="min-h-40 rounded-xl border-2 border-dashed border-stone-300 text-sm font-medium text-stone-500 hover:border-emerald-400 hover:text-emerald-700"
                      >
                        ＋ 장면 직접 추가
                      </button>
                    )}
                  </div>
                </Card>
              )}
            </>
          )}
        </div>
      </div>

      {editing && (
        <ThumbnailEditor
          image={editing.image}
          title={editing.title}
          onClose={() => setEditing(null)}
          onApply={(dataUrl) => {
            setResults((prev) => ({
              ...prev,
              [editing.shotId]: {
                ...(prev[editing.shotId] ?? { id: editing.shotId, title: editing.title, image: "" }),
                image: dataUrl,
                error: undefined,
                pending: false,
              },
            }));
            void archiveRef.current?.then((id) => tryPatchArchiveImage(id, editing.shotId, dataUrl));
            setEditing(null);
          }}
        />
      )}
    </>
  );
}

function ShotCard({
  shot,
  result,
  badge,
  compact,
  locked,
  onEditText,
  onRemove,
  onGenerate,
  onDownload,
  onEdit,
}: {
  shot: ThumbnailShot;
  result?: ShotResult;
  badge: string;
  compact?: boolean;
  /** 만드는 중에는 고치지 못하게 */
  locked: boolean;
  onEditText: (patch: { title?: string; scene?: string }) => void;
  onRemove?: () => void;
  onGenerate: () => void;
  onDownload: () => void;
  onEdit: () => void;
}) {
  return (
    <div className={`overflow-hidden rounded-xl border border-stone-200 bg-white ${compact ? "" : "grid gap-4 md:grid-cols-[minmax(0,320px)_1fr]"}`}>
      <div className={`relative bg-stone-100 ${compact ? "aspect-square" : "aspect-square md:aspect-auto md:min-h-72"}`}>
        {result?.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={result.image} alt={shot.title} className="size-full object-cover" />
        ) : result?.pending ? (
          <div className="grid size-full place-items-center bg-linear-to-br from-stone-100 via-emerald-50/40 to-stone-100">
            <div className="flex flex-col items-center gap-3">
              <div className="relative size-12">
                <div className="absolute inset-0 animate-spin rounded-full border-[3px] border-emerald-200 border-t-emerald-600" />
                <div className="absolute inset-2 animate-pulse rounded-full bg-emerald-100/80" />
              </div>
              <p className="animate-pulse text-xs font-medium text-stone-500">생성 중…</p>
            </div>
          </div>
        ) : result?.error ? (
          <div className="grid size-full place-items-center p-3 text-center text-xs text-rose-600">{result.error}</div>
        ) : (
          <div className="grid size-full place-items-center p-4 text-center text-xs leading-relaxed text-stone-500">
            <span>
              아직 생성 전
              <br />
              <b>② 버튼</b>을 누르세요
            </span>
          </div>
        )}
        <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[length:calc(10px*var(--font-scale,1))] font-bold text-white">{badge}</span>
        {onRemove && !locked && (
          <button type="button" aria-label={`${shot.title || "이 장면"} 빼기`} title="이 장면 빼기" onClick={onRemove} className="absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-white/90 text-sm text-stone-500 shadow hover:text-rose-600">
            ✕
          </button>
        )}
      </div>
      <div className={`space-y-2 ${compact ? "p-3" : "p-4"}`}>
        <TextInput aria-label="장면 제목" maxLength={80} disabled={locked} value={shot.title} onChange={(e) => onEditText({ title: e.target.value })} placeholder="장면 제목" className="font-semibold" />
        <TextArea aria-label="장면 설명" maxLength={400} rows={compact ? 4 : 5} disabled={locked} value={shot.scene} onChange={(e) => onEditText({ scene: e.target.value })} placeholder="예: 원목 식탁 위 바구니에 사과가 가득 담겨 있어요" className="field-sizing-content" />
        <div className="flex flex-wrap gap-1">
          {result?.image && (
            <>
              <Button variant="secondary" onClick={onEdit}>
                이미지 편집
              </Button>
              <Button variant="ghost" onClick={onDownload}>
                다운로드
              </Button>
            </>
          )}
          {!result?.pending && (
            <Button variant={result?.image ? "ghost" : "secondary"} onClick={onGenerate} disabled={locked || !shot.scene.trim()}>
              {result ? "다시 생성" : "이 장면만 만들기"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
