"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { HealthResponse } from "@/app/api/health/route";
import { Badge, Button, Field, Modal, PageHeader, RequiredMark, TextInput } from "@/components/ui";
import { FEATURES, FIELD, KEY_ITEMS, textToKeys, type Feature, type KeyItem } from "@/lib/apiKeys";
import { EDITABLE_ENV_KEYS, ENV_GROUPS, MEMBER_ENV_KEYS, SERVER_ONLY_GROUPS } from "@/lib/envFile";
import { downloadBlob } from "@/lib/file";
import { errorMessage } from "@/lib/http";

type Check = { busy?: boolean; results?: { ok: boolean; message: string }[] };

const groupsOf = (i: KeyItem) => [i.key, ...(i.also ?? [])];
const envsOf = (i: KeyItem): string[] => groupsOf(i).flatMap((g) => ENV_GROUPS[g] as readonly string[]);
const isOn = (h: HealthResponse, i: KeyItem) => h[i.key];
const nameOf = (env: string) => FIELD[env]?.[0] ?? "API 키";

const post = async (url: string, body: object) => {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "처리하지 못했어요.");
  return data;
};

/** /keys?for=shortform 처럼 들어오면 그 기능에 필요한 키만 먼저 보여 준다 */
const firstFeature = (): Feature | "all" => {
  const f = new URLSearchParams(window.location.search).get("for") ?? "";
  return Object.hasOwn(FEATURES, f) ? (f as Feature) : "all";
};

