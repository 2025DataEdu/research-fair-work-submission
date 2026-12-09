/* 문자 발송(솔라피) · 행사 안내 문자 · 만족도 조사 (2026-12-09) — docs/api.md '문자 · 만족도 조사'. 공용 정의는 gas/shared/Survey.gs.
   스크립트 속성 (api 프로젝트에만):
     SMS_PROVIDER = solapi · SOLAPI_API_KEY · SOLAPI_API_SECRET · SMS_SENDER(등록한 발신번호, 숫자만)
   넷 중 하나라도 비면 '미연동' — 신청 확인 문자는 로그만 남기고(예전 스텁과 같음), 자동 발송 작업은 아무것도 하지 않는다(보낸 것으로 표시하지 않음).
   smsJobs(5분마다 트리거): 행사 안내 문자 예약 · 날짜별 만족도 조사 첫 발송 · 관리자 재발송 요청('문자요청' 탭). 4분이 지나면 멈추고 다음 실행 때 이어서. */

var SOLAPI_BASE = 'https://api.solapi.com';
var SMS_BATCH = 200;                 // 솔라피 한 번 요청에 담는 문자 수
var SMS_JOB_LIMIT_MS = 4 * 60000;
var SMS_EVENT_END = '2026-12-23T18:00:00+09:00';   // 행사 안내 문자는 행사 끝 전까지만

function smsReady_() {
  return prop_('SMS_PROVIDER') === 'solapi' && !!prop_('SOLAPI_API_KEY') && !!prop_('SOLAPI_API_SECRET') && !!digits_(prop_('SMS_SENDER'));
}
function digits_(s) { return String(s || '').replace(/\D/g, ''); }

/** 솔라피 HMAC 인증 머리글 (docs.solapi.com 인증: HMAC-SHA256(date + salt, API 시크릿) → hex) */
function solapiAuth_() {
  var date = new Date().toISOString(), salt = Utilities.getUuid().replace(/-/g, '');
  var sig = Utilities.computeHmacSha256Signature(date + salt, prop_('SOLAPI_API_SECRET'), Utilities.Charset.UTF_8)
    .map(function (b) { var h = (b & 255).toString(16); return h.length === 1 ? '0' + h : h; }).join('');
  return 'HMAC-SHA256 apiKey=' + prop_('SOLAPI_API_KEY') + ', date=' + date + ', salt=' + salt + ', signature=' + sig;
}
function solapiFetch_(method, path, payload) {
  var res = UrlFetchApp.fetch(SOLAPI_BASE + path, {
    method: method, contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: solapiAuth_() }, payload: payload ? JSON.stringify(payload) : undefined
  });
  var code = res.getResponseCode(), body = jsonParse_(res.getContentText(), null);
  if (code < 200 || code >= 300) {
    throw new Error('솔라피 ' + code + ' ' + ((body && (body.errorMessage || body.errorCode)) || res.getContentText()).toString().slice(0, 100));
  }
  return body || {};
}
/** 여러 통 보내기. items: [{to, text, ref}] → [{ref, ok, error, type, transport}]
    transport = 요청 자체가 실패(네트워크·인증·솔라피 장애) — 그 문자는 '보낸 것'으로 표시하지 않아 다음 실행 때 다시 보낸다.
    번호별 실패(failedMessageList)는 transport=false 로 기록하고 자동으로 다시 보내지 않는다. */
function solapiSendMany_(items) {
  var from = digits_(prop_('SMS_SENDER')), out = [];
  for (var i = 0; i < items.length; i += SMS_BATCH) {
    var chunk = items.slice(i, i + SMS_BATCH);
    var msgs = chunk.map(function (x) { return { to: digits_(x.to), from: from, text: x.text, type: smsType_(x.text) }; });
    try {
      var body = solapiFetch_('post', '/messages/v4/send-many/detail', { messages: msgs });
      var failed = {};
      (body.failedMessageList || []).forEach(function (f) { failed[digits_(f.to)] = String(f.statusMessage || f.statusCode || '실패'); });
      chunk.forEach(function (x, j) {
        var e = failed[msgs[j].to];
        out.push({ ref: x.ref, ok: !e, error: e || '', type: msgs[j].type, transport: false });
      });
    } catch (err) {
      chunk.forEach(function (x, j) { out.push({ ref: x.ref, ok: false, error: String(err.message || err).slice(0, 100), type: msgs[j].type, transport: true }); });
    }
  }
  return out;
}

