import { adProblem } from "@/lib/searchAd";
import { createSearchAd, NaverApiError, searchAdCredentials, searchAdGroups } from "@/lib/server/naver";
import { ownEnv } from "@/server/member/context";
import { withMember } from "@/server/member/request";

export const dynamic = "force-dynamic";

const NO_KEY = "내 API 키에서 네이버 검색광고 키 3개를 먼저 넣어 주세요.";
const fail = (err: unknown) =>
  Response.json({ error: err instanceof NaverApiError ? err.userMessage : `네이버 검색광고: ${err instanceof Error ? err.message : err}` }, { status: 502 });

/** 파워링크 광고그룹 목록 */
export const GET = withMember(async () => {
  const creds = searchAdCredentials(ownEnv);
  if (!creds) return Response.json({ error: NO_KEY }, { status: 400 });
  try {
    return Response.json({ groups: await searchAdGroups(creds) });
  } catch (err) {
    return fail(err);
  }
});

/** { group, headline, description, url } → 소재 하나를 꺼진 상태로 등록 */
export const POST = withMember(async (req: Request) => {
  const creds = searchAdCredentials(ownEnv);
  if (!creds) return Response.json({ error: NO_KEY }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const [group, headline, description, url] = ["group", "headline", "description", "url"].map((k) => String(body[k] ?? "").trim());
  const problem = /^[\w-]{1,80}$/.test(group) ? adProblem({ headline, description, url }) : "광고그룹을 골라 주세요.";
  if (problem) return Response.json({ error: problem }, { status: 400 });
  try {
    return Response.json({ id: await createSearchAd(creds, { group, headline, description, url }) });
  } catch (err) {
    return fail(err);
  }
});
