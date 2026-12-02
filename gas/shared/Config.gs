/* 행사 설정 — '설정' 탭(항목 | 값 | 설명)과 '프로그램' 탭(세부 프로그램 한 줄 = 한 행).
   값 칸은 글자 서식. 객체·true/false·숫자는 JSON 으로 읽고, JSON 이 아니면 문자열 그대로 쓴다.
   기본값은 web/js/config.js 의 RFW_CONFIG 와 같다(바꾸면 둘 다 맞춰 주세요). */

var RFW_DEFAULT_CONFIG = {
  open: true,
  closeAt: '2026-12-19T18:00:00+09:00',
  showSpeakers: false,
  tagline: {
    ko: [
      [{ t: '4단계', em: true }, { t: '의 ' }, { t: '성과', em: true }],
      [{ t: '5단계', em: true }, { t: '의 ' }, { t: '미래', em: true }, { t: '로 ' }, { t: '잇다', em: true }]
    ],
    en: 'From Phase 4 to Phase 5'
  },
  days: [
    { value: 'day1', capacity: null, remaining: null },
    { value: 'day2', capacity: null, remaining: null },
    { value: 'both', capacity: null, remaining: null }
  ],
  // 소속. 순서 = 화면 순서. id 는 신청 데이터·집계에 쓰이므로 바꾸지 않는다.
  affiliations: [
    { id: 'jbnu', ko: '전북대학교', en: 'Jeonbuk National University' },
    { id: 'external', ko: '외부기관', en: 'External Organization' }
  ],
  // 참여자 유형. 소속과 같은 규칙(id 고정, 순서 = 화면 순서)
  participantTypes: [
    { id: 'faculty', ko: '교수·교원', en: 'Faculty' },
    { id: 'researcher', ko: '연구원', en: 'Researcher' },
    { id: 'grad', ko: '대학원생(석사·박사)', en: 'Graduate Student (Master\'s/PhD)' },
    { id: 'postdoc', ko: '박사후연구원', en: 'Postdoctoral Researcher' },
    { id: 'undergrad', ko: '학부생', en: 'Undergraduate Student' },
    { id: 'other', ko: '기타', en: 'Other' }
  ],
  // 사전등록 혜택 (폼 머리 강조 상자). 0~5개. 관리자 '설정'에서 수정
  // icon: 문구 앞 대표 아이콘 — 'doc'(사전 안내자료) · 'gift'(경품·기념품) · ''(기본 별 모양). 피드백 4
  benefits: [
    { ko: '신청하시면 행사 전에 행사 관련 자료를 이메일로 보내 드려요.', en: 'We\'ll email you the event materials before the event.', icon: 'doc' },
    { ko: '사전 등록 후 현장 참석자 대상 기념품 제공', en: 'Souvenirs for pre-registered attendees on site', icon: 'gift' }
  ],
  confirmMail: true,     // 신청 확인 메일 자동 발송 (완료 화면 문구도 이 값을 따른다)
  // 세부 프로그램 items[].id 는 참석 프로그램 선택·집계 기준. 한 번 정하면 이름을 바꿔도 유지한다.
  // 2026-12-01 키비주얼 기준: 22일 BK21 BRIDGE FORUM(국문 'BK21 성과공유회'), 23일 JBNU Research & Innovation Conference(국문 '리서치 컨퍼런스')
  program: {
    day1: {
      ko: { title: 'BK21 성과공유회', subtitle: 'BK21 성과공유 및 5단계 사업 준비', date: '12. 22.', dow: 'Tue' },
      en: { title: 'BK21 BRIDGE FORUM', subtitle: 'BK21 Achievements & Preparing for Phase 5', date: '12. 22.', dow: 'Tue' },
      items: [
        { id: 'd1-1', time: '', ko: 'BK21 4단계 성과공유·운영사례', en: 'BK21 Phase 4 Achievements & Operating Cases', place: '진수당', placeEn: 'Jinsudang', highlight: false, speaker: '' },
        { id: 'd1-2', time: '', ko: '교내·외 교육연구단(팀)의 준비 및 선정 경험과 운영 노하우 공유', en: 'Research Groups (Teams) Share Preparation, Selection & Operating Know-how', place: '진수당', placeEn: 'Jinsudang', highlight: false, speaker: '' },
        { id: 'd1-3', time: '', ko: 'BK21 5단계 추진 방향·동향 안내', en: 'BK21 Phase 5 Direction & Trends', place: '진수당', placeEn: 'Jinsudang', highlight: false, speaker: '' },
        { id: 'd1-4', time: '', ko: 'BK21 발전 방향 모색 패널토론', en: 'Panel Discussion on the Future of BK21', place: '진수당', placeEn: 'Jinsudang', highlight: false, speaker: '' }
      ]
    },
    day2: {
      ko: { title: '리서치 컨퍼런스', subtitle: '대학 연구성과 확산 및 연구자 교류', date: '12. 23.', dow: 'Wed' },
      en: { title: 'JBNU Research & Innovation Conference', subtitle: 'Sharing University Research & Researcher Exchange', date: '12. 23.', dow: 'Wed' },
      items: [
        { id: 'd2-1', time: '', ko: '대학 연구역량·우수 연구성과 및 확산 콘퍼런스', en: 'Conference on University Research Capacity & Outstanding Achievements', place: '진수당', placeEn: 'Jinsudang', highlight: false, speaker: '' },
        { id: 'd2-2', time: '', ko: 'BK21 교육연구단(팀) 우수 성과 시상식', en: 'BK21 Research Group (Team) Excellence Awards', place: '진수당', placeEn: 'Jinsudang', highlight: false, speaker: '' },
        { id: 'd2-3', time: '', ko: '연구자 간 네트워킹·교류', en: 'Researcher Networking', place: '진수당', placeEn: 'Jinsudang', highlight: false, speaker: '' },
        { id: 'd2-4', time: '', ko: '폐회 및 기념 촬영', en: 'Closing & Group Photo', place: '진수당', placeEn: 'Jinsudang', highlight: false, speaker: '' }
      ]
    }
  },
  contact: { phone: '02-516-2130', email: '' },   // 운영사무국 (2026-12-02)
  privacyUrl: '#privacy'
};

