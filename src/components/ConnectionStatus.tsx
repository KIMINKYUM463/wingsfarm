"use client";

import { errorMessage } from "@/lib/http";
import { useEffect, useState, type FormEvent } from "react";
import type { HealthResponse } from "@/app/api/health/route";
import { Badge, Button, Card, TextInput } from "@/components/ui";
import { ENV_GROUPS, SERVER_ONLY_GROUPS } from "@/lib/envFile";

type GroupKey = keyof typeof ENV_GROUPS;

/** 헷갈리는 칸 이름 — [화면 이름, 입력 예시] */
const FIELD: Record<string, [string, string]> = {
  COUPANG_VENDOR_ID: ["업체코드", "A00123456"],
  COUPANG_ACCESS_KEY: ["Access Key", "키 붙여넣기"],
  COUPANG_SECRET_KEY: ["Secret Key", "키 붙여넣기"],
  COUPANG_WING_USER_ID: [
    "윙 로그인 아이디 (비밀번호 아님)",
    "윙에 로그인할 때 쓰는 아이디",
  ],
  NAVER_COMMERCE_CLIENT_ID: ["애플리케이션 ID", "키 붙여넣기"],
  NAVER_COMMERCE_CLIENT_SECRET: ["애플리케이션 시크릿", "키 붙여넣기"],
  THREADS_ACCESS_TOKEN: ["액세스 토큰", "토큰 붙여넣기"],
  THREADS_APP_SECRET: ["Threads 앱 시크릿 코드", "키 붙여넣기"],
  NAVER_AD_API_KEY: ["액세스 라이선스", "키 붙여넣기"],
  NAVER_AD_SECRET_KEY: ["비밀키", "키 붙여넣기"],
  INSTAGRAM_ACCESS_TOKEN: ["액세스 토큰", "토큰 붙여넣기"],
  YOUTUBE_CLIENT_ID: ["클라이언트 ID", "….apps.googleusercontent.com"],
  YOUTUBE_CLIENT_SECRET: ["클라이언트 보안 비밀번호", "키 붙여넣기"],
  TIKTOK_CLIENT_KEY: ["Client key", "키 붙여넣기"],
  TIKTOK_CLIENT_SECRET: ["Client secret", "키 붙여넣기"],
  NAVER_AD_CUSTOMER_ID: ["고객 ID (CUSTOMER_ID)", "숫자"],
};

type Item = { key: GroupKey; label: string; uses: string; also?: GroupKey[] };

// 화면에 보이는 연결만. SerpAPI(유튜브 키로 대체)·비밀번호 잠금(각자 PC 설치라 불필요)은 뺐다 — 키를 넣어 두면 계속 동작한다
const SECTIONS: { title: string; fold?: boolean; items: Item[] }[] = [
  {
    title: "기본",
    items: [
      {
        key: "openai",
        label: "OpenAI",
        uses: "AI 글쓰기·상품명·태그·썸네일·CS·리뷰 분석",
      },
      {
        key: "naverDatalab",
        label: "네이버 데이터랩",
        uses: "트렌드·검색 추이",
      },
      {
        key: "naverAd",
        label: "네이버 검색광고",
        uses: "월간 검색수·연관 키워드\n파워링크 광고 문구 등록 (꺼진 상태로)",
      },
      { key: "kamis", label: "KAMIS 농산물 시세", uses: "도매 시세 (무료)" },
      {
        key: "farmMap",
        label: "공공데이터포털",
        uses: "전국 산지 지도 (무료)",
      },
    ],
  },
  {
    title: "마켓 연동",
    items: [
      {
        key: "coupangWing",
        also: ["coupangProduct"],
        label: "쿠팡 윙",
        uses: "주문·송장, 상품 등록, 광고 분석\n키 발급 때 이 PC의 IP를 등록하세요",
      },
      {
        key: "naverCommerce",
        label: "스마트스토어",
        uses: "상품 등록 (커머스API)\n호출 IP에 이 PC의 IP를 등록하세요",
      },
      {
        key: "supabase",
        label: "이미지 저장소 (Supabase)",
        uses: "쿠팡·인스타에 넣을 사진을 잠깐 올리는 곳\n다 쓰면 자동으로 지워요",
      },
    ],
  },
  {
    title: "숏폼 영상·SNS 업로드",
    fold: true,
    items: [
      {
        key: "replicate",
        label: "Replicate",
        uses: "AI 사진·영상 만들기 (사용량만큼 요금)",
      },
      { key: "gemini", label: "Gemini 목소리", uses: "내레이션 목소리" },
      {
        key: "pexels",
        also: ["pixabay"],
        label: "무료 영상 (Pexels·Pixabay)",
        uses: "무료 영상 찾기 — 하나만 넣어도 돼요",
      },
      {
        key: "youtubeSearch",
        label: "유튜브 CC 영상 찾기",
        uses: "재사용 가능한 유튜브 영상 검색",
      },
      {
        key: "youtubeUpload",
        label: "유튜브 업로드",
        uses: "완성 영상 → 쇼츠 자동 업로드\n키를 넣은 뒤 숏폼 Studio에서 구글 계정 연결",
      },
      {
        key: "instagram",
        label: "인스타그램",
        uses: "완성 영상 → 릴스, 카드뉴스 → 바로 올리기\n비즈니스·크리에이터 계정 + 이미지 저장소 필요",
      },
      {
        key: "threads",
        label: "쓰레드",
        uses: "쓰레드 글 → 바로 올리기\n60일마다 만료되는 토큰은 자동으로 늘려요",
      },
      {
        key: "tiktok",
        label: "틱톡",
        uses: "완성 영상 → 틱톡 자동 게시\n앱 심사 전에는 비공개 계정에 ‘나만 보기’로만 올라가요",
      },
    ],
  },
];

