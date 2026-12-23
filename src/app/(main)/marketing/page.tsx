"use client";

import { errorMessage } from "@/lib/http";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { MarketingHub } from "@/components/marketing/MarketingHub";
import { StudioShell, type ImagePlan } from "@/components/marketing/StudioShell";
import type { ImageStatus } from "@/components/marketing/results";
import { ChipGroup, MemoField, ProductField, ProductImageUpload, STUDIO_TONE, Segmented, StudioModal } from "@/components/marketing/studioUi";
import { SEASON_ITEMS } from "@/lib/data/season";
import { toResizedDataUrl } from "@/lib/image";
import { tryPatchArchiveImage, trySaveArchive } from "@/lib/archive";
import { cardDataUrl } from "@/lib/cardNews";
import {
  ADS_GOALS,
  BLOG_LENGTHS,
  BLOG_TONES,
  CAROUSEL_AUDIENCES,
  CAROUSEL_COUNTS,
  CAROUSEL_MOODS,
  CHAT_PURPOSES,
  LIVE_DURATIONS,
  LIVE_DURATION_MAX,
  LIVE_DURATION_MIN,
  LIVE_STYLES,
  MARKETING_FORMATS,
  MARKETING_FORMAT_META,
  REVIEW_TYPES,
  SHORTS_DURATIONS,
  SHORTS_HOOKS,
  THREAD_LENGTHS,
  THREAD_STYLES,
  clampLiveDuration,
  marketingToText,
  type MarketingFormat,
  type MarketingResult,
} from "@/lib/marketingAi";
import { useAppStore } from "@/store/useAppStore";
import { getSession, resetSessionResult, setSession, useMarketingSession } from "@/store/marketingSession";

const BLOG_ART_DIRECTION = "Naver blog editorial food photography, natural light, clean plate";

type ImageJob = { key: number; headline: string; imagePrompt: string; artDirection: string; use: "card" | "blog" };

/**
 * AI가 사진을 넣자고 한 자리 목록.
 * 상품 사진을 올렸으면 카드뉴스 1장·블로그 대표 사진은 그 사진을 쓰므로 생성하지 않는다(요금 절약).
 */
function imageJobsFor(result: MarketingResult, hasProductImage: boolean): ImageJob[] {
  if (result.format === "carousel") {
    return result.slides
      .filter((s) => !(s.number === 1 && hasProductImage))
      .map((s) => ({ key: s.number, headline: s.headline, imagePrompt: s.imagePrompt, artDirection: result.photoStyle, use: "card" }));
  }
  if (result.format === "blog") {
    const hero = hasProductImage ? [] : [{ key: 0, headline: result.title, imagePrompt: result.heroImagePrompt, artDirection: BLOG_ART_DIRECTION, use: "blog" as const }];
    const sections = result.sections.flatMap((s, i) =>
      s.showImage ? [{ key: i + 1, headline: s.heading, imagePrompt: s.imagePrompt, artDirection: BLOG_ART_DIRECTION, use: "blog" as const }] : [],
    );
    return [...hero, ...sections];
  }
  return [];
}

/** 콘텐츠 캘린더에서 /marketing?studio=threads&note=... 로 들어오면 해당 스튜디오를 연다. 숏폼은 /shortform 으로 보낸다. */
const studioFromUrl = (): MarketingFormat | null => {
  const studio = new URLSearchParams(window.location.search).get("studio");
  if (studio === "shorts") {
    window.location.replace("/shortform");
    return null;
  }
  return MARKETING_FORMATS.find((f) => f === studio) ?? null;
};

