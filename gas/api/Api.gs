/* 참가자 API — Apps Script 웹앱 (나로 실행, 액세스: 모든 사용자).
   Cloudflare Worker 만 호출한다. 본문: {action, k, ...payload} (docs/api.md).
   k 가 스크립트 속성 GAS_KEY 와 다르면 FORBIDDEN. 응답은 {ok:true,data} / {ok:false,code,message?,fields?}. */

var API_CONFIG_CACHE_KEY = 'cfg:public:v4';   // 설정 모양이 바뀌면 올린다(v2: 소속 구분·프로그램 id, v3: 소속·참여자 유형·혜택·확인 메일, v4: 혜택 아이콘)
var API_CONFIG_CACHE_SEC = 30;      // 설정 응답 캐시. 관리자 설정 변경은 최대 30초 뒤 참가자 화면에 반영된다.
var API_PHONE_LIMIT = 5;            // 같은 번호로 10분에 신청·재발송 5회까지
var API_PHONE_WINDOW_SEC = 600;
var API_RESEND_GAP_SEC = 60;        // 같은 번호로 수정 링크 문자는 1분에 1번
var API_VISIT_FLUSH_MS = 60000;     // 방문수 캐시 → 시트 반영 간격

var API_MESSAGES = {
  FORBIDDEN: '허용되지 않은 요청이에요.',
  BAD_REQUEST: '요청 형식을 확인해 주세요.',
  VALIDATION: '입력한 내용을 확인해 주세요.',
  DUPLICATE: '이 휴대전화번호로 이미 신청했어요.',
  DAY_FULL: '선택한 참석일의 자리가 모두 찼어요.',
  CLOSED: '사전 접수가 마감됐어요.',
  RATE_LIMITED: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.',
  INVALID_TOKEN: '신청 정보를 찾지 못했어요. 문자로 받은 링크를 다시 확인해 주세요.'
};

/* ================= 진입점 ================= */
function doPost(e) {
  var res;
  try {
    var body = jsonParse_(e && e.postData ? e.postData.contents : '', null);
    var key = prop_('GAS_KEY');
    if (!body || typeof body !== 'object' || !key || !safeEqual_(body.k, key)) {
      res = { ok: false, code: 'FORBIDDEN', message: API_MESSAGES.FORBIDDEN };
    } else {
      res = { ok: true, data: apiRoute_(String(body.action || ''), body) };
    }
  } catch (err) {
    res = errorEnvelope_(err);
    if (res.code !== 'SERVER' && !res.message && API_MESSAGES[res.code]) res.message = API_MESSAGES[res.code];
  }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

/** 주소를 직접 열었을 때 — 아무 정보도 주지 않는다. */
function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: false, code: 'FORBIDDEN', message: API_MESSAGES.FORBIDDEN }))
    .setMimeType(ContentService.MimeType.JSON);
}

function apiRoute_(action, p) {
  switch (action) {
    case 'config': return apiConfig_(p);
    case 'submit': return apiSubmit_(p);
    case 'lookup': return apiLookup_(p);
    case 'update': return apiUpdate_(p);
    case 'cancel': return apiCancel_(p);
    case 'resend': return apiResend_(p);
    default: throw rfwError_('BAD_REQUEST', API_MESSAGES.BAD_REQUEST);
  }
}
function apiFail_(code, extra) { return rfwError_(code, API_MESSAGES[code], extra); }

/* ================= config ================= */
function apiConfig_(p) {
  if (p.src) {
    try { visitHit_(normSrc_(p.src)); } catch (err) { console.warn('방문 집계 실패: ' + err); } // 집계 실패로 화면을 막지 않는다
  }
  var cache = CacheService.getScriptCache();
  var hit = cache.get(API_CONFIG_CACHE_KEY);
  if (hit) return JSON.parse(hit);
  var ss = rfwSpreadsheet_();
  var cfg = publicConfig_(withRemaining_(readConfig_(ss), readRegs_(ss), false));   // 관리자 전용 항목은 뺀다
  cache.put(API_CONFIG_CACHE_KEY, JSON.stringify(cfg), API_CONFIG_CACHE_SEC);
  return cfg;
}
function dropConfigCache_() { try { CacheService.getScriptCache().remove(API_CONFIG_CACHE_KEY); } catch (e) { /* 무시 */ } }

/* 방문수 집계.
   방문마다 시트를 고치면 시트 쓰기(수백 ms)가 신청 저장과 같은 잠금을 두고 다투게 된다.
   그래서 캐시에 날짜·유입경로별로 모아 두고(잠금은 캐시 읽기·쓰기 동안만, 수 ms) 시트에는 몰아서 더한다.
   반영 시점(모두 같은 스크립트 잠금 안):
   - 방문이 들어왔을 때 마지막 반영이 1분(API_VISIT_FLUSH_MS)보다 오래됐으면 바로 → 방문이 이어지는 동안 지연은 1분 안
   - 신청 저장 때 신청수와 같은 시트 쓰기로 → 신청이 그 신청을 만든 방문보다 먼저 잡히지 않는다
   - 매시간 트리거(flushVisits) → 마지막 방문 뒤 조용해진 경우의 꼬리
   반영할 때마다 방문집계 탭 G1 에 시각을 남긴다(관리자 화면 '마지막 반영').
   잠금을 1초 안에 못 잡거나 캐시가 비워지면 그 몇 건은 빠질 수 있다 — 방문수는 참고용 근사치다.
   신청수는 신청 저장 때 잠금 안에서 바로 시트에 더하므로 정확하다. */
function visitHit_(src) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    var cache = CacheService.getScriptCache();
    var pending = jsonParse_(cache.get('visit:pending'), {}) || {};
    var key = kstDate_() + '|' + src;
    pending[key] = (pending[key] || 0) + 1;
    var last = Number(cache.get('visit:flushedAt') || 0);
    if (Date.now() - last > API_VISIT_FLUSH_MS) {
      addVisitCounts_(rfwSpreadsheet_(), visitDeltas_(pending), kstIso_());
      pending = {};
      cache.put('visit:flushedAt', String(Date.now()), 21600);
    }
    cache.put('visit:pending', JSON.stringify(pending), 21600);
  } finally {
    lock.releaseLock();
  }
}
function visitDeltas_(pending) {
  return Object.keys(pending).map(function (k) {
    var parts = k.split('|');
    return { date: parts[0], src: parts[1], visits: pending[k], apps: 0 };
  });
}
/** 잠금 안에서: 모아 둔 방문(아직 비우지 않음). 캐시 오류는 [] — 신청 저장을 막지 않는다. */
function pendingVisits_() {
  try { return visitDeltas_(jsonParse_(CacheService.getScriptCache().get('visit:pending'), {}) || {}); }
  catch (err) { console.warn('방문 캐시 읽기 실패: ' + err); return []; }
}
/** 잠금 안에서: 시트에 반영한 뒤 캐시를 비운다. */
function clearPendingVisits_() {
  try {
    var cache = CacheService.getScriptCache();
    cache.put('visit:pending', '{}', 21600);
    cache.put('visit:flushedAt', String(Date.now()), 21600);
  } catch (err) { console.warn('방문 캐시 비우기 실패: ' + err); }
}
/** 모아 둔 방문수를 지금 시트에 반영 (편집기에서 수동 실행 또는 매시간 트리거). 모아 둔 것이 없어도 반영 시각은 남긴다. */
function flushVisits() {
  withLock_(function () {
    var cache = CacheService.getScriptCache();
    addVisitCounts_(rfwSpreadsheet_(), visitDeltas_(jsonParse_(cache.get('visit:pending'), {}) || {}), kstIso_());
    cache.put('visit:pending', '{}', 21600);
    cache.put('visit:flushedAt', String(Date.now()), 21600);
  });
}

