import { randomUUID } from 'node:crypto';
import type { KonvaFrameElement } from '@/shared/types/konva';
import { templateAssetId } from '../assets';
import { fitTextToBox } from '../templates/nodes';
import { promotePhotoSlots } from './photoSlots';

export { looksLikePhotoSlot, promotePhotoSlots } from './photoSlots';

/**
 * Konva 프레임 JSON을 다루는 서버 유틸
 * (클라이언트 타입은 rootId 등 런타임 주입 필드를 요구하므로 서버에서는 느슨한 노드 타입을 쓴다)
 */
export interface FrameNode {
  type: string;
  id: string;
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  visible?: boolean;
  text?: string;
  assetId?: string;
  figmaImageRef?: string;
  children?: FrameNode[];
  [key: string]: unknown;
}

export const asNode = (frame: unknown) => frame as FrameNode;
export const asFrame = (node: FrameNode) => node as unknown as KonvaFrameElement;

export function* walk(node: FrameNode): Generator<FrameNode> {
  yield node;
  for (const child of node.children ?? []) yield* walk(child);
}

/** 디자이너 가이드 레이어 (에디터에서 숨김) */
const isGuideNode = (node: FrameNode) =>
  node.name === 'prompt' || (node.name ?? '').includes('꺼주세요');

export const isPromptNode = (node: FrameNode) => node.type === 'text' && node.name === 'prompt';

/** 상품 사진 자리 (AI 이미지 생성 대상) */
export const isImageSlot = (node: FrameNode) =>
  (node.name ?? '').includes('_image') && (node.type === 'rect' || node.type === 'path');

/** 템플릿 저장 전 정리: 가이드 숨김 + 최상위 좌표 (0, 0) */
export function sanitizeTemplateFrame(frame: FrameNode): FrameNode {
  const clone = structuredClone(frame);
  for (const node of walk(clone)) {
    if (isGuideNode(node)) node.visible = false;
  }
  return { ...clone, type: 'frame', x: 0, y: 0 };
}

/** 모든 하위 요소 id를 새로 발급 (같은 템플릿을 여러 번 써도 id가 겹치지 않게) */
export function cloneWithNewIds(frame: FrameNode, frameId: string): FrameNode {
  const clone = structuredClone(frame);
  for (const node of walk(clone)) node.id = randomUUID();
  clone.id = frameId;
  return clone;
}

/**
 * 템플릿 이미지 참조(figmaImageRef) → assetId
 * - 큰 사진·`_image` 자리의 샘플은 비운다 (상품 사진/AI 이미지로 채울 자리)
 * - 작은 아이콘·장식만 템플릿 이미지로 남긴다
 */
export function materializeTemplateImages(frame: FrameNode) {
  promotePhotoSlots(frame);
  polishTemplateTexts(frame);
  for (const node of walk(frame)) {
    if (!node.figmaImageRef) continue;
    node.assetId = templateAssetId(node.figmaImageRef);
    delete node.figmaImageRef;
  }
  return frame;
}

