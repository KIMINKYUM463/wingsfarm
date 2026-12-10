import { rateLimit } from "@/lib/server/rateLimit";
import { OPENAI_MODEL, openaiClient } from "@/lib/server/openai";
import { CenterError, handle } from "@/server/coupangCenter/relay";

export const runtime = "nodejs";

/** 쿠팡 문의 답변 초안 (등록은 사람이 확인 후 따로) */
export const POST = (req: Request) => {
  const limited = rateLimit(req, "text");
  if (limited) return limited;
  return handle(async () => {
    const client = openaiClient();
    if (!client) throw new CenterError("AI 키가 설정되지 않았어요.", 500);
    const b = (await req.json().catch(() => ({}))) as { content?: string; product?: string; business?: string };
    const content = String(b.content ?? "").slice(0, 2000);
    if (!content.trim()) throw new CenterError("문의 내용이 없어요.");
    const r = await client.responses.create({
      model: OPENAI_MODEL,
      input: [
        {
          role: "system",
          content: `너는 쿠팡에서 농수산물을 파는 판매자(${String(b.business ?? "판매자").slice(0, 40)})의 고객 응대 담당이다. 고객 문의에 보낼 답변 초안을 쓴다.
- 존댓말, 3~6문장, 첫 문장은 문의에 대한 감사나 사과.
- 모르는 사실(재고·출고일·당도·원산지 세부)은 지어내지 말고 "확인 후 안내드리겠습니다"처럼 쓴다.
- 교환·환불·파손은 사진(박스 송장, 상품 전체, 문제 부위)을 요청하고 확인 후 처리한다고 안내한다.
- 이모지·과장 표현 금지. 답변 문장만 출력.`,
        },
        { role: "user", content: `상품: ${String(b.product ?? "").slice(0, 200)}\n고객 문의: ${content}` },
      ],
    });
    return { draft: r.output_text.trim() };
  });
};