/** 문자 한 통 (신청 확인·수정 링크). 미연동이면 로그만 남기고 true(예전 스텁과 같음). 실패해도 예외를 던지지 않는다. */
function sendSms_(phone, text, kind, receiptNo) {
  if (!smsReady_()) {
    Logger.log('[문자 미연동] ' + maskPhone_(phone) + ' ← ' + text);
    return true;
  }
  var r = solapiSendMany_([{ to: phone, text: text, ref: receiptNo || '' }])[0];
  try {
    appendSmsLog_(rfwSpreadsheet_(), [{ at: kstIso_(), kind: kind || 'confirm', receiptNo: receiptNo || '', result: r.ok ? 'OK' : 'ERR ' + r.error, type: r.type }]);
  } catch (e) { console.warn('문자 기록 실패: ' + e); }
  if (!r.ok) console.error('문자 발송 실패(' + maskPhone_(phone) + '): ' + r.error);
  return r.ok;
}

/* ================= 자동 발송 작업 ================= */
function smsJobs() { return runSmsJobs_(Date.now()); }

/** {ready, notice:{sent, failed}, survey:{day1:{made, sent}, day2:{…}}, resend:[…], stopped} */
function runSmsJobs_(nowMs) {
  nowMs = nowMs == null ? Date.now() : nowMs;
  var out = { ready: smsReady_(), notice: { sent: 0, failed: 0 }, survey: {}, resend: [], stopped: '' };
  var ss = rfwSpreadsheet_(), cfg = readConfig_(ss), sms = cfg.sms, started = Date.now(), lastError = '';
  if (!out.ready) { writeSmsStatus_(ss, nowMs, '', false); return out; }
  var timeUp = function () { return Date.now() - started > SMS_JOB_LIMIT_MS; };
  try {
    // 1) 행사 안내 문자: 예약 시각 ≤ 지금 < 행사 끝, 유효 신청 중 참석일이 있고 아직 안 보낸 사람
    var noticeAt = Date.parse(sms.noticeAt || '');
    if (!isNaN(noticeAt) && nowMs >= noticeAt && nowMs < Date.parse(SMS_EVENT_END)) {
      var sentNo = {};
      readSmsLog_(ss).forEach(function (l) { if (l.kind === 'notice') sentNo[l.receiptNo] = true; });   // OK·번호별 실패 모두 끝난 것으로(요청 실패는 기록하지 않음)
      var todo = activeRegs_(readRegs_(ss)).filter(function (r) { return r.day && r.phone && !sentNo[r.receiptNo]; });
      var items = todo.map(function (r) {
        var dayText = API_DAY_TEXT[r.lang === 'en' ? 'en' : 'ko'][r.day] || r.day;
        var names = (r.programs || []).length ? mailProgramNames_(cfg, r.programs, r.lang === 'en' ? 'en' : 'ko') : [];
        return { to: r.phone, ref: r.receiptNo, text: noticeSmsText_(r, dayText, names, editLink_(r), (cfg.contact || {}).phone || '') };
      });
      var res = items.length ? solapiSendMany_(items) : [];
      appendSmsLog_(ss, res.filter(function (x) { return !x.transport; })
        .map(function (x) { return { at: kstIso_(), kind: 'notice', receiptNo: x.ref, result: x.ok ? 'OK' : 'ERR ' + x.error, type: x.type }; }));
      res.forEach(function (x) { if (x.ok) out.notice.sent++; else { out.notice.failed++; lastError = x.error; } });
    }
    // 2) 만족도 조사 첫 발송: 발송 시각 ≤ 지금 < 마감. 대상이 없으면 만들고, 안 보낸 대상에게 보낸다
    var close = Date.parse(sms.surveyCloseAt || '');
    ['day1', 'day2'].forEach(function (day) {
      if (timeUp()) { out.stopped = 'time'; return; }
      var at = Date.parse((sms.surveyAt || {})[day] || '');
      if (isNaN(at) || nowMs < at || (!isNaN(close) && nowMs > close)) return;
      out.survey[day] = { made: 0, sent: 0, failed: 0 };
      var made = withLock_(function () { return makeSurveyTargets_(ss, day); }, 30000);
      out.survey[day].made = made;
      var targets = readSurveyTargets_(ss).filter(function (t) { return t.day === day && !t.sentAt; });
      var r = sendSurveyTo_(ss, targets, 'survey', 5);
      out.survey[day].sent = r.sent; out.survey[day].failed = r.failed; if (r.error) lastError = r.error;
    });
    // 3) 관리자 재발송 요청 (대기 → 완료 n건)
    readSmsRequests_(ss).forEach(function (q) {
      if (q.status !== '대기' || timeUp()) return;
      var targets = readSurveyTargets_(ss).filter(function (t) { return t.day === q.day && t.sentAt && !t.done; });
      var r = sendSurveyTo_(ss, targets, 'surveyResend', 6);
      if (r.error) lastError = r.error;
      if (r.transport) return;   // 솔라피 요청 실패 — 요청은 '대기'로 두고 다음 실행 때 다시
      smsSheet_(ss, SMS_REQUEST_SHEET, SMS_REQUEST_HEADERS).getRange(q._row, 5, 1, 3)
        .setValues([['완료' + (r.failed ? ' (실패 ' + r.failed + '건)' : ''), kstIso_(), String(r.sent)]]);
      out.resend.push({ day: q.day, sent: r.sent, failed: r.failed });
    });
  } catch (err) {
    lastError = String(err.message || err).slice(0, 120);
    console.error('smsJobs: ' + lastError);
  }
  writeSmsStatus_(ss, nowMs, lastError, true);
  return out;
}

