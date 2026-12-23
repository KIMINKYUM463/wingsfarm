"use client";

import { useEffect, useRef, useState } from "react";
import { Button, CopyButton } from "@/components/ui";
import { cardBlob, cardDataUrl, drawCard, type CardPhoto } from "@/lib/cardNews";
import { copyRich } from "@/lib/copyRich";
import { downloadBlob } from "@/lib/file";
import type { MarketingResult } from "@/lib/marketingAi";
import { THREADS_MAX, threadsLength } from "@/lib/threadsText";
import { setSession, useMarketingSession } from "@/store/marketingSession";
import { AdsPublish } from "./AdsPublish";
import { CarouselPublish } from "./CarouselPublish";
import { Hashtags, TipList } from "./studioUi";
import { ThreadsPublish } from "./ThreadsPublish";

type Of<F extends MarketingResult["format"]> = Extract<MarketingResult, { format: F }>;
export type ImageStatus = "pending" | "done" | "error";

export interface ContentImages {
  /** 업로드한 상품 사진 (카드뉴스 표지·블로그 대표 사진 대체용) */
  productImage: string;
  /** 키 = 카드뉴스 장 번호 / 블로그 0=대표, 1~=섹션 */
  images: Record<number, string>;
  status: Record<number, ImageStatus>;
  onRetry: (key: number) => void;
}

const hashtagText = (caption: string, tags: string[]) => `${caption}\n\n${tags.map((h) => `#${h}`).join(" ")}`;

export function MarketingResultView({ result, media }: { result: MarketingResult; media: ContentImages }) {
  switch (result.format) {
    case "shorts":
      return <ShortsStudio data={result} />;
    case "threads":
      return <ThreadsStudio data={result} />;
    case "carousel":
      return <CarouselStudio data={result} media={media} />;
    case "blog":
      return <BlogStudio data={result} media={media} />;
    case "review":
      return <ReviewStudio data={result} />;
    case "chat":
      return <ChatStudio data={result} />;
    case "live":
      return <LiveStudio data={result} />;
    case "ads":
      return <AdsStudio data={result} />;
  }
}

function ShortsStudio({ data }: { data: Of<"shorts"> }) {
  return (
    <div className="space-y-5">
      <div className="relative mx-auto w-full max-w-[280px]">
        <div className="absolute -inset-3 rounded-[2rem] bg-linear-to-b from-rose-200/40 to-amber-100/30 blur-xl" />
        <div className="relative overflow-hidden rounded-[1.75rem] border-[6px] border-stone-900 bg-stone-950 shadow-2xl">
          <div className="mx-auto mt-2 h-1.5 w-16 rounded-full bg-stone-700" />
          <div className="space-y-3 p-4 pb-6 text-white">
            <p className="text-[length:calc(10px*var(--font-scale,1))] tracking-[0.3em] text-rose-300 uppercase">Hook · 0–3s</p>
            <p className="text-xl font-black leading-snug">{data.hook}</p>
            <p className="text-xs text-white/50">{data.title}</p>
            <div className="flex gap-2 text-[length:calc(10px*var(--font-scale,1))] text-white/40">
              <span>{data.durationSec}s</span>
              <span>·</span>
              <span>{data.musicMood}</span>
            </div>
          </div>
        </div>
      </div>

      <p className="text-center text-xs text-stone-500">템포 · {data.pacing}</p>

      <ol className="relative space-y-0 border-l-2 border-rose-200 pl-6">
        {data.scenes.map((s, i) => (
          <li key={s.time + i} className="relative pb-6">
            <span className="absolute -left-[1.55rem] top-1 size-3 rounded-full border-2 border-white bg-rose-500 shadow" />
            <p className="text-[length:calc(11px*var(--font-scale,1))] font-bold tracking-wide text-rose-600 uppercase">{s.time}</p>
            <div className="mt-2 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <p className="text-sm text-stone-800">
                <span className="font-semibold text-stone-400">CAM </span>
                {s.visual}
              </p>
              <p className="mt-2 text-sm text-stone-800">
                <span className="font-semibold text-stone-400">VO </span>
                {s.voice}
              </p>
              <p className="mt-2 rounded-lg bg-stone-900 px-3 py-2 text-center text-sm font-semibold text-amber-200">{s.onScreen}</p>
              {s.sfx && <p className="mt-2 text-xs text-stone-400">SFX · {s.sfx}</p>}
            </div>
          </li>
        ))}
      </ol>

      <div className="rounded-2xl bg-linear-to-r from-stone-900 to-rose-950 p-4 text-white">
        <p className="text-xs text-white/50">CTA</p>
        <p className="mt-1 text-sm font-medium">{data.cta}</p>
        <div className="mt-3 flex items-start justify-between gap-2">
          <pre className="flex-1 whitespace-pre-wrap font-sans text-xs leading-relaxed text-white/70">{data.caption}</pre>
          <CopyButton text={hashtagText(data.caption, data.hashtags)} />
        </div>
        <div className="mt-3">
          <Hashtags tags={data.hashtags} />
        </div>
      </div>
      <TipList tips={data.tips} />
    </div>
  );
}

