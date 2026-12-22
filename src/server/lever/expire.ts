import 'server-only';
import { forEachMember } from '@/server/member/accounts';
import { membersOn } from '@/server/member/context';
import type { AssetRecord } from './assets';
import { updateProject, type ProjectRecord } from './projects';
import { expiresAt, listFiles, readBinary, readJson, removeData, removeTree, updateJson, usesBucket } from './store';

/**
 * 3일 동안 열지 않은 상세페이지와 작성 중인 초안을 Supabase에서 지운다. 마켓에 등록했는지는 따지지 않는다 (용량이 계속 쌓이지 않게).
 * 내 PC·서버 디스크에 저장할 때는 지우지 않는다.
 */
const jsonNames = async (dir: string) => (await listFiles(dir)).filter((f) => f.endsWith('.json'));
const text = async (relPath: string) => (await readBinary(relPath))?.toString('utf8') ?? '';
const allText = async (dir: string) => (await Promise.all((await jsonNames(dir)).map((f) => text(`${dir}/${f}`)))).join('\n');

/** POST /projects/{id}/market-saved — 마켓 등록이 끝난 때부터 다시 3일. 언제 지워지는지 돌려준다(안 지우면 null) */
export async function markMarketSaved(id: string) {
  return { expiresAt: expiresAt(await updateProject(id, (p) => p)) };
}

type DraftRef = { projectId?: string | null; updatedAt: string };

/** 상세페이지와 그 사진을 완전히 지운다. 다른 상세페이지·초안이 쓰는 사진은 남긴다. 상세페이지가 되기 전 초안이면 id 없이 draftFile만 */
export async function purge(id: string | null, draftFile?: string) {
  const otherProjects = (await jsonNames('projects')).filter((f) => f !== `${id}.json`);
  const drafts = await Promise.all((await jsonNames('drafts')).map(async (f) => ({ f, body: await text(`drafts/${f}`) })));
  const mine = drafts.filter((d) => (id ? (JSON.parse(d.body || '{}') as Partial<DraftRef>).projectId === id : d.f === draftFile));
  const own = [...(id ? [await text(`projects/${id}.json`), await allText(`project-versions/${id}`)] : []), ...mine.map((d) => d.body)].join('\n');
  const others = [
    ...(await Promise.all(otherProjects.map(async (f) => `${await text(`projects/${f}`)}\n${await allText(`project-versions/${f.slice(0, -5)}`)}`))),
    ...drafts.filter((d) => !mine.includes(d)).map((d) => d.body),
  ].join('\n');

  const uploads = [...new Set(own.match(/uploads\/[\w-]+\/[\w-]+\.\w+/g) ?? [])].filter((p) => !others.includes(p));
  const assets = (await readJson<AssetRecord[]>('assets.json', [])).filter((a) => ((id && a.projectId === id) || own.includes(a.id)) && !others.includes(a.id));
  const clips = !id ? [] : (await listFiles('files/assets')).filter((f) => f.startsWith(`motion-${id}-`) && !others.includes(f)).map((f) => `assets/${f}`);
  for (const p of [...uploads, ...assets.map((a) => a.path), ...clips]) await removeData(`files/${p}`);
  const gone = new Set(assets.map((a) => a.id));
  if (gone.size) await updateJson<AssetRecord[]>('assets.json', [], (list) => list.filter((a) => !gone.has(a.id)));
  if (id) for (const dir of [`files/assets/hero-uploads/${id}`, `files/projects/${id}`, `project-versions/${id}`]) await removeTree(dir);
  for (const d of mine) await removeData(`drafts/${d.f}`);
  if (id) await removeData(`projects/${id}.json`); // 맨 마지막 — 중간에 멈춰도 다음 번에 이어서 지운다
}

/** 기한이 지난 것과, 사용자가 이미 영구 삭제한 것을 지운다 */
export async function sweepExpired(now = Date.now()) {
  if (!usesBucket()) return;
  const expired = (d: { updatedAt: string }) => Date.parse(expiresAt(d, true)!) <= now;
  const logged = (err: unknown) => console.error('[상세페이지 정리]', err instanceof Error ? err.message : err);
  for (const f of await jsonNames('projects')) {
    const p = await readJson<ProjectRecord | null>(`projects/${f}`, null);
    if (p && (p.status === 'deleted' || expired(p))) await purge(p.id).catch(logged);
  }
  // 아직 상세페이지가 되지 않은 초안 (상세페이지가 있는 초안은 위에서 함께 지운다)
  const alive = new Set(await jsonNames('projects'));
  for (const f of await jsonNames('drafts')) {
    const d = await readJson<DraftRef | null>(`drafts/${f}`, null);
    if (d && !alive.has(`${d.projectId}.json`) && expired(d)) await purge(null, f).catch(logged);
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
