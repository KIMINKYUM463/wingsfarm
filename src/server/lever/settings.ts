import { saveMemberKeys } from '@/server/member/accounts';
import { env, membersOn, ownerKeysBlocked } from '@/server/member/context';
import 'server-only';
import { randomBytes } from 'node:crypto';
import { DEFAULT_COPY_MODEL, isCopyModelId, type CopyModelId, type CopyModelInfo } from '@/shared/constants/copyModels';
import { readJson, updateJson } from './store';

const FILE = 'settings.json';

export interface FigmaConfig {
  token: string;
  fileKey: string;
}

interface LeverSettings {
  /** 업로드 URL 서명용 비밀값 (최초 실행 시 생성) */
  secret?: string;
  geminiApiKey?: string;
  figma?: Partial<FigmaConfig>;
  /** 판매 문구를 쓰는 AI */
  copyModel?: CopyModelId;
}

export const readSettings = () => readJson<LeverSettings>(FILE, {});

export const updateSettings = (mutate: (current: LeverSettings) => LeverSettings) =>
  updateJson<LeverSettings>(FILE, {}, mutate);

export async function getSecret() {
  const { secret } = await readSettings();
  if (secret) return secret;
  return (await updateSettings((s) => ({ ...s, secret: s.secret ?? randomBytes(32).toString('hex') })))
    .secret!;
}

/** 화면에서 등록한 키 우선, 없으면 .env.local의 GEMINI_API_KEY */
export async function getGeminiApiKey(): Promise<string | null> {
  if (membersOn()) return env('GEMINI_API_KEY') || null;
  if (ownerKeysBlocked()) return null; // 예전에 화면에서 넣어 둔 회사 키도 쓰지 않는다
  const { geminiApiKey } = await readSettings();
  return geminiApiKey || env('GEMINI_API_KEY') || null;
}

/** 화면에서 넣은 Gemini 키 저장(null이면 삭제). 회원 모드에서는 다른 키와 함께 암호화해 둔다 */
export async function saveGeminiApiKey(key: string | null) {
  if (membersOn()) await saveMemberKeys({ GEMINI_API_KEY: key ?? '' });
  else await updateSettings(({ geminiApiKey: _old, ...rest }) => (key ? { ...rest, geminiApiKey: key } : rest));
}

export async function saveFigmaConfig(next: Partial<FigmaConfig>) {
  if (membersOn()) {
    await saveMemberKeys({ ...(next.token && { FIGMA_ACCESS_TOKEN: next.token }), ...(next.fileKey && { FIGMA_FILE_ID: next.fileKey }) });
  } else {
    await updateSettings((s) => ({ ...s, figma: { token: next.token || s.figma?.token, fileKey: next.fileKey || s.figma?.fileKey } }));
  }
}

export const maskKey = (key: string) =>
  key.length <= 8 ? '••••••••' : `${key.slice(0, 4)}${'•'.repeat(12)}${key.slice(-4)}`;

/** GET /settings/api-keys 응답 (미등록이면 null) */
export async function getApiKeyInfo() {
  const key = await getGeminiApiKey();
  return key ? { id: 'gemini', maskedKey: maskKey(key), isActive: true } : null;
}

export async function getCopyModel(): Promise<CopyModelId> {
  const { copyModel } = await readSettings();
  return isCopyModelId(copyModel) ? copyModel : DEFAULT_COPY_MODEL;
}

export async function getCopyModelInfo(): Promise<CopyModelInfo> {
  return { model: await getCopyModel(), openaiReady: Boolean(env('OPENAI_API_KEY')) };
}

/** 화면 등록값 우선, 없으면 FIGMA_ACCESS_TOKEN / FIGMA_FILE_ID 환경 변수 */
export async function getFigmaConfig(): Promise<Partial<FigmaConfig>> {
  if (ownerKeysBlocked()) return { token: '', fileKey: '' };
  const { figma } = await readSettings();
  return {
    token: figma?.token || env('FIGMA_ACCESS_TOKEN') || '',
    fileKey: figma?.fileKey || env('FIGMA_FILE_ID') || '',
  };
}
