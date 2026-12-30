"use client";

import Image from "next/image";
import { useState, type FormEvent } from "react";
import { LogoMark } from "@/components/Logo";
import { safeNext } from "@/lib/auth";
import { BRAND_TAGLINE } from "@/lib/brand";

const INPUT =
  "mt-2 w-full rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-base outline-none placeholder:text-white/30 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30";

/** members: 회원 웹사이트(이메일 로그인·가입) / 아니면 비밀번호 하나 */
export function LoginForm({ members, needsCode }: { members: boolean; needsCode: boolean }) {
  const [signUp, setSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [agree, setAgree] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const ready = password.trim() && (!members || (email.trim() && (!signUp || agree)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(members ? "/api/account" : "/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(members ? { action: signUp ? "signup" : "login", email, password, code, agree } : { password }),
      });
      if (res.ok) return window.location.replace(signUp && members ? "/keys" : safeNext(new URLSearchParams(window.location.search).get("next")));
      setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "로그인하지 못했어요.");
      setPassword("");
    } catch {
      setError("서버에 연결하지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4">
      <div className="pointer-events-none absolute -left-24 -top-24 size-96 animate-float rounded-full bg-emerald-500/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 right-0 size-96 animate-float rounded-full bg-sky-400/10 blur-3xl [animation-delay:-6s]" />

      <form onSubmit={submit} className="relative w-full max-w-sm animate-pop-in rounded-3xl border border-white/10 bg-white/5 p-8 shadow-2xl backdrop-blur">
        <div className="flex items-center gap-3">
          <LogoMark size={40} />
          <div>
            <p className="text-xl font-extrabold tracking-tight">
              윙스팜<span className="ml-0.5 bg-linear-to-r from-emerald-300 to-amber-300 bg-clip-text text-transparent">AI</span>
            </p>
            <p className="text-xs text-white/50">{BRAND_TAGLINE}</p>
          </div>
        </div>

        <div className="mt-8 flex items-center gap-3">
          <Image src="/assistant-robot.webp" alt="" width={44} height={44} className="animate-bob rounded-full ring-2 ring-white/60" priority />
          <p className="rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-sm text-stone-800">{!members ? "비밀번호를 입력하면 들어갈 수 있어요." : signUp ? "이메일과 비밀번호만 정하면 돼요." : "이메일로 로그인해 주세요."}</p>
        </div>

        {members && (
          <>
            <label htmlFor="email" className="mt-6 block text-sm font-medium text-white/70">
              이메일
            </label>
            <input id="email" type="email" autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={INPUT} placeholder="name@example.com" />
          </>
        )}

        <label htmlFor="password" className="mt-6 block text-sm font-medium text-white/70">
          비밀번호
        </label>
        <input
          id="password"
          type="password"
          autoFocus={!members}
          autoComplete={signUp ? "new-password" : "current-password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={INPUT}
          placeholder={signUp ? "10자 이상" : "비밀번호"}
        />
        {signUp && needsCode && (
          <>
            <label htmlFor="code" className="mt-4 block text-sm font-medium text-white/70">
              가입 코드
            </label>
            <input id="code" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} className={INPUT} placeholder="운영자에게 받은 코드 (사이트 입장 비밀번호)" />
          </>
        )}
        {signUp && (
          <label className="mt-4 flex items-start gap-2 text-sm leading-relaxed text-white/70">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 size-4 shrink-0 accent-emerald-500" />
            <span>
              이메일, 내가 넣은 API 키, 작업 결과를 이 서버에 저장하는 데 동의해요.
              <br />
              키는 암호화해서 보관하고, 탈퇴하면 모두 지워요.
            </span>
          </label>
        )}
        {error && <p role="alert" className="mt-2 text-sm text-rose-300">{error}</p>}

        <button
          type="submit"
          disabled={busy || !ready}
          className="mt-5 w-full rounded-xl bg-emerald-500 py-3 font-semibold text-[#07140f] transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "확인 중…" : signUp ? "가입하고 시작하기" : members ? "로그인" : "들어가기"}
        </button>
        {members && (
          <button
            type="button"
            onClick={() => {
              setSignUp(!signUp);
              setError("");
            }}
            className="mt-4 w-full text-center text-sm font-semibold text-emerald-300 hover:text-emerald-200"
          >
            {signUp ? "이미 가입했어요 → 로그인" : "처음이에요 → 회원가입"}
          </button>
        )}
        <p className="mt-4 text-center text-xs text-white/40">한 번 들어오면 이 브라우저에서 30일 동안 유지돼요.</p>
      </form>
    </main>
  );
}
