/**
 * 팀 예산관리 — Apps Script 웹앱
 *
 * 배포: 실행 = 나, 액세스 = 모든 사용자
 * 요청: POST, Content-Type: text/plain, 본문 = JSON 문자열 {"action": "...", ...}
 * 응답: {"ok": true, "data": ..., "warnings": [...]} 또는 {"ok": false, "error": "...", "code": "AUTH"?}
 *
 * 로그인: '사용자' 시트의 아이디/비밀번호(해시)로 확인 → 토큰 발급 → login/logout 외 모든 요청에 token 필요.
 * 처음 한 번: setupLogin 실행 → 사용자 시트에 아이디·이름·새비밀번호 입력 → applyPasswords 실행.
 */

// ───────────────────────── 상수 ─────────────────────────
var TZ = 'Asia/Seoul';
var SHEET_BUDGET = '예산';
var SHEET_EXP = '지출';
var SHEET_HIST = '변경이력';
var H_BUDGET = ['부서', '항목', '연간예산'];
var H_EXP = ['ID', '일자', '부서', '항목', '금액', '내용', '작성자', '상태', '수정일시'];
var H_HIST = ['일시', '작업', '대상ID', '이전값', '새값', '작업자'];
var SHEET_USERS = '사용자';
var H_USERS = ['아이디', '이름', '새비밀번호', '사용', '비밀번호해시', '솔트'];
var SESSION_SEC = 6 * 60 * 60;   // 로그인 유지 6시간 (마지막 사용 기준)
var MAX_FAILS = 0;               // 0 = 잠금 끔 (사용자 요청 2026-12-14). 5 로 바꾸면 5번 틀릴 때 잠금
var LOCK_SEC = 10 * 60;          // 10분 동안 로그인 막기
var HASH_ROUNDS = 500;
var MIN_PW_LEN = 1;              // 사용자 요청으로 짧은 비밀번호 허용 (2026-12-14). 공개 사이트라 쉬운 비밀번호는 쉽게 뚫림
var STATUS_OK = '정상';
var STATUS_DEL = '삭제';
var MAX_AMOUNT = 1000000000000; // 1조원 — 오입력 방지용 상한
var MAX_TEXT = 200;

// ───────────────────────── 시트 초기화 ─────────────────────────

/** 처음 준비 한 번에: 장부 시트 3개(이미 있으면 그대로 둠) + 로그인용 사용자 시트·계정 */
function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var exp = ss.getSheetByName(SHEET_EXP);
  if (exp && exp.getLastRow() > 1) {
    Logger.log('장부 데이터가 이미 있어 그대로 둡니다. (모두 지우고 다시 만들려면 resetAndSetupSheets)');
  } else {
    buildSheets_(ss);
  }
  setupLogin();
}

/** 세 시트를 지우고 가상 데이터로 다시 만든다. (기존 데이터는 사라진다) */
function resetAndSetupSheets() {
  buildSheets_(SpreadsheetApp.getActiveSpreadsheet());
}

function buildSheets_(ss) {
  var budget = resetSheet_(ss, SHEET_BUDGET, H_BUDGET);
  var exp = resetSheet_(ss, SHEET_EXP, H_EXP);
  var hist = resetSheet_(ss, SHEET_HIST, H_HIST);

  // 일자·수정일시·이력 일시는 텍스트로 저장 (시간대 변환 방지)
  exp.getRange('A:A').setNumberFormat('@');
  exp.getRange('B:B').setNumberFormat('@');
  exp.getRange('I:I').setNumberFormat('@');
  exp.getRange('E:E').setNumberFormat('#,##0');
  budget.getRange('C:C').setNumberFormat('#,##0');
  hist.getRange('A:E').setNumberFormat('@');

  var budgets = sampleBudgets_();
  budget.getRange(2, 1, budgets.length, 3).setValues(budgets);

  var ts = nowStr_();
  var rows = sampleExpenses_().map(function (r, i) {
    return [makeId_(i + 1), r[0], r[1], r[2], r[3], r[4], r[5], STATUS_OK, ts];
  });
  exp.getRange(2, 1, rows.length, H_EXP.length).setValues(rows);

  // 빈 기본 시트(시트1 / Sheet1) 정리
  ss.getSheets().forEach(function (sh) {
    if (/^(시트|Sheet)\d+$/.test(sh.getName()) && sh.getLastRow() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(sh);
    }
  });
  SpreadsheetApp.flush();
  Logger.log('완료: 예산 ' + budgets.length + '행, 지출 ' + rows.length + '건');
}

function resetSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clear();
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}

/** 가상 예산: 부서 3 × 항목 4 */
function sampleBudgets_() {
  return [
    ['개발팀', '교육비', 3000000], ['개발팀', '출장비', 2000000], ['개발팀', '소모품비', 1000000], ['개발팀', '회의비', 600000],
    ['마케팅팀', '교육비', 1500000], ['마케팅팀', '출장비', 3000000], ['마케팅팀', '소모품비', 800000], ['마케팅팀', '회의비', 1200000],
    ['운영팀', '교육비', 1000000], ['운영팀', '출장비', 1000000], ['운영팀', '소모품비', 2000000], ['운영팀', '회의비', 500000]
  ];
}

/** 가상 지출 30건: [일자, 부서, 항목, 금액, 내용, 작성자]
 *  개발팀 소모품비 108%(초과), 운영팀 회의비 95%, 마케팅팀 회의비 85% 가 되도록 맞춤 */
function sampleExpenses_() {
  return [
    ['2026-01-08', '개발팀', '교육비', 450000, '온라인 강의 수강', '김가상'],
    ['2026-01-15', '개발팀', '소모품비', 180000, '키보드·마우스', '김가상'],
    ['2026-01-22', '마케팅팀', '회의비', 150000, '분기 기획회의 다과', '이테스트'],
    ['2026-02-03', '운영팀', '소모품비', 320000, '사무용품 일괄 구매', '박샘플'],
    ['2026-02-11', '마케팅팀', '출장비', 420000, '박람회 출장', '이테스트'],
    ['2026-02-19', '개발팀', '출장비', 380000, '고객사 기술 미팅', '최예시'],
    ['2026-03-04', '운영팀', '회의비', 120000, '월간 운영회의', '박샘플'],
    ['2026-03-12', '개발팀', '소모품비', 260000, '모니터 거치대', '최예시'],
    ['2026-03-20', '마케팅팀', '교육비', 300000, '마케팅 세미나', '정임시'],
    ['2026-04-02', '운영팀', '교육비', 250000, '안전 교육', '박샘플'],
    ['2026-04-09', '마케팅팀', '회의비', 280000, '외부 파트너 미팅', '정임시'],
    ['2026-04-17', '개발팀', '회의비', 90000, '코드 리뷰 회의 다과', '김가상'],
    ['2026-05-06', '개발팀', '소모품비', 340000, '테스트용 기기', '최예시'],
    ['2026-05-14', '운영팀', '출장비', 210000, '지사 점검 출장', '박샘플'],
    ['2026-05-27', '마케팅팀', '소모품비', 160000, '홍보물 제작 재료', '이테스트'],
    ['2026-06-03', '운영팀', '회의비', 150000, '상반기 결산 회의', '박샘플'],
    ['2026-06-11', '개발팀', '교육비', 600000, '클라우드 자격증 과정', '최예시'],
    ['2026-06-24', '마케팅팀', '출장비', 650000, '광고주 미팅 출장', '정임시'],
    ['2026-07-08', '마케팅팀', '회의비', 320000, '캠페인 착수 회의', '이테스트'],
    ['2026-07-16', '운영팀', '소모품비', 410000, '비품 교체', '박샘플'],
    ['2026-07-29', '개발팀', '출장비', 270000, '데이터센터 점검', '김가상'],
    ['2026-08-12', '개발팀', '소모품비', 300000, '케이블·어댑터', '김가상'],
    ['2026-08-26', '운영팀', '회의비', 110000, '협력사 회의', '박샘플'],
    ['2026-09-09', '마케팅팀', '교육비', 200000, '디자인 툴 교육', '정임시'],
    ['2026-09-23', '개발팀', '회의비', 120000, '스프린트 회고 다과', '최예시'],
    ['2026-10-07', '마케팅팀', '회의비', 270000, '하반기 전략 회의', '이테스트'],
    ['2026-10-21', '운영팀', '회의비', 95000, '시설 점검 회의', '박샘플'],
    ['2026-11-04', '운영팀', '출장비', 180000, '물류센터 방문', '박샘플'],
    ['2026-11-18', '마케팅팀', '출장비', 380000, '지방 행사 출장', '정임시'],
    ['2026-12-02', '개발팀', '교육비', 350000, '사내 워크숍 강사료', '김가상']
  ];
}

