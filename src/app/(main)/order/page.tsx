import { Card, PageHeader } from "@/components/ui";
import { TURNUP_URL } from "@/lib/turnup";

/**
 * 윙스팜 B2B — 수강생 주문·예치금은 턴업팜 파트너 포털(서버 DB)에서 받는다.
 * 포털은 X-Frame-Options: DENY 라 이 화면 안에 띄울 수 없어 새 탭으로 연다.
 */
export default function OrderPage() {
  return (
    <>
      <PageHeader title="윙스팜 B2B" description="샘플·상품 주문과 예치금 충전은 윙스팜 B2B 사이트에서 해요. 주문은 운영자에게 바로 보여요." />
      <Card>
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-stone-700">
          <li>아래 버튼으로 윙스팜 B2B를 새 탭에서 열어요.</li>
          <li>운영자에게 받은 <b>B2B 아이디·비밀번호</b>로 로그인해요. 아직 없으면 운영자에게 요청해 주세요.</li>
          <li>
            <b>예치금 안내</b>에 나오는 계좌로 입금하고 <b>충전 요청</b>을 남기면, 운영자가 입금을 확인한 뒤 예치금이 올라가요.
          </li>
          <li>상품을 골라 주문하면 운영자 화면에 바로 떠요.</li>
        </ol>
        <a
          href={TURNUP_URL}
          target="_blank"
          rel="noopener"
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          🤝 윙스팜 B2B 열기 ↗
        </a>
        <p className="mt-3 text-xs text-stone-500">같은 아이디·비밀번호를 ‘내 API 키 → 턴업팜 파트너’에 넣으면 쿠팡 주문이 자동으로 발주돼요.</p>
      </Card>
    </>
  );
}
