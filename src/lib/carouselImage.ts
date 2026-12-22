/** 카드뉴스 한 장을 인스타그램 규격(4:5, 1080×1350 JPG)으로 그린다. 화면 미리보기·내려받기·올리기가 모두 이 그림을 쓴다. */
export const CARD = { w: 1080, h: 1350 };

export interface CardInput {
  number: number;
  total: number;
  headline: string;
  body: string;
  /** data URL. 없으면 글만 넣는다 */
  image: string;
}

/** 띄어쓰기로 줄을 나누고, 한 단어가 칸보다 길면 글자에서 나눈다 */
export function wrapText(text: string, max: number, width: (s: string) => number): string[] {
  return text.split("\n").flatMap((paragraph) => {
    const lines: string[] = [];
    let line = "";
    for (const word of paragraph.split(/ +/)) {
      const next = line ? `${line} ${word}` : word;
      if (width(next) <= max) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const ch of word) {
        if (line && width(line + ch) > max) {
          lines.push(line);
          line = "";
        }
        line += ch;
      }
    }
    return [...lines, line];
  });
}

export async function renderCard({ number, total, headline, body, image }: CardInput): Promise<string> {
  const { w, h } = CARD;
  const pad = 84;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const family = getComputedStyle(document.body).fontFamily;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, "#1a1025");
  bg.addColorStop(0.55, "#2f0d68");
  bg.addColorStop(1, "#8b0836");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.textBaseline = "top";
  ctx.fillStyle = "rgba(245, 208, 254, 0.75)";
  ctx.font = `600 30px ${family}`;
  ctx.fillText(`${number} / ${total}`, pad, pad);

  const top = pad + 74;
  const room = h - pad - top;
  const photoMin = image ? 460 : 0;
  const gap = 40;
  // 글이 길면 다 들어갈 때까지 글씨를 줄인다
  let scale = 1;
  let layout;
  for (; ; scale -= 0.05) {
    const hSize = (image ? 72 : 92) * scale;
    const bSize = (image ? 38 : 46) * scale;
    const lines = (font: string, text: string) => {
      ctx.font = font;
      return wrapText(text.trim(), w - pad * 2, (s) => ctx.measureText(s).width);
    };
    const hFont = `800 ${hSize}px ${family}`;
    const bFont = `500 ${bSize}px ${family}`;
    const heads = lines(hFont, headline);
    const bodies = body.trim() ? lines(bFont, body) : [];
    const textHeight = heads.length * hSize * 1.28 + (bodies.length ? gap + bodies.length * bSize * 1.6 : 0);
    layout = { heads, bodies, hFont, bFont, hLine: hSize * 1.28, bLine: bSize * 1.6, textHeight };
    if (textHeight + (image ? photoMin + gap : 0) <= room || scale <= 0.35) break;
  }

  const photoHeight = image ? Math.max(200, room - layout.textHeight - gap) : 0;
  let y = image ? top : top + Math.max(0, (room - layout.textHeight) / 2);
  const write = (rows: string[], font: string, lineHeight: number, color: string) => {
    ctx.font = font;
    ctx.fillStyle = color;
    for (const row of rows) {
      ctx.fillText(row, pad, y);
      y += lineHeight;
    }
  };
  write(layout.heads, layout.hFont, layout.hLine, "#ffffff");
  y += gap;
  if (image) {
    const img = new Image();
    img.src = image;
    await img.decode();
    const [bw, bh] = [w - pad * 2, photoHeight];
    const k = Math.max(bw / img.width, bh / img.height);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pad, y, bw, bh, 36);
    ctx.clip();
    ctx.drawImage(img, (img.width - bw / k) / 2, (img.height - bh / k) / 2, bw / k, bh / k, pad, y, bw, bh);
    ctx.restore();
    y += bh + gap;
  }
  write(layout.bodies, layout.bFont, layout.bLine, "rgba(255, 255, 255, 0.85)");
  return canvas.toDataURL("image/jpeg", 0.92);
}