export function ApiKeys() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [feature, setFeature] = useState<Feature | "all">(firstFeature);
  const [checks, setChecks] = useState<Record<string, Check>>({});

  const fileRef = useRef<HTMLInputElement>(null);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then(setHealth)
      .catch(() => setFailed(true));
  }, []);

  const reload = async () => {
    const res = await fetch("/api/health");
    if (!res.ok) return setFailed(true);
    setChecks({});
    setHealth(await res.json());
  };
  const leaveAdmin = async () => {
    try {
      await post("/api/account/admin", { off: true });
      await reload();
    } catch (err) {
      setNotice({ ok: false, text: errorMessage(err, "끄지 못했어요.") });
    }
  };

  /** 넣은 키로 실제 서비스에 물어본다 (무료·읽기만) */
  const check = async (item: KeyItem) => {
    const put = (c: Check) => setChecks((all) => ({ ...all, [item.key]: c }));
    put({ busy: true });
    try {
      put({ results: (await post("/api/health/check", { groups: groupsOf(item) })).results });
    } catch (err) {
      put({ results: [{ ok: false, message: errorMessage(err, "확인하지 못했어요. 잠시 뒤 다시 눌러 주세요.") }] });
    }
  };

  /** 메모장 파일의 키를 각자 맞는 칸에 한 번에 저장한다 */
  const importFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !health) return;
    setNotice(null);
    try {
      if (file.size > 200_000) throw new Error("키를 저장한 메모장 파일이 아니에요.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe; // 메모장에서 '유니코드'로 저장한 파일
      // 화면에 칸이 있는 키만 넣는다 (안 보이는 키가 몰래 저장되면 지울 수 없다)
      const editable = health.members ? MEMBER_ENV_KEYS : EDITABLE_ENV_KEYS;
      const allowed = new Set(KEY_ITEMS.flatMap(envsOf).filter((k) => editable.has(k)));
      const values = textToKeys(new TextDecoder(utf16 ? "utf-16le" : "utf-8").decode(bytes), allowed);
      const hit = KEY_ITEMS.filter((i) => envsOf(i).some((env) => values[env]));
      if (!hit.length) throw new Error("파일에서 넣을 수 있는 키를 찾지 못했어요. [메모장으로 저장]으로 만든 파일인지 확인해 주세요.");
      if (!confirm(`파일에 있는 키를 넣을까요?\n${hit.map((i) => i.label).join(", ")}\n\n이미 넣은 키는 파일의 키로 바뀌어요.`)) return;
      const next: HealthResponse = await post("/api/health", { values });
      setHealth(next);
      setNotice({ ok: true, text: `${hit.map((i) => i.label).join(", ")} 키를 넣었어요. 필요한 기능에 모두 적용됐어요.` });
      hit.filter((i) => isOn(next, i)).forEach((i) => void check(i));
    } catch (err) {
      setNotice({ ok: false, text: errorMessage(err, "불러오지 못했어요.") });
    }
  };

  // 서버가 같이 쓰게 해 주는 무료 키는 넣을 필요가 없으니 목록에서 뺀다
  const isShared = (i: KeyItem) => Boolean(health && groupsOf(i).some((g) => health.shared.includes(g)));
  const free = KEY_ITEMS.filter(isShared);
  const items = KEY_ITEMS.filter((i) => !(health?.members && SERVER_ONLY_GROUPS.has(i.key)) && !isShared(i));
  const shown = feature === "all" ? items : items.filter((i) => feature in i.features);
  const connected = health ? shown.filter((i) => isOn(health, i)) : [];
  const missing = health && feature !== "all" ? shown.filter((i) => i.features[feature] && !isOn(health, i)) : [];
  const checking = Object.values(checks).some((c) => c.busy);

  return (
    <>
      <PageHeader
        title="내 API 키"
        description="키를 붙여넣고 저장하면 필요한 모든 기능에 자동으로 적용돼요. 바꾸면 함께 바뀌어요."
        actions={
          health && (
            <>
              {health.members && (
                <Button variant="secondary" disabled={!Object.keys(health.hints).length} onClick={() => setExporting(true)}>
                  메모장으로 저장
                </Button>
              )}
              {health.editable && (
                <Button variant="secondary" onClick={() => fileRef.current?.click()}>
                  메모장으로 불러오기
                </Button>
              )}
              <Button variant="secondary" disabled={checking || !connected.length} onClick={() => connected.forEach((i) => void check(i))}>
                {checking ? "확인 중…" : "모두 연결 확인"}
              </Button>
              <input ref={fileRef} type="file" accept=".txt,text/plain" className="hidden" aria-label="키 메모장 파일" onChange={(e) => void importFile(e)} />
            </>
          )
        }
      />
      {notice && (
        <p role="status" className={`mb-5 rounded-xl px-4 py-3 text-sm ${notice.ok ? "bg-emerald-50 text-emerald-900" : "bg-rose-50 text-rose-800"}`}>
          {notice.text}
        </p>
      )}
      <Modal open={exporting} title="메모장으로 저장" onClose={() => setExporting(false)}>
        <ExportForm onDone={() => setExporting(false)} />
      </Modal>
      {failed && <p className="text-sm text-rose-600">키 상태를 불러오지 못했어요. 새로고침해 주세요.</p>}
      {!health && !failed && <p className="text-sm text-stone-500">불러오는 중…</p>}
      {health && (
        <>
          {!health.editable && (
            <div className="mb-5 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
              <b>아직 키를 넣을 수 없어요.</b> 아래 서비스의 회사 키는 아무도 쓰지 못하게 막아 두었어요.
              <br />
              운영자가 서버에서 회원 방식(MEMBERS)을 켜면 여기에 각자 키를 넣는 칸과 저장 버튼이 나타나요.
            </div>
          )}
          {health.members && (
            <p className="mb-5 text-sm leading-relaxed text-stone-600">
              내 키는 암호화해서 저장하고 다른 회원은 볼 수 없어요. 쿠팡·스마트스토어 키를 발급할 때는{" "}
              {health.serverIp ? (
                <>
                  서버 IP <b className="font-mono text-stone-800">{health.serverIp}</b>를 등록하세요.
                </>
              ) : (
                "운영자가 알려 준 서버 IP를 등록하세요."
              )}
            </p>
          )}

          {health.admin && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-stone-900 px-4 py-3 text-sm leading-relaxed text-white">
              <p>
                <b>관리자 모드가 켜져 있어요.</b> 키를 넣지 않아도 회사 키로 모든 기능을 쓸 수 있어요.
              </p>
              <Button variant="secondary" onClick={() => void leaveAdmin()}>
                관리자 모드 끄기
              </Button>
            </div>
          )}

          {free.length > 0 && (
            <p className="mb-5 rounded-xl bg-emerald-50 px-4 py-3 text-sm leading-relaxed text-emerald-900">
              <b>키 없이 바로 쓸 수 있어요:</b> {free.map((i) => i.label).join(", ")}
            </p>
          )}

          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="기능별로 보기">
            {(["all", ...Object.keys(FEATURES)] as (Feature | "all")[]).map((f) => {
              const list = f === "all" ? items : items.filter((i) => f in i.features);
              const on = feature === f;
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFeature(f)}
                  className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${on ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"}`}
                >
                  {f === "all" ? "전체" : FEATURES[f]}{" "}
                  <span className={`tabular-nums ${on ? "text-white/70" : "text-stone-500"}`}>
                    {list.filter((i) => isOn(health, i)).length}/{list.length}
                  </span>
                </button>
              );
            })}
          </div>

          {feature !== "all" && (
            <p className={`mb-4 text-sm font-medium ${missing.length ? "text-amber-700" : "text-emerald-700"}`}>
              {missing.length
                ? `${FEATURES[feature]}에 꼭 필요한 키가 비어 있어요: ${missing.map((i) => i.label).join(", ")}`
                : shown.some((i) => i.features[feature])
                  ? "꼭 필요한 키는 모두 들어 있어요."
                  : "쓰려는 서비스의 키만 넣으면 돼요."}
            </p>
          )}
          <ul className="divide-y divide-stone-200 rounded-2xl border border-stone-200 bg-white">
            {shown.map((item) => (
              <KeyRow
                key={item.key}
                item={item}
                health={health}
                must={feature === "all" ? Object.values(item.features).some(Boolean) : Boolean(item.features[feature])}
                check={checks[item.key]}
                onCheck={() => void check(item)}
                onChanged={(next) => {
                  setHealth(next);
                  setChecks((all) => ({ ...all, [item.key]: {} }));
                  if (isOn(next, item)) void check(item); // 저장하자마자 맞는 키인지 알려 준다
                }}
              />
            ))}
          </ul>
          {health.adminReady && !health.admin && <AdminForm onDone={() => void reload()} />}
          {health.editable && !health.members && (
            <p className="mt-3 text-xs text-stone-500">
              입력한 키는 이 PC의 <code className="rounded bg-stone-100 px-1">.env.local</code>에 저장되고 바로 적용돼요.
            </p>
          )}
        </>
      )}
    </>
  );
}

