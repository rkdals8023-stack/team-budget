# 팀 예산관리 (가상 데이터)

구글 스프레드시트를 DB로 쓰는 팀 예산관리 페이지. 서버는 Apps Script 웹앱, 화면은 GitHub Pages.

> ⚠ **가상 데이터 전용.** 로그인이 없고, 웹앱 주소(페이지 소스에 공개됨)를 아는 사람은 누구나 읽고 쓸 수 있습니다. 페이지에 비밀번호를 넣어도 브라우저에서 보이므로 보안이 되지 않습니다.

## 구성
- `apps-script/Code.gs` — 스프레드시트에 연결된 Apps Script 에 붙여 넣는 서버 코드
- `docs/` — GitHub Pages 로 공개하는 화면 (`index.html`, `app.js`, `config.js`)

## 설치
1. 새 구글 스프레드시트 → 확장 프로그램 → Apps Script → `Code.gs` 붙여 넣기 → `setupSheets` 실행
2. 배포 → 새 배포 → 웹 앱 (실행: 나, 액세스: 모든 사용자) → 웹 앱 URL 복사
3. `docs/config.js` 의 `WEB_APP_URL` 에 URL 넣기
4. GitHub 저장소 Settings → Pages → Branch `main` / 폴더 `/docs`

## 기능
- 부서·항목·기간 필터, 예산 대비 집행률 표 (80% 주의, 100% 초과 경고)
- 지출 등록·수정·삭제 (삭제는 상태만 `삭제` 로 바꿈)
- 서버 검증: 금액은 양의 정수, 예산 시트에 있는 부서·항목만 허용
- 모든 변경은 `변경이력` 시트에 기록, 동시 저장은 LockService 로 보호

자세한 내용은 `prd.md`, 진행 상황은 `status.md`.