/** 그날 대상 줄을 만든다(잠금 안에서). 이미 있는 사람은 건너뛴다. 만든 수 */
function makeSurveyTargets_(ss, day) {
  var have = {}, used = {};
  readSurveyTargets_(ss).forEach(function (t) { used[t.code] = true; if (t.day === day) have[t.receiptNo] = true; });
  var list = activeRegs_(readRegs_(ss)).filter(function (r) { return surveyDayHas_(r.day, day) && r.phone && !have[r.receiptNo]; })
    .map(function (r) { return { code: newSurveyCode_(used), receiptNo: r.receiptNo, day: day, lang: r.lang === 'en' ? 'en' : 'ko' }; });
  appendSurveyTargets_(ss, list);
  return list.length;
}
/** 대상에게 만족도 문자. col 5 = 첫 발송, 6 = 재발송 칸에 보낸 시각(실패면 'ERR …') */
function sendSurveyTo_(ss, targets, kind, col) {
  var byNo = {}, out = { sent: 0, failed: 0, error: '' };
  readRegs_(ss).forEach(function (r) { byNo[r.receiptNo] = r; });
  var items = targets.filter(function (t) { var r = byNo[t.receiptNo]; return r && r.status === 'active' && r.phone; })
    .map(function (t) { return { to: byNo[t.receiptNo].phone, text: surveySmsText_(t.code, t.lang), ref: t }; });
  if (!items.length) return out;
  var res = solapiSendMany_(items), now = kstIso_();
  res.forEach(function (x) {
    if (!x.transport) setSurveyTargetCell_(ss, x.ref._row, col, x.ok ? now : 'ERR ' + x.error.slice(0, 60));
    if (x.ok) out.sent++; else { out.failed++; out.error = x.error; }
  });
  if (res.some(function (x) { return x.transport; })) out.transport = true;
  appendSmsLog_(ss, res.filter(function (x) { return !x.transport; }).map(function (x) { return { at: now, kind: kind, receiptNo: x.ref.receiptNo, result: x.ok ? 'OK' : 'ERR ' + x.error, type: x.type }; }));
  return out;
}
/** '설정' 탭 _smsStatus = {ready, balance, lastRunAt, lastError}. 잔액은 솔라피에 물어본다(실패하면 null). */
function writeSmsStatus_(ss, nowMs, lastError, ready) {
  var balance = null;
  if (ready) {
    try { var b = solapiFetch_('get', '/cash/v1/balance'); balance = b.balance == null ? null : Number(b.balance); } catch (e) { /* 잔액 못 읽어도 계속 */ }
  }
  try { writeConfigKey_(ss, '_smsStatus', { ready: !!ready, balance: balance, lastRunAt: kstIso_(nowMs), lastError: lastError || '' }); } catch (e) { /* 무시 */ }
}

