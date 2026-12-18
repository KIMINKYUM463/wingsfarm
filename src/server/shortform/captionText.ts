/** 영상 위 글자 나누기 (그림 그리는 쪽과 분리해 테스트할 수 있게 둔다) */

/** 가운데 큰 글자: *별표* 단어를 쓰고, 없으면 앞에서부터 단어째로 8자 안에서 고른다. 단어 중간에서 자르지 않는다. */
export function punchWord(raw: string, max = 8) {
  const marked = raw.match(/\*([^*]+)\*/)?.[1];
  const words = (marked || raw.replace(/\*/g, '')).replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  let out = '';
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if ([...next].length > max) break;
    out = next;
  }
  return out || [...(words[0] ?? '')].slice(0, max).join('');
}

/** 자막 줄 나누기: 한 줄 max자 안에서 단어 단위로 줄을 바꾼다 (자르지 않는다). */
export function wrapCaption(text: string, max = 16) {
  const lines: string[] = [];
  let cur = '';
  for (const w of text.trim().split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && [...next].length > max) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}
