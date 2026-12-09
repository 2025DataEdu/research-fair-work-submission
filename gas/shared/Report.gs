/* 사전접수 현황 보고 (2026-12-07) — docs/api.md '현황 보고'.
   매일 10:00 · 17:00(KST) 시점마다 '그 시각'의 유효 신청 상태를 '현황보고' 탭에 한 줄로 남긴다.
   - api 프로젝트 reportJobs(5분마다)가 지난 시점 중 아직 없는 것을 만든다. 정시에서 2시간 안이면 '정기', 늦게 만든 것은 '소급'.
     그 시각의 상태는 지금 신청 행에서 그 시각 뒤의 변경이력(수정·취소·복원)을 거꾸로 되돌려 계산하므로, 몇 분 늦게 돌아도 정시 기준이다.
   - 관리자 화면 '지금 기준으로 만들기'는 같은 함수로 '수시' 줄을 남긴다(admin 프로젝트).
   - 줄에는 이름·연락처를 넣지 않는다: 접수번호 · 참석일 · 세부 프로그램 · 참여자 유형만(파기 뒤에도 남기는 통계 칸과 같은 범위).
     엑셀의 이름·소속은 관리자 화면이 내려받을 때 지금 신청 행에서 붙인다. 엑셀은 관리자 화면(브라우저)이 만든다.
   탭 열: 기준시각 | 구분 | 만든시각 | 만든사람 | 유효신청 | 집계(JSON) | 명단1~4(JSON 조각, 칸당 45,000자) */

var REPORT_SHEET = '현황보고';
var REPORT_HEADERS = ['기준시각', '구분', '만든시각', '만든사람', '유효신청', '집계', '명단1', '명단2', '명단3', '명단4'];
var REPORT_HOURS = [10, 17];                                   // 시점 (KST 정시)
var REPORT_FROM = '2026-12-01T17:00:00+09:00';                 // 첫 시점 (12/1 접수 오픈)
var REPORT_UNTIL = '2026-12-23T17:00:00+09:00';                // 마지막 시점 (행사 마지막 날)
var REPORT_ON_TIME_MS = 2 * 3600000;                           // 정시에서 이 안에 만들면 '정기', 넘으면 '소급'
var REPORT_CHUNK = 45000;                                      // 시트 칸 한도 50,000자 아래
var REPORT_MANUAL_GAP_MS = 60000;                              // '수시'는 1분 안에 다시 누르면 새로 만들지 않는다

