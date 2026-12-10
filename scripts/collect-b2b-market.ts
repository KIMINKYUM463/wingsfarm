/**
 * B2B 상품 전체의 쿠팡 시장가 수집 → src/lib/b2b/market-prices.json
 * 실행: 개발 서버(3100)를 켠 채로 `node --experimental-strip-types scripts/collect-b2b-market.ts`
 * 쿠팡 파트너스 키는 서버(/api/pipeline/market)만 쓴다. 한도에 걸리면 멈추고, 다시 실행하면 이어서 한다.
 */
import fs from "node:fs";
import { products } from "../src/lib/b2b/products.ts";
import { itemOf } from "../src/lib/agri.ts";
import { marketQuery, similarWeight, weightKg } from "../src/lib/market.ts";

const OUT = new URL("../src/lib/b2b/market-prices.json", import.meta.url);
const BASE = process.env.BASE ?? "http://localhost:3100";
const GAP_MS = Number(process.env.GAP_MS ?? 2500);
type Item = { title: string; price: number; kg: number | null };
const saved: Record<string, unknown> = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function search(q: string): Promise<Item[]> {
  const r = await fetch(`${BASE}/api/pipeline/market?q=${encodeURIComponent(q)}`);
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j.items;
}

for (const p of products) {
  if (saved[p.id]) continue;
  const opt = p.options[0];
  const q = marketQuery(opt.name) || p.name;
  const item = itemOf(p.name);
  const kg = weightKg(opt.name) ?? weightKg(p.name);
  try {
    let items = await search(q);
    let used = q;
    if (items.length < 5 && item && item !== q) {
      await sleep(GAP_MS);
      const more = await search(item);
      items = [...items, ...more.filter((m) => !items.some((i) => i.title === m.title))];
      used = `${q} + ${item}`;
    }
    const same = kg ? items.filter((i) => similarWeight(i.kg, kg)) : [];
    const base = same.length >= 3 ? same : items;
    const prices = base.map((i) => i.price).sort((a, b) => a - b);
    saved[p.id] = {
      name: p.name, query: used, kg, n: base.length, sameWeight: same.length >= 3,
      median: prices.length ? prices[Math.floor(prices.length / 2)] : null,
      min: prices[0] ?? null, max: prices.at(-1) ?? null,
    };
    fs.writeFileSync(OUT, JSON.stringify(saved, null, 1));
    console.log(p.id, used, prices.length ? `median ${saved[p.id] && (saved[p.id] as { median: number }).median} (${base.length})` : "결과 없음");
  } catch (e) {
    console.error(p.id, q, (e as Error).message);
    if (/한도/.test((e as Error).message)) break;
  }
  await sleep(GAP_MS);
}
console.log("done", Object.keys(saved).length, "/", products.length);