// ───────────────────────── 로그인 준비 (편집기에서 실행) ─────────────────────────

/** '사용자' 시트를 만든다 (이미 있으면 그대로 둔다). 변경이력에 '작업자' 열도 붙인다. */
function setupLogin() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(SHEET_USERS)) {
    var sh = ss.insertSheet(SHEET_USERS);
    sh.getRange(1, 1, 1, H_USERS.length).setValues([H_USERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:F').setNumberFormat('@');
    sh.getRange('E:F').setFontColor('#999999');
    sh.getRange('C1').setNote('여기에 비밀번호를 적고 applyPasswords 를 실행하면, 알아볼 수 없게 바꿔 저장하고 이 칸은 지워집니다. (1자 이상)');
    sh.getRange('D1').setNote('Y = 로그인 가능, N = 막기');
  }
  var hist = ss.getSheetByName(SHEET_HIST);
  if (hist && hist.getRange(1, 6).getValue() !== '작업자') hist.getRange(1, 6).setValue('작업자').setFontWeight('bold');

  // 계정이 하나도 없으면 user01~user10 을 무작위 비밀번호로 만들고, 비밀번호는 실행 로그에만 한 번 보여준다.
  var users = ss.getSheetByName(SHEET_USERS);
  if (users.getLastRow() < 2) {
    var rows = [], lines = [];
    for (var i = 1; i <= 10; i++) {
      var id = 'user' + ('0' + i).slice(-2);
      var pw = randomPassword_(10);
      var salt = Utilities.getUuid();
      rows.push([id, '사용자' + ('0' + i).slice(-2), '', 'Y', hashPassword_(pw, salt), salt]);
      lines.push(id + '  /  ' + pw);
    }
    users.getRange(2, 1, rows.length, H_USERS.length).setValues(rows);
    Logger.log('계정 10개를 만들었습니다. 아래 비밀번호는 지금 한 번만 보이니 따로 적어 두세요.\n' + lines.join('\n') +
      '\n\n이름은 사용자 탭 B열에서 바꾸면 됩니다. 비밀번호를 바꾸려면 C열(새비밀번호)에 적고 applyPasswords 실행.');
  } else {
    Logger.log('사용자 시트 준비 완료 (기존 계정 유지). 새 계정은 아이디·이름·새비밀번호·사용(Y) 을 채우고 applyPasswords 실행.');
  }
}

function randomPassword_(len) {
  var chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 글자(0,O,1,l,I) 제외
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
  var out = '';
  for (var i = 0; i < len; i++) out += chars.charAt((bytes[i] & 0xff) % chars.length);
  return out;
}

/** '새비밀번호' 칸에 적힌 비밀번호를 해시로 바꿔 저장하고, 새비밀번호 칸은 지운다. */
function applyPasswords() {
  var sh = sheet_(SHEET_USERS);
  if (sh.getLastRow() < 2) { Logger.log('사용자가 없습니다.'); return; }
  var range = sh.getRange(2, 1, sh.getLastRow() - 1, H_USERS.length);
  var values = range.getValues();
  var seen = {}, done = 0, errors = [];
  values.forEach(function (v, i) {
    var id = str_(v[0]);
    if (!id) return;
    if (seen[id]) errors.push((i + 2) + '행: 아이디 중복 ' + id);
    seen[id] = true;
    var pw = String(v[2]);
    if (!pw) return;
    if (pw.length < MIN_PW_LEN) { errors.push((i + 2) + '행: 비밀번호는 ' + MIN_PW_LEN + '자 이상이어야 합니다 (' + id + ')'); return; }
    var salt = Utilities.getUuid();
    v[4] = hashPassword_(pw, salt);
    v[5] = salt;
    v[2] = '';
    if (!str_(v[3])) v[3] = 'Y';
    done++;
  });
  range.setValues(values);
  Logger.log('비밀번호 ' + done + '건 적용.' + (errors.length ? ' 확인 필요: ' + errors.join(' / ') : ''));
}

function hashPassword_(pw, salt) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pw, Utilities.Charset.UTF_8);
  for (var i = 1; i < HASH_ROUNDS; i++) {
    bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes.concat(Utilities.newBlob(salt).getBytes()));
  }
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

// ───────────────────────── 로그인·세션 ─────────────────────────

