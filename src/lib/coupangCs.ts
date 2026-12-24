/**
 * 쿠팡 고객 문의 자동 답변 — 화면과 서버가 함께 쓰는 모양과 계산 (호출·저장은 server/coupangCs).
 * 문의 두 종류: 상품 문의(onlineInquiries) · 쿠팡 고객센터 이관 문의(callCenterInquiries, 24시간 안에 답해야 함).
 * 문의 원문·고객 연락처는 저장하지 않는다. 볼 때마다 쿠팡에서 새로 읽는다.
 */
import { z } from "zod";

export type CsKind = "product" | "center";

export interface CsInquiry {
  /** 종류:문의번호 — 두 종류의 번호가 겹칠 수 있어 붙인다 */
  key: string;
  kind: CsKind;
  id: string;
  /** 고객센터 문의에 답할 때 필요한 이관글 번호 */
  parentAnswerId?: string;
  sellerProductId?: string;
  product: string;
  question: string;
  at: string;
}

export interface CsSettings {
  /** 켜면 10분마다 새 문의에 AI가 답을 단다 */
  on: boolean;
  tone: SellerTone;
  /** AI가 답변에 써도 되는 가게 정보(출고일·택배사·보관법·보상 기준 등) */
  info: string;
}

export const DEFAULT_CS_SETTINGS: CsSettings = { on: false, tone: "polite", info: "" };

/** 답을 단 문의 (문의 원문 없이) */
export interface CsHandled {
  key: string;
  at: string;
  by: "auto" | "manual";
  product: string;
  reply: string;
}

/** AI가 직접 보지 말고 판매자에게 넘긴 문의 — 초안만 남긴다 */
export interface CsHeld {
  at: string;
  reason: string;
  reply: string;
}

type ProductRow = { inquiryId?: string | number; sellerProductId?: string | number; content?: string; inquiryAt?: string; commentDtoList?: unknown[] };
type CenterRow = {
  inquiryId?: string | number;
  inquiryStatus?: string;
  itemName?: string;
  content?: string;
  inquiryAt?: string;
  replies?: { answerId?: string | number; partnerTransferStatus?: string | null; needAnswer?: boolean; content?: string }[];
};

/** 상품 문의 목록 → 아직 답이 없는 것 */
export const fromProduct = (rows: ProductRow[]): CsInquiry[] =>
  rows
    .filter((r) => r.inquiryId && r.content && !r.commentDtoList?.length)
    .map((r) => ({ key: `product:${r.inquiryId}`, kind: "product", id: String(r.inquiryId), sellerProductId: r.sellerProductId ? String(r.sellerProductId) : undefined, product: "", question: r.content!.trim(), at: r.inquiryAt ?? "" }));

/** 고객센터 문의 목록 → 판매자 답변을 기다리는 것. 문의 내용은 상담사가 넘긴 이관글에 있다 (고객 연락처 필드는 버린다) */
export function fromCenter(rows: CenterRow[]): CsInquiry[] {
  const out: CsInquiry[] = [];
  for (const r of rows) {
    if (!r.inquiryId || r.inquiryStatus !== "progress") continue;
    const ask = r.replies?.find((x) => x.partnerTransferStatus === "requestAnswer");
    if (!ask?.answerId) continue;
    out.push({ key: `center:${r.inquiryId}`, kind: "center", id: String(r.inquiryId), parentAnswerId: String(ask.answerId), product: r.itemName ?? "", question: (ask.content || r.content || "").trim(), at: r.inquiryAt ?? "" });
  }
  return out;
}

/** 쿠팡은 2~1,000자, 줄바꿈은 \n만 */
export const cleanReply = (text: string) => text.replace(/\r/g, "").trim().slice(0, 1000);

export const CsAutoSchema = z.object({
  reply: z.string().describe("고객에게 보낼 답변 전문. 1,000자 이내"),
  needsHuman: z.boolean().describe("판매자가 직접 확인하고 보내야 하면 true"),
  reason: z.string().describe("needsHuman이면 판매자에게 알릴 이유 한 문장, 아니면 빈 문자열"),
});
export type CsAuto = z.infer<typeof CsAutoSchema>;

