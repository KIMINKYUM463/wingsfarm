"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Card } from "@/components/ui";
import { errorMessage } from "@/lib/http";

type Pending = { id: string; email: string; createdAt: string };

/** 관리자에게만 보이는 가입 승인 목록. 체크한 회원만 승인·거절한다 (관리자가 아니면 아무것도 그리지 않는다) */
export function MemberApprovals() {
  const [list, setList] = useState<Pending[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    fetch("/api/account/members")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { pending: Pending[] | null } | null) => {
        setList(data?.pending ?? null);
        setPicked((old) => new Set([...old].filter((id) => data?.pending?.some((p) => p.id === id))));
      })
      .catch(() => setList(null));
  }, []);
  useEffect(load, [load]);

  const toggle = (id: string) =>
    setPicked((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const act = async (action: "approve" | "reject") => {
    const chosen = (list ?? []).filter((p) => picked.has(p.id));
    if (!chosen.length) return;
    if (action === "reject" && !confirm(`${chosen.length}명의 가입을 거절할까요? 그 계정들은 지워져요.`)) return;
    setBusy(true);
    setNotice("");
    const failed: string[] = [];
    // ponytail: 한 명씩 차례로. 대기자가 수백 명이 되면 한 번에 받는 API로 바꾼다
    for (const p of chosen) {
      try {
        const res = await fetch("/api/account/members", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: p.id, action }) });
        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "처리하지 못했어요.");
      } catch (err) {
        failed.push(`${p.email}: ${errorMessage(err, "처리하지 못했어요.")}`);
      }
    }
    const done = chosen.length - failed.length;
    setNotice(`${done}명 ${action === "approve" ? "승인" : "거절"}했어요.${failed.length ? ` 실패 ${failed.length}명 — ${failed.join(" / ")}` : ""}`);
    setBusy(false);
    load();
  };

  if (list === null) return null;
  const allPicked = list.length > 0 && list.every((p) => picked.has(p.id));
  return (
    <Card title={`가입 승인${list.length ? ` (${list.length}명 대기)` : ""}`} className="lg:col-span-2">
      {notice && <p className="mb-3 text-sm text-emerald-700">{notice}</p>}
      {list.length === 0 ? (
        <p className="text-sm text-stone-500">승인을 기다리는 회원이 없어요.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b border-stone-100 pb-3">
            <Button variant="secondary" onClick={() => setPicked(new Set(list.map((p) => p.id)))} disabled={busy || allPicked}>
              전체 선택
            </Button>
            <Button variant="secondary" onClick={() => setPicked(new Set())} disabled={busy || picked.size === 0}>
              전체 선택 해제
            </Button>
            <span className="mr-auto text-sm text-stone-500">{picked.size}명 선택</span>
            <Button onClick={() => act("approve")} disabled={busy || picked.size === 0}>
              {busy ? "처리 중…" : "선택 승인"}
            </Button>
            <Button variant="ghost" onClick={() => act("reject")} disabled={busy || picked.size === 0}>
              선택 거절
            </Button>
          </div>
          <ul className="divide-y divide-stone-100">
            {list.map((p) => (
              <li key={p.id}>
                <label className="flex cursor-pointer items-center gap-3 py-3 text-sm">
                  <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} disabled={busy} className="size-4 accent-emerald-600" />
                  <b className="text-stone-800">{p.email}</b>
                  <span className="text-stone-400">{new Date(p.createdAt).toLocaleString("ko-KR")} 가입</span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
