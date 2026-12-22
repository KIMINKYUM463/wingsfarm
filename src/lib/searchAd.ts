/** 네이버 파워링크 소재 — 화면과 서버가 같이 쓰는 모양과 검사 */
export interface AdGroup {
  id: string;
  name: string;
  campaign: string;
  /** 광고그룹에 연결된 사이트 주소 */
  site: string;
}

export const AD_LIMIT = { headline: 15, description: 45 };

/** 등록할 수 없는 이유 (없으면 "") */
export function adProblem({ headline, description, url }: { headline: string; description: string; url: string }): string {
  for (const [name, text, max] of [["제목", headline, AD_LIMIT.headline], ["설명", description, AD_LIMIT.description]] as const) {
    const length = [...text.trim()].length;
    if (!length) return `${name}을 넣어 주세요.`;
    if (length > max) return `${name}은 ${max}자까지예요 (지금 ${length}자).`;
    if (/\p{Extended_Pictographic}|\n/u.test(text)) return `${name}에는 이모지·줄바꿈을 넣을 수 없어요.`;
  }
  if (!/^https?:\/\/[^\s/]+\.[^\s]+$/.test(url.trim())) return "누르면 열리는 주소를 https://로 시작하게 넣어 주세요.";
  return "";
}
