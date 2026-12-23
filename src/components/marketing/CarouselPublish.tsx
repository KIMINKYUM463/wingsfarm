"use client";

import { Button } from "@/components/ui";
import { getSession, setSession, useMarketingSession, type Posting } from "@/store/marketingSession";
import { PostError, usePostingGuard } from "./studioUi";

const CAPTION_MAX = 2200;
const TAG_MAX = 30;

async function publish(count: number, render: () => Promise<string[]>, caption: string, ai: boolean) {
  const { run } = getSession();
  const set = (patch: Partial<Posting>) => getSession().run === run && setSession((s) => ({ posting: { ...s.posting, ...patch } }));
  const call = async (path: string, body: BodyInit) => {
    const res = await fetch(`/api/publish/instagram/${path}`, { method: "POST", body });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "인스타에 올리지 못했어요.");
    return data;
  };
  set({ busy: true, error: "" });
  try {
    const { username } = await call("me", "{}");
    if (!window.confirm(`@${username} 인스타 계정에 카드뉴스 ${count}장을 공개로 올릴까요?`)) return;
    const cards = await render();
    const form = new FormData();
    for (const [i, card] of cards.entries()) form.append("image", await (await fetch(card)).blob(), `${i + 1}.jpg`);
    form.set("caption", caption);
    if (ai) form.set("ai", "1");
    const { url } = await call("carousel", form);
    set({ done: ["carousel"], url });
  } catch (e) {
    // 서버와 연결이 끊기면 올라갔는지 알 수 없다
    set({ error: e instanceof TypeError ? "서버와 연결이 끊겼어요. 올라갔을 수 있으니 인스타 앱에서 먼저 확인해 주세요." : (e as Error).message });
  } finally {
    set({ busy: false });
  }
}

interface Props {
  count: number;
  /** 화면에 보이는 카드를 인스타 규격(1080×1350 JPG) 그림으로 만든다 */
  render: () => Promise<string[]>;
  caption: string;
  ai: boolean;
  /** 사진이 없는 장 수 */
  missing: number;
  /** 사진을 만드는 중 */
  waiting: boolean;
}

export function CarouselPublish({ count, render, caption, ai, missing, waiting }: Props) {
  const { busy, error, done, url } = useMarketingSession((s) => s.posting);
  usePostingGuard(busy);
  const length = [...caption].length;
  const tags = (caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
  const problem = length > CAPTION_MAX ? `글이 ${CAPTION_MAX}자를 넘었어요 (${length}자).` : tags > TAG_MAX ? `해시태그는 ${TAG_MAX}개까지예요 (${tags}개).` : "";

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm leading-relaxed text-stone-600">
          {done.length ? (
            <b className="text-emerald-700">✓ 카드뉴스를 올렸어요</b>
          ) : busy ? (
            <>
              올리는 중… 1~2분 걸려요.
              <br />
              끝날 때까지 이 창을 열어 두세요.
            </>
          ) : (
            <>
              아래 카드 {count}장이 보이는 그대로 올라가요.
              {waiting ? (
                <>
                  <br />
                  사진을 다 만들면 올릴 수 있어요.
                </>
              ) : missing > 0 && (
                <>
                  <br />
                  사진 자리 {missing}장은 아직 비어 있어 글만 들어가요.
                </>
              )}
            </>
          )}
        </p>
        <span className="flex items-center gap-2">
          {url && (
            <a href={url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-emerald-700 underline">
              올린 글 보기
            </a>
          )}
          {!done.length && (
            <Button disabled={busy || Boolean(problem) || waiting} onClick={() => void publish(count, render, caption, ai)}>
              {busy ? "올리는 중…" : "인스타에 바로 올리기"}
            </Button>
          )}
        </span>
      </div>
      {problem && !done.length && <p className="mt-2 text-sm text-rose-600">{problem}</p>}
      <PostError error={error} />
    </div>
  );
}
