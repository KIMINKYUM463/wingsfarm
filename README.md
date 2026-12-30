# 윙스팜AI

농수산물 위탁판매 셀러를 위한 AI 운영툴. 기획 배경·벤치마크·로드맵은 [`docs/기획서.md`](docs/기획서.md) 참고 (v1.4).

## 실행

**가장 쉬운 방법 (윈도우)**: [Node.js](https://nodejs.org/ko/download) LTS 설치 → 깃허브에서 받은 폴더의 **`윙스팜 실행.bat`** 더블클릭.
처음엔 필요한 부품을 설치하느라 몇 분 걸리고, 다 되면 브라우저가 자동으로 열려요. 다음부터는 더블클릭만 하면 최신 버전으로 업데이트한 뒤 켜져요(git으로 받은 경우). 검은 창을 닫으면 윙스팜이 꺼져요.

직접 명령어로 실행하려면: Node.js 24 이상 설치 → 아래 순서대로.

```bash
git clone https://github.com/KIMINKYUM463/wingsfarm.git
cd wingsfarm
npm ci             # package-lock.json 그대로 설치 (npm install 도 됨)
cp .env.example .env.local   # 키는 나중에 내 API 키 화면에서 넣어도 됨
npm run dev        # http://localhost:3000
npm test           # 마진 계산·출고 지연 문구 단위 테스트 (Node 24 내장 러너)
npm run typecheck  # 타입 검사
npm run lint
```

`.env.example`을 `.env.local`로 복사하고 키를 넣은 뒤 서버를 재시작하세요. 연결 여부는 **내 API 키** 카드에서 확인할 수 있습니다.
- `OPENAI_API_KEY`: CS·키워드 AI·상품명·마케팅·썸네일·검색태그 (선택: `OPENAI_MODEL`, 이미지용 `OPENAI_IMAGE_MODEL`)
- 상세페이지 제작은 **Gemini API 키**를 씁니다. 화면의 프로필 메뉴 → API 키 설정에서 등록(권장)하거나 `GEMINI_API_KEY`에 넣으세요. (선택: `GEMINI_TEXT_MODEL`, `GEMINI_IMAGE_MODEL`, 저장 폴더 `LEVER_DATA_DIR`)
- `NAVER_CLIENT_ID` / `NAVER_CLIENT_SECRET`: 대시보드 트렌드, 키워드 분석의 추이·고객층 (데이터랩 쇼핑인사이트, 2027-06-30까지 개발자센터 키 사용 가능 → 이후 NAVER API HUB 키로 교체)
- `NAVER_AD_API_KEY` / `NAVER_AD_SECRET_KEY` / `NAVER_AD_CUSTOMER_ID`: 키워드 분석의 월간 검색수·연관 키워드 (네이버 검색광고 API)
- `COUPANG_VENDOR_ID` / `COUPANG_ACCESS_KEY` / `COUPANG_SECRET_KEY`: 발주 자동화의 쿠팡 주문 모으기·송장 자동 입력, 마켓 상품 등록 (쿠팡 윙 Open API — 키 발급 때 **이 PC의 공인 IP**를 등록)
- `COUPANG_WING_USER_ID`: 쿠팡 상품 등록에 필요한 윙 로그인 아이디(비밀번호 아님)
- `TURNUP_LOGIN` / `TURNUP_PASSWORD`: 발주 자동화의 턴업팜 자동 발주. 각자의 [턴업팜 파트너 포털](https://wingsfarm-b2b.vercel.app) 아이디·비밀번호
- `NAVER_COMMERCE_CLIENT_ID` / `NAVER_COMMERCE_CLIENT_SECRET`: 스마트스토어 상품 등록 (커머스API, 호출 IP에 이 PC IP 등록)
- 숏폼 완성 영상 업로드(숏폼 Studio → 업로드): 유튜브 `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET`, 인스타 릴스 `INSTAGRAM_ACCESS_TOKEN`, 틱톡 `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET` — 발급 방법은 `.env.example` 주석. 연결한 계정 토큰과 예약 목록은 `.data/social.json`(git 제외)에 저장되고, 예약 업로드는 이 PC에서 윙스팜이 켜져 있을 때 올라갑니다
- 숏폼 스튜디오의 파이썬 기능(레퍼런스 분석 등)은 `shortform/설치방법.md` 참고 (Python 3.12·ffmpeg)

> API 키(`.env.local`), 만든 결과(`.data/`, 보관함), 상품 사진·영상은 깃허브에 올라가지 않습니다. 각자 PC에서 키를 넣고 쓰면 됩니다.

### 배포할 때 (인터넷에 올리는 경우)
- `APP_PASSWORD`를 설정하면 사이트 전체가 잠기고 비밀번호만 입력하는 로그인 화면(`/login`)이 뜹니다(`src/proxy.ts`). 비워 두면 잠금 없음.
- AI 라우트는 IP별 호출 한도가 있습니다(기본 텍스트 10분 60회, 이미지 1시간 40회 · `AI_TEXT_LIMIT`, `AI_IMAGE_LIMIT`로 조정). 서버 메모리 기준이라 서버 1대 운영을 가정합니다.
- **Vercel**은 서버에 파일을 저장할 수 없으므로 상세페이지에 `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`가 필수입니다(비공개 버킷 `detail-page` 자동 생성). 내 PC 데이터는 `.env.local`에 같은 키를 넣고 `npm run migrate:supabase`로 옮깁니다. 상세페이지 Gemini 키는 Vercel 환경변수 `GEMINI_API_KEY`로 넣습니다. 맨 위 움직이는 컷은 PC에 ffmpeg가 없으면 npm 패키지 `ffmpeg-static`의 ffmpeg를 씁니다(Vercel 포함). 무료 영상은 `PEXELS_API_KEY` / `PIXABAY_API_KEY`도 Vercel에 넣어야 합니다(최대 3개를 골라 Gemini가 장면·자막을 골라 모션그래픽 컷 편집, 키가 없으면 기본 편집. 자막 글꼴은 `assets/fonts/Pretendard-Bold.otf`).
- **Vercel에서 자동 발주·송장**
  1. 요금제는 **Pro**여야 합니다. `vercel.json`의 예약(10분마다)은 Hobby에서 배포가 실패합니다. AI 기능만 Hobby로 올리려면 `vercel.json`의 `crons`를 지우세요.
  2. 환경변수: `SUPABASE_URL` · `SUPABASE_SERVICE_ROLE_KEY`(진행 기록 저장), `CRON_SECRET`(예약 실행, 긴 임의 글자), `APP_PASSWORD`(없으면 쿠팡 주문·마켓 등록 API가 막힘), `COUPANG_*`
  3. 프로젝트 Settings → Networking에서 **Static IPs**(유료)를 서울(`icn1`)로 켜고, 거기 나온 IP를 **모두** 쿠팡 윙 API 키(스마트스토어는 커머스API)에 등록합니다.
  4. 예약은 정한 시각이 지나고 10분 안에 돕니다. PC와 Vercel의 진행 기록은 따로 저장되므로 예약은 **한쪽에서만** 켜세요.

### 회원 웹사이트로 운영하기 (여러 사람이 가입해서 각자 키로 사용)
**Vercel에서는 수강생이 각자 이메일로 가입합니다.** `SUPABASE_URL`·`SUPABASE_SERVICE_ROLE_KEY`·`APP_PASSWORD`가 있으면 저절로 켜집니다(`MEMBERS=0`이면 끔). 접속하면 **먼저 사이트 비밀번호(`APP_PASSWORD`)**를 넣고, 그다음 나오는 **이메일 로그인·회원가입** 창에서 각자 계정으로 들어와 내 API 키에 자기 키를 넣어 씁니다(가입 코드를 따로 받으려면 `SIGNUP_CODE`). 관리자는 가입한 뒤 설정 화면의 관리자 켜기에서 관리자 비밀번호(`ADMIN_PASSWORD`, 없으면 `src/server/member/session.ts`의 `ADMIN_HASH`)를 넣으면 회사(서버) 키와 예전에 함께 쓰던 자료를 씁니다. 키 암호화에는 `APP_SECRET`이 없으면 `SUPABASE_SERVICE_ROLE_KEY`를 쓰므로 이 키를 바꾸면 각자 키를 다시 넣어야 합니다. 예전처럼 가입 없이 사이트 비밀번호로만 들어오게 하려면 `MEMBERS=password`. 그 방식으로 브라우저에 저장해 둔 키는 그 브라우저에서 가입할 때 새 계정으로 옮겨집니다. 아래는 내 서버에서 `MEMBERS=1`로 직접 켜는 방법입니다.

1. 서버 환경변수에 `MEMBERS=1`과 `APP_SECRET`(32자 이상 임의 문자열)을 넣습니다. `APP_SECRET`은 키 암호화에 쓰므로 **바꾸지 말고 따로 보관**하세요. 바꾸면 회원이 저장한 키를 풀 수 없습니다.
2. **https 주소**로 여세요. http로는 (localhost 빼고) 로그인되지 않습니다.
3. 회원은 `/login`에서 이메일로 가입하고, 내 API 키에 자기 키를 넣습니다. 서버의 `OPENAI_API_KEY`·`COUPANG_*` 같은 키는 회원에게 쓰이지 않습니다.
4. 회원이 쿠팡·스마트스토어 키에 등록할 IP는 **서버의 공인 IP**입니다. `SERVER_IP`에 넣으면 설정 화면에 표시됩니다.
5. 선택: `SIGNUP_CODE`를 넣으면 코드를 아는 사람만 가입할 수 있습니다.

- 나뉘는 것: API 키, 상세페이지, 주문 기록·예약, 숏폼, SNS 연결, 브라우저 저장 자료. 회원 자료는 `members/<회원>` 폴더, 명부는 `accounts/`에 있습니다(`.data` 또는 Supabase 버킷). 백업은 이 폴더와 `APP_SECRET`을 함께 하세요.
- 운영자 명령: `npm run member -- list`, `npm run member -- reset 이메일`(임시 비밀번호), `npm run member -- delete 이메일`. 메일 발송 기능은 없어서 비밀번호를 잊은 회원은 운영자가 바꿔 줍니다.
- 이 PC에서 혼자 쓰던 자료는 회원 계정으로 옮겨지지 않습니다. `MEMBERS`를 비우면 원래대로 보입니다.
- 관리자: `ADMIN_PASSWORD`를 넣으면 그 비밀번호를 아는 계정이 관리자 모드를 켤 수 있고, 직접 넣지 않은 키를 모두 서버(회사) 키로 씁니다. 10자보다 짧으면 처음 켠 계정 하나만 됩니다. 하루 5번 틀리면 잠기고, 비밀번호를 바꾸면 켜 둔 계정이 모두 풀립니다.
- 공용 키: 모두가 같은 자료를 보는 KAMIS·공공데이터포털은 서버 키를 회원 모두가 같이 씁니다. 나머지는 각자 넣습니다(`src/lib/envFile.ts`의 `SHARED_GROUPS`).
- Vercel에 배포했는데 회원 방식이 꺼져 있으면 공용 키만 쓰이고, 나머지 서버 키는 아무도 쓰지 못합니다. 내 PC에서 혼자 쓸 때는 그대로 쓰입니다.
- 새 API 라우트는 `withMember(...)`로 감싸고, 회원 키는 `env('이름')`으로 읽으세요(`src/server/member`).

## 기능

| 메뉴 | 설명 |
|---|---|
| 대시보드 | **오늘의 운영**(역마진 경보·오늘 할 일·작업 중인 상품), 네이버 검색 트렌드 급상승·인기 품목, 작년 기준 소싱 추천 |
| 보관함 | AI 결과(마케팅·썸네일·상세페이지·태그·상품명)를 IndexedDB에 자동 저장 · 검색·복사·이미지 일괄 다운로드 |
| 키워드 분석 | 월간 검색수·클릭률·광고 경쟁, 연관/황금 키워드, 상품명 조합, 성별·연령·기기, 검색 시즌, AI 분석 |
| 제철 캘린더 | 월별 제철표, 시즌 오픈 D-Day |
| 상품명 제조기 | 메인 키워드 + 연관/프리셋 수식어 조합, AI 상품명 5개 추천 → "작업 상품으로" 지정 |
| 검색 태그 | 스마트스토어 10개 / 쿠팡 20개 검색태그 AI 생성·복사 |
| 썸네일 제조기 | 상품 사진 → 메인/서브 구성·이미지 생성, 글씨·배너 편집 |
| 윙스팜AI 상세페이지 | [레버페이지](https://github.com/KIMINKYUM463/leverpage) 화면·편집기(Konva) 그대로: AI로 초안 만들기(카테고리 매칭 → 키워드/이미지 방식 → 템플릿 문구 주입) → 요소 단위 편집기(텍스트·이미지·도형·AI 문구/이미지·되돌리기) → 이미지 다운로드. **Figma 템플릿 불러오기**(템플릿 관리 화면). 후커블식 추가 기능: 입력 폼 → 기획 초안(섹션 카드·사실 확인) → 생성, 색상 탭, AI 채팅 수정, 버전 기록, 판매처별 다운로드(JPG·PNG·WEBP·HTML), 편집 투어, 즐겨찾기·휴지통·사본·재사용 (`docs/기획서.md` 11장). 디자인 스타일 4종(모던·내추럴·프리미엄·발랄) 고유 템플릿 57개 — 기획 초안의 **디자인** 버튼·에디터 템플릿 탭 (12장) |
| 윙스팜AI 마케팅 | 숏폼·쓰레드·카드뉴스·블로그·상세·리뷰·톡톡·라이브·검색광고 (사진은 확인 후 생성) |
| 발주 자동화 | **자동 발주·송장**: 쿠팡 주문 모으기(예약 스위치·지금 모으기) → 턴업팜에 자동 발주(처음 한 번만 쿠팡 상품과 턴업팜 상품을 연결, 다른 곳에서 소싱하는 상품은 "직접 소싱"으로 빼기) → 턴업팜에서 예치금 입금·결제 → 턴업팜 운송장을 쿠팡에 자동 입력. **개별 작업**: 발주서 엑셀 만들기 · 송장 파일 바꾸기(스마트스토어 발송처리 양식 등) |
| 마켓 상품 등록 | 쿠팡·스마트스토어 선택 → 마켓별 필수 항목 표시 → 한 번에 등록. 상세페이지 편집기 위쪽 **바로 마켓 등록**을 누르면 이미지·대표 이미지·상품명·검색어·카테고리가 자동으로 채워져요 |
| 가격 마진 계산기 | **전체 상품 역마진 점검표**(공급가 즉시 수정·이력·공급가 변동 시뮬레이션·권장가 적용), 단일 상품 실마진, 중량 옵션 권장가 |
| CS 도우미 | AI 답변(문의 캡처·글 → 유형·감정·증빙·할 일) + **출고 지연 선제 안내** 문구(톡톡·문자·공지) |
| 운영 체크리스트 | 매일·매주·매월 SOP (출고·CS·시세·제철·정산) |
| 내 API 키 | 서비스마다 한 번만 넣는 키 목록 — 기능별로 필요한 키 보기, 넣기·수정·지우기·연결 확인, 메모장 파일로 저장·불러오기(회원 방식) |
| 설정 | 수수료, 기본 비용, 공급처, 상품(채널별 판매가), JSON 백업/복원 |

"작업 중인 상품"은 상품명·태그·썸네일·마케팅·출고 지연 안내 화면이 함께 씁니다(사이드바에 표시).

## 저장 위치
- 설정·상품·체크리스트: 브라우저 localStorage (설정에서 JSON 백업)
- AI 결과 보관함: 브라우저 IndexedDB (최근 200건 유지, JSON 백업에는 포함되지 않음)
- 상세페이지 프로젝트·템플릿·업로드 사진·Gemini 키·Figma 토큰: 서버 폴더 `.data/detail-page` (git 제외, `LEVER_DATA_DIR`로 변경) — Vercel·회원 웹사이트에서는 Supabase 키가 있으면 Supabase Storage 버킷 (내 PC에서도 버킷을 쓰려면 `LEVER_STORAGE=supabase`)

## 상세페이지 Figma 템플릿 불러오기
1. Figma → Settings → Security → Personal access tokens 에서 토큰 발급 (File content: Read)
2. 상세페이지 화면 프로필 메뉴 → **템플릿 관리 (Figma)** → 토큰과 파일 URL 입력 → **Figma에서 동기화**
3. 파일 구조 규칙
   - 페이지 이름 = 대분류(part1, 예: `도입`, `설득`)
   - 섹션 이름 = 구성(part2, 예: `2-3 핵심 포인트` — 앞 숫자가 정렬 순서)
   - 섹션 안의 프레임 = 템플릿 1개 (섹션 없이 프레임 이름을 `핵심 포인트 / A안`처럼 써도 됨)
   - 이름에 `_image`가 들어간 사각형 = 상품 사진(AI 이미지) 자리, `_`로 시작하는 페이지·섹션·프레임은 건너뜀
4. 다시 동기화하면 Figma 템플릿은 새 내용으로 교체되고, 이미 만든 프로젝트는 그대로 유지됩니다.

## 구조 메모
```
src/
  app/(main)/          윙스팜AI 화면 (루트 레이아웃 1)
  app/(lever)/detail-page/  레버페이지 화면 원본 (루트 레이아웃 2: 프로젝트 목록·생성·편집기·API 키·템플릿 관리)
  app/api/lever/[...path]   레버페이지 백엔드(비공개 Supabase 대체) → server/lever/router.ts
  features/ shared/ utils/ validation/   레버페이지 프론트 코드 원본
  server/lever/        파일 저장소(.data) · 프로젝트/프레임/에셋 · Gemini 생성 · Figma 동기화
  server/figma-to-konva/  Figma 노드 → Konva 요소 변환기
  app/api/             윙스팜AI AI 라우트 (lib/server/rateLimit으로 호출 제한)
  proxy.ts             APP_PASSWORD 비밀번호 잠금
  components/
    marketing/         studioUi(공통 입력·모달) · results(형식별 결과) · StudioShell
    margin/MarginBoard 전체 상품 마진표
    cs/DelayNotice     출고 지연 안내
  lib/
    idb.ts             IndexedDB 공용 연결 (보관함)
    margin.ts          마진 계산 엔진(순수 함수, 테스트 있음)
    delayNotice.ts     지연 안내 문구(순수 함수, 테스트 있음)
    archive.ts         IndexedDB 보관함
    brand.ts           제품명 상수
```
