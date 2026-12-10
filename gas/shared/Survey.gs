/* 문자 발송 · 만족도 조사 공용 (2026-12-09) — docs/api.md '문자 · 만족도 조사'.
   - 발송은 api 프로젝트만 한다(gas/api/Sms.gs, 솔라피 키는 api 스크립트 속성에만). 관리자 프로젝트는 시트를 읽고 '문자요청' 탭에 재발송 요청만 남긴다.
   - 만족도 응답 여부와 답변은 서로 다른 탭에 저장하고 시각을 남기지 않는다:
       만족도대상(코드 ↔ 접수번호, 응답 Y) / 만족도응답(날짜·언어·답변만) → 시트를 열어도 누가 어떤 답을 했는지 맞출 수 없다.
   탭은 처음 쓸 때 만든다(글자 서식). */

var SMS_LOG_SHEET = '문자발송';
var SMS_LOG_HEADERS = ['일시', '종류', '접수번호', '결과', '형식'];
var SURVEY_TARGET_SHEET = '만족도대상';
var SURVEY_TARGET_HEADERS = ['코드', '접수번호', '날짜', '언어', '발송', '재발송', '응답'];
var SURVEY_ANSWER_SHEET = '만족도응답';
var SURVEY_ANSWER_HEADERS = ['날짜', '언어', '전반 만족도', '프로그램별 만족도', '재참여 의향', '의견'];
var SMS_REQUEST_SHEET = '문자요청';
var SMS_REQUEST_HEADERS = ['요청시각', '요청자', '종류', '날짜', '상태', '처리시각', '건수'];

var SMS_KINDS = { confirm: '신청 확인', notice: '행사 안내', survey: '만족도 조사', surveyResend: '만족도 재발송', link: '수정 링크', test: '시험' };
var SURVEY_RESEND_GAP_MS = 3 * 3600000;     // 같은 날 설문 재발송 간격
var SURVEY_SEND_HOURS = [8, 21];            // 재발송은 08:00 ~ 21:00 (KST) 에만
var SURVEY_CODE_LEN = 6;
var SURVEY_COMMENT_MAX = 500;

/* 설문 문항 — 2026-12-09 고객사 요청 문항 그대로. 프로그램 id 는 신청 프로그램 id(로비는 설문 전용). */
var SURVEY_DEF = {
  day1: {
    date: '2026-12-22',
    title: { ko: '1일차 만족도 조사 (12.22 토크콘서트 · BK21 브릿지 포럼)', en: 'Day 1 Survey (Dec 22 · Talk Concert · BK21 BRIDGE FORUM)' },
    programs: [
      { id: 'd1-1', ko: '토크콘서트', en: 'Talk Concert' },
      { id: 'd1-2', ko: 'BK21 브릿지 포럼', en: 'BK21 BRIDGE FORUM' }
    ]
  },
  day2: {
    date: '2026-12-23',
    title: { ko: '2일차 만족도 조사 (12.23 R&I 컨퍼런스 · 대학원혁신 성과공유회)', en: 'Day 2 Survey (Dec 23 · R&I Conference · Graduate School Innovation Showcase)' },
    programs: [
      { id: 'd2-2', ko: 'R&I 컨퍼런스', en: 'R&I Conference' },
      { id: 'd2-1', ko: '대학원혁신 성과공유회', en: 'Graduate School Innovation Showcase' },
      { id: 'lobby', ko: '로비 프로그램(전시·이벤트존·포토존)', en: 'Lobby programs (exhibition, event zone, photo zone)' }
    ]
  }
};
var SURVEY_QUESTIONS = {
  q1: { ko: '오늘 행사에 전반적으로 얼마나 만족하셨습니까?', en: 'Overall, how satisfied were you with today\'s event?' },
  q2: { ko: '참석하신 프로그램별 만족도를 선택해 주시기 바랍니다.', en: 'Please rate each program you attended.' },
  q3: { ko: '다음에도 이런 행사가 열리면 참여하시겠습니까?', en: 'Would you attend a similar event in the future?' },
  q4: { ko: '좋았던 점이나 아쉬웠던 점을 한마디 남겨 주시기 바랍니다.', en: 'Please share what you liked or what could be improved.' }
};
var SURVEY_SCALE = {
  sat: { ko: ['매우 불만족', '불만족', '보통', '만족', '매우 만족'], en: ['Very dissatisfied', 'Dissatisfied', 'Neutral', 'Satisfied', 'Very satisfied'] },
  again: { ko: ['전혀 아니다', '아니다', '보통이다', '그렇다', '매우 그렇다'], en: ['Definitely not', 'Probably not', 'Not sure', 'Probably yes', 'Definitely yes'] },
  na: { ko: '참석 안 함', en: 'Did not attend' }
};