// 참가자 설정(공개 /config)에 나가지 않는 관리자 전용 항목의 기본값
var RFW_ADMIN_DEFAULTS = {
  reminderAt: '',       // 리마인드 메일 발송 시각 ('+09:00' ISO). '' = 예약 없음
  materialsUrl: ''      // 리마인드 메일에 넣을 행사 자료 링크 (https://…). '' = 넣지 않음
};
// 피드백 2 의 소속 구분 기본값 id (setup 이 이 값 그대로면 새 기본값으로 바꾼다)
var RFW_OLD_AFF_IDS = ['group', 'grad', 'prof', 'student', 'external'];

// '설정' 탭 항목 (순서대로 기록). dailyNotes·reminderAt·materialsUrl·_mailStatus 는 참가자 설정에 나가지 않는다.
// _mailStatus 는 api 프로젝트 mailJobs 가 그 행만 고쳐 쓴다(writeConfig_ 는 건드리지 않음).
var RFW_CONF_KEYS = [
  ['open', '접수 받기 (true / false)'],
  ['closeAt', '사전 접수 마감 일시 (예: 2026-12-19T18:00:00+09:00)'],
  ['showSpeakers', '연사 이름 공개 (true / false)'],
  ['capacity_day1', '22일 정원 (비우면 정원 없음). 22일 = 22일만 + 양일'],
  ['capacity_day2', '23일 정원 (비우면 정원 없음). 23일 = 23일만 + 양일'],
  ['tagline', '태그라인 (JSON)'],
  ['affiliations', '소속 목록 (JSON). id 는 바꾸지 마세요'],
  ['participantTypes', '참여자 유형 목록 (JSON). id 는 바꾸지 마세요'],
  ['benefits', '사전등록 혜택 문구 (JSON)'],
  ['program_day1', '22일 프로그램 제목·날짜 (JSON). 세부 항목은 프로그램 탭'],
  ['program_day2', '23일 프로그램 제목·날짜 (JSON). 세부 항목은 프로그램 탭'],
  ['contact', '문의처 (JSON)'],
  ['privacyUrl', '개인정보 처리방침 주소'],
  ['confirmMail', '신청 확인 메일 자동 발송 (true/false)'],
  ['reminderAt', '리마인드 메일 발송 시각 (예 2026-12-21T10:00:00+09:00, 비우면 예약 없음)'],
  ['materialsUrl', '리마인드 메일에 넣을 행사 자료 링크 (https://…)'],
  ['dailyNotes', '관리자 일별 현황 메모 (JSON, 예: {"2026-12-01":"접수 오픈 · 1차 홍보 문자"})'],
  ['_mailStatus', '메일 발송 현황 (JSON). 서버가 매시간 기록하니 고치지 마세요']
];
/** '설정' 탭 값 칸에 쓸 문자열 (문자열은 수식 방지, 그 밖은 JSON) */
function confEnc_(v) { return v == null ? '' : typeof v === 'string' ? safeCell_(v) : JSON.stringify(v); }
/** 항목 이름 → 설명 */
function confDesc_(key) {
  for (var i = 0; i < RFW_CONF_KEYS.length; i++) if (RFW_CONF_KEYS[i][0] === key) return RFW_CONF_KEYS[i][1];
  return '';
}
var RFW_PROG_FIELDS = ['time', 'ko', 'en', 'place', 'placeEn', 'highlight', 'speaker', 'id']; // 프로그램 탭 2열부터 (ID 는 9열)
var RFW_PROG_WIDTH = RFW_PROG_FIELDS.length + 1;
var RFW_PROG_ID_RE = /^[A-Za-z0-9_-]{1,30}$/;   // 신청 시트에 쉼표로 이어 적으므로 쉼표·공백 없이

