/** 출고 지연 선제 안내 문구 — AI 없이 템플릿으로 즉시 생성 (요금 없음) */

export const DELAY_REASONS = [
  { id: "weather", label: "기상 악화", line: "산지 기상 악화(폭우·폭염 등)로 수확·선별 작업이 늦어져", short: "산지 기상 악화" },
  { id: "harvest", label: "선별 강화", line: "좋은 상품만 보내드리기 위해 수확 후 선별 작업에 시간이 더 걸려", short: "선별 작업 지연" },
  { id: "volume", label: "주문 폭주", line: "예상보다 많은 주문이 몰려 순차 출고를 진행하고 있어", short: "주문 증가로 순차 출고" },
  { id: "courier", label: "택배 물량", line: "택배사 물량 증가(집하 제한)로 출고가 늦어져", short: "택배사 집하 지연" },
  { id: "holiday", label: "명절·연휴", line: "명절 연휴 택배 운영 일정에 따라", short: "연휴 택배 일정" },
  { id: "stock", label: "산지 물량 부족", line: "산지 물량이 일시적으로 부족해 다음 수확분으로 보내드리게 되어", short: "다음 수확분으로 출고" },
] as const;

export const COMPENSATIONS = [
  { id: "none", label: "없음" },
  { id: "coupon", label: "적립금·쿠폰" },
  { id: "extra", label: "덤 증정" },
] as const;

/** 말투 — 같은 내용을 고객층·채널 분위기에 맞게 */
export const DELAY_STYLES = [
  { id: "polite", label: "정중하게", desc: "격식 있는 사과와 안내" },
  { id: "warm", label: "다정하게", desc: "부드러운 말투, 이모지 조금" },
  { id: "friendly", label: "친근하게", desc: "단골 대하듯 편하고 정겹게" },
  { id: "cheerful", label: "밝고 활기차게", desc: "느낌표와 이모지로 생기 있게" },
  { id: "honest", label: "소박하고 진솔하게", desc: "꾸밈없이 담백하게" },
  { id: "expert", label: "꼼꼼하게", desc: "사유·일정을 항목별로 자세히" },
  { id: "brief", label: "간단명료", desc: "핵심만 항목으로" },
] as const;

export type DelayStyle = (typeof DELAY_STYLES)[number]["id"];
export type DelayReason = (typeof DELAY_REASONS)[number]["id"];
export type Compensation = (typeof COMPENSATIONS)[number]["id"];

export interface DelayNoticeInput {
  storeName: string;
  product: string;
  reason: DelayReason;
  /** YYYY-MM-DD */
  newDate: string;
  compensation: Compensation;
  couponAmount: number;
  extraItem: string;
  /** 없으면 정중하게 */
  style?: DelayStyle;
}