/** 키 원문이 담긴 파일이라 비밀번호를 다시 확인하고 내려준다 */
function ExportForm({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { text } = await post("/api/health/export", { password });
      downloadBlob(new Blob(["\uFEFF", text], { type: "text/plain;charset=utf-8" }), "윙스팜-API키.txt");
      onDone();
    } catch (err) {
      setError(errorMessage(err, "저장하지 못했어요."));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm leading-relaxed text-stone-600">
        넣어 둔 키가 파일 하나에 모두 담겨요. <b className="text-stone-800">키가 그대로 적히니 다른 사람에게 보내지 마세요.</b>
      </p>
      <Field label="로그인 비밀번호">
        <TextInput type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || !password}>
          {busy ? "확인 중…" : "파일 저장"}
        </Button>
        <Button variant="secondary" onClick={onDone}>
          취소
        </Button>
      </div>
    </form>
  );
}

/** 관리자 비밀번호를 아는 계정만 회사 키를 쓴다 */
function AdminForm({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await post("/api/account/admin", { password });
      onDone();
    } catch (err) {
      setError(errorMessage(err, "켜지 못했어요."));
      setBusy(false);
    }
  };
  return (
    <details className="mt-6 text-sm">
      <summary className="cursor-pointer font-medium text-stone-600">회사 관리자인가요?</summary>
      <form onSubmit={submit} className="mt-3 max-w-md space-y-3">
        <Field label="관리자 비밀번호" hint="켜면 이 계정은 회사 키로 모든 기능을 쓸 수 있어요.">
          <TextInput type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <p role="alert" className="text-rose-600">{error}</p>}
        <Button type="submit" disabled={busy || !password.trim()}>
          {busy ? "확인 중…" : "관리자 모드 켜기"}
        </Button>
      </form>
    </details>
  );
}

