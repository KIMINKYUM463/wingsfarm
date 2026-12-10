/**
 * 쿠팡 시장가(market-prices.json)로 B2B 공급가를 다시 정한다 → src/lib/b2b/repriced.ts + 보고서(scratch 아님, docs/b2b-reprice.md)
 * 규칙: 셀러 쿠팡 판매가 = 시장 중간가 × 0.95 (시장보다 조금 싸게)
 *       공급가 = 판매가 × (1 − 쿠팡 수수료 10.8% − 셀러 마진 25%) − 셀러 부담 배송비, 100원 단위 반올림
 *       시장 데이터가 3개 미만이면 지금 가격 유지, 변동은 지금 가격의 0.5~1.5배로 묶고 보고서에 표시
 */
import fs from "node:fs";
import { products } from "../src/lib/b2b/products.ts";

export const FEE = 0.108;
export const SELLER_MARGIN = 0.25;
const market = JSON.parse(fs.readFileSync(new URL("../src/lib/b2b/market-prices.json", import.meta.url), "utf8")) as Record<string, { query: string; n: number; median: number | null; sameWeight: boolean }>;
const ship = (shipping: string) => (shipping === "무료" ? 0 : 3500);
const round100 = (n: number) => Math.max(100, Math.round(n / 100) * 100);

const out: Record<string, number> = {};
const rows: string[] = [];
let kept = 0, clamped = 0;
for (const p of products) {
  const m = market[p.id];
  const cur = p.options[0].price;
  if (!m?.median || m.n < 3) {
    kept++;
    rows.push(`| ${p.id} | ${p.name} | ${cur.toLocaleString()} | – | 유지 (쿠팡 비교 상품 ${m?.n ?? 0}개) |`);
    continue;
  }
  const sell = m.median * 0.95;
  const raw = sell * (1 - FEE - SELLER_MARGIN) - ship(p.shipping);
  const bounded = Math.min(cur * 1.5, Math.max(cur * 0.5, raw));
  const next = round100(bounded);
  if (bounded !== raw) clamped++;
  out[p.id] = next / cur;
  rows.push(`| ${p.id} | ${p.name} | ${cur.toLocaleString()} | ${next.toLocaleString()} (${next >= cur ? "+" : ""}${Math.round((next / cur - 1) * 100)}%) | 시장 중간가 ${m.median.toLocaleString()}원 · '${m.query}' ${m.n}개${m.sameWeight ? " · 같은 중량" : ""}${bounded !== raw ? " · ⚠ 변동 폭 제한" : ""} |`);
}

fs.writeFileSync(
  new URL("../src/lib/b2b/repriced.ts", import.meta.url),
  `/** scripts/reprice-b2b.ts 가 만든 상품별 공급가 배율 (옵션 가격에 곱함). 쿠팡 시장가 기준 ${new Date().toISOString().slice(0, 10)} */\nexport const REPRICE: Record<string, number> = ${JSON.stringify(out, null, 1)};\n`,
);
fs.mkdirSync(new URL("../docs/", import.meta.url), { recursive: true });
fs.writeFileSync(
  new URL("../docs/b2b-reprice.md", import.meta.url),
  `# B2B 공급가 재책정 (${new Date().toISOString().slice(0, 10)})\n\n규칙: 셀러 쿠팡 판매가 = 쿠팡 시장 중간가 × 0.95, 공급가 = 판매가 × (1 − 수수료 10.8% − 셀러 마진 25%) − 배송비. 변동은 기존가의 0.5~1.5배 안.\n\n바뀜 ${Object.keys(out).length}개 · 유지 ${kept}개 · 변동 폭 제한 ${clamped}개\n\n| ID | 상품 | 기존 공급가 | 새 공급가 | 근거 |\n|---|---|---|---|---|\n${rows.join("\n")}\n`,
);
console.log({ changed: Object.keys(out).length, kept, clamped });
