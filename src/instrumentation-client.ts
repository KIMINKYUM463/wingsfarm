import { copyRich } from "@/lib/copyRich";

/**
 * 브라우저는 https·localhost가 아닌 주소(예: 같은 와이파이의 다른 PC·휴대폰에서 http://192.168…)에서
 * 아래 두 기능을 없앤다. 없으면 복사 버튼·보관함 저장·상품 추가가 멈추므로 화면이 뜨기 전에 채워 둔다.
 */
if (!crypto.randomUUID) {
  crypto.randomUUID = () => {
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
}
if (!navigator.clipboard) {
  Object.defineProperty(navigator, "clipboard", {
    value: {
      writeText: async (text: string) => {
        if (!copyRich(text)) throw new Error("복사하지 못했어요.");
      },
    },
  });
}
