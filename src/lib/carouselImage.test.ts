import { it } from "node:test";
import assert from "node:assert/strict";
import { wrapText } from "./carouselImage.ts";

it("카드뉴스 줄 나누기: 띄어쓰기 우선, 긴 단어는 글자에서, 줄바꿈은 그대로", () => {
  const width = (s: string) => [...s].length;
  assert.deepEqual(wrapText("산지 직송 감귤", 5, width), ["산지 직송", "감귤"]);
  assert.deepEqual(wrapText("가나다라마바사", 3, width), ["가나다", "라마바", "사"]);
  assert.deepEqual(wrapText("하나\n\n둘", 5, width), ["하나", "", "둘"]);
});