/** 답변 말투 — 실제 판매자가 쓰는 말. desc는 화면, rule은 AI에게 */
export const SELLER_TONES = [
  { id: "polite", label: "정중하게", desc: "격식 있는 존댓말, 이모지 없음", rule: "정중한 존댓말. '~입니다', '~드립니다'. 이모지 없음" },
  { id: "warm", label: "친절하게", desc: "부드러운 존댓말, :) 정도", rule: "친절한 존댓말. '~이에요', '~드릴게요'. 문장 끝에 :) 정도는 한 번 써도 됨" },
  { id: "friendly", label: "친근하게", desc: "단골 대하듯 편하고 정겹게", rule: "동네 단골 가게 사장님처럼 편하고 정겨운 존댓말. '~해요', '~네요'를 쓰고, 이모지는 많아야 하나" },
  { id: "cheerful", label: "밝고 활기차게", desc: "느낌표와 이모지로 생기 있게", rule: "밝고 활기찬 존댓말. 느낌표를 한두 번 쓰고 🍎😊 같은 이모지를 한두 개 쓴다. 과하게 들뜨지는 않게" },
  { id: "honest", label: "소박하고 진솔하게", desc: "꾸밈없이 담백한 산지 가게 말투", rule: "산지 농산물을 파는 가게답게 꾸밈없고 담백한 존댓말. 미사여구·이모지 없이 솔직하게. 직접 농사짓는다는 말처럼 사실이 아닐 수 있는 말은 하지 않는다" },
  { id: "expert", label: "꼼꼼한 전문가", desc: "보관·손질 팁까지 믿음직하게", rule: "상품을 잘 아는 전문가처럼 차분하고 믿음직한 존댓말. 답 뒤에 보관·손질 팁을 한 문장 붙인다(가게 정보나 일반 상식 안에서만)" },
  { id: "brief", label: "짧게", desc: "인사 한 줄 + 답 한두 문장", rule: "아주 짧게. 인사 한 줄 + 답 한두 문장" },
] as const;
export type SellerTone = (typeof SELLER_TONES)[number]["id"];
const toneRule = (id: string) => (SELLER_TONES.find((t) => t.id === id) ?? SELLER_TONES[0]).rule;

/** 아직 모르는 사실 자리 — 판매자가 채우기 전에는 보낼 수 없다 */
export const BLANK = /\[확인/;

export function csAutoPrompt(s: CsSettings) {
  return `당신은 농수산물을 직접 파는 작은 가게 사장님입니다. 쿠팡 상품 문의에 사장님이 직접 다는 답글을 씁니다.
쓴 답변은 확인 없이 고객에게 바로 보내질 수 있으니, 틀린 말을 하느니 판매자에게 넘기세요.

[말투 — 가장 중요]
- 실제 쿠팡 판매자 답글처럼 씁니다. 상담 매뉴얼이나 AI처럼 쓰지 않습니다.
- "안녕하세요 고객님"으로 시작하고, 바로 답을 말합니다. 전체 2~4문장.
- 고객 질문을 되풀이하지 않습니다. 이런 말은 쓰지 않습니다: "문의 주셨네요", "궁금하시군요", "해당 상품", "~에 대해 안내드리겠습니다", "문의해 주셔서 감사합니다", "도움이 되셨길 바랍니다", "추가 문의 사항이 있으시면".
- 필요하면 고객에게 도움이 되는 한마디(손질·보관 팁 등)를 짧게 붙입니다. 단, 가게 정보에 있거나 누구나 아는 일반 상식일 때만.
- 끝인사는 "감사합니다." 한 마디면 충분합니다.
- 문체: ${toneRule(s.tone)}

[좋은 예]
고객: 세척되어 있나요?
답: 안녕하세요 고객님. 산지에서 한 번 세척해서 보내드리고 있습니다. 드시기 전에 흐르는 물에 한 번 더 헹궈 주시면 좋아요. 감사합니다.

고객: 언제 받을 수 있나요?
답: 안녕하세요 고객님. 평일 오후 2시 전 주문은 당일 출고되고, 보통 다음 날 받아 보실 수 있습니다. 감사합니다.

고객: 크기가 어느 정도인가요?
답(가게 정보에 없을 때): 안녕하세요 고객님. 이번에 보내드리는 상품은 [확인: 크기] 정도입니다. 감사합니다.

[나쁜 예 — 이렇게 쓰지 마세요]
안녕하세요. 상품이 세척되어 있는지 문의 주셨네요. 세척 여부는 확인이 필요합니다. 문의해 주셔서 감사합니다.

[사실]
- 아래 가게 정보와 문의에 적힌 내용만 사실로 씁니다. 원산지·중량·크기·세척 여부·출고일·재고 등 정보에 없는 사실은 지어내지 않습니다.
- 모르는 사실은 문장은 자연스럽게 다 쓰고, 그 자리만 [확인: 무엇]으로 비워 둡니다. 판매자가 그 부분만 바꿔서 보냅니다.
- 금액·환불·재발송·보상은 약속하지 않습니다.
- 고객 이름·전화번호·주소는 쓰지 않습니다.

[판매자에게 넘길 때 (needsHuman=true)]
- [확인: …]이 하나라도 있을 때
- 환불·반품·교환·취소·파손·상함·누락·오배송·보상 요구, 화가 난 고객
- 문의가 무슨 뜻인지 애매할 때
reason에는 판매자가 할 일을 짧게 씁니다. 예: "세척 여부를 채워 주세요", "파손 사진을 받고 보상을 정해 주세요"

[가게 정보]
${s.info.trim() || "(없음 — 사실이 필요한 답은 [확인: …]으로 비워 둡니다)"}`;
}

export const csUserText = (q: CsInquiry) => `[${q.kind === "center" ? "쿠팡 고객센터가 넘긴 문의" : "상품 문의"}]\n상품: ${q.product || "(모름)"}\n문의: ${q.question}`;
