"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui";
import type { MarketingResult } from "@/lib/marketingAi";
import { THREADS_MAX, threadsLength } from "@/lib/threadsText";
import { getSession, setSession, useMarketingSession, type ThreadsPosting } from "@/store/marketingSession";

type Threads = Extract<MarketingResult, { format: "threads" }>;

async function send(path: string, body: object) {
  const res = await fetch(`/api/publish/threads/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? "쓰레드에 올리지 못했어요."), { container: data.container as string | undefined });
  return data;
}

/** 글을 첫 글부터 차례로 올린다. 중간에 멈추면 멈춘 글부터 이어서 올린다. */
async function publish(data: Threads) {
  const { run } = getSession();
  const set = (patch: Partial<ThreadsPosting>) => getSession().run === run && setSession((s) => ({ threads: { ...s.threads, ...patch } }));
  const ids = [...getSession().threads.ids];
  let container = getSession().threads.container;
  set({ busy: true, error: "" });
  try {
    const { username } = await send("me", {});
    const left = data.posts.length - ids.length;
    if (!window.confirm(`@${username} 쓰레드 계정에 글 ${left}개를 공개로 올릴까요?`)) return;
    for (let i = ids.length; i < data.posts.length; i++) {
      const done = await send("post", { text: data.posts[i].text, replyTo: ids.at(-1), topic: i === 0 ? data.hashtags[0] : undefined, container });
      ids.push(done.id);
      container = undefined;
      set({ ids: [...ids], container, ...(i === 0 ? { url: done.url } : {}) });
    }
  } catch (e) {
    const err = e as Error & { container?: string };
    // 응답이 끊긴 경우엔 앞서 받은 container를 그대로 둔다
    set({ error: err.message, container: err.container ?? container });
  } finally {
    set({ busy: false });
  }
}

export function ThreadsPublish({ data }: { data: Threads }) {
  const { ids, busy, error, url } = useMarketingSession((s) => s.threads);
  const total = data.posts.length;
  const done = ids.length === total;
  const tooLong = data.posts.some((p) => !p.text.trim() || threadsLength(p.text) > THREADS_MAX);

  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm leading-relaxed text-stone-600">
          {done ? (
            <b className="text-emerald-700">✓ 글 {total}개를 모두 올렸어요</b>
          ) : busy ? (
            <>
              올리는 중… {ids.length}/{total}
              <br />
              끝날 때까지 이 창을 열어 두세요.
            </>
          ) : (
            <>
              첫 글에 나머지 글이 이어서 달려요.
              <br />
              올린 뒤에는 여기서 고칠 수 없으니 먼저 확인하세요.
            </>
          )}
        </p>
        <span className="flex items-center gap-2">
          {url && (
            <a href={url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-emerald-700 underline">
              올린 글 보기
            </a>
          )}
          {!done && (
            <Button disabled={busy || tooLong} onClick={() => void publish(data)}>
              {busy ? "올리는 중…" : ids.length ? `${ids.length + 1}번 글부터 이어서 올리기` : "쓰레드에 바로 올리기"}
            </Button>
          )}
        </span>
      </div>
      {tooLong && !done && <p className="mt-2 text-sm text-rose-600">비어 있거나 {THREADS_MAX}자가 넘는 글을 고쳐 주세요.</p>}
      {error && (
        <p className="mt-2 text-sm text-rose-600">
          {error}
          {error.includes("토큰") && (
            <Link href="/settings" className="ml-2 font-semibold underline">
              설정 열기
            </Link>
          )}
        </p>
      )}
    </div>
  );
}
