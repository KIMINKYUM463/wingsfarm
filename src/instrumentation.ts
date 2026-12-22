/** 서버가 켜질 때 한 번: 숏폼 예약 업로드·자동 발주 러너 시작 (Node 런타임에서만) */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.VERCEL) return;
  const { startPublishRunner } = await import('@/server/social/publish');
  startPublishRunner();
  const { startAutoOrderRunner } = await import('@/server/autoOrder/run');
  startAutoOrderRunner();
  const { startExpireRunner } = await import('@/server/lever/expire');
  startExpireRunner();
}
