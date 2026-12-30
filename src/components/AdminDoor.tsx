"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useAccount } from "@/components/Account";
import { Button, Field, Modal, TextInput } from "@/components/ui";
import { errorMessage } from "@/lib/http";

const TAPS = 5;
const TAP_GAP_MS = 2000;

/** 화면에 보이지 않는 칸. 이어서 5번 누르면 비밀번호 창이 뜬다. 숨긴 것은 눈에 안 띄게 하려는 것뿐이고, 막는 일은 서버가 한다 */
export function AdminDoor() {
  const me = useAccount();
  const router = useRouter();
  const taps = useRef({ count: 0, at: 0 });
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const tap = () => {
    const now = Date.now();
    const count = now - taps.current.at < TAP_GAP_MS ? taps.current.count + 1 : 1;
    taps.current = { count: count >= TAPS ? 0 : count, at: now };
    if (count < TAPS) return;
    setPassword("");
    setError("");
    setOpen(true);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/account/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "켜지 못했어요.");
      router.push("/keys"); // 켜진 것을 바로 보여 준다
    } catch (err) {
      setError(errorMessage(err, "켜지 못했어요."));
      setBusy(false);
    }
  };

  if (!me || me.passwordLogin) return null; // 비밀번호로 나누는 방식에서는 로그인 화면이 관리자를 가른다
  return (
    <>
      <div aria-hidden="true" onPointerDown={tap} onContextMenu={(e) => e.preventDefault()} className="absolute inset-y-0 right-0 z-10 w-1/3 min-w-40 select-none" style={{ WebkitTapHighlightColor: "transparent" }} />
      <Modal open={open} title="비밀번호" onClose={() => setOpen(false)}>
        <form onSubmit={submit} className="space-y-4">
          <Field label="비밀번호">
            <TextInput type="password" autoFocus autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
          <Button type="submit" disabled={busy || !password.trim()}>
            {busy ? "확인 중…" : "확인"}
          </Button>
        </form>
      </Modal>
    </>
  );
}
