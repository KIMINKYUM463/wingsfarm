"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, Field, Notice, Select, Switch, TextArea } from "@/components/ui";
import { SELLER_TONES, type CsHandled, type CsHeld, type CsInquiry, type CsSettings } from "@/lib/coupangCs";
import { errorMessage } from "@/lib/http";
import { useAppStore } from "@/store/useAppStore";

type Pending = CsInquiry & { held?: CsHeld };
type Status = { settings: CsSettings; missing: string[]; pending: Pending[]; handled: CsHandled[]; log: { at: string; text: string }[]; error: string; vercel: boolean };

const when = (iso: string) => (iso ? new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

async function call(body?: Record<string, unknown>) {
  const res = await fetch("/api/coupang-cs", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const json = await res.json();
  if (json.error && !json.settings) throw new Error(json.error);
  return json;
}

export function CoupangCsPanel() {
  const csPolicy = useAppStore((s) => s.csPolicy);
  const [s, setS] = useState<Status | null>(null);
  const [info, setInfo] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ tone: "good" | "loss"; text: string } | null>(null);

  const load = useCallback(
    () =>
      call()
        .then((j: Status) => {
          setS(j);
          setInfo((v) => v || j.settings.info || csPolicy);
          setDrafts((d) => Object.fromEntries(j.pending.map((q) => [q.key, d[q.key] ?? q.held?.reply ?? ""])));
        })
        .catch((err) => setMsg({ tone: "loss", text: errorMessage(err, "쿠팡 문의를 불러오지 못했어요.") })),
    [csPolicy],
  );

  useEffect(() => {
    load();
  }, [load]);

  const run = async (label: string, body: Record<string, unknown>, done?: string) => {
    setBusy(label);
    setMsg(null);
    try {
      const j = await call(body);
      if (done) setMsg({ tone: "good", text: done });
      await load();
      return j;
    } catch (err) {
      setMsg({ tone: "loss", text: errorMessage(err, "처리하지 못했어요. 다시 시도해 주세요.") });
    } finally {
      setBusy("");
    }
  };

  if (!s) return msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : <Card>쿠팡 문의를 불러오는 중…</Card>;

  const setOn = (on: boolean) => {
    if (on && !confirm("자동 답변을 켤까요?\n\n10분마다 새 문의에 AI 답변이 확인 없이 고객에게 바로 보내져요.\n환불·파손 같은 문의와 모르는 내용은 보내지 않고 '확인 필요'로 남겨요.")) return;
    void run("settings", { action: "settings", settings: { on, info, tone: s.settings.tone } }, on ? "자동 답변을 켰어요. 10분 안에 첫 답변이 달려요." : "자동 답변을 껐어요.");
  };
  const makeDraft = async (key: string) => {
    const r = (await run(key, { action: "draft", key })) as { reply: string; needsHuman: boolean; reason: string } | undefined;
    if (r) setDrafts((d) => ({ ...d, [key]: r.reply }));
  };

  return (
    <div className="space-y-5">
      {!!s.missing.length && <Notice tone="warn">설정 → 연결 상태에서 {s.missing.join(", ")}를 넣어 주세요.</Notice>}
      {s.error && <Notice tone="loss">{s.error}</Notice>}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <Card title="자동 답변">
        <div className="flex flex-wrap items-center gap-4">
          <Switch on={s.settings.on} onChange={setOn} label="쿠팡 문의 자동 답변" />
          <p className="text-sm text-stone-600">
            켜 두면 10분마다 새 문의에 AI가 답해요.
            <br />
            환불·파손 같은 문의와 모르는 내용은 보내지 않고 아래 <b>확인 필요</b>로 남겨요.
          </p>
        </div>
        <p className="mt-2 text-xs text-stone-500">{s.vercel ? "서버가 알아서 돌려요." : "윙스팜 서버가 켜져 있을 때만 돌아요."}</p>

        <div className="mt-4 grid gap-4 md:grid-cols-[13rem_1fr]">
          <Field label="말투" hint={SELLER_TONES.find((t) => t.id === s.settings.tone)?.desc}>
            <Select value={s.settings.tone} disabled={!!busy} onChange={(e) => void run("settings", { action: "settings", settings: { tone: e.target.value } })}>
              {SELLER_TONES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="AI가 알아야 할 가게 정보" hint="출고일, 택배사, 보관법, 보상 기준 등. AI는 여기 적힌 것만 사실로 써요.">
            <TextArea rows={5} value={info} onChange={(e) => setInfo(e.target.value)} />
          </Field>
        </div>
        <div className="mt-3 flex justify-end">
          <Button variant="secondary" disabled={!!busy || info === s.settings.info} onClick={() => void run("settings", { action: "settings", settings: { info } }, "가게 정보를 저장했어요.")}>
            가게 정보 저장
          </Button>
        </div>
      </Card>

      <Card
        title={`답을 기다리는 문의 ${s.pending.length}건`}
        actions={
          <Button variant="ghost" disabled={!!busy} onClick={() => void load()}>
            새로고침
          </Button>
        }
      >
        {s.pending.length ? (
          <ul className="space-y-4">
            {s.pending.map((q) => (
              <li key={q.key} className={`rounded-xl border p-4 ${q.held?.reason ? "border-amber-300 bg-amber-50/50" : "border-stone-200"}`}>
                <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                  <Badge tone={q.kind === "center" ? "loss" : "info"}>{q.kind === "center" ? "쿠팡 고객센터 · 24시간 안에 답하기" : "상품 문의"}</Badge>
                  {q.held?.reason && <Badge tone="warn">확인 필요</Badge>}
                  <b className="text-stone-800">{q.product || "상품 정보 없음"}</b>
                  <span className="text-xs text-stone-400">{when(q.at)}</span>
                </div>
                <p className="whitespace-pre-wrap rounded-lg bg-stone-50 p-3 text-sm text-stone-700">{q.question}</p>
                {q.held?.reason && <p className="mt-2 text-xs text-amber-700">⚠ {q.held.reason}</p>}
                <TextArea className="mt-3" rows={4} placeholder="답변을 쓰거나 'AI 답변 만들기'를 누르세요." value={drafts[q.key] ?? ""} onChange={(e) => setDrafts((d) => ({ ...d, [q.key]: e.target.value }))} />
                <div className="mt-2 flex flex-wrap justify-end gap-2">
                  <Button variant="secondary" disabled={!!busy} onClick={() => void makeDraft(q.key)}>
                    {busy === q.key ? "만드는 중…" : drafts[q.key] ? "AI로 다시 만들기" : "AI 답변 만들기"}
                  </Button>
                  <Button
                    disabled={!!busy || (drafts[q.key] ?? "").trim().length < 2}
                    onClick={() => confirm("이 답변을 고객에게 보낼까요?\n보낸 답변은 고칠 수 없어요.") && void run(`send:${q.key}`, { action: "send", key: q.key, content: drafts[q.key] }, "답변을 보냈어요.")}
                  >
                    {busy === `send:${q.key}` ? "보내는 중…" : "보내기"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-stone-500">최근 7일 동안 답을 기다리는 문의가 없어요.</p>
        )}
      </Card>

      <Card title="보낸 답변">
        {s.handled.length ? (
          <ul className="divide-y divide-stone-100 text-sm">
            {s.handled.map((h) => (
              <li key={h.key + h.at} className="py-3">
                <div className="mb-1 flex items-center gap-2">
                  <Badge tone={h.by === "auto" ? "good" : "default"}>{h.by === "auto" ? "자동" : "직접"}</Badge>
                  <b className="text-stone-800">{h.product || "상품 문의"}</b>
                  <span className="text-xs text-stone-400">{when(h.at)}</span>
                </div>
                <p className="whitespace-pre-wrap text-stone-600">{h.reply}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-stone-500">아직 보낸 답변이 없어요.</p>
        )}
        {!!s.log.length && (
          <details className="mt-3 text-xs text-stone-500">
            <summary className="cursor-pointer">진행 기록</summary>
            <ul className="mt-2 space-y-1">
              {s.log.map((l, i) => (
                <li key={i}>
                  <span className="mr-2 text-stone-400">{when(l.at)}</span>
                  {l.text}
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>
    </div>
  );
}