/* ================= submit ================= */
function apiSubmit_(p) {
  // 허니팟: 사람에게는 보이지 않는 칸. 값이 있으면 저장하지 않고 성공한 척한다(모의 구현과 같은 응답).
  if (p.hp) {
    var str = function (v) { return v == null ? '' : String(v); };
    return { receiptNo: 'RF26-0000-0000', name: str(p.name), affiliation: str(p.affiliation), participantType: str(p.participantType),
      org: str(p.org), email: str(p.email), day: str(p.day), programs: Array.isArray(p.programs) ? p.programs.map(str) : [], token: '' };
  }

  var ss = rfwSpreadsheet_();
  var cfg0 = readConfig_(ss);
  if (isClosed_(cfg0)) throw apiFail_('CLOSED');
  var fields = validateReg_(p, true, cfg0);
  if (fields) throw apiFail_('VALIDATION', { fields: fields });
  var phone = normPhone_(p.phone);
  phoneThrottle_(phone);

  var cfg;
  var reg = withLock_(function () {
    cfg = readConfig_(ss);                          // 잠금 안에서 다시 읽어 마감·정원을 정확히 판단
    if (isClosed_(cfg)) throw apiFail_('CLOSED');
    var f2 = validateReg_(p, true, cfg);            // 그 사이 세부 프로그램·소속·참여자 유형이 바뀌었을 수 있다
    if (f2) throw apiFail_('VALIDATION', { fields: f2 });
    var regs = readRegs_(ss);
    if (activeRegs_(regs).some(function (r) { return r.phone === phone; })) throw apiFail_('DUPLICATE');
    var day = normDay_(p.day);
    if (isDayFull_(withRemaining_(cfg, regs, false), day)) throw apiFail_('DAY_FULL');
    var now = kstIso_();
    var r = {
      receiptNo: nextReceiptNo_(regs), createdAt: now, updatedAt: now, status: 'active',
      name: String(p.name).trim(), org: String(p.org).trim(), phone: phone, day: day,
      consentAt: now, lang: normLang_(p.lang), src: normSrc_(p.src), token: newToken_(),
      affiliation: p.affiliation, participantType: p.participantType, email: normEmail_(p.email),
      programs: cleanPrograms_(p.programs, day, cfg), mailConfirm: '', mailReminder: ''
    };
    appendReg_(ss, r);
    var pendingVisits = pendingVisits_();           // 모아 둔 방문도 같은 시트 쓰기로 반영
    addVisitCounts_(ss, pendingVisits.concat([{ date: now.slice(0, 10), src: r.src, visits: 0, apps: 1 }]),
      pendingVisits.length ? now : null);
    if (pendingVisits.length) clearPendingVisits_();
    return r;
  });
  dropConfigCache_();
  sendSms_(reg.phone, confirmText_(reg));           // 잠금 밖에서. 실패해도 신청은 유지
  sendConfirmNow_(ss, reg, cfg);                    // 확인 메일도 잠금 밖에서 보내고 결과만 잠깐 잠가 기록. 실패해도 신청은 유지
  return { receiptNo: reg.receiptNo, name: reg.name, affiliation: reg.affiliation, participantType: reg.participantType,
    org: reg.org, email: reg.email, day: reg.day, programs: reg.programs, token: reg.token };
}

/* ================= lookup / update / cancel ================= */
function tokenOk_(t) { return typeof t === 'string' && t.length >= 20 && t.length <= 200; }

function apiLookup_(p) {
  if (!tokenOk_(p.token)) throw apiFail_('INVALID_TOKEN');
  var r = findReg_(readRegs_(rfwSpreadsheet_()), 'token', p.token);
  if (!r) throw apiFail_('INVALID_TOKEN');
  return { receiptNo: r.receiptNo, name: r.name, affiliation: r.affiliation, participantType: r.participantType, org: r.org,
    phone: r.phone, email: r.email, day: r.day, programs: r.programs, status: r.status };
}

function apiUpdate_(p) {
  if (!tokenOk_(p.token)) throw apiFail_('INVALID_TOKEN');
  var ss = rfwSpreadsheet_();
  var out = withLock_(function () {
    var regs = readRegs_(ss);
    var r = findReg_(regs, 'token', p.token);
    if (!r || r.status !== 'active') throw apiFail_('INVALID_TOKEN');
    var cfg = readConfig_(ss);
    // 새 칸(소속·참여자 유형·이메일)이 빈 옛 신청도 새 규칙대로 채워야 저장된다
    var fields = validateReg_(p, false, cfg);
    if (fields) throw apiFail_('VALIDATION', { fields: fields });
    var phone = normPhone_(p.phone);
    if (activeRegs_(regs).some(function (x) { return x !== r && x.phone === phone; })) throw apiFail_('DUPLICATE');
    var day = normDay_(p.day);
    if (day !== r.day && isDayFull_(withRemaining_(cfg, regs, false), day)) throw apiFail_('DAY_FULL');
    var next = {
      name: String(p.name).trim(), affiliation: p.affiliation, participantType: p.participantType, org: String(p.org).trim(),
      phone: phone, email: normEmail_(p.email), day: day, programs: cleanPrograms_(p.programs, day, cfg)
    };
    var diff = diffReg_(r, next);
    if (diff.changed) {
      Object.keys(next).forEach(function (k) { r[k] = next[k]; });
      r.updatedAt = kstIso_();
      writeReg_(ss, r);
      appendHistory_(ss, { at: r.updatedAt, receiptNo: r.receiptNo, by: '본인', kind: '수정', before: diff.before, after: diff.after });
    }
    return { receiptNo: r.receiptNo, name: r.name, affiliation: r.affiliation, participantType: r.participantType, org: r.org,
      email: r.email, day: r.day, programs: r.programs };
  });
  dropConfigCache_();
  return out;
}

