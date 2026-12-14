# CLAUDE.md — 팀 예산관리

구글 시트를 DB로 쓰고, Apps Script 웹앱이 읽기·쓰기를 맡고, GitHub Pages 정적 페이지가 화면을 맡는 팀 예산관리 도구.

## 작업 규칙 (반드시 지킬 것)

1. **작업을 시작하면 먼저 읽는다**: `prd.md` → `plan.md` → `status.md` 순서로 읽고, 지금 어느 단계인지 확인한 뒤 시작한다.
2. **plan 대로 진행하되, 할 수 있는 일은 알아서 한다** (2026-12-14 사용자 지시): Claude 가 할 수 있는 결정·구현·시험은 묻지 않고 진행한다. 사용자에게는 **직접 해야만 하는 일**(구글 계정에서 붙여 넣기·실행·배포, 주소 복사 등)만 짧게 알린다. 단, plan 의 큰 방향을 바꾸거나 외부에 공개하는 일(GitHub 공개 등)은 먼저 확인받는다.
3. **단계가 끝나면 status 갱신**: `status.md` 의 단계 표, 현재 단계, 작업 기록을 고친다. 사용자가 직접 할 일이 남았으면 "사용자 대기" 로 적는다.
4. **가상 데이터만 쓴다**: 실제 부서명·사람 이름·금액·거래처를 넣지 않는다. 간이 로그인(prd 7장)이 있지만 강한 보안이 아니기 때문이다.
5. **비밀값을 파일에 쓰지 않는다**: 스프레드시트 ID, API 키, 토큰, 비밀번호(사용자 계정 비밀번호 포함), 개인 이메일을 코드·문서·커밋에 넣지 않는다. 예외: 사용자가 2026-12-14 명시 요청해 공용 입장 비밀번호(`PASSCODE`)를 Code.gs 에 적었다 (공개 저장소라 보안 효과 없음을 안내함). (웹앱 주소는 `docs/config.js` 에만 둔다. 공개되는 값이라는 점은 prd.md 의 보안 한계 참고.)
6. **모르면 묻는다**: 요구사항이 애매하거나 문서와 다르게 해야 할 이유가 생기면 추측해서 진행하지 말고 사용자에게 묻는다.

## 구조

```
apps-script/Code.gs   # Apps Script 웹앱 (시트 읽기·쓰기, setupSheets)
docs/index.html       # GitHub Pages 화면
docs/app.js           # 화면 로직 (API 호출, 렌더링)
docs/config.js        # WEB_APP_URL 한 줄
prd.md / plan.md / status.md
```

## 기술 약속

- 빌드 도구·프레임워크·외부 라이브러리 없이 순수 HTML/CSS/JS. 화면 문구는 한국어.
- 화면 → Apps Script 요청은 **항상 `POST` + `Content-Type: text/plain`**, 본문은 JSON 문자열 `{"action": "...", ...}`. (CORS 사전요청을 피하기 위함)
- 응답은 JSON: 성공 `{"ok": true, "data": ...}`, 실패 `{"ok": false, "error": "메시지"}`. 경고가 있으면 `"warnings": [...]`.
- `login`/`logout` 외 모든 action 은 서버에서 `requireUser_(token)` 을 통과해야 한다. 새 action 을 추가할 때도 마찬가지.
- 쓰기 작업(등록·수정·삭제)은 `LockService.getScriptLock()` 안에서 처리하고, 같은 잠금 안에서 변경이력을 남긴다.
- 삭제는 행을 지우지 않고 `상태` 를 `삭제` 로 바꾼다.
- 시간대는 `Asia/Seoul`, 날짜는 `yyyy-MM-dd`, 수정일시는 `yyyy-MM-dd HH:mm:ss`.
- Code.gs 는 사용자가 Apps Script 편집기에 **통째로 붙여 넣는** 한 파일로 유지한다.
