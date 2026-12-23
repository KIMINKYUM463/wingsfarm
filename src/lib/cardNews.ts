import type { CarouselDraft, CarouselMood, CarouselResult, CarouselSlide } from "./marketingAi";

/** 인스타 세로 카드 크기 (4:5) */
export const CARD_W = 1080;
export const CARD_H = 1350;
const PAD = 64;
const FONT = "PretendardCard";

/** 상품 색에 맞춘 강조색. 밝은 바탕에서도 읽히는 진한 색만 쓴다 */
const ACCENT: Record<CarouselDraft["accentColor"], string> = {
  red: "#B8201F",
  orange: "#BF4A08",
  green: "#2F6B32",
  purple: "#6B2C91",
  pink: "#B4235F",
  brown: "#7A4420",
};

const THEME: Record<CarouselMood, { panel: string; ink: string; sub: string; coverBg: string; coverInk: string; coverAccent: string | null }> = {
  editorial: { panel: "#F8F0E4", ink: "#1E1815", sub: "#4A403A", coverBg: "#15110F", coverInk: "#FFFFFF", coverAccent: "#FFD93B" },
  warm: { panel: "#F1E3CB", ink: "#38281B", sub: "#5D4836", coverBg: "#3A291C", coverInk: "#FFF8EC", coverAccent: "#FFCB7D" },
  bold: { panel: "#FFD93B", ink: "#111111", sub: "#2E2A1C", coverBg: "#0B0B0B", coverInk: "#FFFFFF", coverAccent: "#FFD93B" },
  minimal: { panel: "#FFFFFF", ink: "#1A1A1A", sub: "#555555", coverBg: "#FFFFFF", coverInk: "#1A1A1A", coverAccent: null },
};

/**
 * AI 초안을 카드로 그릴 수 있게 다듬는다.
 * 첫 장 = 표지, 마지막 장 = 정리로 고정하고 장 번호를 다시 매긴다.
 */
export function finalizeCarousel(draft: CarouselDraft, mood: CarouselMood): CarouselResult {
  const last = draft.slides.length - 1;
  const slides = draft.slides.map((s, i): CarouselSlide => {
    const kind = i === 0 ? "cover" : i === last ? "summary" : s.kind === "tip" ? "tip" : "point";
    const headline = s.headline.replace(/\\n/g, "\n").trim();
    return {
      ...s,
      kind,
      number: i + 1,
      headline,
      accent: headline.includes(s.accent.trim()) ? s.accent.trim() : "",
      lines: s.lines.map((l) => l.trim().replace(/^(?:\d+[.)]|[-•·])\s+/, "")).filter(Boolean),
    };
  });
  return { ...draft, slides, mood };
}

/** 동그라미 안 번호. 본문(point) 장만 1부터 센다 */
export const pointNumber = (slides: CarouselSlide[], index: number) => slides.slice(0, index + 1).filter((s) => s.kind === "point").length;

export interface TextLine {
  text: string;
  /** 원문에서 이 줄이 시작하는 위치 */
  start: number;
}

/** 띄어쓰기 단위로 줄을 나눈다. 한 단어가 폭을 넘으면 글자 단위로 자른다 */
export function wrapLines(text: string, maxWidth: number, measure: (s: string) => number): TextLine[] {
  const out: TextLine[] = [];
  let offset = 0;
  for (const para of text.split("\n")) {
    let start = 0;
    while (start < para.length) {
      let end = para.length;
      while (end > start + 1 && measure(para.slice(start, end).trimEnd()) > maxWidth) {
        const space = para.lastIndexOf(" ", end - 1);
        end = space > start ? space : end - 1;
      }
      out.push({ text: para.slice(start, end).trimEnd(), start: offset + start });
      start = end;
      while (para[start] === " ") start++;
    }
    offset += para.length + 1;
  }
  return out;
}

/** 한 줄을 [글자, 강조 여부] 조각으로 나눈다 */
export function accentRuns(line: TextLine, full: string, accent: string): { text: string; on: boolean }[] {
  const at = accent ? full.indexOf(accent) : -1;
  if (at < 0) return [{ text: line.text, on: false }];
  const clamp = (n: number) => Math.min(line.text.length, Math.max(0, n - line.start));
  const a = clamp(at);
  const b = clamp(at + accent.length);
  return [
    { text: line.text.slice(0, a), on: false },
    { text: line.text.slice(a, b), on: true },
    { text: line.text.slice(b), on: false },
  ].filter((r) => r.text);
}