function apiCancel_(p) {
  if (!tokenOk_(p.token)) throw apiFail_('INVALID_TOKEN');
  var ss = rfwSpreadsheet_();
  var out = withLock_(function () {
    var r = findReg_(readRegs_(ss), 'token', p.token);
    if (!r || r.status !== 'active') throw apiFail_('INVALID_TOKEN');
    r.status = 'canceled';
    r.updatedAt = kstIso_();
    writeReg_(ss, r);
    appendHistory_(ss, { at: r.updatedAt, receiptNo: r.receiptNo, by: '본인', kind: '취소', before: { status: 'active' }, after: { status: 'canceled' } });
    return { receiptNo: r.receiptNo, status: 'canceled' };
  });
  dropConfigCache_();
  return out;
}

/* ================= resend ================= */
// 번호가 있는지 없는지 드러나지 않게 언제나 {sent:true}. 형식이 틀린 번호·횟수 초과도 조용히 넘어간다.
function apiResend_(p) {
  var phone = normPhone_(p.phone);
  if (!RFW_PHONE_RE.test(phone)) return { sent: true };
  var cache = CacheService.getScriptCache();
  var gapKey = 'resend:' + phone;
  if (cache.get(gapKey)) return { sent: true };
  try { phoneThrottle_(phone); } catch (e) { return { sent: true }; }
  cache.put(gapKey, '1', API_RESEND_GAP_SEC);
  var r = activeRegs_(readRegs_(rfwSpreadsheet_())).filter(function (x) { return x.phone === phone; })[0];
  if (r) sendSms_(r.phone, linkText_(r));
  return { sent: true };
}

/* 같은 번호 요청 횟수 제한 (IP 제한은 Worker 가 한다). 캐시 증가가 원자적이지 않아 동시 요청에서는 조금 느슨할 수 있다. */
function phoneThrottle_(phone) {
  var cache = CacheService.getScriptCache();
  var key = 'tp:' + phone;
  var n = Number(cache.get(key) || 0);
  if (n >= API_PHONE_LIMIT) throw apiFail_('RATE_LIMITED');
  cache.put(key, String(n + 1), API_PHONE_WINDOW_SEC);
}

/* ================= 문자 ================= */
var API_DAY_TEXT = {
  ko: { day1: '12. 22.(화)', day2: '12. 23.(수)', both: '12. 22.(화)~23.(수) 양일', '': '미정' },
  en: { day1: 'Dec 22 (Tue)', day2: 'Dec 23 (Wed)', both: 'Dec 22-23 (both days)', '': 'not decided yet' }
};
function editLink_(r) { return String(prop_('SITE_URL')).replace(/\/+$/, '') + '/?t=' + encodeURIComponent(r.token); }
function confirmText_(r) {
  if (r.lang === 'en') {
    return '[2026 JBNU Research Fair Week] ' + r.name + ', your registration is confirmed. No. ' + r.receiptNo +
      ' / ' + API_DAY_TEXT.en[r.day] + '. Edit or cancel: ' + editLink_(r);
  }
  return '[2026 JBNU 리서치페어 위크] ' + r.name + '님, 신청이 접수됐어요. 접수번호 ' + r.receiptNo +
    ' / 참석일 ' + API_DAY_TEXT.ko[r.day] + '. 수정·취소: ' + editLink_(r);
}
function linkText_(r) {
  if (r.lang === 'en') return '[2026 JBNU Research Fair Week] Your link to edit or cancel (' + r.receiptNo + '): ' + editLink_(r);
  return '[2026 JBNU 리서치페어 위크] 신청 확인·수정·취소 링크예요(' + r.receiptNo + '). ' + editLink_(r);
}

/** 문자 발송. SMS_PROVIDER 가 비어 있으면 로그만 남기는 스텁(성공으로 본다). 실패해도 예외를 던지지 않는다. */
function sendSms_(phone, text) {
  var provider = prop_('SMS_PROVIDER');
  if (!provider) {
    Logger.log('[문자 스텁] ' + maskPhone_(phone) + ' ← ' + text);
    return true;
  }
  try {
    return smsProviderSend_(provider, phone, text) === true;
  } catch (err) {
    console.error('문자 발송 실패(' + provider + ', ' + maskPhone_(phone) + '): ' + err);
    return false;
  }
}
/* TODO(문자 연동): 발송 업체가 정해지면 여기만 채운다.
   - UrlFetchApp.fetch 로 업체 API 호출 (발신번호·API 키는 스크립트 속성 SMS_SENDER, SMS_API_KEY 등으로)
   - gas/api/appsscript.json oauthScopes 에 "https://www.googleapis.com/auth/script.external_request" 추가
   - 성공 시 true 를 돌려준다 */
function smsProviderSend_(provider, phone, text) {
  throw new Error('문자 발송 업체 "' + provider + '" 연동이 아직 구현되지 않았어요.');
}

/* ================= 메일 =================
   api 프로젝트는 '나로 실행'이라 배포한 계정(2024databus@gmail.com) 이름으로 보낸다. 관리자 웹앱은 접속한 사용자로 실행되므로 메일을 보내지 않는다.
   발송 경로 (2026-12-04): 개인 Gmail 계정은 MailApp 이 하루 100명까지라, Gmail API(고급 서비스 Gmail)로 먼저 보낸다.
   Gmail API 는 MailApp 100명에서 빠지지 않는다(2026-12-04 운영 계정 시험: MailApp 남은 한도 99 → Gmail API 발송 뒤 99 → MailApp 발송 뒤 98). 대신 Gmail 계정 자체 한도(하루 약 500통)를 쓰므로
   최근 24시간 기준 Gmail API 400통 → 다 차면 MailApp 50통 → 둘 다 차면 기다린다(합 450, 500 아래 여유 50). 오래된 기록이 24시간을 넘겨 빠지면 다시 Gmail API 부터.
   센 기록은 스크립트 속성 MAIL_SENT_LOG(분 단위 개수)에 잠금 안에서 남긴다. 관리자 화면 '남은 하루 한도' = 이 두 경로에 남은 수.
   - 확인 메일: submit 성공 뒤 잠금 밖에서 바로. 결과(보낸 시각 / ERR … / SKIP)를 신청 탭 '확인메일' 칸에 남긴다.
   - 매시간 트리거 mailJobs: 실패·누락된 확인 메일 재시도 + 예약 시각(reminderAt) 뒤 리마인드 메일.
   메일 칸은 이 프로젝트만 쓰고(writeReg_ 는 메일 칸을 건드리지 않음), 쓸 때는 스크립트 잠금 안에서 한꺼번에 쓴다. */
