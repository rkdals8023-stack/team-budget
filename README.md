# 팀 예산관리 (가상 데이터)

구글 스프레드시트를 DB로 쓰는 팀 예산관리 페이지. 서버는 Apps Script 웹앱, 화면은 GitHub Pages.

> ⚠ **가상 데이터 권장.** 구글 시트 `사용자` 탭 기반의 간이 로그인이 있습니다. 서버가 모든 요청에서 로그인을 확인하지만, 구글 계정 로그인 수준의 보안은 아니므로 중요한 실제 데이터는 넣지 마세요.

## 구성
- `apps-script/Code.gs` — 스프레드시트에 연결된 Apps Script 에 붙여 넣는 서버 코드
- `docs/` — GitHub Pages 로 공개하는 화면 (`index.html`, `app.js`, `config.js`)

## 설치
1. 새 구글 스프레드시트 → 확장 프로그램 → Apps Script → `Code.gs` 붙여 넣기 → `setupSheets`, `setupLogin` 실행
   - `사용자` 탭에 아이디·이름·새비밀번호(8자 이상)·사용(Y) 입력 → `applyPasswords` 실행
2. 배포 → 새 배포 → 웹 앱 (실행: 나, 액세스: 모든 사용자) → 웹 앱 URL 복사
3. `docs/config.js` 의 `WEB_APP_URL` 에 URL 넣기
4. GitHub 저장소 Settings → Pages → Branch `main` / 폴더 `/docs`

## 기능
- 부서·항목·기간 필터, 예산 대비 집행률 표 (80% 주의, 100% 초과 경고)
- 지출 등록·수정·삭제 (삭제는 상태만 `삭제` 로 바꿈)
- 서버 검증: 금액은 양의 정수, 예산 시트에 있는 부서·항목만 허용
- 로그인한 사람만 조회·저장 가능, 작성자·작업자 자동 기록, 5회 틀리면 10분 잠금
- 모든 변경은 `변경이력` 시트에 기록, 동시 저장은 LockService 로 보호

자세한 내용은 `prd.md`, 진행 상황은 `status.md`.
