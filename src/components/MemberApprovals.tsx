"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Card } from "@/components/ui";
import { errorMessage } from "@/lib/http";

type Pending = { id: string; email: string; createdAt: string };

/** 관리자에게만 보이는 가입 승인 목록 (관리자가 아니면 아무것도 그리지 않는다) */
export function MemberApprovals() {
  const [list, setList] = useState<Pending[] | null>(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    fetch("/api/account/members")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { pending: Pending[] | null } | null) => setList(data?.pending ?? null))
      .catch(() => setList(null));
  }, []);
  useEffect(load, [load]);

  const act = async (p: Pending, action: "approve" | "reject") => {
    if (action === "reject" && !confirm(`${p.email} 가입을 거절할까요? 그 계정은 지워져요.`)) return;
    setBusy(p.id);
    setNotice("");
    try {
      const res = await fetch("/api/account/members", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: p.id, action }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "처리하지 못했어요.");
      setNotice(action === "approve" ? `${p.email} 승인했어요.` : `${p.email} 가입을 거절했어요.`);
      load();
    } catch (err) {
      setNotice(errorMessage(err, "처리하지 못했어요."));
    } finally {
      setBusy("");
    }
  };

  if (list === null) return null;
  return (
    <Card title={`가입 승인${list.length ? ` (${list.length}명 대기)` : ""}`} className="lg:col-span-2">
      {notice && <p className="mb-3 text-sm text-emerald-700">{notice}</p>}
      {list.length === 0 ? (
        <p className="text-sm text-stone-500">승인을 기다리는 회원이 없어요.</p>
      ) : (
        <ul className="divide-y divide-stone-100">
          {list.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 py-3">
              <span className="mr-auto text-sm">
                <b className="text-stone-800">{p.email}</b>
                <span className="ml-2 text-stone-400">{new Date(p.createdAt).toLocaleString("ko-KR")} 가입</span>
              </span>
              <Button onClick={() => act(p, "approve")} disabled={busy === p.id}>
                승인
              </Button>
              <Button variant="ghost" onClick={() => act(p, "reject")} disabled={busy === p.id}>
                거절
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