var MAIL_FROM_NAME = { ko: '2026 JBNU 리서치페어 위크', en: '2026 JBNU Research Fair Week' };
var MAIL_EVENT_END = '2026-12-23T18:00:00+09:00';   // 리마인드는 이 시각 전까지만 보낸다
var MAIL_ACCENT = '#C62931';   // 2026 키비주얼 빨강 (참가자 화면 --accent 와 같음), 흰 바탕 5.6:1
// 메일 그림은 접수 페이지(Cloudflare Pages)에 올린 파일을 주소로 부른다 — 메일에는 파일을 붙이지 않는다(가볍게, 스팸 점수 낮게).
// mail-header.jpg = 공유 미리보기 그림(og-image)에서 아래 언덕을 잘라낸 1200×540. 그림을 막는 메일 앱에서도 글로 다 읽히게 그림은 꾸밈만.
var MAIL_ASSET_BASE = 'https://rfw2026.pages.dev/assets/';
var MAIL_RETRY_DAYS = 3;                  // 확인 메일 재시도: 신청일시가 3일 이내인 건만
var MAIL_RETRY_MIN_AGE_MS = 10 * 60000;   // 방금 들어온 신청은 submit 이 보내는 중일 수 있어 10분 뒤부터 재시도
var MAIL_BUDGET_MS = 4 * 60000;           // 한 번 실행에 4분까지만 보낸다(Apps Script 실행 한도 6분)
var MAIL_FLUSH_EVERY = 20;                // 이만큼 보낼 때마다 시트에 몰아서 기록
var MAIL_CAP_GMAIL = 400;                 // 최근 24시간 Gmail API 로 보낼 수 있는 수
var MAIL_CAP_MAILAPP = 50;                // Gmail API 가 다 찼을 때(또는 실패했을 때) MailApp 으로 더 보낼 수 있는 수
var MAIL_LOG_KEY = 'MAIL_SENT_LOG';       // 스크립트 속성: { g: [[분, 개수]…], m: [[분, 개수]…] } — 24시간 지난 칸은 지운다
var MAIL_TEXT = {
  ko: {
    confirmSubject: '[2026 JBNU 리서치페어 위크] 참가 신청이 접수됐어요 ({no})',
    reminderSubject: '[2026 JBNU 리서치페어 위크] 행사 안내 — 12월 22일(화)~23일(수) 전북대학교 진수당',
    confirmHello: '{name}님, 2026 JBNU 리서치페어 위크 참가 신청이 접수됐어요.',
    reminderHello: '{name}님, 2026 JBNU 리서치페어 위크가 곧 열려요. 신청하신 내용을 다시 알려 드려요.',
    receipt: '접수번호', name: '이름', aff: '소속', ptype: '참여자 유형', day: '참석일', programs: '참석 프로그램',
    dayNone: '미정 — 정해지면 아래 링크에서 고를 수 있어요', progNone: '선택 안 함',
    whenWhere: '일시·장소', event: '2026년 12월 22일(화)~23일(수) · 전북대학교 진수당',
    benefits: '사전등록 혜택', materials: '행사 자료 보기', edit: '신청 내용 확인·수정·취소', contact: '문의', contactName: '운영사무국',
    eyebrowConfirm: '참가 신청 완료', eyebrowReminder: '행사 안내', headerAlt: '2026 JBNU 리서치페어 위크 · 2026. 12. 22.(화) – 12. 23.(수) · 전북대학교 진수당',
    logoAlt: '전북대학교', footNote: '이 메일은 2026 JBNU 리서치페어 위크 참가 신청 페이지에서 신청하신 분께 보내 드렸어요.'
  },
  en: {
    confirmSubject: '[2026 JBNU Research Fair Week] Registration confirmed ({no})',
    reminderSubject: '[2026 JBNU Research Fair Week] See you on Dec 22–23 at Jinsudang, JBNU',
    confirmHello: 'Dear {name}, your registration for the 2026 JBNU Research Fair Week has been received.',
    reminderHello: 'Dear {name}, the 2026 JBNU Research Fair Week is coming up soon. Here are your registration details.',
    receipt: 'Registration No.', name: 'Name', aff: 'Affiliation', ptype: 'Participant type', day: 'Date', programs: 'Programs',
    dayNone: 'Not decided yet — you can choose later using the link below', progNone: 'None selected',
    whenWhere: 'Date & venue', event: 'Tue, Dec 22 – Wed, Dec 23, 2026 · Jinsudang, Jeonbuk National University',
    benefits: 'Pre-registration benefits', materials: 'View event materials', edit: 'View, edit or cancel your registration', contact: 'Contact', contactName: 'Secretariat',
    eyebrowConfirm: 'Registration confirmed', eyebrowReminder: 'Event reminder', headerAlt: '2026 JBNU Research Fair Week · Dec 22–23, 2026 · Jinsudang, Jeonbuk National University',
    logoAlt: 'Jeonbuk National University', footNote: 'You are receiving this email because you registered on the 2026 JBNU Research Fair Week page.'
  }
};

/** 목록(affiliations·participantTypes)에서 id 의 이름. 영문이 비면 국문, 목록에 없으면 id 그대로 */
function mailListName_(list, id, lang) {
  for (var i = 0; i < (list || []).length; i++) {
    if (list[i] && list[i].id === id) return (lang === 'en' && list[i].en) ? list[i].en : list[i].ko;
  }
  return id || '';
}
/** 고른 세부 프로그램 → 이름 배열(시간이 있으면 뒤에 괄호로). 설정에서 지워진 id 는 id 그대로 */
function mailProgramNames_(cfg, ids, lang) {
  var byId = {};
  ['day1', 'day2'].forEach(function (d) {
    (((cfg.program || {})[d] || {}).items || []).forEach(function (it) { byId[it.id] = it; });
  });
  return (ids || []).map(function (id) {
    var it = byId[id];
    if (!it) return id;
    var t = (lang === 'en' && it.en) ? it.en : it.ko;
    return it.time ? t + ' (' + it.time + ')' : t;
  });
}

/** 메일 제목·본문. kind: 'confirm' | 'reminder'. 사용자 값은 HTML 에 넣기 전에 모두 이스케이프한다.
    {subject, text, html} */