/** 탭이 없으면 만든다(글자 서식 고정). 탭 객체를 돌려준다. */
function reportSheet_(ss) {
  var sh = ss.getSheetByName(REPORT_SHEET);
  if (!sh) {
    sh = ss.insertSheet(REPORT_SHEET);
    sh.getRange(1, 1, sh.getMaxRows(), REPORT_HEADERS.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, REPORT_HEADERS.length).setValues([REPORT_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

/** fromIso ~ toMs 사이(양끝 포함)의 시점 ISO 목록, 오래된 것 먼저 */
function reportSlots_(fromIso, toMs) {
  var out = [], from = Date.parse(fromIso), day = Date.parse(fromIso.slice(0, 10) + 'T00:00:00+09:00');
  for (var d = day; d <= toMs; d += 86400000) {
    REPORT_HOURS.forEach(function (h) {
      var t = d + h * 3600000;
      if (t >= from && t <= toMs) out.push(kstIso_(t));
    });
  }
  return out;
}

/** 그 시각(atIso)의 유효 신청 [{receiptNo, createdAt, day, programs, participantType}] — 신청일시 순.
    지금 행에서 atIso 뒤의 변경이력을 최근 것부터 되돌린다: 취소 → 신청, 복원 → 취소, 수정 → 변경 전 값(참석일·세부 프로그램·참여자 유형). */
function regsAt_(regs, hist, atIso) {
  var t = Date.parse(atIso), by = {};
  regs.forEach(function (r) {
    by[r.receiptNo] = { receiptNo: r.receiptNo, createdAt: r.createdAt, status: r.status, day: r.day || '',
      programs: (r.programs || []).slice(), participantType: r.participantType || '' };
  });
  for (var i = hist.length - 1; i >= 0; i--) {
    var h = hist[i], s = by[h.receiptNo];
    if (!s || !(Date.parse(h.at) > t)) continue;
    if (h.kind === '취소') s.status = 'active';
    else if (h.kind === '복원') s.status = 'canceled';
    else if (h.kind === '수정') {
      var b = h.before || {};
      if ('day' in b) s.day = b.day === '미정' ? '' : String(b.day || '');
      if ('programs' in b) s.programs = String(b.programs || '').split(',').map(function (x) { return x.trim(); }).filter(String);
      if ('participantType' in b) s.participantType = String(b.participantType || '');
    }
  }
  return Object.keys(by).map(function (k) { return by[k]; })
    .filter(function (s) { return s.status === 'active' && s.createdAt && Date.parse(s.createdAt) <= t; })
    .sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : (a.receiptNo < b.receiptNo ? -1 : 1); })
    .map(function (s) { return { receiptNo: s.receiptNo, createdAt: s.createdAt, day: s.day, programs: s.programs, participantType: s.participantType }; });
}

/** 명단 → 집계 {total, days:{day1,day2,both,none}, programs:{id:n}, noProgram, types:{id:n}} */
function reportSummary_(list) {
  var out = { total: list.length, days: { day1: 0, day2: 0, both: 0, none: 0 }, programs: {}, noProgram: 0, types: {} };
  list.forEach(function (s) {
    out.days[s.day && out.days[s.day] != null ? s.day : 'none']++;
    if (!s.programs.length) out.noProgram++;
    s.programs.forEach(function (p) { out.programs[p] = (out.programs[p] || 0) + 1; });
    var ty = s.participantType || '';
    out.types[ty] = (out.types[ty] || 0) + 1;
  });
  return out;
}

/* 명단 칸: [[접수번호, 참석일, '세부1|세부2', 참여자유형], …] JSON 을 45,000자씩 나눠 4칸까지(약 3,900명).
   신청일시는 바뀌지 않으므로 넣지 않는다(내려받을 때 신청 행에서 붙인다). */
function reportEncode_(list) {
  var s = JSON.stringify(list.map(function (x) { return [x.receiptNo, x.day, x.programs.join('|'), x.participantType]; }));
  var parts = [];
  for (var i = 0; i < s.length; i += REPORT_CHUNK) parts.push(s.slice(i, i + REPORT_CHUNK));
  if (parts.length > 4) throw new Error('현황보고 명단이 너무 큽니다(' + s.length + '자). 개발팀에 알려 주시기 바랍니다.');
  while (parts.length < 4) parts.push('');
  return parts;
}
function reportDecode_(cells) {
  var arr = jsonParse_(cells.join(''), []);
  return (Array.isArray(arr) ? arr : []).map(function (x) {
    return { receiptNo: String(x[0] || ''), day: String(x[1] || ''), programs: String(x[2] || '').split('|').filter(String), participantType: String(x[3] || '') };
  });
}

/** '현황보고' 탭 → [{at, kind, madeAt, by, total, summary, _row}] 오래된 것 먼저(기준시각 순). 명단은 읽지 않는다. */
function readReports_(ss) {
  var sh = ss.getSheetByName(REPORT_SHEET);
  if (!sh) return [];
  return dataRows_(sh, 6).map(function (row, i) {
    return { _row: i + 2, at: cellIso_(row[0]), kind: cellStr_(row[1]), madeAt: cellIso_(row[2]), by: cellStr_(row[3]),
      total: Number(row[4]) || 0, summary: jsonParse_(cellStr_(row[5]), null) };
  }).filter(function (r) { return r.at && r.summary; })
    .sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : a._row - b._row; });
}
/** 한 줄의 명단 */
function readReportList_(ss, row) {
  var cells = reportSheet_(ss).getRange(row, 7, 1, 4).getValues()[0].map(cellStr_);
  return reportDecode_(cells);
}

/** 시점 줄들을 한 번에 붙인다. items: [{at, kind}] — regs·hist 는 지금 값. 만든 줄 [{at, kind, total, summary}] */
function writeReports_(ss, items, by, regs, hist) {
  if (!items.length) return [];
  var sh = reportSheet_(ss), madeAt = kstIso_(), rows = [], out = [];
  items.forEach(function (it) {
    var list = regsAt_(regs, hist, it.at), sum = reportSummary_(list);
    rows.push([it.at, it.kind, madeAt, safeCell_(by), String(list.length), JSON.stringify(sum)].concat(reportEncode_(list)));
    out.push({ at: it.at, kind: it.kind, madeAt: madeAt, by: by, total: list.length, summary: sum });
  });
  // appendRow 는 한 줄씩 원자적으로 붙는다 — api(정기)와 admin(수시)은 잠금을 공유하지 않아 getLastRow 로 자리를 잡으면 겹칠 수 있다
  rows.forEach(function (row) { sh.appendRow(row); });
  return out;
}

/** 정기 시점 작업 (api 프로젝트 reportJobs 가 5분마다). 지난 시점 중 아직 없는 것을 모두 만든다 — 처음 켤 때는 12/1 부터 소급.
    nowMs: 테스트용. {made, slots} */
