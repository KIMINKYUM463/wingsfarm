"use client";

import { errorMessage } from "@/lib/http";
import { useState } from "react";
import { Button, Card, CopyButton, EmptyState, Field, PageHeader, TextInput } from "@/components/ui";
import { SEASON_ITEMS } from "@/lib/data/season";
import { trySaveArchive } from "@/lib/archive";
import { TAG_LIMIT, type TagChannel } from "@/lib/tagAi";
import { useAppStore } from "@/store/useAppStore";


export default function TagsPage() {
  const month = new Date().getMonth() + 1;
  const inSeason = SEASON_ITEMS.filter((s) => s.months.includes(month)).slice(0, 8);
  const product = useAppStore((s) => s.workingProduct);
  const setProduct = useAppStore((s) => s.setWorkingProduct);
  const [note, setNote] = useState("");
  const [channel, setChannel] = useState<TagChannel>("smartstore");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  /** 산지·중량처럼 사실일 때만 쓸 태그 */
  const [checks, setChecks] = useState<string[]>([]);
  const [tips, setTips] = useState<string[]>([]);
  const [volume, setVolume] = useState(false);
  const limit = TAG_LIMIT[channel];

  const generate = async () => {
    if (!product.trim()) return setError("상품명을 입력해 주세요.");
    setPending(true);
    setError("");
    setTags([]);
    setChecks([]);
    setTips([]);
    try {
      const res = await fetch("/api/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product: product.trim(), channel, note }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const nextTags: string[] = json.tags ?? [];
      const nextTips: string[] = json.tips ?? [];
      setTags(nextTags);
      setTips(nextTips);
      setChecks(json.checks ?? []);
      setVolume(!!json.volume);
      void trySaveArchive({
        kind: "tags",
        title: `${channel === "coupang" ? "쿠팡" : "스마트스토어"} 태그 ${nextTags.length}개`,
        product: product.trim(),
        text: [nextTags.join(", "), ...nextTips.map((t) => `- ${t}`)].join("\n"),
      });
    } catch (err) {
      setError(errorMessage(err, "생성에 실패했습니다."));
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <PageHeader
        title="검색 태그"
        description="스마트스토어(최대 10개)·쿠팡(최대 20개) 검색태그를 만듭니다. 이 상품을 사려는 손님이 실제로 검색할 말만 고릅니다."
      />

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <Card title="입력">
          <div className="space-y-4">
            <Field label="상품명">
              <TextInput maxLength={60} value={product} onChange={(e) => setProduct(e.target.value)} placeholder="예: 말랑이 백도복숭아 산지직송" />
            </Field>
            <div className="flex flex-wrap gap-1.5">
              {inSeason.map((s) => (
                <button
                  key={s.name}
                  type="button"
                  onClick={() => setProduct(s.name)}
                  className={`rounded-full px-2.5 py-1 text-xs ${product === s.name ? "bg-emerald-600 text-white" : "bg-stone-100 text-stone-600"}`}
                >
                  {s.name}
                </button>
              ))}
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-stone-600">채널</p>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: "smartstore" as const, label: "스마트스토어", hint: "최대 10개" },
                    { id: "coupang" as const, label: "쿠팡", hint: "최대 20개" },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setChannel(c.id);
                      setTags([]);
                    }}
                    className={`rounded-xl border px-3 py-2.5 text-left ${
                      channel === c.id ? "border-transparent bg-[#07140f] text-amber-100" : "border-stone-200 bg-white"
                    }`}
                  >
                    <span className="block text-sm font-semibold">{c.label}</span>
                    <span className={`text-[length:calc(11px*var(--font-scale,1))] ${channel === c.id ? "text-white/50" : "text-stone-400"}`}>{c.hint}</span>
                  </button>
                ))}
              </div>
            </div>
            <Field label="상품 정보 (선택)" hint="산지·품종·중량을 적으면 태그가 더 정확해져요">
              <TextInput maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 이란산, 5kg, 특대과" />
            </Field>
            <Button className="w-full py-3" onClick={generate} disabled={pending || !product.trim()}>
              {pending ? "태그 짜는 중…" : `검색 태그 만들기 (최대 ${limit}개)`}
            </Button>
            {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
          </div>
        </Card>

        <div>
          {!tags.length && !pending && <EmptyState>왼쪽에서 상품명을 넣고 만들면, 붙여넣기용 태그가 여기에 나옵니다.</EmptyState>}
          {pending && (
            <Card>
              <div className="flex min-h-40 flex-col items-center justify-center gap-3 text-sm text-stone-500">
                <div className="size-8 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-600" />
                손님이 검색할 말을 고르는 중…
              </div>
            </Card>
          )}
          {tags.length > 0 && (
            <Card
              title={`검색 태그 ${tags.length}/${limit}개`}
              actions={<CopyButton text={tags.join(", ")} label="쉼표로 복사" />}
            >
              <div className="mb-4 flex flex-wrap gap-2">
                {tags.map((t) => (
                  <span key={t} className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-900 ring-1 ring-emerald-100">
                    {t}
                    <button type="button" aria-label={`${t} 빼기`} className="text-emerald-600/60 hover:text-rose-600" onClick={() => setTags(tags.filter((x) => x !== t))}>
                      ✕
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <CopyButton text={tags.join("\n")} label="줄바꿈 복사" />
                <CopyButton text={tags.join(" ")} label="공백 복사" />
              </div>
              {checks.some((t) => !tags.includes(t)) && (
                <div className="mt-5 rounded-xl border border-stone-200 p-4">
                  <p className="mb-3 text-sm text-stone-700">
                    <b>내 상품에 맞는 것만 눌러 추가하세요.</b>
                    <br />
                    산지·품종·중량이 실제와 다르면 거짓 표시가 될 수 있어요.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {checks
                      .filter((t) => !tags.includes(t))
                      .map((t) => (
                        <button
                          key={t}
                          type="button"
                          disabled={tags.length >= limit}
                          onClick={() => setTags([...tags, t])}
                          className="rounded-full border border-dashed border-stone-300 px-3 py-1.5 text-sm text-stone-600 hover:border-emerald-500 hover:text-emerald-700 disabled:opacity-40"
                        >
                          ＋ {t}
                        </button>
                      ))}
                  </div>
                  {tags.length >= limit && <p className="mt-2 text-xs text-stone-500">{limit}개를 다 채웠어요. 바꾸려면 위에서 ✕로 먼저 빼세요.</p>}
                </div>
              )}
              <p className="mt-4 text-xs text-stone-500">
                {volume ? "네이버 월간 검색수를 참고해 골랐어요." : "실제 검색량은 확인하지 않은 AI 추천이에요. 설정에서 네이버 검색광고 키를 연결하면 검색량을 참고해 골라요."}
              </p>
              {tips.length > 0 && (
                <ul className="mt-5 space-y-1.5 rounded-xl border border-amber-100 bg-amber-50/80 p-4 text-xs text-amber-950">
                  {tips.map((t) => (
                    <li key={t} className="flex gap-2">
                      <span className="text-amber-500">✦</span>
                      {t}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
