import { withMember } from "@/server/member/request";
import { rateLimit } from "@/lib/server/rateLimit";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { searchAdCredentials, searchAdKeywordTool } from "@/lib/server/naver";
import { TAG_PROMPT, TagsSchema, pickTags, tagUserText } from "@/lib/tagAi";
import { OPENAI_MODEL, errorResponse, missingKeyResponse, openaiClient, openaiErrorResponse } from "@/lib/server/openai";

const RequestSchema = z.object({
  product: z.string().min(1).max(60),
  channel: z.enum(["smartstore", "coupang"]).default("smartstore"),
  note: z.string().max(300).default(""),
});

/** 네이버 검색광고 키가 있으면 실제 연관 검색어를 월간 검색수가 많은 순으로 (없거나 실패하면 빈 배열) */
async function relatedSearches(product: string) {
  const creds = searchAdCredentials();
  if (!creds) return [];
  const count = (v: number | string) => (typeof v === "number" ? v : 0);
  const list = await searchAdKeywordTool(creds, product).catch(() => []);
  return list
    .map((k) => ({ word: k.relKeyword, n: count(k.monthlyPcQcCnt) + count(k.monthlyMobileQcCnt) }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 100)
    .map((k) => `${k.word} ${k.n}`);
}

export const POST = withMember(async (request: Request) => {
  const limited = rateLimit(request, "text");
  if (limited) return limited;
  const client = openaiClient();
  if (!client) return missingKeyResponse();

  const parsed = RequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("상품명을 입력해 주세요.", 400);

  const { product, channel } = parsed.data;

  try {
    const related = await relatedSearches(product);
    const response = await client.responses.parse({
      model: OPENAI_MODEL,
      input: [
        { role: "system", content: TAG_PROMPT },
        { role: "user", content: tagUserText(parsed.data, related) },
      ],
      text: { format: zodTextFormat(TagsSchema, "search_tags") },
    });

    const ai = response.output_parsed;
    const picked = ai && pickTags(ai, product, channel);
    if (!picked?.tags.length) return errorResponse("태그를 만들지 못했습니다. 다시 시도해 주세요.", 502);
    return Response.json({ ...picked, tips: ai!.tips, volume: related.length > 0 });
  } catch (err) {
    return openaiErrorResponse(err, "tags", "검색 태그 생성 중 오류가 발생했습니다.");
  }
});