/* ---------- 문자 길이 · 형식 ---------- */
/** 통신사 기준 바이트: 영문·숫자·기호 1, 한글 등 2 (EUC-KR) */
function smsBytes_(text) {
  var n = 0, s = String(text || '');
  for (var i = 0; i < s.length; i++) n += s.charCodeAt(i) < 128 ? 1 : 2;
  return n;
}
/** 90바이트 이하 단문(SMS), 넘으면 장문(LMS) */
function smsType_(text) { return smsBytes_(text) <= 90 ? 'SMS' : 'LMS'; }
var SMS_PRICE = { SMS: 18, LMS: 45 };       // 솔라피 2026-12 요금(원, 부가세 별도) — 화면 예상 비용용

/* ---------- 문자 문구 (합니다체 — 2026-12-10) ---------- */
function siteUrl_() { return String(prop_('SITE_URL') || 'https://rfw2026.pages.dev').replace(/\/+$/, ''); }
function surveyLink_(code) { return siteUrl_() + '/s/' + code; }
/** 만족도 조사 문자: 단문(90바이트) 안에 들어가게 짧게 */
function surveySmsText_(code, lang) {
  return lang === 'en'
    ? '[JBNU Research Fair Week] Please take our survey: ' + surveyLink_(code)
    : '[2026 JBNU 리서치페어 위크] 만족도 조사에 참여 바랍니다 ' + surveyLink_(code);
}
/** 행사 안내 문자 (장문). programNames: 참석 프로그램 이름 배열, dayText: 참석일 문구 */
function noticeSmsText_(r, dayText, programNames, editLink, contactPhone) {
  if (r.lang === 'en') {
    return '[2026 JBNU Research Fair Week]\n' + r.name + ', the event is coming up soon.\n' +
      '- When: Tue, Dec 22 – Wed, Dec 23, 2026\n- Where: Jinsudang, Jeonbuk National University\n' +
      '- Your date: ' + dayText + '\n' + (programNames.length ? '- Programs: ' + programNames.join(', ') + '\n' : '') +
      'View, edit or cancel: ' + editLink + (contactPhone ? '\nContact: Secretariat ' + contactPhone : '');
  }
  return '[2026 JBNU 리서치페어 위크]\n' + r.name + '님, 행사가 곧 열립니다.\n' +
    '- 일시: 2026년 12월 22일(화)~23일(수)\n- 장소: 전북대학교 진수당\n' +
    '- 참석일: ' + dayText + '\n' + (programNames.length ? '- 참석 프로그램: ' + programNames.join(', ') + '\n' : '') +
    '신청 내용 확인·수정·취소: ' + editLink + (contactPhone ? '\n문의: 운영사무국 ' + contactPhone : '');
}

/* ---------- 탭 ---------- */
function smsSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
/** 문자 발송 기록 [{at, kind, receiptNo, result, type}] (오래된 것 먼저) */
function readSmsLog_(ss) {
  var sh = ss.getSheetByName(SMS_LOG_SHEET);
  if (!sh) return [];
  return dataRows_(sh, 5).filter(function (r) { return cellStr_(r[0]); }).map(function (r) {
    return { at: cellIso_(r[0]), kind: cellStr_(r[1]), receiptNo: cellStr_(r[2]), result: cellStr_(r[3]), type: cellStr_(r[4]) };
  });
}
function appendSmsLog_(ss, rows) {
  if (!rows.length) return;
  var sh = smsSheet_(ss, SMS_LOG_SHEET, SMS_LOG_HEADERS);
  rows.forEach(function (x) { sh.appendRow([x.at, x.kind, x.receiptNo || '', safeCell_(String(x.result || '').slice(0, 120)), x.type || '']); });
}