/* ================= 만족도 조사 API (Worker → doPost) ================= */
function surveyFind_(ss, code) {
  code = String(code || '').trim();
  if (!/^[A-Za-z0-9]{4,12}$/.test(code)) return null;
  var list = readSurveyTargets_(ss);
  for (var i = 0; i < list.length; i++) if (list[i].code === code) return list[i];
  return null;
}
/** {c} → 설문 화면 자료 {day, lang, title, questions, programs, scale, closeAt, done, closed} */
function apiSurvey_(p) {
  var ss = rfwSpreadsheet_(), t = surveyFind_(ss, p.c);
  if (!t) throw apiFail_('INVALID_TOKEN');
  var cfg = readConfig_(ss), def = SURVEY_DEF[t.day], lang = t.lang === 'en' ? 'en' : 'ko', close = Date.parse(cfg.sms.surveyCloseAt || '');
  var pick = function (o) { return o[lang]; };
  return {
    day: t.day, lang: lang, title: def.title[lang], closeAt: cfg.sms.surveyCloseAt || '',
    done: t.done, closed: !isNaN(close) && Date.now() > close,
    questions: { q1: pick(SURVEY_QUESTIONS.q1), q2: pick(SURVEY_QUESTIONS.q2), q3: pick(SURVEY_QUESTIONS.q3), q4: pick(SURVEY_QUESTIONS.q4) },
    programs: def.programs.map(function (x) { return { id: x.id, label: x[lang] }; }),
    scale: { sat: SURVEY_SCALE.sat[lang], again: SURVEY_SCALE.again[lang], na: SURVEY_SCALE.na[lang] }
  };
}
/** {c, a:{q1, q2:{id:1~5|0}, q3, q4}} → {done:true}. 한 코드에 한 번. 답변은 코드 없이 만족도응답 탭에 붙인다. */
function apiSurveySubmit_(p) {
  var ss = rfwSpreadsheet_(), a = p.a || {}, fields = {};
  var t0 = surveyFind_(ss, p.c);
  if (!t0) throw apiFail_('INVALID_TOKEN');
  var def = SURVEY_DEF[t0.day], cfg = readConfig_(ss), close = Date.parse(cfg.sms.surveyCloseAt || '');
  if (!isNaN(close) && Date.now() > close) throw apiFail_('CLOSED');
  var score = function (v) { return v === 1 || v === 2 || v === 3 || v === 4 || v === 5; };
  if (!score(a.q1)) fields.q1 = true;
  if (!score(a.q3)) fields.q3 = true;
  var q2 = {}, src = a.q2 && typeof a.q2 === 'object' ? a.q2 : {};
  def.programs.forEach(function (x) { var v = src[x.id]; if (v === 0 || score(v)) q2[x.id] = v; else fields.q2 = true; });
  if (Object.keys(src).some(function (k) { return !def.programs.some(function (x) { return x.id === k; }); })) fields.q2 = true;
  var q4 = a.q4 == null ? '' : String(a.q4).trim();
  if (q4.length > SURVEY_COMMENT_MAX) fields.q4 = true;
  if (Object.keys(fields).length) throw apiFail_('VALIDATION', { fields: fields });
  return withLock_(function () {
    var t = surveyFind_(ss, p.c);          // 잠금 안에서 다시(같은 링크 두 번 제출 방지)
    if (t.done) throw apiFail_('DONE');
    smsSheet_(ss, SURVEY_ANSWER_SHEET, SURVEY_ANSWER_HEADERS)
      .appendRow([t.day, t.lang, String(a.q1), JSON.stringify(q2), String(a.q3), safeCell_(q4)]);
    setSurveyTargetCell_(ss, t._row, 7, 'Y');
    return { done: true };
  });
}

/* ================= 운영 (편집기에서 실행) ================= */
/** 시험 문자: 스크립트 속성 TEST_SMS_TO(받을 번호)로 한 통. 연동 설정이 맞는지 확인용 */
function testSms() {
  var to = digits_(prop_('TEST_SMS_TO'));
  if (!/^01[016789]\d{7,8}$/.test(to)) throw new Error('스크립트 속성 TEST_SMS_TO 에 받을 휴대전화번호를 넣고 다시 실행해 주시기 바랍니다.');
  if (!smsReady_()) throw new Error('문자 연동 설정이 비어 있습니다. SMS_PROVIDER(solapi)·SOLAPI_API_KEY·SOLAPI_API_SECRET·SMS_SENDER 를 확인해 주시기 바랍니다.');
  var text = '[2026 JBNU 리서치페어 위크] 문자 발송 시험이에요. 따로 할 일은 없어요.';
  var ok = sendSms_(to, text, 'test', '');
  Logger.log('시험 문자 → ' + maskPhone_(to) + ': ' + (ok ? '보냄' : '실패 (문자발송 탭의 결과 칸을 확인해 주시기 바랍니다)'));
  try { Logger.log('솔라피 잔액: ' + JSON.stringify(solapiFetch_('get', '/cash/v1/balance'))); } catch (e) { Logger.log('잔액 확인 실패: ' + e.message); }
}
