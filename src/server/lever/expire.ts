import 'server-only';
import { asAccount, forEachMember, listAccounts } from '@/server/member/accounts';
import { membersOn } from '@/server/member/context';
import { BUCKET as MARKET_BUCKET } from '@/server/market/images';
import type { AssetRecord } from './assets';
import { removeMarketDraft, sweepMarketDrafts } from './marketDrafts';
import { updateProject, type ProjectRecord } from './projects';
import { expiresAt, listFiles, readBinary, readJson, removeData, removeTree, updateJson, usesBucket } from './store';
import { createSupabaseStorage, supabaseConfig, type StoredFile } from './supabaseStorage';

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
  await sweepMarketDrafts(now).catch(logged);
}

export const sweepAll = () => (membersOn() ? forEachMember(() => sweepExpired()) : sweepExpired());

const MB = 1024 * 1024;
const BUSY_MS = 3600_000;

type Item = { kind: 'project' | 'draft' | 'marketDraft' | 'clip' | 'upload' | 'market'; path: string; member: string | null; id: string; size: number; updatedAt: string };

/** 지워도 되는 것만 오래된 순으로. 회원 명부·설정·템플릿·상품 정보는 여기 들어오지 않는다. 한 시간 안에 손댄 것도 뺀다 */
export function deletable(files: StoredFile[], market: StoredFile[], members: boolean, now = Date.now()): Item[] {
  const items: Item[] = market.map((f) => ({ ...f, kind: 'market', member: null, id: f.path }));
  for (const f of files) {
    const m = /^(?:members\/([0-9a-f]{32})\/)?(projects|drafts|market-drafts|files\/shortform\/output|files\/shortform\/products\/[^/]+\/uploads)\/([^/]+)$/.exec(f.path);
    if (!m || Boolean(m[1]) !== members) continue;
    const kind = m[2] === 'projects' ? 'project' : m[2] === 'drafts' ? 'draft' : m[2] === 'market-drafts' ? 'marketDraft' : m[2] === 'files/shortform/output' ? 'clip' : 'upload';
    if ((kind === 'project' || kind === 'draft' || kind === 'marketDraft') && !m[3].endsWith('.json')) continue;
    items.push({ ...f, path: m[1] ? f.path.slice(`members/${m[1]}/`.length) : f.path, kind, member: m[1] ?? null, id: m[3] });
  }
  return items.filter((i) => Date.parse(i.updatedAt) < now - BUSY_MS).sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt));
}

async function removeItem({ kind, path, id }: Item) {
  if (kind === 'project') return purge(id.slice(0, -5));
  if (kind === 'marketDraft') return void (await removeMarketDraft(id.slice(0, -5)));
  if (kind === 'draft') {
    // 상세페이지가 있는 초안은 그 상세페이지 차례에 함께 지운다
    const { projectId } = await readJson<Partial<DraftRef>>(path, {});
    return projectId && (await readBinary(`projects/${projectId}.json`)) ? undefined : purge(null, id);
  }
  await removeData(path);
  // 목록에 열리지 않는 영상이 남지 않게 기록에서도 뺀다
  if (kind === 'clip')
    await updateJson<{ result?: unknown }[]>('files/shortform/jobs.json', [], (jobs) =>
      jobs.filter((j) => ![id, encodeURIComponent(id)].some((name) => JSON.stringify(j.result ?? null).includes(name))),
    );
  if (kind === 'upload')
    await updateJson<{ id: string }[]>(path.replace(/uploads\/[^/]+$/, 'assets.json'), [], (list) => list.filter((a) => !id.startsWith(`${a.id}.`)));
}

/** Supabase가 85% 넘게 차면 70%가 될 때까지 오래된 것부터 지운다. 용량은 회원 모두가 함께 쓴다 */
export async function freeSpace(now = Date.now()) {
  const cfg = supabaseConfig();
  if (!cfg) return;
  const limit = (Number(process.env.SUPABASE_LIMIT_MB) || 1000) * MB;
  const pages = createSupabaseStorage(cfg);
  const market = createSupabaseStorage({ ...cfg, bucket: MARKET_BUCKET });
  const scan = async () => {
    const [p, m] = await Promise.all([pages.listAll(), market.listAll()]);
    return { p, m, used: [...p, ...m].reduce((sum, f) => sum + f.size, 0) };
  };
  const first = await scan();
  let used = first.used;
  if (used < limit * 0.85) return;

  // 상세페이지를 디스크에 두는 PC에서는 쿠팡에 올리다 남은 사진만 지운다
  const items = deletable(usesBucket() ? first.p : [], first.m, membersOn(), now);
  const accounts = new Map(membersOn() ? (await listAccounts()).map((a) => [a.id, a]) : []);
  let count = 0;
  for (const item of items) {
    if (used <= limit * 0.7) break;
    try {
      if (item.kind === 'market') await market.remove(item.path);
      else if (item.member) {
        const account = accounts.get(item.member);
        if (!account) continue;
        await asAccount(account, () => removeItem(item));
      } else await removeItem(item);
      count++;
      // 상세페이지는 딸린 사진까지 지워지므로 다시 잰다
      used = item.kind === 'project' || item.kind === 'draft' || item.kind === 'marketDraft' ? (await scan()).used : used - item.size;
    } catch (err) {
      console.error('[용량 확보]', err instanceof Error ? err.message : err);
    }
  }
  console.log(`[용량 확보] 오래된 자료 ${count}개 정리, 지금 ${Math.round(used / MB)}MB / ${Math.round(limit / MB)}MB`);
}

let started = false;
/** 계속 켜져 있는 서버용: 기한 지난 것은 6시간마다, 용량은 10분마다 확인 */
export function startExpireRunner() {
  if (started) return;
  started = true;
  const tick = () => void sweepAll().catch((err) => console.error('[상세페이지 정리]', err));
  setTimeout(tick, 5 * 60_000).unref?.();
  setInterval(tick, 6 * 3600_000).unref?.();
  // ponytail: 10분 사이에 남은 15%를 다 채우면 그 업로드는 실패한다. 회원이 많아지면 업로드 때마다 확인한다
  let busy = false;
  const check = async () => {
    if (busy) return;
    busy = true;
    await freeSpace().catch((err) => console.error('[용량 확보]', err instanceof Error ? err.message : err));
    busy = false;
  };
  setTimeout(check, 60_000).unref?.();
  setInterval(check, 10 * 60_000).unref?.();
}