function ThreadsStudio({ data }: { data: Of<"threads"> }) {
  const { busy, ids, container } = useMarketingSession((s) => s.threads);
  const edit = (i: number, text: string) => {
    const posts = data.posts.map((p, j) => (j === i ? { ...p, text } : p));
    setSession({ result: { ...data, posts, fullCopy: posts.map((p) => p.text).join("\n\n---\n\n") } });
  };
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <ThreadsPublish data={data} />
      <div className="rounded-2xl border border-stone-800 bg-[#0a0a0a] p-4 text-white">
        <p className="text-[length:calc(11px*var(--font-scale,1))] text-emerald-400/80">Threads · opener</p>
        <p className="mt-2 text-lg font-bold leading-snug">{data.hook}</p>
        <p className="mt-2 text-xs text-white/40">{data.voiceNote}</p>
      </div>

      <div className="space-y-3">
        {data.posts.map((p, i) => (
          <article key={i} className="relative rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
            {i < data.posts.length - 1 && <span className="absolute top-full left-8 h-3 w-px bg-stone-200" aria-hidden />}
            <div className="mb-2 flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-full bg-linear-to-br from-stone-800 to-emerald-800 text-xs font-bold text-white">{i + 1}</span>
              <span className={`text-xs ${threadsLength(p.text) > THREADS_MAX ? "font-bold text-rose-600" : "text-stone-400"}`}>
                {i < ids.length ? "✓ 올림" : `${threadsLength(p.text)}/${THREADS_MAX}자`}
              </span>
              <span className="ml-auto">
                <CopyButton text={p.text} />
              </span>
            </div>
            <textarea
              aria-label={`${i + 1}번 글`}
              value={p.text}
              // 이미 올렸거나 쓰레드에 넘긴 글은 고쳐도 반영되지 않으므로 잠근다
              readOnly={busy || i < ids.length || (i === ids.length && Boolean(container))}
              onChange={(e) => edit(i, e.target.value)}
              className="field-sizing-content w-full resize-none rounded-lg bg-transparent text-[length:calc(15px*var(--font-scale,1))] leading-relaxed text-stone-800 outline-none focus:bg-stone-50 read-only:text-stone-500"
            />
          </article>
        ))}
      </div>

      <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold text-stone-500">한 번에 붙여넣기</span>
          <CopyButton text={hashtagText(data.fullCopy, data.hashtags)} label="전체 복사" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {data.hashtags.map((h) => (
            <span key={h} className="rounded-full bg-stone-200/80 px-2 py-0.5 text-[length:calc(11px*var(--font-scale,1))] text-stone-600">
              #{h}
            </span>
          ))}
        </div>
      </div>
      <TipList tips={data.tips} />
    </div>
  );
}