/** 읽을 때 ID 가 빈 항목의 대체 id: 그날 안 순서(1부터)로 'd1-1', 'd1-2'… (기존 시트 호환) */
function fallbackProgramId_(day, index) { return (day === 'day2' ? 'd2-' : 'd1-') + (index + 1); }
/** 새 항목 id: 'd1-' / 'd2-' + 무작위 base36 4~6자. used 에 있는 값은 피한다. */
function newProgramId_(day, used) {
  for (;;) {
    var len = 4 + Math.floor(Math.random() * 3), s = '';
    while (s.length < len) s += Math.floor(Math.random() * 36).toString(36);
    var id = (day === 'day2' ? 'd2-' : 'd1-') + s;
    if (!used[id]) return id;
  }
}
/** cfg.program 의 id 가 빈 항목에 새 id 를 채운다(cfg 를 고침). 이미 있는 id 는 그대로. */
function fillProgramIds_(cfg) {
  var used = {};
  ['day1', 'day2'].forEach(function (day) {
    (((cfg.program || {})[day] || {}).items || []).forEach(function (it) { if (it && it.id) used[it.id] = true; });
  });
  ['day1', 'day2'].forEach(function (day) {
    (((cfg.program || {})[day] || {}).items || []).forEach(function (it) {
      if (it && !it.id) { it.id = newProgramId_(day, used); used[it.id] = true; }
    });
  });
  return cfg;
}
/** 설정 칸의 소속·참여자 유형 목록 → [{id, ko, en}]. 형식이 틀리거나 비면 기본값(dflt). */
function readIdList_(v, dflt) {
  var list = Array.isArray(v) ? v.filter(function (a) { return a && typeof a === 'object' && a.id; }) : [];
  if (!list.length) return clone_(dflt);
  return list.map(function (a) { return { id: String(a.id), ko: String(a.ko == null ? '' : a.ko), en: String(a.en == null ? '' : a.en) }; });
}
var RFW_BENEFIT_ICONS = ['doc', 'gift'];
/** 설정 칸의 혜택 문구 → [{ko, en, icon}]. 항목이 없으면 기본값, 빈 배열은 그대로(혜택 상자 숨김).
 *  icon 칸이 없는 예전 값(피드백 3)은 국문이 기본 문구와 같으면 그 기본 아이콘을 붙인다. 모르는 아이콘은 ''. */
function readBenefits_(v) {
  if (!Array.isArray(v)) return clone_(RFW_DEFAULT_CONFIG.benefits);
  return v.filter(function (b) { return b && typeof b === 'object' && String(b.ko == null ? '' : b.ko).trim(); }).map(function (b) {
    var ko = String(b.ko), icon = b.icon;
    if (icon == null) {
      icon = '';
      RFW_DEFAULT_CONFIG.benefits.forEach(function (d) { if (d.ko === ko.trim()) icon = d.icon; });
    }
    return { ko: ko, en: String(b.en == null ? '' : b.en), icon: RFW_BENEFIT_ICONS.indexOf(icon) >= 0 ? icon : '' };
  });
}
/** _mailStatus 칸 → {quota, checkedAt, lastRunAt, lastError} 또는 null */
function readMailStatus_(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  return {
    quota: typeof v.quota === 'number' ? v.quota : null,
    checkedAt: v.checkedAt ? String(v.checkedAt) : null,
    lastRunAt: v.lastRunAt ? String(v.lastRunAt) : null,
    lastError: v.lastError ? String(v.lastError) : null
  };
}

function confCell_(v) {
  if (v instanceof Date) return kstIso_(v.getTime());
  var s = cellStr_(v).trim();
  if (s === '') return null;
  try { return JSON.parse(s); } catch (e) { return s; }
}
function capOfCell_(v) {
  if (v == null || v === '') return null;
  var n = Math.floor(Number(v));
  return isFinite(n) && n >= 0 ? n : null;
}