let fontReady: Promise<unknown> | null = null;
function loadFont() {
  fontReady ??= new FontFace(FONT, "url(/fonts/PretendardVariable.woff2)", { weight: "100 900" })
    .load()
    .then((f) => document.fonts.add(f))
    .catch(() => {
      fontReady = null; // 다음에 다시 시도. 이번에는 기본 글꼴로 그린다
    });
  return fontReady;
}

async function loadImage(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

type Ctx = CanvasRenderingContext2D;

function setFont(ctx: Ctx, size: number, weight: number) {
  ctx.font = `${weight} ${size}px ${FONT}, Pretendard, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`;
  ctx.letterSpacing = `${(-size * 0.035).toFixed(1)}px`;
}

interface BlockOptions {
  x: number;
  y: number;
  maxWidth: number;
  maxHeight: number;
  size: number;
  minSize: number;
  weight: number;
  lineHeight: number;
  color: string;
  accent?: string;
  accentColor?: string;
}

/**
 * 칸 안에 들어갈 때까지 글자를 줄여서 그리고, 글이 끝난 y를 돌려준다.
 * 적어 준 줄바꿈이 지켜지는 크기를 먼저 찾고, 안 되면 줄을 더 나눈다.
 */
function drawBlock(ctx: Ctx, text: string, o: BlockOptions) {
  const layout = (size: number) => {
    setFont(ctx, size, o.weight);
    return wrapLines(text, o.maxWidth, (s) => ctx.measureText(s).width);
  };
  const wanted = text.split("\n").filter(Boolean).length;
  const fits = (n: number, size: number) => n * size * o.lineHeight <= o.maxHeight;
  const sizes = Array.from({ length: Math.floor((o.size - o.minSize) / 2) + 1 }, (_, i) => o.size - i * 2);
  const comfortable = sizes.filter((s) => s >= o.size * 0.75);
  const size =
    comfortable.find((s) => layout(s).length <= wanted && fits(wanted, s)) ?? sizes.find((s) => fits(layout(s).length, s)) ?? o.minSize;

  const lines = layout(size);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  lines.forEach((line, i) => {
    let x = o.x;
    for (const run of accentRuns(line, text, o.accent ?? "")) {
      ctx.fillStyle = run.on && o.accentColor ? o.accentColor : o.color;
      ctx.fillText(run.text, x, o.y + (i + 0.5) * size * o.lineHeight);
      x += ctx.measureText(run.text).width;
    }
  });
  return o.y + lines.length * size * o.lineHeight;
}

function drawPhoto(ctx: Ctx, img: HTMLImageElement, y: number, h: number) {
  const scale = Math.max(CARD_W / img.naturalWidth, h / img.naturalHeight);
  const sw = CARD_W / scale;
  const sh = h / scale;
  ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, y, CARD_W, h);
}

/** 둥근 이름표. x는 align 기준점 */
function drawPill(ctx: Ctx, text: string, x: number, y: number, o: { size: number; bg: string; align: "left" | "center" | "right"; radius?: number }) {
  setFont(ctx, o.size, 800);
  const w = ctx.measureText(text).width + o.size * 1.3;
  const h = o.size * 1.75;
  const left = o.align === "left" ? x : o.align === "right" ? x - w : x - w / 2;
  ctx.fillStyle = o.bg;
  ctx.beginPath();
  ctx.roundRect(left, y, w, h, o.radius ?? h / 2);
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, left + w / 2, y + h / 2 + o.size * 0.05);
}

export interface CardPhoto {
  src: string;
  /** AI가 만든 사진이면 구석에 표시한다 */
  ai: boolean;
}

