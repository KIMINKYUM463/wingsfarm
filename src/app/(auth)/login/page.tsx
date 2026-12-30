import { connection } from "next/server";
import { cookies } from "next/headers";
import { GATE_COOKIE, appPassword, isValidGate } from "@/lib/server/appAuth";
import { autoSignup, membersOn, passwordLogin, signupCode } from "@/server/member/context";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  await connection(); // 환경변수를 빌드 때가 아니라 요청 때 읽는다
  // 기본 가입 방식: 사이트 비밀번호 → 이메일 로그인 순서
  const gate = !autoSignup() || isValidGate((await cookies()).get(GATE_COOKIE)?.value, appPassword());
  return <LoginForm members={membersOn() && !passwordLogin() && gate} needsCode={Boolean(signupCode())} />;
}
