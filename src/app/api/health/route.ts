import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { OPENAI_IMAGE_MODEL, OPENAI_MODEL } from "@/lib/server/openai";
import { EDITABLE_ENV_KEYS, ENV_GROUPS, upsertEnv } from "@/lib/envFile";

type GroupKey = keyof typeof ENV_GROUPS;

export type HealthResponse = Record<GroupKey, boolean> & {
  textModel: string;
  imageModel: string;
  /** 화면에서 키를 입력·저장할 수 있는지 (내 PC 개발 서버에서만) */
  editable: boolean;
};

/** 배포 서버에서는 남이 키를 바꾸지 못하게 막고, 내 PC의 개발 서버(npm run dev)에서만 저장을 허용한다 */
const canEdit = () => process.env.NODE_ENV === "development" && !process.env.VERCEL;

/** 키 값은 절대 내보내지 않고, 설정 여부만 알려준다 */
export function GET() {
  const has = (keys: readonly string[]) => keys.every((k) => Boolean(process.env[k]?.trim()));
  const status = Object.fromEntries(Object.entries(ENV_GROUPS).map(([group, keys]) => [group, has(keys)])) as Record<GroupKey, boolean>;
  const body: HealthResponse = { ...status, textModel: OPENAI_MODEL, imageModel: OPENAI_IMAGE_MODEL, editable: canEdit() };
  return Response.json(body);
}

/** { values: { OPENAI_API_KEY: "..." } } → .env.local에 저장하고 바로 적용. 빈 값은 건너뜀 */
export async function POST(request: Request) {
  if (!canEdit()) return Response.json({ error: "배포 서버에서는 화면에서 키를 바꿀 수 없습니다. 환경변수로 설정하세요." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as { values?: Record<string, unknown> } | null;
  const values: Record<string, string> = {};
  for (const [key, raw] of Object.entries(body?.values ?? {})) {
    if (!EDITABLE_ENV_KEYS.has(key)) return Response.json({ error: `저장할 수 없는 항목: ${key}` }, { status: 400 });
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) continue;
    if (/\s/.test(value)) return Response.json({ error: `${key}: 공백·줄바꿈은 넣을 수 없습니다.` }, { status: 400 });
    values[key] = value;
  }
  if (!Object.keys(values).length) return Response.json({ error: "입력한 값이 없습니다." }, { status: 400 });

  const root = process.cwd();
  const file = path.join(root, ".env.local");
  // .env.local이 없으면 설명 주석이 달린 .env.example을 바탕으로 만든다
  const current = await readFile(file, "utf8").catch(() => readFile(path.join(root, ".env.example"), "utf8").catch(() => ""));
  await writeFile(file, upsertEnv(current, values), "utf8");
  Object.assign(process.env, values); // 서버 재시작 없이 바로 적용
  return GET();
}