/** 시트 → 설정 객체 (RFW_CONFIG 구조, remaining 은 null).
    관리자 전용: reminderAt·materialsUrl(관리자 설정 화면용), _dailyNotes·_mailStatus(내부용, withRemaining_ 이 뺀다). */
function readConfig_(ss) {
  var d = RFW_DEFAULT_CONFIG, kv = {};
  dataRows_(sheet_(ss, RFW_SHEET.CONF), 2).forEach(function (row) {
    var k = cellStr_(row[0]).trim();
    if (k) kv[k] = confCell_(row[1]);
  });
  var items = { day1: [], day2: [] };
  dataRows_(sheet_(ss, RFW_SHEET.PROG), RFW_PROG_WIDTH).forEach(function (row) {
    var day = cellStr_(row[0]).trim();
    if (!items[day]) return;
    var it = {};
    RFW_PROG_FIELDS.forEach(function (f, i) {
      it[f] = f === 'highlight' ? toBool_(row[i + 1], false) : f === 'id' ? cellStr_(row[i + 1]).trim() : cellStr_(row[i + 1]);
    });
    if (!it.id) it.id = fallbackProgramId_(day, items[day].length);   // ID 칸이 빈 옛 시트
    items[day].push(it);
  });
  function header(day) {
    var h = kv['program_' + day];
    var base = h && typeof h === 'object' ? h : d.program[day];
    return { ko: clone_(base.ko || d.program[day].ko), en: clone_(base.en || d.program[day].en), items: items[day] };
  }
  return {
    open: toBool_(kv.open, d.open),
    closeAt: kv.closeAt == null ? d.closeAt : String(kv.closeAt),
    showSpeakers: toBool_(kv.showSpeakers, d.showSpeakers),
    tagline: kv.tagline && typeof kv.tagline === 'object' ? kv.tagline : clone_(d.tagline),
    days: [
      { value: 'day1', capacity: capOfCell_(kv.capacity_day1), remaining: null },
      { value: 'day2', capacity: capOfCell_(kv.capacity_day2), remaining: null },
      { value: 'both', capacity: null, remaining: null }
    ],
    affiliations: readIdList_(kv.affiliations, d.affiliations),
    participantTypes: readIdList_(kv.participantTypes, d.participantTypes),
    benefits: readBenefits_(kv.benefits),
    confirmMail: toBool_(kv.confirmMail, d.confirmMail),
    program: { day1: header('day1'), day2: header('day2') },
    contact: kv.contact && typeof kv.contact === 'object' ? kv.contact : clone_(d.contact),
    privacyUrl: kv.privacyUrl == null ? d.privacyUrl : String(kv.privacyUrl),
    reminderAt: kv.reminderAt == null ? RFW_ADMIN_DEFAULTS.reminderAt : String(kv.reminderAt),
    materialsUrl: kv.materialsUrl == null ? RFW_ADMIN_DEFAULTS.materialsUrl : String(kv.materialsUrl),
    _dailyNotes: kv.dailyNotes && typeof kv.dailyNotes === 'object' ? kv.dailyNotes : {},
    _mailStatus: readMailStatus_(kv._mailStatus)
  };
}
/** 참가자에게 주는 설정: 관리자 전용 항목을 뺀다(withRemaining_ 결과에 쓴다). */
function publicConfig_(cfg) {
  var out = clone_(cfg);
  delete out.reminderAt; delete out.materialsUrl; delete out._dailyNotes; delete out._mailStatus;
  return out;
}

/** '설정' 탭에서 항목 하나의 값 칸만 고쳐 쓴다(없으면 행 추가). 다른 행은 건드리지 않는다. */
function writeConfigKey_(ss, key, value) {
  var sh = sheet_(ss, RFW_SHEET.CONF);
  var rows = dataRows_(sh, 1);
  for (var i = 0; i < rows.length; i++) {
    if (cellStr_(rows[i][0]).trim() === key) { sh.getRange(i + 2, 2, 1, 1).setValues([[confEnc_(value)]]); return; }
  }
  sh.getRange(sh.getLastRow() + 1, 1, 1, 3).setValues([[key, confEnc_(value), confDesc_(key)]]);
}

/** 설정 객체 → 시트. 설명 칸과 모르는 항목, dailyNotes·_mailStatus 는 그대로 둔다(dailyNotes 는 seed 때만 새로 씀).
    세부 프로그램 id 가 빈 항목에는 새 id 를 채운다(cfg 도 같이 바뀐다). */
