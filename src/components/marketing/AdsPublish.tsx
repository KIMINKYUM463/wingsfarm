"use client";

import { useState } from "react";
import { Button, TextInput } from "@/components/ui";
import { AD_LIMIT, adProblem, type AdGroup } from "@/lib/searchAd";
import { getSession, setSession, useMarketingSession, type Posting } from "@/store/marketingSession";
import { PostError, usePostingGuard } from "./studioUi";

type Row = { headline: string; description: string };
const rowKey = (r: Row) => `${r.headline.trim()}\n${r.description.trim()}`;

async function call(body?: object) {
  const res = await fetch("/api/ads/search", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "네이버 검색광고에 연결하지 못했어요.");
  return data;
}

/** 파워링크 소재(제목+설명)를 꺼진 상태로 등록한다. 켜는 것은 판매자가 네이버에서 한다 */
export function AdsPublish({ headlines, descriptions }: { headlines: string[]; descriptions: string[] }) {
  const { busy, error, done } = useMarketingSession((s) => s.posting);
  usePostingGuard(busy);
  const [groups, setGroups] = useState<AdGroup[] | null>(null);
  const [groupId, setGroupId] = useState("");
  const [url, setUrl] = useState("");
  const [rows, setRows] = useState<Row[]>(() => headlines.slice(0, 3).map((headline, i) => ({ headline, description: descriptions[i % descriptions.length] ?? "" })));

  const set = (patch: Partial<Posting>) => setSession((s) => ({ posting: { ...s.posting, ...patch } }));
  const pick = (id: string, list = groups ?? []) => {
    setGroupId(id);
    setUrl(list.find((g) => g.id === id)?.site ?? "");
  };
  const open = async () => {
    set({ busy: true, error: "" });
    try {
      const { groups: list } = (await call()) as { groups: AdGroup[] };
      setGroups(list);
      if (list.length) pick(list[0].id, list);
    } catch (e) {
      set({ error: (e as Error).message });
    } finally {
      set({ busy: false });
    }
  };

  const left = rows.filter((r) => !done.includes(rowKey(r)));
  const problems = left.map((r) => adProblem({ ...r, url }));
  const duplicate = new Set(rows.map(rowKey)).size !== rows.length;

  const register = async () => {
    const group = groups?.find((g) => g.id === groupId);
    if (!group || !window.confirm(`‘${group.campaign} › ${group.name}’에 광고 문구 ${left.length}개를 꺼진 상태로 등록할까요?`)) return;
    set({ busy: true, error: "" });
    try {
      for (const row of left) {
        await call({ group: groupId, url, ...row });
        set({ done: [...getSession().posting.done, rowKey(row)] });
      }
    } catch (e) {
      set({ error: e instanceof TypeError ? "서버와 연결이 끊겼어요. 등록됐을 수 있으니 네이버 광고 화면에서 먼저 확인해 주세요." : (e as Error).message });
    } finally {
      set({ busy: false });
    }
  };

  const edit = (i: number, patch: Partial<Row>) => setRows((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const count = (text: string, max: number) => <span className={`shrink-0 text-xs tabular-nums ${[...text.trim()].length > max ? "font-bold text-rose-600" : "text-stone-400"}`}>{[...text.trim()].length}/{max}</span>;

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm leading-relaxed text-stone-600">
          <b className="text-stone-800">네이버 파워링크에 등록</b>
          <br />
          꺼진 상태로 등록돼 광고비가 나가지 않아요.
        </p>
        {!groups && (
          <Button disabled={busy} onClick={() => void open()}>
            {busy ? "불러오는 중…" : "광고그룹 불러오기"}
          </Button>
        )}
      </div>

      {groups?.length === 0 && (
        <p className="mt-3 text-sm leading-relaxed text-amber-800">
          파워링크 광고그룹이 없어요.
          <br />
          네이버 검색광고에서 파워링크 캠페인과 광고그룹을 먼저 만든 뒤 다시 열어 주세요.
        </p>
      )}

      {groups && groups.length > 0 && (
        <div className="mt-4 space-y-3">
          <label className="block text-sm font-semibold text-stone-700">
            광고그룹
            <select
              value={groupId}
              disabled={busy || done.length > 0}
              onChange={(e) => pick(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-normal"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.campaign} › {g.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-semibold text-stone-700">
            누르면 열리는 주소
            <TextInput value={url} disabled={busy} placeholder="https://smartstore.naver.com/내상점/products/…" onChange={(e) => setUrl(e.target.value)} className="mt-1 font-normal" />
          </label>
          {rows.map((r, i) => {
            const registered = done.includes(rowKey(r));
            return (
              <div key={i} className="space-y-2 rounded-xl bg-stone-50 p-3">
                <div className="flex items-center justify-between text-xs font-bold text-stone-500">
                  <span>문구 {i + 1}</span>
                  {registered ? (
                    <span className="text-emerald-700">✓ 등록함</span>
                  ) : (
                    rows.length > 1 && (
                      <button type="button" disabled={busy} onClick={() => setRows((list) => list.filter((_, j) => j !== i))} className="font-semibold text-stone-400 hover:text-rose-600">
                        빼기
                      </button>
                    )
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <TextInput aria-label={`문구 ${i + 1} 제목`} value={r.headline} disabled={busy || registered} onChange={(e) => edit(i, { headline: e.target.value })} />
                  {count(r.headline, AD_LIMIT.headline)}
                </div>
                <div className="flex items-center gap-2">
                  <TextInput aria-label={`문구 ${i + 1} 설명`} value={r.description} disabled={busy || registered} onChange={(e) => edit(i, { description: e.target.value })} />
                  {count(r.description, AD_LIMIT.description)}
                </div>
              </div>
            );
          })}
          {left.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-rose-600">{duplicate ? "같은 문구가 두 번 있어요." : (problems.find(Boolean) ?? "")}</p>
              <Button disabled={busy || duplicate || problems.some(Boolean)} onClick={() => void register()}>
                {busy ? "등록 중…" : `문구 ${left.length}개 꺼진 상태로 등록`}
              </Button>
            </div>
          ) : (
            <p className="text-sm leading-relaxed text-emerald-800">
              <b>✓ 모두 등록했어요 (꺼진 상태)</b>
              <br />
              네이버 검토가 끝나면{" "}
              <a href="https://searchad.naver.com" target="_blank" rel="noreferrer" className="font-semibold underline">
                네이버 검색광고
              </a>
              에서 켜 주세요. 켜면 광고비가 나가요.
            </p>
          )}
        </div>
      )}
      <PostError error={error} />
    </div>
  );
}