/** 글자 없이 괄호·기호만 있는 장식 칸 (예: 아이콘을 감싸는 "[    ]") */
export const isDecorativeText = (node: FrameNode) =>
  node.type === 'text' && /^[\s[\](){}<>#·•\-_|]*$/.test(String(node.text ?? ''));

/** 칸이 글자 두 개도 못 들어갈 만큼 좁은 라벨 (문구를 넣으면 한 글자씩 세로로 쪼개져 겹친다) */
const isTooNarrow = (node: FrameNode) => Number(node.width) > 0 && Number(node.width) < (Number(node.fontSize) || 16) * 2.2;

const isDarkFill = (fill: unknown) => {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(String(fill ?? ''));
  if (!m) return true;
  const [r, g, b] = m.slice(1).map(Number);
  return 0.299 * r + 0.587 * g + 0.114 * b < 150;
};

/**
 * 템플릿 → 페이지 글자 다듬기
 * - 장식 괄호 칸은 비운다 (AI가 문구를 채우면 좁은 칸에서 글자가 세로로 쪼개져 겹침)
 * - 상품 사진 자리 위에 놓인 글자에는 반대색 그림자를 깔아 사진이 복잡해도 읽히게 한다
 */
export function polishTemplateTexts(frame: FrameNode) {
  const slots: { x: number; y: number; w: number; h: number }[] = [];
  const texts: { node: FrameNode; parent: FrameNode; x: number; y: number }[] = [];
  const visit = (n: FrameNode, parent: FrameNode, px: number, py: number) => {
    const x = px + (Number(n.x) || 0);
    const y = py + (Number(n.y) || 0);
    if (isImageSlot(n)) slots.push({ x, y, w: Number(n.width) || 0, h: Number(n.height) || 0 });
    if (n.type === 'text') texts.push({ node: n, parent, x, y });
    n.children?.forEach((c) => visit(c, n, x, y));
  };
  frame.children?.forEach((c) => visit(c, frame, 0, 0));
  for (const { node, parent, x, y } of texts) {
    if (isDecorativeText(node)) { node.text = ''; continue; }
    const w = Number(node.width) || 0;
    const h = Number(node.height) || 0;
    const overPhoto = slots.some((s) => x < s.x + s.w && x + w > s.x && y < s.y + s.h && y + h > s.y);
    if (!overPhoto || node.shadowEnabled) continue;
    // 글자 뒤 반투명 띠 (글자색 반대). shortcut: 띠 폭은 템플릿 샘플 글자 수로 어림한다, 문구가 많이 길어지면 편집기에서 띠를 늘린다
    const fs = Number(node.fontSize) || 30;
    const pad = Math.round(fs * 0.55);
    const bandW = Math.min(w + pad * 2, Math.max(String(node.text ?? '').length, 10) * fs * 0.95 + pad * 2);
    const bx = (Number(node.x) || 0) + (node.align === 'center' ? (w - bandW) / 2 + pad : node.align === 'right' ? w - bandW + pad : 0) - pad;
    const band: FrameNode = {
      type: 'rect', id: randomUUID(), name: '글자 띠', x: bx, y: (Number(node.y) || 0) - pad * 0.5, width: bandW, height: h + pad,
      fill: isDarkFill(node.fill) ? 'rgba(255, 255, 255, 0.86)' : 'rgba(0, 0, 0, 0.55)', fillPriority: 'color', cornerRadius: Math.round((h + pad) / 2), visible: true, opacity: 1,
    };
    const kids = parent.children ?? [];
    kids.splice(kids.indexOf(node), 0, band);
  }
  return frame;
}

/** 이미 만든 페이지: 템플릿 샘플만 자리로 비우고, 잘리는 글자는 칸에 맞게 (판매자·AI 사진은 유지) */
export function normalizeSellerFrame(frame: FrameNode): FrameNode {
  const clone = structuredClone(frame);
  promotePhotoSlots(clone);
  for (const node of walk(clone)) if (node.type === 'text') fitTextToBox(node);
  return clone;
}

export const collectAssetIds = (frames: FrameNode[]) => {
  const ids = new Set<string>();
  for (const frame of frames) {
    for (const node of walk(frame)) if (node.assetId) ids.add(node.assetId);
  }
  return ids;
};

export const countImageSlots = (frame: FrameNode) => [...walk(frame)].filter(isImageSlot).length;

/** 숨김 처리된 prompt 텍스트 (디자이너가 남긴 문구 작성 가이드) */
export const collectPromptGuides = (frame: FrameNode) =>
  [...walk(frame)].filter(isPromptNode).map((n) => String(n.text ?? '').trim()).filter(Boolean);

export interface EditableText {
  id: string;
  text: string;
  fontSize: number;
}

/** AI가 다시 쓸 수 있는 텍스트 (보이는 텍스트만, 가이드 그룹 내부 제외) */
export function collectEditableTexts(frame: FrameNode): EditableText[] {
  const result: EditableText[] = [];
  const visit = (node: FrameNode) => {
    if (node.visible === false || isGuideNode(node)) return;
    if (node.type === 'text' && String(node.text ?? '').trim() && !isDecorativeText(node) && !isTooNarrow(node)) {
      result.push({ id: node.id, text: String(node.text), fontSize: Number(node.fontSize) || 16 });
    }
    node.children?.forEach(visit);
  };
  visit(frame);
  return result;
}

export function applyTexts(frame: FrameNode, texts: Record<string, string>) {
  for (const node of walk(frame)) {
    if (node.type === 'text' && typeof texts[node.id] === 'string' && texts[node.id].trim()) {
      node.text = texts[node.id];
      fitTextToBox(node);
    }
  }
  return frame;
}

export const findNode = (frame: FrameNode, id: string) => [...walk(frame)].find((n) => n.id === id);
