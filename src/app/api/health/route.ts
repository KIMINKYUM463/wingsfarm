import { saveMemberKeys } from "@/server/member/accounts";
import { env, isAdmin, keysEditable, membersOn, ownEnv, passwordLogin, sharedReady } from "@/server/member/context";
import { withMember } from "@/server/member/request";
import { saveGeminiApiKey } from "@/server/lever/settings";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { OPENAI_IMAGE_MODEL, OPENAI_MODEL } from "@/lib/server/openai";
import { EDITABLE_ENV_KEYS, ENV_GROUPS, isPublicSupabaseKey, MEMBER_ENV_KEYS, PUBLIC_SUPABASE_KEY_MESSAGE, SERVER_ONLY_GROUPS, upsertEnv } from "@/lib/envFile";

type GroupKey = keyof typeof ENV_GROUPS;

export type HealthResponse = Record<GroupKey, boolean> & {
  textModel: string;
  imageModel: string;
  /** 화면에서 키를 입력·저장할 수 있는지 (내 PC 개발 서버, 또는 회원 웹사이트) */
  editable: boolean;
  /** 회원 웹사이트: 키가 회원별로 저장된다 */
  members: boolean;
  /** 가입 없이 비밀번호로만 들어오는 방식 */
  passwordLogin: boolean;
  /** 쿠팡·네이버에 등록할 서버 공인 IP (운영자가 SERVER_IP로 알려 준 경우) */
  serverIp?: string;
  /** 넣은 키를 알아볼 끝 4자리 (고칠 수 있는 사람에게만) */
  hints: Record<string, string>;
  /** 서버가 무료로 같이 쓰게 해 주는 묶음 — 사용자는 안 넣어도 된다 */
  shared: GroupKey[];
  /** 관리자 모드가 켜진 계정인지 */
  admin: boolean;
  /** 관리자가 지금 회사 키로 쓰고 있는 묶음 */
  company: GroupKey[];
};

/** 짧은 값은 끝자리만으로도 많이 드러나므로 넣었다는 표시만 */
const hint = (value: string) => (value.length >= 16 ? `••••${value.slice(-4)}` : "••••");

/** 키 값은 내보내지 않는다. 설정 여부와, 고칠 수 있는 사람에게만 끝 4자리를 알려준다 */
export const GET = withMember(() => {
  // 저장소·비밀번호 잠금은 서비스 키가 아니라 서버 설정이라 서버에서 바로 읽는다
  const has = (group: string, keys: readonly string[]) => keys.every((k) => Boolean((SERVER_ONLY_GROUPS.has(group) ? process.env[k] : isAdmin() ? env(k) : ownEnv(k))?.trim()));
  const own = (keys: readonly string[]) => keys.every((k) => Boolean(ownEnv(k)?.trim()));
  const status = Object.fromEntries(Object.entries(ENV_GROUPS).map(([group, keys]) => [group, !(membersOn() && SERVER_ONLY_GROUPS.has(group)) && has(group, keys)])) as Record<GroupKey, boolean>;
  const hints: Record<string, string> = {};
  if (keysEditable())
    for (const k of membersOn() ? MEMBER_ENV_KEYS : EDITABLE_ENV_KEYS) {
      const value = ownEnv(k)?.trim();
      if (value) hints[k] = hint(value);
    }
  const company = isAdmin() ? (Object.keys(ENV_GROUPS) as GroupKey[]).filter((g) => status[g] && !own(ENV_GROUPS[g])) : [];
  const body: HealthResponse = { ...status, textModel: OPENAI_MODEL, imageModel: OPENAI_IMAGE_MODEL, editable: keysEditable(), hints, shared: sharedReady(), admin: isAdmin(), company, members: membersOn(), passwordLogin: passwordLogin(), serverIp: (membersOn() && process.env.SERVER_IP?.trim()) || undefined };
  return Response.json(body);
});

/** { values: { OPENAI_API_KEY: "..." }, remove: ["PEXELS_API_KEY"] } → .env.local(회원 웹사이트면 내 회원 정보)에 저장하고 바로 적용. 빈 값은 건너뛰고, 지울 키는 remove로 받는다 */
export const POST = withMember(async (request: Request) => {
  if (!keysEditable()) return Response.json({ error: "배포 서버에서는 화면에서 키를 바꿀 수 없습니다. 환경변수로 설정하세요." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as { values?: Record<string, unknown>; remove?: unknown } | null;
  const allowed = membersOn() ? MEMBER_ENV_KEYS : EDITABLE_ENV_KEYS;
  const values: Record<string, string> = {};
  for (const key of Array.isArray(body?.remove) ? body.remove : []) {
    if (typeof key !== "string" || !allowed.has(key)) return Response.json({ error: "지울 수 없는 항목이에요." }, { status: 400 });
    values[key] = "";
  }
  for (const [key, raw] of Object.entries(body?.values ?? {})) {
    if (!allowed.has(key)) return Response.json({ error: `저장할 수 없는 항목: ${key}` }, { status: 400 });
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) continue;
    if (/\s/.test(value)) return Response.json({ error: `${key}: 공백·줄바꿈은 넣을 수 없습니다.` }, { status: 400 });
    if (value.length > 2000) return Response.json({ error: `${key}: 너무 깁니다.` }, { status: 400 });
    if (key === "SUPABASE_SERVICE_ROLE_KEY" && isPublicSupabaseKey(value)) return Response.json({ error: PUBLIC_SUPABASE_KEY_MESSAGE }, { status: 400 });
    values[key] = value;
  }
  if (!Object.keys(values).length) return Response.json({ error: "입력한 값이 없습니다." }, { status: 400 });

  if (membersOn()) {
    await saveMemberKeys(values);
    return GET();
  }

  // 예전에 상세페이지 화면에서 따로 넣은 Gemini 키가 새 키를 가리지 않게 지운다
  if ("GEMINI_API_KEY" in values) await saveGeminiApiKey(null);

  const root = process.cwd();
  const file = path.join(root, ".env.local");
  // .env.local이 없으면 설명 주석이 달린 .env.example을 바탕으로 만든다
  const current = await readFile(file, "utf8").catch(() => readFile(path.join(root, ".env.example"), "utf8").catch(() => ""));
  await writeFile(file, upsertEnv(current, values), "utf8");
  Object.assign(process.env, values); // 서버 재시작 없이 바로 적용
  return GET();
});
