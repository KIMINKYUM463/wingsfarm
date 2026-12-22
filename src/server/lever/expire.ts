import 'server-only';
import { forEachMember } from '@/server/member/accounts';
import { membersOn } from '@/server/member/context';
import type { AssetRecord } from './assets';
import { expiresAt, updateProject, type ProjectRecord } from './projects';
import { listFiles, nowIso, readBinary, readJson, removeData, removeTree, updateJson, usesBucket } from './store';

/**
 * 마켓에 등록한 상세페이지를 7일 뒤 Supabase에서 지운다 (용량이 계속 쌓이지 않게).
 * 내 PC·서버 디스크에 저장할 때는 지우지 않는다.
 */
const jsonNames = async (dir: string) => (await listFiles(dir)).filter((f) => f.endsWith('.json'));
const text = async (relPath: string) => (await readBinary(relPath))?.toString('utf8') ?? '';
const allText = async (dir: string) => (await Promise.all((await jsonNames(dir)).map((f) => text(`${dir}/${f}`)))).join('\n');

/** POST /projects/{id}/market-saved — 마켓 등록과 내 컴퓨터 저장이 끝났다. 언제 지워지는지 돌려준다(안 지우면 null) */
export async function markMarketSaved(id: string) {
  return { expiresAt: expiresAt(await updateProject(id, (p) => ({ ...p, marketSavedAt: nowIso() }))) };
}

/** 프로젝트와 그 사진을 완전히 지운다. 다른 상세페이지·초안이 쓰는 사진은 남긴다 */
export async function purgeProject(id: string) {
  const otherProjects = (await jsonNames('projects')).filter((f) => f !== `${id}.json`);
  const drafts = await Promise.all((await jsonNames('drafts')).map(async (f) => ({ f, body: await text(`drafts/${f}`) })));
  const mine = drafts.filter((d) => (JSON.parse(d.body || '{}') as { projectId?: string }).projectId === id);
  const own = [await text(`projects/${id}.json`), await allText(`project-versions/${id}`), ...mine.map((d) => d.body)].join('\n');
  const others = [
    ...(await Promise.all(otherProjects.map(async (f) => `${await text(`projects/${f}`)}\n${await allText(`project-versions/${f.slice(0, -5)}`)}`))),
    ...drafts.filter((d) => !mine.includes(d)).map((d) => d.body),
  ].join('\n');

  const uploads = [...new Set(own.match(/uploads\/[\w-]+\/[\w-]+\.\w+/g) ?? [])].filter((p) => !others.includes(p));
  const assets = (await readJson<AssetRecord[]>('assets.json', [])).filter((a) => (a.projectId === id || own.includes(a.id)) && !others.includes(a.id));
  const clips = (await listFiles('files/assets')).filter((f) => f.startsWith(`motion-${id}-`) && !others.includes(f)).map((f) => `assets/${f}`);
  for (const p of [...uploads, ...assets.map((a) => a.path), ...clips]) await removeData(`files/${p}`);
  const gone = new Set(assets.map((a) => a.id));
  if (gone.size) await updateJson<AssetRecord[]>('assets.json', [], (list) => list.filter((a) => !gone.has(a.id)));
  for (const dir of [`files/assets/hero-uploads/${id}`, `files/projects/${id}`, `project-versions/${id}`]) await removeTree(dir);
  for (const d of mine) await removeData(`drafts/${d.f}`);
  await removeData(`projects/${id}.json`); // 맨 마지막 — 중간에 멈춰도 다음 번에 이어서 지운다
}

/** 기한이 지난 것과, 사용자가 이미 영구 삭제한 것을 지운다 */
export async function sweepExpired(now = Date.now()) {
  if (!usesBucket()) return;
  for (const f of await jsonNames('projects')) {
    const p = await readJson<ProjectRecord | null>(`projects/${f}`, null);
    if (!p) continue;
    const due = expiresAt(p);
    if (p.status !== 'deleted' && !(due && Date.parse(due) <= now)) continue;
    await purgeProject(p.id).catch((err) => console.error('[상세페이지 정리]', p.id, err instanceof Error ? err.message : err));
  }
}

export const sweepAll = () => (membersOn() ? forEachMember(() => sweepExpired()) : sweepExpired());

let started = false;
/** 계속 켜져 있는 서버용: 켜지고 5분 뒤, 그다음 6시간마다 */
export function startExpireRunner() {
  if (started) return;
  started = true;
  const tick = () => void sweepAll().catch((err) => console.error('[상세페이지 정리]', err));
  setTimeout(tick, 5 * 60_000).unref?.();
  setInterval(tick, 6 * 3600_000).unref?.();
}
