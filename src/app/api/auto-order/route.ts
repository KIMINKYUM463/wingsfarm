import { withMember } from "@/server/member/request";
import { submitTurnup } from "@/server/b2b/run";
import { autoStatus, applyTrackings, hideJob, orderSheet, resetJob, runCollect, saveSettings } from "@/server/autoOrder/run";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** GET /api/auto-order → 설정·진행 상황 (받는 분 정보 없음) */
export const GET = withMember(async () => {
  try {
    return Response.json(await autoStatus());
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
});

const TIME = /^\d\d:\d\d$/;
const BOX = /^\d{1,20}$/;

/** POST { action } — settings · collect · sheet(box?) · tracking(rows) · reset · hide */
export const POST = withMember(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    switch (body.action) {
      case "settings": {
        const p = (body.settings ?? {}) as Record<string, unknown>;
        const patch: Record<string, unknown> = {};
        if (typeof p.orderOn === "boolean") patch.orderOn = p.orderOn;
        if (typeof p.turnupOn === "boolean") patch.turnupOn = p.turnupOn;
        if (Array.isArray(p.orderTimes)) patch.orderTimes = p.orderTimes.filter((t) => typeof t === "string" && TIME.test(t));
        await saveSettings(patch);
        break;
      }
      case "collect": {
        const result: Record<string, unknown> = await runCollect();
        // 턴업팜 자동 발주를 켰으면 모은 주문을 바로 발주
        if ((await autoStatus()).settings.turnupOn) result.turnup = await submitTurnup().catch((err) => ({ error: err instanceof Error ? err.message : String(err) }));
        return Response.json({ result, ...(await autoStatus()) });
      }
      case "sheet": {
        // 받는 분 정보가 든 행 — 화면이 바로 엑셀로 만들고, 서버에는 남기지 않는다
        const box = body.box === undefined ? undefined : [String(body.box)];
        return Response.json({ sheet: await orderSheet(box), ...(await autoStatus()) }, { headers: { "Cache-Control": "no-store" } });
      }
      case "tracking": {
        const rows = (Array.isArray(body.rows) ? body.rows : [])
          .slice(0, 5000)
          .map((r) => r as Record<string, unknown>)
          .map((r) => ({ box: String(r.box ?? ""), courier: String(r.courier ?? "").slice(0, 40), invoice: String(r.invoice ?? "").slice(0, 40), name: String(r.name ?? "").slice(0, 40), phone: String(r.phone ?? "").slice(0, 30), product: String(r.product ?? "").slice(0, 200) }))
          // 주문번호가 숫자가 아니면(어드민플러스 자체 번호 등) 버리고 받는 분으로 찾는다
          .map((r) => (BOX.test(r.box) ? r : { ...r, box: "" }))
          .filter((r) => r.invoice && (r.box || r.name));
        if (!rows.length) return Response.json({ error: "엑셀에서 운송장이 있는 주문을 찾지 못했어요.", ...(await autoStatus()) }, { status: 400 });
        return Response.json({ result: await applyTrackings(rows), ...(await autoStatus()) });
      }
      case "reset": {
        const to = body.to;
        if (to !== "new" && to !== "invoiced") return Response.json({ error: "바꿀 상태가 올바르지 않아요." }, { status: 400 });
        await resetJob(String(body.box ?? ""), to);
        break;
      }
      case "hide":
        await hideJob(String(body.box ?? ""));
        break;
      default:
        return Response.json({ error: "알 수 없는 요청" }, { status: 400 });
    }
    return Response.json(await autoStatus());
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err), ...(await autoStatus().catch(() => ({}))) }, { status: 502 });
  }
});
