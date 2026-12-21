import { autoStatus, payWaiting, resetJob, runInvoice, runOrder, saveSettings, setMatch, supplier } from "@/server/autoOrder/run";

export const dynamic = "force-dynamic";

/** GET /api/auto-order → 설정·상품 연결·진행 상황 (받는 분 정보 없음) */
export function GET() {
  return Response.json(autoStatus());
}

const TIME = /^\d\d:\d\d$/;

/** POST { action, ... } — settings · match · unmatch · search · order · pay · invoice · reset */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    switch (body.action) {
      case "settings": {
        const p = (body.settings ?? {}) as Record<string, unknown>;
        const patch: Record<string, unknown> = {};
        if (typeof p.orderOn === "boolean") patch.orderOn = p.orderOn;
        if (typeof p.invoiceOn === "boolean") patch.invoiceOn = p.invoiceOn;
        if (typeof p.orderTime === "string" && TIME.test(p.orderTime)) patch.orderTime = p.orderTime;
        if (Array.isArray(p.invoiceTimes)) patch.invoiceTimes = p.invoiceTimes.filter((t) => typeof t === "string" && TIME.test(t));
        if (p.payMode === "confirm" || p.payMode === "auto") patch.payMode = p.payMode;
        if (typeof p.dailyCap === "number") patch.dailyCap = p.dailyCap;
        saveSettings(patch);
        break;
      }
      case "match": {
        const m = (body.match ?? {}) as Record<string, unknown>;
        const id = String(body.vendorItemId ?? "");
        if (!/^\d{1,20}$/.test(id) || !m.code) return Response.json({ error: "연결할 상품이 올바르지 않아요." }, { status: 400 });
        setMatch(id, { label: String(m.label ?? ""), code: String(m.code), optionCode: String(m.optionCode ?? ""), name: String(m.name ?? ""), option: String(m.option ?? ""), qty: Number(m.qty) || 1 });
        break;
      }
      case "unmatch":
        setMatch(String(body.vendorItemId ?? ""), null);
        break;
      case "search": {
        const sup = supplier();
        if (!sup) return Response.json({ error: "어드민플러스 연결이 없어요." }, { status: 400 });
        return Response.json({ products: await sup.searchProducts(String(body.q ?? "").slice(0, 60)) });
      }
      case "order":
        return Response.json({ result: await runOrder(), ...autoStatus() });
      case "pay":
        if (typeof body.total !== "number") return Response.json({ error: "결제 금액이 없어요." }, { status: 400 });
        return Response.json({ result: await payWaiting(body.total), ...autoStatus() });
      case "invoice":
        return Response.json({ result: await runInvoice(), ...autoStatus() });
      case "reset": {
        const to = body.to;
        if (to !== "failed" && to !== "paid" && to !== "invoiced") return Response.json({ error: "바꿀 상태가 올바르지 않아요." }, { status: 400 });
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