/** 무료 영상은 Pexels·Pixabay 중 하나만 있어도 연결됨 */
const isOn = (h: HealthResponse, key: GroupKey) => (key === "pexels" ? h.pexels || h.pixabay : h[key]);

/** 없어도 되는 항목 — 꺼져 있어도 경고하지 않는다 */
const OPTIONAL = new Set<string>(["supabase", "naverCommerce"]);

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
    <Card
      title="연결 상태"
      actions={
        health && (
          <span className="text-xs text-stone-400">
            모델 {health.textModel} · 이미지 {health.imageModel}
          </span>
        )
      }
      className="lg:col-span-2"
    >
      {failed && (
        <p className="text-sm text-rose-600">
          서버 상태를 확인하지 못했습니다.
        </p>
      )}
      {!health && !failed && <p className="text-sm text-stone-400">확인 중…</p>}
      {health && (
        <>
          <div className="space-y-4">
            {health.members && (
              <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm leading-relaxed text-emerald-900">
                내 키만 넣고 내 키로만 작동해요. 다른 회원은 볼 수 없어요.
                <br />
                쿠팡·스마트스토어 키를 발급할 때는{" "}
                {health.serverIp ? (
                  <>
                    서버 IP <b className="font-mono">{health.serverIp}</b>를 등록하세요.
                  </>
                ) : (
                  "운영자가 알려 준 서버 IP를 등록하세요."
                )}
              </p>
            )}
            {SECTIONS.map((full) => {
              const section = health.members
                ? { ...full, items: full.items.filter((i) => !SERVER_ONLY_GROUPS.has(i.key)) }
                : full;
              const list = (
                <ul className="grid items-start gap-2 sm:grid-cols-2">
                  {section.items.map((item) => {
                    // 같이 넣는 키(쿠팡 윙 로그인 아이디, Pixabay)는 한 카드에서 함께 입력한다
                    const envs = [item.key, ...(item.also ?? [])].flatMap(
                      (g) => ENV_GROUPS[g],
                    );
                    const ok = isOn(health, item.key);
                    const open = editing === item.key;
                    return (
                      <li
                        key={item.key}
                        className="rounded-xl bg-stone-50 px-4 py-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-stone-800">
                              {item.label}
                            </p>
                            <p className="whitespace-pre-line text-xs text-stone-500">
                              {health.members
                                ? item.uses.replace("이 PC의 IP", "서버 IP")
                                : item.uses}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {health.editable && !open && (
                              <Button
                                variant="ghost"
                                className="px-2 py-1 text-xs"
                                onClick={() => setEditing(item.key)}
                              >
                                {ok ? "변경" : "입력"}
                              </Button>
                            )}
                            <Badge
                              tone={
                                ok
                                  ? "good"
                                  : OPTIONAL.has(item.key)
                                    ? "default"
                                    : "warn"
                              }
                            >
                              {ok
                                ? "연결됨"
                                : OPTIONAL.has(item.key)
                                  ? "꺼짐"
                                  : "미설정"}
                            </Badge>
                          </div>
                        </div>
                        {!open && [item.key, ...(item.also ?? [])].some((g) => health[g]) && (
                          <KeyCheck groups={[item.key, ...(item.also ?? [])]} />
                        )}
                        {open && (
                          <KeyForm
                            envs={envs}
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
              );
              const done = section.items.filter((i) => isOn(health, i.key)).length;
              return section.fold ? (
                <details key={section.title}>
                  <summary className="cursor-pointer text-sm font-semibold text-stone-700">
                    {section.title}{" "}
                    <span className="font-normal text-stone-400">
                      ({done}/{section.items.length} 연결 · 눌러서 펼치기)
                    </span>
                  </summary>
                  <div className="mt-2">{list}</div>
                </details>
              ) : (
                <div key={section.title}>
                  <p className="mb-2 text-sm font-semibold text-stone-700">
                    {section.title}
                  </p>
                  {list}
                </div>
              );
            })}
          </div>
          {health.members ? (
            <p className="mt-3 text-xs leading-relaxed text-stone-500">
              키는 암호화해서 저장하고, 저장된 키는 화면에 다시 보여주지
              않습니다.
            </p>
          ) : health.editable ? (
            <p className="mt-3 text-xs leading-relaxed text-stone-500">
              입력한 키는 이 PC의{" "}
              <code className="rounded bg-stone-100 px-1">.env.local</code>에
              저장되고 바로 적용됩니다. 저장된 키는 화면에 다시 보여주지
              않습니다.
            </p>
          ) : (
            (!health.openai ||
              !health.naverDatalab ||
              !health.naverAd ||
              !health.kamis ||
              !health.farmMap) && (
              <p className="mt-3 text-xs leading-relaxed text-stone-500">
                배포 서버에서는 화면에서 키를 바꿀 수 없습니다. 호스팅의
                환경변수에 키를 넣고 서버를 다시 시작하세요.
              </p>
            )
          )}
        </>
      )}
    </Card>
  );
}

/** 넣은 키로 실제 서비스에 물어본다 (무료·읽기만) */
function KeyCheck({ groups }: { groups: GroupKey[] }) {
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<{ ok: boolean; message: string }[]>([]);
  const run = async () => {
    setBusy(true);
    setResults([]);
    try {
      const res = await fetch("/api/health/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groups }),
      });
      const data = await res.json();
      setResults(res.ok ? data.results : [{ ok: false, message: data.error ?? "확인하지 못했어요." }]);
    } catch {
      setResults([{ ok: false, message: "확인하지 못했어요. 잠시 뒤 다시 눌러 주세요." }]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 text-xs leading-relaxed" aria-live="polite">
      <button
        type="button"
        disabled={busy}
        onClick={() => void run()}
        className="font-semibold text-emerald-700 underline disabled:text-stone-400 disabled:no-underline"
      >
        {busy ? "확인 중…" : "연결 확인"}
      </button>
      {results.map((r) => (
        <p key={r.message} className={`whitespace-pre-line ${r.ok ? "text-emerald-700" : "text-rose-600"}`}>
          {r.ok ? "✓" : "✗"} {r.message}
        </p>
      ))}
    </div>
  );
}

function KeyForm({
  envs,
  connected,
  onCancel,
  onSaved,
}: {
  envs: readonly string[];
  connected: boolean;
  onCancel: () => void;
  onSaved: (health: HealthResponse) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/health", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ values }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "저장하지 못했습니다.");
      onSaved(data);
    } catch (err) {
      setError(errorMessage(err, "저장하지 못했습니다."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-2">
      {envs.map((env) => (
        <label key={env} className="block">
          <span className="mb-1 block text-xs text-stone-500">
            {FIELD[env] && (
              <b className="mr-1.5 text-sm text-stone-700">{FIELD[env][0]}</b>
            )}
            <span className="font-mono">{env}</span>
          </span>
          <span className="relative block">
            <TextInput
              type={shown[env] ? "text" : "password"}
              autoComplete="off"
              className="pr-16"
              placeholder={
                connected
                  ? "바꿀 때만 입력 (비워 두면 그대로)"
                  : (FIELD[env]?.[1] ?? "키 붙여넣기")
              }
              value={values[env] ?? ""}
              onChange={(e) =>
                setValues((v) => ({ ...v, [env]: e.target.value }))
              }
            />
            <button
              type="button"
              aria-label={shown[env] ? "입력한 값 숨기기" : "입력한 값 보기"}
              onClick={(e) => {
                e.preventDefault();
                setShown((x) => ({ ...x, [env]: !x[env] }));
              }}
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
        <Button
          type="submit"
          className="py-1.5"
          disabled={saving || !Object.values(values).some((v) => v.trim())}
        >
          {saving ? "저장 중…" : "저장"}
        </Button>
      </div>
    </form>
  );
}
