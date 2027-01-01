/** 템플릿 자리표시([키워드 1])·초안의 (입력 필요) — 남으면 손님에게 그대로 보인다 */
const MARK = /\[[^\]\n]{1,40}\]|\(입력 ?필요\)/;
/** 작성 안내(~을 적어 주세요) */
const GUIDE = /(?:적어|옮겨) 주세요/;
/** 손님에게 하는 부탁("받으실 주소는 동·호수까지 정확히 적어 주세요")은 채울 문구가 아니다 */
const CUSTOMER_ASK = /주소|동·?호수|연락처|전화번호|성함|배송 ?메모|요청 ?사항|주문 ?(?:시|하실 때)/;

export const hasPlaceholder = (text: string) => MARK.test(text) || (GUIDE.test(text) && !CUSTOMER_ASK.test(text));
