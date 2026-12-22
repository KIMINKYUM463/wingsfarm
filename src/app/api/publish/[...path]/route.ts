import { withMember } from '@/server/member/request';
import { NextResponse } from 'next/server';
import {
  cancel,
  disconnect,
  enqueue,
  PLATFORMS,
  type Platform,
  publishStatus,
  tiktokAuthUrl,
  tiktokFinish,
  youtubeAuthUrl,
  youtubeFinish,
} from '@/server/social/publish';
import { threadsMe, threadsPost, ThreadsPostError } from '@/server/social/threads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const youtubeRedirect = (req: Request) => `${new URL(req.url).origin}/api/publish/youtube/callback`;
const fail = (e: unknown, status = 400) => NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status });

function page(title: string, body: string) {
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return new NextResponse(
    `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><body style="font-family:sans-serif;padding:40px;line-height:1.6"><h2>${esc(title)}</h2><p>${esc(body)}</p><p>이 창은 닫아도 돼요.</p><script>try{window.opener&&window.opener.postMessage('publish-connected','*')}catch(e){}</script>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}

export const GET = withMember(async (req: Request, ctx: RouteContext<'/api/publish/[...path]'>) => {
  const p = (await ctx.params).path.join('/');
  const url = new URL(req.url);
  try {
    if (p === 'status') return NextResponse.json({ ...publishStatus(), youtubeRedirect: youtubeRedirect(req) }, { headers: { 'Cache-Control': 'no-store' } });
    if (p === 'youtube/connect') return NextResponse.redirect(youtubeAuthUrl(youtubeRedirect(req)));
    if (p === 'youtube/callback') {
      const err = url.searchParams.get('error');
      if (err) return page('유튜브 연결 취소', err);
      await youtubeFinish(url.searchParams.get('code') ?? '', url.searchParams.get('state'), youtubeRedirect(req));
      return page('유튜브 연결 완료', '이제 숏폼 Studio에서 유튜브 쇼츠로 바로 올릴 수 있어요.');
    }
    if (p === 'tiktok/connect') return NextResponse.redirect(tiktokAuthUrl());
  } catch (e) {
    if (p.endsWith('callback')) return page('연결 실패', e instanceof Error ? e.message : String(e));
    return fail(e);
  }
  return fail('없는 API예요', 404);
});

export const POST = withMember(async (req: Request, ctx: RouteContext<'/api/publish/[...path]'>) => {
  const p = (await ctx.params).path.join('/');
  const body = await req.json().catch(() => ({}));
  try {
    if (p === 'upload') {
      const platforms = (Array.isArray(body.platforms) ? body.platforms : []).filter((x: string): x is Platform => PLATFORMS.includes(x as Platform));
      if (!platforms.length) throw new Error('올릴 곳을 하나 이상 골라 주세요');
      if (typeof body.file !== 'string') throw new Error('영상이 없어요');
      const items = enqueue({
        platforms,
        file: body.file,
        title: String(body.title ?? '').slice(0, 200),
        caption: String(body.caption ?? '').slice(0, 5000),
        ai: !!body.ai,
        at: body.at ? String(body.at) : undefined,
      });
      return NextResponse.json({ items });
    }
    if (p === 'threads/me') return NextResponse.json(await threadsMe());
    if (p === 'threads/post') {
      const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
      return NextResponse.json(await threadsPost({ text: str(body.text) ?? '', replyTo: str(body.replyTo), topic: str(body.topic), container: str(body.container) }));
    }
    if (p === 'cancel') {
      cancel(String(body.id));
      return NextResponse.json({ ok: true });
    }
    if (p === 'tiktok/finish') {
      await tiktokFinish(String(body.url ?? ''));
      return NextResponse.json({ ok: true });
    }
    if (p === 'disconnect' && (body.platform === 'youtube' || body.platform === 'tiktok')) {
      disconnect(body.platform);
      return NextResponse.json({ ok: true });
    }
  } catch (e) {
    if (e instanceof ThreadsPostError) return NextResponse.json({ error: e.message, container: e.container || undefined }, { status: 400 });
    return fail(e);
  }
  return fail('없는 API예요', 404);
});