/** 카드에 넣을 사진. 표지는 따로 만든 사진이 없으면 올린 상품 사진을 쓴다 */
export function cardPhoto({ images, productImage }: ContentImages, number: number): CardPhoto | null {
  if (images[number]) return { src: images[number], ai: true };
  return number === 1 && productImage ? { src: productImage, ai: false } : null;
}

function CardCanvas({ data, index, media }: { data: Of<"carousel">; index: number; media: ContentImages }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const slide = data.slides[index];
  const photo = cardPhoto(media, slide.number);
  const src = photo?.src ?? "";
  const ai = photo?.ai ?? false;
  useEffect(() => {
    let stale = false;
    // 글을 고치는 동안 한 글자마다 모든 장을 다시 그리지 않게 잠깐 기다린다
    const timer = setTimeout(() => ref.current && void drawCard(ref.current, data, index, src ? { src, ai } : null, () => stale), 120);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [data, index, src, ai]);
  return <canvas ref={ref} role="img" aria-label={[slide.headline, ...slide.lines].join(" ")} className="block aspect-[4/5] w-full bg-stone-200" />;
}

function CarouselStudio({ data, media }: { data: Of<"carousel">; media: ContentImages }) {
  const { status, onRetry } = media;
  const [picked, setPicked] = useState(0);
  const index = Math.min(picked, data.slides.length - 1);
  const slide = data.slides[index];
  const photo = cardPhoto(media, slide.number);
  const pending = status[slide.number] === "pending";
  const { busy, done } = useMarketingSession((s) => s.posting);
  const locked = busy || done.length > 0;
  const photos = data.slides.map((s) => cardPhoto(media, s.number));
  const caption = hashtagText(data.caption, data.hashtags);
  const patch = (next: Partial<Of<"carousel">>) => setSession({ result: { ...data, ...next } });
  const edit = (next: Partial<typeof slide>) => patch({ slides: data.slides.map((s, i) => (i === index ? { ...s, ...next } : s)) });
  const field = "field-sizing-content w-full resize-none rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm leading-relaxed text-stone-800 outline-none focus:border-violet-300 read-only:bg-stone-50 read-only:text-stone-500";

  return (
    <div className="space-y-5">
      <CarouselPublish
        count={data.slides.length}
        render={() => Promise.all(data.slides.map((_, i) => cardDataUrl(data, i, photos[i])))}
        caption={caption}
        ai={photos.some((p) => p?.ai)}
        missing={photos.filter((p) => !p).length}
        waiting={data.slides.some((s) => status[s.number] === "pending")}
      />

      <div className="mx-auto w-full max-w-sm">
        <div className="relative overflow-hidden rounded-lg shadow-xl ring-1 ring-black/10">
          <CardCanvas data={data} index={index} media={media} />
          {(pending || (!photo && status[slide.number] === "error")) && (
            <p className="absolute top-3 right-3 rounded-md bg-black/70 px-2.5 py-1 text-xs font-medium text-white">
              {pending ? "사진 만드는 중…" : "사진을 만들지 못했어요"}
            </p>
          )}
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <Button variant="ghost" aria-label="이전 장" disabled={index === 0} onClick={() => setPicked(index - 1)}>
            ←
          </Button>
          <div className="flex flex-wrap justify-center gap-2">
            {(!photo || photo.ai) && (
              <Button variant="ghost" disabled={pending} onClick={() => onRetry(slide.number)}>
                {photo ? "사진 다시 만들기" : "사진 만들기"}
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={pending}
              onClick={async () => downloadBlob(await cardBlob(data, index, photo), `카드뉴스-${String(slide.number).padStart(2, "0")}.png`)}
            >
              이 장 저장
            </Button>
          </div>
          <Button variant="ghost" aria-label="다음 장" disabled={index >= data.slides.length - 1} onClick={() => setPicked(index + 1)}>
            →
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {data.slides.map((s, i) => (
          <button
            key={s.number}
            type="button"
            aria-label={`${s.number}장 보기`}
            aria-pressed={i === index}
            onClick={() => setPicked(i)}
            className={`overflow-hidden rounded-md ring-2 transition ${i === index ? "ring-violet-600" : "ring-transparent hover:ring-violet-200"}`}
          >
            <CardCanvas data={data} index={i} media={media} />
          </button>
        ))}
      </div>

      <div className="space-y-3 rounded-2xl bg-stone-50 p-4">
        <p className="text-sm font-bold text-stone-900">{slide.number}장 글 고치기</p>
        {(slide.kind === "cover" || slide.kind === "tip") && (
          <textarea aria-label="작은 제목" placeholder="작은 제목" readOnly={locked} value={slide.badge} onChange={(e) => edit({ badge: e.target.value })} className={field} />
        )}
        <textarea aria-label="제목" readOnly={locked} value={slide.headline} onChange={(e) => edit({ headline: e.target.value })} className={`${field} font-bold`} />
        {slide.kind !== "cover" && (
          <textarea aria-label="내용" readOnly={locked} value={slide.lines.join("\n")} onChange={(e) => edit({ lines: e.target.value.split("\n") })} className={field} />
        )}
        {slide.kind === "summary" && (
          <textarea aria-label="마지막 한마디" readOnly={locked} value={data.closingCta} onChange={(e) => patch({ closingCta: e.target.value })} className={field} />
        )}
      </div>

      <div className="rounded-2xl border border-stone-200 bg-white p-4">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-bold text-stone-900">올릴 글</p>
          <CopyButton text={caption} />
        </div>
        <textarea aria-label="올릴 글" readOnly={locked} value={data.caption} onChange={(e) => patch({ caption: e.target.value })} className={`${field} mt-2`} />
        <p className="mt-3 text-sm text-violet-700">{data.hashtags.map((h) => `#${h}`).join(" ")}</p>
      </div>
      <TipList tips={data.tips} />
    </div>
  );
}

function BlogImageSlot({ src, status, caption, onRetry }: { src?: string; status?: ImageStatus; caption?: string; onRetry: () => void }) {
  return (
    <figure className="overflow-hidden rounded-xl">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={caption || ""} className="aspect-[16/10] w-full object-cover" />
      ) : status === "pending" ? (
        <div className="flex aspect-[16/10] items-center justify-center bg-emerald-50 text-xs text-emerald-700/70">사진 생성 중…</div>
      ) : (
        <div
          className={`flex aspect-[16/10] flex-col items-center justify-center gap-2 px-4 text-center text-xs ${
            status === "error" ? "bg-rose-50 text-rose-700/80" : "bg-stone-100 text-stone-400"
          }`}
        >
          <p>{status === "error" ? "사진 생성 실패" : "사진 자리"}</p>
          <button
            type="button"
            className="rounded-full bg-white px-3 py-1 text-[length:calc(11px*var(--font-scale,1))] font-semibold text-stone-700 ring-1 ring-stone-200 hover:ring-emerald-300"
            onClick={onRetry}
          >
            {status === "error" ? "다시 생성" : "이 사진만 만들기"}
          </button>
        </div>
      )}
      {caption ? <figcaption className="mt-1.5 text-center text-[length:calc(11px*var(--font-scale,1))] text-stone-500">{caption}</figcaption> : null}
    </figure>
  );
}

const NAVER_BLOG_WRITE = "https://blog.naver.com/GoBlogWrite.naver";

/** 글 전체를 서식과 함께 복사. 사진 자리는 내려받기 파일의 번호로 표시한다 */
function blogHtml(d: Of<"blog">) {
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
  const p = (s: string) => s.split(/\n+/).filter((line) => line.trim()).map((line) => `<p>${esc(line)}</p>`).join("<p><br></p>");
  const gap = "<p><br></p>";
  const photo = (name: string) => `<p>[사진: ${name}]</p>`;
  return [
    p(d.subtitle),
    photo("00_대표사진"),
    p(d.intro),
    ...d.sections.map((s, i) => `<h3>${esc(s.heading)}</h3>${s.showImage ? photo(`${String(i + 1).padStart(2, "0")}_본문`) : ""}${p(s.body)}`),
    ...(d.faq.length ? [`<h3>자주 묻는 질문</h3>${d.faq.map((f) => `<p><b>Q. ${esc(f.q)}</b></p>${p(`A. ${f.a}`)}`).join(gap)}`] : []),
    p(d.closingCta),
    `<p>${esc(d.tags.map((t) => `#${t}`).join(" "))}</p>`,
  ].join(gap);
}

function BlogCopy({ data }: { data: Of<"blog"> }) {
  const [copied, setCopied] = useState<"" | "title" | "body" | "fail">("");
  const copy = (what: "title" | "body") => {
    const ok = what === "title" ? copyRich(data.title) : copyRich(blogHtml(data), true);
    setCopied(ok ? what : "fail");
    return ok;
  };
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <p className="text-sm leading-relaxed text-stone-600">
        네이버는 블로그 자동 올리기를 허용하지 않아요.
        <br />
        복사해서 붙여넣고, 사진은 위 ‘내려받기’ 파일에서 번호대로 넣어 주세요.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button onClick={() => copy("body") && window.open(NAVER_BLOG_WRITE, "_blank", "noopener")}>① 본문 복사하고 글쓰기 열기</Button>
        <Button variant="secondary" onClick={() => copy("title")}>
          ② 제목 복사
        </Button>
        {copied && <span className={`text-sm font-semibold ${copied === "fail" ? "text-rose-600" : "text-emerald-700"}`}>{copied === "fail" ? "복사하지 못했어요. 아래 글을 끌어서 복사해 주세요." : `${copied === "title" ? "제목" : "본문"} 복사됨 ✓`}</span>}
      </div>
    </div>
  );
}