function writeConfig_(ss, cfg, seed) {
  fillProgramIds_(cfg);
  var d = RFW_DEFAULT_CONFIG;
  function capIn(v) { for (var i = 0; i < cfg.days.length; i++) if (cfg.days[i].value === v) return cfg.days[i].capacity; return null; }
  function hdr(day) { var p = cfg.program[day] || {}; return { ko: p.ko || {}, en: p.en || {} }; }
  var values = {
    open: !!cfg.open, closeAt: cfg.closeAt || '', showSpeakers: !!cfg.showSpeakers,
    capacity_day1: capIn('day1'), capacity_day2: capIn('day2'),
    tagline: cfg.tagline, affiliations: cfg.affiliations || clone_(d.affiliations),
    participantTypes: cfg.participantTypes || clone_(d.participantTypes),
    benefits: cfg.benefits || clone_(d.benefits),
    program_day1: hdr('day1'), program_day2: hdr('day2'),
    contact: cfg.contact || { phone: '', email: '' }, privacyUrl: cfg.privacyUrl || '',
    confirmMail: cfg.confirmMail == null ? d.confirmMail : !!cfg.confirmMail,
    reminderAt: cfg.reminderAt || '', materialsUrl: cfg.materialsUrl || ''
  };
  if (seed) values.dailyNotes = {};
  var enc = confEnc_;

  var sh = sheet_(ss, RFW_SHEET.CONF);
  var rows = dataRows_(sh, 3), index = {};
  rows.forEach(function (row, i) { index[cellStr_(row[0]).trim()] = i; });
  RFW_CONF_KEYS.forEach(function (kd) {
    if (!(kd[0] in values)) return;
    var i = index[kd[0]];
    if (i == null) { rows.push([kd[0], enc(values[kd[0]]), kd[1]]); index[kd[0]] = rows.length - 1; }
    else rows[i][1] = enc(values[kd[0]]);
  });
  if (rows.length) sh.getRange(2, 1, rows.length, 3).setValues(rows);

  var psh = sheet_(ss, RFW_SHEET.PROG);
  var old = psh.getLastRow();
  if (old >= 2) psh.getRange(2, 1, old - 1, RFW_PROG_WIDTH).clearContent();
  var prow = [];
  ['day1', 'day2'].forEach(function (day) {
    ((cfg.program[day] || {}).items || []).forEach(function (it) {
      prow.push([day].concat(RFW_PROG_FIELDS.map(function (f) {
        return f === 'highlight' ? (it.highlight ? 'TRUE' : 'FALSE') : safeCell_(it[f] == null ? '' : String(it[f]));
      })));
    });
  });
  if (prow.length) psh.getRange(2, 1, prow.length, RFW_PROG_WIDTH).setValues(prow);
}

/** remaining 계산 (web/js/api.js buildConfig 와 같음: 양일 = 두 날 중 적은 쪽). clamp=true 면 0 아래로 내려가지 않게(관리자 화면). */
function withRemaining_(cfg, regs, clamp) {
  var out = clone_(cfg);
  delete out._dailyNotes;
  delete out._mailStatus;
  var c = countsOf_(regs), byVal = {};
  out.days.forEach(function (d) { byVal[d.value] = d; });
  function rem(d, n) { if (!d || d.capacity == null) return null; var r = d.capacity - n; return clamp ? Math.max(0, r) : r; }
  var r1 = rem(byVal.day1, c.d22), r2 = rem(byVal.day2, c.d23);
  if (byVal.day1) byVal.day1.remaining = r1;
  if (byVal.day2) byVal.day2.remaining = r2;
  if (byVal.both) {
    var parts = [r1, r2].filter(function (v) { return v != null; });
    byVal.both.capacity = null;
    byVal.both.remaining = parts.length ? Math.min.apply(null, parts) : null;
  }
  return out;
}
function isClosed_(cfg, nowMs) {
  if (!cfg.open) return true;
  var t = Date.parse(cfg.closeAt);
  return !isNaN(t) && (nowMs == null ? Date.now() : nowMs) > t;
}
/** cfg 는 withRemaining_ 을 거친 값. 참석일 미정('')은 어느 날 정원에도 걸리지 않는다. */
function isDayFull_(cfg, day) {
  if (RFW_DAYS.indexOf(day) < 0) return false;
  var d = cfg.days.filter(function (x) { return x.value === day; })[0];
  return !!(d && d.remaining != null && d.remaining <= 0);
}
