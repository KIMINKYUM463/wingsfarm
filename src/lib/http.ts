/** 우리 API에 JSON을 보내고, 실패하면 서버가 준 한국어 안내(error)로 예외를 던진다 */
export async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || "요청에 실패했습니다. 잠시 후 다시 시도해 주세요.");
  return json as T;
}

/** 화면에 보여 줄 오류 글. 연결 끊김(TypeError)·깨진 응답(SyntaxError)은 영어라 한국어로 바꾼다 */
export const errorMessage = (err: unknown, fallback: string) => {
  if (err instanceof TypeError || err instanceof SyntaxError) return "서버와 연결이 끊겼어요. 인터넷과 서버가 켜져 있는지 확인하고 다시 시도해 주세요.";
  return err instanceof Error && err.message ? err.message : fallback;
};
