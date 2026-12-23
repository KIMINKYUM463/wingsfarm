import { connection } from "next/server";
import { membersOn, passwordLogin } from "@/server/member/context";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  await connection(); // 환경변수를 빌드 때가 아니라 요청 때 읽는다
  return <LoginForm members={membersOn() && !passwordLogin()} needsCode={Boolean(process.env.SIGNUP_CODE?.trim())} />;
}
