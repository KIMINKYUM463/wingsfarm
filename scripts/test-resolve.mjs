// npm test 전용: Next.js처럼 '@/…' 줄임 경로와 확장자 없는 import('./nodes')를 node --test에서도 찾게 한다.
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const src = pathToFileURL(fileURLToPath(new URL('../src/', import.meta.url))).href;

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,', shortCircuit: true }; // Next가 빌드 때만 쓰는 표시
    if (specifier === 'next/server') specifier = 'next/server.js'; // 패키지에 exports가 없어 확장자를 붙여야 찾는다
    if (specifier.startsWith('@/')) specifier = src + specifier.slice(2);
    const relative = specifier.startsWith('.') || specifier.startsWith('file:');
    if (relative && !/\.[cm]?[jt]sx?$|\.json$/.test(specifier)) {
      const base = new URL(specifier, context.parentURL);
      for (const ext of ['.ts', '.tsx', '/index.ts', '/index.tsx']) {
        const url = new URL(base.href + ext);
        if (existsSync(fileURLToPath(url))) return next(url.href, context);
      }
    }
    return next(specifier, context);
  },
});