function mailContent_(r, cfg, kind) {
  var lang = r.lang === 'en' ? 'en' : 'ko', T = MAIL_TEXT[lang], E = htmlEsc_;
  var subject = (kind === 'reminder' ? T.reminderSubject : T.confirmSubject).replace('{no}', r.receiptNo);
  var hello = (kind === 'reminder' ? T.reminderHello : T.confirmHello).replace('{name}', r.name);
  var aff = mailListName_(cfg.affiliations, r.affiliation, lang);
  var rows = [
    [T.name, r.name],
    [T.aff, [aff, r.org].filter(String).join(' · ')],
    [T.ptype, mailListName_(cfg.participantTypes, r.participantType, lang)],
    [T.day, r.day ? (API_DAY_TEXT[lang][r.day] || r.day) : T.dayNone],
    [T.programs, (r.programs || []).length ? mailProgramNames_(cfg, r.programs, lang) : [T.progNone]]
  ];
  var benefits = (cfg.benefits || []).map(function (b) { return (lang === 'en' && b.en) ? b.en : b.ko; }).filter(String);
  var materials = kind === 'reminder' && /^https:\/\//.test(cfg.materialsUrl || '') ? cfg.materialsUrl : '';
  var link = editLink_(r);
  var contact = cfg.contact || {};
  // 접수 페이지 하단과 같게 '운영사무국 02-516-2130' (2026-12-02)
  var contactText = [contact.phone ? T.contactName + ' ' + contact.phone : '', contact.email].filter(function (v) { return v; }).join(' · ');

  // 일반 텍스트
  var t = [hello, '', T.receipt + ' ' + r.receiptNo, ''];
  rows.forEach(function (x) { t.push(x[0] + ': ' + (Array.isArray(x[1]) ? x[1].join(', ') : x[1])); });
  t.push('', T.whenWhere + ': ' + T.event);
  if (benefits.length) { t.push('', T.benefits); benefits.forEach(function (b) { t.push('- ' + b); }); }
  if (materials) t.push('', T.materials + ': ' + materials);
  t.push('', T.edit + ': ' + link);
  if (contactText) t.push('', T.contact + ': ' + contactText);

  // HTML (2026-12-04 디자인) — 메일 앱 호환: 표 배치 · 인라인 스타일 · 웹 글꼴 없음 · 600px 카드(휴대폰에서는 화면 폭).
  // 연한 회색 바탕 위 흰 카드: 진수당 머리 그림 → 머리말(빨강 작은 글씨)·인사 → 접수번호 상자 → 신청 내용 표 → 일시·장소 → 혜택 상자 → 버튼 → 꼬리(로고·문의)
  var FONT = "font-family:'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',Arial,sans-serif;";
  var PINK = '#FDF1F2', PINK_LINE = '#F4D3D6', INK = '#1F1F1F', SUB = '#5C5C5C', LINE = '#ECECEC';
  var button = function (href, label, solid) {
    return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:0 0 12px">' +
      '<tr><td style="border-radius:8px;' + (solid ? 'background:' + MAIL_ACCENT + ';' : 'background:#ffffff;border:1px solid ' + MAIL_ACCENT + ';') + '">' +
      '<a href="' + E(href) + '" style="display:inline-block;padding:13px 22px;' + FONT + 'font-size:15px;font-weight:bold;line-height:1.2;text-decoration:none;color:' +
      (solid ? '#ffffff' : MAIL_ACCENT) + ';border-radius:8px">' + E(label) + '</a></td></tr></table>';
  };
  var h = [];
  h.push('<div style="margin:0;padding:24px 12px;background:#F4F1F1">');
  h.push('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;margin:0 auto;border-collapse:separate;' +
    'background:#ffffff;border:1px solid #E9E2E2;border-radius:14px;overflow:hidden;' + FONT + 'color:' + INK + ';font-size:15px;line-height:1.6">');
  // 머리 그림
  h.push('<tr><td style="padding:0;line-height:0;font-size:0"><img src="' + MAIL_ASSET_BASE + 'mail-header.jpg" width="600" alt="' + E(T.headerAlt) + '"' +
    ' style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;text-decoration:none"></td></tr>');
  // 본문
  h.push('<tr><td style="padding:28px 28px 8px">');
  h.push('<p style="margin:0 0 6px;font-size:13px;font-weight:bold;letter-spacing:0.02em;color:' + MAIL_ACCENT + '">' + E(kind === 'reminder' ? T.eyebrowReminder : T.eyebrowConfirm) + '</p>');
  h.push('<p style="margin:0 0 20px;font-size:18px;font-weight:bold;line-height:1.5;color:' + INK + '">' + E(hello) + '</p>');
  h.push('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;margin:0 0 20px">' +
    '<tr><td style="padding:14px 18px;background:' + PINK + ';border:1px solid ' + PINK_LINE + ';border-radius:10px">' +
    '<span style="display:block;font-size:13px;color:' + SUB + '">' + E(T.receipt) + '</span>' +
    '<span style="display:block;font-size:22px;font-weight:bold;letter-spacing:0.03em;color:' + MAIL_ACCENT + '">' + E(r.receiptNo) + '</span></td></tr></table>');
  var cell = 'padding:10px 0;border-top:1px solid ' + LINE + ';vertical-align:top;font-size:15px;';
  h.push('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin:0 0 20px">');
  rows.forEach(function (x, i) {
    var v = Array.isArray(x[1]) ? x[1].map(E).join('<br>') : E(x[1]);
    var c = cell + (i === rows.length - 1 ? 'border-bottom:1px solid ' + LINE + ';' : '');
    h.push('<tr><th scope="row" style="' + c + 'width:112px;text-align:left;font-weight:normal;color:' + SUB + ';padding-right:12px">' + E(x[0]) +
      '</th><td style="' + c + 'color:' + INK + '">' + v + '</td></tr>');
  });
  h.push('</table>');
  h.push('<p style="margin:0 0 20px"><span style="display:block;font-size:13px;font-weight:bold;color:' + SUB + '">' + E(T.whenWhere) + '</span>' + E(T.event) + '</p>');
  if (benefits.length) {
    h.push('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;margin:0 0 24px">' +
      '<tr><td style="padding:16px 18px;background:' + PINK + ';border-radius:10px">' +
      '<p style="margin:0 0 6px;font-size:14px;font-weight:bold;color:' + MAIL_ACCENT + '">' + E(T.benefits) + '</p>');
    benefits.forEach(function (b) {
      h.push('<p style="margin:0 0 4px;padding-left:16px;text-indent:-16px;font-size:14px;color:' + INK + '">' +
        '<span style="color:' + MAIL_ACCENT + ';font-weight:bold">✓</span>&nbsp;' + E(b) + '</p>');
    });
    h.push('</td></tr></table>');
  }
  // 버튼: 리마인드에 자료 링크가 있으면 그게 주 버튼(빨강), 수정 링크는 테두리 버튼. 그 밖에는 수정 링크가 주 버튼
  if (materials) h.push(button(materials, T.materials, true));
  h.push(button(link, T.edit, !materials));
  h.push('</td></tr>');
  // 꼬리
  h.push('<tr><td style="padding:20px 28px 24px;border-top:1px solid ' + LINE + ';background:#FAF8F8">');
  h.push('<img src="' + MAIL_ASSET_BASE + 'jbnu-logo.png" width="116" height="28" alt="' + E(T.logoAlt) + '" style="display:block;width:116px;height:28px;border:0;margin:0 0 12px">');
  if (contactText) h.push('<p style="margin:0 0 6px;font-size:13px;color:' + SUB + '">' + E(T.contact) + ': ' + E(contactText) + '</p>');
  h.push('<p style="margin:0;font-size:12px;line-height:1.5;color:#8A8A8A">' + E(T.footNote) + '</p>');
  h.push('</td></tr></table>');
  h.push('</div>');
  return { subject: subject, text: t.join('\n'), html: h.join('') };
}

