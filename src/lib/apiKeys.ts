/** "내 API 키" 화면의 목록 — 키 하나를 어느 기능들이 함께 쓰는지 한곳에 적는다 */
import { ENV_GROUPS } from "./envFile";

export type GroupKey = keyof typeof ENV_GROUPS;

export const FEATURES = {
  shortform: "숏폼",
  detail: "상세페이지",
  write: "글쓰기·썸네일·CS",
  research: "키워드·시세",
  market: "마켓·주문",
  sns: "SNS 업로드",
} as const;
export type Feature = keyof typeof FEATURES;

export interface KeyItem {
  key: GroupKey;
  /** 한 칸에서 같이 넣는 키 */
  also?: GroupKey[];
  label: string;
  /** 어디에 쓰이는지 한 줄 */
  use: string;
  /** 이 키를 쓰는 기능. true면 그 기능에 꼭 필요하다 */
  features: Partial<Record<Feature, boolean>>;
  /** 발급 화면 */
  url: string;
  note?: string;
}

// SerpAPI(유튜브 키로 대체)·Pexels(새 키 발급 중단, Pixabay로 대체)·비밀번호 잠금은 화면에서 뺐다 — 키를 넣어 두면 계속 동작한다
export const KEY_ITEMS: KeyItem[] = [
  { key: "openai", label: "OpenAI", use: "대본·상품명·썸네일·마케팅 글·CS 답변 작성에 사용돼요", features: { shortform: true, write: true, detail: false, research: false }, url: "https://platform.openai.com/api-keys", note: "쓴 만큼 요금" },
  { key: "gemini", label: "Gemini", use: "상세페이지 만들기와 숏폼 목소리에 사용돼요", features: { detail: true, shortform: false }, url: "https://aistudio.google.com/apikey" },
  { key: "replicate", label: "Replicate", use: "숏폼 AI 사진·영상 만들기에 사용돼요", features: { shortform: false }, url: "https://replicate.com/account/api-tokens", note: "쓴 만큼 요금" },
  { key: "pixabay", label: "무료 영상·사진 (Pixabay)", use: "무료 영상·사진 찾기에 사용돼요", features: { shortform: false, detail: false }, url: "https://pixabay.com/api/docs/#api_search_images", note: "무료 · 로그인하면 문서의 key 칸에 내 키가 보여요" },
  { key: "youtubeSearch", label: "유튜브 영상 찾기", use: "다시 써도 되는 유튜브 영상 검색에 사용돼요", features: { shortform: false }, url: "https://console.cloud.google.com/apis/library/youtube.googleapis.com", note: "무료 · 하루 검색 횟수가 정해져 있어 각자 넣어요" },
  { key: "naverDatalab", label: "네이버 데이터랩", use: "검색 트렌드 확인에 사용돼요", features: { research: true }, url: "https://console.ncloud.com/naver-api-hub", note: "네이버클라우드 NAVER API HUB에서 쇼핑 인사이트 Application 등록 (예전 개발자센터 키도 2027-06-30까지 돼요)" },
  { key: "naverAd", label: "네이버 검색광고", use: "월간 검색수·연관 키워드·태그 추천에 사용돼요", features: { research: true, write: false }, url: "https://searchad.naver.com", note: "무료 · 도구 → API 사용 관리" },
  { key: "kamis", label: "KAMIS 농산물 시세", use: "도매 시세 확인에 사용돼요", features: { research: false }, url: "https://www.kamis.or.kr/customer/reference/openapi_list.do", note: "무료" },
  { key: "farmMap", label: "공공데이터포털", use: "전국 산지 지도에 사용돼요", features: { research: false }, url: "https://www.data.go.kr/data/15141807/openapi.do", note: "무료" },
  { key: "coupangWing", also: ["coupangProduct"], label: "쿠팡 윙", use: "쿠팡 주문·송장·상품 등록에 사용돼요", features: { market: false }, url: "https://wing.coupang.com", note: "판매자정보 → 추가판매자정보에서 발급 · 180일마다 새로 발급" },
  { key: "turnup", label: "턴업팜 파트너", use: "쿠팡 주문을 턴업팜에 자동 발주하고 운송장을 받아오는 데 사용돼요", features: { market: false }, url: "https://wingsfarm-b2b.vercel.app", note: "턴업팜 포털에 로그인하는 아이디·비밀번호" },
  { key: "naverCommerce", label: "스마트스토어", use: "스마트스토어 상품 등록에 사용돼요", features: { market: false }, url: "https://apicenter.commerce.naver.com" },
  { key: "supabase", label: "이미지 저장소 (Supabase)", use: "쿠팡·인스타에 넣을 사진을 잠깐 올리는 데 사용돼요", features: { market: false, sns: false }, url: "https://supabase.com/dashboard" },
  { key: "youtubeUpload", label: "유튜브 업로드", use: "완성 영상을 쇼츠로 올리는 데 사용돼요", features: { sns: false }, url: "https://console.cloud.google.com/apis/credentials", note: "키를 넣은 뒤 숏폼 → 업로드에서 구글 계정 연결" },
  { key: "instagram", label: "인스타그램", use: "릴스·카드뉴스 올리기에 사용돼요", features: { sns: false }, url: "https://developers.facebook.com/apps", note: "비즈니스·크리에이터 계정 필요" },
  { key: "threads", label: "쓰레드", use: "쓰레드 글 올리기에 사용돼요", features: { sns: false }, url: "https://developers.facebook.com/apps" },
  { key: "tiktok", label: "틱톡", use: "완성 영상을 틱톡에 올리는 데 사용돼요", features: { sns: false }, url: "https://developers.tiktok.com/apps", note: "앱 심사 전에는 ‘나만 보기’로만 올라가요" },
];

