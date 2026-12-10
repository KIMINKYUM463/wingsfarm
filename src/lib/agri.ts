import { SEASON_ITEMS } from "./data/season.ts";
import { products as B2B } from "./b2b/products.ts";

/**
 * 쿠팡 상품명이 농수산물(과일·채소·곡물·수산·축산·김치·건어물·농산 가공)인지.
 * 한 쿠팡 계정에 화장품·공산품이 섞여 있어도 쿠팡센터에는 농수산물만 보이게 한다.
 * shortcut: 상품명 낱말로만 판단한다. 틀리는 상품이 많아지면 쿠팡 카테고리 코드(displayCategoryCode)로 바꾼다.
 */
const EXTRA =
  "사과 배 감귤 귤 한라봉 천혜향 레드향 딸기 참외 수박 멜론 복숭아 자두 포도 샤인머스캣 키위 골드키위 블루베리 체리 망고 바나나 무화과 단감 홍시 곶감 대추 밤 " +
  "고구마 감자 양파 마늘 대파 쪽파 배추 절임배추 무 무우 당근 오이 호박 애호박 단호박 가지 토마토 방울토마토 파프리카 피망 고추 브로콜리 양배추 상추 깻잎 시금치 버섯 표고 새송이 느타리 " +
  "옥수수 콩 쌀 현미 찹쌀 잡곡 보리 귀리 들깨 참깨 들기름 참기름 꿀 벌꿀 " +
  "전복 꽃게 대게 킹크랩 새우 대하 흰다리 오징어 문어 낙지 쭈꾸미 주꾸미 갈치 고등어 삼치 조기 굴비 장어 연어 광어 우럭 홍합 바지락 꼬막 굴 멍게 해삼 " +
  "김 미역 다시마 멸치 황태 북어 쥐포 건어물 젓갈 명란 " +
  "한우 한돈 돼지 소고기 삼겹살 목살 닭 닭가슴살 오리 계란 달걀 " +
  "김치 포기김치 깍두기 총각김치 열무 나물 반찬 떡 한과 " +
  "홍게 숫게 방어 가리비 가자미 참가자미 청어 명태 동태 먹태 진미채 백합 해물 메론 황금향 샤인머스켓 부추 봄동 비트 콩물 갈비 육포";
/** 상품명에서 대표 품목 낱말을 고르는 사전 (제철 품목 + 위 목록) */
export const ITEM_WORDS = [...new Set([...SEASON_ITEMS.map((s) => s.name), ...EXTRA.split(" ")])].sort((a, b) => b.length - a.length);
const SEASON_NAMES = new Set(SEASON_ITEMS.map((s) => s.name));

/** "[산지직송] 완도 활전복 1kg" → "전복". 제철 품목명을 먼저, 그다음 긴 낱말부터. 못 찾으면 null */
export function itemOf(name: string): string | null {
  const text = name.replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/[^가-힣\s]/g, " ");
  const words = text.split(/\s+/).filter(Boolean);
  const hit = (w: string) => (w.length === 1 ? words.includes(w) : text.includes(w));
  return ITEM_WORDS.find((w) => SEASON_NAMES.has(w) && hit(w)) ?? ITEM_WORDS.find(hit) ?? null;
}

const VOCAB = new Set(
  [EXTRA, ...SEASON_ITEMS.map((s) => s.name), ...B2B.map((p) => p.name)]
    .join(" ")
    .replace(/[^가-힣\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 1 && !/^(국내산|산지|직송|박스|선물|세트|특|대|중|소|상|하|로얄과|가정용|못난이|햇|생물|냉동|손질)$/.test(w)),
);
// 이런 말이 있으면 농수산물이 아니다 (화장품·생활용품·전자제품 등)
const NOT = /크림|세럼|앰플|토너|로션|클렌저|클렌징|폼|샴푸|린스|바디|마스크팩|선크림|쿠션|립|화장|향수|틴트|에센스|미스트|캡슐|영양제|비타민|유산균|케이스|충전|케이블|이어폰|필름|세제|물티슈|기저귀|의류|양말|가방|신발|장난감|히알루론|콜라겐|레티놀/;

export function isAgriProduct(name: string): boolean {
  if (NOT.test(name)) return false;
  const words = name.replace(/[^가-힣\s]/g, " ").split(/\s+/).filter(Boolean);
  // 낱말 그대로, 또는 '제주감귤'처럼 붙어 있는 경우(두 글자 이상 품목명이 들어 있음)
  return words.some((w) => VOCAB.has(w) || [...VOCAB].some((v) => v.length >= 2 && w.includes(v)));
}
