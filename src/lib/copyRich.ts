/**
 * 글을 클립보드에 넣는다. html이면 서식(소제목·굵게)도 함께.
 * navigator.clipboard는 http 주소(예: 같은 와이파이의 다른 기기)에서 막혀 있어 copy 이벤트를 쓴다.
 */
export function copyRich(content: string, html = false): boolean {
  let done = false;
  const onCopy = (e: ClipboardEvent) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (html) {
      e.clipboardData!.setData("text/html", content);
      const doc = new DOMParser().parseFromString(content.replace(/<\/(p|h3)>/g, "</$1>\n"), "text/html");
      e.clipboardData!.setData("text/plain", doc.body.textContent!.replace(/\n{3,}/g, "\n\n").trim());
    } else e.clipboardData!.setData("text/plain", content);
    done = true;
  };
  document.addEventListener("copy", onCopy, true);
  document.execCommand("copy");
  document.removeEventListener("copy", onCopy, true);
  return done;
}