function readUsers_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_USERS);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, H_USERS.length).getValues().map(function (v) {
    return { 아이디: str_(v[0]), 이름: str_(v[1]) || str_(v[0]), 사용: str_(v[3]).toUpperCase() !== 'N', 해시: str_(v[4]), 솔트: str_(v[5]) };
  }).filter(function (u) { return u.아이디; });
}

function apiLogin_(p) {
  var id = str_(p.id), pw = p.password == null ? '' : String(p.password);
  if (!id || !pw) throw userError_('아이디와 비밀번호를 입력하세요.');
  var cache = CacheService.getScriptCache();
  var failKey = 'fail:' + id;
  var fails = parseInt(cache.get(failKey), 10) || 0;
  if (MAX_FAILS > 0 && fails >= MAX_FAILS) throw userError_('비밀번호를 ' + MAX_FAILS + '번 틀려 10분 동안 로그인할 수 없습니다.');

  var u = readUsers_().filter(function (x) { return x.아이디 === id; })[0];
  var ok = u && u.사용 && u.해시 && u.솔트 && hashPassword_(pw, u.솔트) === u.해시;
  if (!ok) {
    if (MAX_FAILS > 0) cache.put(failKey, String(fails + 1), LOCK_SEC);
    throw userError_('아이디 또는 비밀번호가 맞지 않습니다.');
  }
  cache.remove(failKey);
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  cache.put('tok:' + token, u.아이디, SESSION_SEC);
  return { token: token, id: u.아이디, name: u.이름 };
}

function apiLogout_(p) {
  if (p.token) CacheService.getScriptCache().remove('tok:' + str_(p.token));
  return true;
}

/** 모든 조회·쓰기 요청은 여기를 통과해야 한다. 로그인 안 됐으면 AUTH 오류. */
function requireUser_(token) {
  token = str_(token);
  var cache = CacheService.getScriptCache();
  var id = token ? cache.get('tok:' + token) : null;
  if (!id) throw authError_('로그인이 필요합니다.');
  var u = readUsers_().filter(function (x) { return x.아이디 === id; })[0];
  if (!u || !u.사용) { cache.remove('tok:' + token); throw authError_('사용이 중지된 계정입니다.'); }
  cache.put('tok:' + token, id, SESSION_SEC); // 사용할 때마다 6시간 연장
  return u;
}

function authError_(msg) {
  var e = userError_(msg);
  e.code = 'AUTH';
  return e;
}

// ───────────────────────── 웹앱 입구 ─────────────────────────

/** 상태 확인용 (브라우저로 주소를 열면 보이는 응답) */
function doGet() {
  return json_({ ok: true, data: { service: '팀 예산관리 API', time: nowStr_(), note: '가상 데이터 전용' } });
}

function doPost(e) {
  try {
    var body = (e && e.postData && e.postData.contents) || '';
    var req;
    try {
      req = JSON.parse(body);
    } catch (err) {
      throw userError_('요청 본문이 올바른 JSON 이 아닙니다.');
    }
    if (!req || typeof req !== 'object') throw userError_('요청 형식이 올바르지 않습니다.');
    var res = route_(req);
    return json_({ ok: true, data: res.data, warnings: res.warnings || [] });
  } catch (err) {
    var msg = err && err.isUser ? err.message : '서버 오류: ' + (err && err.message ? err.message : err);
    return json_({ ok: false, error: msg, code: (err && err.code) || undefined });
  }
}

function route_(req) {
  // 로그인 없이 되는 것은 login / logout 뿐
  if (req.action === 'login') return { data: apiLogin_(req) };
  if (req.action === 'logout') return { data: apiLogout_(req) };

  var user = requireUser_(req.token);
  switch (req.action) {
    case 'me': return { data: { id: user.아이디, name: user.이름 } };
    case 'meta': return { data: apiMeta_() };
    case 'list': return { data: apiList_(req) };
    case 'summary': return { data: apiSummary_(req) };
    case 'history': return { data: apiHistory_(req) };
    case 'create': return withLock_(function () { return apiCreate_(req, user); });
    case 'update': return withLock_(function () { return apiUpdate_(req, user); });
    case 'delete': return withLock_(function () { return apiDelete_(req, user); });
    default: throw userError_('알 수 없는 작업입니다: ' + req.action);
  }
}

// ───────────────────────── 조회 ─────────────────────────

