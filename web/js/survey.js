/* 만족도 조사 화면 (2026-12-09) — 문자로 받은 개인 링크 /s/코드.
   서버(Worker → Apps Script): {action:'survey', c} → 문항, {action:'surveySubmit', c, a} → 저장(한 링크에 한 번).
   이름·연락처는 묻지 않는다. 응답 여부와 답변은 서버가 따로 저장한다(익명).
   API 주소가 없으면(로컬 미리보기) 모의 자료 — ?mock=done | closed | bad | en | day2 */
(function () {
  'use strict';
  var API = String(window.RFW_API_BASE || '').trim();
  var TIMEOUT = 15000;
  var app = document.getElementById('app');
  var code = (location.pathname.match(/\/s\/([A-Za-z0-9]{4,12})\/?$/) || [])[1] || new URLSearchParams(location.search).get('c') || '';
  var mock = new URLSearchParams(location.search).get('mock') || '';
  var T = {
    ko: {
      eyebrow: '2026 JBNU 리서치페어 위크', lead: '참석해 주셔서 감사합니다. 응답에는 1분 정도 걸립니다. 이름이나 연락처는 묻지 않습니다.',
      required: '(필수)', optional: '(선택)', submit: '제출하기', sending: '제출하는 중…',
      need: '답을 선택해 주시기 바랍니다.', needProg: '프로그램마다 점수나 ‘참석 안 함’을 선택해 주시기 바랍니다.', tooLong: '500자까지 입력할 수 있습니다.',
      fix: '빠진 답이 있습니다. 표시된 문항을 확인해 주시기 바랍니다.', network: '제출하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 눌러 주시기 바랍니다.',
      doneTitle: '응답해 주셔서 감사합니다', doneBody: '소중한 의견은 다음 행사를 준비하는 데 쓰겠습니다.',
      alreadyTitle: '이미 응답하셨습니다', alreadyBody: '이 링크로는 한 번만 응답할 수 있습니다. 참여해 주셔서 감사합니다.',
      closedTitle: '응답이 마감되었습니다', closedBody: '만족도 조사 응답 기간이 끝났습니다. 관심 가져 주셔서 감사합니다.',
      badTitle: '설문을 찾을 수 없습니다', badBody: '문자로 받으신 링크 주소를 다시 확인해 주시기 바랍니다.',
      errTitle: '설문을 불러오지 못했습니다', errBody: '잠시 후 다시 열어 주시기 바랍니다.',
      count: '{n} / 500자', note: '응답은 익명으로 저장됩니다.', contact: '문의: 운영사무국 02-516-2130'
    },
    en: {
      eyebrow: '2026 JBNU Research Fair Week', lead: 'Thank you for joining us. It takes about a minute. We do not ask for your name or contact details.',
      required: '(Required)', optional: '(Optional)', submit: 'Submit', sending: 'Sending…',
      need: 'Please choose an answer.', needProg: 'Please choose a score or “Did not attend” for each program.', tooLong: 'Up to 500 characters.',
      fix: 'Some answers are missing. Please check the highlighted questions.', network: 'Could not send. Please check your connection and try again.',
      doneTitle: 'Thank you for your feedback', doneBody: 'We will use your comments to prepare our next event.',
      alreadyTitle: 'You have already responded', alreadyBody: 'Each link can be used once. Thank you for taking part.',
      closedTitle: 'The survey is closed', closedBody: 'The response period has ended. Thank you for your interest.',
      badTitle: 'Survey not found', badBody: 'Please check the link you received by text message.',
      errTitle: 'Could not load the survey', errBody: 'Please try again in a moment.',
      count: '{n} / 500', note: 'Your answers are saved anonymously.', contact: 'Contact: Secretariat +82-2-516-2130'
    }
  };
  var lang = 'ko', S = null;
  function t(k, n) { return (T[lang][k] || T.ko[k] || '').replace('{n}', n == null ? '' : n); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ---------- 서버 ---------- */
  function call(body) {
    if (!API) return mockCall(body);
    return new Promise(function (resolve) {
      var done = false, ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctrl) ctrl.abort(); finish({ ok: false, code: 'SERVER' }); }, TIMEOUT);
      function finish(v) { if (done) return; done = true; clearTimeout(timer); resolve(v); }
      fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) { return r.json(); }).then(function (r) { finish(r && typeof r.ok === 'boolean' ? r : { ok: false, code: 'SERVER' }); })
        .catch(function () { finish({ ok: false, code: 'SERVER' }); });
    });
  }
  function mockCall(body) {
    var en = mock === 'en', day2 = mock === 'day2';
    var def = {
      day: day2 ? 'day2' : 'day1', lang: en ? 'en' : 'ko', done: mock === 'done', closed: mock === 'closed', closeAt: '2026-12-26T23:59:00+09:00',
      title: en ? 'Day 1 Survey (Dec 22 · Talk Concert · BK21 BRIDGE FORUM)' : day2 ? '2일차 만족도 조사 (12.23 R&I 컨퍼런스 · 대학원혁신 성과공유회)' : '1일차 만족도 조사 (12.22 토크콘서트 · BK21 브릿지 포럼)',
      questions: en ? { q1: 'Overall, how satisfied were you with today\'s event?', q2: 'Please rate each program you attended.', q3: 'Would you attend a similar event in the future?', q4: 'Please share what you liked or what could be improved.' }
        : { q1: '오늘 행사에 전반적으로 얼마나 만족하셨습니까?', q2: '참석하신 프로그램별 만족도를 선택해 주시기 바랍니다.', q3: '다음에도 이런 행사가 열리면 참여하시겠습니까?', q4: '좋았던 점이나 아쉬웠던 점을 한마디 남겨 주시기 바랍니다.' },
      programs: day2 ? [{ id: 'd2-2', label: 'R&I 컨퍼런스' }, { id: 'd2-1', label: '대학원혁신 성과공유회' }, { id: 'lobby', label: '로비 프로그램(전시·이벤트존·포토존)' }]
        : en ? [{ id: 'd1-1', label: 'Talk Concert' }, { id: 'd1-2', label: 'BK21 BRIDGE FORUM' }] : [{ id: 'd1-1', label: '토크콘서트' }, { id: 'd1-2', label: 'BK21 브릿지 포럼' }],
      scale: en ? { sat: ['Very dissatisfied', 'Dissatisfied', 'Neutral', 'Satisfied', 'Very satisfied'], again: ['Definitely not', 'Probably not', 'Not sure', 'Probably yes', 'Definitely yes'], na: 'Did not attend' }
        : { sat: ['매우 불만족', '불만족', '보통', '만족', '매우 만족'], again: ['전혀 아니다', '아니다', '보통이다', '그렇다', '매우 그렇다'], na: '참석 안 함' }
    };
    return new Promise(function (res) {
      setTimeout(function () {
        if (mock === 'bad') return res({ ok: false, code: 'INVALID_TOKEN' });
        if (body.action === 'survey') return res({ ok: true, data: def });
        res({ ok: true, data: { done: true } });
      }, 300);
    });
  }

  /* ---------- 화면 ---------- */
  function state(icon, title, body) {
    app.innerHTML = '<div class="sv-state"><div class="sv-state__icon" aria-hidden="true">' + icon + '</div><h1 tabindex="-1">' + esc(title) + '</h1><p>' + esc(body) + '</p></div>' +
      '<p class="sv-foot">' + esc(t('contact')) + '</p>';
    var h = app.querySelector('h1'); if (h) h.focus();
  }
  function scale(name, labels, withNa) {
    var picks = [1, 2, 3, 4, 5].map(function (v, i) {
      return '<label class="sv-pick"><input type="radio" name="' + name + '" value="' + v + '" aria-label="' + v + ' — ' + esc(labels[i]) + '"><span aria-hidden="true">' + v + '</span></label>';
    }).join('') + (withNa ? '<label class="sv-pick sv-pick--na"><input type="radio" name="' + name + '" value="0"><span>' + esc(S.scale.na) + '</span></label>' : '');
    return '<div class="sv-scale' + (withNa ? ' sv-scale--na' : '') + '">' + picks + '</div>' +
      '<div class="sv-ends' + (withNa ? ' sv-ends--na' : '') + '" aria-hidden="true"><span>1 ' + esc(labels[0]) + '</span><span>5 ' + esc(labels[4]) + '</span></div>';
  }
  function q(no, id, legend, body, opt) {
    return '<fieldset class="sv-q" id="' + id + '" aria-describedby="' + id + '-err"><legend><span class="sv-q__no" aria-hidden="true">' + no + '</span><span>' + esc(legend) +
      ' <span class="' + (opt ? 'sv-opt' : 'sv-req') + '">' + esc(t(opt ? 'optional' : 'required')) + '</span></span></legend>' + body +
      '<p class="sv-err" id="' + id + '-err" hidden></p></fieldset>';
  }
  function render() {
    lang = S.lang === 'en' ? 'en' : 'ko';
    document.documentElement.lang = lang;
    document.title = (lang === 'en' ? 'Survey' : '만족도 조사') + ' · ' + t('eyebrow');
    if (S.done) return state('✓', t('alreadyTitle'), t('alreadyBody'));
    if (S.closed) return state('!', t('closedTitle'), t('closedBody'));
    var progs = S.programs.map(function (p) {
      return '<div class="sv-prog" role="group" aria-labelledby="pn-' + p.id + '"><p class="sv-prog__name" id="pn-' + p.id + '">' + esc(p.label) + '</p>' + scale('q2-' + p.id, S.scale.sat, true) + '</div>';
    }).join('');
    app.innerHTML =
      '<p class="sv-eyebrow">' + esc(t('eyebrow')) + '</p><h1 class="sv-title" tabindex="-1">' + esc(S.title) + '</h1><p class="sv-lead">' + esc(t('lead')) + '</p>' +
      '<form id="svForm" novalidate><p class="sv-alert" id="svAlert" role="alert" hidden></p>' +
      q(1, 'q1', S.questions.q1, scale('q1', S.scale.sat, false)) +
      q(2, 'q2', S.questions.q2, progs) +
      q(3, 'q3', S.questions.q3, scale('q3', S.scale.again, false)) +
      q(4, 'q4', S.questions.q4, '<textarea class="sv-text" id="q4text" name="q4" maxlength="500" aria-describedby="q4-count"></textarea><p class="sv-count" id="q4-count">' + esc(t('count', 0)) + '</p>', true) +
      '<button type="submit" class="sv-submit" id="svSubmit">' + esc(t('submit')) + '</button><p class="sv-note">' + esc(t('note')) + '</p></form>' +
      '<p class="sv-foot">' + esc(t('contact')) + '</p>';
    var form = document.getElementById('svForm');
    form.addEventListener('change', function (e) { var fs = e.target.closest('.sv-q'); if (fs) setErr(fs.id, ''); });
    var ta = document.getElementById('q4text');
    ta.addEventListener('input', function () { document.getElementById('q4-count').textContent = t('count', ta.value.length); });
    form.addEventListener('submit', onSubmit);
  }
  function setErr(id, msg) {
    var fs = document.getElementById(id), p = document.getElementById(id + '-err');
    if (!fs || !p) return;
    fs.classList.toggle('is-invalid', !!msg);
    p.hidden = !msg; p.textContent = msg ? '⚠ ' + msg : '';
  }
  function val(name) { var el = document.querySelector('input[name="' + name + '"]:checked'); return el ? Number(el.value) : null; }
  function onSubmit(e) {
    e.preventDefault();
    var a = { q1: val('q1'), q2: {}, q3: val('q3'), q4: document.getElementById('q4text').value.trim() };
    var bad = [], alert = document.getElementById('svAlert');
    if (a.q1 == null) { setErr('q1', t('need')); bad.push('q1'); }
    var missing = S.programs.some(function (p) { var v = val('q2-' + p.id); if (v == null) return true; a.q2[p.id] = v; return false; });
    if (missing) { setErr('q2', t('needProg')); bad.push('q2'); }
    if (a.q3 == null) { setErr('q3', t('need')); bad.push('q3'); }
    if (a.q4.length > 500) { setErr('q4', t('tooLong')); bad.push('q4'); }
    if (bad.length) {
      alert.hidden = false; alert.textContent = t('fix');
      var first = document.getElementById(bad[0]).querySelector('input, textarea'); if (first) first.focus();
      return;
    }
    alert.hidden = true;
    var btn = document.getElementById('svSubmit'); btn.disabled = true; btn.textContent = t('sending');
    call({ action: 'surveySubmit', c: code, a: a }).then(function (r) {
      if (r.ok) return state('✓', t('doneTitle'), t('doneBody'));
      if (r.code === 'DONE') return state('✓', t('alreadyTitle'), t('alreadyBody'));
      if (r.code === 'CLOSED') return state('!', t('closedTitle'), t('closedBody'));
      if (r.code === 'INVALID_TOKEN') return state('?', t('badTitle'), t('badBody'));
      if (r.code === 'VALIDATION' && r.fields) Object.keys(r.fields).forEach(function (k) { setErr(k, k === 'q2' ? t('needProg') : k === 'q4' ? t('tooLong') : t('need')); });
      alert.hidden = false; alert.textContent = r.code === 'VALIDATION' ? t('fix') : t('network');
      btn.disabled = false; btn.textContent = t('submit');
    });
  }

  if (!code && !mock) { state('?', T.ko.badTitle, T.ko.badBody); return; }
  call({ action: 'survey', c: code || 'MOCK00' }).then(function (r) {
    if (r.ok) { S = r.data; render(); var h = app.querySelector('h1'); if (h) h.focus(); return; }
    if (r.code === 'INVALID_TOKEN') return state('?', t('badTitle'), t('badBody'));
    state('!', t('errTitle'), t('errBody'));
  });
})();
