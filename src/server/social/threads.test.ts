import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { threadsLength, threadsTopic } from "@/lib/threadsText";

const cwd = process.cwd();
const dir = mkdtempSync(path.join(tmpdir(), "wf-threads-"));
const realFetch = globalThis.fetch;
const { threadsPost, threadsToken, ThreadsPostError } = await import("./threads.ts");

type Call = { path: string; body: Record<string, string>; auth: string };
let calls: Call[] = [];
let reply: (c: Call) => [number, object];
process.env.THREADS_APP_SECRET = "s";

beforeEach(() => {
  process.chdir(dir);
  calls = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const c = {
      path: new URL(url).pathname,
      body: Object.fromEntries((init?.body as URLSearchParams | undefined) ?? []),
      auth: String((init?.headers as Record<string, string>)?.Authorization ?? ""),
    };
    calls.push(c);
    const [status, data] = reply(c);
    return Response.json(data, { status });
  }) as typeof fetch;
});
after(() => {
  process.chdir(cwd);
  globalThis.fetch = realFetch;
  rmSync(dir, { recursive: true, force: true });
});

const ok = (c: Call): [number, object] => {
  if (c.path === "/access_token") return [200, { access_token: "long" }];
  if (c.path.endsWith("/me/threads")) return [200, { id: "11" }];
  if (c.path.endsWith("/threads_publish")) return [200, { id: "22" }];
  return [200, { status: "FINISHED", permalink: "https://t/22" }];
};

describe("쓰레드", () => {
  it("글자 수: 한글은 1자, 이모지는 바이트 수", () => {
    assert.equal(threadsLength("꽃게 1kg\n"), 7);
    assert.equal(threadsLength("🦀"), 4);
    assert.equal(threadsTopic("#제철 꽃게.&"), "제철꽃게");
  });

  it("1시간짜리 토큰을 60일짜리로 바꾸고, 7일 뒤 늘리고, 실패하면 쓰던 것을 쓴다", async () => {
    process.env.THREADS_ACCESS_TOKEN = "short";
    reply = ok;
    const t0 = Date.now();
    assert.equal(await threadsToken(t0), "long");
    assert.equal(await threadsToken(t0 + 6 * 864e5), "long");
    assert.equal(calls.length, 1);
    reply = () => [400, {}];
    assert.equal(await threadsToken(t0 + 8 * 864e5), "long");
    await threadsToken(t0 + 8 * 864e5 + 60_000); // 실패 뒤 하루는 다시 시도하지 않는다
    assert.equal(calls.length, 2);
    reply = () => [200, { access_token: "longer" }];
    assert.equal(await threadsToken(t0 + 10 * 864e5), "longer");
  });

  it("이미 60일짜리라 교환이 거절되면 그대로 쓴다", async () => {
    process.env.THREADS_ACCESS_TOKEN = "already-long";
    reply = () => [400, {}];
    assert.equal(await threadsToken(), "already-long");
  });

  it("앞 글의 답글로 올린다", async () => {
    process.env.THREADS_ACCESS_TOKEN = "a";
    reply = ok;
    assert.deepEqual(await threadsPost({ text: "둘째", replyTo: "9" }, 0), { id: "22", url: "https://t/22" });
    const made = calls.find((c) => c.path.endsWith("/me/threads"))!;
    assert.deepEqual(made.body, { media_type: "TEXT", text: "둘째", reply_to_id: "9" });
    assert.equal(made.auth, "Bearer long");
  });

  it("게시에서 실패하면 container를 돌려주고, 이어서 하면 새 글을 만들지 않는다", async () => {
    process.env.THREADS_ACCESS_TOKEN = "a";
    reply = (c) => (c.path.endsWith("/threads_publish") ? [500, { error: { message: "x" } }] : ok(c));
    await assert.rejects(threadsPost({ text: "글" }, 0), (e) => e instanceof ThreadsPostError && e.container === "11");
    calls = [];
    reply = ok;
    assert.equal((await threadsPost({ text: "글", container: "11" }, 0)).id, "22");
    assert.ok(!calls.some((c) => c.path.endsWith("/me/threads")));
  });

  it("500자 초과·이상한 번호는 보내지 않는다", async () => {
    await assert.rejects(threadsPost({ text: "가".repeat(501) }), /500자/);
    await assert.rejects(threadsPost({ text: "글", replyTo: "../me" }), /번호/);
    assert.equal(calls.length, 0);
  });
});