/** 카드 한 장을 canvas에 그린다. 미리보기와 내려받는 파일이 같은 그림이다 */
export async function drawCard(canvas: HTMLCanvasElement, data: CarouselResult, index: number, photo: CardPhoto | null, isStale = () => false) {
  const [img] = await Promise.all([photo ? loadImage(photo.src).catch(() => null) : null, loadFont()]);
  if (isStale()) return;
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext("2d")!;
  const slide = data.slides[index];
  const theme = THEME[data.mood];
  const accent = ACCENT[data.accentColor];
  const width = CARD_W - PAD * 2;

  if (slide.kind === "cover") {
    const photoY = 450;
    ctx.fillStyle = theme.coverBg;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    if (img) {
      drawPhoto(ctx, img, photoY, CARD_H - photoY);
      const fade = ctx.createLinearGradient(0, photoY, 0, photoY + 360);
      fade.addColorStop(0, theme.coverBg);
      fade.addColorStop(0.45, `${theme.coverBg}D0`);
      fade.addColorStop(1, `${theme.coverBg}00`);
      ctx.fillStyle = fade;
      ctx.fillRect(0, photoY - 1, CARD_W, 361);
    }
    const top = slide.badge
      ? drawBlock(ctx, slide.badge, { x: PAD, y: 92, maxWidth: width - 180, maxHeight: 70, size: 46, minSize: 32, weight: 700, lineHeight: 1.3, color: theme.coverInk })
      : 92;
    drawBlock(ctx, slide.headline, {
      x: PAD,
      y: top + 14,
      maxWidth: width,
      maxHeight: 500,
      size: 140,
      minSize: 72,
      weight: 900,
      lineHeight: 1.17,
      color: theme.coverInk,
      accent: slide.accent,
      accentColor: theme.coverAccent ?? accent,
    });
  } else {
    const summary = slide.kind === "summary";
    const photoH = summary ? 680 : 890;
    ctx.fillStyle = theme.panel;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    if (img) drawPhoto(ctx, img, 0, photoH);
    else {
      ctx.fillStyle = `${accent}26`;
      ctx.fillRect(0, 0, CARD_W, photoH);
    }

    if (slide.kind === "point") {
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(PAD + 52, PAD + 52, 52, 0, Math.PI * 2);
      ctx.fill();
      setFont(ctx, 62, 900);
      ctx.fillStyle = "#FFFFFF";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(pointNumber(data.slides, index)), PAD + 51, PAD + 55);
    } else if (slide.kind === "tip" && slide.badge) {
      drawPill(ctx, slide.badge, PAD, PAD, { size: 46, bg: "#35683A", align: "left" });
    }
    if (slide.kind === "point" && slide.photoLabels.left && slide.photoLabels.right) {
      drawPill(ctx, slide.photoLabels.left, CARD_W * 0.27, photoH - 130, { size: 42, bg: accent, align: "center", radius: 12 });
      drawPill(ctx, slide.photoLabels.right, CARD_W * 0.73, photoH - 130, { size: 42, bg: "#4A4541", align: "center", radius: 12 });
    }

    const bodyY = drawBlock(ctx, slide.headline, {
      x: PAD,
      y: photoH + 44,
      maxWidth: width,
      maxHeight: 180,
      size: 92,
      minSize: 52,
      weight: 900,
      lineHeight: 1.2,
      color: theme.ink,
      accent: slide.accent,
      accentColor: accent,
    });

    if (summary) {
      const items = slide.lines.filter((l) => l.trim()).slice(0, 4);
      const step = Math.min(78, (CARD_H - 150 - bodyY - 20) / Math.max(1, items.length));
      items.forEach((item, i) => {
        const y = bodyY + 20 + i * step;
        drawBlock(ctx, String(i + 1), { x: PAD, y, maxWidth: 50, maxHeight: step, size: 48, minSize: 30, weight: 900, lineHeight: 1.3, color: accent });
        drawBlock(ctx, item, { x: PAD + 50, y, maxWidth: width - 50, maxHeight: step, size: 48, minSize: 24, weight: 600, lineHeight: 1.3, color: theme.ink });
      });
      drawBlock(ctx, data.closingCta, { x: PAD, y: CARD_H - 126, maxWidth: width, maxHeight: 66, size: 42, minSize: 26, weight: 800, lineHeight: 1.3, color: accent });
    } else {
      drawBlock(ctx, slide.lines.join("\n"), {
        x: PAD,
        y: bodyY + 22,
        maxWidth: width,
        maxHeight: CARD_H - 48 - bodyY - 22,
        size: 46,
        minSize: 28,
        weight: 500,
        lineHeight: 1.45,
        color: theme.sub,
      });
    }
  }

  if (img && photo?.ai) drawPill(ctx, "AI로 만든 사진", CARD_W - 28, 28, { size: 25, bg: "rgba(0,0,0,0.62)", align: "right", radius: 8 });
}

/** 올릴 수 있는 PNG 파일로 만든다 */
export async function cardBlob(data: CarouselResult, index: number, photo: CardPhoto | null) {
  const canvas = document.createElement("canvas");
  await drawCard(canvas, data, index, photo);
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("카드 이미지를 만들지 못했습니다."))), "image/png"));
}

/** 보관함에 넣을 완성 카드 (용량을 줄인 JPEG) */
export async function cardDataUrl(data: CarouselResult, index: number, photo: CardPhoto | null) {
  const canvas = document.createElement("canvas");
  await drawCard(canvas, data, index, photo);
  return canvas.toDataURL("image/jpeg", 0.9);
}