function runReportJobs_(nowMs) {
  nowMs = nowMs == null ? Date.now() : nowMs;
  var slots = reportSlots_(REPORT_FROM, Math.min(nowMs, Date.parse(REPORT_UNTIL)));
  if (!slots.length) return { made: 0, slots: 0 };
  // 5분마다 돈다 — 마지막 시점을 이미 만들었으면 시트를 열지 않고 끝낸다(트리거 하루 실행 시간 아끼기)
  var props = PropertiesService.getScriptProperties(), latest = slots[slots.length - 1];
  if (props.getProperty('REPORT_DONE') === latest) return { made: 0, slots: slots.length };
  var ss = rfwSpreadsheet_();
  var have = {};
  readReports_(ss).forEach(function (r) { if (r.kind !== '수시') have[r.at] = true; });
  var missing = slots.filter(function (s) { return !have[s]; });
  if (!missing.length) { props.setProperty('REPORT_DONE', latest); return { made: 0, slots: slots.length }; }
  return withLock_(function () {
    // 잠금 안에서 다시 확인(같은 시점 두 번 방지)
    var again = {};
    readReports_(ss).forEach(function (r) { if (r.kind !== '수시') again[r.at] = true; });
    var items = missing.filter(function (s) { return !again[s]; }).map(function (s) {
      return { at: s, kind: nowMs - Date.parse(s) <= REPORT_ON_TIME_MS ? '정기' : '소급' };
    });
    var made = writeReports_(ss, items, '자동', readRegs_(ss), readHistory_(ss));
    props.setProperty('REPORT_DONE', latest);
    return { made: made.length, slots: slots.length };
  }, 30000);
}

/** 직전 정기 시점(정기·소급 중 기준시각이 앞선 가장 가까운 것). 없으면 null */
function reportPrev_(reports, rep) {
  var prev = null;
  reports.forEach(function (r) { if (r.kind !== '수시' && r.at < rep.at) prev = r; });
  return prev;
}
/** '12.08(화) 10:00 시점' · '12.08(화) 14:23 수시' */
function reportLabel_(rep) {
  var d = new Date(Date.parse(rep.at) + RFW_KST_MS), wd = ['일', '월', '화', '수', '목', '금', '토'][d.getUTCDay()];
  return rep.at.slice(5, 7) + '.' + rep.at.slice(8, 10) + '(' + wd + ') ' + rep.at.slice(11, 16) + (rep.kind === '수시' ? ' 수시' : ' 시점');
}

/* ---------- 사람 기준 신규·증감 (2026-12-08 고객 피드백) ----------
   같은 휴대전화번호로 예전에 신청한 적이 있는 사람이 취소 후 다시 신청하면 '재신청' — 오늘 신규·직전 시점 대비에서 새 사람으로 세지 않는다.
   유효 신청(건수)은 그대로. 번호 비교는 서버 안에서만 하고 밖으로 내보내지 않는다(파기로 번호가 빈 건은 각자 처음 신청으로 본다). */
/** {phoneOf: {접수번호: 번호}, first: {접수번호: 그 번호의 첫 신청인지}} */
function reportPeopleIndex_(regs) {
  var phoneOf = {}, first = {}, byPhone = {};
  regs.forEach(function (r) {
    phoneOf[r.receiptNo] = r.phone || '';
    if (r.phone) (byPhone[r.phone] = byPhone[r.phone] || []).push(r);
  });
  regs.forEach(function (r) {
    first[r.receiptNo] = !r.phone || byPhone[r.phone].every(function (x) {
      return x === r || x.createdAt > r.createdAt || (x.createdAt === r.createdAt && x.receiptNo > r.receiptNo);
    });
  });
  return { phoneOf: phoneOf, first: first };
}
/** 시점 at 의 {todayNew, diff}. prevIso 가 없으면 diff = null.
    todayNew = 그 시각 유효 신청 중 그날 접수됐고 그 번호의 첫 신청인 건
    diff = (직전 시점 뒤 처음 신청해 지금 유효한 사람) − (직전 시점에 유효했는데 지금은 그 번호로 유효 신청이 하나도 없는 사람) */
function reportPeopleStats_(idx, regs, hist, atIso, prevIso) {
  var now = regsAt_(regs, hist, atIso), day = atIso.slice(0, 10), nowNos = {}, nowPhones = {};
  now.forEach(function (s) { nowNos[s.receiptNo] = true; var ph = idx.phoneOf[s.receiptNo]; if (ph) nowPhones[ph] = true; });
  var todayNew = now.filter(function (s) { return idx.first[s.receiptNo] && s.createdAt.slice(0, 10) === day; }).length;
  if (!prevIso) return { todayNew: todayNew, diff: null };
  var gained = now.filter(function (s) { return idx.first[s.receiptNo] && Date.parse(s.createdAt) > Date.parse(prevIso); }).length;
  var lost = regsAt_(regs, hist, prevIso).filter(function (s) {
    var ph = idx.phoneOf[s.receiptNo];
    return !nowNos[s.receiptNo] && !(ph && nowPhones[ph]);
  }).length;
  return { todayNew: todayNew, diff: gained - lost };
}