/** 입력 칸 이름과 예시. 없으면 "API 키" */
export const FIELD: Record<string, [string, string]> = {
  KAMIS_CERT_KEY: ["인증키", "키 붙여넣기"],
  KAMIS_CERT_ID: ["요청자 아이디", "KAMIS에 신청한 아이디"],
  DATA_GO_KR_KEY: ["일반 인증키 (Decoding)", "키 붙여넣기"],
  NAVER_CLIENT_ID: ["Client ID", "키 붙여넣기"],
  NAVER_CLIENT_SECRET: ["Client Secret", "키 붙여넣기"],
  NAVER_AD_API_KEY: ["액세스 라이선스", "키 붙여넣기"],
  NAVER_AD_SECRET_KEY: ["비밀키", "키 붙여넣기"],
  NAVER_AD_CUSTOMER_ID: ["고객 ID (CUSTOMER_ID)", "숫자"],
  COUPANG_VENDOR_ID: ["업체코드", "A00123456"],
  COUPANG_ACCESS_KEY: ["Access Key", "키 붙여넣기"],
  COUPANG_SECRET_KEY: ["Secret Key", "키 붙여넣기"],
  COUPANG_WING_USER_ID: ["윙 로그인 아이디 (비밀번호 아님)", "상품 등록에만 필요해요"],
  TURNUP_LOGIN: ["턴업팜 아이디", "포털 로그인 아이디"],
  TURNUP_PASSWORD: ["턴업팜 비밀번호", "포털 로그인 비밀번호"],
  NAVER_COMMERCE_CLIENT_ID: ["애플리케이션 ID", "키 붙여넣기"],
  NAVER_COMMERCE_CLIENT_SECRET: ["애플리케이션 시크릿", "키 붙여넣기"],
  SUPABASE_URL: ["Project URL", "https://….supabase.co"],
  SUPABASE_SERVICE_ROLE_KEY: ["Secret key", "sb_secret_…"],
  YOUTUBE_CLIENT_ID: ["클라이언트 ID", "….apps.googleusercontent.com"],
  YOUTUBE_CLIENT_SECRET: ["클라이언트 보안 비밀번호", "키 붙여넣기"],
  INSTAGRAM_ACCESS_TOKEN: ["액세스 토큰", "토큰 붙여넣기"],
  THREADS_ACCESS_TOKEN: ["액세스 토큰", "토큰 붙여넣기"],
  THREADS_APP_SECRET: ["Threads 앱 시크릿 코드", "키 붙여넣기"],
  TIKTOK_CLIENT_KEY: ["Client key", "키 붙여넣기"],
  TIKTOK_CLIENT_SECRET: ["Client secret", "키 붙여넣기"],
};

/** 키 전부 → 메모장 파일 글 (`이름=값` 한 줄씩) */
export function keysToText(keys: Record<string, string>): string {
  const lines = ["# 윙스팜AI API 키", "# 키가 그대로 적혀 있어요. 다른 사람에게 보내지 마세요.", "# 내 API 키 화면의 [메모장으로 불러오기]로 다시 넣을 수 있어요."];
  const left = new Set(Object.keys(keys));
  for (const item of KEY_ITEMS) {
    const envs = [item.key, ...(item.also ?? [])].flatMap((g) => [...ENV_GROUPS[g]] as string[]).filter((e) => left.delete(e));
    if (envs.length) lines.push("", `# ${item.label}`, ...envs.map((e) => `${e}=${keys[e]}`));
  }
  if (left.size) lines.push("", "# 기타", ...[...left].map((e) => `${e}=${keys[e]}`));
  return `${lines.join("\r\n")}\r\n`;
}

/** 메모장 파일 글 → 키. 이 화면에서 쓰는 이름만 골라 담고 설명·빈 값·모르는 줄은 건너뛴다 */
export function textToKeys(text: string, allowed: ReadonlySet<string>): Record<string, string> {
  const keys: Record<string, string> = {};
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=(.*)$/.exec(line);
    const value = m?.[2].trim().replace(/^(["'])(.*)\1$/, "$2");
    if (m && value && allowed.has(m[1])) keys[m[1]] = value;
  }
  return keys;
}