function apiMeta_() {
  var budgets = readBudgets_();
  var depts = [], items = [];
  budgets.forEach(function (b) {
    if (depts.indexOf(b.부서) < 0) depts.push(b.부서);
    if (items.indexOf(b.항목) < 0) items.push(b.항목);
  });
  return { depts: depts, items: items, budgets: budgets };
}

function apiList_(p) {
  var f = readFilter_(p);
  var rows = readExpenses_().filter(function (r) {
    if (!f.includeDeleted && r.상태 !== STATUS_OK) return false;
    return matchFilter_(r, f);
  });
  rows.sort(function (a, b) {
    if (a.일자 !== b.일자) return a.일자 < b.일자 ? 1 : -1;
    return a.ID < b.ID ? 1 : -1;
  });
  return rows.map(stripRow_);
}

/** (부서,항목)별 연간예산·집행액(기간 필터 적용, 정상 건만)·잔액·집행률 */
function apiSummary_(p) {
  var f = readFilter_(p);
  var spent = {};
  readExpenses_().forEach(function (r) {
    if (r.상태 !== STATUS_OK || !matchFilter_(r, f)) return;
    var k = r.부서 + '\u0000' + r.항목;
    spent[k] = (spent[k] || 0) + r.금액;
  });
  return readBudgets_().filter(function (b) {
    return (!f.dept || b.부서 === f.dept) && (!f.item || b.항목 === f.item);
  }).map(function (b) {
    var used = spent[b.부서 + '\u0000' + b.항목] || 0;
    return {
      부서: b.부서, 항목: b.항목, 연간예산: b.연간예산, 집행액: used,
      잔액: b.연간예산 - used,
      집행률: b.연간예산 > 0 ? Math.round(used / b.연간예산 * 1000) / 10 : null
    };
  });
}

function apiHistory_(p) {
  var id = str_(p.id);
  var limit = Math.min(Math.max(parseInt(p.limit, 10) || 100, 1), 1000);
  var sh = sheet_(SHEET_HIST);
  var values = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, H_HIST.length).getValues() : [];
  var out = [];
  for (var i = values.length - 1; i >= 0 && out.length < limit; i--) {
    var v = values[i];
    if (id && String(v[2]) !== id) continue;
    out.push({ 일시: dateTimeStr_(v[0]), 작업: String(v[1]), 대상ID: String(v[2]), 이전값: String(v[3]), 새값: String(v[4]), 작업자: String(v[5] || '') });
  }
  return out;
}

// ───────────────────────── 쓰기 ─────────────────────────

function apiCreate_(p, user) {
  var budgets = readBudgets_();
  var input = validateExpense_(Object.assign({}, p, { 작성자: user.이름 }), budgets); // 작성자는 로그인한 사람
  var sh = sheet_(SHEET_EXP);
  var rows = readExpenses_();
  var maxNo = 0;
  rows.forEach(function (r) {
    var m = /^EXP-(\d+)$/.exec(r.ID);
    if (m) maxNo = Math.max(maxNo, parseInt(m[1], 10));
  });
  var rec = {
    ID: makeId_(maxNo + 1), 일자: input.일자, 부서: input.부서, 항목: input.항목, 금액: input.금액,
    내용: input.내용, 작성자: input.작성자, 상태: STATUS_OK, 수정일시: nowStr_()
  };
  writeExpense_(sh, sh.getLastRow() + 1, rec);
  appendHistory_('등록', rec.ID, null, rec, user);
  rows.push(rec);
  return { data: rec, warnings: overWarnings_(rec, rows, budgets) };
}

function apiUpdate_(p, user) {
  var budgets = readBudgets_();
  var rows = readExpenses_();
  var cur = findById_(rows, p.id);
  if (cur.상태 !== STATUS_OK) throw userError_('삭제된 지출은 수정할 수 없습니다: ' + cur.ID);

  // 보내지 않은 값은 기존 값 유지. 작성자는 처음 등록한 사람 그대로 (수정한 사람은 변경이력 '작업자' 에 남음)
  var merged = { 작성자: cur.작성자 };
  ['일자', '부서', '항목', '금액', '내용'].forEach(function (k) {
    merged[k] = p[k] !== undefined ? p[k] : cur[k];
  });
  var input = validateExpense_(merged, budgets);
  var before = stripRow_(cur);
  var changed = ['일자', '부서', '항목', '금액', '내용', '작성자'].some(function (k) { return input[k] !== before[k]; });
  if (!changed) throw userError_('바뀐 내용이 없습니다.');

  var rec = {
    ID: cur.ID, 일자: input.일자, 부서: input.부서, 항목: input.항목, 금액: input.금액,
    내용: input.내용, 작성자: input.작성자, 상태: STATUS_OK, 수정일시: nowStr_()
  };
  writeExpense_(sheet_(SHEET_EXP), cur._row, rec);
  appendHistory_('수정', rec.ID, before, rec, user);
  rows = rows.map(function (r) { return r.ID === rec.ID ? rec : r; });
  return { data: rec, warnings: overWarnings_(rec, rows, budgets) };
}