export default function MarketingPage() {
  const router = useRouter();
  const month = new Date().getMonth() + 1;
  const inSeason = useMemo(() => SEASON_ITEMS.filter((s) => s.months.includes(month)).slice(0, 10), [month]);

  const product = useAppStore((s) => s.workingProduct);
  const setProduct = useAppStore((s) => s.setWorkingProduct);
  // 작업 상태는 페이지 밖 저장소에 둔다 — 다른 메뉴로 갔다 와도 생성이 이어진다
  const { open, note, pending, error, result, productImage, images, imageStatus, threads, posting } = useMarketingSession();
  const setOpen = (open: MarketingFormat | null) => setSession({ open });
  const setNote = (note: string) => setSession({ note });
  const setError = (error: string) => setSession({ error });
  const setProductImage = (productImage: string) => setSession({ productImage });

  // 캘린더 링크(?studio=&note=)로 들어오면 그 스튜디오를 연다
  useEffect(() => {
    const studio = studioFromUrl();
    if (!studio) return;
    const urlNote = new URLSearchParams(window.location.search).get("note")?.slice(0, 300);
    setSession({ open: studio, ...(urlNote ? { note: urlNote } : {}) });
  }, []);

  const [duration, setDuration] = useState<(typeof SHORTS_DURATIONS)[number]>(30);
  const [hookStyle, setHookStyle] = useState<(typeof SHORTS_HOOKS)[number]["id"]>("curiosity");
  const [onCamera, setOnCamera] = useState(false);
  const [threadStyle, setThreadStyle] = useState<(typeof THREAD_STYLES)[number]["id"]>("story");
  const [threadLength, setThreadLength] = useState<(typeof THREAD_LENGTHS)[number]>(7);
  const [slideCount, setSlideCount] = useState<(typeof CAROUSEL_COUNTS)[number]>(6);
  const [mood, setMood] = useState<(typeof CAROUSEL_MOODS)[number]["id"]>("editorial");
  const [cardPhotos, setCardPhotos] = useState(true);
  const [audience, setAudience] = useState<(typeof CAROUSEL_AUDIENCES)[number]["id"]>("home");
  const [blogLength, setBlogLength] = useState<(typeof BLOG_LENGTHS)[number]>(1500);
  const [blogTone, setBlogTone] = useState<(typeof BLOG_TONES)[number]["id"]>("guide");
  const [reviewType, setReviewType] = useState<(typeof REVIEW_TYPES)[number]["id"]>("praise");
  const [chatPurpose, setChatPurpose] = useState<(typeof CHAT_PURPOSES)[number]["id"]>("ship");
  const [liveDuration, setLiveDuration] = useState(30);
  const [liveStyle, setLiveStyle] = useState<(typeof LIVE_STYLES)[number]["id"]>("warm");
  const [adsGoal, setAdsGoal] = useState<(typeof ADS_GOALS)[number]["id"]>("click");


  const jobs = useMemo(() => (result ? imageJobsFor(result, Boolean(productImage)) : []), [result, productImage]);

  const resetResult = resetSessionResult;

  const openStudio = (f: MarketingFormat) => {
    // 숏폼은 shortform/ 스튜디오 코드를 그대로 쓴다
    if (f === "shorts") {
      router.push("/shortform");
      return;
    }
    resetResult();
    setOpen(f);
  };

  const closeStudio = () => {
    const s = getSession();
    if ((s.threads.busy || s.posting.busy) && !confirm("지금 올리는 중이에요. 닫으면 결과를 여기서 볼 수 없고, 이미 보낸 글은 취소되지 않아요. 닫을까요?")) return;
    resetResult();
    setOpen(null);
  };

  const onProductImageFile = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError("이미지 파일(JPG·PNG·WebP)만 올릴 수 있어요.");
    try {
      setError("");
      setProductImage(await toResizedDataUrl(file, 1280, 0.88));
    } catch {
      setError("사진을 불러오지 못했습니다. JPG·PNG로 다시 올려 주세요.");
    }
  };

  const generateImage = async (job: ImageJob) => {
    const name = product.trim();
    const prompt = job.imagePrompt.trim() || `Photorealistic Korean farm produce photo of ${name}, appetizing, natural light, no text`;
    const { run, archiveId, result: started } = getSession();
    const setStatus = (status: ImageStatus) => setSession((s) => ({ imageStatus: { ...s.imageStatus, [job.key]: status } }));
    setStatus("pending");
    try {
      const res = await fetch("/api/marketing/carousel-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product: name,
          slideNumber: Math.min(12, Math.max(1, job.key || 1)),
          headline: job.headline.slice(0, 120),
          imagePrompt: prompt.slice(0, 2000),
          artDirection: job.artDirection.slice(0, 400),
          use: job.use,
          ...(productImage ? { image: productImage } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "이미지 생성 실패");
      const src = json.image as string;
      // 요금이 든 사진이라, 창을 닫았어도 보관함에는 남긴다
      const live = getSession().run === run;
      if (live) {
        setSession((s) => ({ images: { ...s.images, [job.key]: src } }));
        setStatus("done");
      }
      const result = live ? getSession().result : started;
      const saveTo = archiveId ?? (live ? getSession().archiveId : null);
      // 카드뉴스는 사진이 아니라 완성된 카드를 보관한다
      const saved = result?.format === "carousel" ? await cardDataUrl(result, job.key - 1, { src, ai: true }).catch(() => src) : src;
      void tryPatchArchiveImage(saveTo, job.key, saved);
    } catch {
      if (getSession().run === run) setStatus("error");
    }
  };

  const remainingJobs = jobs.filter((j) => !images[j.key] && imageStatus[j.key] !== "pending");

  // 장당 약 2분이 걸려 한꺼번에 요청한다 (시간당 이미지 한도 AI_IMAGE_LIMIT 안)
  const generateAllImages = () => Promise.all(remainingJobs.map(generateImage));

  const retryImage = (key: number) => {
    const job = jobs.find((j) => j.key === key);
    if (job) void generateImage(job);
  };

  const imagePlan: ImagePlan | null = jobs.length
    ? {
        total: jobs.length,
        remaining: remainingJobs.length,
        running: jobs.filter((j) => imageStatus[j.key] === "pending").length,
        onGenerateAll: () => void generateAllImages(),
      }
    : null;

  const optionsByFormat: Record<MarketingFormat, object> = {
    shorts: { shorts: { duration, hookStyle, onCamera } },
    threads: { threads: { style: threadStyle, length: threadLength } },
    carousel: { carousel: { slides: slideCount, mood, audience } },
    blog: { blog: { length: blogLength, tone: blogTone } },
    review: { review: { type: reviewType } },
    chat: { chat: { purpose: chatPurpose } },
    live: { live: { duration: clampLiveDuration(liveDuration), style: liveStyle } },
    ads: { ads: { goal: adsGoal } },
  };

  const generate = async () => {
    if (!open) return;
    const name = product.trim();
    if (!name) return setError("상품을 입력해 주세요.");
    resetResult();
    setSession({ pending: true });
    const run = getSession().run;
    const format = open;
    try {
      const res = await fetch("/api/marketing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, product: name, note, ...optionsByFormat[format] }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const marketing = json as MarketingResult;
      // 만드는 중에 창을 닫았어도 보관함에는 남긴다
      if (getSession().run === run) setSession({ result: marketing });
      const archiveId = await trySaveArchive({
        kind: "marketing",
        title: MARKETING_FORMAT_META[format].title,
        product: name,
        text: marketingToText(marketing),
      });
      if (getSession().run !== run) return;
      setSession({ archiveId });
      if (marketing.format === "carousel") {
        if (cardPhotos) void Promise.all(imageJobsFor(marketing, Boolean(productImage)).map(generateImage));
        if (productImage) void tryPatchArchiveImage(archiveId, 1, await cardDataUrl(marketing, 0, { src: productImage, ai: false }));
      }
    } catch (err) {
      if (getSession().run === run) setError(errorMessage(err, "생성에 실패했습니다."));
    } finally {
      if (getSession().run === run) setSession({ pending: false });
    }
  };

  const productField = (placeholder: string) => <ProductField product={product} setProduct={setProduct} inSeason={inSeason} placeholder={placeholder} />;
  const memo = (placeholder: string) => <MemoField value={note} onChange={setNote} placeholder={placeholder} />;
  const imageUpload = (hint: string) => (
    <ProductImageUpload productImage={productImage} onFile={(f) => void onProductImageFile(f)} onClear={() => setProductImage("")} hint={hint} />
  );

  const inputByFormat: Record<MarketingFormat, ReactNode> = {
    shorts: (
      <>
        {productField("예: 해남 절임배추 20kg")}
        <Segmented label="영상 길이" values={SHORTS_DURATIONS} value={duration} onChange={setDuration} suffix="초" />
        <ChipGroup label="첫 3초 후킹" options={SHORTS_HOOKS} value={hookStyle} onChange={setHookStyle} />
        <ChipGroup
          label="출연"
          options={[
            { id: "off", label: "얼굴 없이", hint: "손·상품·산지" },
            { id: "on", label: "얼굴 출연", hint: "토킹헤드 OK" },
          ]}
          value={onCamera ? "on" : "off"}
          onChange={(v) => setOnCamera(v === "on")}
        />
        {memo("촬영 장소, 강조 컷…")}
      </>
    ),
    threads: (
      <>
        {productField("예: 샤인머스캣 선물")}
        <ChipGroup label="글의 뼈대" options={THREAD_STYLES} value={threadStyle} onChange={setThreadStyle} />
        <Segmented label="포스트 수" values={THREAD_LENGTHS} value={threadLength} onChange={setThreadLength} suffix="개" />
        {memo("산지 에피소드, 금지할 말투…")}
      </>
    ),
    carousel: (
      <>
        {productField("예: 제주 감귤 로얄과")}
        {imageUpload("올리면 표지에 쓰고, 중간 장 이미지 생성 시 참고 사진으로도 활용해요.")}
        <Segmented label="장수" values={CAROUSEL_COUNTS} value={slideCount} onChange={setSlideCount} suffix="장" />
        <ChipGroup label="디자인 무드" options={CAROUSEL_MOODS} value={mood} onChange={setMood} />
        <ChipGroup label="타깃 독자" options={CAROUSEL_AUDIENCES.map((a) => ({ id: a.id, label: a.label }))} value={audience} onChange={setAudience} />
        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-stone-200 bg-white p-3">
          <input type="checkbox" checked={cardPhotos} onChange={(e) => setCardPhotos(e.target.checked)} className="mt-0.5 size-4 accent-violet-600" />
          <span className="text-sm font-semibold text-stone-800">
            사진까지 한 번에 만들기
            <span className="mt-0.5 block text-xs font-normal text-stone-500">
              AI 사진 {slideCount - (productImage ? 1 : 0)}장의 요금이 들어요. 끄면 글만 먼저 보고 사진은 나중에 만들 수 있어요.
            </span>
          </span>
        </label>
        {memo("꼭 넣을 문장, 빼고 싶은 내용…")}
      </>
    ),
    blog: (
      <>
        {productField("예: 제주 한라봉 선물")}
        {imageUpload("올리면 대표 사진으로 쓰고, 본문 중간 사진 생성 시 참고해요.")}
        <Segmented label="분량(자)" values={BLOG_LENGTHS} value={blogLength} onChange={setBlogLength} />
        <ChipGroup label="글의 톤" options={BLOG_TONES} value={blogTone} onChange={setBlogTone} />
        {memo("반드시 넣을 키워드, 산지 이야기…")}
      </>
    ),
    review: (
      <>
        {productField("예: 사과 배 선물세트")}
        <ChipGroup label="상황" options={REVIEW_TYPES} value={reviewType} onChange={setReviewType} />
        {memo("보상 정책, 꼭 넣을 말…")}
      </>
    ),
    chat: (
      <>
        {productField("예: 샤인머스캣")}
        <ChipGroup label="목적" options={CHAT_PURPOSES} value={chatPurpose} onChange={setChatPurpose} />
        {memo("택배사, 이벤트명…")}
      </>
    ),
    live: (
      <>
        {productField("예: 제주 감귤 라이브")}
        <LiveDurationField value={liveDuration} onChange={setLiveDuration} />
        <ChipGroup label="호스트 톤" options={LIVE_STYLES} value={liveStyle} onChange={setLiveStyle} />
        {memo("특가 멘트, 구성 세트…")}
      </>
    ),
    ads: (
      <>
        {productField("예: 산지직송 사과 5kg")}
        <ChipGroup label="소재 목표" options={ADS_GOALS} value={adsGoal} onChange={setAdsGoal} />
        {memo("핵심 키워드, 금지 표현…")}
        <p className="rounded-xl bg-indigo-50/80 p-3 text-[length:calc(11px*var(--font-scale,1))] leading-relaxed text-indigo-900">
          네이버 쇼핑·검색광고 관례: 제목 약 15자 · 설명 약 45자. 글자 수는 코드로 다시 세어 넘치면 빨간 표시가 납니다.
        </p>
      </>
    ),
  };

  return (
    <>
      <MarketingHub product={product} setProduct={setProduct} inSeason={inSeason} onPick={openStudio} />

      {open && (
        <StudioModal format={open} onClose={closeStudio} busy={pending || threads.busy || posting.busy || Object.values(imageStatus).includes("pending")}>
          <StudioShell
            format={open}
            input={inputByFormat[open]}
            result={result}
            pending={pending}
            error={error}
            onGenerate={generate}
            canGenerate={!!product.trim() && !threads.busy && !posting.busy}
            media={{ productImage, images, status: imageStatus, onRetry: retryImage }}
            imagePlan={imagePlan}
          />
        </StudioModal>
      )}
    </>
  );
}

function LiveDurationField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="mb-2 flex items-end justify-between gap-2">
        <p className="text-[length:calc(11px*var(--font-scale,1))] font-semibold tracking-wide text-stone-400 uppercase">길이(분)</p>
        <p className="text-sm font-bold tabular-nums text-rose-700">
          {value}
          <span className="ml-0.5 text-[length:calc(11px*var(--font-scale,1))] font-semibold text-rose-500/80">분</span>
        </p>
      </div>
      <div className="mb-3 inline-flex rounded-2xl border border-stone-200/80 bg-white p-1 shadow-sm">
        {LIVE_DURATIONS.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => onChange(v)}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${value === v ? STUDIO_TONE.live.selected : "text-stone-500 hover:text-stone-800"}`}
          >
            {v}분
          </button>
        ))}
      </div>
      <label className="block">
        <span className="mb-1.5 flex items-center justify-between text-[length:calc(11px*var(--font-scale,1))] text-stone-400">
          <span>
            직접 조절 ({LIVE_DURATION_MIN}~{LIVE_DURATION_MAX}분)
          </span>
          {!(LIVE_DURATIONS as readonly number[]).includes(value) && <span className="rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-600">중간 값</span>}
        </span>
        <input
          type="range"
          min={LIVE_DURATION_MIN}
          max={LIVE_DURATION_MAX}
          step={1}
          value={value}
          onChange={(e) => onChange(clampLiveDuration(e.target.value))}
          className="h-2 w-full cursor-pointer appearance-none rounded-full bg-rose-100 accent-rose-600"
        />
        <span className="mt-1 flex justify-between text-[length:calc(10px*var(--font-scale,1))] tabular-nums text-stone-400">
          <span>{LIVE_DURATION_MIN}</span>
          <span>30</span>
          <span>{LIVE_DURATION_MAX}</span>
        </span>
      </label>
      <div className="mt-2 flex items-center gap-2">
        <input
          type="number"
          min={LIVE_DURATION_MIN}
          max={LIVE_DURATION_MAX}
          step={1}
          // 치는 동안은 그대로 두고, 칸을 벗어날 때 범위에 맞춘다 (지우고 다시 칠 수 있게)
          key={value}
          defaultValue={value}
          onBlur={(e) => {
            const next = clampLiveDuration(e.target.value, value);
            e.target.value = String(next);
            onChange(next);
          }}
          className="w-20 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-stone-800 shadow-sm outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100"
          aria-label="라이브 길이(분)"
        />
        <span className="text-xs text-stone-500">분 · 15·30·45는 빠른 선택, 그 사이 값도 OK</span>
      </div>
    </div>
  );
}