/** 만족도대상 [{_row, code, receiptNo, day, lang, sentAt, resentAt, done}] */
function readSurveyTargets_(ss) {
  var sh = ss.getSheetByName(SURVEY_TARGET_SHEET);
  if (!sh) return [];
  return dataRows_(sh, 7).map(function (r, i) {
    return { _row: i + 2, code: cellStr_(r[0]), receiptNo: cellStr_(r[1]), day: cellStr_(r[2]), lang: cellStr_(r[3]) || 'ko',
      sentAt: cellIso_(r[4]), resentAt: cellIso_(r[5]), done: cellStr_(r[6]) === 'Y' };
  }).filter(function (t) { return t.code; });
}
function appendSurveyTargets_(ss, list) {
  if (!list.length) return;
  var sh = smsSheet_(ss, SURVEY_TARGET_SHEET, SURVEY_TARGET_HEADERS);
  list.forEach(function (t) { sh.appendRow([t.code, t.receiptNo, t.day, t.lang, t.sentAt || '', t.resentAt || '', t.done ? 'Y' : '']); });
}
/** 대상 한 줄의 한 칸 (col: 5 발송, 6 재발송, 7 응답) */
function setSurveyTargetCell_(ss, row, col, value) {
  smsSheet_(ss, SURVEY_TARGET_SHEET, SURVEY_TARGET_HEADERS).getRange(row, col, 1, 1).setValues([[value]]);
}
/** 만족도응답 [{day, lang, q1, q2:{id:1~5|0}, q3, q4}] — 0 = 참석 안 함 */
function readSurveyAnswers_(ss) {
  var sh = ss.getSheetByName(SURVEY_ANSWER_SHEET);
  if (!sh) return [];
  return dataRows_(sh, 6).filter(function (r) { return cellStr_(r[0]); }).map(function (r) {
    return { day: cellStr_(r[0]), lang: cellStr_(r[1]) || 'ko', q1: Number(r[2]) || 0, q2: jsonParse_(cellStr_(r[3]), {}) || {},
      q3: Number(r[4]) || 0, q4: cellStr_(r[5]) };
  });
}
/** 새 코드 (대소문자·숫자 6자, 이미 있는 코드와 겹치지 않게) */
function newSurveyCode_(used) {
  var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';   // 헷갈리는 글자(0·O·1·l·I) 뺌
  for (var tries = 0; tries < 50; tries++) {
    var s = '';
    for (var i = 0; i < SURVEY_CODE_LEN; i++) s += abc.charAt(Math.floor(Math.random() * abc.length));
    if (!used[s]) { used[s] = true; return s; }
  }
  throw new Error('설문 코드를 만들지 못했습니다.');
}
/** 그날 설문 대상 = 그 시각 유효 신청 중 참석일이 그날(또는 양일) */
function surveyDayHas_(regDay, day) { return regDay === day || regDay === 'both'; }

/** 재발송 요청 [{_row, at, by, kind, day, status, doneAt, count}] */
function readSmsRequests_(ss) {
  var sh = ss.getSheetByName(SMS_REQUEST_SHEET);
  if (!sh) return [];
  return dataRows_(sh, 7).map(function (r, i) {
    return { _row: i + 2, at: cellIso_(r[0]), by: cellStr_(r[1]), kind: cellStr_(r[2]), day: cellStr_(r[3]), status: cellStr_(r[4]),
      doneAt: cellIso_(r[5]), count: Number(r[6]) || 0 };
  }).filter(function (x) { return x.at; });
}

/** 설정의 문자 항목(cfg.sms) 정리 — 빈 칸은 기본값 */
function readSmsConfig_(v) {
  var d = RFW_ADMIN_DEFAULTS.sms, o = v && typeof v === 'object' ? v : {};
  var at = o.surveyAt && typeof o.surveyAt === 'object' ? o.surveyAt : {};
  return {
    confirm: o.confirm == null ? d.confirm : o.confirm === true || o.confirm === 'true',
    noticeAt: o.noticeAt == null ? d.noticeAt : String(o.noticeAt),
    surveyAt: { day1: at.day1 == null ? d.surveyAt.day1 : String(at.day1), day2: at.day2 == null ? d.surveyAt.day2 : String(at.day2) },
    surveyCloseAt: o.surveyCloseAt == null ? d.surveyCloseAt : String(o.surveyCloseAt)
  };
}
/** 재발송을 지금 받을 수 있는지. {ok, reason} */
function surveyResendCheck_(cfgSms, day, nowMs, lastSendIso, pending) {
  var close = Date.parse(cfgSms.surveyCloseAt || ''), first = Date.parse((cfgSms.surveyAt || {})[day] || '');
  var h = new Date(nowMs + RFW_KST_MS).getUTCHours();
  if (!lastSendIso || isNaN(first) || nowMs < first) return { ok: false, reason: '아직 첫 발송 전입니다.' };
  if (!isNaN(close) && nowMs > close) return { ok: false, reason: '응답 마감이 지났습니다.' };
  if (pending) return { ok: false, reason: '이미 재발송 요청이 대기 중입니다. 5분 안에 발송됩니다.' };
  if (h < SURVEY_SEND_HOURS[0] || h >= SURVEY_SEND_HOURS[1]) return { ok: false, reason: '문자는 08:00 ~ 21:00 에만 다시 보낼 수 있습니다.' };
  var gap = nowMs - Date.parse(lastSendIso);
  if (gap < SURVEY_RESEND_GAP_MS) {
    var mins = Math.ceil((SURVEY_RESEND_GAP_MS - gap) / 60000);
    return { ok: false, reason: '마지막 발송 뒤 3시간이 지나야 다시 보낼 수 있습니다. (약 ' + mins + '분 남음)' };
  }
  return { ok: true, reason: '' };
}