function apiDelete_(p, user) {
  var rows = readExpenses_();
  var cur = findById_(rows, p.id);
  if (cur.상태 === STATUS_DEL) throw userError_('이미 삭제된 지출입니다: ' + cur.ID);
  var before = stripRow_(cur);
  var rec = stripRow_(cur);
  rec.상태 = STATUS_DEL;
  rec.수정일시 = nowStr_();
  writeExpense_(sheet_(SHEET_EXP), cur._row, rec);
  appendHistory_('삭제', rec.ID, before, rec, user);
  return { data: rec, warnings: [] };
}

/** 쓰기 작업은 스크립트 잠금 안에서 (지출 쓰기 + 변경이력 쓰기를 한 번에) */
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw userError_('다른 사람이 저장 중입니다. 잠시 후 다시 시도하세요.');
  try {
    var res = fn();
    SpreadsheetApp.flush();
    return res;
  } finally {
    lock.releaseLock();
  }
}

// ───────────────────────── 검증 ─────────────────────────

function validateExpense_(p, budgets) {
  var 일자 = str_(p.일자);
  var 부서 = str_(p.부서);
  var 항목 = str_(p.항목);
  var 내용 = str_(p.내용);
  var 작성자 = str_(p.작성자);
  var 금액 = typeof p.금액 === 'string' ? Number(p.금액.replace(/,/g, '').trim()) : Number(p.금액);

  if (!일자) throw userError_('일자를 입력하세요.');
  if (!isValidDate_(일자)) throw userError_('일자는 yyyy-MM-dd 형식의 실제 날짜여야 합니다: ' + 일자);
  if (!부서) throw userError_('부서를 고르세요.');
  if (!항목) throw userError_('항목을 고르세요.');
  var known = budgets.some(function (b) { return b.부서 === 부서 && b.항목 === 항목; });
  if (!known) throw userError_('등록되지 않은 부서·항목입니다: ' + 부서 + ' / ' + 항목);
  if (p.금액 === '' || p.금액 === null || p.금액 === undefined) throw userError_('금액을 입력하세요.');
  if (!isFinite(금액) || Math.floor(금액) !== 금액 || 금액 <= 0) throw userError_('금액은 0보다 큰 정수(원)여야 합니다.');
  if (금액 > MAX_AMOUNT) throw userError_('금액이 너무 큽니다.');
  if (!작성자) throw userError_('작성자를 입력하세요.');
  if (내용.length > MAX_TEXT || 작성자.length > 50) throw userError_('내용은 ' + MAX_TEXT + '자, 작성자는 50자까지입니다.');

  return { 일자: 일자, 부서: 부서, 항목: 항목, 금액: 금액, 내용: 내용, 작성자: 작성자 };
}

function isValidDate_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  var y = +m[1], mo = +m[2], d = +m[3];
  var dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** 같은 해 (부서,항목) 정상 지출 합이 연간예산을 넘으면 경고 */
function overWarnings_(rec, rows, budgets) {
  var b = budgets.filter(function (x) { return x.부서 === rec.부서 && x.항목 === rec.항목; })[0];
  if (!b) return [];
  var year = rec.일자.slice(0, 4);
  var total = 0;
  rows.forEach(function (r) {
    if (r.상태 === STATUS_OK && r.부서 === rec.부서 && r.항목 === rec.항목 && String(r.일자).slice(0, 4) === year) total += r.금액;
  });
  if (total <= b.연간예산) return [];
  return [rec.부서 + ' ' + rec.항목 + ' ' + year + '년 집행액 ' + won_(total) + '이 연간예산 ' + won_(b.연간예산) +
    '을 ' + won_(total - b.연간예산) + ' 초과했습니다.'];
}

// ───────────────────────── 시트 읽기·쓰기 도우미 ─────────────────────────

