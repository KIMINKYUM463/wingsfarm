"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { HealthResponse } from "@/app/api/health/route";
import { Badge, Button, Card, TextInput } from "@/components/ui";
import { ENV_GROUPS } from "@/lib/envFile";

type GroupKey = keyof typeof ENV_GROUPS;

/** 헷갈리는 칸 이름 — [화면 이름, 입력 예시] */
const FIELD: Record<string, [string, string]> = {
  COUPANG_VENDOR_ID: ["업체코드", "A00123456"],
  COUPANG_ACCESS_KEY: ["Access Key", "키 붙여넣기"],
  COUPANG_SECRET_KEY: ["Secret Key", "키 붙여넣기"],
  COUPANG_WING_USER_ID: ["윙 로그인 아이디 (비밀번호 아님)", "윙에 로그인할 때 쓰는 아이디"],
  NAVER_COMMERCE_CLIENT_ID: ["애플리케이션 ID", "키 붙여넣기"],
  NAVER_COMMERCE_CLIENT_SECRET: ["애플리케이션 시크릿", "키 붙여넣기"],
  NAVER_AD_CUSTOMER_ID: ["고객 ID (CUSTOMER_ID)", "숫자"],
  ADMINPLUS_CLIENT_ID: ["Client ID", "키 붙여넣기"],
  ADMINPLUS_CLIENT_SECRET: ["Client Secret", "키 붙여넣기"],
  ADMINPLUS_SITE: ["사이트 주소", "table063 (주소 앞부분)"],
  ADMINPLUS_ID: ["아이디", "어드민플러스 로그인 아이디"],
  ADMINPLUS_PW: ["비밀번호", "어드민플러스 로그인 비밀번호"],
};

const ITEMS: { key: GroupKey; label: string; uses: string }[] = [
  { key: "openai", label: "OpenAI", uses: "상세페이지 판매 문구·CS·상품명·태그·썸네일·마케팅·리뷰 분석" },
  { key: "naverDatalab", label: "네이버 데이터랩", uses: "대시보드 트렌드·검색 추이·고객층" },
  { key: "naverAd", label: "네이버 검색광고", uses: "월간 검색수·연관 키워드" },
  { key: "kamis", label: "KAMIS 농산물 시세", uses: "도매 시세·공급가 인상 경보 (무료 키)" },
  { key: "farmMap", label: "공공데이터포털", uses: "전국 산지 지도 — GAP·친환경 인증 생산자·APC (무료 키)" },
  { key: "pexels", label: "Pexels 무료 영상", uses: "상세페이지 맨 위 움직이는 컷을 무료 영상으로 바꾸기 (무료 키)" },
  { key: "pixabay", label: "Pixabay 무료 영상", uses: "무료 영상 검색 결과 늘리기 — Pexels와 함께 보여줌 (무료 키)" },
  { key: "coupangWing", label: "쿠팡 윙 Open API", uses: "자동 발주·송장 입력, 상품 등록, 광고 분석 — 키 발급 때 이 PC(서버)의 IP를 등록하세요" },
  { key: "coupangProduct", label: "쿠팡 윙 로그인 아이디", uses: "마켓 상품 등록 — 쿠팡 상품을 등록할 때 쿠팡이 요구하는 윙 로그인 아이디(비밀번호 아님)" },
  { key: "naverCommerce", label: "스마트스토어 커머스API", uses: "마켓 상품 등록 — apicenter.commerce.naver.com 애플리케이션 ID·시크릿 (호출 IP에 이 PC IP 등록)" },
  { key: "adminplusApi", label: "어드민플러스 OPEN API", uses: "자동 발주 — 거래처 사이트 OPEN API → 키발급의 client_id·client_secret (있으면 아이디·비밀번호보다 먼저 씀)" },
  { key: "adminplusWeb", label: "어드민플러스 로그인", uses: "자동 발주 — API 키가 없을 때. 사이트 주소(예: table063)·아이디·비밀번호" },
  { key: "youtubeUpload", label: "유튜브 업로드", uses: "숏폼 Studio 완성 영상 → 유튜브 쇼츠 자동 업로드 (구글 클라우드 OAuth 클라이언트)" },
  { key: "instagram", label: "인스타그램 릴스", uses: "숏폼 Studio 완성 영상 → 릴스 자동 게시 (비즈니스/크리에이터 계정 토큰)" },
  { key: "tiktok", label: "틱톡", uses: "숏폼 Studio 완성 영상 → 틱톡 자동 게시 (틱톡 개발자 앱)" },
  { key: "replicate", label: "Replicate", uses: "숏폼 Studio AI 장면 — 상품 사진으로 AI 사진·움직이는 영상 만들기 (replicate.com 토큰, 사용량만큼 요금)" },
  { key: "gemini", label: "Gemini 목소리", uses: "숏폼 Studio 내레이션 — Gemini 목소리 4가지 (aistudio.google.com 키)" },
  { key: "youtubeSearch", label: "유튜브 CC 영상 찾기", uses: "숏폼 Studio — 재사용 가능한 유튜브 CC 영상 검색 (구글 클라우드 YouTube Data API 키)" },
  { key: "serpapi", label: "SerpAPI", uses: "숏폼 Studio — 유튜브 CC 영상·참고 영상 검색 (YouTube 키 대신 써도 돼요)" },
  { key: "supabase", label: "Supabase 저장소", uses: "배포 사이트에서 상세페이지 프로젝트·이미지 저장 (내 PC면 선택, Vercel이면 필수)" },
  { key: "passwordLock", label: "비밀번호 잠금", uses: "배포 시 남의 AI 사용 차단 (내 PC면 선택)" },
];

