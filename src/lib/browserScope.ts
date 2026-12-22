/** 한 브라우저를 여러 회원이 써도 저장한 자료가 섞이지 않게, 로그인한 회원 표시(wf-uid 쿠키)를 이름 뒤에 붙인다. 회원 모드가 아니면 그대로 */
export function scoped(name: string): string {
  const uid = typeof document === "undefined" ? undefined : /(?:^|; )wf-uid=([0-9a-f]{32})/.exec(document.cookie)?.[1];
  return uid ? `${name}:${uid}` : name;
}
