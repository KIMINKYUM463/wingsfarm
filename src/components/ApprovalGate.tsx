"use client";

import { useEffect, useState, type ReactNode } from "react";

/** 가입했지만 관리자 승인 전이면 화면 대신 안내를 보여 준다 (막는 일은 서버 API가 한다) */
export function ApprovalGate({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/account")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { pending?: boolean; email?: string } | null) => data?.pending && setPending(data.email ?? ""))
      .catch(() => {});
  }, []);
  if (pending === null) return <>{children}</>;
  const logout = () =>
    fetch("/api/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "logout" }) }).finally(() => window.location.replace("/login"));
  return (
    <div className="mx-auto mt-16 max-w-md rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
      <p className="text-4xl">⏳</p>
      <h1 className="mt-4 text-xl font-bold text-stone-900">관리자 승인을 기다리고 있어요</h1>
      <p className="mt-3 text-sm leading-relaxed text-stone-600">
        <b>{pending}</b> 계정으로 가입했어요. 운영자가 승인하면 바로 쓸 수 있어요.
        <br />
        승인된 뒤에는 이 화면을 새로고침해 주세요.
      </p>
      <div className="mt-6 flex justify-center gap-2">
        <button type="button" onClick={() => window.location.reload()} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
          새로고침
        </button>
        <button type="button" onClick={logout} className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-semibold text-stone-600 hover:bg-stone-50">
          로그아웃
        </button>
      </div>
    </div>
  );
}
