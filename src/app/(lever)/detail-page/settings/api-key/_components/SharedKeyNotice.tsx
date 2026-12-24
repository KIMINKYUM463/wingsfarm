import { ROUTES } from '@/shared/constants/routes';

/** Gemini 키는 숏폼 등과 함께 쓰므로 "내 API 키" 화면에서만 넣는다 (루트 레이아웃이 달라 일반 링크) */
const SharedKeyNotice = ({ ready }: { ready: boolean }) => (
  <div className="flex flex-col gap-6">
    <div className="flex flex-col gap-3">
      <h2 className="h2-bold">{ready ? 'Gemini 키가 들어 있어요' : 'Gemini 키가 필요해요'}</h2>
      <p className="title-1 text-gray-500">
        상세페이지는 Gemini 키로 만들어요. 키는 ‘내 API 키’에서 한 번만 넣으면 숏폼 목소리에도 함께 쓰여요.
      </p>
    </div>
    <div className="flex justify-end gap-2">
      <a href="/keys?for=detail" className={`${ready ? 'btn-secondary' : 'btn-primary'} flex items-center`}>
        <span className="p">{ready ? '내 API 키에서 바꾸기' : 'Gemini 키 넣으러 가기'}</span>
      </a>
      {ready && (
        <a href={ROUTES.PROJECTS} className="btn-primary flex items-center">
          <span className="p">프로젝트로 이동</span>
        </a>
      )}
    </div>
  </div>
);

export default SharedKeyNotice;
