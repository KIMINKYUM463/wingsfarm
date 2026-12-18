import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dueItems, resolveVideo, tiktokChunks, type QueueItem } from "./publish.ts";

const MB = 1024 * 1024;

describe("숏폼 업로드", () => {
  it("틱톡 조각: 64MB 이하는 한 번, 넘으면 10MB씩 마지막 조각이 나머지", () => {
    assert.deepEqual(tiktokChunks(3 * MB), { chunkSize: 3 * MB, count: 1 });
    assert.deepEqual(tiktokChunks(64 * MB), { chunkSize: 64 * MB, count: 1 });
    const big = 95 * MB + 123;
    const { chunkSize, count } = tiktokChunks(big);
    assert.equal(count, 9);
    assert.ok(big - chunkSize * (count - 1) <= 128 * MB); // 마지막 조각 한도
  });

  it("차례가 된 기다리는 항목만 고른다", () => {
    const base = { platform: "tiktok", file: "", title: "", caption: "", ai: false, created: "" } as const;
    const q: QueueItem[] = [
      { ...base, id: "a", at: "2026-12-17T00:00:00Z", status: "waiting" },
      { ...base, id: "b", at: "2026-12-18T00:00:00Z", status: "waiting" },
      { ...base, id: "c", at: "2026-12-16T00:00:00Z", status: "done" },
    ];
    assert.deepEqual(dueItems(q, Date.parse("2026-12-17T12:00:00Z")).map((x) => x.id), ["a"]);
  });

  it("output 폴더 밖·mp4 아닌 파일은 거절", () => {
    assert.equal(resolveVideo("/api/shortform/media/output/../../package.json"), null);
    assert.equal(resolveVideo("/api/shortform/media/output/%2E%2E/%2E%2E/x.mp4"), null);
    assert.equal(resolveVideo("/etc/passwd"), null);
    assert.equal(resolveVideo("/api/lever/storage/shortform/output/../../settings.json"), null);
    assert.equal(resolveVideo("/api/lever/storage/shortform/output/%2E%2E/x.mp4"), null);
  });
});
