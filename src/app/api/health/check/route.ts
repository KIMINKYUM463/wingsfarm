import { ENV_GROUPS, SERVER_ONLY_GROUPS } from "@/lib/envFile";
import { checkKey } from "@/server/keyCheck";
import { env, isAdmin, membersOn, ownEnv } from "@/server/member/context";
import { withMember } from "@/server/member/request";

export const dynamic = "force-dynamic";

/** { groups: ["coupangWing", …] } → 넣은 키가 실제로 통하는지 확인. 키가 안 들어 있는 묶음은 건너뛴다 */
export const POST = withMember(async (req: Request) => {
  const body = (await req.json().catch(() => null)) as { groups?: unknown } | null;
  const groups = (Array.isArray(body?.groups) ? body.groups : [])
    .filter((g): g is keyof typeof ENV_GROUPS => typeof g === "string" && Object.hasOwn(ENV_GROUPS, g))
    .filter((g) => !(membersOn() && SERVER_ONLY_GROUPS.has(g)) && ENV_GROUPS[g].every((k) => (isAdmin() ? env(k) : ownEnv(k))?.trim()));
  if (!groups.length) return Response.json({ error: "확인할 키가 없어요. 먼저 키를 넣어 주세요." }, { status: 400 });
  return Response.json({ results: await Promise.all(groups.slice(0, 5).map(checkKey)) });
});
