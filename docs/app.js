/* 팀 예산관리 — 화면 로직 (빌드 도구·라이브러리 없음) */
(function () {
  'use strict';

  var API = (window.WEB_APP_URL || '').trim();
  var FIELDS = ['일자', '부서', '항목', '금액', '내용', '작성자'];
  var state = { meta: null, rows: [], summary: [], editingId: null, busy: false, bound: false,
    token: sessionStorage.getItem('budget.token') || '', userName: sessionStorage.getItem('budget.user') || '' };

  var $ = function (id) { return document.getElementById(id); };

  // ───────────── API ─────────────
  // POST + text/plain → CORS 사전요청 없이 Apps Script 로 보냄. 응답은 JSON.
  // 로그인 토큰을 매 요청에 실어 보내고, 서버가 AUTH 오류를 주면 로그인 화면으로 돌아간다.
  function api(action, params) {
    var body = Object.assign({ action: action, token: state.token }, params || {});
    return fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow'
    }).then(function (res) {
      if (!res.ok) throw new Error('서버 응답 오류 (HTTP ' + res.status + ')');
      return res.json().catch(function () {
        throw new Error('응답을 읽을 수 없습니다. 웹앱이 "액세스: 모든 사용자" 로 배포됐는지 확인하세요.');
      });
    }, function () {
      throw new Error('웹앱에 연결하지 못했습니다. config.js 의 주소와 인터넷 연결을 확인하세요.');
    }).then(function (j) {
      if (j && !j.ok && j.code === 'AUTH' && action !== 'login') {
        showLogin(j.error);
        throw new Error(j.error);
      }
      if (!j || !j.ok) throw new Error((j && j.error) || '알 수 없는 오류');
      return j;
    });
  }

  // ───────────── 로그인 ─────────────
  function setSession(token, name) {
    state.token = token || '';
    state.userName = name || '';
    if (token) { sessionStorage.setItem('budget.token', token); sessionStorage.setItem('budget.user', name); }
    else { sessionStorage.removeItem('budget.token'); sessionStorage.removeItem('budget.user'); }
  }

  function showLogin(message) {
    setSession('', '');
    setBusy(false);
    $('app').hidden = true;
    $('footer').hidden = true;
    $('userBox').hidden = true;
    $('loginView').hidden = false;
    $('lPw').value = '';
    if (message && message !== '로그인이 필요합니다.') showMsg($('loginMsg'), 'error', message); else hideMsg($('loginMsg'));
    $('lPw').focus();
  }

  function onLogin(ev) {
    ev.preventDefault();
    var pw = $('lPw').value;
    if (!pw) { showMsg($('loginMsg'), 'error', '비밀번호를 입력하세요.'); return; }
    $('btnLogin').disabled = true;
    hideMsg($('loginMsg'));
    api('login', { password: pw }).then(function (j) {
      setSession(j.data.token, j.data.name);
      $('lPw').value = '';
      startApp();
    }).catch(function (e) {
      showMsg($('loginMsg'), 'error', e.message);
      $('lPw').value = '';
    }).then(function () { $('btnLogin').disabled = false; });
  }

  function onLogout() {
    var t = state.token;
    showLogin();
    if (t) fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'logout', token: t }) }).catch(function () {});
  }

  // ───────────── 도우미 ─────────────
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function won(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function showMsg(el, type, text) {
    el.className = 'msg show ' + type;
    el.innerHTML = '<button class="close" type="button" aria-label="닫기">×</button>' + esc(text);
    el.querySelector('.close').onclick = function () { el.className = 'msg'; };
  }
  function hideMsg(el) { el.className = 'msg'; }
  function setBusy(b) {
    state.busy = b;
    document.querySelectorAll('#app button').forEach(function (btn) {
      if (!btn.classList.contains('close')) btn.disabled = b;
    });
  }
  function rateClass(rate) {
    if (rate == null) return '';
    if (rate > 100) return 'rate-over';
    if (rate >= 80) return 'rate-warn';
    return '';
  }
  function fillSelect(sel, values, withAll) {
    var cur = sel.value;
    sel.innerHTML = (withAll ? '<option value="">전체</option>' : '') +
      values.map(function (v) { return '<option>' + esc(v) + '</option>'; }).join('');
    if (values.indexOf(cur) >= 0 || (withAll && cur === '')) sel.value = cur;
  }
  function filters() {
    return { dept: $('fDept').value, item: $('fItem').value, from: $('fFrom').value, to: $('fTo').value, includeDeleted: $('fDeleted').checked };
  }

  // ───────────── 불러오기 ─────────────
  function loadAll() {
    var f = filters();
    if (f.from && f.to && f.from > f.to) { showMsg($('globalMsg'), 'error', '시작일이 종료일보다 늦습니다.'); return Promise.resolve(); }
    setBusy(true);
    return Promise.all([api('list', f), api('summary', f), api('history', { id: $('hId').value.trim() })])
      .then(function (res) {
        state.rows = res[0].data;
        state.summary = res[1].data;
        renderList();
        renderSummary();
        renderHistory(res[2].data);
        $('lastLoaded').textContent = '불러온 시각 ' + new Date().toLocaleTimeString('ko-KR');
      })
      .catch(function (e) { showMsg($('globalMsg'), 'error', e.message); })
      .then(function () { setBusy(false); });
  }

  function loadHistory() {
    setBusy(true);
    return api('history', { id: $('hId').value.trim() })
      .then(function (j) { renderHistory(j.data); })
      .catch(function (e) { showMsg($('globalMsg'), 'error', e.message); })
      .then(function () { setBusy(false); });
  }

  // ───────────── 그리기 ─────────────
  function renderSummary() {
    var tb = $('summaryTable').tBodies[0];
    var rows = state.summary;
    if (!rows.length) { tb.innerHTML = '<tr><td colspan="6" class="empty">예산 항목이 없습니다.</td></tr>'; return; }
    var html = [];
    var groups = {};
    var order = [];
    rows.forEach(function (r) {
      if (!groups[r.부서]) { groups[r.부서] = []; order.push(r.부서); }
      groups[r.부서].push(r);
    });
    var multiItem = !$('fItem').value;
    var total = { 연간예산: 0, 집행액: 0 };
    order.forEach(function (dept) {
      var sub = { 연간예산: 0, 집행액: 0 };
      groups[dept].forEach(function (r) {
        sub.연간예산 += r.연간예산; sub.집행액 += r.집행액;
        html.push(summaryRow(r.부서, r.항목, r.연간예산, r.집행액, r.집행률, ''));
      });
      total.연간예산 += sub.연간예산; total.집행액 += sub.집행액;
      if (multiItem && groups[dept].length > 1) html.push(summaryRow(dept, '소계', sub.연간예산, sub.집행액, pct(sub), 'subtotal'));
    });
    if (order.length > 1) html.push(summaryRow('전체', '합계', total.연간예산, total.집행액, pct(total), 'total'));
    tb.innerHTML = html.join('');
  }
  function pct(o) { return o.연간예산 > 0 ? Math.round(o.집행액 / o.연간예산 * 1000) / 10 : null; }
  function summaryRow(dept, item, budget, used, rate, cls) {
    var rc = rateClass(rate);
    var tag = rate > 100 ? '<span class="tag over">초과</span>' : rate >= 80 ? '<span class="tag warn">주의</span>' : '';
    var w = rate == null ? 0 : Math.min(rate, 100);
    return '<tr class="' + cls + '"><td>' + esc(dept) + '</td><td>' + esc(item) + '</td>' +
      '<td class="num">' + won(budget) + '</td><td class="num">' + won(used) + '</td>' +
      '<td class="num' + (budget - used < 0 ? ' rate-over' : '') + '">' + won(budget - used) + '</td>' +
      '<td class="num ' + rc + '">' + (rate == null ? '-' : rate.toFixed(1) + '%') + tag +
      '<div class="bar"><span style="width:' + w + '%"></span></div></td></tr>';
  }

  function renderList() {
    var tb = $('listTable').tBodies[0];
    var rows = state.rows;
    var active = rows.filter(function (r) { return r.상태 === '정상'; });
    var sum = active.reduce(function (a, r) { return a + r.금액; }, 0);
    $('listCount').textContent = '정상 ' + active.length + '건 · 합계 ' + won(sum) + '원' + (rows.length > active.length ? ' (삭제 ' + (rows.length - active.length) + '건 포함 표시)' : '');
    if (!rows.length) { tb.innerHTML = '<tr><td colspan="10" class="empty">조건에 맞는 지출이 없습니다.</td></tr>'; return; }
    tb.innerHTML = rows.map(function (r) {
      var del = r.상태 !== '정상';
      var cls = del ? 'deleted' : (r.ID === state.editingId ? 'editing' : '');
      var actions = '<button class="link" data-act="hist" data-id="' + esc(r.ID) + '" type="button">이력</button>' +
        (del ? '' : '<button class="link" data-act="edit" data-id="' + esc(r.ID) + '" type="button">수정</button>' +
          '<button class="link danger" data-act="del" data-id="' + esc(r.ID) + '" type="button">삭제</button>');
      return '<tr class="' + cls + '"><td>' + esc(r.ID) + '</td><td>' + esc(r.일자) + '</td><td>' + esc(r.부서) + '</td>' +
        '<td>' + esc(r.항목) + '</td><td class="num">' + won(r.금액) + '</td><td>' + esc(r.내용) + '</td>' +
        '<td>' + esc(r.작성자) + '</td><td>' + esc(r.상태) + '</td><td class="muted">' + esc(r.수정일시) + '</td>' +
        '<td class="actions" style="white-space:nowrap">' + actions + '</td></tr>';
    }).join('');
  }

  function parseJson(s) { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function renderHistory(rows) {
    var tb = $('historyTable').tBodies[0];
    if (!rows.length) { tb.innerHTML = '<tr><td colspan="5" class="empty">변경이력이 없습니다.</td></tr>'; return; }
    tb.innerHTML = rows.map(function (h) {
      var before = parseJson(h.이전값), after = parseJson(h.새값);
      var detail;
      if (h.작업 === '수정' && before && after) {
        var changes = FIELDS.filter(function (k) { return String(before[k]) !== String(after[k]); }).map(function (k) {
          var b = k === '금액' ? won(before[k]) : before[k], a = k === '금액' ? won(after[k]) : after[k];
          return '<b>' + esc(k) + '</b>: ' + esc(b) + ' → ' + esc(a);
        });
        detail = changes.join('<br>') || '<span class="muted">(변경 없음)</span>';
      } else if (after) {
        detail = esc(after.일자) + ' · ' + esc(after.부서) + ' · ' + esc(after.항목) + ' · ' + won(after.금액) + '원 · ' + esc(after.내용) + ' · ' + esc(after.작성자) +
          (h.작업 === '삭제' ? '<br><b>상태</b>: 정상 → 삭제' : '');
      } else {
        detail = '<span class="muted">' + esc(h.새값) + '</span>';
      }
      return '<tr><td class="muted" style="white-space:nowrap">' + esc(h.일시) + '</td><td>' + esc(h.작업) + '</td>' +
        '<td>' + esc(h.대상ID) + '</td><td style="white-space:nowrap">' + (h.작업자 ? esc(h.작업자) : '<span class="muted">-</span>') + '</td>' +
        '<td class="diff">' + detail + '</td></tr>';
    }).join('');
  }

  // ───────────── 폼 ─────────────
  function itemsForDept(dept) {
    return state.meta.budgets.filter(function (b) { return b.부서 === dept; }).map(function (b) { return b.항목; });
  }
  function refreshFormItems() {
    fillSelect($('iItem'), itemsForDept($('iDept').value), false);
    updateBudgetHint();
  }
  function updateBudgetHint() {
    var dept = $('iDept').value, item = $('iItem').value, date = $('iDate').value;
    var b = state.meta.budgets.filter(function (x) { return x.부서 === dept && x.항목 === item; })[0];
    if (!b || !date) { $('budgetHint').textContent = ''; return; }
    $('budgetHint').textContent = dept + ' ' + item + ' 연간예산 ' + won(b.연간예산) + '원';
  }

  function readForm() {
    return {
      일자: $('iDate').value, 부서: $('iDept').value, 항목: $('iItem').value,
      금액: $('iAmount').value === '' ? '' : Number($('iAmount').value),
      내용: $('iDesc').value.trim(), 작성자: $('iAuthor').value.trim()
    };
  }
  // 화면 쪽 사전 검증 (편의용 — 최종 검증은 서버가 한다)
  function checkForm(v) {
    if (!v.일자) return '일자를 입력하세요.';
    if (!v.부서 || !v.항목) return '부서와 항목을 고르세요.';
    var known = state.meta.budgets.some(function (b) { return b.부서 === v.부서 && b.항목 === v.항목; });
    if (!known) return '등록되지 않은 부서·항목입니다.';
    if (v.금액 === '' || !Number.isInteger(v.금액) || v.금액 <= 0) return '금액은 0보다 큰 정수(원)여야 합니다.';
    return '';
  }

  function resetForm() {
    state.editingId = null;
    $('formTitle').textContent = '지출 등록';
    $('btnSave').textContent = '등록';
    $('btnCancel').hidden = true;
    $('iDate').value = today();
    $('iAmount').value = '';
    $('iDesc').value = '';
    $('iAuthor').value = localStorage.getItem('budget.author') || '';
    updateBudgetHint();
    renderList();
  }

  function startEdit(id) {
    var r = state.rows.filter(function (x) { return x.ID === id; })[0];
    if (!r) return;
    state.editingId = id;
    $('formTitle').textContent = '지출 수정 — ' + id;
    $('btnSave').textContent = '수정 저장';
    $('btnCancel').hidden = false;
    $('iDate').value = r.일자;
    $('iDept').value = r.부서;
    refreshFormItems();
    $('iItem').value = r.항목;
    $('iAmount').value = r.금액;
    $('iDesc').value = r.내용;
    $('iAuthor').value = r.작성자;
    hideMsg($('formMsg'));
    updateBudgetHint();
    renderList();
    $('formSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function onSubmit(ev) {
    ev.preventDefault();
    if (state.busy) return;
    var v = readForm();
    var err = checkForm(v);
    if (err) { showMsg($('formMsg'), 'error', err); return; }
    var editing = state.editingId;
    var call = editing ? api('update', Object.assign({ id: editing }, v)) : api('create', v);
    setBusy(true);
    call.then(function (j) {
      if (v.작성자) localStorage.setItem('budget.author', v.작성자);
      var text = (editing ? '수정했습니다: ' : '등록했습니다: ') + j.data.ID;
      if (j.warnings && j.warnings.length) showMsg($('formMsg'), 'warn', text + '\n⚠ 예산 초과 경고\n' + j.warnings.join('\n'));
      else showMsg($('formMsg'), 'info', text);
      setBusy(false);
      resetForm();
      return loadAll();
    }).catch(function (e) {
      showMsg($('formMsg'), 'error', e.message);
      setBusy(false);
    });
  }

  function onDelete(id) {
    var r = state.rows.filter(function (x) { return x.ID === id; })[0];
    if (!r || state.busy) return;
    if (!confirm(id + ' (' + r.일자 + ' ' + r.부서 + ' ' + r.항목 + ' ' + won(r.금액) + '원) 을 삭제할까요?\n행은 남고 상태만 "삭제" 로 바뀝니다.')) return;
    setBusy(true);
    api('delete', { id: id }).then(function () {
      showMsg($('globalMsg'), 'info', '삭제했습니다: ' + id);
      hideMsg($('formMsg'));
      if (state.editingId === id) resetForm();
      setBusy(false);
      return loadAll();
    }).catch(function (e) {
      showMsg($('globalMsg'), 'error', e.message);
      setBusy(false);
    });
  }

  // ───────────── 시작 ─────────────
  function setThisYear() {
    var y = new Date().getFullYear();
    $('fFrom').value = y + '-01-01';
    $('fTo').value = y + '-12-31';
  }

  function init() {
    if (!API) { $('setupNotice').hidden = false; return; }
    $('loginForm').onsubmit = onLogin;
    $('btnLogout').onclick = onLogout;
    if (state.token) startApp(); else showLogin();
  }

  function bindAppEvents() {
    if (state.bound) return;
    state.bound = true;
    $('btnSearch').onclick = function () { hideMsg($('globalMsg')); loadAll(); };
    $('btnThisYear').onclick = function () { setThisYear(); loadAll(); };
    $('btnAllTime').onclick = function () { $('fFrom').value = ''; $('fTo').value = ''; loadAll(); };
    $('fDept').onchange = loadAll;
    $('fItem').onchange = loadAll;
    $('fDeleted').onchange = loadAll;
    $('iDept').onchange = refreshFormItems;
    $('iItem').onchange = updateBudgetHint;
    $('iDate').onchange = updateBudgetHint;
    $('expForm').onsubmit = onSubmit;
    $('btnCancel').onclick = function () { hideMsg($('formMsg')); resetForm(); };
    $('btnHistory').onclick = loadHistory;
    $('btnHistoryAll').onclick = function () { $('hId').value = ''; loadHistory(); };
    $('hId').onkeydown = function (e) { if (e.key === 'Enter') loadHistory(); };
    $('listTable').onclick = function (e) {
      var b = e.target.closest('button[data-act]');
      if (!b || state.busy) return;
      var id = b.getAttribute('data-id');
      if (b.dataset.act === 'edit') startEdit(id);
      else if (b.dataset.act === 'del') onDelete(id);
      else if (b.dataset.act === 'hist') { $('hId').value = id; loadHistory(); $('historyTable').scrollIntoView({ behavior: 'smooth' }); }
    };
  }

  function startApp() {
    $('loginView').hidden = true;
    $('app').hidden = false;
    $('footer').hidden = false;
    $('userBox').hidden = false;
    $('userName').textContent = state.userName;
    hideMsg($('globalMsg'));
    setThisYear();
    bindAppEvents();

    setBusy(true);
    api('meta').then(function (j) {
      state.meta = j.data;
      fillSelect($('fDept'), j.data.depts, true);
      fillSelect($('fItem'), j.data.items, true);
      fillSelect($('iDept'), j.data.depts, false);
      refreshFormItems();
      setBusy(false);
      resetForm();
      return loadAll();
    }).catch(function (e) {
      setBusy(false);
      showMsg($('globalMsg'), 'error', e.message);
    });
  }

  init();
})();