/** 배포할 때만 필요한 항목 — 꺼져 있어도 경고하지 않는다 */
const OPTIONAL = new Set<string>(["supabase", "passwordLock", "adminplusApi", "adminplusWeb", "coupangProduct", "naverCommerce"]);

export function ConnectionStatus() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<GroupKey | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json())
      .then(setHealth)
      .catch(() => setFailed(true));
  }, []);

  return (
    <Card title="연결 상태" actions={health && <span className="text-xs text-stone-400">모델 {health.textModel} · 이미지 {health.imageModel}</span>} className="lg:col-span-2">
      {failed && <p className="text-sm text-rose-600">서버 상태를 확인하지 못했습니다.</p>}
      {!health && !failed && <p className="text-sm text-stone-400">확인 중…</p>}
      {health && (
        <>
          <ul className="grid items-start gap-2 sm:grid-cols-2">
            {ITEMS.map((item) => {
              const ok = health[item.key];
              const open = editing === item.key;
              return (
                <li key={item.key} className="rounded-xl bg-stone-50 px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-stone-800">{item.label}</p>
                      <p className="text-xs text-stone-500">{item.uses}</p>
                      {!ok && !open && <p className="mt-1 font-mono text-xs text-stone-500">{ENV_GROUPS[item.key].join(" / ")}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {health.editable && !open && (
                        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setEditing(item.key)}>
                          {ok ? "변경" : "입력"}
                        </Button>
                      )}
                      <Badge tone={ok ? "good" : OPTIONAL.has(item.key) ? "default" : "warn"}>{ok ? "연결됨" : OPTIONAL.has(item.key) ? "꺼짐" : "미설정"}</Badge>
                    </div>
                  </div>
                  {open && (
                    <KeyForm
                      envs={ENV_GROUPS[item.key]}
                      connected={ok}
                      onCancel={() => setEditing(null)}
                      onSaved={(next) => {
                        setHealth(next);
                        setEditing(null);
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          {health.editable ? (
            <p className="mt-3 text-xs leading-relaxed text-stone-500">
              입력한 키는 이 PC의 <code className="rounded bg-stone-100 px-1">.env.local</code>에 저장되고 바로 적용됩니다. 저장된 키는 화면에 다시 보여주지 않습니다.
            </p>
          ) : (
            (!health.openai || !health.naverDatalab || !health.naverAd || !health.kamis || !health.farmMap) && (
              <p className="mt-3 text-xs leading-relaxed text-stone-500">
                배포 서버에서는 화면에서 키를 바꿀 수 없습니다. 호스팅의 환경변수에 키를 넣고 서버를 다시 시작하세요.
              </p>
            )
          )}
        </>
      )}
    </Card>
  );
}

function KeyForm({ envs, connected, onCancel, onSaved }: { envs: readonly string[]; connected: boolean; onCancel: () => void; onSaved: (health: HealthResponse) => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/health", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ values }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "저장하지 못했습니다.");
      onSaved(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-2">
      {envs.map((env) => (
        <label key={env} className="block">
          <span className="mb-1 block text-xs text-stone-500">
            {FIELD[env] && <b className="mr-1.5 text-sm text-stone-700">{FIELD[env][0]}</b>}
            <span className="font-mono">{env}</span>
          </span>
          <span className="relative block">
          <TextInput
            type={shown[env] ? "text" : "password"}
            autoComplete="off"
            className="pr-16"
            placeholder={connected ? "바꿀 때만 입력 (비워 두면 그대로)" : (FIELD[env]?.[1] ?? "키 붙여넣기")}
            value={values[env] ?? ""}
            onChange={(e) => setValues((v) => ({ ...v, [env]: e.target.value }))}
          />
          <button
            type="button"
            aria-label={shown[env] ? "입력한 값 숨기기" : "입력한 값 보기"}
            onClick={(e) => { e.preventDefault(); setShown((x) => ({ ...x, [env]: !x[env] })); }}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-xs font-semibold text-stone-500 hover:bg-stone-100 hover:text-stone-800"
          >
            {shown[env] ? "🙈 숨기기" : "👁 보기"}
          </button>
          </span>
        </label>
      ))}
      {error && <p className="text-xs text-rose-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" className="py-1.5" onClick={onCancel}>
          취소
        </Button>
        <Button type="submit" className="py-1.5" disabled={saving || !Object.values(values).some((v) => v.trim())}>
          {saving ? "저장 중…" : "저장"}
        </Button>
      </div>
    </form>
  );
}
