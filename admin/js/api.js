/* 관리자 화면 모의 API (화면 개발용)
   Apps Script 이식 시 같은 이름의 서버 함수를 google.script.run 으로 호출하도록 이 파일만 교체한다.
   - 모든 함수는 Promise 를 돌려준다. 실패 시 Error(code, message) 로 reject.
   - 목록(adminList)은 휴대전화번호를 가운데 가린 값(phoneMasked)만 돌려준다.
     전체 번호는 내보내기 기록을 남기는 adminLogExport 응답에만 들어 있다(명세 8장 데이터 보호).
   - 기본 설정값은 ../web/js/config.js 의 RFW_CONFIG 를 복제해 쓴다. */
(function (global) {
  'use strict';

  var DELAY = 200;
  var ME = { email: 'admin@example.com', name: '운영팀' };
  // 화면 개발용 실패 재현: 주소에 ?mockFail=summary,list,export,config 처럼 붙이면 해당 호출이 실패한다.
  var FAIL = (function () { var m = /[?&]mockFail=([^&#]*)/.exec(global.location ? global.location.search : ''); return m ? decodeURIComponent(m[1]).split(',') : []; })();
  function failing(name) { return FAIL.indexOf(name) >= 0 || FAIL.indexOf('all') >= 0; }
  var NOW = '2026-12-18T23:50:00+09:00'; // 모의 기준 시각

  /* ---------- 결정적 난수 (mulberry32) ---------- */
  function makeRng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rnd = makeRng(20261222);
  // 소속 구분·이메일·세부 프로그램은 따로 뽑는다 → 기존 모의 값(이름·일시·경로·방문수)이 그대로 남는다
  var rnd2 = makeRng(20261119);
  function pick(a, rng) { return a[Math.floor((rng || rnd)() * a.length)]; }
  function weighted(pairs, rng) {
    var total = 0, i;
    for (i = 0; i < pairs.length; i++) total += pairs[i][1];
    var r = (rng || rnd)() * total;
    for (i = 0; i < pairs.length; i++) { r -= pairs[i][1]; if (r < 0) return pairs[i][0]; }
    return pairs[pairs.length - 1][0];
  }
  function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------- 시각 문자열 (KST 고정, +09:00) ---------- */
  function iso(day, h, m, s) { return '2026-12-' + pad(day, 2) + 'T' + pad(h, 2) + ':' + pad(m, 2) + ':' + pad(s, 2) + '+09:00'; }
  function addHours(isoStr, hours) {
    var d = new Date(new Date(isoStr).getTime() + hours * 3600000 + 9 * 3600000);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2) + 'T' +
      pad(d.getUTCHours(), 2) + ':' + pad(d.getUTCMinutes(), 2) + ':' + pad(d.getUTCSeconds(), 2) + '+09:00';
  }
  function nowIso() { return NOW; }
  function tick() { NOW = addHours(NOW, 1 / 60); return NOW; } // 관리자 작업마다 1분씩 흐르게

  /* ---------- 모의 원천 데이터 ---------- */
  var SURNAMES = [['김', 21], ['이', 15], ['박', 9], ['최', 5], ['정', 5], ['강', 3], ['조', 3], ['윤', 3], ['장', 3], ['임', 3],
    ['한', 2], ['오', 2], ['서', 2], ['신', 2], ['권', 2], ['황', 2], ['안', 2], ['송', 2], ['류', 1], ['홍', 1], ['전', 1], ['고', 1], ['문', 1], ['양', 1], ['손', 1]];
  var GIVEN = ['민준', '서연', '지훈', '하은', '도윤', '수빈', '예준', '지민', '현우', '서윤', '준서', '채원', '은지', '성민', '유진', '태현',
    '다은', '민서', '재원', '소연', '상훈', '혜진', '동현', '지아', '경민', '정우', '나연', '승현', '보람', '영훈', '미경', '정훈',
    '세영', '진호', '주원', '하린', '윤서', '시우', '가은', '우진', '형준', '수아', '종혁', '아름', '기현', '선영'];
  var INTL = ['Nguyen Van An', 'Muhammad Rizki', 'Li Wei', 'Aisha Rahman', 'Bui Thi Lan', 'Rahul Sharma', 'Dilnoza Karimova',
    'Tsogtbayar Bat-Erdene', 'Zhang Yuting', 'Fatima Zahra Benali', 'Tran Minh Duc', 'Sarah Kimani', 'Ahmad Fauzi', 'Wang Hao'];
  var DEPTS = ['화학공학과', '고분자나노공학과', '전자공학부', '기계공학과', '생명과학과', '농생물학과', '식품공학과', '컴퓨터공학부',
    '수의학과', '간호학과', '신소재공학부', '환경공학과', '수학과', '물리학과', '바이오메디컬공학부', '유기소재섬유공학과', '경영학과', '분자생물학과'];
  var BK = ['탄소융복합소재', '스마트팜', '바이오헬스', '미래수송기기', 'AI융합', '농생명', '에너지신소재', '정밀의료', '스마트시티'];
  var INSTITUTES = ['한국탄소산업진흥원', '전북테크노파크', '한국식품연구원 융합기술연구본부', '농촌진흥청 국립농업과학원',
    '한국과학기술연구원 전북분원', '전북특별자치도청 미래산업과', '한국원자력연구원 첨단방사선연구소', '안전성평가연구소 전북분소'];
  var COMPANIES = ['(주)한빛바이오 연구소', '(주)새만금에너지 기술연구소', '(주)카본웍스 연구개발팀', '(주)그린팜텍 기술연구소',
    '(주)제이엔소재 연구소', '(주)모아메디칼 기업부설연구소', '(주)온누리바이오 연구소'];
  var OTHER_UNIV = ['군산대학교 화학공학과', '원광대학교 약학과', '전주대학교 식품산업학과', '우석대학교 제약공학과'];

  function makeOrg(intl) {
    if (intl) return '전북대학교 ' + pick(DEPTS);
    var kind = weighted([['dept', 50], ['bk', 22], ['inst', 13], ['co', 10], ['univ', 5]]);
    if (kind === 'dept') return '전북대학교 ' + pick(DEPTS);
    if (kind === 'bk') return '전북대학교 BK21 ' + pick(BK) + '교육연구단';
    if (kind === 'inst') return pick(INSTITUTES);
    if (kind === 'co') return pick(COMPANIES);
    return pick(OTHER_UNIV);
  }

  // 12/1~12/18 일별 신청 수 (12/1 접수 오픈·1차 문자, 12/8 2차 문자, 12/15 마감 안내 문자, 12/18 마감 전날)
  var DAILY = [22, 14, 9, 7, 6, 4, 4, 20, 13, 9, 7, 6, 5, 4, 15, 11, 9, 15];
  var PROMOS = { 1: '접수 오픈 · 1차 홍보 문자', 8: '2차 홍보 문자', 15: '마감 안내 문자' };

  var regs = [];
  var history = [];
  var adminLog = [];
  var usedPhones = {};

  function newPhone() {
    var p;
    do { p = '010' + pad(Math.floor(rnd() * 1e8), 8); } while (usedPhones[p] || p.charAt(3) === '0');
    usedPhones[p] = 1;
    return p;
  }
  function token() {
    var s = '', c = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (var i = 0; i < 32; i++) s += c.charAt(Math.floor(rnd() * c.length));
    return s;
  }

  (function generate() {
    DAILY.forEach(function (n, i) {
      var day = i + 1;
      for (var k = 0; k < n; k++) {
        var promo = !!PROMOS[day];
        var h = promo && rnd() < 0.7
          ? 10 + Math.floor(Math.pow(rnd(), 2) * 6)                              // 오전 10시 문자 발송 직후 몰림
          : weighted([[8, 2], [9, 5], [10, 6], [11, 6], [12, 5], [13, 6], [14, 6], [15, 6], [16, 5], [17, 4], [18, 3], [19, 3], [20, 4], [21, 4], [22, 3], [23, 2]]);
        var intl = rnd() < 0.07;
        var src = promo
          ? weighted([['sms', 64], ['qr', 14], ['web', 12], ['direct', 10]])
          : weighted([['sms', 30], ['qr', 31], ['web', 24], ['direct', 15]]);
        var created = iso(day, h, Math.floor(rnd() * 60), Math.floor(rnd() * 60));
        regs.push({
          receiptNo: '', createdAt: created, updatedAt: created, status: 'active',
          name: intl ? pick(INTL) : weighted(SURNAMES) + pick(GIVEN),
          org: makeOrg(intl),
          phone: newPhone(),
          day: weighted([['day1', 45], ['day2', 30], ['both', 25]]),
          consentAt: created, lang: intl ? 'en' : 'ko', src: src, token: token()
        });
      }
    });
    regs.sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; });
    regs.forEach(function (r, i) { r.receiptNo = 'RF26-' + r.createdAt.slice(5, 7) + r.createdAt.slice(8, 10) + '-' + pad(i + 1, 4); });

    // 이력: 약 5% 취소, 일부 본인 수정, 관리자 수정·복원 몇 건
    regs.forEach(function (r, i) {
      var x = rnd();
      if (x < 0.05) {
        var at = addHours(r.createdAt, 6 + Math.floor(rnd() * 60));
        if (at > NOW) at = addHours(NOW, -2);
        if (at < r.createdAt) at = r.createdAt; // 취소가 신청보다 앞서지 않게
        var byAdmin = rnd() < 0.25;
        history.push({ at: at, receiptNo: r.receiptNo, by: byAdmin ? ME.email : '본인', kind: '취소', before: { status: 'active' }, after: { status: 'canceled' } });
        r.status = 'canceled'; r.updatedAt = at;
      } else if (x < 0.09) {
        var at2 = addHours(r.createdAt, 2 + Math.floor(rnd() * 48));
        if (at2 > NOW) at2 = addHours(NOW, -1);
        var nd = r.day === 'both' ? 'day1' : 'both';
        history.push({ at: at2, receiptNo: r.receiptNo, by: '본인', kind: '수정', before: { day: r.day }, after: { day: nd } });
        r.day = nd; r.updatedAt = at2;
      } else if (x < 0.105) {
        var at3 = addHours(r.createdAt, 20);
        if (at3 > NOW) at3 = addHours(NOW, -3);
        var before = r.org, after = r.org.indexOf('전북대학교 ') === 0 ? r.org + ' 대학원' : r.org;
        if (before !== after) {
          history.push({ at: at3, receiptNo: r.receiptNo, by: ME.email, kind: '수정', before: { org: before }, after: { org: after } });
          r.org = after; r.updatedAt = at3;
        }
      }
    });
    // 취소 후 복원된 사례 1건
    var rr = regs[37];
    if (rr && rr.status === 'active') {
      var c1 = addHours(rr.createdAt, 30), c2 = addHours(rr.createdAt, 52);
      history.push({ at: c1, receiptNo: rr.receiptNo, by: '본인', kind: '취소', before: { status: 'active' }, after: { status: 'canceled' } });
      history.push({ at: c2, receiptNo: rr.receiptNo, by: ME.email, kind: '복원', before: { status: 'canceled' }, after: { status: 'active' } });
      rr.updatedAt = c2;
    }

    adminLog.push({ at: '2026-12-08T09:12:00+09:00', email: 'bk21@example.com', name: 'BK21 담당', action: '내보내기', kind: 'xlsx', filterText: '전체 · 신청', count: 92 });
    adminLog.push({ at: '2026-12-15T17:40:00+09:00', email: ME.email, name: ME.name, action: '내보내기', kind: 'stats', filterText: '접수 통계', count: 0 });
    // 설정 변경 기록 (현재 모의 설정과 맞는 값)
    adminLog.push({ at: '2026-11-30T16:05:00+09:00', email: 'bk21@example.com', name: 'BK21 담당', action: '설정변경', changes: ['세부 프로그램(22일): 내용 수정'] });
    adminLog.push({ at: '2026-12-10T10:02:00+09:00', email: ME.email, name: ME.name, action: '설정변경', changes: ['22일 정원: 없음 → 200명', '23일 정원: 없음 → 150명'] });
    // 관리자 로그인 기록
    [['2026-12-01T08:51:00+09:00', ME], ['2026-12-01T09:30:00+09:00', { email: 'bk21@example.com', name: 'BK21 담당' }],
      ['2026-12-08T09:05:00+09:00', { email: 'bk21@example.com', name: 'BK21 담당' }], ['2026-12-10T09:58:00+09:00', ME],
      ['2026-12-15T17:31:00+09:00', ME], ['2026-12-17T14:12:00+09:00', { email: 'ops2@example.com', name: '운영팀 2' }],
      ['2026-12-18T23:41:00+09:00', ME]].forEach(function (x) {
      adminLog.push({ at: x[0], email: x[1].email, name: x[1].name, action: '로그인' });
    });
  })();

  /* ---------- 방문집계 (날짜 | 유입경로 | 방문수 | 신청수) ----------
     신청수 = 그날 그 경로로 들어온 신청(취소 포함) — 위 모의 신청 180건과 맞춘다.
     방문수 = 신청수 ÷ 경로별 전환율(±15%) + 신청 없이 둘러본 몇 명. 신청 생성 뒤에 만들어 위 모의 데이터는 그대로다. */
  var VISIT_RATE = { sms: 0.55, qr: 0.36, web: 0.27, direct: 0.45 };
  var VISITS_UPDATED_AT = '2026-12-18T23:49:12+09:00';
  var visitRows = (function () {
    var apps = {}, out = [];
    regs.forEach(function (r) { var k = r.createdAt.slice(0, 10) + '|' + r.src; apps[k] = (apps[k] || 0) + 1; });
    for (var d = 1; d <= 18; d++) {
      ['sms', 'qr', 'web', 'direct'].forEach(function (src) {
        var date = '2026-12-' + pad(d, 2), a = apps[date + '|' + src] || 0;
        var v = Math.max(a, Math.round(a / VISIT_RATE[src] * (0.85 + rnd() * 0.3)) + Math.floor(rnd() * 4));
        if (v || a) out.push({ date: date, src: src, visits: v, apps: a });
      });
    }
    return out;
  })();

  /* ---------- 설정 ---------- */
  // 소속 · 참여자 유형 · 사전등록 혜택 기본값 (web/js/config.js 와 같음 — config.js 가 옛 구조일 때만 쓴다)
  var DEFAULT_AFFS = [
    { id: 'jbnu', ko: '전북대학교', en: 'Jeonbuk National University' },
    { id: 'external', ko: '외부기관', en: 'External Organization' }
  ];
  var DEFAULT_TYPES = [
    { id: 'faculty', ko: '교수·교원', en: 'Faculty' },
    { id: 'researcher', ko: '연구원', en: 'Researcher' },
    { id: 'grad', ko: '대학원생(석사·박사)', en: 'Graduate Student (Master\'s/PhD)' },
    { id: 'postdoc', ko: '박사후연구원', en: 'Postdoctoral Researcher' },
    { id: 'undergrad', ko: '학부생', en: 'Undergraduate Student' },
    { id: 'other', ko: '기타', en: 'Other' }
  ];
  var DEFAULT_BENEFITS = [
    { ko: '신청하시면 행사 전에 행사 관련 자료를 이메일로 보내 드려요.', en: 'We\'ll email you the event materials before the event.', icon: 'doc' },
    { ko: '사전 등록 후 현장 참석자 대상 기념품 제공', en: 'Souvenirs for pre-registered attendees on site', icon: 'gift' }
  ];
  var OLD_AFF_IDS = 'group,grad,prof,student,external'; // 피드백 2 기본값이면 새 기본값으로 바꾼다 (서버 setupSheets_ 와 같음)
  function progItem2(id, time, ko, en, place, placeEn) { return { id: id, time: time, ko: ko, en: en, place: place, placeEn: placeEn, highlight: false, speaker: '' }; }
  function progItem(id, ko, en, hl) { return { id: id, time: '', ko: ko, en: en, place: '진수당', placeEn: 'Jinsudang', highlight: !!hl, speaker: '' }; }
  var config = (function () {
    var base = global.RFW_CONFIG ? clone(global.RFW_CONFIG) : {
      open: true, closeAt: '2026-12-19T18:00:00+09:00', showSpeakers: false,
      tagline: { ko: [[{ t: '성과', em: true }, { t: '를 나누고,' }], [{ t: '미래', em: true }, { t: '를 잇다' }]], en: 'Share [Achievements], Bridge the [Future]' },
      days: [{ value: 'day1', capacity: null, remaining: null }, { value: 'day2', capacity: null, remaining: null }, { value: 'both', capacity: null, remaining: null }],
      program: {
        day1: { ko: { title: '토크콘서트 · BRIDGE FORUM' }, en: { title: 'Talk Concert · BRIDGE FORUM' }, items: [progItem2('d1-1', '10:00~11:30', '대학원생 토크콘서트', 'Graduate Student Talk Concert', '진수당 77주년 기념홀', 'Jinsudang 77th Anniversary Hall'), progItem2('d1-2', '13:00~17:00', 'BK21 BRIDGE FORUM', 'BK21 BRIDGE FORUM', '진수당 77주년 기념홀', 'Jinsudang 77th Anniversary Hall')] },
        day2: { ko: { title: '성과공유회 · Research & Innovation Conference' }, en: { title: 'Showcase · Research & Innovation Conference' }, items: [progItem2('d2-1', '13:00~17:00', '대학원혁신 프로그램 성과공유회', 'Graduate School Innovation Program Showcase', '진수당 글로컬홀', 'Jinsudang Glocal Hall'), progItem2('d2-2', '13:00~17:00', 'JBNU Research & Innovation Conference', 'JBNU Research & Innovation Conference', '진수당 77주년 기념홀', 'Jinsudang 77th Anniversary Hall')] }
      },
      contact: { phone: '02-516-2130', email: '' }, privacyUrl: '#privacy'
    };
    // 예전 config.js(옛 소속 구분·참여자 유형 없음·프로그램 id 없음)여도 돌아가게 채운다 — 서버의 '빈 ID 는 그날 순서로 d1-1…' 규칙과 같다
    var affIds = (base.affiliations || []).map(function (a) { return a.id; }).join(',');
    if (!Array.isArray(base.affiliations) || !base.affiliations.length || affIds === OLD_AFF_IDS) base.affiliations = clone(DEFAULT_AFFS);
    if (!Array.isArray(base.participantTypes) || !base.participantTypes.length) base.participantTypes = clone(DEFAULT_TYPES);
    if (!Array.isArray(base.benefits)) base.benefits = clone(DEFAULT_BENEFITS);
    if (typeof base.confirmMail !== 'boolean') base.confirmMail = true;
    // 관리자 전용 (공개 설정에는 없다): 리마인드 예약 시각, 행사 자료 링크
    base.reminderAt = '2026-12-21T10:00:00+09:00';
    base.sms = { confirm: true, noticeAt: '2026-12-19T18:00:00+09:00', surveyAt: { day1: '2026-12-22T17:00:00+09:00', day2: '2026-12-23T17:00:00+09:00' }, surveyCloseAt: '2026-12-26T23:59:00+09:00' };
    base.materialsUrl = '';
    delete base._mailStatus;
    ['day1', 'day2'].forEach(function (dk, di) {
      ((base.program[dk] || {}).items || []).forEach(function (it, i) { if (!it.id) it.id = 'd' + (di + 1) + '-' + (i + 1); });
    });
    // 모의 시연용 정원 (22일·23일 날짜별 정원). 'both' 행의 capacity 는 쓰지 않는다.
    base.days.forEach(function (d) {
      if (d.value === 'day1') d.capacity = 200;
      if (d.value === 'day2') d.capacity = 150;
    });
    return base;
  })();
  // 서버가 '설정' 탭 _mailStatus 에 남기는 메일 작업 현황 (매시간 mailJobs 가 끝날 때 기록)
  var mailStatus = { quota: 412, checkedAt: '2026-12-18T23:00:14+09:00', lastRunAt: '2026-12-18T23:00:14+09:00', lastError: '' };

  /* ---------- 모의 신청에 새 필드 채우기 (소속 · 참여자 유형 · 이메일 · 세부 프로그램 · 메일 칸) ----------
     기존 소속 문구로 소속(전북대학교/외부기관)을 고르고 세부 소속에서 '전북대학교 ' 를 뗀다.
     참석일 미정·프로그램 없음인 신청도 섞는다(둘 다 선택 항목). */
  var ROMA = { 김: 'kim', 이: 'lee', 박: 'park', 최: 'choi', 정: 'jung', 강: 'kang', 조: 'cho', 윤: 'yoon', 장: 'jang', 임: 'lim', 한: 'han', 오: 'oh',
    서: 'seo', 신: 'shin', 권: 'kwon', 황: 'hwang', 안: 'ahn', 송: 'song', 류: 'ryu', 홍: 'hong', 전: 'jeon', 고: 'ko', 문: 'moon', 양: 'yang', 손: 'son' };
  var usedEmails = {};
  var JBNU = '전북대학교 ';
  function idIn(list, id) { return list.some(function (a) { return a.id === id; }); }
  function mockAff(r) {
    var id = r.org.indexOf(JBNU) === 0 ? 'jbnu' : 'external';
    return idIn(config.affiliations, id) ? id : config.affiliations[0].id;
  }
  function mockType(r) {
    var id;
    if (r.lang === 'en') id = weighted([['grad', 70], ['postdoc', 18], ['researcher', 12]], rnd2);
    else if (r.org.indexOf(JBNU) === 0) {
      id = r.org.indexOf('교육연구단') >= 0 ? weighted([['faculty', 45], ['researcher', 25], ['grad', 30]], rnd2)
        : r.org.slice(-4) === ' 대학원' ? 'grad'
          : weighted([['grad', 40], ['undergrad', 20], ['faculty', 16], ['researcher', 10], ['postdoc', 9], ['other', 5]], rnd2);
    } else id = /대학교/.test(r.org) ? weighted([['faculty', 40], ['grad', 45], ['other', 15]], rnd2)
      : weighted([['researcher', 62], ['other', 26], ['postdoc', 12]], rnd2);
    return idIn(config.participantTypes, id) ? id : config.participantTypes[0].id;
  }
  function stripJbnu(org) { return org.indexOf(JBNU) === 0 ? org.slice(JBNU.length) : org; }
  function mockEmail(r) {
    var local;
    if (r.lang === 'en') {
      var w = r.name.toLowerCase().replace(/[^a-z\s-]/g, '').split(/[\s-]+/);
      local = w[0] + '.' + w[w.length - 1];
    } else {
      var ini = '', c = 'abcdeghijkmnoprsuwy';
      for (var i = 0; i < 2; i++) ini += c.charAt(Math.floor(rnd2() * c.length));
      local = (ROMA[r.name.charAt(0)] || 'jbnu') + (rnd2() < 0.5 ? '.' : '') + ini + (rnd2() < 0.6 ? pad(Math.floor(rnd2() * 100), 2) : '');
    }
    var dom = r.affiliation === 'external' ? weighted([['gmail.com', 45], ['naver.com', 35], ['daum.net', 12], ['hanmail.net', 8]], rnd2)
      : weighted([['jbnu.ac.kr', 72], ['gmail.com', 18], ['naver.com', 10]], rnd2);
    var e = local + '@' + dom, n = 2;
    while (usedEmails[e]) e = local + (n++) + '@' + dom;
    usedEmails[e] = 1;
    return e;
  }
  // 프로그램별 고를 확률 (기본 항목 순서 기준, 그 밖의 항목은 0.4)
  function progRate(dk, i, r) {
    if (dk === 'day1') return [0.8, 0.62, r.lang === 'en' ? 0.85 : 0.12][i] || 0.4;
    var young = r.participantType === 'grad' || r.participantType === 'undergrad';
    return [0.72, young ? 0.55 : 0.15, r.participantType === 'faculty' ? 0.75 : 0.28][i] || 0.4;
  }
  // 세부 프로그램은 선택 항목 — 약 10%는 날짜만 고르고 프로그램은 고르지 않는다
  function mockPrograms(r) {
    var out = [];
    if (rnd2() < 0.1) return out;
    ['day1', 'day2'].forEach(function (dk) {
      if (r.day !== dk && r.day !== 'both') return;
      config.program[dk].items.forEach(function (it, i) { if (rnd2() < progRate(dk, i, r)) out.push(it.id); });
    });
    return out;
  }
  // 메일 칸: 보낸 시각(ISO) | 'ERR 이유' | 'SKIP'(이메일 없음·꺼짐) | '' (아직)
  var MAIL_ERRS = ['ERR Service invoked too many times for one day: email.', 'ERR Invalid email: 받는 사람 주소를 확인해 주시기 바랍니다.', 'ERR 메일 서버가 응답하지 않아 다음 시간에 다시 보냅니다.'];
  function mockMailConfirm(r) {
    if (!r.email) return 'SKIP';
    if (addHours(r.createdAt, 3) > NOW) return '';             // 마지막 매시간 작업 뒤 신청 직후 발송이 안 된 건 — 다음 작업에서 보낸다
    if (rnd2() < 0.025) return pick(MAIL_ERRS, rnd2);
    return addHours(r.createdAt, (2 + Math.floor(rnd2() * 40)) / 3600); // 신청 후 몇 초 뒤
  }
  var dayHist = {};
  history.forEach(function (h) { if (h.after && 'day' in h.after) dayHist[h.receiptNo] = 1; });
  regs.forEach(function (r) {
    r.affiliation = mockAff(r);
    r.participantType = mockType(r);
    r.org = stripJbnu(r.org);
    if (!dayHist[r.receiptNo] && rnd2() < 0.06) r.day = ''; // 참석일 미정 (참석일 수정 이력이 없는 건 중 약 6%)
    r.email = mockEmail(r);
    r.programs = mockPrograms(r);
    r.mailConfirm = mockMailConfirm(r);
    r.mailReminder = '';
  });
  // 이력의 세부 소속 값도 같은 모양으로
  history.forEach(function (h) {
    ['before', 'after'].forEach(function (k) { if (h[k] && h[k].org) h[k].org = stripJbnu(h[k].org); });
  });
  // 본인이 참석일을 '미정'으로 바꾼 사례 1건 (참가자 화면에서 날짜 버튼을 모두 뗀 경우). 이력의 '' 는 서버처럼 '미정'으로 남긴다
  (function () {
    var r = regs.filter(function (x) { return x.status === 'active' && x.day === 'day1' && !dayHist[x.receiptNo]; })[5];
    if (!r) return;
    var at = addHours(r.createdAt, 26);
    if (at > NOW) at = addHours(NOW, -4);
    history.push({ at: at, receiptNo: r.receiptNo, by: '본인', kind: '수정', before: { day: 'day1', programs: r.programs.join(',') }, after: { day: '미정', programs: '' } });
    r.day = ''; r.programs = []; r.updatedAt = at;
  })();

  /* ---------- 공통 ---------- */
  function wait(v) { return new Promise(function (res) { setTimeout(function () { res(clone(v)); }, DELAY); }); }
  function fail(code, message, extra) {
    return new Promise(function (_, rej) {
      setTimeout(function () { var e = new Error(message || code); e.code = code; Object.assign(e, extra || {}); rej(e); }, DELAY);
    });
  }
  function mask(p) { return p.slice(0, 3) + '-****-' + p.slice(-4); }
  function hyphen(p) { return p.length === 11 ? p.slice(0, 3) + '-' + p.slice(3, 7) + '-' + p.slice(7) : p.slice(0, 3) + '-' + p.slice(3, 6) + '-' + p.slice(6); }
  // 이메일 가림 (변경이력용): @ 앞 2자만 보이고 나머지 *** — ab***@example.com
  function maskEmail(e) {
    e = String(e || ''); if (!e) return '';
    var at = e.indexOf('@');
    return at < 0 ? e.slice(0, 2) + '***' : e.slice(0, Math.min(2, at)) + '***' + e.slice(at);
  }
  // 관리자는 자료 발송을 위해 이메일 원문을 받는다. programs 는 id 배열, day '' = 미정.
  // mailConfirm / mailReminder: 보낸 시각(ISO) | 'ERR 이유' | 'SKIP' | '' (아직)
  function publicRow(r) {
    return { receiptNo: r.receiptNo, createdAt: r.createdAt, updatedAt: r.updatedAt, status: r.status, name: r.name,
      affiliation: r.affiliation || '', participantType: r.participantType || '', org: r.org, email: r.email || '',
      phoneMasked: mask(r.phone), phoneLast4: r.phone.slice(-4), day: r.day || '', programs: (r.programs || []).slice(),
      consentAt: r.consentAt, lang: r.lang, src: r.src, mailConfirm: r.mailConfirm || '', mailReminder: r.mailReminder || '' };
  }
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  // 참석일에 맞는 세부 프로그램만 남겨 설정 순서(day1 먼저, items 순)로. 고른 날의 items id 만 허용(미정 '' 이면 빈 배열만).
  // 프로그램은 선택 항목 — 날마다 최소 1개 규칙 없음. 규칙에 어긋나면 null
  function normPrograms(list, day) {
    if (!Array.isArray(list)) return null;
    var want = {}, out = [], ok = true;
    list.forEach(function (id) { want[String(id)] = 1; });
    var allowed = {};
    ['day1', 'day2'].forEach(function (dk) {
      if (day !== dk && day !== 'both') return;
      config.program[dk].items.forEach(function (it) { allowed[it.id] = 1; if (want[it.id]) out.push(it.id); });
    });
    Object.keys(want).forEach(function (id) { if (!allowed[id]) ok = false; });
    return ok ? out : null;
  }
  var DAY_VALUES = ['', 'day1', 'day2', 'both'];
  function capIn(cfg, v) { for (var i = 0; i < cfg.days.length; i++) if (cfg.days[i].value === v) return cfg.days[i].capacity; return null; }
  function capOf(v) { for (var i = 0; i < config.days.length; i++) if (config.days[i].value === v) return config.days[i].capacity; return null; }
  // 참석일 미정('')은 none — 어느 날 정원·예상 인원에도 들어가지 않는다
  function counts() {
    var by = { day1: 0, day2: 0, both: 0, none: 0 };
    regs.forEach(function (r) { if (r.status === 'active') by[r.day || 'none']++; });
    return { by: by, d22: by.day1 + by.both, d23: by.day2 + by.both };
  }
  function find(no) { for (var i = 0; i < regs.length; i++) if (regs[i].receiptNo === no) return regs[i]; return null; }
  function log(action, detail) { adminLog.push(Object.assign({ at: tick(), email: ME.email, name: ME.name, action: action }, detail || {})); }

  function filterRows(f) {
    f = f || {};
    var q = String(f.q || '').trim().toLowerCase();
    var qDigits = q.replace(/[^0-9]/g, '');
    var phoneLike = /^[0-9\s\-–.]+$/.test(q);
    var day = f.day || 'all', status = f.status || 'active', aff = f.aff || '', ptype = f.ptype || '', prog = f.program || '';
    var out = regs.filter(function (r) {
      if (status !== 'all' && r.status !== status) return false;
      if (day === 'd22' && r.day !== 'day1' && r.day !== 'both') return false;
      if (day === 'd23' && r.day !== 'day2' && r.day !== 'both') return false;
      if ((day === 'day1' || day === 'day2' || day === 'both') && r.day !== day) return false;
      if (day === 'none' && r.day) return false;
      if (aff && r.affiliation !== aff) return false;
      if (ptype && r.participantType !== ptype) return false;
      if (prog && (r.programs || []).indexOf(prog) < 0) return false;
      if (!q) return true;
      if (r.name.toLowerCase().indexOf(q) >= 0 || r.org.toLowerCase().indexOf(q) >= 0 || r.receiptNo.toLowerCase().indexOf(q) >= 0 ||
        (r.email || '').indexOf(q) >= 0) return true;
      // 전화번호: 숫자·하이픈·공백만 있으면 번호로 본다. 4자리는 뒷자리 일치, 5자리 이상은 부분 일치(010-1234-5678, 1234-5678 등)
      if (!phoneLike || qDigits.length < 4) return false;
      return qDigits.length === 4 ? r.phone.slice(-4) === qDigits : r.phone.indexOf(qDigits) >= 0;
    });
    var parts = String(f.sort || 'createdAt:desc').split(':');
    var key = parts[0], dir = parts[1] === 'asc' ? 1 : -1;
    var dayOrder = { day1: 0, day2: 1, both: 2, '': 3 };
    out.sort(function (a, b) {
      var va = a[key], vb = b[key], c;
      if (key === 'day') c = dayOrder[va || ''] - dayOrder[vb || ''];
      else if (key === 'name' || key === 'org') c = String(va).localeCompare(String(vb), 'ko');
      else c = va < vb ? -1 : va > vb ? 1 : 0;
      if (c === 0) c = a.receiptNo < b.receiptNo ? -1 : 1;
      return c * dir;
    });
    return out;
  }

  /* ---------- 현황 보고 (서버 gas/shared/Report.gs 와 같은 규칙) ----------
     매일 10:00·17:00 시점마다 그 시각의 유효 신청 상태(이력을 거꾸로 되돌려 계산). 모의는 12/8 전 시점을 '소급', 그 뒤를 '정기'로 둔다. */
  var REPORT_FROM = '2026-12-01T17:00:00+09:00', REPORT_UNTIL = '2026-12-23T17:00:00+09:00';
  var reports = null;
  function isoMs(s) { return Date.parse(s); }
  function msIso(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 19) + '+09:00'; }
  function reportSlots(toMs) {
    var out = [], from = isoMs(REPORT_FROM), d0 = isoMs(REPORT_FROM.slice(0, 10) + 'T00:00:00+09:00');
    toMs = Math.min(toMs, isoMs(REPORT_UNTIL));
    for (var d = d0; d <= toMs; d += 86400000) [10, 17].forEach(function (h) { var t = d + h * 3600000; if (t >= from && t <= toMs) out.push(msIso(t)); });
    return out;
  }
  function regsAt(atIso) {
    var t = isoMs(atIso), by = {};
    regs.forEach(function (r) { by[r.receiptNo] = { receiptNo: r.receiptNo, createdAt: r.createdAt, status: r.status, day: r.day || '', programs: (r.programs || []).slice(), participantType: r.participantType || '' }; });
    history.slice().sort(function (a, b) { return a.at < b.at ? -1 : 1; }).reverse().forEach(function (h) {
      var s = by[h.receiptNo];
      if (!s || !(isoMs(h.at) > t)) return;
      if (h.kind === '취소') s.status = 'active';
      else if (h.kind === '복원') s.status = 'canceled';
      else if (h.kind === '수정') {
        var b = h.before || {};
        if ('day' in b) s.day = b.day === '미정' ? '' : String(b.day || '');
        if ('programs' in b) s.programs = String(b.programs || '').split(',').filter(String);
        if ('participantType' in b) s.participantType = String(b.participantType || '');
      }
    });
    return Object.keys(by).map(function (k) { return by[k]; })
      .filter(function (s) { return s.status === 'active' && isoMs(s.createdAt) <= t; })
      .sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : (a.receiptNo < b.receiptNo ? -1 : 1); });
  }
  function reportSummary(list) {
    var out = { total: list.length, days: { day1: 0, day2: 0, both: 0, none: 0 }, programs: {}, noProgram: 0, types: {} };
    list.forEach(function (s) {
      out.days[s.day && out.days[s.day] != null ? s.day : 'none']++;
      if (!s.programs.length) out.noProgram++;
      s.programs.forEach(function (p) { out.programs[p] = (out.programs[p] || 0) + 1; });
      out.types[s.participantType] = (out.types[s.participantType] || 0) + 1;
    });
    return out;
  }
  function makeReport(at, kind, by) {
    var list = regsAt(at), madeAt = kind === '수시' ? at : msIso(isoMs(at) + (kind === '정기' ? 60000 : 7 * 86400000));
    return { at: at, kind: kind, madeAt: madeAt, by: by, total: list.length, summary: reportSummary(list), list: list };
  }
  function ensureReports() {
    if (!reports) reports = reportSlots(isoMs(NOW)).map(function (at) { return makeReport(at, at < '2026-12-08' ? '소급' : '정기', '자동'); });
    return reports;
  }
  function reportPrev(r) { var p = null; ensureReports().forEach(function (x) { if (x.kind !== '수시' && x.at < r.at) p = x; }); return p; }
  function reportLabel(r) {
    var wd = ['일', '월', '화', '수', '목', '금', '토'][new Date(isoMs(r.at) + 9 * 3600000).getUTCDay()];
    return r.at.slice(5, 7) + '.' + r.at.slice(8, 10) + '(' + wd + ') ' + r.at.slice(11, 16) + (r.kind === '수시' ? ' 수시' : ' 시점');
  }
  // 사람 기준 신규·증감 (서버 reportPeopleStats_ 와 같음): 같은 번호의 재신청은 새 사람으로 세지 않는다
  function peopleIndex() {
    var phoneOf = {}, first = {}, byPhone = {};
    regs.forEach(function (r) { phoneOf[r.receiptNo] = r.phone || ''; if (r.phone) (byPhone[r.phone] = byPhone[r.phone] || []).push(r); });
    regs.forEach(function (r) {
      first[r.receiptNo] = !r.phone || byPhone[r.phone].every(function (x) { return x === r || x.createdAt > r.createdAt || (x.createdAt === r.createdAt && x.receiptNo > r.receiptNo); });
    });
    return { phoneOf: phoneOf, first: first };
  }
  function peopleStats(atIso, prevIso) {
    var idx = peopleIndex(), now = regsAt(atIso), day = atIso.slice(0, 10), nowNos = {}, nowPhones = {};
    now.forEach(function (s) { nowNos[s.receiptNo] = true; var ph = idx.phoneOf[s.receiptNo]; if (ph) nowPhones[ph] = true; });
    var todayNew = now.filter(function (s) { return idx.first[s.receiptNo] && s.createdAt.slice(0, 10) === day; }).length;
    if (!prevIso) return { todayNew: todayNew, diff: null };
    var gained = now.filter(function (s) { return idx.first[s.receiptNo] && isoMs(s.createdAt) > isoMs(prevIso); }).length;
    var lost = regsAt(prevIso).filter(function (s) { var ph = idx.phoneOf[s.receiptNo]; return !nowNos[s.receiptNo] && !(ph && nowPhones[ph]); }).length;
    return { todayNew: todayNew, diff: gained - lost };
  }
  function reportItem(r) {
    var p = reportPrev(r), st = peopleStats(r.at, p ? p.at : '');
    return { at: r.at, kind: r.kind, madeAt: r.madeAt, by: r.by, total: r.total, label: reportLabel(r), prevAt: p ? p.at : '', diff: st.diff, todayNew: st.todayNew };
  }

  /* ---------- 문자 · 만족도 조사 (서버 gas/admin/AdminApi.gs 와 같은 모양) ----------
     모의는 '12/22(화) 20:30' 상황을 보여 준다: 1일차는 17:00 에 보냈고 일부 응답, 2일차는 발송 전. */
  var SURVEY_NOW = '2026-12-22T20:30:00+09:00';
  var survey = null, smsRequests = [];
  var SURVEY_PROGS = { day1: [['d1-1', '토크콘서트'], ['d1-2', 'BK21 브릿지 포럼']], day2: [['d2-2', 'R&I 컨퍼런스'], ['d2-1', '대학원혁신 성과공유회'], ['lobby', '로비 프로그램(전시·이벤트존·포토존)']] };
  function ensureSurvey() {
    if (survey) return survey;
    var rng = makeRng(20261222);
    var people = regs.filter(function (r) { return r.status === 'active' && (r.day === 'day1' || r.day === 'both'); });
    var targets = people.map(function (r) { return { receiptNo: r.receiptNo, day: 'day1', lang: r.lang, sentAt: '2026-12-22T17:00:12+09:00', resentAt: '', done: rng() < 0.6 }; });
    var answers = targets.filter(function (t) { return t.done; }).map(function () {
      var q2 = {};
      SURVEY_PROGS.day1.forEach(function (p) { q2[p[0]] = rng() < 0.25 ? 0 : 3 + Math.floor(rng() * 3); });
      return { lang: rng() < 0.06 ? 'en' : 'ko', q1: 3 + Math.floor(rng() * 3), q2: q2, q3: 3 + Math.floor(rng() * 3), q4: rng() < 0.3 ? pick(['좋았어요.', '토크콘서트가 인상 깊었습니다.', '자리가 조금 좁았어요.', '다음에도 참여하고 싶어요.']) : '' };
    });
    survey = { targets: targets, answers: answers };
    return survey;
  }
  function surveyDay(day) {
    var sv = ensureSurvey(), ts = sv.targets.filter(function (t) { return t.day === day; });
    var last = '';
    ts.forEach(function (t) { [t.sentAt, t.resentAt].forEach(function (v) { if (v && v > last) last = v; }); });
    var pending = smsRequests.some(function (q) { return q.day === day && q.status === '대기'; });
    var non = ts.filter(function (t) { return !t.done; }).map(function (t) {
      var r = find(t.receiptNo) || {};
      return { receiptNo: t.receiptNo, name: r.name || '', affiliation: r.affiliation || '', org: r.org || '', participantType: r.participantType || '', lang: t.lang, sentAt: t.sentAt, resentAt: t.resentAt, failed: false };
    });
    var at = config.sms.surveyAt[day], close = config.sms.surveyCloseAt, now = isoMs(SURVEY_NOW), h = new Date(now + 9 * 3600000).getUTCHours();
    var reason = !last || now < isoMs(at) ? '아직 첫 발송 전입니다.' : now > isoMs(close) ? '응답 마감이 지났습니다.' : pending ? '이미 재발송 요청이 대기 중입니다. 5분 안에 발송됩니다.'
      : (h < 8 || h >= 21) ? '문자는 08:00 ~ 21:00 에만 다시 보낼 수 있습니다.' : now - isoMs(last) < 3 * 3600000 ? '마지막 발송 뒤 3시간이 지나야 다시 보낼 수 있습니다. (약 ' + Math.ceil((3 * 3600000 - (now - isoMs(last))) / 60000) + '분 남음)' : !non.length ? '다시 보낼 미응답자가 없습니다.' : '';
    var planned = ts.length || regs.filter(function (r) { return r.status === 'active' && (r.day === day || r.day === 'both'); }).length;
    return {
      day: day, scheduledAt: at, targets: planned, made: ts.length, sent: ts.filter(function (t) { return t.sentAt; }).length, failed: 0,
      responded: ts.filter(function (t) { return t.done; }).length, lastSentAt: last, nonResponders: non,
      resend: { ok: !reason, reason: reason, pending: pending, count: non.length, estCost: non.reduce(function (a, x) { return a + (x.lang === 'en' ? 18 : 18); }, 0) },
      requests: smsRequests.filter(function (q) { return q.day === day; }).map(function (q) { return { at: q.at, by: q.by, status: q.status, doneAt: q.doneAt, count: q.count }; }).reverse()
    };
  }

  function logOf(action) {
    return adminLog.filter(function (l) { return l.action === action; }).sort(function (a, b) { return a.at < b.at ? 1 : -1; });
  }

  /* 소속 · 참여자 유형 목록 변경 요약 — 예) 참여자 유형: 추가 연구교수 · 이름 수정 기타 → 일반 · 순서 변경 */
  function listChanges(label, aa, ab) {
    if (JSON.stringify(aa) === JSON.stringify(ab)) return '';
    function byId(list) { var m = {}; list.forEach(function (x) { m[x.id] = x; }); return m; }
    var ma = byId(aa), mb = byId(ab), parts = [];
    var added = ab.filter(function (x) { return !ma[x.id]; }).map(function (x) { return x.ko; });
    var removed = aa.filter(function (x) { return !mb[x.id]; }).map(function (x) { return x.ko; });
    var renamed = ab.filter(function (x) { return ma[x.id] && (ma[x.id].ko !== x.ko || ma[x.id].en !== x.en); }).map(function (x) {
      return ma[x.id].ko !== x.ko ? ma[x.id].ko + ' → ' + x.ko : x.ko + '(영문)';
    });
    var keepA = aa.filter(function (x) { return mb[x.id]; }).map(function (x) { return x.id; }).join(',');
    var keepB = ab.filter(function (x) { return ma[x.id]; }).map(function (x) { return x.id; }).join(',');
    if (added.length) parts.push('추가 ' + added.join(', '));
    if (removed.length) parts.push('삭제 ' + removed.join(', '));
    if (renamed.length) parts.push('이름 수정 ' + renamed.join(', '));
    if (keepA !== keepB) parts.push('순서 변경');
    return label + ': ' + (parts.length ? parts.join(' · ') : '내용 수정');
  }

  /* 설정 변경 요약 — 변경 기록에 남길 문장 */
  function configChanges(a, b) {
    var out = [];
    function dt(s) { return s ? s.slice(0, 10).replace(/-/g, '.') + ' ' + s.slice(11, 16) : '없음'; }
    function cap(v) { return v == null ? '없음' : v + '명'; }
    if (a.open !== b.open) out.push('접수 받기: ' + (a.open ? '켜짐' : '꺼짐') + ' → ' + (b.open ? '켜짐' : '꺼짐'));
    if (a.closeAt !== b.closeAt) out.push('마감 일시: ' + dt(a.closeAt) + ' → ' + dt(b.closeAt));
    [['day1', '22일'], ['day2', '23일']].forEach(function (x) {
      var ca = capIn(a, x[0]), cb = capIn(b, x[0]);
      if (ca !== cb) out.push(x[1] + ' 정원: ' + cap(ca) + ' → ' + cap(cb));
    });
    [['affiliations', '소속'], ['participantTypes', '참여자 유형']].forEach(function (x) {
      var line = listChanges(x[1], a[x[0]] || [], b[x[0]] || []);
      if (line) out.push(line);
    });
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
    if (!!a.showSpeakers !== !!b.showSpeakers) out.push('연사 이름 공개: ' + (a.showSpeakers ? '켜짐' : '꺼짐') + ' → ' + (b.showSpeakers ? '켜짐' : '꺼짐'));
    if (JSON.stringify(a.tagline) !== JSON.stringify(b.tagline)) out.push('태그라인 수정');
    if (JSON.stringify(a.contact) !== JSON.stringify(b.contact)) out.push('문의처 수정');
    var ba = a.benefits || [], bb = b.benefits || [];
    if (JSON.stringify(ba) !== JSON.stringify(bb)) out.push('사전등록 혜택 문구: ' + (ba.length !== bb.length ? ba.length + '개 → ' + bb.length + '개' : '내용 수정'));
    if (a.confirmMail !== b.confirmMail) out.push('신청 확인 메일: ' + (a.confirmMail ? '켜짐' : '꺼짐') + ' → ' + (b.confirmMail ? '켜짐' : '꺼짐'));
    if ((a.reminderAt || '') !== (b.reminderAt || '')) out.push('리마인드 메일 예약: ' + dt(a.reminderAt) + ' → ' + dt(b.reminderAt));
    if ((a.materialsUrl || '') !== (b.materialsUrl || '')) out.push('행사 자료 링크: ' + (!a.materialsUrl ? '없음 → 넣음' : !b.materialsUrl ? '지움' : '수정'));
    var sa = a.sms || {}, sb = b.sms || {}, onoff = function (v) { return v ? '켜짐' : '꺼짐'; };
    if (!!sa.confirm !== !!sb.confirm) out.push('신청 확인 문자: ' + onoff(sa.confirm) + ' → ' + onoff(sb.confirm));
    if ((sa.noticeAt || '') !== (sb.noticeAt || '')) out.push('행사 안내 문자 예약: ' + dt(sa.noticeAt) + ' → ' + dt(sb.noticeAt));
    if (((sa.surveyAt || {}).day1 || '') !== ((sb.surveyAt || {}).day1 || '')) out.push('1일차 만족도 조사 발송: ' + dt((sa.surveyAt || {}).day1) + ' → ' + dt((sb.surveyAt || {}).day1));
    if (((sa.surveyAt || {}).day2 || '') !== ((sb.surveyAt || {}).day2 || '')) out.push('2일차 만족도 조사 발송: ' + dt((sa.surveyAt || {}).day2) + ' → ' + dt((sb.surveyAt || {}).day2));
    if ((sa.surveyCloseAt || '') !== (sb.surveyCloseAt || '')) out.push('만족도 조사 응답 마감: ' + dt(sa.surveyCloseAt) + ' → ' + dt(sb.surveyCloseAt));
    return out;
  }

  /* ---------- 공개 함수 ---------- */
  var API = {
    adminWhoAmI: function () { return wait(ME); },

    /* 집계 기준
       - total: 유효 신청(현재 상태 '신청'), canceled: 현재 상태 '취소', createdTotal = total + canceled (신청일 기준 전체)
       - daily[].count: 그날 새로 들어온 신청(신청일 기준, 이후 취소된 건 포함)
       - daily[].canceled / restored: 그날 처리된 취소·복원(처리일 기준)
       - daily[].cumulative: 그날 끝 기준 유효 신청 = 누적 신규 − 누적 취소 + 누적 복원. 마지막 값 = total
       - visits / visitSubmits: 방문집계 합(경로별 + total), visitSubmits 는 취소 포함 접수. conversion = 신청 ÷ 방문
       - visitsDaily: [{date, visits, submits}], visitsUpdatedAt: 방문수 마지막 반영 시각 */
    adminGetSummary: function () {
      if (failing('summary')) return fail('SERVER', '접수 현황을 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
      var c = counts();
      var canceled = regs.filter(function (r) { return r.status === 'canceled'; }).length;
      var src = { sms: 0, qr: 0, web: 0, direct: 0 };
      var perDay = {}, cancelDay = {}, restoreDay = {};
      regs.forEach(function (r) {
        if (r.status === 'active') src[r.src]++;
        var d = r.createdAt.slice(0, 10);
        perDay[d] = (perDay[d] || 0) + 1;
      });
      history.forEach(function (h) {
        var d = h.at.slice(0, 10);
        if (h.kind === '취소') cancelDay[d] = (cancelDay[d] || 0) + 1;
        if (h.kind === '복원') restoreDay[d] = (restoreDay[d] || 0) + 1;
      });
      var daily = [], cum = 0, last = Number(NOW.slice(8, 10));
      for (var d = 1; d <= Math.min(last, 19); d++) {
        var key = '2026-12-' + pad(d, 2), n = perDay[key] || 0, cx = cancelDay[key] || 0, rs = restoreDay[key] || 0;
        cum += n - cx + rs;
        daily.push({ date: key, count: n, canceled: cx, restored: rs, cumulative: cum, note: PROMOS[d] || '' });
      }
      // 방문·신청 전환 (방문집계 전체 날짜 합, 개인 식별 없음). 방문 0 이면 전환율 null
      var visits = { sms: 0, qr: 0, web: 0, direct: 0, total: 0 }, vsub = { sms: 0, qr: 0, web: 0, direct: 0, total: 0 }, vday = {};
      visitRows.forEach(function (v) {
        visits[v.src] += v.visits; visits.total += v.visits;
        vsub[v.src] += v.apps; vsub.total += v.apps;
        var x = vday[v.date] || (vday[v.date] = { date: v.date, visits: 0, submits: 0 });
        x.visits += v.visits; x.submits += v.apps;
      });
      var conversion = {};
      Object.keys(visits).forEach(function (k) { conversion[k] = visits[k] > 0 ? Math.round(vsub[k] / visits[k] * 10000) / 10000 : null; });
      // 소속별 · 참여자 유형별 · 세부 프로그램별 (유효 신청 기준). 설정에 없는 값·빈 값은 _other, 지워진 프로그램은 removed 로 뒤에
      var byAff = { _other: 0 }, byType = { _other: 0 }, progCount = {}, known = {}, byProgram = [];
      config.affiliations.forEach(function (a) { byAff[a.id] = 0; });
      config.participantTypes.forEach(function (a) { byType[a.id] = 0; });
      function bump(map, id) { if (id && id !== '_other' && Object.prototype.hasOwnProperty.call(map, id)) map[id]++; else map._other++; }
      regs.forEach(function (r) {
        if (r.status !== 'active') return;
        bump(byAff, r.affiliation); bump(byType, r.participantType);
        (r.programs || []).forEach(function (id) { progCount[id] = (progCount[id] || 0) + 1; });
      });
      ['day1', 'day2'].forEach(function (dk) {
        config.program[dk].items.forEach(function (it) {
          known[it.id] = 1;
          byProgram.push({ id: it.id, day: dk, ko: it.ko, en: it.en, count: progCount[it.id] || 0 });
        });
      });
      Object.keys(progCount).sort().forEach(function (id) {
        if (!known[id]) byProgram.push({ id: id, day: /^d2-/.test(id) ? 'day2' : 'day1', ko: id, en: id, count: progCount[id], removed: true });
      });
      // 메일 현황: Sent = 시각이 찍힌 유효 신청, Failed = ERR, Pending = 유효 신청 중 이메일 있고 빈 칸. quota 등은 _mailStatus(없으면 null)
      var mail = { confirmMail: !!config.confirmMail, confirmSent: 0, confirmFailed: 0, confirmPending: 0,
        reminderAt: config.reminderAt || '', reminderSent: 0, reminderPending: 0, materialsUrl: config.materialsUrl || '',
        quota: mailStatus ? mailStatus.quota : null, quotaCheckedAt: mailStatus ? mailStatus.checkedAt : null,
        lastRunAt: mailStatus ? mailStatus.lastRunAt : null, lastError: mailStatus ? (mailStatus.lastError || '') : null };
      regs.forEach(function (r) {
        if (r.status !== 'active') return;
        var mc = r.mailConfirm || '', mr = r.mailReminder || '';
        if (/^ERR/.test(mc)) mail.confirmFailed++; else if (mc && mc !== 'SKIP') mail.confirmSent++; else if (!mc && r.email) mail.confirmPending++;
        if (mr && mr !== 'SKIP' && !/^ERR/.test(mr)) mail.reminderSent++; else if (!mr && r.email) mail.reminderPending++;
      });
      return wait({
        byAff: byAff, byType: byType, byProgram: byProgram, mail: mail,
        total: c.by.day1 + c.by.day2 + c.by.both + c.by.none, canceled: canceled, createdTotal: regs.length, byDay: c.by,
        perDate: { d22: c.d22, d23: c.d23 },
        capacity: { d22: capOf('day1'), d23: capOf('day2') },
        daily: daily, bySrc: src, open: config.open, closeAt: config.closeAt, generatedAt: nowIso(),
        visits: visits, visitSubmits: vsub, conversion: conversion,
        visitsDaily: Object.keys(vday).sort().map(function (k) { return vday[k]; }), visitsUpdatedAt: VISITS_UPDATED_AT
      });
    },

    /* {q, day: all|day1|day2|both|d22|d23|none, status: active|canceled|all, aff: 소속 id|'', ptype: 참여자 유형 id|'', program: 프로그램 id|'', sort: 'key:asc|desc'}
       none = 참석일 미정, d22 = day1 + both, d23 = day2 + both (미정은 어느 쪽에도 안 들어간다)
       q 는 이름·소속·접수번호·이메일, 숫자만이면 전화번호에도 걸린다 */
    adminList: function (f) {
      if (failing('list')) return fail('SERVER', '신청자 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
      var rows = filterRows(f).map(publicRow);
      return wait({ rows: rows, total: rows.length, generatedAt: nowIso() });
    },

    /* patch: {name?, affiliation?, participantType?, org?, phone?, email?, day?, programs?} — 없는 항목은 그대로 둔다.
       day '' (미정) 로 바꾸면 programs 도 비운다. 참석일만 바꾸고 programs 가 없으면 새 참석일에 맞는 것만 남긴다 */
    adminUpdate: function (receiptNo, patch) {
      var r = find(receiptNo);
      if (!r) return fail('NOT_FOUND', '신청 건을 찾지 못했습니다.');
      patch = patch || {};
      var fields = {};
      if ('name' in patch) { var n = String(patch.name).trim(); if (!n || n.length > 40) fields.name = true; else patch.name = n; }
      if ('org' in patch) { var o = String(patch.org).trim(); if (!o || o.length > 60) fields.org = true; else patch.org = o; }
      if ('phone' in patch) {
        var p = String(patch.phone).replace(/\D/g, '');
        if (!/^01[016789]\d{7,8}$/.test(p)) fields.phone = true;
        else {
          var dup = regs.some(function (x) { return x !== r && x.phone === p && x.status === 'active'; });
          if (dup) return fail('DUPLICATE', '같은 휴대전화번호로 신청한 건이 이미 있습니다.');
          patch.phone = p;
        }
      }
      if ('day' in patch) { patch.day = patch.day == null ? '' : String(patch.day); if (DAY_VALUES.indexOf(patch.day) < 0 || patch.day === '') fields.day = true; }   // 미정으로는 못 바꾼다(2026-12-08)
      // 소속·참여자 유형·이메일·세부 프로그램: patch 에 없으면 기존 값 유지
      [['affiliation', config.affiliations], ['participantType', config.participantTypes]].forEach(function (x) {
        if (!(x[0] in patch)) return;
        var v = String(patch[x[0]] == null ? '' : patch[x[0]]);
        if (!idIn(x[1], v)) fields[x[0]] = true; else patch[x[0]] = v;
      });
      if ('email' in patch) {
        var em = String(patch.email == null ? '' : patch.email).trim().toLowerCase();
        if (!em || em.length > 100 || !EMAIL_RE.test(em)) fields.email = true; else patch.email = em;
      }
      if (('programs' in patch || 'day' in patch) && !fields.day) {
        var nd = 'day' in patch ? patch.day : r.day;
        var pr = 'programs' in patch ? normPrograms(patch.programs, nd)
          : (r.programs || []).filter(function (id) { return (normPrograms([id], nd) || []).length; });
        if (!pr) fields.programs = true; else patch.programs = pr;
      }
      if (Object.keys(fields).length) return fail('VALIDATION', '입력값을 확인해 주시기 바랍니다.', { fields: fields });
      if (r.status === 'canceled') return fail('CANCELED', '취소된 신청은 복원한 뒤 수정할 수 있습니다.');
      // 변경이력: 전화번호·이메일은 가린 값, 세부 프로그램은 쉼표 문자열, 참석일 '' 는 '미정'으로 남긴다 (diffReg_ 와 같음)
      var KEYS = ['name', 'affiliation', 'participantType', 'org', 'phone', 'email', 'day', 'programs'];
      function histOf(k, v) {
        if (k === 'phone') return mask(v);
        if (k === 'email') return maskEmail(v);
        if (k === 'programs') return (v || []).join(',');
        if (k === 'day') return v || '미정';
        return v == null ? '' : v;
      }
      var before = {}, after = {};
      KEYS.forEach(function (k) {
        if (!(k in patch)) return;
        var same = k === 'programs' ? (patch[k] || []).join(',') === (r[k] || []).join(',') : patch[k] === (r[k] == null ? '' : r[k]);
        if (!same) { before[k] = histOf(k, r[k]); after[k] = histOf(k, patch[k]); }
      });
      if (!Object.keys(after).length) return wait(publicRow(r));
      KEYS.forEach(function (k) { if (k in patch) r[k] = k === 'programs' ? patch[k].slice() : patch[k]; });
      r.updatedAt = tick();
      history.push({ at: r.updatedAt, receiptNo: r.receiptNo, by: ME.email, kind: '수정', before: before, after: after });
      log('수정', { receiptNo: r.receiptNo });
      return wait(publicRow(r));
    },

    adminCancel: function (receiptNo) {
      var r = find(receiptNo);
      if (!r) return fail('NOT_FOUND', '신청 건을 찾지 못했습니다.');
      if (r.status === 'canceled') return wait(publicRow(r));
      r.status = 'canceled'; r.updatedAt = tick();
      history.push({ at: r.updatedAt, receiptNo: r.receiptNo, by: ME.email, kind: '취소', before: { status: 'active' }, after: { status: 'canceled' } });
      log('수정', { receiptNo: r.receiptNo, detail: '취소' });
      return wait(publicRow(r));
    },

    adminRestore: function (receiptNo) {
      var r = find(receiptNo);
      if (!r) return fail('NOT_FOUND', '신청 건을 찾지 못했습니다.');
      if (r.status === 'active') return wait(publicRow(r));
      var dup = regs.some(function (x) { return x !== r && x.phone === r.phone && x.status === 'active'; });
      if (dup) return fail('DUPLICATE', '같은 휴대전화번호로 신청한 다른 건이 있어 복원할 수 없습니다.');
      var c = counts(), c22 = capOf('day1'), c23 = capOf('day2');
      var on22 = r.day === 'day1' || r.day === 'both', on23 = r.day === 'day2' || r.day === 'both'; // 미정은 정원과 무관
      if ((on22 && c22 != null && c.d22 >= c22) || (on23 && c23 != null && c.d23 >= c23)) {
        return fail('DAY_FULL', '참석일 정원이 가득 차 복원할 수 없습니다. 정원을 늘리거나 참석일을 바꿔 주시기 바랍니다.');
      }
      r.status = 'active'; r.updatedAt = tick();
      history.push({ at: r.updatedAt, receiptNo: r.receiptNo, by: ME.email, kind: '복원', before: { status: 'canceled' }, after: { status: 'active' } });
      log('수정', { receiptNo: r.receiptNo, detail: '복원' });
      return wait(publicRow(r));
    },

    adminHistory: function (receiptNo) {
      return wait(history.filter(function (h) { return h.receiptNo === receiptNo; })
        .sort(function (a, b) { return a.at < b.at ? 1 : -1; }));
    },

    adminGetConfig: function () {
      if (failing('config')) return fail('SERVER', '설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
      return wait(config);
    },

    adminSaveConfig: function (cfg) {
      if (!cfg || !cfg.days || !cfg.program) return fail('VALIDATION', '설정 형식이 올바르지 않습니다.');
      // 소속·참여자 유형: 각각 1~20개, id 고유(영문 소문자·숫자·_-, 20자까지, '_other' 금지), 국문 이름 1~30자, 영문 0~60자
      function cleanList(list) {
        if (!Array.isArray(list) || list.length < 1 || list.length > 20) return null;
        var seen = {}, out = list.map(function (a) { return { id: String((a && a.id) || '').trim(), ko: String((a && a.ko) || '').trim(), en: String((a && a.en) || '').trim() }; });
        var bad = out.some(function (a) {
          var b = !/^[a-z0-9_-]{1,20}$/.test(a.id) || a.id === '_other' || seen[a.id] || !a.ko || a.ko.length > 30 || a.en.length > 60;
          seen[a.id] = 1;
          return b;
        });
        return bad ? null : out;
      }
      var affs = cleanList(cfg.affiliations);
      if (!affs) return fail('VALIDATION', '소속을 확인해 주시기 바랍니다. 1~20개, 국문 이름은 1~30자, 영문 이름은 60자까지입니다.', { fields: { affiliations: true } });
      var types = cleanList(cfg.participantTypes);
      if (!types) return fail('VALIDATION', '참여자 유형을 확인해 주시기 바랍니다. 1~20개, 국문 이름은 1~30자, 영문 이름은 60자까지입니다.', { fields: { participantTypes: true } });
      cfg.affiliations = affs; cfg.participantTypes = types;
      // 사전등록 혜택: 0~5개, 국문 1~80자 필수, 영문 0~160자, 아이콘 doc·gift·''
      var bens = Array.isArray(cfg.benefits) && cfg.benefits.length <= 5 ? cfg.benefits.map(function (x) { return { ko: String((x && x.ko) || '').trim(), en: String((x && x.en) || '').trim(), icon: (x && x.icon) || '' }; }) : null;
      if (!bens || bens.some(function (x) { return !x.ko || x.ko.length > 80 || x.en.length > 160 || ['', 'doc', 'gift'].indexOf(x.icon) < 0; })) {
        return fail('VALIDATION', '사전등록 혜택 문구를 확인해 주시기 바랍니다. 5개까지, 국문은 1~80자, 영문은 160자까지입니다.', { fields: { benefits: true } });
      }
      cfg.benefits = bens;
      // 메일: 확인 메일 켜기/끄기, 리마인드 예약('' 또는 날짜), 행사 자료 링크('' 또는 https://, 500자까지)
      if (typeof cfg.confirmMail !== 'boolean') return fail('VALIDATION', '신청 확인 메일 설정을 확인해 주시기 바랍니다.', { fields: { confirmMail: true } });
      cfg.reminderAt = String(cfg.reminderAt || '').trim();
      if (cfg.reminderAt && isNaN(Date.parse(cfg.reminderAt))) return fail('VALIDATION', '리마인드 메일 발송 시각을 확인해 주시기 바랍니다.', { fields: { reminderAt: true } });
      // 문자 설정 (서버 cleanConfig_ sms() 와 같은 규칙)
      var sm = cfg.sms && typeof cfg.sms === 'object' ? cfg.sms : clone(config.sms), smAt = sm.surveyAt || {};
      if (typeof sm.confirm !== 'boolean') return fail('VALIDATION', '신청 확인 문자 설정을 확인해 주시기 바랍니다.', { fields: { smsConfirm: true } });
      var smWhen = [['noticeAt', sm.noticeAt, 'smsNoticeAt', '행사 안내 문자 발송 시각'], ['day1', smAt.day1, 'surveyAt1', '1일차 만족도 조사 발송 시각'],
        ['day2', smAt.day2, 'surveyAt2', '2일차 만족도 조사 발송 시각'], ['surveyCloseAt', sm.surveyCloseAt, 'surveyCloseAt', '만족도 조사 응답 마감']];
      for (var si = 0; si < smWhen.length; si++) {
        var sv = String(smWhen[si][1] || '').trim();
        if (sv && isNaN(Date.parse(sv))) { var sf = {}; sf[smWhen[si][2]] = true; return fail('VALIDATION', smWhen[si][3] + '을(를) 확인해 주시기 바랍니다.', { fields: sf }); }
      }
      if (sm.surveyCloseAt && [smAt.day1, smAt.day2].some(function (v) { return v && Date.parse(v) >= Date.parse(sm.surveyCloseAt); })) {
        return fail('VALIDATION', '만족도 조사 응답 마감은 발송 시각보다 뒤여야 합니다.', { fields: { surveyCloseAt: true } });
      }
      cfg.sms = { confirm: sm.confirm, noticeAt: sm.noticeAt || '', surveyAt: { day1: smAt.day1 || '', day2: smAt.day2 || '' }, surveyCloseAt: sm.surveyCloseAt || '' };
      cfg.materialsUrl = String(cfg.materialsUrl || '').trim();
      if (cfg.materialsUrl && (!/^https:\/\/\S+$/.test(cfg.materialsUrl) || cfg.materialsUrl.length > 500)) {
        return fail('VALIDATION', '행사 자료 링크는 https:// 로 시작하는 주소(500자까지)로 넣어 주시기 바랍니다.', { fields: { materialsUrl: true } });
      }
      delete cfg._mailStatus;
      // 세부 프로그램 id: 비었으면 d1-/d2- + 무작위 4자로 채우고, 겹치면 저장하지 않는다
      var seenProg = {}, progDup = false;
      ['day1', 'day2'].forEach(function (dk, di) {
        ((cfg.program[dk] || {}).items || []).forEach(function (it) {
          if (!it.id) { do { it.id = 'd' + (di + 1) + '-' + Math.random().toString(36).slice(2, 6); } while (seenProg[it.id] || it.id.length < 7); }
          if (seenProg[it.id]) progDup = true;
          seenProg[it.id] = 1;
        });
      });
      if (progDup) return fail('VALIDATION', '세부 프로그램 ID가 겹칩니다. 새로고침한 뒤 다시 저장해 주시기 바랍니다.', { fields: { program: true } });
      var c = counts();
      cfg.days.forEach(function (d) {
        var cap = d.value === 'both' ? null : d.capacity;
        if (d.value === 'both') {
          var c1 = capIn(cfg, 'day1'), c2 = capIn(cfg, 'day2');
          var a = c1 == null ? Infinity : c1 - c.d22, b = c2 == null ? Infinity : c2 - c.d23;
          var m = Math.min(a, b);
          d.capacity = null; d.remaining = m === Infinity ? null : Math.max(0, m);
        } else {
          d.remaining = cap == null ? null : Math.max(0, cap - (d.value === 'day1' ? c.d22 : c.d23));
        }
      });
      var changes = configChanges(config, cfg);
      config = clone(cfg);
      if (changes.length) log('설정변경', { changes: changes });
      return wait(config);
    },

    /* kind: xlsx | csv | badge | stats | statsXlsx. 기록을 남기고, 명단 내보내기면 전체 번호가 든 행을 돌려준다. */
    adminLogExport: function (kind, filter) {
      if (failing('export')) return fail('SERVER', '내보내기 기록을 남기지 못해 파일을 만들지 않았습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
      var isStats = kind === 'stats' || kind === 'statsXlsx';
      var rows = isStats ? [] : filterRows(filter);
      if (kind === 'badge') rows = rows.filter(function (r) { return r.status === 'active'; });
      var full = rows.map(function (r) {
        var o = publicRow(r); o.phone = hyphen(r.phone); return o;
      });
      var entry = { at: tick(), email: ME.email, name: ME.name, action: '내보내기', kind: kind,
        filterText: (filter && filter.label) || (isStats ? '접수 통계' : '전체'), count: full.length };
      adminLog.push(entry);
      return wait({ entry: entry, rows: full });
    },

    /* 현황 보고 시점 목록 (최근 순) */
    adminReportList: function () {
      if (failing('report')) return fail('SERVER', '현황 보고서 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
      var list = ensureReports().slice().sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
      return wait(list.map(reportItem).reverse());
    },

    /* 지금 기준으로 만들기 — '수시'. 1분 안에 다시 누르면 방금 만든 것 */
    adminReportMake: function () {
      if (failing('reportMake')) return fail('SERVER', '현황 보고서를 만들지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
      var list = ensureReports(), last = null;
      list.forEach(function (r) { if (r.kind === '수시' && (!last || r.madeAt > last.madeAt)) last = r; });
      if (!(last && isoMs(NOW) - isoMs(last.madeAt) < 60000)) { last = makeReport(tick(), '수시', ME.email); list.push(last); }
      return wait(reportItem(last));
    },

    /* 내려받기 자료 — 이름·소속은 지금 행. 내보내기 기록(report)을 남긴다 */
    adminReportData: function (at, kind) {
      if (failing('reportData')) return fail('SERVER', '현황 보고서 자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
      var list = ensureReports(), rep = null;
      list.forEach(function (r) { if (r.at === at && r.kind === kind) rep = r; });
      if (!rep) return fail('NOT_FOUND', '그 시점 보고서를 찾지 못했습니다. 새로고침해 주시기 바랍니다.');
      var prev = reportPrev(rep);
      var pick = function (r) { return { at: r.at, kind: r.kind, total: r.total, summary: r.summary }; };
      var trend = list.filter(function (r) { return r.kind !== '수시' && r.at <= rep.at; }).sort(function (a, b) { return a.at < b.at ? -1 : 1; }).map(pick);
      if (rep.kind === '수시') trend.push(pick(rep));
      var people = rep.list.map(function (s) {
        var r = find(s.receiptNo) || {};
        return { receiptNo: s.receiptNo, createdAt: r.createdAt || '', name: r.name || '', affiliation: r.affiliation || '', org: r.org || '', day: s.day, programs: s.programs.slice(), participantType: s.participantType };
      });
      var programs = [];
      ['day1', 'day2'].forEach(function (dk) { (config.program[dk].items || []).forEach(function (it) { programs.push({ id: it.id, day: dk, time: it.time || '', ko: it.ko || '', place: it.place || '' }); }); });
      var label = reportLabel(rep);
      var entry = { at: tick(), email: ME.email, name: ME.name, action: '내보내기', kind: 'report', filterText: '현황 보고서 · ' + label, count: people.length };
      adminLog.push(entry);
      return wait({ report: { at: rep.at, kind: rep.kind, madeAt: rep.madeAt, by: rep.by, total: rep.total, summary: rep.summary, label: label },
        prev: prev ? { at: prev.at, kind: prev.kind, total: prev.total, summary: prev.summary, label: reportLabel(prev) } : null,
        stats: peopleStats(rep.at, prev ? prev.at : ''), trend: trend, people: people, programs: programs,
        participantTypes: config.participantTypes.map(function (t) { return { id: t.id, ko: t.ko }; }),
        affiliations: config.affiliations.map(function (a) { return { id: a.id, ko: a.ko }; }), entry: entry });
    },

    /* 문자 · 만족도 조사 현황 */
    adminSurveyStatus: function () {
      if (failing('survey')) return fail('SERVER', '문자·만족도 조사 현황을 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.');
      var active = regs.filter(function (r) { return r.status === 'active' && r.day; });
      return wait({
        sms: {
          status: { ready: true, balance: 48650, lastRunAt: '2026-12-22T20:25:03+09:00', lastError: '' },
          confirm: { sent: active.length - 3, failed: 1, on: !!config.sms.confirm }, link: { sent: 4, failed: 0 },
          notice: { sent: active.length - 1, failed: 1, at: config.sms.noticeAt, pending: 0 }, surveyCloseAt: config.sms.surveyCloseAt
        },
        days: [surveyDay('day1'), surveyDay('day2')], generatedAt: SURVEY_NOW
      });
    },

    /* 미응답자에게 다시 보내기 — 요청만 남긴다(서버는 5분 안에 보냄) */
    adminSurveyResend: function (day) {
      if (day !== 'day1' && day !== 'day2') return fail('VALIDATION', '날짜를 확인해 주시기 바랍니다.');
      var st = surveyDay(day);
      if (!st.resend.ok) return fail('VALIDATION', st.resend.reason);
      smsRequests.push({ at: tick(), by: ME.email, status: '대기', doneAt: '', count: 0, day: day });
      log('문자재발송', { day: day, count: st.resend.count });
      return wait({ queued: true, day: day, count: st.resend.count, estCost: st.resend.estCost });
    },

    /* 결과 엑셀 자료 (익명) */
    adminSurveyResults: function (day) {
      if (day !== 'day1' && day !== 'day2') return fail('VALIDATION', '날짜를 확인해 주시기 바랍니다.');
      var sv = ensureSurvey(), st = surveyDay(day);
      var entry = { at: tick(), email: ME.email, name: ME.name, action: '내보내기', kind: 'survey', filterText: '만족도 조사 결과 · ' + (day === 'day1' ? '1일차' : '2일차'), count: day === 'day1' ? sv.answers.length : 0 };
      adminLog.push(entry);
      return wait({
        day: day, title: day === 'day1' ? '1일차 만족도 조사 (12.22 토크콘서트 · BK21 브릿지 포럼)' : '2일차 만족도 조사 (12.23 R&I 컨퍼런스 · 대학원혁신 성과공유회)',
        date: day === 'day1' ? '2026-12-22' : '2026-12-23',
        questions: { q1: '오늘 행사에 전반적으로 얼마나 만족하셨습니까?', q2: '참석하신 프로그램별 만족도를 선택해 주시기 바랍니다.', q3: '다음에도 이런 행사가 열리면 참여하시겠습니까?', q4: '좋았던 점이나 아쉬웠던 점을 한마디 남겨 주시기 바랍니다.' },
        programs: SURVEY_PROGS[day].map(function (p) { return { id: p[0], label: p[1] }; }),
        scale: { sat: ['매우 불만족', '불만족', '보통', '만족', '매우 만족'], again: ['전혀 아니다', '아니다', '보통이다', '그렇다', '매우 그렇다'], na: '참석 안 함' },
        targets: st.targets, sent: st.sent, responded: st.responded, answers: day === 'day1' ? clone(sv.answers) : [], entry: entry
      });
    },

    /* 모의 전용 보조: 내보내기 기록 조회 (Apps Script 에서는 관리자로그 시트에서 action=내보내기 만 읽는다) */
    adminExportLog: function () { return wait(logOf('내보내기')); },

    /* 설정 변경 기록 (관리자로그 시트의 action=설정변경). changes: 사람이 읽는 변경 요약 문장 배열 */
    adminConfigLog: function () { return wait(logOf('설정변경')); },

    /* 관리자 로그인 기록 (관리자로그 시트의 action=로그인) */
    adminAccessLog: function () { return wait(logOf('로그인')); }
  };

  global.AdminAPI = API;
})(window);