function sheet_(name) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw userError_('"' + name + '" 시트가 없습니다. setupSheets 를 먼저 실행하세요.');
  return sh;
}

function readBudgets_() {
  var sh = sheet_(SHEET_BUDGET);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, H_BUDGET.length).getValues()
    .filter(function (v) { return String(v[0]).trim() && String(v[1]).trim(); })
    .map(function (v) { return { 부서: String(v[0]).trim(), 항목: String(v[1]).trim(), 연간예산: Number(v[2]) || 0 }; });
}

function readExpenses_() {
  var sh = sheet_(SHEET_EXP);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, H_EXP.length).getValues().map(function (v, i) {
    return {
      _row: i + 2, ID: String(v[0]), 일자: dateStr_(v[1]), 부서: String(v[2]), 항목: String(v[3]),
      금액: Number(v[4]) || 0, 내용: String(v[5]), 작성자: String(v[6]), 상태: String(v[7]), 수정일시: dateTimeStr_(v[8])
    };
  }).filter(function (r) { return r.ID; });
}

function writeExpense_(sh, row, rec) {
  var range = sh.getRange(row, 1, 1, H_EXP.length);
  range.setNumberFormats([['@', '@', '@', '@', '#,##0', '@', '@', '@', '@']]);
  range.setValues([[rec.ID, rec.일자, safeText_(rec.부서), safeText_(rec.항목), rec.금액,
    safeText_(rec.내용), safeText_(rec.작성자), rec.상태, rec.수정일시]]);
}

function appendHistory_(op, id, before, after, user) {
  var sh = sheet_(SHEET_HIST);
  var range = sh.getRange(sh.getLastRow() + 1, 1, 1, H_HIST.length);
  range.setNumberFormat('@');
  var who = user ? safeText_(user.이름 + ' (' + user.아이디 + ')') : '';
  range.setValues([[nowStr_(), op, id, before ? JSON.stringify(stripRow_(before)) : '', JSON.stringify(stripRow_(after)), who]]);
}

function findById_(rows, id) {
  id = str_(id);
  if (!id) throw userError_('대상 ID 가 없습니다.');
  var r = rows.filter(function (x) { return x.ID === id; })[0];
  if (!r) throw userError_('해당 ID 의 지출이 없습니다: ' + id);
  return r;
}

function readFilter_(p) {
  var f = { dept: str_(p.dept), item: str_(p.item), from: str_(p.from), to: str_(p.to), includeDeleted: p.includeDeleted === true };
  if (f.from && !isValidDate_(f.from)) throw userError_('시작일 형식이 올바르지 않습니다.');
  if (f.to && !isValidDate_(f.to)) throw userError_('종료일 형식이 올바르지 않습니다.');
  return f;
}

function matchFilter_(r, f) {
  if (f.dept && r.부서 !== f.dept) return false;
  if (f.item && r.항목 !== f.item) return false;
  if (f.from && r.일자 < f.from) return false;
  if (f.to && r.일자 > f.to) return false;
  return true;
}

function stripRow_(r) {
  return { ID: r.ID, 일자: r.일자, 부서: r.부서, 항목: r.항목, 금액: r.금액, 내용: r.내용, 작성자: r.작성자, 상태: r.상태, 수정일시: r.수정일시 };
}

// ───────────────────────── 작은 도우미 ─────────────────────────

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function userError_(msg) {
  var e = new Error(msg);
  e.isUser = true;
  return e;
}

function str_(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}

/** =, +, -, @ 로 시작하는 글자는 시트가 수식으로 읽지 않도록 앞에 ' 를 붙인다 */
function safeText_(s) {
  s = String(s);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function makeId_(n) {
  return 'EXP-' + ('000' + n).slice(-Math.max(4, String(n).length));
}

function nowStr_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
}

function dateStr_(v) {
  return v instanceof Date ? Utilities.formatDate(v, TZ, 'yyyy-MM-dd') : String(v);
}

function dateTimeStr_(v) {
  return v instanceof Date ? Utilities.formatDate(v, TZ, 'yyyy-MM-dd HH:mm:ss') : String(v);
}

function won_(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '원';
}

// ───────────────────────── 편집기용 확인 함수 (읽기 전용) ─────────────────────────

function test_list() {
  Logger.log(JSON.stringify(apiList_({ dept: '개발팀' }), null, 2));
}

function test_summary() {
  Logger.log(JSON.stringify(apiSummary_({}), null, 2));
}
