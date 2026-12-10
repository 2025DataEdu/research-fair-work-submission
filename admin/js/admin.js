/* 관리자 화면 UI — AdminAPI(모의: js/api.js, 실제: google.script.run 래퍼)만 호출한다. */
(function () {
  'use strict';

  var API = window.AdminAPI;
  var HOST = API.host || null; // Apps Script(api-gas.js)에서만 있음: 최상위 주소창 해시 맞추기

  /* ---------- 상수 ---------- */
  var DAY_LABEL = {
    day1: '12월 22일(화)',   // 2026-12-02 고객 피드백: 날짜 옆 행사명 삭제
    day2: '12월 23일(수)',
    both: '12월 22일(화)~23일(수) · 양일 모두 참석',
    '': '미정 · 참석일을 아직 고르지 않음'
  };
  var DAY_SHORT = { day1: '22일', day2: '23일', both: '양일', '': '미정' };
  var EVENT_END = '2026-12-23T18:00:00+09:00'; // 리마인드 메일은 이 시각 전까지만 보낸다 (서버 mailJobs 와 같음)
  var STATUS_LABEL = { active: '신청', canceled: '취소', all: '전체' };
  var SRC_LABEL = { sms: '문자', qr: '포스터 QR', web: '홈페이지', direct: '직접 접속' };
  var SRC_SUB = {};   // 경로 이름 아래 작은 설명(?src=…, 경로 값 없음)은 뺐다 (2026-12-03 사용자 요청)
  var KIND_LABEL = { xlsx: '엑셀', csv: 'CSV', badge: '명찰 출력용', stats: '접수 통계 CSV', statsXlsx: '접수 통계 엑셀', report: '현황 보고서', survey: '만족도 조사 결과' };
  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  var PAGE_SIZE = 50;
  var DEFAULT_FILTER = { q: '', day: 'all', includeBoth: true, status: 'active', aff: '', ptype: '', program: '', sort: 'createdAt:desc' };
  var AFF_OTHER = '기타·미입력';
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var ID_RE = /^[a-z0-9_-]{1,24}$/;
  var ORIGINAL = {
    title: '2026 JBNU 리서치페어 위크 참가 신청',
    intro: '2026 JBNU 리서치페어 위크는 전북대학교가 쌓아 온 연구의 성과를 함께 돌아보고, 그 연구가 지역과 산업, 사회로 뻗어 갈 길을 모색하는 자리입니다. 대학원생과 연구자의 성과, 산업계와 연구계의 시선, 그리고 다음 단계를 향한 대학의 비전이 이틀 동안 한자리에서 만납니다. 연구가 연결될 때 넓어지는 미래, 그 출발점에 여러분을 초대합니다.',
    when: '▪일정 : 2026년 12월 22일(화)~23일(수) ▪장소 : 전북대학교 진수당',
    lead: '참가를 희망하시는 분은 아래 항목을 작성해 주세요.',
    // 2026-11-25 고객사 피드백(소속·참여자 유형 분리, 혜택 안내, 참석일 선택 항목화) 반영본
    fields: [['이름', '성함을 입력해 주세요.'],
      ['소속', '전북대학교 · 외부기관 중 선택 / 세부 소속: 소속 학교·학과 또는 기관·부서명을 입력해 주세요. (예시) 컴퓨터공학과 · 예시) ○○연구원 연구기획팀)'],
      ['참여자 유형', '목록 중 하나 선택 (목록은 위 ‘참여자 유형’ 설정에서 바꿉니다)'],
      ['휴대전화번호', '예시) 010-1234-5678'],
      ['이메일', '예시) name@example.com'],
      ['참석 프로그램', '참석하실 프로그램을 모두 골라 주세요. 하나 이상 골라야 신청할 수 있어요.']],
    days: '12. 22.(화) · 12. 23.(수) — 고른 프로그램의 날짜로 정해집니다(두 날 모두면 양일)'
  };
  // 설정 목록 편집기: 소속 · 참여자 유형 · 사전등록 혜택 (같은 부품을 쓴다)
  var LISTS = {
    affiliations: { el: 'affPanel', pre: 'af', newId: 'aff-', ids: true, min: 1, max: 20, koMax: 30, enMax: 60, noun: '소속', nounObj: '소속을', nounTop: '소속은', countKey: 'byAff',
      koLabel: '이름 (국문)', enLabel: '이름 (영문)', koPh: '예) 전북대학교', enPh: 'e.g. Jeonbuk National University', koErr: '국문 이름을 입력해 주시기 바랍니다. (30자까지)' },
    participantTypes: { el: 'typePanel', pre: 'ty', newId: 'type-', ids: true, min: 1, max: 20, koMax: 30, enMax: 60, noun: '참여자 유형', nounObj: '참여자 유형을', nounTop: '참여자 유형은', countKey: 'byType',
      koLabel: '이름 (국문)', enLabel: '이름 (영문)', koPh: '예) 연구원', enPh: 'e.g. Researcher', koErr: '국문 이름을 입력해 주시기 바랍니다. (30자까지)' },
    benefits: { el: 'benPanel', pre: 'bn', ids: false, min: 0, max: 5, koMax: 80, enMax: 160, noun: '혜택 문구', nounObj: '혜택 문구를', nounTop: '혜택 문구는',
      koLabel: '문구 (국문)', enLabel: '문구 (영문, 선택)', koPh: '예) 사전 등록 후 현장 참석자 대상 기념품 제공', enPh: 'e.g. Souvenirs for pre-registered attendees on site', koErr: '국문 문구를 입력해 주시기 바랍니다. (80자까지)' }
  };

  /* ---------- 상태 ---------- */
  var S = {
    me: null, summary: null,
    config: null, draft: null, progDay: 'day1',
    ref: null, // 이름표용 설정(소속 구분·세부 프로그램 이름). 설정 화면의 저장 기준(config)과 따로 둔다
    filter: clone(DEFAULT_FILTER),
    rows: [], page: 1, listReq: 0, listAsOf: null, rove: null,
    exportReq: 0,
    drawer: null, drawerReturn: null
  };

  /* ---------- 유틸 ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmtN(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  // ISO(+09:00) 문자열을 그대로 잘라 KST 로 표시 (브라우저 시간대와 무관)
  function fmtDT(iso, withYear) {
    if (!iso) return '-';
    return iso.slice(withYear ? 0 : 5, 10).replace(/-/g, '.') + ' ' + iso.slice(11, 16);
  }
  function dow(dateStr) { var p = dateStr.split('-'); return WEEK[new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay()]; }
  function fmtDateKo(dateStr) { var p = dateStr.split('-'); return (+p[1]) + '월 ' + (+p[2]) + '일(' + dow(dateStr) + ')'; }
  function fmtCloseAt(iso) { return iso ? fmtDateKo(iso.slice(0, 10)) + ' ' + iso.slice(11, 16) : '없음'; }
  function stamp() { var d = new Date(); return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()); }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  function hyphenPhone(v) {
    var d = digits(v).slice(0, 11);
    if (d.length < 4) return d;
    if (d.length < 8) return d.slice(0, 3) + '-' + d.slice(3);
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
  }
  function pct(a, b) { return b ? Math.round(a / b * 1000) / 10 : 0; }
  function asOfText(iso) { return iso ? '기준 ' + fmtDT(iso, true) : ''; }

  /* 토스트: 성공은 polite 로 잠시 보이고 사라짐, 오류는 role=alert 로 닫을 때까지 남음 */
  function toast(msg, isError) {
    var el = document.createElement('div');
    el.className = 'toast' + (isError ? ' toast--error' : '');
    if (isError) {
      el.innerHTML = '<span class="toast__msg">' + esc(msg) + '</span><button type="button" class="toast__close">닫기<span class="sr-only"> 오류 알림</span></button>';
      el.querySelector('button').addEventListener('click', function () { el.remove(); });
      $('#toastAlert').appendChild(el);
    } else {
      el.textContent = msg;
      $('#toastPolite').appendChild(el);
      setTimeout(function () { el.remove(); }, 3200);
    }
  }
  /* ---------- 설정 기반 이름표: 소속 · 참여자 유형 · 세부 프로그램 ---------- */
  function refList(key) { return (S.ref && S.ref[key]) || []; }
  function itemOf(key, id) { var a = refList(key); for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; }
  function affOf(id) { return itemOf('affiliations', id); }
  // 설정에 없는 id 는 id 그대로, 빈 값은 '' (화면에서 '미입력' 등으로 따로 표시)
  function affLabel(id) { var a = affOf(id); return a ? a.ko : (id || ''); }
  function typeLabel(id) { var a = itemOf('participantTypes', id); return a ? a.ko : (id || ''); }
  function progItems(cfg, day) { return (((cfg || {}).program || {})[day] || {}).items || []; }
  function progInfo(id) {
    var days = ['day1', 'day2'];
    for (var d = 0; d < 2; d++) {
      var items = progItems(S.ref, days[d]);
      for (var i = 0; i < items.length; i++) if (items[i].id === id) return { id: id, day: days[d], ko: items[i].ko, en: items[i].en };
    }
    return null;
  }
  function progName(id) { var p = progInfo(id); return p ? (p.ko || id) : id; }
  function progNames(list) { return (list || []).map(progName).join(' / '); }
  // 설정에 없는(지워진) 프로그램 id 의 날짜: 접두어로 짐작
  function progDayOf(id) { var p = progInfo(id); return p ? p.day : (/^d2-/.test(id) ? 'day2' : 'day1'); }
  function dayHas(day, dk) { return day === dk || day === 'both'; }
  function affOrgText(r) { var a = affLabel(r.affiliation); return (a ? a + ' · ' : '') + (r.org || ''); }
  /* 메일 칸 값: 보낸 시각(ISO) | 'ERR 이유' | 'SKIP'(꺼져 있었거나 이메일 없음) | '' (아직) */
  function mailKind(v) { v = String(v || ''); return !v ? 'none' : v === 'SKIP' ? 'skip' : /^ERR/.test(v) ? 'err' : 'sent'; }
  function mailHtml(v, r) {
    var k = mailKind(v);
    if (k === 'sent') return '보냄 <span class="tnum">' + fmtDT(v, true) + '</span>';
    if (k === 'err') return '<span class="tag tag--warn">실패</span> ' + esc(String(v).replace(/^ERR\s*/, '')) + ' <span class="muted">· 매시간 다시 보냅니다(신청 후 3일까지)</span>';
    if (k === 'skip') return '<span class="muted">보내지 않음 (꺼져 있었거나 이메일 없음)</span>';
    return '<span class="muted">' + (r.status === 'canceled' ? '보내지 않음 (취소된 신청)' : !r.email ? '이메일 없음' : '아직 안 보냄') + '</span>';
  }
  function mailExport(v) {
    var k = mailKind(v);
    return k === 'sent' ? fmtDT(v, true) : k === 'err' ? '실패: ' + String(v).replace(/^ERR\s*/, '') : k === 'skip' ? '보내지 않음' : '';
  }
  // 서버 설정을 화면용으로 맞춘다: 서버 기록용 _ 항목(_mailStatus 등)은 빼고, 아직 옛 서버면 새 항목을 빈 값으로 채운다
  function normCfg(c) {
    c = clone(c);
    Object.keys(c).forEach(function (k) { if (k.charAt(0) === '_') delete c[k]; });
    if (!Array.isArray(c.affiliations)) c.affiliations = [];
    if (!Array.isArray(c.participantTypes)) c.participantTypes = [];
    if (!Array.isArray(c.benefits)) c.benefits = [];
    if (typeof c.confirmMail !== 'boolean') c.confirmMail = true;
    c.reminderAt = c.reminderAt || '';
    c.materialsUrl = c.materialsUrl || '';
    c.sms = c.sms && typeof c.sms === 'object' ? c.sms : { confirm: true, noticeAt: '', surveyAt: {}, surveyCloseAt: '' };
    c.sms.surveyAt = c.sms.surveyAt || {};
    ['noticeAt', 'surveyCloseAt'].forEach(function (k) { c.sms[k] = c.sms[k] || ''; });
    ['day1', 'day2'].forEach(function (k) { c.sms.surveyAt[k] = c.sms.surveyAt[k] || ''; });
    c.sms.confirm = c.sms.confirm !== false;
    return c;
  }
  function setRef(cfg) { if (cfg) { S.ref = normCfg(cfg); fillFilterSelects(); } }
  function ensureRef() {
    return S.ref ? Promise.resolve(S.ref) : API.adminGetConfig().then(function (c) { setRef(c); return S.ref; }, function () { return null; });
  }
  // 새 id: prefix + 무작위 base36 4~6자, taken 에 없는 값
  function randId(prefix, taken) {
    var id;
    do { id = prefix + Math.random().toString(36).slice(2, 6 + Math.floor(Math.random() * 3)); } while (id.length < prefix.length + 4 || taken[id]);
    return id;
  }

  function busy(btn, on) { if (!btn) return; btn.classList.toggle('is-busy', on); btn.setAttribute('aria-busy', on ? 'true' : 'false'); }
  function errMsg(e) { return (e && e.message) || '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.'; }

  /* ---------- 라우팅 (#/list?day=d22&both=1&status=active&q=…&sort=…) ---------- */
  var VIEWS = ['dashboard', 'list', 'export', 'sms', 'settings'];
  function parseHash() {
    var h = (location.hash || '').replace(/^#\/?/, ''), qi = h.indexOf('?');
    var v = qi >= 0 ? h.slice(0, qi) : h;
    return { view: VIEWS.indexOf(v) >= 0 ? v : 'dashboard', qs: qi >= 0 ? h.slice(qi + 1) : null };
  }
  function currentView() { return parseHash().view; }
  function filterFromQs(qs) {
    var f = clone(DEFAULT_FILTER), p = new URLSearchParams(qs);
    if (['all', 'd22', 'd23', 'both', 'none'].indexOf(p.get('day')) >= 0) f.day = p.get('day');
    if (p.get('both') === '0') f.includeBoth = false;
    if (['active', 'canceled', 'all'].indexOf(p.get('status')) >= 0) f.status = p.get('status');
    if (p.get('q')) f.q = p.get('q').slice(0, 60);
    if (ID_RE.test(p.get('aff') || '')) f.aff = p.get('aff');
    if (ID_RE.test(p.get('ptype') || '')) f.ptype = p.get('ptype');
    if (ID_RE.test(p.get('program') || '')) f.program = p.get('program');
    if (/^(receiptNo|createdAt|name|org|day|status):(asc|desc)$/.test(p.get('sort') || '')) f.sort = p.get('sort');
    return f;
  }
  function filterQs() {
    var f = S.filter, p = [];
    if (f.day !== 'all') p.push('day=' + f.day);
    if (f.day === 'd22' || f.day === 'd23') p.push('both=' + (f.includeBoth ? 1 : 0));
    p.push('status=' + f.status);
    if (f.aff) p.push('aff=' + encodeURIComponent(f.aff));
    if (f.ptype) p.push('ptype=' + encodeURIComponent(f.ptype));
    if (f.program) p.push('program=' + encodeURIComponent(f.program));
    if (f.q) p.push('q=' + encodeURIComponent(f.q));
    if (f.sort !== DEFAULT_FILTER.sort) p.push('sort=' + f.sort);
    return p.join('&');
  }
  // 필터가 바뀔 때마다 주소에 반영 (기록을 쌓지 않음 → 새로고침해도 유지)
  function writeHash() {
    var v = currentView(), qs = filterQs();
    if (v === 'list' || v === 'export') {
      var h = '#/' + v + '?' + qs;
      if (location.hash !== h) history.replaceState(null, '', h);
    }
    $('#lnkExport').setAttribute('href', '#/export?' + qs);
    $('#lnkEditFilter').setAttribute('href', '#/list?' + qs);
    if (HOST) HOST.syncHash(location.hash);
  }

  function route(focus) {
    var ph = parseHash(), v = ph.view;
    if ((v === 'list' || v === 'export') && ph.qs != null) S.filter = filterFromQs(ph.qs);
    writeHash();
    $all('[data-view]').forEach(function (sec) { sec.hidden = sec.getAttribute('data-view') !== v; });
    $all('[data-nav]').forEach(function (a) {
      if (a.getAttribute('data-nav') === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = $('#h-' + v).textContent + ' · 2026 JBNU 리서치페어 위크 관리자';
    if (v === 'dashboard') { if (!S.summary) loadSummary(); else { renderSummary(); } }
    if (v === 'list') loadList();
    if (v === 'export') { renderExport(); loadExportLog(); loadReports(); }
    if (v === 'settings') { if (!S.config) loadConfig(); loadSettingsLogs(); }
    if (v === 'sms') loadSms();
    if (focus) { var h = $('#h-' + v); h && h.focus({ preventScroll: true }); window.scrollTo(0, 0); }
  }
  window.addEventListener('hashchange', function () { route(true); });

  /* =========================================================
     1. 접수 현황
     ========================================================= */
  // 성공하면 true, 실패하면 false 로 끝난다 (실패 시 오류 영역 + 다시 불러오기)
  function loadSummary() {
    if (!S.summary) $('#kpis').innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
    $('#kpis').setAttribute('aria-busy', 'true');
    return API.adminGetSummary().then(function (s) {
      S.summary = s;
      $('#dashError').hidden = true;
      $('#dashBody').hidden = false; $('#kpis').hidden = false;
      renderSummary();
      renderOpenPill(s.open, s.closeAt);
      return true;
    }).catch(function (e) {
      $('#kpis').removeAttribute('aria-busy');
      var m = errMsg(e).replace(/^접수 현황을 불러오지 못했습니다\.\s*/, '') || '잠시 후 다시 시도해 주시기 바랍니다.';
      $('#dashErrorMsg').textContent = m;
      $('#dashError').hidden = false;
      if (!S.summary) { $('#kpis').hidden = true; $('#dashBody').hidden = true; $('#dashMeta').textContent = '집계를 불러오지 못했습니다.'; }
      else $('#dashErrorMsg').textContent = m + ' 아래 숫자는 ' + asOfText(S.summary.generatedAt) + ' 값입니다.';
      return false;
    });
  }

  function renderOpenPill(open, closeAt) {
    var pill = $('#openPill');
    var closed = !open || (closeAt && new Date(closeAt) < new Date(S.summary ? S.summary.generatedAt : Date.now()));
    pill.hidden = false;
    pill.className = 'status-pill ' + (closed ? 'is-closed' : 'is-open');
    pill.textContent = closed ? '접수 마감' : '접수 중';
  }

  function kpi(label, value, sub, lead) {
    return '<div class="kpi' + (lead ? ' kpi--lead' : '') + '"><span class="kpi__label">' + label + '</span>' +
      '<span class="kpi__value">' + fmtN(value) + '<small>명</small></span>' +
      '<p class="kpi__sub">' + sub + '</p></div>';
  }

  function hbar(label, sub, value, max, unit, base) {
    return '<li class="hbar"><span class="hbar__label">' + label + '<small>' + esc(sub) + '</small></span>' +
      '<span class="hbar__track" aria-hidden="true"><span class="hbar__fill" style="width:' + Math.min(100, value / (base || max) * 100) + '%"></span></span>' +   // 막대 = 전체 대비 비율 (2026-12-02 critique)
      '<span class="hbar__val tnum">' + fmtN(value) + unit + '<small>' + pct(value, base) + '%</small></span></li>';
  }

  function renderSummary() {
    var s = S.summary, b = s.byDay;   // 참석일 '미정'은 보여 주지 않는다(2026-12-08 — 새로는 받지 않음)
    $('#kpis').removeAttribute('aria-busy');
    $('#dashMeta').textContent = asOfText(s.generatedAt) + ' · 사전 접수 마감 ' + fmtCloseAt(s.closeAt);
    $('#kpis').innerHTML =
      kpi('전체 신청', s.total, '취소 제외 · 22일만 <b>' + fmtN(b.day1) + '</b> / 23일만 <b>' + fmtN(b.day2) + '</b> / 양일 <b>' + fmtN(b.both) + '</b>', true) +
      kpi('22일 예상 인원', s.perDate.d22, '22일만 <b>' + fmtN(b.day1) + '</b> + 양일 <b>' + fmtN(b.both) + '</b>') +
      kpi('23일 예상 인원', s.perDate.d23, '23일만 <b>' + fmtN(b.day2) + '</b> + 양일 <b>' + fmtN(b.both) + '</b>') +
      kpi('취소', s.canceled, '집계에서 제외 · 신청 합계 <b>' + fmtN(s.createdTotal) + '</b> = 유효 <b>' + fmtN(s.total) + '</b> + 취소 <b>' + fmtN(s.canceled) + '</b>');

    // 참석일 선택별 (유효 신청 기준)
    var maxDay = Math.max(b.day1, b.day2, b.both, 1);
    $('#dayBreak').innerHTML = '<ul class="hbars hbars--stacked">' + ['day1', 'day2', 'both'].map(function (k) {
      return hbar(k === 'both' ? '양일' : DAY_SHORT[k] + '만', DAY_LABEL[k], b[k], maxDay, '명', s.total);
    }).join('') + '</ul>';

    // 정원
    var caps = [['d22', '22일 (화)'], ['d23', '23일 (수)']];
    var anyCap = s.capacity.d22 != null || s.capacity.d23 != null;
    $('#capacity').innerHTML = !anyCap
      ? '<p class="empty">정원이 정해지지 않았습니다. <a href="#/settings">설정</a>에서 날짜별 정원을 넣으면 남은 자리가 표시되고, 차면 접수 페이지에서 그 날짜 선택지가 마감됩니다.</p>'
      : '<div class="cap">' + caps.map(function (c) {
        var cap = s.capacity[c[0]], n = s.perDate[c[0]];
        if (cap == null) return '<div class="cap__row"><div class="cap__top"><span class="cap__name">' + c[1] + '</span><span class="cap__nums"><b class="tnum">' + fmtN(n) + '</b>명 · 정원 없음</span></div></div>';
        var r = cap ? n / cap : 1, left = cap - n;
        var st = left <= 0 ? ['full', '마감'] : r >= 0.9 ? ['warn', '거의 참'] : ['ok', '여유'];
        return '<div class="cap__row">' +
          '<div class="cap__top"><span class="cap__name">' + c[1] + ' <span class="tag tag--' + st[0] + '">' + st[1] + '</span></span>' +
          '<span class="cap__nums tnum"><b>' + fmtN(n) + '</b> / ' + fmtN(cap) + '명</span></div>' +
          '<div class="cap__track" role="progressbar" aria-label="' + c[1] + ' 정원 대비 예상 인원" aria-valuemin="0" aria-valuemax="' + cap + '" aria-valuenow="' + Math.min(n, cap) + '">' +
          '<div class="cap__fill is-' + st[0] + '" style="width:' + Math.min(100, r * 100) + '%"></div></div>' +
          '<div class="cap__foot tnum"><span>' + Math.round(r * 100) + '% 찼습니다</span><span>' + (left > 0 ? '남은 자리 ' + fmtN(left) + '석' : '초과 ' + fmtN(-left) + '명') + '</span></div></div>';
      }).join('') + '</div>';

    renderConversion(s);
    renderListBreak(s, 'affiliations');
    renderListBreak(s, 'participantTypes');
    renderProgBreak(s);
    renderMail(s);

    $('#trendRecon').innerHTML = '신청일 기준 신규 합계 <b>' + fmtN(s.createdTotal) + '</b>건 = 유효 <b>' + fmtN(s.total) + '</b> + 취소 <b>' + fmtN(s.canceled) + '</b>' +
      (sumOf(s.daily, 'restored') ? ' <span class="recon__note">(취소 처리 ' + fmtN(sumOf(s.daily, 'canceled')) + '건 중 ' + fmtN(sumOf(s.daily, 'restored')) + '건은 복원)</span>' : '');
    drawTrend();
    renderTrendTable();
  }
  function sumOf(list, key) { return list.reduce(function (a, d) { return a + (d[key] || 0); }, 0); }

  /* ---------- 유입 경로: 방문 → 신청 전환 (방문집계, 개인 식별 없음) ---------- */
  var SRC_KEYS = ['sms', 'qr', 'web', 'direct'];
  var ZERO_SRC = { sms: 0, qr: 0, web: 0, direct: 0, total: 0 };
  // 0.4722 → '47.2%', null(방문 0) → '–'
  function convPct(c) { return c == null ? null : Math.round(c * 1000) / 10; }
  function convText(c) { var p = convPct(c); return p == null ? '–' : p.toFixed(1) + '%'; }
  function visitsAsOf(s) {
    var at = s.visitsUpdatedAt;
    if (!at) return '아직 반영된 방문이 없습니다';
    var same = s.generatedAt && at.slice(0, 10) === s.generatedAt.slice(0, 10);
    return '마지막 반영 ' + (same ? '' : fmtDateKo(at.slice(0, 10)) + ' ') + at.slice(11, 16);
  }
  function renderConversion(s) {
    var v = s.visits || ZERO_SRC, a = s.visitSubmits || ZERO_SRC, c = s.conversion || {};
    function cells(k) {
      var p = convPct(c[k]);
      return '<td class="num">' + fmtN(v[k]) + '</td><td class="num">' + fmtN(a[k]) + '</td>' +
        '<td class="num"><span class="conv__rate">' +
        (p == null ? '' : '<span class="conv__bar" aria-hidden="true"><span style="width:' + Math.min(100, p) + '%"></span></span>') +
        '<span class="conv__pct">' + convText(c[k]) + '</span></span></td>';
    }
    var rows = SRC_KEYS.map(function (k) {
      return '<tr><th scope="row"><span class="conv__src">' + SRC_LABEL[k] + '</span>' + (SRC_SUB[k] ? '<small>' + esc(SRC_SUB[k]) + '</small>' : '') + '</th>' + cells(k) + '</tr>';
    }).join('');
    $('#srcBreak').innerHTML =
      '<div class="table-wrap table-wrap--compact conv-wrap"><table class="data-table data-table--plain conv-table">' +
      '<caption class="sr-only">유입 경로별 방문, 신청, 전환율. 방문은 브라우저 탭 단위로 한 번만 센 값, 신청은 취소 포함 접수 건수, 전환율은 신청 나누기 방문입니다.</caption>' +
      '<thead><tr><th scope="col">경로</th><th scope="col" class="num">방문</th><th scope="col" class="num">신청</th><th scope="col" class="num">전환율</th></tr></thead>' +
      '<tbody>' + rows + '</tbody>' +
      '<tfoot><tr class="is-total"><th scope="row">합계</th>' + cells('total') + '</tr></tfoot></table></div>' +
      '<p class="conv-note">방문은 브라우저 탭 단위로 한 번만 세고 개인을 식별하지 않습니다 · 약 1분마다 반영 (' + visitsAsOf(s) + ')</p>';
  }

  /* ---------- 일별 추이 차트 (손으로 그린 SVG, 공유 x축 2단: 막대=신청일 기준 신규, 선=유효 누적) ---------- */
  var trend = { active: -1, geo: null };

  function niceStep(raw) {
    var p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  }
  function ticks(max, n) {
    var step = niceStep(Math.max(max, 1) / n), top = Math.ceil(Math.max(max, 1) / step) * step, out = [];
    for (var v = 0; v <= top + 1e-9; v += step) out.push(v);
    return { top: top, list: out };
  }
  function barPath(x, y, w, h, r) {
    if (h <= 0) return '';
    r = Math.min(r, w / 2, h);
    var b = y + h;
    return 'M' + x + ',' + b + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) +
      'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + b + 'Z';
  }

  function drawTrend() {
    var box = $('#trendChart');
    if (!S.summary || !box || box.offsetParent === null) return;
    var data = S.summary.daily, n = data.length;
    var W = Math.max(300, Math.round(box.clientWidth));
    var narrow = W < 520;
    var padL = 36, padR = narrow ? 16 : 24;
    var top1 = 24, h1 = narrow ? 130 : 160;            // 막대 구역
    var top2 = top1 + h1 + 52, h2 = narrow ? 72 : 90;  // 유효 누적 선 구역
    var axisY = top2 + h2 + 20, H = axisY + 10;
    var plotW = W - padL - padR, band = plotW / n;
    var barW = Math.max(3, Math.min(28, band - 2 - band * 0.3));
    var maxCum = Math.max.apply(null, data.map(function (d) { return d.cumulative; }));
    var t1 = ticks(Math.max.apply(null, data.map(function (d) { return d.count; })), 3);
    var t2 = ticks(maxCum, 2);
    var y1 = function (v) { return top1 + h1 - v / t1.top * h1; };
    var y2 = function (v) { return top2 + h2 - v / t2.top * h2; };
    var cx = function (i) { return padL + band * i + band / 2; };
    var every = Math.max(1, Math.ceil(30 / band));

    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" aria-hidden="true" focusable="false">';
    svg += '<text class="panel-label" x="0" y="12">' + (narrow ? '일별 신규 신청 (건, 신청일 기준)' : '일별 신규 신청 (건) · 신청일 기준, 나중에 취소된 건 포함') + '</text>';
    svg += '<text class="panel-label panel-label--green" x="0" y="' + (top2 - 14) + '">' + (narrow ? '유효 신청 누적 (명, 취소 반영)' : '유효 신청 누적 (명) · 그날 끝 기준, 취소 반영') + '</text>';
    svg += '<g class="grid">';
    t1.list.forEach(function (v) { svg += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y1(v) + '" y2="' + y1(v) + '"/>'; });
    t2.list.forEach(function (v) { svg += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y2(v) + '" y2="' + y2(v) + '"/>'; });
    svg += '</g>';
    t1.list.forEach(function (v) { svg += '<text class="axis-text" x="' + (padL - 8) + '" y="' + (y1(v) + 4) + '" text-anchor="end">' + v + '</text>'; });
    t2.list.forEach(function (v) { svg += '<text class="axis-text" x="' + (padL - 8) + '" y="' + (y2(v) + 4) + '" text-anchor="end">' + v + '</text>'; });
    data.forEach(function (d, i) {
      svg += '<path class="bar" data-i="' + i + '" d="' + barPath(cx(i) - barW / 2, y1(d.count), barW, h1 - (y1(d.count) - top1), 4) + '"/>';
    });
    svg += '<line class="baseline" x1="' + padL + '" x2="' + (W - padR) + '" y1="' + (top1 + h1) + '" y2="' + (top1 + h1) + '"/>';
    var pts = data.map(function (d, i) { return cx(i).toFixed(1) + ',' + y2(d.cumulative).toFixed(1); });
    svg += '<path class="cum-area" d="M' + cx(0) + ',' + (top2 + h2) + 'L' + pts.join('L') + 'L' + cx(n - 1) + ',' + (top2 + h2) + 'Z"/>';
    svg += '<polyline class="cum-line" points="' + pts.join(' ') + '"/>';
    svg += '<line class="baseline" x1="' + padL + '" x2="' + (W - padR) + '" y1="' + (top2 + h2) + '" y2="' + (top2 + h2) + '"/>';
    var last = data[n - 1];
    svg += '<circle class="end-dot" cx="' + cx(n - 1) + '" cy="' + y2(last.cumulative) + '" r="4"/>';
    svg += '<text class="end-label" x="' + (cx(n - 1) - 8) + '" y="' + (y2(last.cumulative) - 10) + '" text-anchor="end">유효 ' + fmtN(last.cumulative) + '명</text>';
    data.forEach(function (d, i) {
      var day = +d.date.slice(8, 10);
      if (i % every === 0 || i === n - 1) {
        svg += '<text class="axis-text" x="' + cx(i) + '" y="' + axisY + '" text-anchor="middle">' + (i === 0 ? '12/' + day : day) + '</text>';
      }
      if (d.note) {
        var mx = cx(i), my = top1 + h1 + 6;
        svg += '<path class="promo-mark" d="M' + (mx - 4) + ',' + (my + 6) + 'L' + mx + ',' + my + 'L' + (mx + 4) + ',' + (my + 6) + 'Z"/>';
      }
    });
    svg += '<g id="trendHover" style="display:none"><line class="crosshair" id="chX1" y1="' + top1 + '" y2="' + (top1 + h1) + '"/>' +
      '<line class="crosshair" id="chX2" y1="' + top2 + '" y2="' + (top2 + h2) + '"/><circle class="hover-dot" id="chDot" r="5"/></g>';
    data.forEach(function (d, i) {
      svg += '<rect class="hit" data-i="' + i + '" x="' + (padL + band * i) + '" y="' + top1 + '" width="' + band + '" height="' + (top2 + h2 - top1) + '"/>';
    });
    svg += '</svg>';

    box.innerHTML = svg + '<div class="tooltip" id="trendTip" hidden></div><p class="sr-only" id="trendLive" aria-live="polite"></p>' +
      '<p class="panel__hint">▲ 표시는 홍보 문자 발송일입니다.</p>';
    box.setAttribute('tabindex', '0');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-roledescription', '차트');
    box.setAttribute('aria-label', '일별 신청 추이. 12월 1일부터 ' + (+last.date.slice(8, 10)) + '일까지 ' + n + '일. 신청일 기준 신규 합계 ' + fmtN(S.summary.createdTotal) + '건, 현재 유효 신청 ' + fmtN(last.cumulative) + '명. 왼쪽·오른쪽 화살표 키로 날짜별 값을 들을 수 있습니다.');
    trend.geo = { cx: cx, y2: y2, W: W, top1: top1 };
    if (trend.active >= 0 && trend.active < n) setTrendActive(trend.active, false);
  }

  function setTrendActive(i, announce) {
    var box = $('#trendChart'), data = S.summary.daily, g = trend.geo;
    trend.active = i;
    var hov = $('#trendHover'), tip = $('#trendTip');
    if (i < 0) { box.classList.remove('has-active'); hov.style.display = 'none'; tip.hidden = true; $all('.bar.is-active', box).forEach(function (b) { b.classList.remove('is-active'); }); return; }
    var d = data[i], x = g.cx(i);
    box.classList.add('has-active');
    $all('.bar', box).forEach(function (b) { b.classList.toggle('is-active', +b.getAttribute('data-i') === i); });
    hov.style.display = '';
    ['#chX1', '#chX2'].forEach(function (id) { var l = $(id); l.setAttribute('x1', x); l.setAttribute('x2', x); });
    var dot = $('#chDot'); dot.setAttribute('cx', x); dot.setAttribute('cy', g.y2(d.cumulative));
    tip.innerHTML = '<div class="tooltip__date">' + fmtDateKo(d.date) + '</div>' +
      '<div class="tooltip__row"><span class="tooltip__key">신규 신청</span><b class="tnum">' + fmtN(d.count) + '건</b></div>' +
      (d.canceled ? '<div class="tooltip__row"><span class="tooltip__key tooltip__key--none">취소 처리</span><b class="tnum">' + fmtN(d.canceled) + '건</b></div>' : '') +
      (d.restored ? '<div class="tooltip__row"><span class="tooltip__key tooltip__key--none">복원</span><b class="tnum">' + fmtN(d.restored) + '건</b></div>' : '') +
      '<div class="tooltip__row"><span class="tooltip__key tooltip__key--line">유효 누적</span><b class="tnum">' + fmtN(d.cumulative) + '명</b></div>' +
      (d.note ? '<div class="tooltip__note">' + esc(d.note) + '</div>' : '');
    tip.hidden = false;
    var scale = box.clientWidth / g.W, tw = tip.offsetWidth;
    var left = x * scale + 14;
    if (left + tw > box.clientWidth) left = x * scale - tw - 14;
    tip.style.left = Math.max(0, left) + 'px';
    tip.style.top = (g.top1 * scale) + 'px';
    if (announce) $('#trendLive').textContent = fmtDateKo(d.date) + ' 신규 ' + d.count + '건' + (d.canceled ? ', 취소 ' + d.canceled + '건' : '') + ', 유효 누적 ' + d.cumulative + '명' + (d.note ? ', ' + d.note : '');
  }

  function bindTrend() {
    var box = $('#trendChart');
    box.addEventListener('pointermove', function (e) {
      var t = e.target.closest && e.target.closest('[data-i]');
      if (t) { var i = +t.getAttribute('data-i'); if (i !== trend.active) setTrendActive(i, false); }
    });
    box.addEventListener('pointerleave', function () { if (document.activeElement !== box) setTrendActive(-1); });
    box.addEventListener('focus', function () { if (trend.active < 0) setTrendActive(S.summary.daily.length - 1, true); });
    box.addEventListener('blur', function () { setTrendActive(-1); });
    box.addEventListener('keydown', function (e) {
      var n = S.summary.daily.length, i = trend.active;
      var map = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: n - 1 };
      if (e.key === 'Escape') { setTrendActive(-1); return; }
      if (!(e.key in map)) return;
      e.preventDefault();
      setTrendActive(Math.max(0, Math.min(n - 1, map[e.key])), true);
    });
    var rt;
    window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(drawTrend, 120); });
    $('#btnTrendTable').addEventListener('click', function () {
      var t = $('#trendTable'), open = t.hidden;
      t.hidden = !open;
      this.setAttribute('aria-expanded', String(open));
      this.textContent = open ? '표 닫기' : '표로 보기';
    });
  }

  function renderTrendTable() {
    var s = S.summary;
    var rows = s.daily.map(function (d) {
      return '<tr><td>' + fmtDateKo(d.date) + '</td><td class="num">' + fmtN(d.count) + '</td><td class="num">' + fmtN(d.canceled) + '</td><td class="num">' + fmtN(d.restored) + '</td><td class="num">' + fmtN(d.cumulative) + '</td><td>' + esc(d.note || '') + '</td></tr>';
    }).join('');
    var foot = '<tr class="is-total"><th scope="row">합계</th><td class="num">' + fmtN(sumOf(s.daily, 'count')) + '</td><td class="num">' + fmtN(sumOf(s.daily, 'canceled')) + '</td><td class="num">' + fmtN(sumOf(s.daily, 'restored')) + '</td><td class="num">' + fmtN(s.total) + '</td><td></td></tr>';
    $('#trendTable').innerHTML = '<table class="data-table data-table--plain"><caption class="sr-only">일별 신청 추이 표. 신규는 신청일 기준, 취소·복원은 처리일 기준, 유효 누적은 그날 끝 기준.</caption>' +
      '<thead><tr><th scope="col">날짜</th><th scope="col" class="num">신규 (신청일)</th><th scope="col" class="num">취소 (처리일)</th><th scope="col" class="num">복원</th><th scope="col" class="num">유효 누적</th><th scope="col">비고</th></tr></thead><tbody>' + rows + '</tbody><tfoot>' + foot + '</tfoot></table>';
  }

  /* ---------- 소속별 · 참여자 유형별 · 세부 프로그램별 (유효 신청 기준) ---------- */
  // 집계 키(서버 요약) · 목록 필터 키 · 화면 위치
  var BREAK = {
    affiliations: { by: 'byAff', filter: 'aff', box: '#affBreak', noun: '소속' },
    participantTypes: { by: 'byType', filter: 'ptype', box: '#typeBreak', noun: '참여자 유형' }
  };
  // [{id, label, n}] — 설정 순서, 설정에 없는 값·빈 값은 맨 뒤 '기타·미입력' 한 줄(있을 때만)
  function listRows(s, key) {
    var by = s[BREAK[key].by] || {}, rows = [], seen = {}, other = 0;
    if (S.ref) refList(key).forEach(function (a) { seen[a.id] = 1; rows.push({ id: a.id, label: a.ko, n: by[a.id] || 0 }); });
    else Object.keys(by).forEach(function (k) { if (k !== '_other') { seen[k] = 1; rows.push({ id: k, label: k, n: by[k] || 0 }); } });
    Object.keys(by).forEach(function (k) { if (!seen[k]) other += by[k] || 0; });
    if (other) rows.push({ id: '', label: AFF_OTHER, n: other });
    return rows;
  }
  function listHref(key, val) { return '#/list?status=active&' + key + '=' + encodeURIComponent(val); }

  function renderListBreak(s, key) {
    var b = BREAK[key];
    if (!s[b.by]) { $(b.box).innerHTML = '<p class="empty">' + b.noun + ' 집계가 아직 없습니다. 서버를 새 버전으로 올린 뒤 새로고침해 주시기 바랍니다.</p>'; return; }
    var rows = listRows(s, key), max = Math.max.apply(null, rows.map(function (r) { return r.n; }).concat([1]));
    $(b.box).innerHTML = '<ul class="hbars hbars--aff">' + rows.map(function (r) {
      var label = r.id ? '<a class="hbar__link" href="' + listHref(b.filter, r.id) + '">' + esc(r.label) + '</a>' : esc(r.label);
      return hbar(label, r.id ? '' : '설정에 없는 값 또는 입력 없이 접수', r.n, max, '명', s.total);
    }).join('') + '</ul>';
  }

  /* ---------- 메일 발송 현황 (서버가 보낸다 — 관리자 화면은 보여 주기만) ---------- */
  function renderMail(s) {
    var m = s.mail, box = $('#mailBox');
    if (!m) { box.innerHTML = '<p class="empty">메일 발송 현황이 아직 없습니다. 서버를 새 버전으로 올린 뒤 새로고침해 주시기 바랍니다.</p>'; return; }
    var NA = '<span class="muted">아직 확인 전</span>';
    function n(v) { return v == null ? '–' : fmtN(v); }
    var failed = m.confirmFailed ? '<span class="tag tag--warn">' + fmtN(m.confirmFailed) + '</span>' : n(m.confirmFailed);
    var remindSub = m.reminderAt ? '예약 ' + fmtCloseAt(m.reminderAt) : '예약 없음';
    var quota = m.quota == null ? NA : '<b class="tnum">' + fmtN(m.quota) + '</b>통' + (m.quota <= 0 ? ' <span class="tag tag--warn">한도를 다 썼습니다 · 자리가 나는 대로 이어서 보냅니다</span>' : '') +
      (m.quotaCheckedAt ? ' <span class="muted">· ' + esc(fmtCloseAt(m.quotaCheckedAt)) + ' 확인</span>' : '');
    box.innerHTML =
      '<div class="table-wrap table-wrap--compact"><table class="data-table data-table--plain conv-table mail-table">' +
      '<caption class="sr-only">메일 종류별 보낸 수, 실패 수, 대기 수. 유효 신청(취소 제외) 기준입니다.</caption>' +
      '<thead><tr><th scope="col">메일</th><th scope="col" class="num">보냄</th><th scope="col" class="num">실패</th><th scope="col" class="num">대기</th></tr></thead><tbody>' +
      '<tr><th scope="row">신청 확인 메일<small>' + (m.confirmMail ? '켜짐 · 신청 직후 보냅니다' : '꺼짐 · 새 신청에는 보내지 않습니다') + '</small></th>' +
      '<td class="num">' + n(m.confirmSent) + '</td><td class="num">' + failed + '</td><td class="num">' + n(m.confirmPending) + '</td></tr>' +
      '<tr><th scope="row">리마인드 메일<small>' + esc(remindSub) + '</small></th>' +
      '<td class="num">' + n(m.reminderSent) + '</td><td class="num">–</td><td class="num">' + n(m.reminderPending) + '</td></tr>' +
      '</tbody></table></div>' +
      '<dl class="dl mail-dl">' +
      // 최근 24시간 기준 Gmail API 400통 + 넘치면 MailApp 50통 (api 프로젝트 2026-12-04)
      '<dt>남은 하루 한도</dt><dd>' + quota + ' <span class="muted">(최근 24시간 450통 기준)</span></dd>' +
      '<dt>마지막 발송 작업</dt><dd>' + (m.lastRunAt ? '<span class="tnum">' + esc(fmtCloseAt(m.lastRunAt)) + '</span>' : NA) + '</dd>' +
      '<dt>행사 자료 링크</dt><dd>' + (m.materialsUrl ? '<a href="' + esc(m.materialsUrl) + '" target="_blank" rel="noopener">' + esc(m.materialsUrl) + '<span class="sr-only"> (새 창)</span></a>' : '<span class="muted">넣지 않음 · 리마인드 메일에 자료 링크가 빠집니다</span>') + '</dd>' +
      (m.lastError ? '<dt>최근 오류</dt><dd class="form-msg is-error">' + esc(m.lastError) + '</dd>' : '') +
      '</dl>' +
      '<p class="conv-note">실패한 확인 메일은 신청 후 3일 동안 매시간 다시 보냅니다. 확인 메일 켜기·끄기, 리마인드 시각, 자료 링크는 <a href="#/settings">설정</a>에서 바꿉니다.</p>';
  }

  function renderProgBreak(s) {
    var list = s.byProgram;
    if (!list) { $('#progBreak').innerHTML = '<p class="empty">세부 프로그램 집계가 아직 없습니다. 서버를 새 버전으로 올린 뒤 새로고침해 주시기 바랍니다.</p>'; return; }
    var per = { day1: s.perDate.d22, day2: s.perDate.d23 };
    var body = ['day1', 'day2'].map(function (dk) {
      var items = list.filter(function (p) { return p.day === dk; });
      var head = '<tr class="prog-group"><th scope="colgroup" colspan="3">' + esc(DAY_LABEL[dk]) + ' <small>예상 인원 ' + fmtN(per[dk]) + '명</small></th></tr>';
      if (!items.length) return head + '<tr><td colspan="3" class="empty">이 날 세부 프로그램이 없습니다.</td></tr>';
      return head + items.map(function (p) {
        var r = per[dk] ? Math.round(p.count / per[dk] * 1000) / 10 : null;
        return '<tr><th scope="row"><a class="hbar__link" href="' + listHref('program', p.id) + '">' + esc(p.ko || p.id) + '</a>' +
          (p.removed ? ' <span class="tag tag--muted" title="설정에서 지운 프로그램입니다. 이미 고른 신청만 남아 있습니다.">삭제됨</span>' : '') + '</th>' +
          '<td class="num">' + fmtN(p.count) + '명</td>' +
          '<td class="num"><span class="conv__rate">' + (r == null ? '' : '<span class="conv__bar" aria-hidden="true"><span style="width:' + Math.min(100, r) + '%"></span></span>') +
          '<span class="conv__pct">' + (r == null ? '–' : r.toFixed(1) + '%') + '</span></span></td></tr>';
      }).join('');
    }).join('');
    $('#progBreak').innerHTML = '<div class="table-wrap table-wrap--compact"><table class="data-table data-table--plain conv-table prog-table">' +
      '<caption class="sr-only">세부 프로그램별 인원. 유효 신청 기준이고, 비율은 그날 예상 인원 대비입니다.</caption>' +
      '<thead><tr><th scope="col">프로그램</th><th scope="col" class="num">인원</th><th scope="col" class="num">그날 대비</th></tr></thead>' +
      '<tbody>' + body + '</tbody></table></div>';
  }

  /* ---------- 결과보고 통계 (CSV·엑셀 공용 표) ---------- */
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // 수식 주입 방지
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCsv(aoa) { return aoa.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n'); }
  function downloadBlob(content, name, type) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: type });
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function downloadCsv(aoa, name) { downloadBlob('﻿' + toCsv(aoa), name, 'text/csv;charset=utf-8'); }

  function statsAoa(s, who) {
    var b = s.byDay, sc = sumOf(s.daily, 'canceled'), sr = sumOf(s.daily, 'restored');
    return [
      ['2026 JBNU 리서치페어 위크 사전 접수 통계'],
      ['기준 일시', fmtDT(s.generatedAt, true)],
      ['내보낸 사람', who || ''],
      ['용어', '유효 신청 = 지금 상태가 ‘신청’인 건(취소 제외). 양일 신청자는 22일·23일 예상 인원에 모두 더함.'],
      [],
      ['[신청 건수 맞춤] 기준: 신청일 기준 전체 접수', '건수', '비고'],
      ['신청일 기준 합계', s.createdTotal, '지금까지 접수된 모든 신청(취소 포함)'],
      ['유효 신청', s.total, '지금 상태가 신청'],
      ['취소', s.canceled, '지금 상태가 취소 · 아래 집계에서 제외'],
      ['맞춤', fmtN(s.createdTotal) + ' = 유효 ' + fmtN(s.total) + ' + 취소 ' + fmtN(s.canceled), s.createdTotal === s.total + s.canceled ? '일치' : '불일치 — 개발팀 확인 필요'],
      [],
      ['[참석일별 인원] 기준: 유효 신청(취소 제외)', '인원(명)', '비고'],
      ['22일만 (day1)', b.day1, DAY_LABEL.day1],
      ['23일만 (day2)', b.day2, DAY_LABEL.day2],
      ['양일 (both)', b.both, DAY_LABEL.both],
      ['미정', b.none || 0, '참석일을 아직 고르지 않음 · 날짜별 예상 인원에 넣지 않음'],
      ['합계', s.total, '유효 신청과 같음'],
      ['22일 예상 인원', s.perDate.d22, '22일만 + 양일'],
      ['23일 예상 인원', s.perDate.d23, '23일만 + 양일'],
      []
    ].concat(listStatRows(s, 'affiliations')).concat(listStatRows(s, 'participantTypes')).concat(progStatRows(s)).concat([
      ['[유입 경로] 기준: 유효 신청(취소 제외)', '건수', '비고'],
      ['문자 (sms)', s.bySrc.sms, ''], ['포스터 QR (qr)', s.bySrc.qr, ''], ['홈페이지 (web)', s.bySrc.web, ''], ['직접 접속 (direct)', s.bySrc.direct, ''],
      ['합계', s.bySrc.sms + s.bySrc.qr + s.bySrc.web + s.bySrc.direct, '유효 신청과 같음'],
      [],
      ['[방문·신청 전환율] 기준: 방문 = 브라우저 탭 단위 첫 접속(개인 식별 없음) · 신청 = 그 경로로 접수된 전체 건(취소 포함) · 전환율 = 신청 ÷ 방문', '방문', '신청(건)', '전환율(%)'],
      ['문자 (sms)'].concat(convRow(s, 'sms')), ['포스터 QR (qr)'].concat(convRow(s, 'qr')),
      ['홈페이지 (web)'].concat(convRow(s, 'web')), ['직접 접속 (direct)'].concat(convRow(s, 'direct')),
      ['합계'].concat(convRow(s, 'total')),
      ['방문수 마지막 반영', s.visitsUpdatedAt ? fmtDT(s.visitsUpdatedAt, true) : '없음', '방문수는 약 1분마다 반영하는 근사치'],
      [],
      ['[일별 추이] 기준: 신규 = 신청일 기준(나중에 취소된 건 포함) · 취소·복원 = 처리일 기준 · 유효 누적 = 그날 끝 기준'],
      ['날짜', '신규 신청(건)', '취소 처리(건)', '복원(건)', '유효 누적(명)', '비고']
    ]).concat(s.daily.map(function (d) { return [d.date, d.count, d.canceled, d.restored, d.cumulative, d.note || '']; }))
      .concat([['합계', sumOf(s.daily, 'count'), sc, sr, s.total, '신규 − 취소 처리 + 복원 = 유효 신청' + (sr ? ' (취소 처리 ' + sc + '건 중 ' + sr + '건 복원 → 지금 취소 ' + s.canceled + '건)' : '')]])
      .concat([[], ['[일별 방문·신청] 기준: 방문 = 접속한 날(KST) · 신청 = 신청일 기준(취소 포함)'], ['날짜', '방문', '신청(건)', '전환율(%)']])
      .concat((s.visitsDaily || []).map(function (d) { return [d.date, d.visits, d.submits, d.visits ? convPct(d.submits / d.visits) : '']; }));
  }
  // [소속별 인원] · [참여자 유형별 인원] 표 (서버가 아직 집계를 안 주면 비움)
  function listStatRows(s, key) {
    var b = BREAK[key];
    if (!s[b.by]) return [];
    var rows = listRows(s, key), sum = rows.reduce(function (a, r) { return a + r.n; }, 0);
    return [['[' + b.noun + '별 인원] 기준: 유효 신청(취소 제외)', '인원(명)', '비고']]
      .concat(rows.map(function (r) { return [r.id ? r.label + ' (' + r.id + ')' : r.label, r.n, r.id ? pct(r.n, s.total) + '%' : '설정에 없는 값 또는 입력 없이 접수']; }))
      .concat([['합계', sum, sum === s.total ? '유효 신청과 같음' : '유효 신청과 다름 — 개발팀 확인 필요'], []]);
  }
  // [세부 프로그램별 인원] 표 — 한 사람이 여러 개를 고를 수 있어 합계는 인원보다 클 수 있다
  function progStatRows(s) {
    if (!s.byProgram) return [];
    var per = { day1: s.perDate.d22, day2: s.perDate.d23 };
    return [['[세부 프로그램별 인원] 기준: 유효 신청(취소 제외) · 한 사람이 여러 프로그램을 고를 수 있어 합계가 인원보다 많을 수 있음', '인원(명)', '비고']]
      .concat(s.byProgram.map(function (p) {
        return [DAY_SHORT[p.day] + ' · ' + (p.ko || p.id) + ' (' + p.id + ')', p.count,
          (p.removed ? '설정에서 삭제된 프로그램 · ' : '') + DAY_SHORT[p.day] + ' 예상 인원 ' + fmtN(per[p.day]) + '명 중 ' + pct(p.count, per[p.day]) + '%'];
      }))
      .concat([[]]);
  }
  // 경로별 [방문, 신청, 전환율(%)] — 방문 0 이면 전환율 빈칸
  function convRow(s, k) {
    var v = (s.visits || ZERO_SRC)[k], a = (s.visitSubmits || ZERO_SRC)[k], c = (s.conversion || {})[k];
    return [v, a, c == null ? '' : convPct(c)];
  }

  function exportStats(kind, btn) {
    if (kind === 'statsXlsx' && !window.XLSX) { toast('엑셀 도구를 불러오지 못했습니다. 인터넷 연결을 확인하거나 통계 CSV로 내려받아 주시기 바랍니다.', true); return; }
    busy(btn, true);
    var s;
    ensureRef().then(function () { return API.adminGetSummary(); }).then(function (sum) {
      s = S.summary = sum;
      return API.adminLogExport(kind, { label: '접수 통계 (전체 기준)' });
    }).then(function (res) {
      var aoa = statsAoa(s, res.entry.email);
      if (kind === 'stats') downloadCsv(aoa, 'RFW2026_접수통계_' + stamp() + '.csv');
      else {
        var wb = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!cols'] = [{ wch: 40 }, { wch: 16 }, { wch: 16 }, { wch: 10 }, { wch: 14 }, { wch: 40 }];
        XLSX.utils.book_append_sheet(wb, ws, '접수 통계');
        XLSX.writeFile(wb, 'RFW2026_접수통계_' + stamp() + '.xlsx');
      }
      var msg = KIND_LABEL[kind] + '를 내려받았습니다. 유효 ' + fmtN(s.total) + '명 · 취소 ' + fmtN(s.canceled) + '건 기준입니다.';
      if (currentView() === 'export') { $('#exportNotice').textContent = msg; loadExportLog(); renderExport(); }
      else { toast(msg + ' 내보내기 기록에 남겼습니다.'); renderSummary(); }
    }).catch(function (e) { toast(errMsg(e), true); }).then(function () { busy(btn, false); });
  }

  /* =========================================================
     2. 신청자 목록
     ========================================================= */
  function apiDay() {
    var f = S.filter;
    if (f.day === 'd22') return f.includeBoth ? 'd22' : 'day1';
    if (f.day === 'd23') return f.includeBoth ? 'd23' : 'day2';
    return f.day;
  }
  function dayFilterText() {
    var f = S.filter;
    if (f.day === 'all') return '참석일 전체';
    if (f.day === 'both') return '양일 신청자만';
    if (f.day === 'none') return '참석일 미정만';
    var d = f.day === 'd22' ? '22일' : '23일';
    return f.includeBoth ? d + ' 참석자 (' + d + '만 + 양일)' : d + '만 신청자 (양일 제외)';
  }
  function filterLabel() {
    var f = S.filter, parts = ['상태 ' + STATUS_LABEL[f.status], dayFilterText()];
    if (f.aff) parts.push('소속 ' + affLabel(f.aff));
    if (f.ptype) parts.push('참여자 유형 ' + typeLabel(f.ptype));
    if (f.program) parts.push('프로그램 ' + progName(f.program));
    if (f.q) parts.push('검색 "' + f.q + '"');
    return parts.join(' · ');
  }
  function apiFilter() { return { q: S.filter.q, day: apiDay(), status: S.filter.status, aff: S.filter.aff, ptype: S.filter.ptype, program: S.filter.program, sort: S.filter.sort, label: filterLabel() }; }
  function isDefaultFilter() { var f = S.filter, d = DEFAULT_FILTER; return f.q === d.q && f.day === d.day && f.status === d.status && !f.aff && !f.ptype && !f.program; }

  // 소속·참여자 유형·세부 프로그램 고르기 상자: 설정이 바뀔 때만 다시 만든다(고르는 중에 목록이 다시 그려져도 초점 유지)
  function listOptions(key, cur) {
    var h = '<option value="">전체</option>' + refList(key).map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.ko) + '</option>'; }).join('');
    if (cur && !itemOf(key, cur)) h += '<option value="' + esc(cur) + '">' + esc(cur) + ' (설정에 없음)</option>';
    return h;
  }
  function fillFilterSelects() {
    var fa = $('#fAff'), ft = $('#fType'), fp = $('#fProg'), f = S.filter;
    if (!fa || !fp || !ft) return;
    var ah = listOptions('affiliations', f.aff), th = listOptions('participantTypes', f.ptype);
    var ph = '<option value="">전체</option>' + ['day1', 'day2'].map(function (dk) {
      var items = progItems(S.ref, dk);
      if (!items.length) return '';
      return '<optgroup label="' + esc(DAY_LABEL[dk]) + '">' +
        items.map(function (it) { return '<option value="' + esc(it.id) + '">' + esc(it.ko || it.id) + '</option>'; }).join('') + '</optgroup>';
    }).join('');
    if (f.program && !progInfo(f.program)) ph += '<option value="' + esc(f.program) + '">' + esc(f.program) + ' (삭제됨)</option>';
    if (fa.rfwHtml !== ah) { fa.innerHTML = ah; fa.rfwHtml = ah; }
    if (ft.rfwHtml !== th) { ft.innerHTML = th; ft.rfwHtml = th; }
    if (fp.rfwHtml !== ph) { fp.innerHTML = ph; fp.rfwHtml = ph; }
    fa.value = f.aff; ft.value = f.ptype; fp.value = f.program;
  }

  function setRadios(root, attr, value) {
    var items = $all('[' + attr + ']', root), any = false;
    items.forEach(function (b) { var on = b.getAttribute(attr) === value; any = any || on; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    if (!any && items[0]) items[0].tabIndex = 0;
  }

  function syncFilterUI() {
    var f = S.filter, dated = f.day === 'd22' || f.day === 'd23';
    setRadios($('#statusSeg'), 'data-status', f.status);
    setRadios($('#dayChips'), 'data-day', f.day);
    $('[data-chip-label="d22"]').textContent = f.day === 'd22' && !f.includeBoth ? '22일만' : '22일';
    $('[data-chip-label="d23"]').textContent = f.day === 'd23' && !f.includeBoth ? '23일만' : '23일';
    $('#includeBothWrap').hidden = !dated;
    $('#includeBoth').checked = f.includeBoth;
    $('#includeBothText').textContent = (f.day === 'd23' ? '23일' : '22일') + ' 참석자에 양일 신청자 포함';
    var q = $('#q'); if (document.activeElement !== q && q.value.trim() !== f.q) q.value = f.q;
    fillFilterSelects();
    $all('#listTable th[data-sort]').forEach(function (th) {
      var p = f.sort.split(':');
      if (th.getAttribute('data-sort') === p[0]) th.setAttribute('aria-sort', p[1] === 'asc' ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
    });
  }

  function setFilter(patch) {
    Object.keys(patch).forEach(function (k) { S.filter[k] = patch[k]; });
    writeHash();
    if (currentView() === 'list') loadList(); else if (currentView() === 'export') renderExport();
  }
  function resetFilter() {
    S.filter = clone(DEFAULT_FILTER);
    $('#q').value = '';
    writeHash();
    if (currentView() === 'list') loadList(); else if (currentView() === 'export') renderExport();
  }

  function loadList(keepPage) {
    var req = ++S.listReq;
    syncFilterUI();
    $('#listWrap').setAttribute('aria-busy', 'true');
    return API.adminList(apiFilter()).then(function (res) {
      if (req !== S.listReq) return;
      S.rows = res.rows; S.listAsOf = res.generatedAt;
      if (!keepPage) { S.page = 1; S.rove = null; }
      S.page = Math.min(S.page, Math.max(1, Math.ceil(S.rows.length / PAGE_SIZE)));
      renderList();
    }).catch(function (e) {
      if (req !== S.listReq) return;
      $('#resultText').textContent = '목록을 불러오지 못했습니다.';
      $('#listBody').innerHTML = '<tr class="list-empty"><td colspan="8"><p>' + esc(errMsg(e)) + '</p><button type="button" class="btn btn--outline btn--sm" data-retry-list>다시 불러오기</button></td></tr>';
      $('#pager').innerHTML = '';
    }).then(function () { $('#listWrap').removeAttribute('aria-busy'); });
  }

  function renderList() {
    var rows = S.rows, total = rows.length, pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    var start = (S.page - 1) * PAGE_SIZE, slice = rows.slice(start, start + PAGE_SIZE);
    $('#resultText').innerHTML = '<b class="tnum">' + fmtN(total) + '</b>건 · ' + esc(filterLabel());
    $('#listAsOf').textContent = asOfText(S.listAsOf);
    var roveNo = S.rove && slice.some(function (r) { return r.receiptNo === S.rove; }) ? S.rove : (slice[0] && slice[0].receiptNo);
    $('#listBody').innerHTML = slice.length ? slice.map(function (r) {
      return '<tr data-no="' + esc(r.receiptNo) + '" class="' + (r.status === 'canceled' ? 'is-canceled' : '') + '">' +
        '<td data-col="no" class="cell-no">' + esc(r.receiptNo) + '</td>' +
        '<td data-col="created" class="tnum">' + fmtDT(r.createdAt) + '</td>' +
        '<td data-col="name" class="cell-name"><div class="name-wrap"><button type="button" class="row-open" tabindex="' + (r.receiptNo === roveNo ? 0 : -1) + '" title="' + esc(r.name) + '">' + esc(r.name) +
        '<span class="sr-only"> · ' + esc(r.receiptNo) + ' 상세 열기</span></button>' + (r.lang === 'en' ? '<span class="lang" title="영문 화면 신청">EN</span>' : '') + '</div></td>' +
        '<td data-col="org" class="cell-org" title="' + esc(affOrgText(r)) + '">' + (r.affiliation ? '<span class="aff-tag">' + esc(affLabel(r.affiliation)) + '</span>' : '') + esc(r.org) + '</td>' +
        '<td data-col="ptype" class="cell-ptype" title="' + esc(typeLabel(r.participantType)) + '">' + (r.participantType ? esc(typeLabel(r.participantType)) : '<span class="muted">미입력</span>') + '</td>' +
        '<td data-col="phone" class="tnum">' + esc(r.phoneMasked) + '</td>' +
        '<td data-col="day"><span class="day-chip' + (r.day === 'both' ? ' day-chip--both' : '') + '" title="' + esc(DAY_LABEL[r.day || ''] + (r.programs && r.programs.length ? ' — ' + progNames(r.programs) : '')) + '">' + DAY_SHORT[r.day || ''] + '</span></td>' +
        '<td data-col="status"><span class="st st--' + r.status + '">' + STATUS_LABEL[r.status] + '</span></td></tr>';
    }).join('') : '<tr class="list-empty"><td colspan="8"><p>조건에 맞는 신청이 없습니다. 검색어나 필터를 바꿔 보시기 바랍니다.</p>' +
      (isDefaultFilter() ? '' : '<button type="button" class="btn btn--outline btn--sm" data-reset-filter>필터 초기화</button>') + '</td></tr>';

    var pager = $('#pager');
    if (total <= PAGE_SIZE) { pager.innerHTML = '<span class="pager__info tnum">' + fmtN(total) + '건 모두 표시</span>'; return; }
    var btns = [], from = Math.max(1, S.page - 2), to = Math.min(pages, from + 4);
    from = Math.max(1, to - 4);
    btns.push('<button type="button" data-page="' + (S.page - 1) + '"' + (S.page === 1 ? ' disabled' : '') + ' aria-label="이전 페이지">이전</button>');
    for (var p = from; p <= to; p++) btns.push('<button type="button" class="tnum" data-page="' + p + '"' + (p === S.page ? ' aria-current="page"' : '') + ' aria-label="' + p + '페이지">' + p + '</button>');
    btns.push('<button type="button" data-page="' + (S.page + 1) + '"' + (S.page === pages ? ' disabled' : '') + ' aria-label="다음 페이지">다음</button>');
    pager.innerHTML = '<span class="pager__info tnum">' + fmtN(start + 1) + '–' + fmtN(Math.min(total, start + PAGE_SIZE)) + ' / ' + fmtN(total) + '건</span><div class="pager__btns">' + btns.join('') + '</div>';
  }

  // 라디오 그룹: 클릭·화살표로 값 바꾸기 (목록 상태·참석일, 내보내기 빠른 선택 공용)
  function radioGroup(root, attr, onPick) {
    root.addEventListener('click', function (e) {
      var b = e.target.closest('[' + attr + ']'); if (!b) return;
      onPick(b.getAttribute(attr));
    });
    root.addEventListener('keydown', function (e) {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(e.key) < 0) return;
      e.preventDefault();
      var items = $all('[' + attr + ']', root), i = items.indexOf(document.activeElement);
      var next = items[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
      onPick(next.getAttribute(attr)); next.focus();
    });
  }

  function moveRove(btn) {
    $all('#listBody .row-open').forEach(function (b) { b.tabIndex = b === btn ? 0 : -1; });
    S.rove = btn.closest('tr').getAttribute('data-no');
    btn.focus();
  }

  function bindList() {
    var qt;
    $('#q').addEventListener('input', function () {
      var v = this.value;
      clearTimeout(qt);
      qt = setTimeout(function () { setFilter({ q: v.trim() }); }, 220);
    });
    radioGroup($('#statusSeg'), 'data-status', function (v) { setFilter({ status: v }); });
    radioGroup($('#dayChips'), 'data-day', function (v) { setFilter({ day: v }); });
    $('#includeBoth').addEventListener('change', function () { setFilter({ includeBoth: this.checked }); });
    $('#fAff').addEventListener('change', function () { setFilter({ aff: this.value }); });
    $('#fType').addEventListener('change', function () { setFilter({ ptype: this.value }); });
    $('#fProg').addEventListener('change', function () { setFilter({ program: this.value }); });
    $all('#listTable th[data-sort] button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.parentNode.getAttribute('data-sort'), p = S.filter.sort.split(':');
        var dir = p[0] === key ? (p[1] === 'asc' ? 'desc' : 'asc') : (key === 'createdAt' || key === 'receiptNo' ? 'desc' : 'asc');
        setFilter({ sort: key + ':' + dir });
      });
    });
    $('#listBody').addEventListener('click', function (e) {
      if (e.target.closest('[data-reset-filter]')) { resetFilter(); $('#q').focus(); return; }
      if (e.target.closest('[data-retry-list]')) { loadList(true); return; }
      var tr = e.target.closest('tr[data-no]'); if (!tr) return;
      var btn = $('.row-open', tr); moveRove(btn);
      openDrawer(tr.getAttribute('data-no'), btn);
    });
    // 행 이동: 탭 정지는 한 곳(현재 행의 이름 버튼), 위아래 화살표·Home·End 로 이동, Enter·Space 로 열기(버튼 기본 동작)
    $('#listBody').addEventListener('keydown', function (e) {
      var btn = e.target.closest('.row-open'); if (!btn) return;
      var list = $all('#listBody .row-open'), i = list.indexOf(btn), to = -1;
      if (e.key === 'ArrowDown') to = Math.min(list.length - 1, i + 1);
      else if (e.key === 'ArrowUp') to = Math.max(0, i - 1);
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = list.length - 1;
      if (to < 0) return;
      e.preventDefault(); moveRove(list[to]);
    });
    $('#pager').addEventListener('click', function (e) {
      var b = e.target.closest('[data-page]'); if (!b || b.disabled) return;
      S.page = +b.getAttribute('data-page'); S.rove = null; renderList();
      $('#listWrap').scrollIntoView({ block: 'start' });
      var first = $('#listBody .row-open'); first && first.focus({ preventScroll: true });
    });
    // 단축키: / 로 검색칸 (입력 중이 아닐 때)
    document.addEventListener('keydown', function (e) {
      if (e.key !== '/' || currentView() !== 'list' || !$('#drawer').hidden) return;
      var t = e.target; if (t.closest && t.closest('input, textarea, select, [contenteditable]')) return;
      e.preventDefault(); $('#q').focus(); $('#q').select();
    });
  }

  /* ---------- 상세 서랍 ---------- */
  function rowByNo(no) { for (var i = 0; i < S.rows.length; i++) if (S.rows[i].receiptNo === no) return S.rows[i]; return null; }

  function openDrawer(no, returnEl) {
    var r = rowByNo(no); if (!r) return;
    S.drawer = clone(r);
    S.drawerReturn = returnEl || document.activeElement;
    $('#scrim').hidden = false; $('#drawer').hidden = false; $('#discardBox').hidden = true;
    document.body.style.overflow = 'hidden';
    renderDrawer();
    $('#drawerClose').focus();
  }
  function drawerDirty() { return !!(S.drawer && S.drawer.status !== 'canceled' && $('#editForm') && Object.keys(editPatch()).length); }
  // 닫기 요청: 저장하지 않은 수정이 있으면 서랍 안에서 먼저 묻는다
  function requestCloseDrawer() {
    if (drawerDirty()) { $('#discardBox').hidden = false; $('#btnKeepEditing').focus(); return; }
    closeDrawer();
  }
  function closeDrawer() {
    $('#scrim').hidden = true; $('#drawer').hidden = true; $('#discardBox').hidden = true; document.body.style.overflow = '';
    var no = S.drawer && S.drawer.receiptNo; S.drawer = null;
    var back = no && $('#listBody tr[data-no="' + no + '"] .row-open');
    var target = back || S.drawerReturn;
    target && target.focus && target.focus();
  }

  function renderDrawer() {
    var r = S.drawer, canceled = r.status === 'canceled';
    $('#drawerNo').textContent = r.receiptNo;
    $('#drawerName').textContent = r.name || '(이름 없음)';   // 누구의 건인지 첫눈에 — 2026-12-02 critique
    $('#drawerStatus').innerHTML = '<span class="st st--' + r.status + '">' + STATUS_LABEL[r.status] + '</span>';
    $('#drawerOrg').textContent = affOrgText(r);
    var dis = canceled ? ' disabled' : '';
    var curDay = r.day || '';
    var dayRadios = ['day1', 'day2', 'both'].map(function (k) {   // '미정' 선택지는 없앴다(2026-12-08)
      return '<label class="radio"><input type="radio" name="d-day" value="' + k + '"' + (curDay === k ? ' checked' : '') + dis + '>' + esc(DAY_LABEL[k]) + '</label>';
    }).join('');
    // 소속·참여자 유형: 설정에 없는 값(빈 값·지워진 항목)이면 그 값을 첫 선택지로 남겨 '바뀌지 않음'으로 둔다
    function selOpts(key, cur) {
      return (itemOf(key, cur) ? '' : '<option value="' + esc(cur || '') + '" selected>' + (cur ? esc(cur) + ' (설정에 없음)' : '선택해 주시기 바랍니다') + '</option>') +
        refList(key).map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === cur ? ' selected' : '') + '>' + esc(a.ko) + '</option>'; }).join('');
    }
    // 세부 프로그램: 날짜별 묶음, 고른 참석일의 묶음만 보인다 (선택 항목 — 안 골라도 된다)
    var mine = r.programs || [];
    var progGroups = ['day1', 'day2'].map(function (dk) {
      var items = progItems(S.ref, dk);
      var gone = mine.filter(function (id) { return !progInfo(id) && progDayOf(id) === dk; });
      return '<div class="prog-pick" data-prog-group="' + dk + '"' + (dayHas(curDay, dk) ? '' : ' hidden') + '>' +
        '<p class="prog-pick__day">' + esc(DAY_LABEL[dk]) + '</p>' +
        (items.length ? items.map(function (it) {
          return '<label class="radio"><input type="checkbox" name="d-prog" value="' + esc(it.id) + '"' + (mine.indexOf(it.id) >= 0 ? ' checked' : '') + dis + '>' + esc(it.ko || it.id) + '</label>';
        }).join('') : '<p class="field__help">이 날 세부 프로그램이 없습니다.</p>') +
        (gone.length ? '<p class="field__help">설정에서 지운 프로그램: ' + esc(gone.join(', ')) + ' — 프로그램을 고쳐 저장하면 빠집니다.</p>' : '') +
        '</div>';
    }).join('');
    $('#drawerBody').innerHTML =
      '<section aria-labelledby="dh-info"><h3 id="dh-info">신청 정보</h3><dl class="dl">' +
      '<dt>이름</dt><dd>' + esc(r.name || '') + '</dd>' +
      '<dt>상태</dt><dd><span class="st st--' + r.status + '">' + STATUS_LABEL[r.status] + '</span></dd>' +
      '<dt>신청일시</dt><dd class="tnum">' + fmtDT(r.createdAt, true) + '</dd>' +
      '<dt>수정일시</dt><dd class="tnum">' + fmtDT(r.updatedAt, true) + '</dd>' +
      '<dt>소속</dt><dd>' + (r.affiliation ? '' : '<span class="muted">소속 미입력 · </span>') + esc(affOrgText(r)) + '</dd>' +
      '<dt>참여자 유형</dt><dd>' + (r.participantType ? esc(typeLabel(r.participantType)) : '<span class="muted">미입력</span>') + '</dd>' +
      '<dt>이메일</dt><dd>' + (r.email ? '<a href="mailto:' + esc(r.email) + '">' + esc(r.email) + '</a>' : '<span class="muted">미입력</span>') + '</dd>' +
      '<dt>참석일</dt><dd>' + esc(DAY_LABEL[curDay]) + '</dd>' +
      '<dt>세부 프로그램</dt><dd>' + (mine.length ? '<ul class="dd-list">' + mine.map(function (id) {
        return '<li>' + DAY_SHORT[progDayOf(id)] + ' · ' + esc(progName(id)) + (progInfo(id) ? '' : ' <span class="tag tag--muted">삭제됨</span>') + '</li>';
      }).join('') + '</ul>' : '<span class="muted">선택 안 함</span>') + '</dd>' +
      '<dt>확인 메일</dt><dd>' + mailHtml(r.mailConfirm, r) + '</dd>' +
      '<dt>리마인드 메일</dt><dd>' + mailHtml(r.mailReminder, r) + '</dd>' +
      '<dt>휴대전화번호</dt><dd class="tnum">' + esc(r.phoneMasked) + '</dd>' +
      '<dt>개인정보 동의</dt><dd class="tnum">' + fmtDT(r.consentAt, true) + '</dd>' +
      '<dt>신청 화면</dt><dd>' + (r.lang === 'en' ? '영문' : '국문') + ' · 유입 ' + SRC_LABEL[r.src] + '</dd></dl></section>' +

      '<section aria-labelledby="dh-edit"><h3 id="dh-edit">신청 내용 수정</h3>' +
      (canceled ? '<p class="lock-note">취소된 신청입니다. 아래에서 복원한 뒤 수정할 수 있습니다.</p>' : '') +
      '<form class="form-stack" id="editForm" novalidate>' +
      '<div class="field"><label for="d-name">이름</label><input id="d-name" type="text" maxlength="40" autocomplete="off" value="' + esc(r.name) + '"' + dis + ' aria-describedby="d-name-err"><p class="field__error" id="d-name-err" hidden>이름을 입력해 주시기 바랍니다.</p></div>' +
      '<div class="field-pair">' +
      '<div class="field"><label for="d-aff">소속</label><select id="d-aff"' + dis + ' aria-describedby="d-aff-err">' + selOpts('affiliations', r.affiliation) + '</select><p class="field__error" id="d-aff-err" hidden>소속을 선택해 주시기 바랍니다.</p></div>' +
      '<div class="field"><label for="d-org">세부 소속</label><input id="d-org" type="text" maxlength="60" autocomplete="off" value="' + esc(r.org) + '"' + dis + ' aria-describedby="d-org-err"><p class="field__error" id="d-org-err" hidden>세부 소속을 입력해 주시기 바랍니다.</p></div>' +
      '</div>' +
      '<div class="field"><label for="d-type">참여자 유형</label><select id="d-type"' + dis + ' aria-describedby="d-type-err">' + selOpts('participantTypes', r.participantType) + '</select><p class="field__error" id="d-type-err" hidden>참여자 유형을 선택해 주시기 바랍니다.</p></div>' +
      '<div class="field"><label for="d-phone">휴대전화번호 (바꿀 때만 입력)</label><input id="d-phone" type="tel" inputmode="numeric" autocomplete="off" placeholder="현재 ' + esc(r.phoneMasked) + '"' + dis + ' aria-describedby="d-phone-help d-phone-err">' +
      '<p class="field__help" id="d-phone-help">목록에서는 전체 번호를 보여 주지 않습니다. 새 번호를 넣으면 바뀝니다.</p><p class="field__error" id="d-phone-err" hidden>휴대전화번호를 확인해 주시기 바랍니다.</p></div>' +
      '<div class="field"><label for="d-email">이메일</label><input id="d-email" type="email" maxlength="100" autocomplete="off" placeholder="예시) name@example.com" value="' + esc(r.email || '') + '"' + dis + ' aria-describedby="d-email-err"><p class="field__error" id="d-email-err" hidden>이메일 주소를 확인해 주시기 바랍니다.</p></div>' +
      '<fieldset class="radio-list" id="d-day" aria-describedby="d-day-err"><legend>참석일</legend>' + dayRadios + '<p class="field__error" id="d-day-err" hidden>참석일을 골라 주시기 바랍니다.</p></fieldset>' +
      '<fieldset class="radio-list prog-fieldset" id="d-prog" aria-describedby="d-prog-help d-prog-err"><legend>세부 프로그램 (선택)</legend>' +
      '<p class="field__help" id="d-prog-help">고른 참석일의 프로그램만 나옵니다.</p>' + progGroups +
      '<p class="field__help" data-prog-none' + (curDay ? ' hidden' : '') + '>참석일을 고르면 그날 프로그램이 나옵니다.</p>' +
      '<p class="field__error" id="d-prog-err" hidden>고른 참석일의 프로그램만 선택할 수 있습니다.</p></fieldset>' +
      '<div class="form-actions"><button type="submit" class="btn btn--primary" id="btnEditSave" disabled' + (canceled ? ' hidden' : '') + '>수정 저장</button><p class="form-msg" id="editMsg" role="status"></p></div>' +
      '</form></section>' +

      '<section class="danger-zone" aria-labelledby="dh-status"><h3 id="dh-status">' + (canceled ? '신청 복원' : '신청 취소') + '</h3>' +
      (canceled
        ? '<p class="panel__hint">복원하면 다시 집계에 들어갑니다. 정원이 찼으면 복원할 수 없습니다.</p><button type="button" class="btn btn--outline" id="btnAskStatus" aria-expanded="false" aria-controls="confirmBox">신청 복원</button>' +
        '<div class="confirm confirm--restore" id="confirmBox" hidden><p>' + esc(r.name) + ' 님의 신청을 복원하시겠습니까?</p><div class="form-actions"><button type="button" class="btn btn--ghost" id="btnCancelAsk">그대로 두기</button><button type="button" class="btn btn--outline" id="btnDoStatus">복원하기</button></div></div>'
        : '<p class="panel__hint">취소한 신청은 집계·명단에서 빠지고, 이력에 남습니다. 참가자에게 자동으로 문자가 가지는 않습니다.</p><button type="button" class="btn btn--danger" id="btnAskStatus" aria-expanded="false" aria-controls="confirmBox">신청 취소</button>' +
        '<div class="confirm" id="confirmBox" hidden><p><strong>' + esc(r.name) + '</strong> 님의 신청(' + esc(r.receiptNo) + ')을 취소하시겠습니까? 나중에 복원할 수 있습니다.</p><div class="form-actions"><button type="button" class="btn btn--ghost" id="btnCancelAsk">취소 안 함</button><button type="button" class="btn btn--danger-solid" id="btnDoStatus">취소 처리</button></div></div>') +
      '<p class="form-msg is-error" id="statusMsg" role="alert" hidden></p></section>' +

      '<section aria-labelledby="dh-hist"><h3 id="dh-hist">변경 이력</h3><div id="histBox"><p class="panel__hint">불러오는 중…</p></div></section>';

    bindDrawer();
    loadHistory(r.receiptNo);
  }

  // 고른 참석일에 보이는 세부 프로그램 중 체크한 것 (설정 순서)
  function pickedPrograms(day) {
    return $all('#d-prog input[name="d-prog"]').filter(function (el) {
      return el.checked && dayHas(day, el.closest('[data-prog-group]').getAttribute('data-prog-group'));
    }).map(function (el) { return el.value; });
  }
  function editPatch() {
    var r = S.drawer, p = {};
    var name = $('#d-name').value.trim(), org = $('#d-org').value.trim(), phone = digits($('#d-phone').value);
    var aff = $('#d-aff').value, ptype = $('#d-type').value, email = $('#d-email').value.trim().toLowerCase();
    var dayEl = $('input[name="d-day"]:checked'), day = dayEl ? dayEl.value : (r.day || '');
    if (name !== r.name) p.name = name;
    if (aff !== (r.affiliation || '')) p.affiliation = aff;
    if (ptype !== (r.participantType || '')) p.participantType = ptype;
    if (org !== r.org) p.org = org;
    if (phone) p.phone = phone;
    if (email !== (r.email || '')) p.email = email;
    if (day !== (r.day || '')) p.day = day;
    // 프로그램: 참석일이 바뀌었거나 고른 것이 달라졌을 때만 보낸다(지워진 프로그램 id 는 비교에서 뺀다 → 열자마자 '수정됨'이 되지 않게)
    var progs = pickedPrograms(day);
    var base = (r.programs || []).filter(function (id) { return !!progInfo(id); });
    if ('day' in p || progs.join(',') !== base.join(',')) p.programs = progs;
    return p;
  }

  function bindDrawer() {
    var form = $('#editForm');
    function onEdit(e) {
      if (e.target.id === 'd-phone') e.target.value = hyphenPhone(e.target.value);
      // 고친 칸의 오류 표시는 바로 지운다 (다시 저장할 때 다시 확인)
      var errEl = e.target.id && $('#' + e.target.id + '-err');
      if (errEl && !errEl.hidden) { errEl.hidden = true; e.target.setAttribute('aria-invalid', 'false'); }
      if (e.target.name === 'd-day') {
        $('#d-day-err').hidden = true; $('#d-day').setAttribute('aria-invalid', 'false');
        $all('[data-prog-group]', form).forEach(function (g) { g.hidden = !dayHas(e.target.value, g.getAttribute('data-prog-group')); });
        $('[data-prog-none]', form).hidden = !!e.target.value;
      }
      var dirty = Object.keys(editPatch()).length > 0;
      $('#btnEditSave').disabled = !dirty;
      $('#editMsg').textContent = dirty ? '저장하지 않은 수정 내용이 있습니다.' : '';
      $('#editMsg').classList.remove('is-error');
      if (!dirty) $('#discardBox').hidden = true;
    }
    form.addEventListener('input', onEdit);
    form.addEventListener('change', function (e) { if (e.target.tagName === 'SELECT' || e.target.type === 'checkbox' || e.target.type === 'radio') onEdit(e); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var p = editPatch(), errs = {};
      if ('name' in p && (!p.name || p.name.length > 40)) errs.name = 1;
      if ('affiliation' in p && !affOf(p.affiliation)) errs.affiliation = 1;
      if ('participantType' in p && !itemOf('participantTypes', p.participantType)) errs.participantType = 1;
      if ('org' in p && (!p.org || p.org.length > 60)) errs.org = 1;
      if ('phone' in p && !/^01[016789]\d{7,8}$/.test(p.phone)) errs.phone = 1;
      if ('email' in p && (!p.email || p.email.length > 100 || !EMAIL_RE.test(p.email))) errs.email = 1;
      if (!$('input[name="d-day"]:checked')) errs.day = 1;   // 예전 미정 신청을 고칠 때는 참석일부터 고른다
      showFieldErrors(errs);
      if (Object.keys(errs).length) return;
      var btn = $('#btnEditSave'); busy(btn, true);
      API.adminUpdate(S.drawer.receiptNo, p).then(function (row) {
        afterChange(row, '수정 내용을 저장했습니다.');
      }).catch(function (err) {
        if (err.fields) showFieldErrors(err.fields);
        var m = $('#editMsg'); m.textContent = errMsg(err); m.classList.add('is-error');
      }).then(function () { busy(btn, false); });
    });
    var ask = $('#btnAskStatus'), box = $('#confirmBox');
    // 확인 상자를 열면 안전한 쪽(취소 안 함 / 그대로 두기)에 먼저 포커스
    ask.addEventListener('click', function () { box.hidden = false; ask.setAttribute('aria-expanded', 'true'); ask.hidden = true; $('#btnCancelAsk').focus(); });
    $('#btnCancelAsk').addEventListener('click', function () { box.hidden = true; ask.hidden = false; ask.setAttribute('aria-expanded', 'false'); ask.focus(); });
    $('#btnDoStatus').addEventListener('click', function () {
      var btn = this, canceled = S.drawer.status === 'canceled';
      busy(btn, true);
      (canceled ? API.adminRestore : API.adminCancel)(S.drawer.receiptNo).then(function (row) {
        afterChange(row, canceled ? '신청을 복원했습니다.' : '신청을 취소했습니다.');
        $('#btnAskStatus') && $('#btnAskStatus').focus();
      }).catch(function (err) {
        busy(btn, false);
        var m = $('#statusMsg'); m.hidden = false; m.textContent = errMsg(err);
      });
    });
  }

  // 오류 키(서버 fields 와 같음) → 입력칸 id
  var EDIT_FIELDS = [['name', 'd-name'], ['affiliation', 'd-aff'], ['org', 'd-org'], ['participantType', 'd-type'], ['phone', 'd-phone'], ['email', 'd-email'], ['day', 'd-day'], ['programs', 'd-prog']];
  function showFieldErrors(errs) {
    var first = null;
    EDIT_FIELDS.forEach(function (x) {
      var on = !!errs[x[0]], el = $('#' + x[1]);
      if (!el) return;
      el.setAttribute('aria-invalid', String(on));
      $('#' + x[1] + '-err').hidden = !on;
      if (on && !first) first = el;
    });
    if (first) {
      // 프로그램 묶음은 보이는 첫 체크 상자로
      if (first.id === 'd-prog') first = $all('input[name="d-prog"]', first).filter(function (el) { return el.offsetParent !== null; })[0] || first;
      if (first.id === 'd-day') first = $('input[name="d-day"]', first) || first;
      first.focus();
    }
  }

  function afterChange(row, msg) {
    for (var i = 0; i < S.rows.length; i++) if (S.rows[i].receiptNo === row.receiptNo) S.rows[i] = row;
    S.drawer = clone(row);
    renderList();
    renderDrawer();
    toast(msg);
    S.summary = null; // 다음에 접수 현황을 열 때 다시 집계
    API.adminGetSummary().then(function (s) { S.summary = s; if (currentView() === 'dashboard') renderSummary(); }).catch(function () {});
  }

  // affType: 피드백 2 때의 '소속 구분' 이력(지금은 없는 필드) — 남아 있으면 그대로 보여 준다
  var HIST_FIELD = { name: '이름', affiliation: '소속', participantType: '참여자 유형', affType: '소속 구분(이전)', org: '세부 소속', phone: '휴대전화번호', email: '이메일', day: '참석일', programs: '세부 프로그램', status: '상태' };
  // 이력 값: 소속·참여자 유형은 이름으로, 세부 프로그램(쉼표 문자열 또는 배열)은 이름 목록으로, 참석일 ''·'미정' 은 미정, 이메일은 서버가 가린 값 그대로
  function histVal(k, v) {
    if (k === 'programs') {
      var ids = (Array.isArray(v) ? v : String(v == null ? '' : v).split(',')).filter(function (x) { return x; });
      return ids.length ? progNames(ids) : '없음';
    }
    if (k === 'day') return v == null || v === '' ? '미정' : DAY_SHORT[v] || v;
    if (v == null || v === '') return '없음';
    if (k === 'status') return STATUS_LABEL[v] || v;
    if (k === 'affiliation') return affLabel(v);
    if (k === 'participantType') return typeLabel(v);
    return v;
  }
  function loadHistory(no) {
    API.adminHistory(no).then(function (list) {
      if (!S.drawer || S.drawer.receiptNo !== no) return;
      var created = '<li><div><span class="timeline__kind">신청</span><span class="timeline__meta tnum">' + fmtDT(S.drawer.createdAt, true) + ' · 본인</span></div></li>';
      $('#histBox').innerHTML = '<ol class="timeline">' + list.map(function (h) {
        var diffs = Object.keys(h.after || {}).filter(function (k) { return k !== 'status'; }).map(function (k) {
          return '<div class="timeline__diff">' + esc(HIST_FIELD[k] || k) + ': <del>' + esc(histVal(k, h.before[k])) + '</del> → ' + esc(histVal(k, h.after[k])) + '</div>';
        }).join('');
        return '<li><div><span class="timeline__kind">' + esc(h.kind) + '</span><span class="timeline__meta tnum">' + fmtDT(h.at, true) + ' · ' + esc(h.by) + '</span></div>' + diffs + '</li>';
      }).join('') + created + '</ol>' + (list.length ? '' : '<p class="panel__hint">신청 후 바뀐 내용이 없습니다.</p>');
    }).catch(function (e) {
      if (S.drawer && S.drawer.receiptNo === no) $('#histBox').innerHTML = '<p class="form-msg is-error">' + esc(errMsg(e)) + '</p>';
    });
  }

  function bindDrawerShell() {
    $('#drawerClose').addEventListener('click', requestCloseDrawer);
    $('#scrim').addEventListener('click', requestCloseDrawer);
    $('#btnKeepEditing').addEventListener('click', function () { $('#discardBox').hidden = true; var f = $('#d-name'); f && f.focus(); });
    $('#btnDiscardClose').addEventListener('click', closeDrawer);
    $('#drawer').addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!$('#discardBox').hidden) { $('#btnKeepEditing').click(); return; }
        requestCloseDrawer(); return;
      }
      if (e.key !== 'Tab') return;
      var f = $all('button:not([disabled]):not([hidden]), input:not([disabled]), select:not([disabled]), a[href], [tabindex="0"]', $('#drawer')).filter(function (el) { return el.offsetParent !== null; });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  /* =========================================================
     3. 내보내기
     ========================================================= */
  var COLS = ['접수번호', '신청일시', '수정일시', '상태', '이름', '소속', '세부 소속', '참여자 유형', '휴대전화번호', '이메일', '참석일', '세부 프로그램', '확인 메일', '리마인드 메일', '참석일(저장값)', '언어', '유입경로', '개인정보동의시각'];
  var COL_W = [16, 17, 17, 6, 12, 12, 28, 18, 15, 28, 34, 48, 17, 17, 10, 6, 10, 17];
  // 사람이 적은 값(이름·소속·이메일·프로그램 이름)은 CSV 에서 csvCell 이 수식 주입을 막는다.
  // 참석일 미정은 '미정 · …', 저장값 칸은 빈 값. 메일 칸: 보낸 시각 | 실패: 이유 | 보내지 않음 | 빈 값(아직)
  function rowAoa(r) {
    return [r.receiptNo, fmtDT(r.createdAt, true), fmtDT(r.updatedAt, true), STATUS_LABEL[r.status], r.name, affLabel(r.affiliation), r.org, typeLabel(r.participantType), r.phone, r.email || '',
      DAY_LABEL[r.day || ''], progNames(r.programs), mailExport(r.mailConfirm), mailExport(r.mailReminder), r.day || '', r.lang === 'en' ? '영문' : '국문', SRC_LABEL[r.src], fmtDT(r.consentAt, true)];
  }
  // 명찰 시트: 22일 = day1 + both, 23일 = day2 + both (모두 취소 제외), 이름 가나다순. 참석일 미정(예전 신청)은 명찰에 넣지 않는다(2026-12-08)
  function badgeSplit(rows) {
    var act = rows.filter(function (r) { return r.status === 'active' && r.day; });
    return {
      all: act,
      d22: act.filter(function (r) { return dayHas(r.day, 'day1'); }),
      d23: act.filter(function (r) { return dayHas(r.day, 'day2'); })
    };
  }
  function badgeSub(bs) { return '22일 시트 ' + fmtN(bs.d22.length) + ' · 23일 시트 ' + fmtN(bs.d23.length); }

  function setCard(kind, countHtml, why) {
    $('#cnt-' + kind).innerHTML = countHtml;
    var w = $('#why-' + kind); w.hidden = !why; w.textContent = why || '';
    $all('[data-export]').forEach(function (b) {
      var k = b.getAttribute('data-export');
      if (k === kind || (kind === 'stats' && k === 'statsXlsx')) b.disabled = !!why;
    });
  }

  function renderExport() {
    var f = S.filter, req = ++S.exportReq;
    syncFilterUI();
    setRadios($('#exportDays'), 'data-xday', f.day);
    var tags = ['<span class="tag' + (f.status !== 'active' ? ' tag--warn' : '') + '">상태: ' + STATUS_LABEL[f.status] + '</span>', '<span class="tag">' + esc(dayFilterText()) + '</span>'];
    if (f.aff) tags.push('<span class="tag tag--warn">소속: ' + esc(affLabel(f.aff)) + '</span>');
    if (f.ptype) tags.push('<span class="tag tag--warn">참여자 유형: ' + esc(typeLabel(f.ptype)) + '</span>');
    if (f.program) tags.push('<span class="tag tag--warn">프로그램: ' + esc(progName(f.program)) + '</span>');
    if (f.q) tags.push('<span class="tag tag--warn">검색어: ' + esc(f.q) + '</span>');
    var stale = f.q || f.status !== 'active' || f.aff || f.ptype || f.program;
    $('#filterSummary').innerHTML = tags.join('') + (stale ? '<span class="filter-summary__warn">검색어·상태·소속·참여자 유형·프로그램 조건이 남아 있습니다. 필요 없으면 ‘조건 초기화’를 눌러 주시기 바랍니다.</span>' : '');
    $('#btnResetFilter').disabled = isDefaultFilter() && f.includeBoth;
    $('#cols-xlsx').textContent = COLS.length + '개 열 — ' + COLS.join(' · ');   // 카드 본문은 시트 설명, 열 목록은 '열 이름 모두 보기' 안에
    ['xlsx', 'csv', 'badge', 'stats'].forEach(function (k) { $('#cnt-' + k).textContent = '세는 중…'; });
    $all('[data-export]').forEach(function (b) { b.disabled = true; });

    API.adminList(apiFilter()).then(function (res) {
      if (req !== S.exportReq) return;
      $('#exportAsOf').textContent = asOfText(res.generatedAt);
      var n = res.rows.length, bs = badgeSplit(res.rows), none = n ? '' : '현재 조건에 맞는 신청이 없어 내려받을 수 없습니다. 조건을 바꾸거나 초기화해 주시기 바랍니다.';
      setCard('xlsx', '<b>' + fmtN(n) + '</b>건', none);
      setCard('csv', '<b>' + fmtN(n) + '</b>건', none);
      setCard('badge', '<b>' + fmtN(bs.all.length) + '</b>명 <span class="export-card__sub">취소 제외 · ' + badgeSub(bs) + '</span>',
        bs.all.length ? '' : (n ? '현재 조건의 ' + fmtN(n) + '건이 모두 취소 건이라 명찰에 넣을 사람이 없습니다. 상태를 ‘신청’으로 바꿔 주시기 바랍니다.' : none));
    }).catch(function (e) {
      if (req !== S.exportReq) return;
      ['xlsx', 'csv', 'badge'].forEach(function (k) { setCard(k, '-', '건수를 세지 못했습니다. ' + errMsg(e)); });
    });
    API.adminGetSummary().then(function (s) {
      if (req !== S.exportReq) return;
      S.summary = s;
      setCard('stats', '유효 <b>' + fmtN(s.total) + '</b>명 <span class="export-card__sub">취소 ' + fmtN(s.canceled) + ' · 신청 합계 ' + fmtN(s.createdTotal) + '</span>', s.createdTotal ? '' : '아직 신청이 없어 통계를 만들 수 없습니다.');
    }).catch(function (e) {
      if (req !== S.exportReq) return;
      setCard('stats', '-', '집계를 불러오지 못했습니다. ' + errMsg(e));
    });
  }

  function loadExportLog() {
    API.adminExportLog().then(function (list) {
      $('#exportLog').innerHTML = list.length ? list.map(function (l) {
        var stats = l.kind === 'stats' || l.kind === 'statsXlsx';
        return '<tr><td class="tnum">' + fmtDT(l.at, true) + '</td><td>' + esc(l.name) + ' <span class="timeline__meta">' + esc(l.email) + '</span></td><td>' + esc(KIND_LABEL[l.kind] || l.kind) + '</td><td>' + esc(l.filterText) + '</td><td class="num">' + (stats ? '-' : fmtN(l.count)) + '</td></tr>';
      }).join('') : '<tr><td colspan="5" class="empty">아직 내보낸 기록이 없습니다.</td></tr>';
    }).catch(function (e) { $('#exportLog').innerHTML = '<tr><td colspan="5" class="empty">' + esc(errMsg(e)) + '</td></tr>'; });
  }

  function doExport(kind, btn) {
    if (kind === 'stats' || kind === 'statsXlsx') { exportStats(kind, btn); return; }
    if ((kind === 'xlsx' || kind === 'badge') && !window.XLSX) {
      toast('엑셀 도구를 불러오지 못했습니다. 인터넷 연결을 확인하거나 CSV로 내려받아 주시기 바랍니다.', true); return;
    }
    busy(btn, true);
    var f = apiFilter();
    // 소속 구분·프로그램 이름표가 필요해 설정을 먼저 확보(못 받으면 id 그대로 나간다)
    ensureRef().then(function () { return API.adminLogExport(kind, f); }).then(function (res) {
      var rows = res.rows, done;
      var meta = [['행사', '2026 JBNU 리서치페어 위크'], ['내보낸 일시', fmtDT(res.entry.at, true)], ['내보낸 사람', res.entry.email], ['조건', f.label]];
      if (kind === 'csv') {
        downloadCsv([COLS].concat(rows.map(rowAoa)), 'RFW2026_신청자_' + stamp() + '.csv');
        done = fmtN(rows.length) + '건';
      } else if (kind === 'xlsx') {
        var wb = XLSX.utils.book_new();
        var ws = XLSX.utils.aoa_to_sheet([COLS].concat(rows.map(rowAoa)));
        ws['!cols'] = COL_W.map(function (w) { return { wch: w }; });
        ws['!autofilter'] = { ref: 'A1:' + String.fromCharCode(64 + COLS.length) + (rows.length + 1) };
        XLSX.utils.book_append_sheet(wb, ws, '신청자');
        var ws2 = XLSX.utils.aoa_to_sheet(meta.concat([['건수', rows.length]])); ws2['!cols'] = [{ wch: 12 }, { wch: 60 }];
        XLSX.utils.book_append_sheet(wb, ws2, '내보내기 정보');
        XLSX.writeFile(wb, 'RFW2026_신청자_' + stamp() + '.xlsx');
        done = fmtN(rows.length) + '건';
      } else if (kind === 'badge') {
        var bs = badgeSplit(rows), byName = function (a, b) { return a.name.localeCompare(b.name, 'ko'); };
        var wb2 = XLSX.utils.book_new();
        // 명찰 열: 이름 | 소속 · 세부 소속 | 참여자 유형 | 참석일
        [['22일', bs.d22], ['23일', bs.d23]].forEach(function (x) {
          if (!x[1].length) return;
          var list = x[1].slice().sort(byName);
          var sh = XLSX.utils.aoa_to_sheet([['이름', '소속 · 세부 소속', '참여자 유형', '참석일']].concat(list.map(function (r) { return [r.name, affOrgText(r), typeLabel(r.participantType), DAY_SHORT[r.day || '']]; })));
          sh['!cols'] = [{ wch: 18 }, { wch: 44 }, { wch: 20 }, { wch: 8 }];
          XLSX.utils.book_append_sheet(wb2, sh, x[0] + ' 명찰');
        });
        var ws4 = XLSX.utils.aoa_to_sheet(meta.concat([['명단 인원', bs.all.length + '명 (취소 제외)'], ['22일 시트', bs.d22.length + '명 (22일만 + 양일)'], ['23일 시트', bs.d23.length + '명 (23일만 + 양일)'],
          ['참고', '양일 신청자는 22일·23일 시트에 모두 들어 있습니다.']]));
        ws4['!cols'] = [{ wch: 12 }, { wch: 60 }];
        XLSX.utils.book_append_sheet(wb2, ws4, '내보내기 정보');
        XLSX.writeFile(wb2, 'RFW2026_명찰_' + stamp() + '.xlsx');
        done = fmtN(bs.all.length) + '명(' + badgeSub(bs) + ')';
      }
      $('#exportNotice').textContent = KIND_LABEL[kind] + ' 파일로 ' + done + '을 내려받았습니다. (' + fmtDT(res.entry.at, true) + ')';
      loadExportLog();
    }).catch(function (e) { toast(errMsg(e), true); }).then(function () { busy(btn, false); });
  }

  /* ---------- 사전접수 현황 보고서 (매일 10:00·17:00 자동 시점, 엑셀은 js/report-xlsx.js) ---------- */
  var REPORT_SHOW = 6;
  function loadReports() {
    API.adminReportList().then(function (list) { S.reports = list; renderReports(); }).catch(function (e) {
      $('#reportList').innerHTML = '<tr><td colspan="5" class="empty">' + esc(errMsg(e)) + '</td></tr>';
      $('#btnReportMore').hidden = true;
    });
  }
  function renderReports() {
    var list = S.reports || [], show = S.reportsAll ? list : list.slice(0, REPORT_SHOW);
    $('#reportList').innerHTML = show.length ? show.map(function (r) {
      var kind = r.kind === '수시'
        ? '<span class="tag">수시</span> <span class="timeline__meta">' + esc(r.by) + '</span>'
        : '정기' + (r.kind === '소급' ? ' <span class="tag tag--muted" title="이 기능을 켜기 전 시점이라 변경이력으로 나중에 계산했습니다. 숫자는 그 시각 기준입니다.">나중에 계산</span>' : '');
      var diff = r.diff == null ? '<span class="muted">–</span>' : (r.diff > 0 ? '+' : '') + fmtN(r.diff) + '명';
      return '<tr><td class="tnum">' + esc(r.label.replace(/ (시점|수시)$/, '')) + '</td><td>' + kind + '</td><td class="num tnum">' + fmtN(r.total) + '명</td>' +
        '<td class="num tnum">' + diff + '</td><td class="num"><button type="button" class="btn btn--outline btn--sm" data-report-at="' + esc(r.at) + '" data-report-kind="' + esc(r.kind) + '"' +
        ' aria-label="' + esc(r.label) + ' 보고서 엑셀 내려받기">엑셀<span class="report-dl-more"> 내려받기</span></button></td></tr>';
    }).join('') : '<tr><td colspan="5" class="empty">아직 만든 보고서가 없습니다. 매일 10:00 · 17:00에 자동으로 만들어집니다.</td></tr>';
    var more = $('#btnReportMore');
    more.hidden = list.length <= REPORT_SHOW;
    more.textContent = S.reportsAll ? '최근 ' + REPORT_SHOW + '개만 보기' : '이전 시점 모두 보기 (' + fmtN(list.length) + '개)';
  }
  // 엑셀 도구를 먼저 불러온 뒤 자료를 받는다 — 자료를 받으면 내보내기 기록이 남으므로, 파일을 못 만드는 상황이면 기록부터 남기지 않게
  function downloadReport(at, kind, btn) {
    if (!window.RFWReport) { toast('보고서 도구를 불러오지 못했습니다. 새로고침해 주시기 바랍니다.', true); return Promise.resolve(); }
    busy(btn, true);
    return RFWReport.load().then(function () { return API.adminReportData(at, kind); }).then(function (data) {
      return RFWReport.build(data).then(function (out) {
        downloadBlob(out.blob, out.name);
        $('#reportNotice').textContent = data.report.label + ' 보고서(유효 신청 ' + fmtN(data.report.total) + '명)를 엑셀로 내려받았습니다.';
        loadExportLog();
      });
    }).catch(function (e) { toast(errMsg(e), true); }).then(function () { busy(btn, false); });
  }
  function makeReportNow(btn) {
    busy(btn, true);
    API.adminReportMake().then(function (item) {
      S.reports = [item].concat((S.reports || []).filter(function (r) { return !(r.at === item.at && r.kind === item.kind); }));
      renderReports();
      busy(btn, false);
      return downloadReport(item.at, item.kind, btn);
    }).catch(function (e) { toast(errMsg(e), true); busy(btn, false); });
  }

  /* ---------- 문자 · 만족도 조사 화면 (2026-12-09) ---------- */
  var DAY_NAME = { day1: '1일차 · 12.22(화)', day2: '2일차 · 12.23(수)' };
  function loadSms() {
    API.adminSurveyStatus().then(function (st) { S.sms = st; renderSms(); }).catch(function (e) {
      $('#smsBox').innerHTML = '<p class="empty">' + esc(errMsg(e)) + '</p>'; $('#surveyDays').innerHTML = '';
    });
  }
  function won(n) { return fmtN(n) + '원'; }
  function renderSms() {
    var st = S.sms, m = st.sms, ss = m.status;
    var conn = !ss ? '<span class="tag tag--warn">확인 전</span> 접수 서버가 아직 문자 작업을 하지 않았습니다.'
      : ss.ready ? '<span class="tag">연동됨</span>' + (ss.balance != null ? ' 솔라피 잔액 <b class="tnum">' + won(ss.balance) + '</b>' : '') + ' <span class="muted">· ' + esc(fmtCloseAt(ss.lastRunAt)) + ' 확인</span>'
        : '<span class="tag tag--warn">미연동</span> 솔라피 연동 정보가 아직 없어 문자를 보내지 않습니다. 신청 확인 문자도 나가지 않습니다.';
    $('#smsBox').innerHTML =
      '<div class="table-wrap table-wrap--compact"><table class="data-table data-table--plain conv-table">' +
      '<caption class="sr-only">문자 종류별 보낸 수와 실패 수</caption>' +
      '<thead><tr><th scope="col">문자</th><th scope="col" class="num">보냄</th><th scope="col" class="num">실패</th><th scope="col" class="num">대기</th></tr></thead><tbody>' +
      '<tr><th scope="row">신청 확인 문자<small>' + (m.confirm.on ? '켜짐 · 신청 직후 보냅니다' : '꺼짐 · 새 신청에는 보내지 않습니다') + '</small></th><td class="num">' + fmtN(m.confirm.sent) + '</td><td class="num">' + fmtN(m.confirm.failed) + '</td><td class="num">–</td></tr>' +
      '<tr><th scope="row">행사 안내 문자<small>' + (m.notice.at ? '예약 ' + esc(fmtCloseAt(m.notice.at)) : '예약 없음') + '</small></th><td class="num">' + fmtN(m.notice.sent) + '</td><td class="num">' + fmtN(m.notice.failed) + '</td><td class="num">' + fmtN(m.notice.pending) + '</td></tr>' +
      '</tbody></table></div>' +
      '<dl class="dl mail-dl"><dt>연동 상태</dt><dd>' + conn + '</dd>' + (ss && ss.lastError ? '<dt>최근 오류</dt><dd class="form-msg is-error">' + esc(ss.lastError) + '</dd>' : '') +
      '<dt>응답 마감</dt><dd>' + esc(m.surveyCloseAt ? fmtCloseAt(m.surveyCloseAt) : '없음') + '</dd></dl>';
    $('#surveyDays').innerHTML = st.days.map(surveyDayHtml).join('');
  }
  function surveyDayHtml(d) {
    var rate = d.sent ? Math.round(d.responded / d.sent * 1000) / 10 : null;
    var before = !d.made;
    var people = d.nonResponders.map(function (x) {
      return '<tr><td>' + esc(x.name) + '</td><td>' + esc(affOrgText(x)) + '</td><td>' + esc(typeLabel(x.participantType)) + '</td><td class="tnum">' +
        (x.failed ? '<span class="tag tag--warn">발송 실패</span>' : esc(fmtCloseAt(x.resentAt || x.sentAt))) + '</td></tr>';
    }).join('');
    var reqs = d.requests.length ? '<ul class="log-list">' + d.requests.map(function (q) {
      return '<li><div class="log-list__meta"><span class="tnum">' + fmtDT(q.at, true) + '</span> · ' + esc(q.by) + ' · ' + esc(q.status) + (q.status.indexOf('완료') === 0 ? ' ' + fmtN(q.count) + '명' : '') + '</div></li>';
    }).join('') + '</ul>' : '';
    return '<section class="panel survey-day" aria-labelledby="h-sv-' + d.day + '">' +
      '<div class="panel__head"><div><h2 class="panel__title" id="h-sv-' + d.day + '">만족도 조사 ' + DAY_NAME[d.day] + '</h2>' +
      '<p class="panel__hint">' + (d.scheduledAt ? esc(fmtCloseAt(d.scheduledAt)) + ' 발송' : '발송 시각 없음') + (d.lastSentAt ? ' · 마지막 발송 ' + esc(fmtCloseAt(d.lastSentAt)) : '') + '</p></div>' +
      '<div class="page-actions"><button type="button" class="btn btn--outline btn--sm" data-survey-xlsx="' + d.day + '"' + (d.responded ? '' : ' disabled') + '>결과 엑셀</button></div></div>' +
      '<div class="survey-kpis">' +
      '<div><span>' + (before ? '보낼 대상(예상)' : '대상') + '</span><b class="tnum">' + fmtN(d.targets) + '명</b></div>' +
      '<div><span>발송</span><b class="tnum">' + fmtN(d.sent) + '명</b>' + (d.failed ? '<small>실패 ' + fmtN(d.failed) + '</small>' : '') + '</div>' +
      '<div><span>응답</span><b class="tnum">' + fmtN(d.responded) + '명</b></div>' +
      '<div><span>응답률</span><b class="tnum">' + (rate == null ? '–' : rate + '%') + '</b></div></div>' +
      (before ? '<p class="empty">아직 발송 전입니다. 발송 시각이 되면 그날 참석 신청자에게 개인 링크가 자동으로 나갑니다.</p>' :
        '<div class="survey-resend"><button type="button" class="btn btn--primary btn--sm" data-survey-resend="' + d.day + '"' + (d.resend.ok ? '' : ' disabled aria-describedby="why-' + d.day + '"') + '>미응답자에게 다시 보내기</button>' +
        (d.resend.ok ? '<span class="muted">미응답 ' + fmtN(d.resend.count) + '명 · 예상 비용 약 ' + won(d.resend.estCost) + '(부가세 별도)</span>' : '<span class="muted" id="why-' + d.day + '">' + esc(d.resend.reason) + '</span>') +
        '<div class="confirm" id="confirm-' + d.day + '" hidden><p>미응답자 <b>' + fmtN(d.resend.count) + '명</b>에게 같은 개인 링크를 다시 보냅니다. 예상 비용은 약 <b>' + won(d.resend.estCost) + '</b>(부가세 별도)입니다. 5분 안에 발송됩니다.</p>' +
        '<div class="form-actions"><button type="button" class="btn btn--ghost btn--sm" data-survey-cancel="' + d.day + '">취소</button><button type="button" class="btn btn--primary btn--sm" data-survey-go="' + d.day + '">보내기</button></div></div></div>' +
        '<details class="cols-more"><summary>미응답자 명단 (' + fmtN(d.nonResponders.length) + '명)</summary>' +
        (people ? '<div class="table-wrap table-wrap--compact"><table class="data-table data-table--plain"><thead><tr><th scope="col">이름</th><th scope="col">소속</th><th scope="col">참여자 유형</th><th scope="col">보낸 시각</th></tr></thead><tbody>' + people + '</tbody></table></div>' : '<p class="empty">미응답자가 없습니다.</p>') +
        '</details>' + (reqs ? '<h3 class="survey-sub">재발송 기록</h3>' + reqs : '')) +
      '</section>';
  }
  function surveyXlsx(day, btn) {
    if (!window.RFWReport) { toast('엑셀 도구를 불러오지 못했습니다. 새로고침해 주시기 바랍니다.', true); return; }
    busy(btn, true);
    RFWReport.load().then(function () { return API.adminSurveyResults(day); }).then(function (data) {
      return RFWReport.buildSurvey(data).then(function (out) {
        downloadBlob(out.blob, out.name);
        $('#smsNotice').textContent = DAY_NAME[day] + ' 만족도 조사 결과(응답 ' + fmtN(data.answers.length) + '건)를 엑셀로 내려받았습니다.';
      });
    }).catch(function (e) { toast(errMsg(e), true); }).then(function () { busy(btn, false); });
  }
  function bindSms() {
    $('#btnSmsReload').addEventListener('click', loadSms);
    $('#surveyDays').addEventListener('click', function (ev) {
      var t = ev.target.closest('button'); if (!t) return;
      var day = t.getAttribute('data-survey-resend') || t.getAttribute('data-survey-go') || t.getAttribute('data-survey-cancel') || t.getAttribute('data-survey-xlsx');
      if (t.hasAttribute('data-survey-xlsx')) { surveyXlsx(day, t); return; }
      var box = $('#confirm-' + day);
      if (t.hasAttribute('data-survey-resend')) { box.hidden = false; $('[data-survey-go="' + day + '"]').focus(); return; }
      if (t.hasAttribute('data-survey-cancel')) { box.hidden = true; $('[data-survey-resend="' + day + '"]').focus(); return; }
      if (t.hasAttribute('data-survey-go')) {
        busy(t, true);
        API.adminSurveyResend(day).then(function (r) {
          $('#smsNotice').textContent = DAY_NAME[r.day] + ' 미응답자 ' + fmtN(r.count) + '명에게 재발송을 요청했습니다. 5분 안에 발송됩니다.';
          loadSms();
        }).catch(function (e) { toast(errMsg(e), true); busy(t, false); });
      }
    });
  }

  function bindExport() {
    $('#reportList').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-report-at]');
      if (b) downloadReport(b.getAttribute('data-report-at'), b.getAttribute('data-report-kind'), b);
    });
    $('#btnReportNow').addEventListener('click', function () { makeReportNow($('#btnReportNow')); });
    $('#btnReportMore').addEventListener('click', function () { S.reportsAll = !S.reportsAll; renderReports(); });
    $all('[data-export]').forEach(function (b) { b.addEventListener('click', function () { doExport(b.getAttribute('data-export'), b); }); });
    radioGroup($('#exportDays'), 'data-xday', function (v) { setFilter({ day: v, includeBoth: true }); });
    $('#btnResetFilter').addEventListener('click', function () { resetFilter(); toast('내보내기 조건을 초기화했습니다. 상태 신청 · 참석일 전체입니다.'); });
  }

  /* =========================================================
     4. 설정
     ========================================================= */
  function loadConfig() {
    return Promise.all([API.adminGetConfig(), S.summary ? Promise.resolve(S.summary) : API.adminGetSummary().catch(function () { return null; })]).then(function (res) {
      if (res[1]) S.summary = res[1];
      S.config = normCfg(res[0]); S.draft = clone(S.config); setRef(res[0]);
      renderSettings(); updateDirty();
    }).catch(function (e) {
      $('#settingsBody').innerHTML = '<div class="load-error" role="alert"><p><strong>설정을 불러오지 못했습니다.</strong> ' + esc(errMsg(e)) + '</p><button type="button" class="btn btn--outline" id="btnRetryConfig">다시 불러오기</button></div>';
      $('#btnRetryConfig').addEventListener('click', loadConfig);
    });
  }
  function dayCfg(cfg, v) { for (var i = 0; i < cfg.days.length; i++) if (cfg.days[i].value === v) return cfg.days[i]; return {}; }

  function loadSettingsLogs() {
    function who(l) { return esc(l.name) + ' <span class="log-list__email">' + esc(l.email) + '</span>'; }
    API.adminConfigLog().then(function (list) {
      $('#cfgLog').innerHTML = list.length ? list.slice(0, 20).map(function (l) {
        return '<li><div class="log-list__meta"><span class="tnum">' + fmtDT(l.at, true) + '</span> · ' + who(l) + '</div><ul class="log-list__changes">' +
          (l.changes || []).map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></li>';
      }).join('') : '<li class="log-list__empty">아직 바꾼 기록이 없습니다.</li>';
    }).catch(function (e) { $('#cfgLog').innerHTML = '<li class="log-list__empty">' + esc(errMsg(e)) + '</li>'; });
    API.adminAccessLog().then(function (list) {
      $('#accessLog').innerHTML = list.length ? list.slice(0, 20).map(function (l) {
        return '<li><div class="log-list__meta"><span class="tnum">' + fmtDT(l.at, true) + '</span> · ' + who(l) + '</div></li>';
      }).join('') : '<li class="log-list__empty">기록이 없습니다.</li>';
    }).catch(function (e) { $('#accessLog').innerHTML = '<li class="log-list__empty">' + esc(errMsg(e)) + '</li>'; });
  }

  // 태그라인: [강조] 표기 ↔ 세그먼트 배열
  function taglineToText(line) { return (line || []).map(function (s) { return s.em ? '[' + s.t + ']' : s.t; }).join(''); }
  function textToTagline(text) {
    var out = [], re = /\[([^\]]*)\]|([^\[]+)/g, m;
    while ((m = re.exec(text))) { if (m[1] != null && m[1] !== '') out.push({ t: m[1], em: true }); else if (m[2]) out.push({ t: m[2] }); }
    return out;
  }
  function taglinePreview(line) { return (line || []).map(function (s) { return s.em ? '<em>' + esc(s.t) + '</em>' : esc(s.t); }).join(''); }
  function toLocalInput(iso) { return iso ? iso.slice(0, 16) : ''; }

  function sw(id, checked, label, bind) {
    return '<label class="switch"><input type="checkbox" id="' + id + '" data-bind="' + bind + '"' + (checked ? ' checked' : '') + '><span class="switch__track" aria-hidden="true"></span><span>' + label + '</span></label>';
  }

  function renderSettings() {
    var d = S.draft, s = S.summary;
    var c1 = dayCfg(d, 'day1').capacity, c2 = dayCfg(d, 'day2').capacity;
    var lines = d.tagline.ko || [];
    $('#settingsBody').innerHTML =
      '<section class="set-section" aria-labelledby="sh-open"><header><h2 id="sh-open">접수 상태</h2><p>닫으면 접수 페이지의 폼 자리에 \'사전 접수가 끝났어요. 현장 등록은 행사 당일 가능합니다\' 안내가 나옵니다. 마감 일시가 지나도 자동으로 닫힙니다.</p></header>' +
      '<div class="set-row"><div class="field">' + sw('s-open', d.open, '<strong>접수 받기</strong> (켜면 접수 중)', 'open') + '</div>' +
      '<div class="field"><label for="s-close">사전 접수 마감 일시 (한국 시간)</label><input id="s-close" type="datetime-local" data-bind="closeAt" value="' + toLocalInput(d.closeAt) + '"><p class="field__help">지금 저장된 값: ' + esc(fmtCloseAt(S.config.closeAt)) + '</p></div></div></section>' +

      '<section class="set-section" aria-labelledby="sh-cap"><header><h2 id="sh-cap">날짜별 정원</h2><p>비워 두면 정원 없음. 양일 신청자는 두 날짜 정원에 모두 들어갑니다. 남은 자리가 0이 되면 그 날짜가 포함된 선택지(양일 포함)가 마감됩니다.</p></header>' +
      '<div class="set-row">' +
      capField('s-cap1', '22일(화) 정원', c1, 'day1', s ? s.perDate.d22 : null) +
      capField('s-cap2', '23일(수) 정원', c2, 'day2', s ? s.perDate.d23 : null) + '</div></section>' +

      '<section class="set-section" aria-labelledby="sh-aff"><header><h2 id="sh-aff">소속</h2><p>접수 페이지 \'소속\' 선택지입니다. 위에서부터 이 순서로 나옵니다. 이름을 고쳐도 집계는 이어지지만, 항목을 지우면 이미 그 소속으로 신청한 분은 집계에서 \'' + AFF_OTHER + '\'(으)로 잡힙니다.</p></header>' +
      '<div id="affPanel"></div></section>' +

      '<section class="set-section" aria-labelledby="sh-type"><header><h2 id="sh-type">참여자 유형</h2><p>접수 페이지 \'참여자 유형\' 선택지입니다. 위에서부터 이 순서로 나옵니다. ID 는 저장값이라 바꿀 수 없고, 항목을 지우면 이미 그 유형으로 신청한 분은 집계에서 \'' + AFF_OTHER + '\'(으)로 잡힙니다.</p></header>' +
      '<div id="typePanel"></div></section>' +

      '<section class="set-section" aria-labelledby="sh-ben"><header><h2 id="sh-ben">사전등록 혜택</h2><p>접수 페이지 신청서 위 \'사전등록 혜택\' 상자에 이 순서로 나옵니다. 문구마다 앞에 붙는 아이콘을 고를 수 있습니다. 국문은 꼭 넣고, 영문을 비워 두면 영문 화면에는 국문이 나옵니다. 모두 지우면 혜택 상자가 숨겨집니다.</p></header>' +
      '<div id="benPanel"></div></section>' +

      mailSection(d) +
      smsSection(d) +

      '<section class="set-section" aria-labelledby="sh-prog"><header><h2 id="sh-prog">세부 프로그램 안내</h2><p>접수 페이지의 주요 프로그램과 신청서 프로그램 선택에 그대로 나옵니다. 시간·장소·연사가 바뀌면 여기서 고쳐 주시기 바랍니다. 시간을 비워 두면 접수 페이지에 시간이 나오지 않습니다. 강조한 항목은 굵은 글씨로 표시됩니다.</p></header>' +
      '<div class="day-tabs" role="tablist" aria-label="프로그램 날짜">' +
      ['day1', 'day2'].map(function (k) { return '<button type="button" role="tab" id="pt-' + k + '" aria-controls="progPanel" aria-selected="' + (S.progDay === k) + '" tabindex="' + (S.progDay === k ? 0 : -1) + '" data-prog-day="' + k + '">' + esc(DAY_LABEL[k]) + '</button>'; }).join('') +
      '</div><div id="progPanel" role="tabpanel" aria-labelledby="pt-' + S.progDay + '"></div>' +
      '<div class="set-row--switches set-row">' + sw('s-speakers', d.showSpeakers, '<strong>연사 이름 공개</strong> (끄면 연사 칸이 접수 페이지에 나오지 않습니다)', 'showSpeakers') + '</div></section>' +

      '<section class="set-section" aria-labelledby="sh-tag"><header><h2 id="sh-tag">태그라인</h2><p>강조할 낱말은 대괄호로 감싸 주시기 바랍니다. 예) [성과]를 나누고, (영문도 같습니다. 예) Share [Achievements],)</p></header>' +
      '<div class="set-row">' +
      '<div class="field"><label for="s-tag1">국문 첫째 줄</label><input id="s-tag1" type="text" data-bind="tagline.ko.0" value="' + esc(taglineToText(lines[0])) + '"></div>' +
      '<div class="field"><label for="s-tag2">국문 둘째 줄</label><input id="s-tag2" type="text" data-bind="tagline.ko.1" value="' + esc(taglineToText(lines[1])) + '"></div>' +
      '<div class="field"><label for="s-tagen">영문 보조 문구</label><input id="s-tagen" type="text" data-bind="tagline.en" value="' + esc(d.tagline.en || '') + '"></div></div>' +
      '<div class="preview"><span class="field__label">미리보기 (접수 페이지와 같은 강조)</span><p class="preview-tagline" id="tagPreview"></p></div></section>' +

      '<section class="set-section" aria-labelledby="sh-contact"><header><h2 id="sh-contact">문의처 (운영사무국)</h2><p>비어 있으면 접수 페이지 하단에 \'추후 안내\'로 나옵니다.</p></header>' +
      '<div class="set-row"><div class="field"><label for="s-phone">전화</label><input id="s-phone" type="tel" data-bind="contact.phone" placeholder="예) 063-000-0000" value="' + esc(d.contact.phone || '') + '"></div>' +
      '<div class="field"><label for="s-email">이메일</label><input id="s-email" type="email" data-bind="contact.email" placeholder="예) rfw@example.com" value="' + esc(d.contact.email || '') + '" aria-describedby="s-email-err"><p class="field__error" id="s-email-err" hidden>이메일 형식을 확인해 주시기 바랍니다.</p></div></div></section>' +

      // 원문 (읽기 전용) — 카드 안 카드 대신 섹션 안의 평범한 정의 목록
      '<section class="set-section" aria-labelledby="sh-orig"><header><h2 id="sh-orig">소개 문단·신청서 문구</h2>' +
      '<p class="lock-line"><span class="lock-badge"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>읽기 전용</span> 고객사 양식 원문이라 여기서 바꿀 수 없습니다. 바꿔야 하면 운영사무국을 거쳐 고객사 승인을 받은 뒤 개발팀에 요청해 주시기 바랍니다.</p></header>' +
      '<dl class="readonly-list">' +
      '<dt>제목</dt><dd>' + esc(ORIGINAL.title) + '</dd>' +
      '<dt>소개 문단</dt><dd>' + esc(ORIGINAL.intro) + '</dd>' +
      '<dt>일정·장소</dt><dd>' + esc(ORIGINAL.when) + '</dd>' +
      '<dt>폼 안내</dt><dd>' + esc(ORIGINAL.lead) + '<br><span class="muted">그 아래 ‘사전등록 혜택’ 상자 문구는 위 ‘사전등록 혜택’ 설정에서 고칩니다.</span></dd>' +
      ORIGINAL.fields.map(function (f, i) { return '<dt>' + (i + 1) + '. ' + f[0] + '</dt><dd>' + esc(f[1]) + '</dd>'; }).join('') +
      '<dt>참석일 선택지</dt><dd>' + esc(ORIGINAL.days) + '</dd>' +
      '</dl></section>';

    Object.keys(LISTS).forEach(function (k) { renderListEditor(k); });
    renderProgram();
    renderTagPreview();
    showRemindWarn();
  }

  /* ---------- 목록 편집: 소속 · 참여자 유형 · 사전등록 혜택 (국문·영문, 순서, 추가·삭제)
     소속·참여자 유형의 id 는 자동으로 정해지고 저장한 뒤에는 고칠 수 없다. 혜택 문구에는 id 가 없다. ---------- */
  // 혜택 문구 앞 대표 아이콘 (피드백 4) — 접수 페이지 혜택 상자에 그대로 나온다
  var BENEFIT_ICONS = [['doc', '사전 안내자료 (문서 그림)'], ['gift', '경품·기념품 (선물상자 그림)'], ['', '기본 (별 모양)']];
  function benefitIconField(id, p, cur) {
    return '<div class="field"><label for="' + id + 'icon">아이콘</label><select id="' + id + 'icon" data-bind="' + p + 'icon">' +
      BENEFIT_ICONS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
      '</select></div>';
  }
  function listCount(key, id) { var k = LISTS[key].countKey, b = k && S.summary && S.summary[k]; return b && b[id] != null ? b[id] : null; }
  function renderListEditor(key, focusSel) {
    var L = LISTS[key], items = S.draft[key] || [], n = items.length;
    var saved = {}; ((S.config && S.config[key]) || []).forEach(function (a) { if (a.id) saved[a.id] = 1; });
    var act = ' data-list="' + key + '" data-list-act=';
    function btn(a, i, label, path, off) {
      return '<button type="button" class="icon-btn"' + act + '"' + a + '" data-i="' + i + '" aria-label="' + (i + 1) + '번째 ' + L.noun + ' ' + label + '"' + off + '><svg viewBox="0 0 20 20" aria-hidden="true"><path d="' + path + '"/></svg></button>';
    }
    $('#' + L.el).innerHTML = (n ? '<ol class="prog-list">' + items.map(function (a, i) {
      var p = key + '.' + i + '.', id = L.pre + '-' + i + '-', cnt = L.ids ? listCount(key, a.id) : null;
      var meta = !L.ids ? '' : '<p class="item-meta">ID <code>' + esc(a.id) + '</code>' +
        (saved[a.id] ? (cnt != null ? ' · 지금 신청 ' + fmtN(cnt) + '명' : '') : ' · 새 항목 (저장하면 접수 페이지 선택지에 나옵니다)') + '</p>';
      return '<li class="prog-item aff-item" aria-label="' + (i + 1) + '번째 ' + L.noun + '">' +
        '<span class="prog-item__idx tnum" aria-hidden="true">' + (i + 1) + '</span>' +
        '<div class="aff-item__fields">' +
        '<div class="field"><label for="' + id + 'ko">' + L.koLabel + '</label><input id="' + id + 'ko" type="text" maxlength="' + L.koMax + '" data-bind="' + p + 'ko" placeholder="' + esc(L.koPh) + '" value="' + esc(a.ko || '') + '" aria-describedby="' + id + 'ko-err"><p class="field__error" id="' + id + 'ko-err" hidden>' + L.koErr + '</p></div>' +
        '<div class="field"><label for="' + id + 'en">' + L.enLabel + '</label><input id="' + id + 'en" type="text" maxlength="' + L.enMax + '" data-bind="' + p + 'en" placeholder="' + esc(L.enPh) + '" value="' + esc(a.en || '') + '"></div>' +
        (key === 'benefits' ? benefitIconField(id, p, a.icon || '') : '') +
        meta + '</div><div class="prog-item__actions">' +
        btn('up', i, '위로', 'M5 12l5-5 5 5', i === 0 ? ' disabled' : '') +
        btn('down', i, '아래로', 'M5 8l5 5 5-5', i === n - 1 ? ' disabled' : '') +
        btn('del', i, '삭제', 'M5 6h10M8 6V4h4v2M6.5 6l.7 10h5.6l.7-10', n <= L.min ? ' disabled title="' + L.nounTop + ' ' + L.min + '개 이상 있어야 합니다."' : '') +
        '</div></li>';
    }).join('') + '</ol>' : '<p class="empty">' + (key === 'benefits' ? '혜택 문구가 없습니다. 접수 페이지에 혜택 상자가 나오지 않습니다.' : '항목이 없습니다.') + '</p>') +
      '<div class="prog-add"><button type="button" class="btn btn--ghost btn--sm"' + act + '"add"' + (n >= L.max ? ' disabled' : '') + '>' + L.noun + ' 추가</button>' +
      '<span class="field__help">' + (n >= L.max ? '최대 ' + L.max + '개까지 둘 수 있습니다.' : L.min + '~' + L.max + '개 · 국문은 ' + L.koMax + '자, 영문은 ' + L.enMax + '자까지입니다.') + '</span></div>';
    if (focusSel) { var el = $(focusSel); el && !el.disabled ? el.focus() : $('[data-list="' + key + '"][data-list-act="add"]').focus(); }
  }
  // 저장 전 확인: 국문 1~koMax자, 영문 enMax자까지. 틀린 칸 아래 오류 문구, 첫 칸 요소를 돌려준다
  function checkListDraft(key) {
    var L = LISTS[key], first = null;
    (S.draft[key] || []).forEach(function (a, i) {
      var ko = String(a.ko || '').trim(), on = !ko || ko.length > L.koMax || String(a.en || '').trim().length > L.enMax;
      var err = $('#' + L.pre + '-' + i + '-ko-err'), inp = $('#' + L.pre + '-' + i + '-ko');
      if (err) err.hidden = !on;
      if (inp) inp.setAttribute('aria-invalid', String(on));
      if (on && !first) first = inp;
    });
    return first;
  }
  function onListAction(b) {
    var key = b.getAttribute('data-list'), L = LISTS[key], list = S.draft[key] || (S.draft[key] = []);
    var i = +b.getAttribute('data-i'), a = b.getAttribute('data-list-act'), focus, sel = '[data-list="' + key + '"][data-list-act=';
    if (a === 'add' && list.length < L.max) {
      if (L.ids) {
        var taken = {}; list.concat((S.config && S.config[key]) || []).forEach(function (x) { taken[x.id] = 1; });
        list.push({ id: randId(L.newId, taken), ko: '', en: '' });
      } else list.push({ ko: '', en: '', icon: '' });
      focus = '#' + L.pre + '-' + (list.length - 1) + '-ko';
    }
    if (a === 'del' && list.length > L.min) {
      var gone = list.splice(i, 1)[0], gn = L.ids ? listCount(key, gone.id) : 0;
      focus = list.length ? sel + '"del"][data-i="' + Math.min(i, list.length - 1) + '"]' : sel + '"add"]';
      toast('‘' + (gone.ko || '빈 항목') + '’ ' + L.nounObj + ' 지웠습니다.' + (gn ? ' 이미 신청한 ' + fmtN(gn) + '명은 집계에서 ‘' + AFF_OTHER + '’(으)로 잡힙니다.' : '') + ' 저장 전에는 되돌리기로 복구할 수 있습니다.');
    }
    if (a === 'up' && i > 0) { list.splice(i - 1, 0, list.splice(i, 1)[0]); focus = sel + '"up"][data-i="' + (i - 1) + '"]'; }
    if (a === 'down' && i < list.length - 1) { list.splice(i + 1, 0, list.splice(i, 1)[0]); focus = sel + '"down"][data-i="' + (i + 1) + '"]'; }
    renderListEditor(key, focus); updateDirty();
  }

  /* ---------- 메일 설정 (메일은 접수 서버가 보낸다 — 여기서는 켜고 끄기·예약·링크만) ---------- */
  function mailSection(d) {
    var m = S.summary && S.summary.mail;
    return '<section class="set-section" aria-labelledby="sh-mail"><header><h2 id="sh-mail">메일</h2><p>메일은 관리자 화면이 아니라 접수 서버가 보냅니다. 신청 확인 메일은 신청 직후, 리마인드 메일은 예약 시각이 지난 뒤 매시간 나눠 보냅니다. 보낸 현황과 남은 하루 한도는 ‘접수 현황’에서 볼 수 있습니다.</p></header>' +
      '<div class="set-row--switches set-row">' + sw('s-confirm', d.confirmMail, '<strong>신청 확인 메일 자동 발송</strong> (끄면 새 신청에 확인 메일을 보내지 않습니다)', 'confirmMail') + '</div>' +
      '<div class="set-row">' +
      '<div class="field"><label for="s-remind">리마인드 메일 발송 시각 (한국 시간)</label>' +
      '<div class="input-clear"><input id="s-remind" type="datetime-local" data-bind="reminderAt" value="' + toLocalInput(d.reminderAt) + '" aria-describedby="s-remind-help s-remind-warn s-remind-err">' +
      '<button type="button" class="btn btn--ghost btn--sm" id="btnRemindClear"' + (d.reminderAt ? '' : ' disabled') + '>예약 지우기</button></div>' +
      '<p class="field__help" id="s-remind-help">지금 저장된 값: ' + esc(S.config.reminderAt ? fmtCloseAt(S.config.reminderAt) : '예약 없음') +
      (m ? ' · 보냄 ' + fmtN(m.reminderSent) + '명 · 대기 ' + fmtN(m.reminderPending) + '명' : '') + '. 이메일이 있는 유효 신청자에게 한 번씩 보내고, 12월 23일(수) 18:00 이후에는 보내지 않습니다.</p>' +
      '<p class="field__warn" id="s-remind-warn" hidden></p><p class="field__error" id="s-remind-err" hidden>발송 시각을 확인해 주시기 바랍니다.</p></div>' +
      '<div class="field"><label for="s-materials">행사 자료 링크</label><input id="s-materials" type="text" inputmode="url" autocapitalize="off" spellcheck="false" maxlength="500" data-bind="materialsUrl" placeholder="https://" value="' + esc(d.materialsUrl || '') + '" aria-describedby="s-materials-help s-materials-err">' +
      '<p class="field__help" id="s-materials-help">리마인드 메일에 ‘행사 자료 보기’ 링크로 들어갑니다. 비워 두면 링크 없이 보냅니다.</p>' +
      '<p class="field__error" id="s-materials-err" hidden>https:// 로 시작하는 주소를 넣어 주시기 바랍니다. (500자까지, 띄어쓰기 없이)</p></div>' +
      '</div></section>';
  }
  /* ---------- 문자 설정 (2026-12-09) — 발송은 접수 서버가 한다. 여기서는 켜고 끄기·시각만 ---------- */
  var SMS_SAMPLE = {
    confirm: '[2026 JBNU 리서치페어 위크] 홍길동님, 신청이 접수되었습니다. 접수번호 RF26-1209-0001 / 참석일 12. 22.(화). 수정·취소: https://rfw2026.pages.dev/?t=…',
    notice: '[2026 JBNU 리서치페어 위크]\n홍길동님, 행사가 곧 열립니다.\n- 일시: 2026년 12월 22일(화)~23일(수)\n- 장소: 전북대학교 진수당\n- 참석일: 12. 22.(화)\n- 참석 프로그램: 대학원생 토크콘서트\n신청 내용 확인·수정·취소: https://rfw2026.pages.dev/?t=…\n문의: 운영사무국 02-516-2130',
    survey: '[2026 JBNU 리서치페어 위크] 만족도 조사에 참여 바랍니다 https://rfw2026.pages.dev/s/Ab3dE9'
  };
  function smsTimeField(id, bind, label, val, saved, help) {
    return '<div class="field"><label for="' + id + '">' + label + ' (한국 시간)</label>' +
      '<input id="' + id + '" type="datetime-local" data-bind="' + bind + '" value="' + toLocalInput(val) + '" aria-describedby="' + id + '-help">' +
      '<p class="field__help" id="' + id + '-help">지금 저장된 값: ' + esc(saved ? fmtCloseAt(saved) : '없음') + (help ? '. ' + help : '') + '</p></div>';
  }
  function smsSection(d) {
    var s = d.sms, c = S.config.sms || {};
    return '<section class="set-section" aria-labelledby="sh-sms"><header><h2 id="sh-sms">문자</h2><p>문자는 접수 서버가 솔라피로 보냅니다. 보낸 현황은 ‘문자·만족도’ 메뉴에서 볼 수 있습니다. 문자 문구는 아래 예시와 같고, 영문 신청자에게는 영어로 보냅니다.</p></header>' +
      '<div class="set-row--switches set-row">' + sw('s-smsconfirm', s.confirm, '<strong>신청 확인 문자 자동 발송</strong> (신청 직후 접수번호와 수정 링크를 보냅니다. 장문 1건 45원)', 'sms.confirm') + '</div>' +
      '<div class="set-row">' +
      smsTimeField('s-smsnotice', 'sms.noticeAt', '행사 안내 문자 발송 시각', s.noticeAt, c.noticeAt, '참석일이 있는 유효 신청자에게 한 번씩 보냅니다') +
      smsTimeField('s-survey1', 'sms.surveyAt.day1', '1일차 만족도 조사 발송 시각', s.surveyAt.day1, (c.surveyAt || {}).day1, '12.22 참석 신청자(22일·양일)') +
      smsTimeField('s-survey2', 'sms.surveyAt.day2', '2일차 만족도 조사 발송 시각', s.surveyAt.day2, (c.surveyAt || {}).day2, '12.23 참석 신청자(23일·양일)') +
      smsTimeField('s-surveyclose', 'sms.surveyCloseAt', '만족도 조사 응답 마감', s.surveyCloseAt, c.surveyCloseAt, '이 시각이 지나면 응답을 받지 않습니다') +
      '</div>' +
      '<details class="cols-more"><summary>문자 문구 예시 보기</summary>' +
      '<dl class="dl sms-samples"><dt>신청 확인 (장문)</dt><dd>' + esc(SMS_SAMPLE.confirm) + '</dd><dt>행사 안내 (장문)</dt><dd>' + esc(SMS_SAMPLE.notice).replace(/\n/g, '<br>') + '</dd>' +
      '<dt>만족도 조사 (단문)</dt><dd>' + esc(SMS_SAMPLE.survey) + '</dd></dl></details></section>';
  }
  function urlOk(u) { return !u || (u.length <= 500 && /^https:\/\/[^\s]+$/.test(u)); }
  // 리마인드 시각 안내: 이미 지난 시각이면 저장 즉시(다음 매시간 작업) 보내기 시작, 행사 끝난 뒤면 보내지 않음
  function remindWarn(iso) {
    if (!iso) return '';
    var t = Date.parse(iso);
    if (isNaN(t)) return '';
    if (t >= Date.parse(EVENT_END)) return '행사가 끝난 뒤(12월 23일 18:00 이후)라 리마인드 메일이 나가지 않습니다.';
    if (t <= nowMs()) return '이미 지난 시각입니다. 저장하면 다음 매시간 작업(1시간 안)에 바로 보내기 시작합니다.';
    return '';
  }
  function showRemindWarn() {
    var w = $('#s-remind-warn'); if (!w) return;
    var msg = remindWarn(S.draft.reminderAt);
    w.hidden = !msg; w.textContent = msg;
    $('#btnRemindClear').disabled = !S.draft.reminderAt;
  }
  function allProgIds(cfg) {
    var t = {};
    ['day1', 'day2'].forEach(function (dk) { progItems(cfg, dk).forEach(function (it) { if (it.id) t[it.id] = 1; }); });
    return t;
  }
  function progCount(id) {
    var list = S.summary && S.summary.byProgram;
    if (!list) return null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].count;
    return 0;
  }

  function capField(id, label, val, day, current) {
    return '<div class="field"><label for="' + id + '">' + label + '</label><input id="' + id + '" type="number" min="0" step="1" inputmode="numeric" data-bind="cap.' + day + '" placeholder="정원 없음" value="' + (val == null ? '' : val) + '" aria-describedby="' + id + '-help ' + id + '-warn">' +
      '<p class="field__help" id="' + id + '-help">' + (current != null ? '현재 예상 인원 ' + fmtN(current) + '명' : '') + '</p><p class="field__warn" id="' + id + '-warn" hidden></p></div>';
  }

  function renderTagPreview() {
    var t = S.draft.tagline;
    $('#tagPreview').innerHTML = taglinePreview(t.ko[0]) + '<br>' + taglinePreview(t.ko[1]) + (t.en ? '<small>' + taglinePreview(textToTagline(t.en)) + '</small>' : '');
  }

  function renderProgram(focusSel) {
    var day = S.progDay, P = S.draft.program[day], items = P.items, n = items.length;
    P.ko = P.ko || {}; P.en = P.en || {};
    $('#progPanel').setAttribute('aria-labelledby', 'pt-' + day);
    $('#progPanel').innerHTML = '<ol class="prog-list">' + items.map(function (it, i) {
      var p = 'program.' + day + '.items.' + i + '.', id = 'pg-' + day + '-' + i + '-';
      function f(key, label, ph, wide) {
        return '<div class="field' + (wide ? ' field--wide' : '') + '"><label for="' + id + key + '">' + label + '</label><input id="' + id + key + '" type="text" data-bind="' + p + key + '" placeholder="' + ph + '" value="' + esc(it[key] || '') + '"></div>';
      }
      return '<li class="prog-item' + (it.highlight ? ' is-highlight' : '') + '" aria-label="' + (i + 1) + '번째 항목">' +
        '<span class="prog-item__idx tnum" aria-hidden="true">' + (i + 1) + '</span>' +
        '<div class="prog-item__fields">' +
        f('time', '시간', '시간 미정', false) +
        f('ko', '내용 (국문)', '예) BK21 4단계 성과공유·운영사례', true) +
        f('en', '내용 (영문)', 'e.g. Opening Ceremony', true) +
        f('place', '장소', '예) 진수당', false) +
        f('placeEn', '장소 (영문)', 'e.g. Jinsudang', false) +
        f('speaker', '연사', '확정 후 입력', false) +
        '<div class="field">' + sw(id + 'hl', it.highlight, '강조 행', p + 'highlight') + '</div>' +
        '<p class="item-meta">ID <code>' + esc(it.id || '저장하면 정해집니다') + '</code>' + progMeta(it.id) + '</p>' +
        '</div><div class="prog-item__actions">' +
        '<button type="button" class="icon-btn" data-prog-act="up" data-i="' + i + '" aria-label="' + (i + 1) + '번째 항목 위로"' + (i === 0 ? ' disabled' : '') + '><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 12l5-5 5 5"/></svg></button>' +
        '<button type="button" class="icon-btn" data-prog-act="down" data-i="' + i + '" aria-label="' + (i + 1) + '번째 항목 아래로"' + (i === n - 1 ? ' disabled' : '') + '><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8l5 5 5-5"/></svg></button>' +
        '<button type="button" class="icon-btn" data-prog-act="del" data-i="' + i + '" aria-label="' + (i + 1) + '번째 항목 삭제"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 6h10M8 6V4h4v2M6.5 6l.7 10h5.6l.7-10"/></svg></button>' +
        '</div></li>';
    }).join('') + '</ol>' + (n ? '' : '<p class="empty">항목이 없습니다.</p>') +
      '<div class="prog-add"><button type="button" class="btn btn--ghost btn--sm" data-prog-act="add">항목 추가</button></div>';
    if (focusSel) { var el = $(focusSel); el && !el.disabled ? el.focus() : $('[data-prog-act="add"]').focus(); }
  }

  // 프로그램 항목 아래 작은 줄: 지금 고른 인원 / 새 항목
  function progMeta(id) {
    if (!id) return '';
    var saved = allProgIds(S.config)[id], cnt = progCount(id);
    if (!saved) return ' · 새 항목 (저장하면 접수 페이지 선택지에 나옵니다)';
    return cnt != null ? ' · 지금 고른 신청 ' + fmtN(cnt) + '명' : '';
  }

  function setPath(obj, path, val) {
    var k = path.split('.'), o = obj;
    for (var i = 0; i < k.length - 1; i++) o = o[k[i]];
    o[k[k.length - 1]] = val;
  }

  function onSettingsInput(e) {
    var el = e.target, bind = el.getAttribute('data-bind');
    if (!bind) return;
    var d = S.draft;
    if (bind === 'closeAt') d.closeAt = el.value ? el.value + ':00+09:00' : '';
    else if (bind.indexOf('sms.') === 0 && el.type === 'datetime-local') setPath(d, bind, el.value ? el.value + ':00+09:00' : '');
    else if (bind === 'reminderAt') { d.reminderAt = el.value ? el.value + ':00+09:00' : ''; $('#s-remind-err').hidden = true; el.setAttribute('aria-invalid', 'false'); showRemindWarn(); }
    else if (bind === 'materialsUrl') {
      d.materialsUrl = el.value.trim();
      if (urlOk(d.materialsUrl)) { $('#s-materials-err').hidden = true; el.setAttribute('aria-invalid', 'false'); }
    }
    else if (bind.indexOf('cap.') === 0) {
      var v = el.value.trim(), day = bind.slice(4);
      dayCfg(d, day).capacity = v === '' ? null : Math.max(0, Math.floor(Number(v)));
      var cur = S.summary && (day === 'day1' ? S.summary.perDate.d22 : S.summary.perDate.d23);
      var warn = el.parentNode.querySelector('.field__warn'), cap = dayCfg(d, day).capacity;
      warn.hidden = !(cap != null && cur != null && cap <= cur);
      warn.textContent = cap != null && cur != null && cap <= cur ? '현재 예상 인원(' + fmtN(cur) + '명)보다 적거나 같습니다. 저장하면 이 날짜 선택지가 바로 마감됩니다.' : '';
    } else if (bind.indexOf('tagline.ko.') === 0) { d.tagline.ko[+bind.slice(11)] = textToTagline(el.value); renderTagPreview(); }
    else if (bind === 'tagline.en') { d.tagline.en = el.value; renderTagPreview(); }
    else if (el.type === 'checkbox') {
      setPath(d, bind, el.checked);
      if (/\.highlight$/.test(bind)) el.closest('.prog-item').classList.toggle('is-highlight', el.checked);
    }
    else {
      setPath(d, bind, el.value);
      if (/^(affiliations|participantTypes|benefits)\.\d+\.ko$/.test(bind) && el.value.trim()) { el.setAttribute('aria-invalid', 'false'); var er = $('#' + el.id + '-err'); if (er) er.hidden = true; }
    }
    updateDirty();
  }

  /* ---------- 변경 요약 ---------- */
  var SECTIONS = [
    ['접수 상태', function (c) { return [c.open, c.closeAt]; }],
    ['날짜별 정원', function (c) { return [dayCfg(c, 'day1').capacity, dayCfg(c, 'day2').capacity]; }],
    ['소속', function (c) { return c.affiliations || []; }],
    ['참여자 유형', function (c) { return c.participantTypes || []; }],
    ['사전등록 혜택', function (c) { return c.benefits || []; }],
    ['메일', function (c) { return [c.confirmMail, c.reminderAt, c.materialsUrl]; }],
    ['문자', function (c) { return c.sms; }],
    ['세부 프로그램 안내', function (c) { return [c.program, c.showSpeakers]; }],
    ['태그라인', function (c) { return c.tagline; }],
    ['문의처', function (c) { return c.contact; }]
  ];
  function changedSections() {
    if (!S.config || !S.draft) return [];
    return SECTIONS.filter(function (x) { return JSON.stringify(x[1](S.config)) !== JSON.stringify(x[1](S.draft)); }).map(function (x) { return x[0]; });
  }
  function nowMs() { return S.summary ? Date.parse(S.summary.generatedAt) : Date.now(); }
  function capText(v) { return v == null ? '정원 없음' : fmtN(v) + '명'; }

  // 접수 페이지에 바로 드러나는 변경(접수 열기/닫기, 마감 일시, 정원)과 그 결과를 쉬운 말로
  function publicChanges() {
    var a = S.config, b = S.draft, out = [];
    var pastB = b.closeAt && Date.parse(b.closeAt) <= nowMs();
    if (a.open !== b.open) {
      if (!b.open) out.push({ what: '접수 받기: 켜짐 → 꺼짐', effect: '접수 페이지가 바로 닫힙니다. 폼 자리에 ‘사전 접수가 끝났어요’ 안내가 나옵니다.', warn: true });
      else out.push({ what: '접수 받기: 꺼짐 → 켜짐', effect: pastB ? '마감 일시가 이미 지나 있어서 접수 페이지는 계속 닫혀 있습니다. 다시 받으려면 마감 일시도 바꿔 주시기 바랍니다.' : '접수 페이지에 신청 폼이 다시 나옵니다.', warn: !!pastB });
    }
    if (a.closeAt !== b.closeAt) {
      var what = '마감 일시: ' + fmtCloseAt(a.closeAt) + ' → ' + fmtCloseAt(b.closeAt);
      if (!b.closeAt) out.push({ what: what, effect: '마감 일시가 없어집니다. 직접 닫기 전까지 계속 접수합니다.', warn: true });
      else if (pastB) out.push({ what: what, effect: '마감 일시가 이미 지났습니다 — 저장하면 접수 페이지가 바로 마감됩니다.', warn: true });
      else out.push({ what: what, effect: '접수 페이지의 마감 안내가 ' + fmtCloseAt(b.closeAt) + '(으)로 바뀌고, 그때 자동으로 닫힙니다.', warn: false });
    }
    [['day1', '22일', 'd22'], ['day2', '23일', 'd23']].forEach(function (x) {
      var ca = dayCfg(a, x[0]).capacity, cb = dayCfg(b, x[0]).capacity;
      if (ca === cb) return;
      var cur = S.summary ? S.summary.perDate[x[2]] : null, what = x[1] + ' 정원: ' + capText(ca) + ' → ' + capText(cb), opts = x[1] + '·양일';
      if (cb == null) out.push({ what: what, effect: '남은 자리 표시가 사라지고, ' + x[1] + '이 들어간 선택지는 인원 때문에 마감되지 않습니다.', warn: false });
      else if (cur == null) out.push({ what: what, effect: '현재 인원을 불러오지 못해 마감 여부를 미리 알 수 없습니다. 저장 뒤 접수 현황에서 확인해 주시기 바랍니다.', warn: true });
      else if (cb < cur) out.push({ what: what, effect: x[1] + ' 정원이 현재 인원(' + fmtN(cur) + '명)보다 적습니다 — ' + opts + ' 선택지가 바로 마감됩니다. 이미 신청한 사람은 그대로 남습니다.', warn: true });
      else if (cb === cur) out.push({ what: what, effect: x[1] + ' 정원이 현재 인원(' + fmtN(cur) + '명)과 같습니다 — ' + opts + ' 선택지가 바로 마감됩니다.', warn: true });
      else out.push({ what: what, effect: '접수 페이지에 ' + x[1] + ' 남은 자리 ' + fmtN(cb - cur) + '석으로 나옵니다.' + (ca != null && ca <= cur ? ' 마감됐던 ' + opts + ' 선택지가 다시 열립니다.' : ''), warn: false });
    });
    // 이미 신청이 있는 소속·참여자 유형·세부 프로그램을 지우면 집계가 갈라지므로 먼저 알린다
    ['affiliations', 'participantTypes'].forEach(function (key) {
      var keep = {}; (b[key] || []).forEach(function (x) { keep[x.id] = 1; });
      (a[key] || []).forEach(function (x) {
        var n = listCount(key, x.id);
        if (keep[x.id] || !n) return;
        out.push({ what: LISTS[key].noun + ' 삭제: ' + x.ko, effect: '접수 페이지 선택지에서 빠집니다. 이미 이 ' + LISTS[key].noun + '(으)로 신청한 ' + fmtN(n) + '명은 그대로 남고, 집계에서는 ‘' + AFF_OTHER + '’(으)로 잡힙니다.', warn: true });
      });
    });
    if ((a.benefits || []).length && !(b.benefits || []).length) {
      out.push({ what: '사전등록 혜택 문구: 모두 지움', effect: '접수 페이지 신청서 위의 ‘사전등록 혜택’ 상자가 사라집니다.', warn: true });
    }
    // 메일: 관리자 화면이 아니라 서버가 보내지만, 저장하는 순간부터 동작이 바뀌므로 먼저 알린다
    if (a.confirmMail !== b.confirmMail) {
      out.push(b.confirmMail
        ? { what: '신청 확인 메일: 꺼짐 → 켜짐', effect: '저장한 뒤 들어오는 신청부터 확인 메일을 보냅니다. 꺼져 있던 동안 들어온 신청에는 보내지 않습니다.', warn: false }
        : { what: '신청 확인 메일: 켜짐 → 꺼짐', effect: '저장한 뒤 들어오는 신청에는 확인 메일을 보내지 않습니다. 완료 화면 안내도 ‘행사 전에 자료를 보내 드릴게요’로 바뀝니다.', warn: true });
    }
    if ((a.reminderAt || '') !== (b.reminderAt || '')) {
      var rw = '리마인드 메일 예약: ' + (a.reminderAt ? fmtCloseAt(a.reminderAt) : '없음') + ' → ' + (b.reminderAt ? fmtCloseAt(b.reminderAt) : '없음');
      var pend = S.summary && S.summary.mail ? S.summary.mail.reminderPending : null, late = remindWarn(b.reminderAt);
      if (!b.reminderAt) out.push({ what: rw, effect: '예약이 없어져 리마인드 메일을 더 보내지 않습니다. 이미 보낸 메일은 그대로입니다.', warn: false });
      else out.push({ what: rw, effect: (late || fmtCloseAt(b.reminderAt) + '부터 매시간 작업에서 보냅니다.') + ' 아직 받지 않은 유효 신청자' + (pend != null ? ' ' + fmtN(pend) + '명' : '') + '에게 한 번씩 가고, 이미 받은 사람에게는 다시 보내지 않습니다.', warn: !!late });
    }
    var sa = a.sms || {}, sb = b.sms || {}, at = function (v) { return v ? fmtCloseAt(v) : '없음'; };
    if (sa.confirm !== sb.confirm) out.push({ what: '신청 확인 문자: ' + (sa.confirm ? '켜짐' : '꺼짐') + ' → ' + (sb.confirm ? '켜짐' : '꺼짐'),
      effect: sb.confirm ? '저장한 뒤 들어오는 신청부터 확인 문자를 보냅니다.' : '저장한 뒤 들어오는 신청에는 확인 문자를 보내지 않습니다.', warn: !sb.confirm });
    if ((sa.noticeAt || '') !== (sb.noticeAt || '')) out.push({ what: '행사 안내 문자 예약: ' + at(sa.noticeAt) + ' → ' + at(sb.noticeAt),
      effect: sb.noticeAt && Date.parse(sb.noticeAt) <= nowMs() ? '이미 지난 시각입니다. 저장하면 5분 안에 보내기 시작합니다.' : '그 시각부터 아직 받지 않은 유효 신청자에게 한 번씩 보냅니다.', warn: !!(sb.noticeAt && Date.parse(sb.noticeAt) <= nowMs()) });
    ['day1', 'day2'].forEach(function (k, i) {
      var x = (sa.surveyAt || {})[k] || '', y = (sb.surveyAt || {})[k] || '';
      if (x !== y) out.push({ what: (i + 1) + '일차 만족도 조사 발송: ' + at(x) + ' → ' + at(y), effect: '그 시각에 그날 참석 신청자에게 개인 링크를 보냅니다. 이미 보낸 사람에게는 다시 보내지 않습니다.', warn: !!(y && Date.parse(y) <= nowMs()) });
    });
    if ((sa.surveyCloseAt || '') !== (sb.surveyCloseAt || '')) out.push({ what: '만족도 조사 응답 마감: ' + at(sa.surveyCloseAt) + ' → ' + at(sb.surveyCloseAt), effect: '이 시각이 지나면 설문 화면에서 응답을 받지 않습니다.', warn: false });
    var keepProg = allProgIds(b);
    ['day1', 'day2'].forEach(function (dk) {
      progItems(a, dk).forEach(function (it) {
        var n = progCount(it.id);
        if (!it.id || keepProg[it.id] || !n) return;
        out.push({ what: '세부 프로그램 삭제: ' + DAY_SHORT[dk] + ' · ' + (it.ko || it.id), effect: '접수 페이지 프로그램 표와 선택지에서 빠집니다. 이미 고른 ' + fmtN(n) + '명의 선택은 남고, 집계에는 ‘삭제됨’으로 표시됩니다.', warn: true });
      });
    });
    return out;
  }

  function isDirty() { return !!(S.config && JSON.stringify(S.config) !== JSON.stringify(S.draft)); }
  function updateDirty() {
    var dirty = isDirty(), secs = changedSections();
    $('#savebar').classList.toggle('is-dirty', dirty);
    $('#saveState').textContent = dirty ? '저장하지 않은 변경: ' + (secs.length ? secs.join(' · ') : '설정') : '변경 사항 없음 · 저장된 설정과 같습니다';
    $('#btnSave').disabled = !dirty; $('#btnRevert').disabled = !dirty;
    $('#navDirty').hidden = !dirty;
    if (!$('#saveConfirm').hidden) hideConfirm(false); // 확인 중에 내용이 바뀌면 다시 확인받는다
  }

  function showConfirm(list) {
    $('#saveConfirmList').innerHTML = list.map(function (c) {
      return '<li class="' + (c.warn ? 'is-warn' : '') + '"><b>' + esc(c.what) + '</b><span>' + esc(c.effect) + '</span></li>';
    }).join('');
    $('#saveConfirm').hidden = false;
    $('#savebar').classList.add('is-confirming');
    $('#btnConfirmBack').focus(); // 안전한 쪽에 먼저 포커스
  }
  function hideConfirm(focusSave) {
    $('#saveConfirm').hidden = true;
    $('#savebar').classList.remove('is-confirming');
    if (focusSave) $('#btnSave').focus();
  }

  function doSave() {
    var btn = $('#btnSave'); busy(btn, true); busy($('#btnConfirmSave'), true);
    API.adminSaveConfig(clone(S.draft)).then(function (c) {
      S.config = normCfg(c); S.draft = clone(S.config); setRef(c);
      renderSettings(); // 새 항목 표시를 지우고 서버가 정한 id 와 '지금 저장된 값' 줄을 새 값으로 보여 준다
      hideConfirm(false); updateDirty();
      renderOpenPill(c.open, c.closeAt);
      // 집계를 새 설정 기준으로 다시 받아 둔다 — 항목별 신청 수(삭제 경고에 쓰임)가 저장 뒤에도 이어지게.
      // 받는 동안 고치기 시작했으면 다시 그리지 않는다(입력 중인 칸의 초점 유지)
      API.adminGetSummary().then(function (s) {
        S.summary = s;
        if (currentView() === 'settings' && !isDirty()) Object.keys(LISTS).forEach(function (k) { renderListEditor(k); });
      }).catch(function () { S.summary = null; });
      toast('설정을 저장했습니다. 접수 페이지에 반영됩니다.');
      loadSettingsLogs();
      btn.focus();
    }).catch(function (err) { toast(errMsg(err), true); }).then(function () { busy(btn, false); busy($('#btnConfirmSave'), false); });
  }

  function bindSettings() {
    var form = $('#settingsForm');
    form.addEventListener('input', onSettingsInput);
    form.addEventListener('change', function (e) { if (e.target.type === 'checkbox') onSettingsInput(e); });
    form.addEventListener('click', function (e) {
      var tab = e.target.closest('[data-prog-day]');
      if (tab) { S.progDay = tab.getAttribute('data-prog-day'); $all('[data-prog-day]').forEach(function (t) { var on = t === tab; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; }); renderProgram(); return; }
      var lb = e.target.closest('[data-list-act]');
      if (lb) { onListAction(lb); return; }
      if (e.target.closest('#btnRemindClear')) {
        S.draft.reminderAt = ''; $('#s-remind').value = ''; showRemindWarn(); updateDirty(); $('#s-remind').focus();
        return;
      }
      var b = e.target.closest('[data-prog-act]'); if (!b) return;
      var items = S.draft.program[S.progDay].items, i = +b.getAttribute('data-i'), act = b.getAttribute('data-prog-act'), focus;
      if (act === 'add') {
        // 새 항목 id: d1-/d2- + 무작위 4~6자 (두 날짜·저장된 설정과 겹치지 않게). 이름을 바꿔도 id 는 그대로
        var takenP = allProgIds(S.draft), savedP = allProgIds(S.config);
        Object.keys(savedP).forEach(function (k) { takenP[k] = 1; });
        items.push({ id: randId(S.progDay === 'day1' ? 'd1-' : 'd2-', takenP), time: '', ko: '', en: '', place: '진수당', placeEn: 'Jinsudang', highlight: false, speaker: '' });
        focus = '#pg-' + S.progDay + '-' + (items.length - 1) + '-time';
      }
      if (act === 'del') {
        var pgone = items.splice(i, 1)[0], pn = pgone.id ? progCount(pgone.id) : 0;
        focus = '[data-prog-act="del"][data-i="' + Math.min(i, items.length - 1) + '"]';
        toast((i + 1) + '번째 항목을 지웠습니다.' + (pn ? ' 이미 고른 ' + fmtN(pn) + '명은 집계에 ‘삭제됨’으로 남습니다.' : '') + ' 저장 전에는 되돌리기로 복구할 수 있습니다.');
      }
      if (act === 'up' && i > 0) { items.splice(i - 1, 0, items.splice(i, 1)[0]); focus = '[data-prog-act="up"][data-i="' + (i - 1) + '"]'; }
      if (act === 'down' && i < items.length - 1) { items.splice(i + 1, 0, items.splice(i, 1)[0]); focus = '[data-prog-act="down"][data-i="' + (i + 1) + '"]'; }
      renderProgram(focus); updateDirty();
    });
    form.addEventListener('keydown', function (e) {
      var tab = e.target.closest('[data-prog-day]');
      if (!tab || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      var other = $all('[data-prog-day]').filter(function (t) { return t !== tab; })[0];
      other.click(); other.focus();
    });
    $('#btnRevert').addEventListener('click', function () { S.draft = clone(S.config); hideConfirm(false); renderSettings(); updateDirty(); toast('저장된 설정으로 되돌렸습니다.'); });
    $('#btnConfirmBack').addEventListener('click', function () { hideConfirm(true); });
    $('#btnConfirmSave').addEventListener('click', doSave);
    $('#saveConfirm').addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); hideConfirm(true); } });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!isDirty()) return;
      var email = S.draft.contact.email, emailBad = email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
      $('#s-email-err').hidden = !emailBad; $('#s-email').setAttribute('aria-invalid', String(!!emailBad));
      if (emailBad) { $('#s-email').focus(); return; }
      // 목록(소속·참여자 유형·혜택 문구): 틀린 칸마다 오류 문구, 화면 위쪽 첫 칸으로 이동
      var firstBad = null;
      Object.keys(LISTS).forEach(function (k) { var el = checkListDraft(k); if (el && !firstBad) firstBad = el; });
      // 메일: 발송 시각은 날짜로 읽혀야 하고, 자료 링크는 https:// 만
      var remBad = !!S.draft.reminderAt && isNaN(Date.parse(S.draft.reminderAt)), urlBad = !urlOk(S.draft.materialsUrl);
      $('#s-remind-err').hidden = !remBad; $('#s-remind').setAttribute('aria-invalid', String(remBad));
      $('#s-materials-err').hidden = !urlBad; $('#s-materials').setAttribute('aria-invalid', String(urlBad));
      if (!firstBad && remBad) firstBad = $('#s-remind');
      if (!firstBad && urlBad) firstBad = $('#s-materials');
      if (firstBad) { firstBad.focus(); return; }
      var pub = publicChanges();
      if (pub.length) { showConfirm(pub); return; } // 공개 화면에 바로 드러나는 변경은 먼저 확인
      doSave();
    });
    window.addEventListener('beforeunload', function (e) { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });
  }

  /* =========================================================
     시작
     ========================================================= */
  function init() {
    bindTrend(); bindList(); bindDrawerShell(); bindSettings(); bindExport(); bindSms();
    $('#btnRefresh').addEventListener('click', function () {
      var b = this; busy(b, true);
      loadSummary().then(function (ok) { busy(b, false); if (ok) toast('접수 현황을 새로 불러왔습니다. ' + asOfText(S.summary.generatedAt)); });
    });
    $('#btnRetry').addEventListener('click', function () {
      var b = this; busy(b, true);
      loadSummary().then(function (ok) { busy(b, false); if (ok) { toast('접수 현황을 불러왔습니다.'); $('#h-dashboard').focus(); } });
    });
    $('#btnStats').addEventListener('click', function () { exportStats('stats', this); });
    API.adminWhoAmI().then(function (me) { S.me = me; $('#whoami').textContent = me.name + ' · ' + me.email; }).catch(function () { $('#whoami').textContent = '계정 확인 실패'; });
    // 설정은 접수 상태 표시와 소속 구분·프로그램 이름표에 쓴다. 늦게 오면 이미 그린 화면을 이름표로 다시 그린다
    API.adminGetConfig().then(function (c) {
      renderOpenPill(c.open, c.closeAt);
      setRef(c);
      var v = currentView();
      if (v === 'dashboard' && S.summary) renderSummary();
      if (v === 'list' && S.listAsOf) renderList();
      if (v === 'export' && (S.filter.aff || S.filter.ptype || S.filter.program)) renderExport();
    }).catch(function () {});
    function start(deep) {
      if (deep) history.replaceState(null, '', '#' + deep); // Apps Script: 최상위 주소(…/exec#/list?…)의 깊은 링크
      if (!location.hash) history.replaceState(null, '', '#/dashboard');
      route(false);
    }
    if (HOST) HOST.initialHash().then(start, function () { start(''); });
    else start('');
  }
  init();
})();