/** 메일 한 통 발송. 돌려주는 값 = 메일 칸에 남길 값: 보낸 시각(ISO) | 'ERR ' + 이유(80자까지) | 'SKIP'(이메일 없음)
    | 'WAIT'(24시간 발송 한도가 차서 안 보냄 — 칸에 쓰지 않는다, 다음 mailJobs 가 이어서). 예외는 던지지 않는다.
    경로: Gmail API(400통) → MailApp(50통). Gmail API 가 실패하면 MailApp 50통 안에서 다시 보낸다. mailLastVia_ 에 실제 경로를 남긴다. */
var mailLastVia_ = '';
function sendMail_(r, cfg, kind) {
  mailLastVia_ = '';
  if (!r.email) return 'SKIP';
  var fail = function (err) {
    var why = String(err && err.message ? err.message : err).replace(/\s+/g, ' ').trim();
    console.error('메일 발송 실패(' + kind + ', ' + r.receiptNo + ', ' + maskEmail_(r.email) + '): ' + why);
    return ('ERR ' + why).slice(0, 80);
  };
  var opt;
  try {
    var m = mailContent_(r, cfg, kind);
    opt = { to: r.email, subject: m.subject, body: m.text, htmlBody: m.html, name: MAIL_FROM_NAME[r.lang === 'en' ? 'en' : 'ko'] };
    var reply = normEmail_((cfg.contact || {}).email);
    if (reply && emailOk_(reply)) opt.replyTo = reply;
  } catch (err) { return fail(err); }
  var via = mailReserve_('');
  if (!via) return 'WAIT';
  if (via === 'gmail') {
    try { gmailApiSend_(opt); mailLastVia_ = 'gmail'; return kstIso_(); }
    catch (err) {
      console.warn('Gmail API 발송 실패 → MailApp 으로 다시(' + r.receiptNo + '): ' + String(err && err.message ? err.message : err).slice(0, 160));
      via = mailReserve_('mailapp');
      if (!via) return fail(err);
    }
  }
  try { MailApp.sendEmail(opt); mailLastVia_ = 'mailapp'; return kstIso_(); }
  catch (err) { return fail(err); }
}

/* ── 24시간 발송 기록 (스크립트 속성 MAIL_SENT_LOG) ── */
function mailLogRead_(props, nowMin) {
  var log = null;
  try { log = JSON.parse(props.getProperty(MAIL_LOG_KEY) || 'null'); } catch (err) { log = null; }
  var keep = function (list) { return (Array.isArray(list) ? list : []).filter(function (e) { return Array.isArray(e) && e[0] > nowMin - 1440 && e[1] > 0; }); };
  return { g: keep(log && log.g), m: keep(log && log.m) };
}
function mailLogSum_(list) { return list.reduce(function (n, e) { return n + e[1]; }, 0); }
/** MailApp 자체의 남은 하루 한도(100명 기준). 알 수 없으면 null */
function mailAppQuota_() {
  try { return MailApp.getRemainingDailyQuota(); } catch (err) { console.warn('MailApp 한도 확인 실패: ' + err); return null; }
}
/** 보낼 경로 하나를 잡고 기록한다: 'gmail' | 'mailapp' | ''(둘 다 참). only === 'mailapp' 이면 MailApp 만 본다.
    여러 실행(신청 직후 확인 메일 · 매시간 작업)이 함께 세도 넘지 않게 스크립트 잠금 안에서. 잠금을 못 잡으면 '' (다음에 다시) */
function mailReserve_(only) {
  try {
    return withLock_(function () {
      var props = PropertiesService.getScriptProperties(), now = Math.floor(Date.now() / 60000);
      var log = mailLogRead_(props, now), via = '';
      if (only !== 'mailapp' && mailLogSum_(log.g) < MAIL_CAP_GMAIL) via = 'gmail';
      else if (mailLogSum_(log.m) < MAIL_CAP_MAILAPP) { var q = mailAppQuota_(); if (q == null || q > 0) via = 'mailapp'; }
      if (!via) return '';
      var list = via === 'gmail' ? log.g : log.m, last = list[list.length - 1];
      if (last && last[0] === now) last[1]++; else list.push([now, 1]);
      props.setProperty(MAIL_LOG_KEY, JSON.stringify(log));
      return via;
    }, 10000);
  } catch (err) { console.warn('메일 발송 기록 잠금 실패: ' + err); return ''; }
}
/** 최근 24시간 기준으로 지금 더 보낼 수 있는 수 = Gmail API 남은 수 + MailApp 남은 수(50 과 MailApp 자체 한도 중 작은 쪽). 알 수 없으면 null */
function mailQuota_() {
  try {
    var log = mailLogRead_(PropertiesService.getScriptProperties(), Math.floor(Date.now() / 60000));
    var g = Math.max(0, MAIL_CAP_GMAIL - mailLogSum_(log.g)), m = Math.max(0, MAIL_CAP_MAILAPP - mailLogSum_(log.m));
    var q = mailAppQuota_();
    return g + (q == null ? m : Math.min(m, q));
  } catch (err) { console.warn('메일 한도 확인 실패: ' + err); return null; }
}

/** Gmail API(고급 서비스 Gmail)로 한 통. opt = MailApp.sendEmail 과 같은 모양 {to, subject, body, htmlBody, name, replyTo?}.
    한글 제목·이름은 RFC 2047(UTF-8 B) 로, 본문은 text/plain + text/html 두 갈래(base64, 76자 줄)로 싼다. 실패하면 예외. */
