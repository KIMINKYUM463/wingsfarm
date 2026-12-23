import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { accentRuns, finalizeCarousel, pointNumber, wrapLines } from "./cardNews.ts";
import type { CarouselDraft } from "./marketingAi.ts";

const slide = (over: Partial<CarouselDraft["slides"][number]>): CarouselDraft["slides"][number] => ({
  number: 9,
  kind: "point",
  badge: "",
  headline: "꼭지부터 봐요",
  accent: "꼭지",
  lines: [],
  photoLabels: { left: "", right: "" },
  imagePrompt: "apple",
  ...over,
});
const draft = (slides: CarouselDraft["slides"]): CarouselDraft => ({
  accentColor: "red",
  photoStyle: "",
  slides,
  closingCta: "",
  caption: "",
  hashtags: [],
  tips: [],
});

describe("카드뉴스 다듬기", () => {
  it("첫 장은 표지, 마지막 장은 정리로 맞추고 번호를 다시 매긴다", () => {
    const r = finalizeCarousel(draft([slide({}), slide({ kind: "summary" }), slide({ kind: "tip" }), slide({}), slide({})]), "warm");
    assert.deepEqual(r.slides.map((s) => s.kind), ["cover", "point", "tip", "point", "summary"]);
    assert.deepEqual(r.slides.map((s) => s.number), [1, 2, 3, 4, 5]);
    assert.equal(pointNumber(r.slides, 3), 2);
    assert.equal(r.mood, "warm");
  });

  it("제목에 없는 강조어는 버리고, 글자로 적힌 줄바꿈과 목록 번호를 정리한다", () => {
    const r = finalizeCarousel(draft([slide({ headline: "사과,\\n고르셨죠?", accent: "배" }), slide({ lines: ["1. 꼭지 확인", " ", "3kg 상자"] })]), "bold");
    assert.equal(r.slides[0].headline, "사과,\n고르셨죠?");
    assert.equal(r.slides[0].accent, "");
    assert.deepEqual(r.slides[1].lines, ["꼭지 확인", "3kg 상자"]);
  });
});

describe("카드 글자 배치", () => {
  const measure = (s: string) => s.length;

  it("띄어쓰기에서 줄을 나누고 긴 단어는 자른다", () => {
    assert.deepEqual(wrapLines("빨간 것만 고르기", 6, measure).map((l) => l.text), ["빨간 것만", "고르기"]);
    assert.deepEqual(wrapLines("가나다라마", 2, measure).map((l) => l.text), ["가나", "다라", "마"]);
    assert.deepEqual(wrapLines("가\n나", 9, measure), [{ text: "가", start: 0 }, { text: "나", start: 2 }]);
  });

  it("강조어가 두 줄에 걸쳐도 양쪽 다 칠한다", () => {
    const text = "꼭 빨간 것만 봐요";
    const runs = wrapLines(text, 4, measure).map((l) => accentRuns(l, text, "빨간 것만"));
    assert.deepEqual(runs.flat().filter((r) => r.on).map((r) => r.text), ["빨간", "것만"]);
  });
});
