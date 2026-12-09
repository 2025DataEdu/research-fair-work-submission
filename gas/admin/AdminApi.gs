/* 관리자 화면 — Apps Script 웹앱 (접속한 사용자로 실행, 액세스: Google 계정이 있는 모든 사용자).
   허용 명단(스크립트 속성 ADMIN_EMAILS)에 없는 계정은 화면을 받지 못한다.
   이 프로젝트에서 밑줄로 끝나지 않는 전역 함수는 누구나 google.script.run 으로 부를 수 있으므로
   모든 공개 함수는 첫 줄에서 허용 명단을 다시 확인한다.
   반환값은 언제나 {ok:true,data} / {ok:false,code,message,fields?} — data 는 admin/js/api.js 모의 구현과 같은 모양.
   google.script.run 은 Date 를 넘기지 못하므로 시각은 모두 '+09:00' ISO 문자열이다. */

/* ================= 허용 명단 ================= */
/** ADMIN_EMAILS: 쉼표로 구분. 'a@x.com:운영팀' 처럼 콜론 뒤에 화면에 보일 이름을 붙일 수 있다(없으면 @ 앞부분). */
function adminAllowlist_() {
  var map = {};
  String(prop_('ADMIN_EMAILS')).split(',').forEach(function (part) {
    part = part.trim();
    if (!part) return;
    var i = part.indexOf(':');
    var email = (i >= 0 ? part.slice(0, i) : part).trim().toLowerCase();
    var name = i >= 0 ? part.slice(i + 1).trim() : '';
    if (email) map[email] = name || email.split('@')[0];
  });
  return map;
}
function currentEmail_() {
  try { return String(Session.getActiveUser().getEmail() || '').trim().toLowerCase(); } catch (e) { return ''; }
}
/** 허용된 관리자면 {email, name}, 아니면 null */
function adminMe_() {
  var email = currentEmail_();
  if (!email) return null;
  var list = adminAllowlist_();
  return Object.prototype.hasOwnProperty.call(list, email) ? { email: email, name: list[email] } : null;
}

/** 모든 관리자 함수의 공통 틀: 명단 확인 → 실행 → 봉투. 예외는 클라이언트로 던지지 않는다. */
function adminRun_(fn, failMessage) {
  try {
    var me = adminMe_();
    if (!me) throw rfwError_('FORBIDDEN', '관리자 권한이 없습니다. 허용된 구글 계정으로 다시 로그인해 주시기 바랍니다.');
    var data = fn(me, rfwSpreadsheet_());
    return { ok: true, data: data === undefined ? null : JSON.parse(JSON.stringify(data)) };
  } catch (err) {
    return errorEnvelope_(err, failMessage);
  }
}
function adminLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw rfwError_('SERVER', '다른 관리자의 작업을 처리하고 있습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
  try { return fn(); } finally { lock.releaseLock(); }
}
function adminLog_(ss, me, action, detail) {
  var entry = { at: kstIso_(), email: me.email, name: me.name, action: action };
  Object.keys(detail || {}).forEach(function (k) { entry[k] = detail[k]; });
  appendAdminLog_(ss, entry);
  return entry;
}

