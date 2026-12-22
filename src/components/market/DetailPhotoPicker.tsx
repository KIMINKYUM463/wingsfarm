"use client";

import { errorMessage } from "@/lib/http";
import { useState } from "react";
import { Button, Modal } from "@/components/ui";

const API = "/api/lever/functions/v1/projects";
type Page = { id: string; title: string; thumbnailUrl: string | null };

async function load<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const json = (await res.json().catch(() => ({}))) as { data?: T; message?: string };
  if (!res.ok || !json.data) throw new Error(json.message ?? "불러오지 못했어요.");
  return json.data;
}

const errorText = (e: unknown) => (errorMessage(e, "불러오지 못했어요."));

/** 상세페이지를 만들 때 쓴 사진을 골라 넣는 버튼. 고르고 '넣기'를 눌러야 들어간다 */
export function DetailPhotoPicker({ room, onPick }: { room: number; onPick: (files: File[]) => void }) {
  const [open, setOpen] = useState(false);
  const [pages, setPages] = useState<Page[] | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [photos, setPhotos] = useState<string[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const start = () => {
    setOpen(true);
    setPage(null);
    setPages(null);
    setError("");
    load<{ projects: Page[] }>(`${API}?limit=50`).then((d) => setPages(d.projects), (e) => setError(errorText(e)));
  };
  const choose = (p: Page) => {
    setPage(p);
    setPhotos(null);
    setPicked([]);
    setError("");
    load<{ urls: string[] }>(`${API}/${p.id}/photos`).then((d) => setPhotos(d.urls), (e) => setError(errorText(e)));
  };
  const toggle = (url: string) =>
    setPicked((x) => (x.includes(url) ? x.filter((u) => u !== url) : x.length < room ? [...x, url] : x));
  const insert = async () => {
    setBusy(true);
    setError("");
    try {
      const files = await Promise.all(
        picked.map(async (url, i) => {
          const res = await fetch(url);
          if (!res.ok) throw new Error("사진을 불러오지 못했어요.");
          const blob = await res.blob();
          return new File([blob], `photo-${i + 1}.${blob.type.split("/")[1] ?? "jpg"}`, { type: blob.type });
        }),
      );
      onPick(files);
      setOpen(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="secondary" disabled={room < 1} onClick={start}>
        📂 상세페이지에 쓴 사진 불러오기
      </Button>
      <Modal open={open} wide title={page ? page.title : "어느 상세페이지의 사진을 쓸까요?"} onClose={() => setOpen(false)}>
        {error && (
          <p role="alert" className="mb-3 text-sm text-rose-600">
            {error}
          </p>
        )}
        {!page ? (
          <>
            {!pages && !error && <p className="text-sm text-stone-500">불러오는 중…</p>}
            {pages?.length === 0 && <p className="text-sm text-stone-500">아직 만든 상세페이지가 없어요.</p>}
            <ul className="grid gap-2 sm:grid-cols-2">
              {pages?.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => choose(p)} className="flex w-full items-center gap-3 rounded-xl border border-stone-200 p-2 text-left hover:border-emerald-400">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {p.thumbnailUrl ? <img src={p.thumbnailUrl} alt="" className="size-14 shrink-0 rounded-lg object-cover object-top" /> : <span className="size-14 shrink-0 rounded-lg bg-stone-100" />}
                    <span className="truncate text-sm font-semibold text-stone-800">{p.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            {!photos && !error && <p className="text-sm text-stone-500">불러오는 중…</p>}
            {photos?.length === 0 && <p className="text-sm text-stone-500">이 상세페이지에는 불러올 사진이 없어요.</p>}
            {photos && photos.length > 0 && <p className="mb-2 text-sm text-stone-600">넣을 사진을 누르세요. {room}장까지 고를 수 있어요.</p>}
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {photos?.map((url, i) => {
                const order = picked.indexOf(url);
                return (
                  <button
                    key={url}
                    type="button"
                    aria-label={`사진 ${i + 1}`}
                    aria-pressed={order >= 0}
                    onClick={() => toggle(url)}
                    className={`relative aspect-square overflow-hidden rounded-xl border-4 ${order >= 0 ? "border-emerald-500" : "border-transparent hover:border-stone-300"}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt="" loading="lazy" className="size-full object-cover" />
                    {order >= 0 && <span className="absolute left-1 top-1 rounded-full bg-emerald-600 px-2 text-sm font-bold text-white">{order + 1}</span>}
                  </button>
                );
              })}
            </div>
            <div className="sticky -bottom-6 mt-4 flex justify-end gap-2 bg-white py-3">
              <Button variant="secondary" onClick={() => setPage(null)}>
                ← 다른 상세페이지
              </Button>
              <Button disabled={!picked.length || busy} onClick={insert}>
                {busy ? "넣는 중…" : `${picked.length}장 넣기`}
              </Button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
