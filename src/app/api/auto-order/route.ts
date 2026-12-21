import { autoStatus, applyTrackings, orderSheet, resetJob, runCollect, saveSettings } from "@/server/autoOrder/run";

export const dynamic = "force-dynamic";

/** GET /api/auto-order → 설정·진행 상황 (받는 분 정보 없음) */
export function GET() {
  return Response.json(autoStatus());
}

const TIME = /^\d\d:\d\d$/;
const BOX = /^\d{1,20}$/;

/** POST { action } — settings · collect · sheet(boxes?) · tracking(rows) · reset */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    switch (body.action) {
      case "settings": {
        const p = (body.settings ?? {}) as Record<string, unknown>;
        const patch: Record<string, unknown> = {};
        if (typeof p.orderOn === "boolean") patch.orderOn = p.orderOn;
        if (Array.isArray(p.orderTimes)) patch.orderTimes = p.orderTimes.filter((t) => typeof t === "string" && TIME.test(t));
        saveSettings(patch);
        break;
      }
      case "collect":
        return Response.json({ result: await runCollect(), ...autoStatus() });
      case "sheet": {
        // 받는 분 정보가 든 행 — 화면이 바로 엑셀로 만들고, 서버에는 남기지 않는다
        const boxes = Array.isArray(body.boxes) ? body.boxes.map(String).filter((b) => BOX.test(b)) : undefined;
        return Response.json({ sheet: await orderSheet(boxes), ...autoStatus() }, { headers: { "Cache-Control": "no-store" } });
      }
      case "tracking": {
        const rows = (Array.isArray(body.rows) ? body.rows : [])
          .slice(0, 5000)
          .map((r) => r as Record<string, unknown>)
          .map((r) => ({ box: String(r.box ?? ""), courier: String(r.courier ?? "").slice(0, 40), invoice: String(r.invoice ?? "").slice(0, 40) }))
          .filter((r) => BOX.test(r.box) && r.invoice);
        if (!rows.length) return Response.json({ error: "엑셀에서 운송장이 있는 주문을 찾지 못했어요.", ...autoStatus() }, { status: 400 });
        return Response.json({ result: await applyTrackings(rows), ...autoStatus() });
      }
      case "reset": {
        const to = body.to;
        if (to !== "new" && to !== "invoiced") return Response.json({ error: "바꿀 상태가 올바르지 않아요." }, { status: 400 });
        resetJob(String(body.box ?? ""), to);
        break;
      }
      default:
        return Response.json({ error: "알 수 없는 요청" }, { status: 400 });
    }
    return Response.json(autoStatus());
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err), ...autoStatus() }, { status: 502 });
  }
}