/* ================= 진입점 ================= */
function doGet() {
  var me = adminMe_();
  if (!me) {
    var email = currentEmail_();
    var who = email ? '지금 로그인한 계정(' + email.replace(/[&<>"']/g, '') + ')은 관리자 명단에 없습니다.' : '로그인한 구글 계정을 확인하지 못했습니다.';
    return HtmlService.createHtmlOutput(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<body style="margin:0;background:#000;color:#fff;font-family:Pretendard,system-ui,sans-serif;padding:48px 20px;line-height:1.6">' +
      '<h1 style="font-size:20px;margin:0 0 12px">권한이 없습니다</h1>' +
      '<p style="color:#cfcfcf;margin:0">' + who + ' 운영사무국에 관리자 등록을 요청해 주시기 바랍니다.</p></body>')
      .setTitle('권한이 없습니다')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  try { adminLog_(rfwSpreadsheet_(), me, '로그인'); } catch (err) { console.error('로그인 기록 실패: ' + err); }
  return HtmlService.createHtmlOutputFromFile('Admin')
    .setTitle('관리자 · 2026 JBNU 리서치페어 위크')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ================= 공개 함수 (docs/api.md 관리자 API) ================= */
function adminWhoAmI() {
  return adminRun_(function (me) { return { email: me.email, name: me.name }; });
}

/* 집계 기준 (admin/js/api.js 와 같음)
   - total = 유효 신청, canceled = 지금 취소 상태, createdTotal = total + canceled
   - daily[].count: 신청일 기준 신규(이후 취소 포함), canceled·restored: 변경이력의 처리일 기준
   - daily[].cumulative: 그날 끝 기준 유효 신청. 마지막 값 = total (상태를 시트에서 손으로 바꾸지 않는 한)
   - 날짜 범위: 첫 신청·처리일 ~ max(마지막 처리일, min(오늘, 마감일)), 빈 날은 0
   - visits·visitSubmits: 방문집계 탭 전체 날짜 합(경로별 + total). 방문은 api 프로젝트가 시트에 반영한 것까지만
     보인다(그쪽 캐시는 이 프로젝트에서 못 읽음). visitSubmits 는 취소 포함 접수 건수. conversion = 신청 ÷ 방문(방문 0 이면 null)
   - visitsUpdatedAt: 방문수 마지막 반영 시각(방문집계 G1), 없으면 null
   - byDay: 유효 신청의 참석일별 {day1, day2, both, none(미정)}. total = 넷의 합. perDate 는 미정을 어느 날에도 세지 않는다
   - byAff / byType: 유효 신청의 소속 / 참여자 유형별 인원 {id: n, _other: n}. 설정의 항목은 0 이어도 나오고, 설정에 없는 id·빈 값은 _other
   - mail: 메일 현황 (유효 신청 기준). Sent = 보낸 시각이 찍힌 건, Failed = ERR, Pending = 이메일이 있고 칸이 빈 건.
     quota·quotaCheckedAt·lastRunAt·lastError 는 설정 탭 _mailStatus(api 프로젝트 mailJobs·testMail 이 기록), 없으면 null
   - byProgram: 유효 신청의 세부 프로그램별 인원 [{id, day, ko, en, count}] 설정 순서(22일 먼저).
     설정에서 지워진 id 로 신청된 건은 {id, day(d2- 로 시작하면 day2, 아니면 day1), ko: id, en: id, count, removed: true} 로 id 순으로 뒤에 붙인다 */
function adminGetSummary() {
  return adminRun_(function (me, ss) {
    var regs = readRegs_(ss), cfg = readConfig_(ss), hist = readHistory_(ss);
    var c = countsOf_(regs);
    var src = { sms: 0, qr: 0, web: 0, direct: 0 };
    var perDay = {}, cancelDay = {}, restoreDay = {}, dates = [];
    var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
    var byAff = { _other: 0 }, byType = { _other: 0 }, progCount = {}, known = {};
    (cfg.affiliations || []).forEach(function (a) { byAff[a.id] = 0; });
    (cfg.participantTypes || []).forEach(function (a) { byType[a.id] = 0; });
    var noDay = 0, sentAt = /^\d{4}-\d\d-\d\dT/;
    var mail = { confirmSent: 0, confirmFailed: 0, confirmPending: 0, reminderSent: 0, reminderPending: 0 };
    function bucket(map, id) { return id && has(map, id) && id !== '_other' ? id : '_other'; }
    ['day1', 'day2'].forEach(function (day) { cfg.program[day].items.forEach(function (it) { known[it.id] = true; }); });
    regs.forEach(function (r) {
      if (r.status === 'active') {
        src[r.src] = (src[r.src] || 0) + 1;
        byAff[bucket(byAff, r.affiliation)]++;
        byType[bucket(byType, r.participantType)]++;
        if (r.day === '') noDay++;
        if (sentAt.test(r.mailConfirm)) mail.confirmSent++;
        else if (/^ERR/.test(r.mailConfirm)) mail.confirmFailed++;
        else if (r.email && r.mailConfirm === '') mail.confirmPending++;
        if (sentAt.test(r.mailReminder)) mail.reminderSent++;
        else if (r.email && r.mailReminder === '') mail.reminderPending++;
        r.programs.forEach(function (id) { progCount[id] = (has(progCount, id) ? progCount[id] : 0) + 1; });
      }
      var d = r.createdAt.slice(0, 10);
      if (d) { perDay[d] = (perDay[d] || 0) + 1; dates.push(d); }
    });
    hist.forEach(function (h) {
      var d = h.at.slice(0, 10);
      if (!d) return;
      if (h.kind === '취소') { cancelDay[d] = (cancelDay[d] || 0) + 1; dates.push(d); }
      if (h.kind === '복원') { restoreDay[d] = (restoreDay[d] || 0) + 1; dates.push(d); }
    });
    var today = kstDate_();
    dates.sort();
    var start = dates.length ? dates[0] : today;
    var closeDay = isNaN(Date.parse(cfg.closeAt)) ? today : kstDate_(Date.parse(cfg.closeAt));
    var end = closeDay < today ? closeDay : today;
    if (dates.length && dates[dates.length - 1] > end) end = dates[dates.length - 1];
    if (end < start) end = start;
    var daily = [], cum = 0, notes = cfg._dailyNotes || {};
    for (var t = Date.parse(start + 'T00:00:00Z'), stop = Date.parse(end + 'T00:00:00Z'); t <= stop; t += 86400000) {
      var key = new Date(t).toISOString().slice(0, 10);
      var n = perDay[key] || 0, cx = cancelDay[key] || 0, rs = restoreDay[key] || 0;
      cum += n - cx + rs;
      daily.push({ date: key, count: n, canceled: cx, restored: rs, cumulative: cum, note: String(notes[key] || '') });
    }
    var canceled = regs.filter(function (r) { return r.status === 'canceled'; }).length;
    var capOf = function (v) { return cfg.days.filter(function (d) { return d.value === v; })[0].capacity; };
    var vs = readVisitStats_(ss);
    var byProgram = [];
    ['day1', 'day2'].forEach(function (day) {
      cfg.program[day].items.forEach(function (it) {
        byProgram.push({ id: it.id, day: day, ko: it.ko, en: it.en, count: has(progCount, it.id) ? progCount[it.id] : 0 });
      });
    });
    Object.keys(progCount).sort().forEach(function (id) {       // 설정에서 지워진 id
      if (!has(known, id)) byProgram.push({ id: id, day: /^d2-/.test(id) ? 'day2' : 'day1', ko: id, en: id, count: progCount[id], removed: true });
    });
    var ms = cfg._mailStatus || {};
    mail.confirmMail = !!cfg.confirmMail;
    mail.reminderAt = cfg.reminderAt || '';
    mail.materialsUrl = cfg.materialsUrl || '';
    mail.quota = ms.quota == null ? null : ms.quota;
    mail.quotaCheckedAt = ms.checkedAt || null;
    mail.lastRunAt = ms.lastRunAt || null;
    mail.lastError = ms.lastError || null;
    var byDay = { day1: c.by.day1, day2: c.by.day2, both: c.by.both, none: noDay };
    return {
      total: byDay.day1 + byDay.day2 + byDay.both + byDay.none, canceled: canceled, createdTotal: regs.length, byDay: byDay,
      perDate: { d22: c.d22, d23: c.d23 },
      capacity: { d22: capOf('day1'), d23: capOf('day2') },
      daily: daily, bySrc: src, byAff: byAff, byType: byType, byProgram: byProgram, mail: mail, open: cfg.open, closeAt: cfg.closeAt, generatedAt: kstIso_(),
      visits: vs.visits, visitSubmits: vs.submits, conversion: conversionOf_(vs.visits, vs.submits),
      visitsDaily: vs.daily, visitsUpdatedAt: vs.updatedAt
    };
  }, '접수 현황을 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

/* {q, day: all|day1|day2|both|none(미정)|d22|d23, status: active|canceled|all, aff: 소속 id|'', ptype: 참여자 유형 id|'',
    program: 세부 프로그램 id|'',
    sort: 'key:asc|desc'} — admin/js/api.js filterRows 와 같음. q 는 이름·소속·접수번호·이메일·전화번호에 건다 */
function adminFilter_(regs, f) {
  f = f || {};
  var q = String(f.q || '').trim().toLowerCase();
  var qDigits = q.replace(/[^0-9]/g, '');
  var phoneLike = /^[0-9\s\-–.]+$/.test(q);
  var day = f.day || 'all', status = f.status || 'active';
  var aff = String(f.aff || ''), ptype = String(f.ptype || ''), program = String(f.program || '');
  var out = regs.filter(function (r) {
    if (status !== 'all' && r.status !== status) return false;
    if (aff && r.affiliation !== aff) return false;
    if (ptype && r.participantType !== ptype) return false;
    if (program && r.programs.indexOf(program) < 0) return false;
    if (day === 'd22' && r.day !== 'day1' && r.day !== 'both') return false;   // 미정은 어느 날에도 안 든다
    if (day === 'd23' && r.day !== 'day2' && r.day !== 'both') return false;
    if (day === 'none' && r.day !== '') return false;
    if ((day === 'day1' || day === 'day2' || day === 'both') && r.day !== day) return false;
    if (!q) return true;
    if (r.name.toLowerCase().indexOf(q) >= 0 || r.org.toLowerCase().indexOf(q) >= 0 || r.receiptNo.toLowerCase().indexOf(q) >= 0 ||
      r.email.toLowerCase().indexOf(q) >= 0) return true;
    // 전화번호: 숫자·하이픈·공백만 있으면 번호로 본다. 4자리는 뒷자리 일치, 5자리 이상은 부분 일치
    if (!phoneLike || qDigits.length < 4) return false;
    return qDigits.length === 4 ? r.phone.slice(-4) === qDigits : r.phone.indexOf(qDigits) >= 0;
  });
  var parts = String(f.sort || 'createdAt:desc').split(':');
  var key = parts[0], dir = parts[1] === 'asc' ? 1 : -1;
  var allowed = ['receiptNo', 'createdAt', 'updatedAt', 'status', 'name', 'org', 'day', 'lang', 'src', 'consentAt'];
  if (allowed.indexOf(key) < 0) key = 'createdAt';
  var dayOrder = { day1: 0, day2: 1, both: 2 };
  function dayRank(v) { return Object.prototype.hasOwnProperty.call(dayOrder, v) ? dayOrder[v] : 3; }   // 미정은 맨 뒤
  out.sort(function (a, b) {
    var va = a[key], vb = b[key], c;
    if (key === 'day') c = dayRank(va) - dayRank(vb);
    else if (key === 'name' || key === 'org') c = String(va).localeCompare(String(vb), 'ko');
    else c = va < vb ? -1 : va > vb ? 1 : 0;
    if (c === 0) c = a.receiptNo < b.receiptNo ? -1 : 1;
    return c * dir;
  });
  return out;
}

function adminList(f) {
  return adminRun_(function (me, ss) {
    var rows = adminFilter_(readRegs_(ss), f).map(publicRow_);
    return { rows: rows, total: rows.length, generatedAt: kstIso_() };
  }, '신청자 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

function adminFind_(regs, receiptNo) {
  var r = findReg_(regs, 'receiptNo', String(receiptNo || ''));
  if (!r) throw rfwError_('NOT_FOUND', '신청 건을 찾지 못했습니다.');
  return r;
}

/** patch: {name?, affiliation?, participantType?, org?, phone?, email?, day?, programs?} — 관리자는 정원과 무관하게 참석일을 바꿀 수 있다(모의 구현과 같음).
    patch 에 없는 항목은 기존 값을 유지한다. 참석일이나 세부 프로그램이 patch 에 있으면 프로그램을 (새) 참석일 기준으로 다시 검사한다.
    참석일만 바꾸고 programs 를 보내지 않으면 기존 프로그램 중 새 참석일에 맞는 것만 남긴다(미정('')이면 모두 비움). */
function adminUpdate(receiptNo, patch) {
  return adminRun_(function (me, ss) {
    return adminLock_(function () {
      var regs = readRegs_(ss), cfg = readConfig_(ss);
      var r = adminFind_(regs, receiptNo);
      var src = patch && typeof patch === 'object' ? patch : {};
      var next = {}, fields = {};
      if ('name' in src) { var n = String(src.name == null ? '' : src.name).trim(); if (!n || n.length > 40) fields.name = true; else next.name = n; }
      if ('org' in src) { var o = String(src.org == null ? '' : src.org).trim(); if (!o || o.length > 60) fields.org = true; else next.org = o; }
      if ('phone' in src) {
        var p = normPhone_(src.phone);
        if (!RFW_PHONE_RE.test(p)) fields.phone = true;
        else {
          if (regs.some(function (x) { return x !== r && x.phone === p && x.status === 'active'; })) {
            throw rfwError_('DUPLICATE', '같은 휴대전화번호로 신청한 건이 이미 있습니다.');
          }
          next.phone = p;
        }
      }
      // 참석일 '미정'('')으로는 바꿀 수 없다(2026-12-08). 예전 미정 신청은 그대로 두거나 날짜를 고른다
      if ('day' in src) { var dv = normDay_(src.day); if (RFW_DAY_VALUES.indexOf(dv) < 0 || dv === '') fields.day = true; else next.day = dv; }
      if ('affiliation' in src) {
        if (typeof src.affiliation !== 'string' || !idInList_(src.affiliation, cfg.affiliations)) fields.affiliation = true; else next.affiliation = src.affiliation;
      }
      if ('participantType' in src) {
        if (typeof src.participantType !== 'string' || !idInList_(src.participantType, cfg.participantTypes)) fields.participantType = true;
        else next.participantType = src.participantType;
      }
      if ('email' in src) { var e = normEmail_(src.email); if (!emailOk_(e)) fields.email = true; else next.email = e; }
      if (('programs' in src || 'day' in src) && !fields.day) {
        var nd = 'day' in next ? next.day : r.day;
        var fit = {};
        programDays_(cfg, nd).forEach(function (g) { g.ids.forEach(function (id) { fit[id] = true; }); });
        var pr = cleanPrograms_('programs' in src ? src.programs : (r.programs || []).filter(function (id) { return fit[id] === true; }), nd, cfg);
        if (!pr) fields.programs = true; else next.programs = pr;
      }
      if (Object.keys(fields).length) throw rfwError_('VALIDATION', '입력값을 확인해 주시기 바랍니다.', { fields: fields });
      if (r.status === 'canceled') throw rfwError_('CANCELED', '취소된 신청은 복원한 뒤 수정할 수 있습니다.');
      var diff = diffReg_(r, next);
      if (!diff.changed) return publicRow_(r);
      Object.keys(next).forEach(function (k) { r[k] = next[k]; });
      r.updatedAt = kstIso_();
      writeReg_(ss, r);
      appendHistory_(ss, { at: r.updatedAt, receiptNo: r.receiptNo, by: me.email, kind: '수정', before: diff.before, after: diff.after });
      adminLog_(ss, me, '수정', { receiptNo: r.receiptNo });
      return publicRow_(r);
    });
  }, '저장하지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

function adminCancel(receiptNo) {
  return adminRun_(function (me, ss) {
    return adminLock_(function () {
      var r = adminFind_(readRegs_(ss), receiptNo);
      if (r.status === 'canceled') return publicRow_(r);
      r.status = 'canceled';
      r.updatedAt = kstIso_();
      writeReg_(ss, r);
      appendHistory_(ss, { at: r.updatedAt, receiptNo: r.receiptNo, by: me.email, kind: '취소', before: { status: 'active' }, after: { status: 'canceled' } });
      adminLog_(ss, me, '수정', { receiptNo: r.receiptNo, detail: '취소' });
      return publicRow_(r);
    });
  }, '취소 처리하지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

function adminRestore(receiptNo) {
  return adminRun_(function (me, ss) {
    return adminLock_(function () {
      var regs = readRegs_(ss);
      var r = adminFind_(regs, receiptNo);
      if (r.status === 'active') return publicRow_(r);
      if (regs.some(function (x) { return x !== r && x.phone === r.phone && x.status === 'active'; })) {
        throw rfwError_('DUPLICATE', '같은 휴대전화번호로 신청한 다른 건이 있어 복원할 수 없습니다.');
      }
      var cfg = readConfig_(ss), c = countsOf_(regs);
      var c22 = cfg.days[0].capacity, c23 = cfg.days[1].capacity;
      var on22 = r.day === 'day1' || r.day === 'both', on23 = r.day === 'day2' || r.day === 'both';   // 미정은 정원과 무관
      if ((on22 && c22 != null && c.d22 >= c22) || (on23 && c23 != null && c.d23 >= c23)) {
        throw rfwError_('DAY_FULL', '참석일 정원이 가득 차 복원할 수 없습니다. 정원을 늘리거나 참석일을 바꿔 주시기 바랍니다.');
      }
      r.status = 'active';
      r.updatedAt = kstIso_();
      writeReg_(ss, r);
      appendHistory_(ss, { at: r.updatedAt, receiptNo: r.receiptNo, by: me.email, kind: '복원', before: { status: 'canceled' }, after: { status: 'active' } });
      adminLog_(ss, me, '수정', { receiptNo: r.receiptNo, detail: '복원' });
      return publicRow_(r);
    });
  }, '복원하지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

function adminHistory(receiptNo) {
  return adminRun_(function (me, ss) {
    var no = String(receiptNo || '');
    return newestFirst_(readHistory_(ss).filter(function (h) { return h.receiptNo === no; }));
  }, '변경 이력을 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

function adminGetConfig() {
  return adminRun_(function (me, ss) {
    return withRemaining_(readConfig_(ss), readRegs_(ss), true);
  }, '설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

/* 설정 변경 요약 — admin/js/api.js configChanges 와 같은 문장 */
function configChanges_(a, b) {
  var out = [];
  function capIn(cfg, v) { for (var i = 0; i < cfg.days.length; i++) if (cfg.days[i].value === v) return cfg.days[i].capacity; return null; }
  function dt(s) { return s ? s.slice(0, 10).replace(/-/g, '.') + ' ' + s.slice(11, 16) : '없음'; }
  function cap(v) { return v == null ? '없음' : v + '명'; }
  function onoff(v) { return v ? '켜짐' : '꺼짐'; }
  if (!!a.open !== !!b.open) out.push('접수 받기: ' + onoff(a.open) + ' → ' + onoff(b.open));
  if (a.closeAt !== b.closeAt) out.push('마감 일시: ' + dt(a.closeAt) + ' → ' + dt(b.closeAt));
  [['day1', '22일'], ['day2', '23일']].forEach(function (x) {
    var ca = capIn(a, x[0]), cb = capIn(b, x[0]);
    if (ca !== cb) out.push(x[1] + ' 정원: ' + cap(ca) + ' → ' + cap(cb));
  });
  var affLine = affChanges_(a.affiliations || [], b.affiliations || [], '소속');
  if (affLine) out.push(affLine);
  var typeLine = affChanges_(a.participantTypes || [], b.participantTypes || [], '참여자 유형');
  if (typeLine) out.push(typeLine);
  [['day1', '22일'], ['day2', '23일']].forEach(function (x) {
    var ha = a.program[x[0]] || {}, hb = b.program[x[0]] || {};
    var ka = (ha.ko || {}).title || '', kb = (hb.ko || {}).title || '', ea = (ha.en || {}).title || '', eb = (hb.en || {}).title || '';
    if (ka !== kb) out.push('프로그램 제목(' + x[1] + '): ' + (ka || '없음') + ' → ' + (kb || '없음'));
    else if (ea !== eb) out.push('프로그램 제목(' + x[1] + '): 영문 수정');
  });
  [['day1', '22일'], ['day2', '23일']].forEach(function (x) {
    var ia = (a.program[x[0]] || {}).items || [], ib = (b.program[x[0]] || {}).items || [];
    if (JSON.stringify(ia) === JSON.stringify(ib)) return;
    out.push('세부 프로그램(' + x[1] + '): ' + (ia.length !== ib.length ? '항목 ' + ia.length + '개 → ' + ib.length + '개' : '내용 수정'));
  });
  if (!!a.showSpeakers !== !!b.showSpeakers) out.push('연사 이름 공개: ' + onoff(a.showSpeakers) + ' → ' + onoff(b.showSpeakers));
  if (JSON.stringify(a.tagline) !== JSON.stringify(b.tagline)) out.push('태그라인 수정');
  if (JSON.stringify(a.contact) !== JSON.stringify(b.contact)) out.push('문의처 수정');
  var ba = a.benefits || [], bb = b.benefits || [];
  if (JSON.stringify(ba) !== JSON.stringify(bb)) {
    out.push('사전등록 혜택 문구: ' + (ba.length !== bb.length ? ba.length + '개 → ' + bb.length + '개' : '내용 수정'));
  }
  if (!!a.confirmMail !== !!b.confirmMail) out.push('신청 확인 메일: ' + onoff(a.confirmMail) + ' → ' + onoff(b.confirmMail));
  if ((a.reminderAt || '') !== (b.reminderAt || '')) out.push('리마인드 메일 예약: ' + dt(a.reminderAt) + ' → ' + dt(b.reminderAt));
  var ua = a.materialsUrl || '', ub = b.materialsUrl || '';
  if (ua !== ub) out.push('행사 자료 링크: ' + (!ua ? '없음 → 넣음' : !ub ? '지움' : '수정'));
  var sa = readSmsConfig_(a.sms), sb = readSmsConfig_(b.sms);
  if (sa.confirm !== sb.confirm) out.push('신청 확인 문자: ' + onoff(sa.confirm) + ' → ' + onoff(sb.confirm));
  if (sa.noticeAt !== sb.noticeAt) out.push('행사 안내 문자 예약: ' + dt(sa.noticeAt) + ' → ' + dt(sb.noticeAt));
  if (sa.surveyAt.day1 !== sb.surveyAt.day1) out.push('1일차 만족도 조사 발송: ' + dt(sa.surveyAt.day1) + ' → ' + dt(sb.surveyAt.day1));
  if (sa.surveyAt.day2 !== sb.surveyAt.day2) out.push('2일차 만족도 조사 발송: ' + dt(sa.surveyAt.day2) + ' → ' + dt(sb.surveyAt.day2));
  if (sa.surveyCloseAt !== sb.surveyCloseAt) out.push('만족도 조사 응답 마감: ' + dt(sa.surveyCloseAt) + ' → ' + dt(sb.surveyCloseAt));
  return out;
}

/* 소속·참여자 유형 변경 요약 — admin/js/api.js affChanges 와 같은 문장. label = '소속' | '참여자 유형'
   예) 소속: 추가 연구기관 · 이름 수정 외부기관 → 외부 기관 · 순서 변경 */
function affChanges_(aa, ab, label) {
  if (JSON.stringify(aa) === JSON.stringify(ab)) return '';
  function byId(list) { var m = {}; list.forEach(function (x) { m[x.id] = x; }); return m; }
  function has(m, k) { return Object.prototype.hasOwnProperty.call(m, k); }
  var ma = byId(aa), mb = byId(ab), parts = [];
  var added = ab.filter(function (x) { return !has(ma, x.id); }).map(function (x) { return x.ko; });
  var removed = aa.filter(function (x) { return !has(mb, x.id); }).map(function (x) { return x.ko; });
  var renamed = ab.filter(function (x) { return has(ma, x.id) && (ma[x.id].ko !== x.ko || ma[x.id].en !== x.en); }).map(function (x) {
    return ma[x.id].ko !== x.ko ? ma[x.id].ko + ' → ' + x.ko : x.ko + '(영문)';
  });
  var keepA = aa.filter(function (x) { return has(mb, x.id); }).map(function (x) { return x.id; }).join(',');
  var keepB = ab.filter(function (x) { return has(ma, x.id); }).map(function (x) { return x.id; }).join(',');
  if (added.length) parts.push('추가 ' + added.join(', '));
  if (removed.length) parts.push('삭제 ' + removed.join(', '));
  if (renamed.length) parts.push('이름 수정 ' + renamed.join(', '));
  if (keepA !== keepB) parts.push('순서 변경');
  return (label || '소속') + ': ' + (parts.length ? parts.join(' · ') : '내용 수정');
}

/** 화면에서 받은 설정을 저장할 형태로 정리. 형식이 틀리면 VALIDATION. */
function cleanConfig_(cfg, cur) {
  var bad = function () { return rfwError_('VALIDATION', '설정 형식이 올바르지 않습니다.'); };
  if (!cfg || typeof cfg !== 'object' || !Array.isArray(cfg.days) || !cfg.program || typeof cfg.program !== 'object') throw bad();
  if (cfg.closeAt && isNaN(Date.parse(cfg.closeAt))) throw rfwError_('VALIDATION', '마감 일시 형식이 올바르지 않습니다.', { fields: { closeAt: true } });
  function capIn(v) {
    var d = cfg.days.filter(function (x) { return x && x.value === v; })[0];
    if (!d || d.capacity == null || d.capacity === '') return null;
    var n = Number(d.capacity);
    if (!isFinite(n) || n < 0) throw rfwError_('VALIDATION', '정원은 0 이상의 숫자로 입력해 주시기 바랍니다.', { fields: { capacity: true } });
    return Math.floor(n);
  }
  function str(v, max) { return String(v == null ? '' : v).slice(0, max || 200); }
  var progIds = {};
  function items(day) {
    var list = ((cfg.program[day] || {}).items) || [];
    if (!Array.isArray(list) || list.length > 40) throw bad();
    return list.map(function (it) {
      it = it || {};
      var id = String(it.id == null ? '' : it.id).trim();     // 빈 id 는 아래 fillProgramIds_ 가 채운다
      if (id) {
        if (!RFW_PROG_ID_RE.test(id)) throw rfwError_('VALIDATION', '세부 프로그램 ID 형식이 올바르지 않습니다.', { fields: { program: true } });
        if (Object.prototype.hasOwnProperty.call(progIds, id)) throw rfwError_('VALIDATION', '세부 프로그램 ID가 겹칩니다. 새로고침한 뒤 다시 저장해 주시기 바랍니다.', { fields: { program: true } });
        progIds[id] = true;
      }
      return { time: str(it.time, 40), ko: str(it.ko), en: str(it.en), place: str(it.place, 80), placeEn: str(it.placeEn, 80),
        highlight: !!it.highlight, speaker: str(it.speaker), id: id };
    });
  }
  /* 소속·참여자 유형: 1~20개, id 는 영문 소문자·숫자·-·_ 1~20자로 서로 다르게('_other' 는 집계용이라 안 됨),
     국문 이름 1~30자, 영문 이름 60자 이내. 없으면 지금 값 유지 */
  function idList(key, label) {
    if (cfg[key] == null) return clone_(cur[key]);
    var badList = function () {
      var f = {}; f[key] = true;
      return rfwError_('VALIDATION', label + '을 확인해 주시기 바랍니다. 1~20개, 국문 이름은 1~30자, 영문 이름은 60자까지입니다.', { fields: f });
    };
    var list = cfg[key];
    if (!Array.isArray(list) || list.length < 1 || list.length > 20) throw badList();
    var seen = {};
    return list.map(function (a) {
      if (!a || typeof a !== 'object') throw badList();
      var id = String(a.id == null ? '' : a.id).trim(), ko = String(a.ko == null ? '' : a.ko).trim(), en = String(a.en == null ? '' : a.en).trim();
      if (!/^[a-z0-9_-]{1,20}$/.test(id) || id === '_other' || Object.prototype.hasOwnProperty.call(seen, id)) throw badList();
      if (!ko || ko.length > 30 || en.length > 60) throw badList();
      seen[id] = true;
      return { id: id, ko: ko, en: en };
    });
  }
  /* 사전등록 혜택: 0~5개, 국문 1~80자, 영문 160자 이내, 아이콘 doc·gift·빈 값. 없으면 지금 값 유지 */
  function benefits() {
    if (cfg.benefits == null) return clone_(cur.benefits);
    var badB = function () {
      return rfwError_('VALIDATION', '사전등록 혜택 문구를 확인해 주시기 바랍니다. 5개까지, 국문은 1~80자, 영문은 160자까지입니다.', { fields: { benefits: true } });
    };
    if (!Array.isArray(cfg.benefits) || cfg.benefits.length > 5) throw badB();
    return cfg.benefits.map(function (b) {
      if (!b || typeof b !== 'object') throw badB();
      var ko = String(b.ko == null ? '' : b.ko).trim(), en = String(b.en == null ? '' : b.en).trim();
      var icon = b.icon == null ? '' : b.icon;
      if (!ko || ko.length > 80 || en.length > 160 || (icon !== '' && RFW_BENEFIT_ICONS.indexOf(icon) < 0)) throw badB();
      return { ko: ko, en: en, icon: icon };
    });
  }
  function confirmMail() {
    if (cfg.confirmMail == null) return !!cur.confirmMail;
    if (typeof cfg.confirmMail !== 'boolean') throw rfwError_('VALIDATION', '신청 확인 메일 설정을 확인해 주시기 바랍니다.', { fields: { confirmMail: true } });
    return cfg.confirmMail;
  }
  /* 리마인드 예약: '' 또는 날짜로 읽히는 값 → '+09:00' ISO 로 맞춰 저장 */
  function reminderAt() {
    if (cfg.reminderAt == null) return cur.reminderAt || '';
    var v = String(cfg.reminderAt).trim();
    if (!v) return '';
    var t = Date.parse(v);
    if (isNaN(t)) throw rfwError_('VALIDATION', '리마인드 메일 발송 시각을 확인해 주시기 바랍니다.', { fields: { reminderAt: true } });
    return kstIso_(t);
  }
  function materialsUrl() {
    if (cfg.materialsUrl == null) return cur.materialsUrl || '';
    var v = String(cfg.materialsUrl).trim();
    if (v && (!/^https:\/\//.test(v) || v.length > 500 || /\s/.test(v))) {
      throw rfwError_('VALIDATION', '행사 자료 링크는 https:// 로 시작하는 주소(500자까지)로 넣어 주시기 바랍니다.', { fields: { materialsUrl: true } });
    }
    return v;
  }
  /* 문자 설정: 시각은 '' 또는 날짜로 읽히는 값 → '+09:00' ISO. 응답 마감은 두 발송 시각보다 뒤 */
  function sms() {
    var curS = readSmsConfig_(cur.sms), src = cfg.sms && typeof cfg.sms === 'object' ? cfg.sms : {};
    function when(v, old, field, label) {
      if (v == null) return old || '';
      var s = String(v).trim();
      if (!s) return '';
      var t = Date.parse(s);
      if (isNaN(t)) { var f = {}; f[field] = true; throw rfwError_('VALIDATION', label + '을(를) 확인해 주시기 바랍니다.', { fields: f }); }
      return kstIso_(t);
    }
    if (src.confirm != null && typeof src.confirm !== 'boolean') throw rfwError_('VALIDATION', '신청 확인 문자 설정을 확인해 주시기 바랍니다.', { fields: { smsConfirm: true } });
    var at = src.surveyAt && typeof src.surveyAt === 'object' ? src.surveyAt : {};
    var out = {
      confirm: src.confirm == null ? curS.confirm : src.confirm,
      noticeAt: when(src.noticeAt, curS.noticeAt, 'smsNoticeAt', '행사 안내 문자 발송 시각'),
      surveyAt: {
        day1: when(at.day1, curS.surveyAt.day1, 'surveyAt1', '1일차 만족도 조사 발송 시각'),
        day2: when(at.day2, curS.surveyAt.day2, 'surveyAt2', '2일차 만족도 조사 발송 시각')
      },
      surveyCloseAt: when(src.surveyCloseAt, curS.surveyCloseAt, 'surveyCloseAt', '만족도 조사 응답 마감')
    };
    var close = Date.parse(out.surveyCloseAt);
    [out.surveyAt.day1, out.surveyAt.day2].forEach(function (v) {
      if (v && out.surveyCloseAt && Date.parse(v) >= close) throw rfwError_('VALIDATION', '만족도 조사 응답 마감은 발송 시각보다 뒤여야 합니다.', { fields: { surveyCloseAt: true } });
    });
    return out;
  }
  function hdr(day, lang) {
    var h = ((cfg.program[day] || {})[lang]) || cur.program[day][lang] || {};
    return { title: str(h.title, 80), date: str(h.date, 20), dow: str(h.dow, 10) };
  }
  return fillProgramIds_({
    open: !!cfg.open,
    closeAt: str(cfg.closeAt || cur.closeAt, 40),
    showSpeakers: !!cfg.showSpeakers,
    tagline: cfg.tagline && typeof cfg.tagline === 'object' ? cfg.tagline : cur.tagline,
    days: [
      { value: 'day1', capacity: capIn('day1'), remaining: null },
      { value: 'day2', capacity: capIn('day2'), remaining: null },
      { value: 'both', capacity: null, remaining: null }
    ],
    affiliations: idList('affiliations', '소속'),
    participantTypes: idList('participantTypes', '참여자 유형'),
    benefits: benefits(),
    confirmMail: confirmMail(),
    program: {
      day1: { ko: hdr('day1', 'ko'), en: hdr('day1', 'en'), items: items('day1') },
      day2: { ko: hdr('day2', 'ko'), en: hdr('day2', 'en'), items: items('day2') }
    },
    contact: { phone: str((cfg.contact || {}).phone, 40), email: str((cfg.contact || {}).email, 80) },
    privacyUrl: str(cfg.privacyUrl == null ? cur.privacyUrl : cfg.privacyUrl, 300),
    reminderAt: reminderAt(),
    materialsUrl: materialsUrl(),
    sms: sms()
  });
}

function adminSaveConfig(cfg) {
  return adminRun_(function (me, ss) {
    return adminLock_(function () {
      var cur = readConfig_(ss);
      var next = cleanConfig_(cfg, cur);
      var changes = configChanges_(cur, next);
      writeConfig_(ss, next, false);
      if (changes.length) adminLog_(ss, me, '설정변경', { changes: changes });
      return withRemaining_(next, readRegs_(ss), true);
    });
  }, '설정을 저장하지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

/** kind: xlsx | csv | badge | stats | statsXlsx. 기록을 먼저 남기고, 남기지 못하면 파일용 행을 주지 않는다.
    명단 내보내기면 전체 번호(하이픈)가 든 행을 돌려준다. */
function adminLogExport(kind, filter) {
  return adminRun_(function (me, ss) {
    var kinds = ['xlsx', 'csv', 'badge', 'stats', 'statsXlsx'];   // 'report'·'survey' 기록은 각 자료 함수가 직접 남긴다
    if (kinds.indexOf(kind) < 0) throw rfwError_('VALIDATION', '내보내기 종류를 확인해 주시기 바랍니다.');
    var isStats = kind === 'stats' || kind === 'statsXlsx';
    var rows = isStats ? [] : adminFilter_(readRegs_(ss), filter);
    if (kind === 'badge') rows = rows.filter(function (r) { return r.status === 'active'; });
    var full = rows.map(function (r) { var o = publicRow_(r); o.phone = hyphenPhone_(r.phone); return o; });
    var entry = adminLog_(ss, me, '내보내기', {
      kind: kind, filterText: String((filter && filter.label) || (isStats ? '접수 통계' : '전체')).slice(0, 200), count: full.length
    });
    return { entry: entry, rows: full };
  }, '내보내기 기록을 남기지 못해 파일을 만들지 않았습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

function adminExportLog() {
  return adminRun_(function (me, ss) { return readAdminLog_(ss, '내보내기'); }, '내보내기 기록을 불러오지 못했습니다.');
}
function adminConfigLog() {
  return adminRun_(function (me, ss) { return readAdminLog_(ss, '설정변경'); }, '설정 변경 기록을 불러오지 못했습니다.');
}
function adminAccessLog() {
  return adminRun_(function (me, ss) { return readAdminLog_(ss, '로그인'); }, '로그인 기록을 불러오지 못했습니다.');
}

/* ================= 현황 보고 (2026-12-07) — gas/shared/Report.gs =================
   시점 줄은 api 프로젝트 reportJobs 가 매일 10:00·17:00 에 남긴다. 관리자 화면은 목록·수시 만들기·내려받기 자료만 받고 엑셀은 브라우저가 만든다. */
/** 목록 항목. ctx = {idx, regs, hist} — diff·todayNew 는 사람 기준(재신청은 새 사람으로 세지 않음, Report.gs) */
function reportItem_(reports, r, ctx) {
  var p = reportPrev_(reports, r), st = reportPeopleStats_(ctx.idx, ctx.regs, ctx.hist, r.at, p ? p.at : '');
  return { at: r.at, kind: r.kind, madeAt: r.madeAt, by: r.by, total: r.total, label: reportLabel_(r),
    prevAt: p ? p.at : '', diff: st.diff, todayNew: st.todayNew };
}
function reportCtx_(ss) { var regs = readRegs_(ss); return { regs: regs, hist: readHistory_(ss), idx: reportPeopleIndex_(regs) }; }

/** 시점 목록 (최근 순) */
function adminReportList() {
  return adminRun_(function (me, ss) {
    var reps = readReports_(ss), ctx = reportCtx_(ss);
    return reps.map(function (r) { return reportItem_(reps, r, ctx); }).reverse();
  }, '현황 보고서 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

/** '지금 기준으로 만들기' — 지금 시각의 '수시' 줄. 1분 안에 다시 누르면 방금 만든 것을 돌려준다. */
function adminReportMake() {
  return adminRun_(function (me, ss) {
    return adminLock_(function () {
      var reps = readReports_(ss), now = Date.now(), last = null;
      reps.forEach(function (r) { if (r.kind === '수시' && (!last || r.madeAt > last.madeAt)) last = r; });
      if (!(last && now - Date.parse(last.madeAt) < REPORT_MANUAL_GAP_MS)) {
        var made = writeReports_(ss, [{ at: kstIso_(now), kind: '수시' }], me.email, readRegs_(ss), readHistory_(ss))[0];
        reps = readReports_(ss);
        last = reps.filter(function (r) { return r.kind === '수시' && r.at === made.at; }).pop();
      }
      return reportItem_(reps, last, reportCtx_(ss));
    });
  }, '현황 보고서를 만들지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

/** 내려받기 자료. 이름·소속은 지금 신청 행에서 붙인다. 내보내기 기록(kind 'report')을 남기고, 남기지 못하면 자료를 주지 않는다. */
function adminReportData(at, kind) {
  return adminRun_(function (me, ss) {
    var reps = readReports_(ss), rep = null;
    reps.forEach(function (r) { if (r.at === String(at || '') && r.kind === String(kind || '')) rep = r; });
    if (!rep) throw rfwError_('NOT_FOUND', '그 시점 보고서를 찾지 못했습니다. 새로고침해 주시기 바랍니다.');
    var list = readReportList_(ss, rep._row), prev = reportPrev_(reps, rep);
    var pick = function (r) { return { at: r.at, kind: r.kind, total: r.total, summary: r.summary }; };
    var trend = reps.filter(function (r) { return r.kind !== '수시' && r.at <= rep.at; }).map(pick);
    if (rep.kind === '수시') trend.push(pick(rep));
    var ctx = reportCtx_(ss), byNo = {};
    ctx.regs.forEach(function (r) { byNo[r.receiptNo] = r; });
    var stats = reportPeopleStats_(ctx.idx, ctx.regs, ctx.hist, rep.at, prev ? prev.at : '');
    var people = list.map(function (s) {  // 명단 순서 = 그 시각 신청일시 순
      var r = byNo[s.receiptNo] || {};
      return { receiptNo: s.receiptNo, createdAt: r.createdAt || '', name: r.name || '', affiliation: r.affiliation || '', org: r.org || '',
        day: s.day, programs: s.programs, participantType: s.participantType };
    });
    var cfg = readConfig_(ss), programs = [];
    ['day1', 'day2'].forEach(function (dk) {
      ((cfg.program[dk] || {}).items || []).forEach(function (it) { programs.push({ id: it.id, day: dk, time: it.time || '', ko: it.ko || '', place: it.place || '' }); });
    });
    var entry = adminLog_(ss, me, '내보내기', { kind: 'report', filterText: '현황 보고서 · ' + reportLabel_(rep), count: people.length });
    return { report: { at: rep.at, kind: rep.kind, madeAt: rep.madeAt, by: rep.by, total: rep.total, summary: rep.summary, label: reportLabel_(rep) },
      prev: prev ? { at: prev.at, kind: prev.kind, total: prev.total, summary: prev.summary, label: reportLabel_(prev) } : null,
      stats: stats, trend: trend, people: people, programs: programs,
      participantTypes: (cfg.participantTypes || []).map(function (t) { return { id: t.id, ko: t.ko }; }),
      affiliations: (cfg.affiliations || []).map(function (a) { return { id: a.id, ko: a.ko }; }), entry: entry };
  }, '현황 보고서 자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

/* ================= 문자 · 만족도 조사 (2026-12-09) — gas/shared/Survey.gs =================
   발송은 api 프로젝트(smsJobs)가 한다. 관리자 화면은 현황을 읽고, 재발송은 '문자요청' 탭에 요청만 남긴다(5분 안에 api 가 보냄). */
function surveyCost_(list) {
  return list.reduce(function (sum, x) { return sum + SMS_PRICE[smsType_(surveySmsText_('ABCDEF', x.lang))]; }, 0);
}
function surveyDayStatus_(ss, day, ctx) {
  var sms = ctx.cfg.sms, ts = ctx.targets.filter(function (t) { return t.day === day; });
  var isErr = function (v) { return /^ERR/.test(v || ''); };
  var last = '';
  ts.forEach(function (t) { [t.sentAt, t.resentAt].forEach(function (v) { if (v && !isErr(v) && v > last) last = v; }); });
  var pending = ctx.reqs.some(function (q) { return q.day === day && q.status === '대기'; });
  var non = ts.filter(function (t) { var r = ctx.byNo[t.receiptNo]; return t.sentAt && !t.done && r && r.status === 'active'; }).map(function (t) {
    var r = ctx.byNo[t.receiptNo];
    return { receiptNo: t.receiptNo, name: r.name, affiliation: r.affiliation, org: r.org, participantType: r.participantType, lang: t.lang,
      sentAt: isErr(t.sentAt) ? '' : t.sentAt, resentAt: isErr(t.resentAt) ? '' : t.resentAt, failed: isErr(t.sentAt) && !t.resentAt };
  });
  var planned = ts.length || activeRegs_(ctx.regs).filter(function (r) { return surveyDayHas_(r.day, day) && r.phone; }).length;
  var chk = surveyResendCheck_(sms, day, ctx.now, last, pending);
  if (chk.ok && !non.length) chk = { ok: false, reason: '다시 보낼 미응답자가 없습니다.' };
  return {
    day: day, scheduledAt: sms.surveyAt[day] || '', targets: planned, made: ts.length,
    sent: ts.filter(function (t) { return t.sentAt && !isErr(t.sentAt); }).length,
    failed: ts.filter(function (t) { return isErr(t.sentAt); }).length,
    responded: ts.filter(function (t) { return t.done; }).length,
    lastSentAt: last, nonResponders: non,
    resend: { ok: chk.ok, reason: chk.reason, pending: pending, count: non.length, estCost: surveyCost_(non) },
    requests: ctx.reqs.filter(function (q) { return q.day === day; }).map(function (q) {
      return { at: q.at, by: q.by, status: q.status, doneAt: q.doneAt, count: q.count };
    }).reverse()
  };
}
function surveyCtx_(ss) {
  var regs = readRegs_(ss), byNo = {};
  regs.forEach(function (r) { byNo[r.receiptNo] = r; });
  return { cfg: readConfig_(ss), regs: regs, byNo: byNo, targets: readSurveyTargets_(ss), reqs: readSmsRequests_(ss), now: Date.now() };
}

/** 문자 · 만족도 조사 현황 */
function adminSurveyStatus() {
  return adminRun_(function (me, ss) {
    var ctx = surveyCtx_(ss), sms = ctx.cfg.sms, log = readSmsLog_(ss);
    var cnt = function (kind) {
      var o = { sent: 0, failed: 0 };
      log.forEach(function (l) { if (l.kind === kind) { if (l.result === 'OK') o.sent++; else o.failed++; } });
      return o;
    };
    var noticed = {};
    log.forEach(function (l) { if (l.kind === 'notice') noticed[l.receiptNo] = true; });
    var notice = cnt('notice');
    notice.at = sms.noticeAt || '';
    notice.pending = activeRegs_(ctx.regs).filter(function (r) { return r.day && r.phone && !noticed[r.receiptNo]; }).length;
    var confirm = cnt('confirm');
    confirm.on = !!sms.confirm;
    return {
      sms: { status: ctx.cfg._smsStatus || null, confirm: confirm, link: cnt('link'), notice: notice, surveyCloseAt: sms.surveyCloseAt || '' },
      days: ['day1', 'day2'].map(function (d) { return surveyDayStatus_(ss, d, ctx); }),
      generatedAt: kstIso_()
    };
  }, '문자·만족도 조사 현황을 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

/** 미응답자에게 다시 보내기 — '문자요청' 탭에 요청을 남긴다(api smsJobs 가 5분 안에 보낸다) */
function adminSurveyResend(day) {
  return adminRun_(function (me, ss) {
    if (day !== 'day1' && day !== 'day2') throw rfwError_('VALIDATION', '날짜를 확인해 주시기 바랍니다.');
    return adminLock_(function () {
      var st = surveyDayStatus_(ss, day, surveyCtx_(ss));
      if (!st.resend.ok) throw rfwError_('VALIDATION', st.resend.reason);
      smsSheet_(ss, SMS_REQUEST_SHEET, SMS_REQUEST_HEADERS).appendRow([kstIso_(), safeCell_(me.email), 'surveyResend', day, '대기', '', '']);
      adminLog_(ss, me, '문자재발송', { day: day, count: st.resend.count });
      return { queued: true, day: day, count: st.resend.count, estCost: st.resend.estCost };
    });
  }, '재발송을 요청하지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

/** 결과 엑셀 자료: 그날 익명 응답 + 문항 · 프로그램 이름 + 응답 현황. 내보내기 기록(kind 'survey')을 남긴다 */
function adminSurveyResults(day) {
  return adminRun_(function (me, ss) {
    if (day !== 'day1' && day !== 'day2') throw rfwError_('VALIDATION', '날짜를 확인해 주시기 바랍니다.');
    var ctx = surveyCtx_(ss), st = surveyDayStatus_(ss, day, ctx), def = SURVEY_DEF[day];
    var answers = readSurveyAnswers_(ss).filter(function (a) { return a.day === day; })
      .map(function (a) { return { lang: a.lang, q1: a.q1, q2: a.q2, q3: a.q3, q4: a.q4 }; });
    var entry = adminLog_(ss, me, '내보내기', { kind: 'survey', filterText: '만족도 조사 결과 · ' + (day === 'day1' ? '1일차' : '2일차'), count: answers.length });
    return {
      day: day, title: def.title.ko, date: def.date,
      questions: { q1: SURVEY_QUESTIONS.q1.ko, q2: SURVEY_QUESTIONS.q2.ko, q3: SURVEY_QUESTIONS.q3.ko, q4: SURVEY_QUESTIONS.q4.ko },
      programs: def.programs.map(function (x) { return { id: x.id, label: x.ko }; }),
      scale: { sat: SURVEY_SCALE.sat.ko, again: SURVEY_SCALE.again.ko, na: SURVEY_SCALE.na.ko },
      targets: st.targets, sent: st.sent, responded: st.responded, answers: answers, entry: entry
    };
  }, '만족도 조사 결과를 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
}

/* ================= 운영 (편집기에서 실행) ================= */
/** 스크립트 속성을 확인만 한다. 문제가 있으면 한국어로 알려 주고 멈춘다. */
function setup() {
  var problems = [];
  if (!prop_('SHEET_ID')) problems.push('SHEET_ID 가 비어 있습니다. 접수 DB 스프레드시트 주소의 /d/ 와 /edit 사이 값을 넣어 주시기 바랍니다.');
  var list = adminAllowlist_();
  if (!Object.keys(list).length) problems.push('ADMIN_EMAILS 가 비어 있습니다. 관리자 구글 계정을 쉼표로 구분해 넣어 주시기 바랍니다.');
  // 이 함수도 웹앱에서 google.script.run 으로 불릴 수 있으므로 명단이 있으면 명단 안 계정만 실행
  else if (!adminMe_()) throw new Error('관리자 명단(ADMIN_EMAILS)에 있는 계정으로 실행해 주시기 바랍니다.');
  if (!problems.length) {
    var ss = rfwSpreadsheet_();
    Object.keys(RFW_HEADERS).forEach(function (name) {
      if (!ss.getSheetByName(name)) problems.push("'" + name + "' 탭이 없습니다. api 프로젝트에서 setup() 을 먼저 실행해 주시기 바랍니다.");
    });
  }
  if (problems.length) throw new Error('설정을 확인해 주시기 바랍니다.\n- ' + problems.join('\n- '));

  Logger.log('설정이 맞습니다. 관리자 ' + Object.keys(list).length + '명: ' + Object.keys(list).join(', '));
  return 'ok';
}

/** 보유 기간 만료 후 개인정보 파기 (편집기에서 수동 실행).
    이름·세부 소속·휴대전화번호·이메일·토큰을 비우고 접수번호·일시·상태·참석일·언어·유입경로·소속·참여자 유형·세부 프로그램·
    메일 칸(확인메일·리마인드메일)은 통계용으로 남긴다. 변경이력의 이름·세부 소속·번호·이메일 변경 내용도 지운다. 되돌릴 수 없으므로 두 겹으로 막는다:
    1) 실행 계정이 ADMIN_EMAILS 에 있어야 하고 2) 스크립트 속성 PURGE_CONFIRM = YES 일 때만 실행(실행 후 자동 삭제).
    백업 사본·드라이브 휴지통·내보낸 파일은 따로 지워야 한다. */
function purgePersonalData() {
  var me = adminMe_();
  if (!me) throw new Error('관리자 명단에 있는 계정으로 실행해 주시기 바랍니다.');
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('PURGE_CONFIRM') !== 'YES') {
    throw new Error('파기하려면 스크립트 속성 PURGE_CONFIRM 에 YES 를 넣고 다시 실행해 주시기 바랍니다. (되돌릴 수 없습니다)');
  }
  props.deleteProperty('PURGE_CONFIRM');
  var ss = rfwSpreadsheet_();
  var result = adminLock_(function () {
    var sh = sheet_(ss, RFW_SHEET.REG);
    var rows = dataRows_(sh, REG_DATA_WIDTH), n = 0;    // 메일 칸 앞까지만 읽고 쓴다(메일 칸은 그대로)
    rows.forEach(function (row) {
      if (!String(row[REG_COL.receiptNo]).trim()) return;
      row[REG_COL.name] = ''; row[REG_COL.org] = ''; row[REG_COL.phone] = ''; row[REG_COL.email] = ''; row[REG_COL.token] = '';
      n++;
    });
    if (rows.length) sh.getRange(2, 1, rows.length, REG_DATA_WIDTH).setValues(rows);

    var hsh = sheet_(ss, RFW_SHEET.HIST);
    var hrows = dataRows_(hsh, 6), hn = 0;
    hrows.forEach(function (row) {
      [4, 5].forEach(function (i) {
        var o = jsonParse_(cellStr_(row[i]), null);
        if (!o || typeof o !== 'object') return;
        var touched = false;
        ['name', 'org', 'phone', 'email'].forEach(function (k) { if (k in o) { delete o[k]; touched = true; } });
        if (touched) { row[i] = JSON.stringify(o); hn++; }
      });
    });
    if (hrows.length) hsh.getRange(2, 1, hrows.length, 6).setValues(hrows);
    return { rows: n, historyCells: hn };
  });
  adminLog_(ss, me, '파기', { count: result.rows, detail: '이름·세부 소속·휴대전화번호·이메일·토큰 파기, 변경이력 ' + result.historyCells + '칸 정리' });
  Logger.log('파기했습니다: 신청 ' + result.rows + '건, 변경이력 ' + result.historyCells + '칸');
  return result;
}
