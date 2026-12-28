// 쿠팡 OPEN API 중계 서버 (Cloud Run, 고정 IP로 나감)
// 쿠팡은 쿠팡윙에 등록한 IP에서 온 요청만 받는다. Vercel 은 IP가 매번 바뀌어서 이 서버를 거친다.
// 윙스팜AI만 부를 수 있다(RELAY_TOKEN). 키는 요청마다 받아 서명에만 쓰고 저장·기록하지 않는다.
import crypto from 'node:crypto';
import http from 'node:http';

const TOKEN = process.env.RELAY_TOKEN || '';
const COUPANG = 'https://api-gateway.coupang.com';
// 쿠팡 API 경로만 허용 (다른 곳으로 중계 못 하게)
const ALLOWED = /^\/v2\/providers\/[a-z_]+\/apis\/api\/v\d+\//;

/** 쿠팡 HMAC 서명 (signed-date: yyMMddTHHmmssZ) */
export function sign(secretKey, method, path, query, now = new Date()) {
  const iso = now.toISOString(); // 2026-12-05T11:22:33.444Z
  const signed = iso.slice(2, 4) + iso.slice(5, 7) + iso.slice(8, 10) + 'T' + iso.slice(11, 13) + iso.slice(14, 16) + iso.slice(17, 19) + 'Z';
  const sig = crypto.createHmac('sha256', secretKey).update(signed + method + path + query).digest('hex');
  return { signed, sig };
}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

export async function handle(req, res) {
  if (req.method === 'GET' && req.url === '/ip') {
    // 이 서버가 밖으로 나가는 IP 확인용 (쿠팡윙에 등록할 IP)
    const r = await fetch('https://api.ipify.org').then((x) => x.text()).catch((e) => String(e));
    return json(res, 200, { ip: r });
  }
  if (req.method !== 'POST' || req.url !== '/call') return json(res, 404, { error: 'not found' });
  const auth = req.headers.authorization || '';
  const ok = TOKEN && auth.length === TOKEN.length + 7 && crypto.timingSafeEqual(Buffer.from(auth), Buffer.from('Bearer ' + TOKEN));
  if (!ok) return json(res, 401, { error: 'unauthorized' });

  let p;
  try {
    p = JSON.parse(await readBody(req));
  } catch {
    return json(res, 400, { error: 'bad json' });
  }
  const { accessKey, secretKey, vendorId, method = 'GET', path = '', query = {}, body } = p || {};
  if (!accessKey || !secretKey || !ALLOWED.test(path) || !['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    return json(res, 400, { error: 'bad request' });
  }
  const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();
  const { signed, sig } = sign(secretKey, method, path, q);
  try {
    const r = await fetch(COUPANG + path + (q ? '?' + q : ''), {
      method,
      headers: {
        Authorization: `CEA algorithm=HmacSHA256, access-key=${accessKey}, signed-date=${signed}, signature=${sig}`,
        'Content-Type': 'application/json;charset=UTF-8',
        'X-Requested-By': vendorId || '',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    const text = await r.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { message: text.slice(0, 500) }; }
    return json(res, 200, { status: r.status, data });
  } catch (e) {
    return json(res, 502, { error: `쿠팡 연결 실패: ${e instanceof Error ? e.message : e}` });
  }
}

// npm start(= node server.mjs --serve)일 때만 서버를 켠다 (테스트에서 import 할 때는 안 켬)
if (process.argv.includes('--serve')) {
  const port = Number(process.env.PORT || 8080);
  http.createServer((req, res) => handle(req, res).catch(() => json(res, 500, { error: 'server error' }))).listen(port, () => console.log(`coupang relay :${port}`));
}
