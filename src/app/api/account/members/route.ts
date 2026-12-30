import { AccountError, approveAccount, deleteAccount, isAdminAccount, isPending, listAccounts } from "@/server/member/accounts";
import { membersOn } from "@/server/member/context";
import { currentAccount } from "@/server/member/request";

const fail = (error: string, status: number) => Response.json({ error }, { status });

async function admin() {
  if (!membersOn()) return null;
  const me = await currentAccount();
  return me && isAdminAccount(me) ? me : null;
}

/** GET → 승인을 기다리는 회원 (관리자만) */
export async function GET() {
  if (!(await admin())) return Response.json({ pending: null }); // 관리자가 아니면 카드를 그리지 않는다
  const pending = (await listAccounts()).filter(isPending).map((a) => ({ id: a.id, email: a.email, createdAt: a.createdAt }));
  return Response.json({ pending: pending.sort((a, b) => a.createdAt.localeCompare(b.createdAt)) });
}

/** POST { id, action: approve | reject } → 승인하거나, 거절하면 그 가입을 지운다 */
export async function POST(req: Request) {
  if (!(await admin())) return fail("관리자만 할 수 있어요.", 403);
  const { id, action } = ((await req.json().catch(() => null)) ?? {}) as { id?: unknown; action?: unknown };
  if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) return fail("없는 회원이에요.", 400);
  const target = (await listAccounts()).find((a) => a.id === id);
  if (!target || !isPending(target)) return fail("승인을 기다리는 회원이 아니에요.", 400);
  try {
    if (action === "approve") await approveAccount(id);
    else if (action === "reject") await deleteAccount(id);
    else return fail("알 수 없는 요청", 400);
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof AccountError) return fail(err.message, 400);
    throw err;
  }
}