export interface DelayNotice {
  channel: "talk" | "sms" | "notice";
  label: string;
  title: string;
  text: string;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** "2026-10-31" → "10월 31일(토)" (로컬 날짜로 해석) */
export function koreanDate(dateKey: string) {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  return `${m}월 ${d}일(${WEEKDAYS[new Date(y, m - 1, d).getDay()]})`;
}

function compensationLine(input: DelayNoticeInput, style: DelayStyle) {
  const coupon = input.compensation === "coupon" && input.couponAmount > 0 ? `${input.couponAmount.toLocaleString("ko-KR")}원 적립금(쿠폰)` : "";
  const extra = input.compensation === "extra" ? input.extraItem.trim() : "";
  if (coupon) return { polite: `기다려 주시는 마음에 보답하고자 ${coupon}을 드립니다.`, warm: `기다려 주신 마음에 보답하고 싶어 ${coupon}을 챙겨 드릴게요.`, friendly: `기다려 주신 게 고마워서 ${coupon} 챙겨 드려요.`, cheerful: `기다려 주신 고마운 마음에 ${coupon}을 선물로 드려요! 🎁`, honest: `기다려 주시는 데 대한 작은 보답으로 ${coupon}을 드립니다.`, expert: `보상: ${coupon} 지급`, brief: `보상: ${coupon} 지급` }[style];
  if (extra) return { polite: `기다려 주셔서 감사한 마음으로 ${extra}을(를) 함께 넣어 드리겠습니다.`, warm: `고마운 마음을 담아 ${extra}도 함께 넣어 드릴게요.`, friendly: `기다려 주셔서 ${extra} 하나 더 넣어 드릴게요.`, cheerful: `기다려 주신 보답으로 ${extra}도 함께 넣어 드려요! 🎁`, honest: `작은 보답으로 ${extra}을(를) 함께 넣어 보내드립니다.`, expert: `보상: ${extra} 함께 발송`, brief: `보상: ${extra} 함께 발송` }[style];
  return "";
}

/** 빈 줄은 하나만, 빈 보상 줄은 지운다 */
const lines = (arr: string[]) => arr.filter((line, i, a) => line !== "" || (i > 0 && a[i - 1] !== "")).join("\n").trim();

export function buildDelayNotices(input: DelayNoticeInput): DelayNotice[] {
  const reason = DELAY_REASONS.find((r) => r.id === input.reason) ?? DELAY_REASONS[0];
  const store = input.storeName.trim() || "판매자";
  const product = input.product.trim() || "주문 상품";
  const when = koreanDate(input.newDate);
  const style = input.style ?? "polite";
  const comp = compensationLine(input, style);
  const dot = comp ? `· ${comp}` : "";

  const talk = lines(
    {
      polite: [
        `안녕하세요, ${store}입니다.`,
        `주문하신 [${product}] 출고 일정을 미리 안내드립니다.`,
        "",
        `${reason.line} ${when}에 출고될 예정입니다.`,
        "기다려 주시는 만큼 신선하고 좋은 상품으로 꼼꼼히 포장해 보내드리겠습니다.",
        comp,
        "",
        "일정이 맞지 않으시면 언제든 말씀해 주세요. 바로 취소·환불 도와드리겠습니다.",
        "불편을 드려 진심으로 죄송합니다. 🙏",
      ],
      warm: [
        `안녕하세요, ${store}예요 😊`,
        `[${product}] 기다리고 계실 텐데, 출고가 조금 늦어져 먼저 말씀드려요.`,
        "",
        `${reason.line} ${when}에 보내드릴 예정이에요.`,
        "늦어진 만큼 더 싱싱하고 좋은 걸로 골라 정성껏 담아 보낼게요.",
        comp,
        "",
        "혹시 일정이 안 맞으시면 편하게 말씀만 주세요. 바로 취소·환불 도와드릴게요.",
        "기다려 주셔서 정말 고맙습니다 💚",
      ],
      friendly: [
        `안녕하세요~ ${store}예요.`,
        `주문해 주신 [${product}], 조금 늦게 보내드리게 돼서 먼저 연락드려요.`,
        "",
        `${reason.line} ${when}에 보내드릴 것 같아요.`,
        "기다려 주시는 만큼 좋은 걸로 잘 골라서 보낼게요!",
        comp,
        "",
        "일정이 안 맞으시면 편하게 말씀 주세요. 바로 취소해 드릴게요.",
        "늦어져서 정말 죄송해요 🙏",
      ],
      cheerful: [
        `안녕하세요! ${store}입니다 😊`,
        `주문해 주신 [${product}] 출고 일정을 미리 알려 드려요!`,
        "",
        `${reason.line} ${when}에 출고될 예정이에요.`,
        "더 싱싱하고 맛있는 상품으로 꼼꼼하게 골라 보내드릴게요! 🍎",
        comp,
        "",
        "일정이 맞지 않으시면 언제든 말씀해 주세요. 바로 취소·환불 도와드려요!",
        "기다려 주셔서 정말 감사합니다! 💚",
      ],
      honest: [
        `안녕하세요, ${store}입니다.`,
        `주문하신 [${product}] 출고가 늦어지게 되어 미리 말씀드립니다.`,
        "",
        `${reason.line} ${when}에 보내드릴 예정입니다.`,
        "서둘러 보내기보다 제대로 된 상품을 골라 보내드리려 합니다.",
        comp,
        "",
        "일정이 맞지 않으시면 말씀해 주세요. 바로 취소해 드리겠습니다.",
        "기다리게 해 드려 죄송합니다.",
      ],
      expert: [
        `안녕하세요, ${store}입니다.`,
        `주문하신 [${product}]의 출고 일정 변경을 안내드립니다.`,
        "",
        `■ 변경 사유: ${reason.short}`,
        `■ 출고 예정일: ${when}`,
        "■ 출고 후: 송장번호를 바로 알려 드립니다",
        comp && `■ ${comp}`,
        "",
        "상품 상태를 한 번 더 확인한 뒤 보내드리겠습니다.",
        "일정이 맞지 않으시면 출고 전까지 취소·환불이 가능하니 말씀해 주세요.",
        "불편을 드려 죄송합니다.",
      ],
      brief: [
        `[${store}] 출고 지연 안내`,
        "",
        `- 상품: ${product}`,
        `- 사유: ${reason.short}`,
        `- 출고 예정: ${when}`,
        comp && `- ${comp}`,
        "",
        "취소를 원하시면 답장 주세요. 불편을 드려 죄송합니다.",
      ],
    }[style],
  );

  const sms = {
    polite: `[${store}] ${product} 출고 안내: ${reason.short}로 ${when} 출고 예정입니다.${comp ? " 작은 보답을 준비했어요." : ""} 취소를 원하시면 회신 주세요. 죄송합니다.`,
    warm: `[${store}] ${product} 기다리게 해 드려 죄송해요. ${reason.short}로 ${when}에 보내드려요.${comp ? " 작은 선물도 준비했어요." : ""} 취소는 답장 주시면 바로 도와드릴게요.`,
    friendly: `[${store}] ${product} 늦어져서 죄송해요! ${reason.short}로 ${when}에 보내드릴게요.${comp ? " 작은 덤도 챙겼어요." : ""} 취소 원하시면 답장 주세요~`,
    cheerful: `[${store}] ${product} 출고 안내! ${reason.short}로 ${when}에 출고돼요.${comp ? " 작은 선물도 준비했어요 🎁" : ""} 취소는 회신 주시면 바로 도와드려요!`,
    honest: `[${store}] ${product}: ${reason.short}로 ${when}에 보내드립니다. 기다리게 해 드려 죄송합니다. 취소는 회신 주세요.`,
    expert: `[${store}] ${product} 출고일 변경 안내: ${reason.short}, ${when} 출고 예정. 출고 전 취소 가능, 회신 주세요.`,
    brief: `[${store}] ${product} ${reason.short}로 ${when} 출고 예정. 취소는 회신 주세요. 죄송합니다.`,
  }[style];

  const noticeTitle = { polite: `[출고 안내] ${product} ${when} 순차 출고`, warm: `[출고 안내] ${product} ${when}부터 보내드려요`, friendly: `[출고 안내] ${product} ${when}부터 보내드릴게요`, cheerful: `[출고 안내] ${product} ${when}부터 출고돼요!`, honest: `[출고 안내] ${product} ${when} 출고`, expert: `[출고 일정 변경] ${product} ${when} 출고`, brief: `[출고 지연] ${product} ${when} 출고` }[style];
  const notice = lines(
    {
      polite: [
        `${reason.line} ${product} 주문 건이 ${when}부터 순차 출고됩니다.`,
        "",
        "· 주문 순서대로 출고되며, 출고 후 송장번호를 알림으로 보내드립니다.",
        "· 일정이 맞지 않으시면 문의(톡톡)로 말씀해 주시면 바로 취소·환불해 드립니다.",
        dot,
        "",
        "기다려 주시는 모든 고객님께 감사드립니다.",
      ],
      warm: [
        `${reason.line} ${product} 주문 건을 ${when}부터 차례로 보내드리게 됐어요.`,
        "",
        "· 주문하신 순서대로 보내드리고, 출고되면 송장번호를 알려 드릴게요.",
        "· 일정이 안 맞으시면 문의(톡톡)로 편하게 말씀해 주세요. 바로 취소·환불해 드릴게요.",
        dot,
        "",
        "기다려 주시는 모든 분께 진심으로 고맙습니다.",
      ],
      friendly: [
        `${reason.line} ${product}는 ${when}부터 차례대로 보내드릴게요.`,
        "",
        "· 주문 순서대로 보내드리고, 출고되면 송장번호 알려 드릴게요.",
        "· 일정이 안 맞으시면 톡톡으로 편하게 말씀 주세요. 바로 취소·환불해 드려요.",
        dot,
        "",
        "기다려 주셔서 늘 고마워요!",
      ],
      cheerful: [
        `${reason.line} ${product} 주문 건이 ${when}부터 순서대로 출고돼요!`,
        "",
        "· 주문 순서대로 출고되고, 출고 후 송장번호를 알림으로 보내드려요.",
        "· 일정이 맞지 않으시면 톡톡으로 말씀해 주세요. 바로 취소·환불해 드려요!",
        dot,
        "",
        "기다려 주시는 모든 고객님, 정말 감사합니다! 😊",
      ],
      honest: [
        `${reason.line} ${product} 주문 건은 ${when}부터 보내드립니다.`,
        "서둘러 보내기보다 제대로 된 상품을 골라 보내드리려 합니다.",
        "",
        "· 주문 순서대로 보내드리고, 출고 후 송장번호를 알려 드립니다.",
        "· 일정이 맞지 않으시면 톡톡으로 말씀해 주세요. 바로 취소·환불해 드립니다.",
        dot,
        "",
        "기다려 주셔서 고맙습니다.",
      ],
      expert: [
        `■ 대상: ${product} 주문 건`,
        `■ 사유: ${reason.short}`,
        `■ 출고: ${when}부터 주문 순서대로`,
        "■ 송장번호: 출고 후 알림으로 안내",
        "■ 취소·환불: 출고 전까지 톡톡으로 요청하시면 바로 처리",
        comp && `■ ${comp}`,
        "",
        "상품 상태를 한 번 더 확인한 뒤 보내드리겠습니다.",
      ],
      brief: [
        `- 사유: ${reason.short}`,
        `- 출고: ${when}부터 주문 순서대로`,
        "- 송장번호: 출고 후 알림으로 안내",
        "- 취소·환불: 문의(톡톡)로 요청",
        comp && `- ${comp}`,
      ],
    }[style],
  );

  return [
    { channel: "talk", label: "톡톡·카카오톡", title: "1:1 메시지", text: talk },
    { channel: "sms", label: "문자", title: `짧은 문자 (${[...sms].length}자)`, text: sms },
    { channel: "notice", label: "스토어 공지", title: noticeTitle, text: `${noticeTitle}\n\n${notice}` },
  ];
}

/** 안내 후 판매자가 할 일 */
export const DELAY_TODOS = [
  "판매 채널 관리자에서 해당 주문을 '발송 지연' 처리하고 예정일을 입력하기 (지연 페널티 완화)",
  "공급처에 확정 출고일 다시 확인받기",
  "출고 당일 송장 등록 후 도착 예정 안내",
  "취소 요청 고객은 미출고 상태에서 즉시 처리",
];
