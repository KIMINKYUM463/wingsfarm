import { NextResponse } from 'next/server';
import { createProject, listProjects, updateProject } from '@/lib/wings-shopping-v2/store';
import { runAnalyze } from '@/lib/wings-shopping-v2/pipeline';
import { err } from '@/lib/wings-shopping-v2/api';
import { isStoryMode } from '@/lib/wings-shopping-v2/types';

export const runtime = 'nodejs';

export async function GET() {
  const list = await listProjects();
  // cover: 목록 카드에 보일 장면 그림 (첫 사용 장면), stage: 어디까지 만들었는지
  // coverUrl: 만든 썸네일 → 영상 맨 앞 장면 → 첫 장면 → 찾은 영상 썸네일 순
  const media = (id: string, rel: string) => `/api/wings-shopping-v2/media/${id}/${rel}`;
  return NextResponse.json(list.map((p) => {
    const cover = (p.clips.find((c) => !c.excluded) ?? p.clips[0])?.id;
    const first = p.script?.beats.find((b) => b.clipId)?.clipId ?? cover;
    const coverUrl = p.thumbnail?.file ? `${media(p.id, p.thumbnail.file)}?v=${p.thumbnail.at ?? 0}`
      : first ? media(p.id, `frames/${first}.jpg`)
      : p.searchResults?.find((r) => r.thumbnail)?.thumbnail;
    return {
      id: p.id, name: p.name, createdAt: p.createdAt, hasOutput: !!p.output, mode: p.mode ?? 'remix', lang: p.lang, cover, coverUrl,
      stage: p.output ? 'done' : p.script?.beats.length ? 'script' : p.clips.length ? 'clips' : p.analysis ? 'analysis' : 'new',
    };
  }));
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { url?: string; mode?: string; item?: string };
  const item = body.item?.trim().slice(0, 40);
  const url = body.url?.trim();
  if (!item && (!url || !/^https?:\/\//.test(url))) return err('영상 URL 또는 품목명을 입력하세요');
  const p = item
    ? await updateProject((await createProject('', 'remix')).id, (x) => { x.item = item; x.name = item; })
    : await createProject(url!, isStoryMode(body.mode) ? body.mode : 'remix');
  void runAnalyze(p.id);
  return NextResponse.json(p, { status: 201 });
}