function gmailApiSend_(opt) {
  var b64 = function (s) { return Utilities.base64Encode(s, Utilities.Charset.UTF_8); };
  var wrap = function (s) { return s.replace(/.{1,76}/g, '$&\r\n').replace(/\r\n$/, ''); };
  // 인코딩 낱말 하나가 75자를 넘지 않게 12글자씩 나눠 접는다
  var word = function (s) {
    var ch = Array.from(String(s)), out = [];
    for (var i = 0; i < ch.length; i += 12) out.push('=?UTF-8?B?' + b64(ch.slice(i, i + 12).join('')) + '?=');
    return out.join('\r\n ');
  };
  var me = '';
  try { me = Session.getEffectiveUser().getEmail() || ''; } catch (err) { me = ''; }
  var boundary = 'rfw-' + Utilities.getUuid().replace(/-/g, '');
  var head = [];
  if (me) head.push('From: ' + word(opt.name || '') + ' <' + me + '>');
  head.push('To: ' + opt.to);
  if (opt.replyTo) head.push('Reply-To: ' + opt.replyTo);
  head.push('Subject: ' + word(opt.subject), 'MIME-Version: 1.0', 'Content-Type: multipart/alternative; boundary="' + boundary + '"');
  var part = function (type, text) {
    return ['--' + boundary, 'Content-Type: ' + type + '; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(b64(text))].join('\r\n');
  };
  var mime = head.join('\r\n') + '\r\n\r\n' + part('text/plain', opt.body) + '\r\n' + part('text/html', opt.htmlBody) + '\r\n--' + boundary + '--';
  return Gmail.Users.Messages.send({ raw: Utilities.base64EncodeWebSafe(mime, Utilities.Charset.UTF_8).replace(/=+$/, '') }, 'me');
}

/** submit 직후: 확인 메일을 보내고(설정이 꺼져 있으면 SKIP) 결과를 '확인메일' 칸에 남긴다. 실패해도 예외를 던지지 않는다.
    기록을 못 하면 칸이 빈 채로 남아 mailJobs 가 다시 보낼 수 있다(중복 한 통). */
function sendConfirmNow_(ss, r, cfg) {
  try {
    var v = cfg && cfg.confirmMail ? sendMail_(r, cfg, 'confirm') : 'SKIP';
    if (v === 'WAIT') { r.mailConfirm = ''; console.warn('확인 메일: 24시간 발송 한도가 차서 다음 메일 작업 때 보내요(' + r.receiptNo + ')'); return; }
    r.mailConfirm = v;
    withLock_(function () { writeMailCells_(ss, [{ receiptNo: r.receiptNo, row: r._row, key: 'mailConfirm', value: v }]); }, 10000);
  } catch (err) {
    console.error('확인 메일 기록 실패(' + r.receiptNo + '): ' + err);
  }
}

/** 매시간 트리거 (installTriggers 가 만든다). 편집기에서 직접 실행해도 된다. */
function mailJobs() { return runMailJobs_(Date.now()); }

/** nowMs 기준으로 메일 작업 실행(테스트가 시각을 넣는다). 결과 요약을 돌려준다.
    1) 확인 메일 재시도: 상태 신청 · 이메일 있음 · 확인메일 칸이 '' 또는 ERR · 신청일시가 3일 이내(방금 10분 안 제외). confirmMail 이 꺼져 있으면 건너뜀
    2) 리마인드: reminderAt ≤ 지금 < 행사 끝(12/23 18:00) 일 때, 상태 신청 · 이메일 있음 · 리마인드메일 칸이 '' 인 건
    남은 하루 한도가 0 이 되거나 4분이 지나면 멈추고 다음 실행 때 이어서 한다. 끝나면 '설정' 탭 _mailStatus 한 행만 고쳐 쓴다. */
function runMailJobs_(nowMs) {
  var cache = CacheService.getScriptCache();
  if (cache.get('mail:running')) { Logger.log('앞선 메일 작업이 아직 돌고 있어요. 이번 차례는 건너뛰어요.'); return null; }
  cache.put('mail:running', '1', 360);
  var started = Date.now();
  var out = { confirm: 0, reminder: 0, failed: 0, stopped: '' };
  var lastError = null, pending = [], ss = null;
  function flush() {
    if (!pending.length) return;
    var batch = pending;
    pending = [];
    withLock_(function () { writeMailCells_(ss, batch); });
  }
  function send(r, cfg, kind) {
    if (Date.now() - started > MAIL_BUDGET_MS) { out.stopped = 'time'; return false; }
    var v = sendMail_(r, cfg, kind);
    if (v === 'WAIT') { out.stopped = 'quota'; return false; }   // 24시간 한도(Gmail API 400 + MailApp 50)가 찼다
    if (/^ERR/.test(v)) { out.failed++; lastError = r.receiptNo + ': ' + v.slice(4); }
    else if (v !== 'SKIP') out[kind]++;
    pending.push({ receiptNo: r.receiptNo, row: r._row, key: kind === 'reminder' ? 'mailReminder' : 'mailConfirm', value: v });
    if (pending.length >= MAIL_FLUSH_EVERY) flush();
    return true;
  }
  try {
    ss = rfwSpreadsheet_();
    var cfg = readConfig_(ss);
    var regs = activeRegs_(readRegs_(ss));
    if (cfg.confirmMail) {
      var since = nowMs - MAIL_RETRY_DAYS * 86400000, until = nowMs - MAIL_RETRY_MIN_AGE_MS;
      for (var i = 0; i < regs.length; i++) {
        var r = regs[i], t = Date.parse(r.createdAt);
        if (!r.email || !(r.mailConfirm === '' || /^ERR/.test(r.mailConfirm)) || isNaN(t) || t < since || t > until) continue;
        if (!send(r, cfg, 'confirm')) break;
      }
    }
    var at = Date.parse(cfg.reminderAt || ''), end = Date.parse(MAIL_EVENT_END);
    if (!out.stopped && !isNaN(at) && nowMs >= at && nowMs < end) {
      for (var j = 0; j < regs.length; j++) {
        if (!regs[j].email || regs[j].mailReminder !== '') continue;
        if (!send(regs[j], cfg, 'reminder')) break;
      }
    }
    if (out.stopped === 'quota') lastError = '최근 24시간 메일 한도(450통)를 다 써서 멈췄어요. 남은 발송은 다음 실행 때 이어서 해요.';
  } catch (err) {
    lastError = String(err && err.message ? err.message : err).slice(0, 200);
    console.error('메일 작업 오류: ' + (err && err.stack ? err.stack : err));
  } finally {
    try { flush(); } catch (err) {
      lastError = '발송 결과 기록 실패: ' + String(err && err.message ? err.message : err).slice(0, 160);
      console.error(lastError);
    }
    try {
      var nowIso = kstIso_();
      if (ss) writeConfigKey_(ss, '_mailStatus', { quota: mailQuota_(), checkedAt: nowIso, lastRunAt: nowIso, lastError: lastError });
    } catch (err) { console.error('_mailStatus 기록 실패: ' + err); }
    cache.remove('mail:running');
  }
  Logger.log('메일 작업: 확인 ' + out.confirm + '통, 리마인드 ' + out.reminder + '통, 실패 ' + out.failed + '통' +
    (out.stopped === 'quota' ? ' (하루 한도 소진으로 멈춤)' : out.stopped === 'time' ? ' (시간 제한으로 멈춤)' : ''));
  out.lastError = lastError;
  return out;
}

/** 편집기에서 실행: 실행한 계정 주소로 확인 메일·리마인드 메일 예시 두 통을 보내고 남은 하루 한도를 로그에 남긴다.
    신청 탭은 건드리지 않는다. 남은 한도는 관리자 화면에서도 보이게 _mailStatus 의 quota·checkedAt 만 고친다. */
// 시험 메일 받는 주소: 스크립트 속성 TEST_MAIL_TO → 실행한 계정 → 접속 계정 → 시트 소유자 순으로 찾는다
// (개인 Gmail 계정은 권한 설정에 따라 getEffectiveUser().getEmail() 이 빈 값일 수 있다)
function testMailTo_(ss) {
  var to = normEmail_(prop_('TEST_MAIL_TO'));
  [function () { return Session.getEffectiveUser().getEmail(); },
   function () { return Session.getActiveUser().getEmail(); },
   function () { return ss.getOwner().getEmail(); }].forEach(function (get) {
    if (to) return;
    try { to = normEmail_(get() || ''); } catch (err) { /* 다음 방법으로 */ }
  });
  if (!to || !emailOk_(to)) {
    throw new Error('받을 주소를 찾지 못했어요. 프로젝트 설정 → 스크립트 속성에 TEST_MAIL_TO(받을 이메일 주소)를 넣고 다시 실행해 주세요.');
  }
  return to;
}

function testMail() {
  var ss = rfwSpreadsheet_(), cfg = readConfig_(ss);
  var to = testMailTo_(ss);
  var p1 = (cfg.program.day1.items[0] || {}).id, p2 = (cfg.program.day2.items[0] || {}).id;
  var sample = {
    receiptNo: 'RF26-0000-0000', name: '홍길동(예시)', org: '컴퓨터공학과', email: to, lang: 'ko', token: 'example-token',
    affiliation: (cfg.affiliations[0] || {}).id || '', participantType: (cfg.participantTypes[0] || {}).id || '',
    day: 'both', programs: [p1, p2].filter(String)
  };
  ['confirm', 'reminder'].forEach(function (kind) {
    var v = sendMail_(sample, cfg, kind);
    Logger.log((kind === 'confirm' ? '확인 메일' : '리마인드 메일') + ' 예시 → ' + to + ': ' +
      (/^ERR/.test(v) ? '실패 ' + v.slice(4) : v === 'WAIT' ? '24시간 한도가 차서 못 보냄' : '보냄 (' + (mailLastVia_ === 'gmail' ? 'Gmail API' : 'MailApp') + ')'));
  });
  var q = mailQuota_();
  Logger.log('남은 하루 메일 한도: ' + (q == null ? '알 수 없음' : q + '통') + ' (최근 24시간 Gmail API ' + MAIL_CAP_GMAIL + ' + MailApp ' + MAIL_CAP_MAILAPP + '통 기준). 예시 속 수정 링크는 예시용이라 열리지 않아요.');
  try {
    var st = cfg._mailStatus || { quota: null, checkedAt: null, lastRunAt: null, lastError: null };
    st.quota = q; st.checkedAt = kstIso_();
    writeConfigKey_(ss, '_mailStatus', st);
  } catch (err) { console.warn('_mailStatus 기록 실패: ' + err); }
  return q;
}

/* ================= 운영 (편집기에서 실행) ================= */
/** 한 번 실행. 여러 번 실행해도 안전: 탭·머리행·기본 설정을 만들고, SHEET_ID·GAS_KEY 가 없으면 채운다. */
function setup() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SHEET_ID')) {
    var active = SpreadsheetApp.getActiveSpreadsheet();   // api 프로젝트는 '2026 RFW 접수 DB' 시트에 묶인 스크립트
    if (!active) throw new Error('SHEET_ID 가 비어 있고 연결된 스프레드시트도 없어요. 스크립트 속성에 SHEET_ID 를 넣어 주세요.');
    props.setProperty('SHEET_ID', active.getId());
    Logger.log('SHEET_ID 를 연결된 스프레드시트로 채웠어요.');
  }
  var made = setupSheets_(rfwSpreadsheet_());
  Logger.log(made.length ? '새로 만든 것: ' + made.join(', ') : '탭은 모두 있어요. 서식만 다시 맞췄어요.');
  if (!props.getProperty('GAS_KEY')) {
    var key = newToken_() + newToken_().slice(0, 21);
    props.setProperty('GAS_KEY', key);
    Logger.log('GAS_KEY 를 만들었어요. Worker 비밀값(GAS_KEY)에 이 값을 넣어 주세요: ' + key);
  } else {
    Logger.log('GAS_KEY 는 이미 있어요(바꾸려면 스크립트 속성에서 지우고 다시 실행).');
  }
  if (!props.getProperty('SITE_URL')) Logger.log('주의: SITE_URL 이 비어 있어요. 문자·메일 속 수정 링크가 /?t=… 로만 나가요.');
  Logger.log('메일은 setup 이 보내지 않아요. 발송 확인은 testMail(), 재시도·리마인드 트리거는 installTriggers() 를 실행해 주세요.');
}

/** 매일 새벽 3시 백업, 매시간 방문수 반영·메일 작업 트리거를 만든다. 다시 실행하면 기존 것을 지우고 새로 만든다. */
function installTriggers() {
  var mine = ['backupSpreadsheet', 'flushVisits', 'mailJobs'];
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (mine.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('backupSpreadsheet').timeBased().everyDays(1).atHour(3).inTimezone('Asia/Seoul').create();
  ScriptApp.newTrigger('flushVisits').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('mailJobs').timeBased().everyHours(1).create();
  Logger.log('트리거를 만들었어요: backupSpreadsheet(매일 03시), flushVisits(매시간), mailJobs(매시간)');
}

/** 스프레드시트 사본을 만든다(실행한 계정의 내 드라이브 최상위). Drive 권한 없이 되는 Spreadsheet.copy 를 쓴다.
    사본에도 개인정보가 들어 있으니 보유 기간이 끝나면 사본도 같이 지워야 한다(docs/deploy-gas.md). */
function backupSpreadsheet() {
  var ss = rfwSpreadsheet_();
  var copy = ss.copy(ss.getName() + ' 백업 ' + kstIso_().slice(0, 16).replace('T', ' '));
  Logger.log('백업 사본: ' + copy.getId());
}
