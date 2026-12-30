/** "내 API 키" 화면의 서비스별 환경변수 — 화면에서 입력·저장할 수 있는 키는 이것뿐 */
export const ENV_GROUPS = {
  openai: ["OPENAI_API_KEY"],
  naverDatalab: ["NAVER_CLIENT_ID", "NAVER_CLIENT_SECRET"],
  naverAd: ["NAVER_AD_API_KEY", "NAVER_AD_SECRET_KEY", "NAVER_AD_CUSTOMER_ID"],
  kamis: ["KAMIS_CERT_KEY", "KAMIS_CERT_ID"],
  farmMap: ["DATA_GO_KR_KEY"],
  pexels: ["PEXELS_API_KEY"],
  pixabay: ["PIXABAY_API_KEY"],
  coupangWing: ["COUPANG_VENDOR_ID", "COUPANG_ACCESS_KEY", "COUPANG_SECRET_KEY"],
  coupangProduct: ["COUPANG_WING_USER_ID"],
  turnup: ["TURNUP_LOGIN", "TURNUP_PASSWORD"],
  naverCommerce: ["NAVER_COMMERCE_CLIENT_ID", "NAVER_COMMERCE_CLIENT_SECRET"],
  youtubeUpload: ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"],
  instagram: ["INSTAGRAM_ACCESS_TOKEN"],
  tiktok: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
  threads: ["THREADS_ACCESS_TOKEN", "THREADS_APP_SECRET"],
  replicate: ["REPLICATE_API_TOKEN"],
  gemini: ["GEMINI_API_KEY"],
  youtubeSearch: ["YOUTUBE_API_KEY"],
  serpapi: ["SERPAPI_API_KEY"],
  supabase: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"],
  passwordLock: ["APP_PASSWORD"],
} as const;

export const EDITABLE_ENV_KEYS = new Set<string>(Object.values(ENV_GROUPS).flat());

/** 회원 웹사이트에서 서버 운영자만 정하는 항목 — 회원은 볼 수도 바꿀 수도 없다 */
export const SERVER_ONLY_GROUPS = new Set<string>(["supabase", "passwordLock"]);
export const MEMBER_ENV_KEYS = new Set<string>(Object.entries(ENV_GROUPS).filter(([g]) => !SERVER_ONLY_GROUPS.has(g)).flatMap(([, keys]) => keys));

/**
 * 서버(회사) 키를 같이 쓰는 서비스. 회원이 자기 키를 다 넣었으면 그것을 먼저 쓴다.
 * kamis·farmMap: 무료 공개 자료라 한도 걱정이 없다.
 * naverDatalab: ponytail: API HUB 월 한도(5만 건)를 모두가 나눠 쓴다. 모자라면 여기서 빼서 각자 키로 돌린다.
 * naverAd: 조회(검색량·연관 키워드)만 같이 쓴다. 월 한도는 없고 초당 속도 제한만 있다. 광고 등록은 adAccountCredentials 로 막는다.
 */
export const SHARED_GROUPS = ["kamis", "farmMap", "naverDatalab", "naverAd"] as const satisfies readonly (keyof typeof ENV_GROUPS)[];

/** Supabase 공개용 키(publishable·anon)인지 — 저장소를 만들 권한이 없어 비밀 키 자리에 넣으면 안 된다 */
export function isPublicSupabaseKey(key: string): boolean {
  if (key.startsWith("sb_publishable_")) return true;
  try {
    return JSON.parse(atob(key.split(".")[1].replaceAll("-", "+").replaceAll("_", "/"))).role === "anon";
  } catch {
    return false;
  }
}
export const PUBLIC_SUPABASE_KEY_MESSAGE = "공개용 키(publishable·anon)를 넣었어요. Supabase → API Keys → Secret keys에서 sb_secret_로 시작하는 키를 넣어 주세요.";

/** .env 파일 글에서 KEY=값 줄을 바꾸거나 없으면 끝에 붙인다. 주석·다른 줄은 그대로 둔다. */
export function upsertEnv(text: string, values: Record<string, string>): string {
  let out = text;
  for (const [key, value] of Object.entries(values)) {
    // Next가 .env를 읽을 때 $VAR를 다른 값으로 바꾸므로 $는 \$로 적는다
    const line = `${key}=${value.replaceAll("$", "\\$")}`;
    const re = new RegExp(`^${key}=.*$`, "m");
    if (re.test(out)) out = out.replace(re, () => line);
    else out = `${out}${out && !out.endsWith("\n") ? "\n" : ""}${line}\n`;
  }
  return out;
}
