/** 쓰레드 글자 수 한도 (Meta 문서: 글 하나 500자, 이모지는 UTF-8 바이트 수로 센다) */
export const THREADS_MAX = 500;

export function threadsLength(text: string): number {
  let n = 0;
  for (const { segment } of new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(text)) {
    n += /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(segment) ? new TextEncoder().encode(segment).length : [...segment].length;
  }
  return n;
}

/** 주제 태그: 글 하나에 하나만, 1~50자, 마침표·&·공백 불가. 못 쓰면 빈 글자 */
export const threadsTopic = (tag: string) => [...tag.replace(/[.&#\s]/g, "")].slice(0, 50).join("");