/** 넣기만 한 키와, 실제로 통하는지 확인한 키를 구분한다 */
function stateOf(on: boolean, some: boolean, company: boolean, check?: Check): ["default" | "warn" | "loss" | "good" | "info", string] {
  if (!on) return some ? ["warn", "일부만 입력"] : ["default", "비어 있음"];
  if (!check?.results) return ["info", company ? "회사 키" : "입력됨"];
  return check.results.every((r) => r.ok) ? ["good", "정상"] : ["loss", "확인 필요"];
}

function KeyRow({ item, health, must, check, onCheck, onChanged }: { item: KeyItem; health: HealthResponse; must: boolean; check?: Check; onCheck: () => void; onChanged: (health: HealthResponse) => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const { hints, editable } = health;
  const envs = envsOf(item);
  const on = isOn(health, item);
  const some = envs.some((e) => hints[e]);
  const company = health.company.includes(item.key);
  const [tone, text] = stateOf(on, some, company, check);

  const send = async (body: object) => {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      onChanged(await post("/api/health", body));
      setValues({});
      return true;
    } catch (err) {
      setError(errorMessage(err, "저장하지 못했어요."));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await send({ values })) setSaved(true);
  };
  const remove = () => {
    if (confirm(`${item.label} 키를 지울까요?\n이 키를 쓰는 기능이 모두 멈춰요.`)) void send({ remove: envs.filter((e) => hints[e]) });
  };

  return (
    <li className="grid gap-x-8 gap-y-3 px-5 py-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div>
        <p className="flex flex-wrap items-center gap-2 font-semibold text-stone-900">
          {item.label}
          {must && <RequiredMark />}
          <Badge tone={tone}>{text}</Badge>
        </p>
        <p className="mt-1 text-sm text-stone-600">{item.use}</p>
        <p className="mt-1 text-xs text-stone-500">
          {item.note && <>{item.note} · </>}
          <a href={item.url} target="_blank" rel="noopener noreferrer" className="font-medium text-emerald-700 underline">
            키 발급받기
          </a>
        </p>
      </div>

      <form onSubmit={submit} className="space-y-2">
        {editable &&
          envs.map((env) => (
            <label key={env} className="block">
              <span className={envs.length > 1 ? "mb-1 block text-xs font-medium text-stone-600" : "sr-only"}>{envs.length > 1 ? nameOf(env) : `${item.label} ${nameOf(env)}`}</span>
              <TextInput
                type="password"
                autoComplete="new-password"
                placeholder={hints[env] ? `저장됨 ${hints[env]} (바꾸려면 새로 입력)` : company ? "회사 키 사용 중 (내 키를 쓰려면 입력)" : `${FIELD[env]?.[1] ?? "여기에 키를 붙여넣으세요"}`}
                value={values[env] ?? ""}
                onChange={(e) => {
                  setSaved(false);
                  setValues((v) => ({ ...v, [env]: e.target.value }));
                }}
              />
            </label>
          ))}
        <div className="flex flex-wrap items-center gap-2">
          {editable && (
            <Button type="submit" disabled={busy || !Object.values(values).some((v) => v.trim())}>
              {busy ? "저장 중…" : "저장"}
            </Button>
          )}
          {(on || editable) && (
            <Button variant="secondary" disabled={!on || check?.busy} onClick={onCheck}>
              {check?.busy ? "확인 중…" : "연결 확인"}
            </Button>
          )}
          {editable && some && (
            <Button variant="danger" disabled={busy} onClick={remove}>
              지우기
            </Button>
          )}
          {!editable && !on && <span className="text-xs text-stone-500">회원 방식을 켜면 여기에 넣을 수 있어요</span>}
        </div>
        <div aria-live="polite" className="space-y-1 text-sm">
          {error && <p className="text-rose-600">{error}</p>}
          {saved && <p className="text-emerald-700">{on ? "저장했어요. 이 키를 쓰는 모든 기능에 바로 적용돼요." : "저장했어요. 나머지 칸도 채워야 연결돼요."}</p>}
          {check?.results?.map((r) => (
            <p key={r.message} className={`whitespace-pre-line ${r.ok ? "text-emerald-700" : "text-rose-600"}`}>
              {r.message}
            </p>
          ))}
        </div>
      </form>
    </li>
  );
}
