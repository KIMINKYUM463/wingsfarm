@AGENTS.md

## 프로젝트 개요
- 윙스팜AI: 농수산물 위탁판매 셀러용 AI 운영툴. Next.js 16 App Router + React 19 + Tailwind v4, 상세페이지 편집기(Konva)는 `src/app/(lever)` 별도 루트 레이아웃.
- 명령: `npm run dev`(scripts/dev.mjs), `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.
- 환경변수는 `.env.example`에 이름만. `.env*`는 읽거나 커밋하지 않는다.
- 숏폼 ver2(`/shortform-v2`, `src/lib/wings-shopping-v2`, `src/components/wings-shopping-v2`, `src/app/api/wings-shopping-v2`)는 다른 프로젝트(wingsAIStudio)에서 복제한 코드라 Next 16 차이로 고친 곳이 있다.
- 인수인계 문서: 루트 `HANDOVER.md`부터 읽는다.

<!-- handover-auto-update -->
## 인수인계 자동 업데이트
작업을 시작할 때 `HANDOVER.md` 를 읽고, 작업을 마치기 전에 해당하는 것을 고친다. 계정이나 컴퓨터가 바뀌어도 이어갈 수 있어야 한다.
- 개발을 마치면: `PROJECT_STATUS.md`(기능 상태·마지막 작업·정확한 재개 지점), `HANDOVER.md`(Git 브랜치·변경 상태·다음 할 일)
- 새 기능·중요한 기술 결정: `DEVELOPMENT_HISTORY.md` 에 날짜와 이유
- 오류를 만나고 풀면: 증상·원인·해결·실패한 방법을 `DEVELOPMENT_HISTORY.md`, 아직 못 풀었으면 `PROJECT_STATUS.md`
- 사용자 요구가 바뀌면: 바로 `USER_REQUIREMENTS.md`
- 남은 일: `TODO.md` 의 완료·미완료 갱신
- 문서를 믿기 전에 `git status`·`git log`·실제 파일과 맞는지 확인하고, 다르면 코드에 맞춰 문서를 고친다
- 비밀값·개인정보는 문서에 쓰지 않는다. 공개 저장소에서는 위 5개 문서를 커밋하지 않는다