function BlogStudio({ data, media }: { data: Of<"blog">; media: ContentImages }) {
  const { productImage, images, status, onRetry } = media;
  const heroSrc = images[0] || productImage;

  return (
    <div className="space-y-6">
      <BlogCopy data={data} />
      <article className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <header className="bg-linear-to-r from-emerald-800 to-teal-600 px-5 py-6 text-white">
          <p className="text-[length:calc(11px*var(--font-scale,1))] tracking-[0.3em] text-white/60 uppercase">Blog</p>
          <h3 className="mt-1 text-2xl font-black leading-snug">{data.title}</h3>
          <p className="mt-2 text-sm text-white/80">{data.subtitle}</p>
        </header>
        <div className="space-y-5 p-5">
          <BlogImageSlot src={heroSrc} status={status[0]} caption="대표 사진" onRetry={() => onRetry(0)} />
          <p className="rounded-xl bg-stone-50 p-3 text-xs leading-relaxed text-stone-500">
            <span className="font-semibold text-stone-600">메타 설명 · </span>
            {data.metaDescription}
          </p>
          <div className="whitespace-pre-wrap text-sm leading-relaxed text-stone-800">{data.intro}</div>
          {data.sections.map((s, i) => (
            <section key={`${s.heading}-${i}`} className="space-y-3">
              <h4 className="text-lg font-bold text-emerald-900">{s.heading}</h4>
              {s.showImage && <BlogImageSlot src={images[i + 1]} status={status[i + 1]} caption={s.imageCaption || undefined} onRetry={() => onRetry(i + 1)} />}
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-stone-700">{s.body}</div>
            </section>
          ))}
        </div>
      </article>

      {data.faq.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-bold tracking-wide text-stone-500 uppercase">FAQ</p>
          {data.faq.map((f) => (
            <div key={f.q} className="rounded-xl border border-stone-200 bg-stone-50 p-4">
              <p className="text-sm font-semibold text-stone-900">Q. {f.q}</p>
              <p className="mt-1 text-sm leading-relaxed text-stone-600">A. {f.a}</p>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-2xl bg-emerald-950 p-4 text-white">
        <p className="text-xs text-emerald-300/80">CTA</p>
        <p className="mt-1 text-sm font-medium">{data.closingCta}</p>
        <div className="mt-3">
          <Hashtags tags={data.tags} />
        </div>
      </div>
      <TipList tips={data.tips} />
    </div>
  );
}

function CopyCard({ title, badge, text }: { title: string; badge?: string; text: string }) {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          {badge && <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[length:calc(11px*var(--font-scale,1))] font-bold text-teal-800">{badge}</span>}
          <p className={`text-sm font-bold text-stone-900 ${badge ? "mt-1" : ""}`}>{title}</p>
        </div>
        <CopyButton text={text} />
      </div>
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-stone-700">{text}</p>
    </div>
  );
}

function ReviewStudio({ data }: { data: Of<"review"> }) {
  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-sky-50 px-4 py-3 text-sm text-sky-900">{data.toneNote}</p>
      {data.replies.map((r, i) => (
        <CopyCard key={i} title={r.label} text={r.text} />
      ))}
      <TipList tips={data.tips} />
    </div>
  );
}

function ChatStudio({ data }: { data: Of<"chat"> }) {
  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-teal-50 px-4 py-3 text-sm text-teal-900">{data.purposeNote}</p>
      {data.messages.map((m, i) => (
        <CopyCard key={i} badge={m.channel} title={m.title} text={m.body} />
      ))}
      <TipList tips={data.tips} />
    </div>
  );
}

function LiveStudio({ data }: { data: Of<"live"> }) {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-linear-to-r from-red-600 to-pink-500 p-5 text-white">
        <p className="text-[length:calc(11px*var(--font-scale,1))] tracking-[0.3em] text-white/70 uppercase">Live · {data.durationMin}분</p>
        <h3 className="mt-1 text-2xl font-black">{data.title}</h3>
      </div>
      <div className="rounded-2xl border border-rose-100 bg-rose-50/70 p-4">
        <p className="text-xs font-bold text-rose-700 uppercase">오프닝</p>
        <p className="mt-2 whitespace-pre-wrap text-sm text-stone-800">{data.opening}</p>
      </div>
      <div className="space-y-3">
        {data.segments.map((s, i) => (
          <div key={i} className="rounded-2xl border border-stone-200 bg-white p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="py-2 text-xs font-bold text-rose-600">
                {s.time} · {s.goal}
              </p>
              <CopyButton text={s.script} />
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm text-stone-800">{s.script}</p>
            <p className="mt-2 text-xs text-stone-500">화면: {s.onScreen}</p>
          </div>
        ))}
      </div>
      <div className="rounded-2xl bg-stone-900 p-4 text-white">
        <p className="text-xs text-rose-300/80">클로징</p>
        <p className="mt-1 whitespace-pre-wrap text-sm">{data.closing}</p>
      </div>
      <TipList tips={data.tips} />
    </div>
  );
}

function AdsCopyList({ label, items, limit }: { label: string; items: { text: string; chars: number }[]; limit: number }) {
  return (
    <div>
      <p className="mb-2 text-xs font-bold tracking-wide text-stone-500 uppercase">
        {label} · {limit}자 이내
      </p>
      <div className="space-y-2">
        {items.map((item, i) => (
          <div key={i} className="flex items-start justify-between gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3">
            <div>
              <p className="text-sm leading-relaxed text-stone-900">{item.text}</p>
              <p className={`mt-0.5 text-[length:calc(11px*var(--font-scale,1))] ${item.chars > limit ? "font-bold text-rose-600" : "text-stone-400"}`}>
                {item.chars}/{limit}자{item.chars > limit && " · 초과"}
              </p>
            </div>
            <CopyButton text={item.text} />
          </div>
        ))}
      </div>
    </div>
  );
}

function AdsStudio({ data }: { data: Of<"ads"> }) {
  return (
    <div className="space-y-5">
      <p className="rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900">{data.goalNote}</p>
      <AdsPublish headlines={data.headlines.map((h) => h.text)} descriptions={data.descriptions.map((d) => d.text)} />
      <AdsCopyList label="제목" items={data.headlines} limit={15} />
      <AdsCopyList label="설명" items={data.descriptions} limit={45} />
      <TipList tips={data.tips} />
    </div>
  );
}
