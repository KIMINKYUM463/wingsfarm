import { saveMemberKeys } from "@/server/member/accounts";
import { env, membersOn } from "@/server/member/context";
import { withMember } from "@/server/member/request";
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
  /** 쿠팡·네이버에 등록할 서버 공인 IP (운영자가 SERVER_IP로 알려 준 경우) */
  serverIp?: string;
};

/** 배포 서버에서는 남이 키를 바꾸지 못하게 막고, 내 PC의 개발 서버(npm run dev)에서만 저장을 허용한다 */
const canEdit = () => membersOn() || process.env.NODE_ENV === "development" && !process.env.VERCEL;

/** 키 값은 절대 내보내지 않고, 설정 여부만 알려준다 */
export const GET = withMember(() => {
  const has = (keys: readonly string[]) => keys.every((k) => Boolean(env(k)?.trim()));
  const status = Object.fromEntries(Object.entries(ENV_GROUPS).map(([group, keys]) => [group, !(membersOn() && SERVER_ONLY_GROUPS.has(group)) && has(keys)])) as Record<GroupKey, boolean>;
  const body: HealthResponse = { ...status, textModel: OPENAI_MODEL, imageModel: OPENAI_IMAGE_MODEL, editable: canEdit(), members: membersOn(), serverIp: (membersOn() && process.env.SERVER_IP?.trim()) || undefined };
  return Response.json(body);
});

/** { values: { OPENAI_API_KEY: "..." } } → .env.local(회원 웹사이트면 내 회원 정보)에 저장하고 바로 적용. 빈 값은 건너뜀 */
export const POST = withMember(async (request: Request) => {
  if (!canEdit()) return Response.json({ error: "배포 서버에서는 화면에서 키를 바꿀 수 없습니다. 환경변수로 설정하세요." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as { values?: Record<string, unknown> } | null;
  const values: Record<string, string> = {};
  for (const [key, raw] of Object.entries(body?.values ?? {})) {
    if (!(membersOn() ? MEMBER_ENV_KEYS : EDITABLE_ENV_KEYS).has(key)) return Response.json({ error: `저장할 수 없는 항목: ${key}` }, { status: 400 });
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

  const root = process.cwd();
  const file = path.join(root, ".env.local");
  // .env.local이 없으면 설명 주석이 달린 .env.example을 바탕으로 만든다
  const current = await readFile(file, "utf8").catch(() => readFile(path.join(root, ".env.example"), "utf8").catch(() => ""));
  await writeFile(file, upsertEnv(current, values), "utf8");
  Object.assign(process.env, values); // 서버 재시작 없이 바로 적용
  return GET();
});
