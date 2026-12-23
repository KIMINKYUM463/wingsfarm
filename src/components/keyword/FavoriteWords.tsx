"use client";

import { useState, type FormEvent } from "react";
import { Button, Card, TextInput } from "@/components/ui";
import { TITLE_PRESETS } from "@/lib/titleMaker";
import { useAppStore } from "@/store/useAppStore";

/** 자주 쓰는 수식어: 평소에는 눌러서 상품명에 넣고, 편집 중에는 눌러서 즐겨찾기에 넣고 뺀다 */
export function FavoriteWords({ picked, onPick }: { picked: string[]; onPick: (word: string) => void }) {
  const favorites = useAppStore((s) => s.favoriteWords);
  const toggleFavorite = useAppStore((s) => s.toggleFavoriteWord);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const add = (e: FormEvent) => {
    e.preventDefault();
    const word = draft.replace(/\s+/g, "");
    if (word && !favorites.includes(word)) toggleFavorite(word);
    setDraft("");
  };

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1.5 text-sm transition ${
      active ? "border-emerald-600 bg-emerald-600 text-white" : "border-stone-200 bg-white text-stone-700 hover:border-emerald-400"
    }`;

  return (
    <Card
      title="자주 쓰는 수식어"
      actions={
        <Button variant={editing ? "primary" : "secondary"} onClick={() => setEditing(!editing)}>
          {editing ? "편집 완료" : "⭐ 즐겨찾기 편집"}
        </Button>
      }
    >
      <div className={`rounded-xl p-4 ${editing ? "bg-amber-50 ring-1 ring-amber-200" : "bg-stone-50"}`}>
        <p className="mb-3 text-sm font-semibold text-stone-800">⭐ 내 즐겨찾기{favorites.length > 0 && ` ${favorites.length}개`}</p>
        {favorites.length ? (
          <div className="flex flex-wrap gap-2">
            {favorites.map((word) =>
              editing ? (
                <button key={word} type="button" aria-label={`${word} 즐겨찾기에서 빼기`} onClick={() => toggleFavorite(word)} className={`${chip(false)} hover:border-rose-400 hover:text-rose-600`}>
                  {word} <span className="ml-1 text-stone-400">✕</span>
                </button>
              ) : (
                <button key={word} type="button" aria-pressed={picked.includes(word)} onClick={() => onPick(word)} className={chip(picked.includes(word))}>
                  {word}
                </button>
              ),
            )}
          </div>
        ) : (
          <p className="text-sm leading-relaxed text-stone-500">
            아직 없어요.
            <br />
            {editing ? "직접 입력하거나 아래 단어를 눌러 추가하세요." : "‘즐겨찾기 편집’을 눌러 자주 쓰는 단어를 모아 두세요."}
          </p>
        )}
        {editing && (
          <form onSubmit={add} className="mt-4 flex gap-2">
            <TextInput maxLength={30} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="직접 입력 (예: 이란산, 특대과)" className="min-w-0 flex-1" />
            <Button type="submit" className="shrink-0" disabled={!draft.trim()}>
              추가
            </Button>
          </form>
        )}
      </div>

      <details open={editing || !favorites.length} className="mt-4">
        <summary className="cursor-pointer text-sm font-medium text-stone-600">{editing ? "단어를 누르면 즐겨찾기에 들어가요" : "기본 수식어 보기"}</summary>
        <div className="mt-4 space-y-4">
          {TITLE_PRESETS.map((group) => (
            <div key={group.category}>
              <p className="mb-2 text-xs font-semibold text-stone-500">{group.category}</p>
              <div className="flex flex-wrap gap-2">
                {group.words.map((word) => {
                  const starred = favorites.includes(word);
                  return editing ? (
                    <button
                      key={word}
                      type="button"
                      aria-pressed={starred}
                      onClick={() => toggleFavorite(word)}
                      className={`rounded-full border px-3 py-1.5 text-sm transition ${starred ? "border-amber-400 bg-amber-50 text-amber-900" : "border-stone-200 bg-white text-stone-600 hover:border-amber-400"}`}
                    >
                      {starred ? "★" : "☆"} {word}
                    </button>
                  ) : (
                    <button key={word} type="button" aria-pressed={picked.includes(word)} onClick={() => onPick(word)} className={chip(picked.includes(word))}>
                      {word}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </details>
    </Card>
  );
}
