/**
 * Supabase Storage(비공개 버킷) REST 클라이언트 — 상세페이지 저장소의 배포용 백엔드.
 * Vercel 서버는 디스크에 쓸 수 없으므로 JSON·이미지를 전부 버킷 한 곳에 `.data/detail-page`와 같은 경로로 저장한다.
 * service_role 키를 쓰므로 반드시 서버에서만 import한다.
 */
export interface SupabaseConfig {
  url: string;
  key: string;
  bucket: string;
}

export const supabaseConfig = (): SupabaseConfig | null => {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && key ? { url, key, bucket: process.env.SUPABASE_BUCKET?.trim() || 'detail-page' } : null;
};

export interface StoredFile {
  path: string;
  size: number;
  updatedAt: string;
}

const LIST_PAGE = 1000;

/** Supabase 키는 ASCII 일부 문자만 받고 한글은 거부한다(InvalidKey). 그런 경로 조각은 `x--`+UTF-8 hex로 바꿔 저장하고 목록에서 되돌린다 */
const KEY_PREFIX = 'x--';
export const toStorageName = (name: string) =>
  /^[\w!\-.*'() &$@=;:+,?]+$/.test(name) && !name.startsWith(KEY_PREFIX) ? name : KEY_PREFIX + Buffer.from(name, 'utf8').toString('hex');
export const fromStorageName = (name: string) =>
  name.startsWith(KEY_PREFIX) && /^[0-9a-f]*$/.test(name.slice(KEY_PREFIX.length))
    ? Buffer.from(name.slice(KEY_PREFIX.length), 'hex').toString('utf8')
    : name;

const storageKey = (relPath: string) => relPath.split('/').filter(Boolean).map(toStorageName).join('/');
const encodePath = (relPath: string) => storageKey(relPath).split('/').map(encodeURIComponent).join('/');

const contentTypeOf = (relPath: string) => (relPath.endsWith('.json') ? 'application/json' : 'application/octet-stream');

/** Supabase는 없는 파일·버킷을 404 또는 400 + {"statusCode":"404"}로 알려준다 */
export const isMissing = (status: number, body: string) =>
  status === 404 || (status === 400 && /"statusCode"\s*:\s*"404"|not[ _]found/i.test(body));

export class SupabaseStorageError extends Error {
  constructor(action: string, status: number, body: string) {
    super(`Supabase Storage ${action} 실패 (${status}): ${body.slice(0, 200)}`);
  }
}

export function createSupabaseStorage(config: SupabaseConfig, fetchImpl: typeof fetch = fetch) {
  const base = `${config.url}/storage/v1`;
  const auth = { apikey: config.key, Authorization: `Bearer ${config.key}` };
  const objectUrl = (relPath: string) => `${base}/object/${config.bucket}/${encodePath(relPath)}`;

  const call = (url: string, init: RequestInit = {}) =>
    fetchImpl(url, { ...init, cache: 'no-store', headers: { ...auth, ...init.headers } });

  const postJson = (url: string, body: unknown) =>
    call(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  const fail = async (action: string, res: Response): Promise<never> => {
    throw new SupabaseStorageError(action, res.status, await res.text().catch(() => ''));
  };

  let bucketReady: Promise<void> | null = null;
  /** 버킷이 없으면 비공개로 만든다 (이미 있으면 그대로) */
  const ensureBucket = () =>
    (bucketReady ??= (async () => {
      const res = await postJson(`${base}/bucket`, { id: config.bucket, name: config.bucket, public: false });
      if (res.ok || res.status === 409) return;
      const body = await res.text();
      if (/already exists|Duplicate/i.test(body)) return;
      bucketReady = null;
      throw new SupabaseStorageError('버킷 생성', res.status, body);
    })());

  async function read(relPath: string): Promise<Buffer | null> {
    const res = await call(`${base}/object/authenticated/${config.bucket}/${encodePath(relPath)}`);
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    const body = await res.text().catch(() => '');
    if (isMissing(res.status, body)) return null;
    throw new SupabaseStorageError('읽기', res.status, body);
  }

  async function write(relPath: string, data: string | Buffer) {
    const upload = () =>
      call(objectUrl(relPath), {
        method: 'POST',
        headers: { 'Content-Type': contentTypeOf(relPath), 'x-upsert': 'true', 'Cache-Control': 'no-cache' },
        body: typeof data === 'string' ? data : new Uint8Array(data),
      });
    let res = await upload();
    if (!res.ok && isMissing(res.status, await res.clone().text())) {
      await ensureBucket();
      res = await upload();
    }
    if (!res.ok) await fail('저장', res);
  }

  /** 파일이 없을 때만 만든다. 이미 있으면 false (여러 서버 사이의 잠금용) */
  async function create(relPath: string, data: string): Promise<boolean> {
    const upload = () =>
      call(objectUrl(relPath), {
        method: 'POST',
        headers: { 'Content-Type': contentTypeOf(relPath), 'x-upsert': 'false', 'Cache-Control': 'no-cache' },
        body: data,
      });
    let res = await upload();
    if (!res.ok && isMissing(res.status, await res.clone().text())) {
      await ensureBucket();
      res = await upload();
    }
    if (res.ok) return true;
    const body = await res.text();
    if (res.status === 409 || /"statusCode"\s*:\s*"409"|Duplicate|already exists/i.test(body)) return false;
    throw new SupabaseStorageError('잠금', res.status, body);
  }

  async function remove(relPath: string) {
    const res = await call(`${base}/object/${config.bucket}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: [storageKey(relPath)] }),
    });
    if (res.ok) return;
    const body = await res.text();
    if (!isMissing(res.status, body)) throw new SupabaseStorageError('삭제', res.status, body);
  }

  /** 폴더 바로 아래 파일 이름 목록 (하위 폴더 제외) */
  const list = async (relDir: string) => (await entries(relDir)).filter((item) => !item.folder).map((item) => item.name);

  /** 폴더 바로 아래 하위 폴더 이름 목록 */
  const listFolders = async (relDir: string) => (await entries(relDir)).filter((item) => item.folder).map((item) => item.name);

  async function entries(relDir: string): Promise<{ name: string; folder: boolean }[]> {
    const names: { name: string; folder: boolean }[] = [];
    for (let offset = 0; ; offset += LIST_PAGE) {
      const res = await postJson(`${base}/object/list/${config.bucket}`, {
        prefix: storageKey(relDir),
        limit: LIST_PAGE,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (!res.ok) {
        if (isMissing(res.status, await res.clone().text())) return names;
        await fail('목록', res);
      }
      const page = (await res.json()) as { name: string; id: string | null }[];
      names.push(...page.map((item) => ({ name: fromStorageName(item.name), folder: item.id === null })));
      if (page.length < LIST_PAGE) return names;
    }
  }

  /** 버킷의 모든 파일과 크기 (하위 폴더 포함). 버킷이 없으면 빈 목록 */
  async function listAll(): Promise<StoredFile[]> {
    const files: StoredFile[] = [];
    for (let cursor: string | undefined; ; ) {
      const res = await postJson(`${base}/object/list-v2/${config.bucket}`, { prefix: '', limit: LIST_PAGE, with_delimiter: false, cursor });
      if (!res.ok) await fail('전체 목록', res);
      const page = (await res.json()) as { hasNext: boolean; nextCursor?: string; objects: { name: string; updated_at: string; metadata: { size?: number } | null }[] };
      files.push(...page.objects.map((o) => ({ path: o.name.split('/').map(fromStorageName).join('/'), size: o.metadata?.size ?? 0, updatedAt: o.updated_at })));
      if (!page.hasNext || !page.nextCursor) return files;
      cursor = page.nextCursor;
    }
  }

  /** 파일 하나 또는 폴더 전체 삭제 (Supabase는 폴더째 지우기가 없어 하나씩 찾아 지운다) */
  async function removeTree(relPath: string): Promise<void> {
    for (const item of await entries(relPath)) {
      const child = `${relPath}/${item.name}`;
      await (item.folder ? removeTree(child) : remove(child));
    }
    await remove(relPath);
  }

  /** 브라우저가 Vercel을 거치지 않고 Supabase로 바로 PUT 업로드하는 주소 (Vercel 요청 4.5MB 제한 회피) */
  async function signedUploadUrl(relPath: string) {
    const request = () => postJson(`${base}/object/upload/sign/${config.bucket}/${encodePath(relPath)}`, {});
    let res = await request();
    if (!res.ok && isMissing(res.status, await res.clone().text())) {
      await ensureBucket();
      res = await request();
    }
    if (!res.ok) await fail('업로드 주소 발급', res);
    const { url } = (await res.json()) as { url: string };
    const signedUrl = `${base}${url}`;
    return { token: new URL(signedUrl).searchParams.get('token') ?? '', signedUrl };
  }

  return { read, write, create, remove, removeTree, list, listFolders, listAll, signedUploadUrl };
}

export type SupabaseStorage = ReturnType<typeof createSupabaseStorage>;
