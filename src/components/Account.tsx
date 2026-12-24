"use client";

import { errorMessage } from "@/lib/http";
import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, Field, TextInput } from "@/components/ui";

const post = async (body: Record<string, string>) => {
  const res = await fetch("/api/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "처리하지 못했어요.");
};

type Me = { email: string; passwordLogin?: boolean };

/** 로그인한 계정. 회원 웹사이트가 아니면 null. 로그인이 끊겼으면 로그인 화면으로 */
export function useAccount() {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    fetch("/api/account")
      .then(async (res) => {
        if (res.status === 401) return window.location.replace("/login");
        const data = (await res.json()) as Partial<Me>;
        setMe(data.email ? { ...data, email: data.email } : null);
      })
      .catch(() => {});
  }, []);
  return me;
}

const logout = () => post({ action: "logout" }).then(() => window.location.replace("/login"), (e: Error) => alert(errorMessage(e, "처리하지 못했어요.")));

export function AccountLine() {
  const me = useAccount();
  if (!me) return <div className="mt-auto" />;
  return (
    <div className="mt-auto flex items-center justify-between gap-2 border-t border-stone-100 px-3 pt-3 text-sm">
      <span className="truncate text-stone-600" title={me.email}>
        {me.email}
      </span>
      <button type="button" onClick={logout} className="shrink-0 font-semibold text-stone-500 hover:text-stone-900">
        로그아웃
      </button>
    </div>
  );
}

export function AccountCard() {
  const me = useAccount();
  const [mode, setMode] = useState<"password" | "delete" | null>(null);
  const [password, setPassword] = useState("");
  const [next, setNext] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  if (!me) return null;

  const open = (m: typeof mode) => {
    setMode(m);
    setPassword("");
    setNext("");
    setNotice("");
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!mode || (mode === "delete" && !confirm("키·상세페이지·주문 기록이 모두 지워지고 되돌릴 수 없어요. 탈퇴할까요?"))) return;
    setBusy(true);
    try {
      await post({ action: mode, password, next });
      if (mode === "delete") return window.location.replace("/login");
      open(null);
      setNotice("비밀번호를 바꿨어요. 다른 기기는 모두 로그아웃됐어요.");
    } catch (err) {
      setNotice(errorMessage(err, "처리하지 못했어요."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="내 계정" className="lg:col-span-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-sm font-semibold text-stone-800">{me.email}</span>
        {!me.passwordLogin && (
          <Button variant="secondary" onClick={() => open("password")}>
            비밀번호 바꾸기
          </Button>
        )}
        <Button variant="secondary" onClick={logout}>
          로그아웃
        </Button>
        {!me.passwordLogin && (
          <Button variant="ghost" onClick={() => open("delete")}>
            탈퇴
          </Button>
        )}
      </div>
      {mode && (
        <form onSubmit={submit} className="mt-4 grid max-w-md gap-3">
          <Field label="지금 비밀번호">
            <TextInput type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {mode === "password" && (
            <Field label="새 비밀번호 (10자 이상)">
              <TextInput type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
            </Field>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy || !password || (mode === "password" && next.length < 10)}>
              {mode === "password" ? "바꾸기" : "탈퇴하고 모두 지우기"}
            </Button>
            <Button variant="secondary" onClick={() => open(null)}>
              취소
            </Button>
          </div>
        </form>
      )}
      {notice && (
        <p role="status" className="mt-3 text-sm text-stone-600">
          {notice}
        </p>
      )}
    </Card>
  );
}
