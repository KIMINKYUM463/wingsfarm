import { z } from "zod";

export type TagChannel = "smartstore" | "coupang";
export const TAG_LIMIT: Record<TagChannel, number> = { smartstore: 10, coupang: 20 };

export const TagsSchema = z.object({
  item: z.string().describe("상품의 품목 이름 한 단어 (예: 석류, 감귤, 절임배추)"),
  synonyms: z.array(z.string()).describe("손님이 같은 상품을 찾을 때 쓰는 다른 이름만. 없으면 빈 배열 (예: 감귤 → 귤, 밀감)"),
  rawWord: z.boolean().describe("손님이 평소에 '생'을 붙여 부르는 상품인가. 생굴·생새우·생고추냉이는 true, 과일·채소는 거의 모두 false"),
  tags: z.array(z.string()).describe("이 상품에 바로 쓸 수 있는 검색어. 좋은 것부터"),
  checks: z.array(z.string()).describe("판매자가 알려 주지 않은 산지·품종·중량·등급·재배 방법이 들어간 검색어 — 사실일 때만 쓸 후보"),
  tips: z.array(z.string()).describe("판매자가 읽을 짧고 쉬운 활용 팁 2개. tags·checks 같은 항목 이름은 쓰지 않음"),
});
export type TagsAi = z.infer<typeof TagsSchema>;

export const TAG_PROMPT = `당신은 한국 오픈마켓(쿠팡·스마트스토어) 농수산물 검색어 전문가입니다.
손님이 검색창에 실제로 치는 말만 검색태그로 고릅니다.

[가장 중요한 기준]
"이 말을 검색한 손님이 이 상품을 사려는 사람인가?" 아니면 버립니다.
예시 품목은 단호박입니다. 형식만 참고하고, 말은 상품에 맞게 새로 떠올리세요.
- 좋은 예: 미니밤호박, 찜용단호박, 단호박한박스, 이유식단호박
- 나쁜 예: 홈카페재료, 브런치재료 (단호박을 찾는 사람이 아님)
- 나쁜 예: 단호박죽, 단호박라떼 (다른 완제품을 찾는 사람임)

[만드는 법]
0. 품목 이름 자체(예: 단호박)를 첫 번째 태그로 넣습니다.
1. 거의 모든 태그에 품목 이름이나 같은 뜻의 다른 이름을 넣습니다. 품목 이름이 없는 태그는 그 상품을 가리키는 게 분명할 때만 1~2개.
2. 아래를 하나씩 모두 떠올려 고루 섞습니다: 다른 이름·흔한 표기 / 먹는 법·요리 용도 / 사는 단위(한박스, 가정용, 대용량) / 받는 사람·선물 / 제철·계절 / 상위 품목(제철과일 등, 1~2개만).
3. 띄어쓰기 없이 붙여 씁니다. 띄어쓰기나 어순만 바꾼 태그는 하나만.
4. 평범한 손님이 휴대폰으로 장 볼 때 칠 만한 쉬운 말만 씁니다. 판매자·업계 말투나 억지로 이어 붙인 말은 버립니다: 생사과, 사과생과, 사과원물, 통사과, 주스용사과.
   요청한 개수는 꼭 채우고, 많이 검색할 말부터 적습니다. 모자라면 2번 항목을 다시 돌며 쉬운 말을 더 찾습니다.
5. 판매자가 알려 주지 않은 산지·품종·중량·크기·등급·당도·인증·재배 방법은 tags에 넣지 말고 checks에 넣습니다. 거짓 표시가 될 수 있습니다.
6. 효능·건강·미용·질병 표현, 다른 회사 상표, 과장 표현, # 기호 금지. 한국어만.`;

export function tagUserText(input: { product: string; note: string; channel: TagChannel }, related: string[]) {
  return [
    `상품명: ${input.product.trim()}`,
    input.note.trim() && `판매자가 알려 준 정보: ${input.note.trim()}`,
    `채널: ${input.channel === "coupang" ? "쿠팡" : "스마트스토어"}`,
    `tags는 정확히 ${TAG_LIMIT[input.channel] + 10}개(걸러질 것을 감안한 후보), checks는 최대 12개`,
    related.length && `네이버 연관 검색어와 월간 검색수 (이 상품을 사려는 말만 골라 우선 사용):\n${related.join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const flat = (s: string) => s.replace(/[^가-힣a-z0-9]/gi, "").toLowerCase();
/** 식품에 쓰면 안 되는 효능·건강 표현 (표시광고법) */
const HEALTH = /설사|다이어트|면역|항암|암예방|갱년기|호르몬|콜라겐|콜레스테롤|혈압|혈당|당뇨|해독|디톡스|항산화|치료|예방|효능|효과|피부|미용|노화|변비|숙취|영양제|건강식품|건강기능/;
/** 손님이 검색하지 않는 판매자 말투 */
const JARGON = /생과(?!일|자)|원물/;
/** 태그 한 칸 최대 글자 수 */
const MAX = 20;

/** AI가 규칙을 어겨도 상품과 동떨어진 태그가 나가지 않게 코드로 한 번 더 거른다 */
export function pickTags(ai: TagsAi, product: string, channel: TagChannel) {
  const limit = TAG_LIMIT[channel];
  const names = [ai.item, ...ai.synonyms].map(flat).filter(Boolean);
  const hasName = (t: string) => names.some((n) => t.includes(n));
  const title = flat(product);
  // 품목 이름은 상품명에 있어도 늘 첫 태그로 넣는다. 그 밖에 상품명에 그대로 있는 말은 태그 칸을 쓰지 않는다
  const seen = new Set<string>([names[0]].filter(Boolean));
  const base = [...seen];
  const raw = (t: string) => JARGON.test(t) || (!ai.rawWord && names.some((n) => t.includes(`생${n}`)));
  const clean = (list: string[]) =>
    list.map(flat).filter((t) => t.length >= 2 && t.length <= MAX && !title.includes(t) && !HEALTH.test(t) && !raw(t) && !seen.has(t) && !!seen.add(t));

  const all = clean(ai.tags);
  const others = all.filter((t) => !hasName(t)).slice(0, limit / 10);
  const tags = [...base, ...all.filter(hasName).slice(0, limit - others.length - base.length), ...others];
  return { tags, checks: clean(ai.checks).filter(hasName).slice(0, 12) };
}
