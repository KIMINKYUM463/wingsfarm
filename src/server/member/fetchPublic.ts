/** 화면이 보낸 주소를 서버가 대신 받을 때: 인터넷 공개 주소만 허용한다 (내부망·클라우드 정보 주소 차단) */
import { lookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

// 한 목록에 섞으면 IPv4가 '::ffff:…'로 IPv6 규칙에도 걸려서 따로 둔다
const blocked4 = new BlockList();
const blocked6 = new BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const)
  blocked4.addSubnet(ip, bits, 'ipv4');
// 공개 IPv6(2000::/3)만 두고 나머지와 IPv4를 감싸는 주소대를 막는다
for (const [ip, bits] of [['::', 3], ['4000::', 2], ['8000::', 1], ['2002::', 16], ['2001::', 32]] as const) blocked6.addSubnet(ip, bits, 'ipv6');

export const isPublicIp = (ip: string) => (isIP(ip) === 4 ? !blocked4.check(ip) : isIP(ip) === 6 && !blocked6.check(ip, 'ipv6'));

const REFUSED = '받을 수 없는 주소예요';
/** 이름을 찾은 바로 그 IP로 접속하므로, 확인 뒤에 주소가 바뀌는 속임수도 통하지 않는다 */
const publicLookup: LookupFunction = (host, options, done) =>
  lookup(host, { ...options, all: true }, (err, list) => {
    if (err) return done(err, '', 0);
    const ok = list.filter((a) => isPublicIp(a.address));
    if (!ok.length) return done(new Error(REFUSED), '', 0);
    return options.all ? done(null, ok) : done(null, ok[0].address, ok[0].family);
  });

export function fetchPublic(address: string, maxBytes: number, redirects = 3): Promise<{ type: string; data: Buffer }> {
  return new Promise((resolve, reject) => {
    const url = new URL(address);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!/^https?:$/.test(url.protocol) || url.port || url.username || (isIP(host) && !isPublicIp(host))) return reject(new Error(REFUSED));
    const req = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, { lookup: publicLookup, headers: { 'User-Agent': 'WingsFarmShortform/1.0' }, signal: AbortSignal.timeout(30_000) }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(Promise.resolve().then(() => fetchPublic(new URL(res.headers.location!, url).href, maxBytes, redirects - 1)));
      }
      if (status !== 200) {
        res.resume();
        return reject(new Error('파일을 받지 못했어요'));
      }
      const parts: Buffer[] = [];
      let size = 0;
      res.on('data', (b: Buffer) => {
        size += b.length;
        if (size > maxBytes) return void req.destroy(new Error('파일이 너무 커요'));
        parts.push(b);
      });
      res.on('error', reject);
      res.on('end', () => resolve({ type: (res.headers['content-type'] ?? '').toLowerCase(), data: Buffer.concat(parts) }));
    });
    req.on('error', reject);
    req.end();
  });
}
