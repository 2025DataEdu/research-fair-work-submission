// Apps Script 백엔드 테스트 (의존성 없음): node tools/test-gas.mjs [-v]
// gas/shared/*.gs + gas/api/Api.gs 를 'api' vm 컨텍스트에, gas/shared/*.gs + gas/admin/AdminApi.gs 를 'admin' 컨텍스트에 올린다.
// 두 프로젝트는 setup()·doGet() 처럼 같은 이름의 전역 함수를 가지므로 실제처럼 따로 띄우고,
// 스프레드시트 하나(가짜)만 같이 쓴다. 스크립트 속성·캐시·잠금은 실제와 같이 프로젝트마다 따로다.
// 가짜 시트는 실제 시트의 함정을 흉내 낸다: 글자 서식(@)이 아닌 칸에 숫자 문자열을 쓰면 숫자로 바뀌고(앞자리 0 사라짐),
// = 로 시작하는 문자열은 수식이 되므로 오류로 잡는다. '신청' 탭 데이터 행은 잠금 없이 쓰면 오류.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERBOSE = process.argv.includes('-v');

/* =================== 가짜 Google 서비스 =================== */
const shared = { locksHeld: 0, books: new Map() };

class FakeRange {
  constructor(sheet, r, c, nr, nc) {
    if (r < 1 || c < 1 || nr < 1 || nc < 1) throw new Error(`범위 오류 getRange(${r},${c},${nr},${nc}) — 실제 시트도 0행 범위는 예외`);
    if (r + nr - 1 > sheet.maxRows) throw new Error(`범위가 시트 크기(${sheet.maxRows}행)를 넘어요: ${r}+${nr}`);
    Object.assign(this, { sheet, r, c, nr, nc });
  }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) {
      const row = [];
      for (let j = 0; j < this.nc; j++) row.push(this.sheet.get(this.r + i, this.c + j));
      out.push(row);
    }
    return out;
  }
  setValues(vals) {
    if (vals.length !== this.nr || vals.some((row) => row.length !== this.nc)) {
      throw new Error(`setValues 크기 불일치: 범위 ${this.nr}x${this.nc}, 값 ${vals.length}x${vals[0] && vals[0].length}`);
    }
    this.sheet.guard(this.r, this.nr);
    vals.forEach((row, i) => row.forEach((v, j) => this.sheet.set(this.r + i, this.c + j, v)));
    return this;
  }
  setValue(v) { return this.setValues([[v]]); }
  clearContent() {
    this.sheet.guard(this.r, this.nr);
    for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sheet.cells.delete(`${this.r + i},${this.c + j}`);
    return this;
  }
  setNumberFormat(f) { this.sheet.formats.push({ r1: this.r, r2: this.r + this.nr - 1, c1: this.c, c2: this.c + this.nc - 1, f }); return this; }
  setFontWeight() { return this; }
}

class FakeSheet {
  constructor(name) { this.name = name; this.cells = new Map(); this.formats = []; this.maxRows = 1000; this.frozen = 0; }
  fmt(r, c) { for (let i = this.formats.length - 1; i >= 0; i--) { const x = this.formats[i]; if (r >= x.r1 && r <= x.r2 && c >= x.c1 && c <= x.c2) return x.f; } return ''; }
  get(r, c) { const v = this.cells.get(`${r},${c}`); return v === undefined ? '' : v; }
  set(r, c, v) {
    if (v === null || v === undefined) v = '';
    if (typeof v === 'string') {
      if (v.startsWith("'")) v = v.slice(1);                       // 작은따옴표 = 글자로 강제, 표시·읽기에는 빠짐
      else if (v.startsWith('=')) throw new Error(`수식이 써졌어요(${this.name} ${r},${c}): ${v}`);
      else if (this.fmt(r, c) !== '@') {                            // 자동 서식: 숫자·참거짓 문자열은 값이 바뀐다
        if (/^-?\d+(\.\d+)?$/.test(v)) v = Number(v);
        else if (/^(true|false)$/i.test(v)) v = v.toLowerCase() === 'true';
      }
    }
    if (v === '') this.cells.delete(`${r},${c}`); else this.cells.set(`${r},${c}`, v);
  }
  guard(r, nr) {
    if (this.name === '신청' && r + nr - 1 >= 2 && shared.locksHeld === 0) throw new Error("'신청' 탭 데이터를 잠금 없이 썼어요");
  }
  getLastRow() { let m = 0; for (const k of this.cells.keys()) m = Math.max(m, Number(k.split(',')[0])); return m; }
  getMaxRows() { return this.maxRows; }
  insertRowsAfter(after, n) { this.maxRows += n; }
  getRange(r, c, nr = 1, nc = 1) { return new FakeRange(this, r, c, nr, nc); }
  appendRow(row) {
    const r = this.getLastRow() + 1;
    this.guard(r, 1);
    if (r > this.maxRows) this.maxRows = r;
    row.forEach((v, j) => this.set(r, j + 1, v));
    return this;
  }
  setFrozenRows(n) { this.frozen = n; }
  getName() { return this.name; }
}

class FakeBook {
  constructor(id, name) { this.id = id; this.name = name; this.sheets = new Map(); shared.books.set(id, this); }
  getId() { return this.id; }
  getName() { return this.name; }
  getSheetByName(n) { return this.sheets.get(n) || null; }
  insertSheet(n) { if (this.sheets.has(n)) throw new Error('이미 있는 탭: ' + n); const s = new FakeSheet(n); this.sheets.set(n, s); return s; }
  copy(name) {
    const b = new FakeBook('copy-' + crypto.randomUUID(), name);
    for (const [n, s] of this.sheets) { const t = b.insertSheet(n); t.cells = new Map(s.cells); t.maxRows = s.maxRows; }
    return b;
  }
}


// Gmail API 로 보낸 MIME 원문 → {to, subject, body, htmlBody, name, replyTo, from} (gmailApiSend_ 가 만드는 모양만 푼다)
function parseMime(src) {
  if (/[^\x00-\x7f]/.test(src)) throw new Error('MIME 원문에 ASCII 아닌 글자');
  const [headRaw, ...rest] = src.split('\r\n\r\n');
  const head = {};
  headRaw.replace(/\r\n[ \t]+/g, ' ').split('\r\n').forEach((l) => { const i = l.indexOf(':'); head[l.slice(0, i).toLowerCase()] = l.slice(i + 1).trim(); });
  const words = (v) => String(v || '').replace(/\?=\s+=\?/g, '?==?').replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (m, b) => Buffer.from(b, 'base64').toString('utf8'));
  const boundary = /boundary="([^"]+)"/.exec(head['content-type'] || '')[1];
  const parts = {};
  rest.join('\r\n\r\n').split('--' + boundary).forEach((p) => {
    const t = /Content-Type: (text\/(?:plain|html))/.exec(p);
    if (!t) return;
    const body = p.split('\r\n\r\n').slice(1).join('').replace(/\r\n/g, '');
    if (/[^A-Za-z0-9+/=]/.test(body)) throw new Error('본문 base64 형식 오류');
    if (p.split('\r\n').some((line) => line.length > 998)) throw new Error('998자 넘는 줄');
    parts[t[1]] = Buffer.from(body, 'base64').toString('utf8');
  });
  const from = /^(.*) <([^>]+)>$/.exec(head.from || '') || [];
  const out = { to: head.to, subject: words(head.subject), body: parts['text/plain'], htmlBody: parts['text/html'], name: words(from[1]), from: from[2] || '' };
  if (head['reply-to']) out.replyTo = head['reply-to'];
  return out;
}

function makeProject(name, files, opts) {
  const props = new Map(Object.entries(opts.props || {}));
  const cache = new Map();
  const logs = [];
  const state = { user: '', lockOwned: 0 };
  const triggers = [];
  // 가짜 MailApp: 보낸 메일을 모으고, 하루 한도를 한 통마다 1 줄인다. fail(opt) 가 참이면 그 메일은 예외.
  // 가짜 Gmail API: raw(MIME)를 풀어 MailApp 과 같은 모양 {to, subject, body, htmlBody, name, replyTo, from} 에 via:'gmail' 을 붙여 같은 sent 에 모은다.
  // gmailDown 이 참이면 Gmail API 는 모두 예외, fail(opt) 가 참이면 그 메일도 예외.
  const mail = { quota: 1000, sent: [], fail: null, gmailDown: false, raws: [] };
  const sms = { requests: [], sent: [], failTo: null, down: false, balance: 100000 };
  const ctx = {
    console: {
      log: (...a) => logs.push(a.join(' ')), info: (...a) => logs.push(a.join(' ')),
      warn: (...a) => logs.push('WARN ' + a.join(' ')), error: (...a) => logs.push('ERROR ' + a.join(' '))
    },
    Logger: { log: (s) => { logs.push(String(s)); } },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => { props.set(k, String(v)); },
        deleteProperty: (k) => { props.delete(k); }
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => { const e = cache.get(k); if (!e) return null; if (e.exp < Date.now()) { cache.delete(k); return null; } return e.v; },
        put: (k, v, ttl = 600) => {
          if (typeof v !== 'string') throw new Error('CacheService 값은 문자열만');
          if (ttl > 21600) throw new Error('CacheService TTL 최대 21600초');
          cache.set(k, { v, exp: Date.now() + ttl * 1000 });
        },
        remove: (k) => { cache.delete(k); }
      })
    },
    LockService: {
      getScriptLock: () => {
        let mine = false;
        return {
          tryLock: () => { if (state.lockOwned) return false; state.lockOwned = 1; shared.locksHeld++; mine = true; return true; },
          waitLock: () => { if (state.lockOwned) throw new Error('잠금 시간 초과'); state.lockOwned = 1; shared.locksHeld++; mine = true; },
          releaseLock: () => { if (mine) { mine = false; state.lockOwned = 0; shared.locksHeld--; } },
          hasLock: () => mine
        };
      }
    },
    SpreadsheetApp: {
      openById: (id) => { const b = shared.books.get(id); if (!b) throw new Error('스프레드시트 없음: ' + id); return b; },
      getActiveSpreadsheet: () => (opts.boundTo ? shared.books.get(opts.boundTo) : null)
    },
    ContentService: {
      MimeType: { JSON: 'JSON', TEXT: 'TEXT' },
      createTextOutput: (s) => ({ content: String(s), mime: null, setMimeType(m) { this.mime = m; return this; }, getContent() { return this.content; } })
    },
    HtmlService: {
      createHtmlOutputFromFile: (f) => htmlOut({ file: f }),
      createHtmlOutput: (h) => htmlOut({ html: String(h) })
    },
    Session: {
      getActiveUser: () => ({ getEmail: () => state.user }),
      getEffectiveUser: () => ({ getEmail: () => state.user })
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (alg, s) => {
        if (alg !== 'SHA_256') throw new Error('지원하지 않는 알고리즘');
        return Array.from(crypto.createHash('sha256').update(String(s), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b));
      },
      base64Encode: (d) => (typeof d === 'string' ? Buffer.from(d, 'utf8') : Buffer.from(d.map((b) => b & 255))).toString('base64'),
      base64EncodeWebSafe: (d) => (typeof d === 'string' ? Buffer.from(d, 'utf8') : Buffer.from(d.map((b) => b & 255))).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      sleep: () => {},
      computeHmacSha256Signature: (value, key) => Array.from(crypto.createHmac('sha256', String(key)).update(String(value), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b))
    },
    // 가짜 솔라피: sms.requests 에 모으고, sms.failTo(번호) 가 참이면 그 번호는 failedMessageList, sms.down 이면 HTTP 500
    UrlFetchApp: {
      fetch: (url, opt) => {
        const auth = (opt.headers || {}).Authorization || '';
        if (!/^HMAC-SHA256 apiKey=[^,]+, date=[^,]+, salt=[0-9a-f]+, signature=[0-9a-f]{64}$/.test(auth)) throw new Error('솔라피 인증 머리글 형식 오류: ' + auth);
        const reply = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
        if (sms.down) return reply(500, { errorCode: 'InternalError', errorMessage: '솔라피 장애' });
        if (/\/cash\/v1\/balance$/.test(url)) return reply(200, { balance: sms.balance, point: 0 });
        if (!/\/messages\/v4\/send-many\/detail$/.test(url) || opt.method !== 'post') throw new Error('모르는 솔라피 호출 ' + url);
        const body = JSON.parse(opt.payload);
        body.messages.forEach((m) => {
          if (!/^01\d{8,9}$/.test(m.to) || !m.from || !m.text || !/^(SMS|LMS)$/.test(m.type)) throw new Error('솔라피 메시지 형식 오류 ' + JSON.stringify(m));
          if (m.type === 'SMS' && Buffer.byteLength(m.text.replace(/[^\x00-\x7f]/g, 'xx')) > 90) throw new Error('단문 90바이트 초과');
        });
        sms.requests.push(body.messages);
        const failed = body.messages.filter((m) => sms.failTo && sms.failTo(m.to)).map((m) => ({ to: m.to, statusCode: '1062', statusMessage: '수신번호 형식 오류' }));
        sms.sent.push(...body.messages.filter((m) => !(sms.failTo && sms.failTo(m.to))));
        sms.balance -= body.messages.length * 20;
        return reply(200, { groupInfo: { count: { total: body.messages.length } }, failedMessageList: failed });
      }
    },
    Gmail: {
      Users: {
        Messages: {
          send: (res, user) => {
            if (user !== 'me' || !res || typeof res.raw !== 'string') throw new Error('Gmail.send 인자 형식 오류');
            if (mail.gmailDown) throw new Error('GoogleJsonResponseException: Gmail API 일시 오류');
            if (/[^A-Za-z0-9_-]/.test(res.raw)) throw new Error('raw 는 패딩 없는 base64url 이어야 함');
            mail.raws.push(res.raw);
            const opt = parseMime(Buffer.from(res.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
            if (mail.fail && mail.fail(opt)) throw new Error('Invalid To header: ' + opt.to);
            mail.sent.push(Object.assign(opt, { via: 'gmail' }));
            return { id: 'g' + mail.sent.length };
          }
        }
      }
    },
    MailApp: {
      sendEmail: (opt) => {
        if (!opt || typeof opt !== 'object' || !opt.to || !opt.subject || typeof opt.body !== 'string' || typeof opt.htmlBody !== 'string') {
          throw new Error('sendEmail 인자 형식 오류');
        }
        if (mail.quota <= 0) throw new Error('Service invoked too many times for one day: email.');
        if (mail.fail && mail.fail(opt)) throw new Error('Invalid email: ' + opt.to);
        mail.quota--;
        mail.sent.push(JSON.parse(JSON.stringify(opt)));
      },
      getRemainingDailyQuota: () => mail.quota
    },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => { triggers.splice(triggers.indexOf(t), 1); },
      newTrigger: (fn) => {
        const t = { fn, getHandlerFunction: () => fn };
        const b = { timeBased: () => b, everyDays: () => b, everyHours: () => b, everyMinutes: () => b, atHour: () => b, inTimezone: () => b, create: () => { triggers.push(t); return t; } };
        return b;
      }
    }
  };
  function htmlOut(o) {
    return Object.assign(o, { title: '', metas: {}, setTitle(t) { this.title = t; return this; }, addMetaTag(k, v) { this.metas[k] = v; return this; } });
  }
  vm.createContext(ctx);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return { name, ctx, props, cache, logs, state, triggers, mail, sms };
}

/* =================== 테스트 도구 =================== */
let passed = 0, failed = 0;
const failures = [];
function check(label, cond, detail) {
  if (cond) { passed++; if (VERBOSE) console.log('  ok  ' + label); }
  else { failed++; failures.push(label + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); console.log('  FAIL ' + label + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); }
}
function section(t) { console.log('\n# ' + t); }
const plain = (x) => JSON.parse(JSON.stringify(x));
const sortKeys = (x) => Array.isArray(x) ? x.map(sortKeys) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sortKeys(x[k])])) : x;
const deepEq = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
function hasDate(x) {
  if (x instanceof Date || Object.prototype.toString.call(x) === '[object Date]') return true;
  if (x && typeof x === 'object') return Object.values(x).some(hasDate);
  return false;
}
// 키 경로 모음: 배열은 모든 원소의 합집합. before/after 같은 자유 형식은 그 아래로 내려가지 않는다.
function paths(x, pre = '', stop = ['before', 'after'], out = new Set()) {
  if (Array.isArray(x)) { out.add(pre + '[]'); x.forEach((v) => paths(v, pre + '[]', stop, out)); return out; }
  if (x && typeof x === 'object') {
    for (const k of Object.keys(x)) { const p = pre ? pre + '.' + k : k; out.add(p); if (!stop.includes(k)) paths(x[k], p, stop, out); }
  }
  return out;
}
function sameShape(label, ours, mock) {
  const a = paths(ours), b = paths(mock);
  const missing = [...b].filter((p) => !a.has(p)), extra = [...a].filter((p) => !b.has(p));
  check(label, !missing.length && !extra.length, { missing, extra });
}

/* =================== 준비 =================== */
const SHEET_ID = 'sheet-test-1';
new FakeBook(SHEET_ID, '2026 RFW 접수 DB');
const SHARED = fs.readdirSync(path.join(ROOT, 'gas/shared')).filter((f) => f.endsWith('.gs')).sort().map((f) => 'gas/shared/' + f);
const API_FILES = fs.readdirSync(path.join(ROOT, 'gas/api')).filter((f) => f.endsWith('.gs')).sort().map((f) => 'gas/api/' + f);
const api = makeProject('api', [...SHARED, ...API_FILES], { boundTo: SHEET_ID, props: { SITE_URL: 'https://rfw.example/' } });
const ADMIN = 'ops@example.com';
const admin = makeProject('admin', [...SHARED, 'gas/admin/AdminApi.gs'], {
  props: { SHEET_ID, ADMIN_EMAILS: ` ${ADMIN.toUpperCase()}:운영팀 , bk21@example.com` }
});
const book = shared.books.get(SHEET_ID);
const tab = (n) => book.getSheetByName(n);

function post(body, key) {
  const k = key === undefined ? api.props.get('GAS_KEY') : key;
  const out = api.ctx.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(Object.assign({ k }, body)) } });
  check('응답 MIME 은 JSON', out.mime === 'JSON');
  return JSON.parse(out.getContent());
}
function as(user) { admin.state.user = user; }
function A(fn, ...args) {
  const res = admin.ctx[fn](...args);
  check(`${fn}: Date 객체 없음·JSON 안전`, !hasDate(res) && deepEq(plain(res), res));
  return plain(res);
}
const kstNow = () => new Date(Date.now() + 9 * 3600000).toISOString();
const MMDD = kstNow().slice(5, 7) + kstNow().slice(8, 10);
let phoneSeq = 10000000;
const newPhone = () => '0105' + String(phoneSeq++).slice(1);   // 01050000000, 01050000001, …
let mailSeq = 0;
const PROGS = { day1: ['d1-1'], day2: ['d2-1'], both: ['d1-1', 'd2-1'] };   // 참석일마다 고른 세부 프로그램 기본값
const person = (o = {}) => {
  const p = Object.assign({ name: '김전북', affiliation: 'jbnu', participantType: 'grad', org: '전북대학교 대학원', phone: newPhone(), email: `user${++mailSeq}@example.com`,
    day: 'day1', consent: true, lang: 'ko', src: 'web', hp: '' }, o);
  if (!('programs' in o)) p.programs = (PROGS[p.day] || []).slice();
  return p;
};

/* =================== 1. 공통 유틸 =================== */
section('공통 유틸');
{
  const c = api.ctx;
  check('normPhone_ 하이픈', c.normPhone_('010-1234-5678') === '01012345678');
  check('normPhone_ +82 10', c.normPhone_('+82 10-1234-5678') === '01012345678');
  check('normPhone_ +82 010', c.normPhone_('+82 010 1234 5678') === '01012345678');
  check('PHONE_RE 거부 02', !c.RFW_PHONE_RE.test(c.normPhone_('02-123-4567')));
  check('cellPhone_ 숫자로 바뀐 칸 복구', c.cellPhone_(1012345678) === '01012345678');
  check('maskPhone_', c.maskPhone_('01012345678') === '010-****-5678');
  check('hyphenPhone_ 10자리', c.hyphenPhone_('0111234567') === '011-123-4567');
  const iso = c.kstIso_(Date.parse('2026-12-01T00:30:00Z'));
  check('kstIso_ +09:00', iso === '2026-12-01T09:30:00+09:00', iso);
  const t = c.newToken_();
  check('토큰 32자 이상·URL 안전', t.length >= 32 && /^[A-Za-z0-9_-]+$/.test(t), t);
  check('토큰 매번 다름', t !== c.newToken_());
}

/* =================== 2. setup =================== */
section('api setup()');
api.ctx.setup();
check('SHEET_ID 를 연결된 시트로 채움', api.props.get('SHEET_ID') === SHEET_ID);
check('GAS_KEY 생성(32자 이상)', (api.props.get('GAS_KEY') || '').length >= 32);
for (const n of ['신청', '변경이력', '설정', '프로그램', '관리자로그', '방문집계']) {
  check(`탭 ${n} 머리행·고정`, tab(n) && tab(n).get(1, 1) !== '' && tab(n).frozen === 1);
}
const REG_HEADER_18 = ['접수번호', '신청일시', '수정일시', '상태', '이름', '세부소속', '휴대전화번호', '참석일', '개인정보동의시각', '언어', '유입경로', '토큰',
  '소속', '이메일', '세부프로그램', '참여자유형', '확인메일', '리마인드메일'];
const REG_HEADER_15 = ['접수번호', '신청일시', '수정일시', '상태', '이름', '소속', '휴대전화번호', '참석일', '개인정보동의시각', '언어', '유입경로', '토큰', '소속구분', '이메일', '세부프로그램'];
check('신청 머리행 18열', deepEq(tab('신청').getRange(1, 1, 1, 18).getValues()[0], REG_HEADER_18));
check('신청 탭 18열 글자 서식', tab('신청').fmt(2, 18) === '@' && tab('신청').fmt(2, 19) !== '@');
{
  const keys = tab('설정').getRange(2, 1, tab('설정').getLastRow() - 1, 1).getValues().map((r) => r[0]);
  check('설정 새 항목(participantTypes·benefits·confirmMail·reminderAt·materialsUrl)', ['affiliations', 'participantTypes', 'benefits', 'confirmMail', 'reminderAt', 'materialsUrl'].every((k) => keys.includes(k)) && !keys.includes('_mailStatus'), keys);
}
check('프로그램 머리행 9열(ID)', deepEq(tab('프로그램').getRange(1, 1, 1, 9).getValues()[0], ['날짜', '시간', '국문', '영문', '장소', '장소(영문)', '강조', '연사', 'ID']));
check('프로그램 ID 기본값 (2026-12-03 23일은 성과공유회 → 컨퍼런스, 둘 다 13:00)', deepEq(tab('프로그램').getRange(2, 9, 4, 1).getValues().map((r) => r[0]), ['d1-1', 'd1-2', 'd2-1', 'd2-2']));
check('설정 affiliations 항목', tab('설정').getRange(2, 1, tab('설정').getLastRow() - 1, 1).getValues().some((r) => r[0] === 'affiliations'));
const confRows = tab('설정').getLastRow(), progRows = tab('프로그램').getLastRow();
check('프로그램 기본 4행 (날마다 세션 2개)', progRows === 5, progRows);
const key1 = api.props.get('GAS_KEY');
api.ctx.setup();
check('setup 재실행: 설정·프로그램 그대로, 키 유지', tab('설정').getLastRow() === confRows && tab('프로그램').getLastRow() === progRows && api.props.get('GAS_KEY') === key1);
// 메일 발송 한도: 실제 값은 Gmail API 400 + MailApp 50. 이 테스트는 메일을 수백 통 보내므로 따로 시험하는 곳(메일 mailJobs 절) 말고는 크게 둔다.
// 보내는 계정 주소: 실제 웹앱은 배포한 계정(나로 실행) — Gmail API 의 From 에 쓴다.
check('메일 한도 상수 400 · 50', api.ctx.MAIL_CAP_GMAIL === 400 && api.ctx.MAIL_CAP_MAILAPP === 50);
api.ctx.MAIL_CAP_GMAIL = 1e6;
api.state.user = 'rfw-sender@example.com';

section('admin setup()');
as(ADMIN);
check('admin setup 통과', admin.ctx.setup() === 'ok');
{
  const p = admin.props.get('SHEET_ID'); admin.props.delete('SHEET_ID');
  let msg = ''; try { admin.ctx.setup(); } catch (e) { msg = e.message; }
  check('admin setup: SHEET_ID 없으면 한국어 오류', /SHEET_ID 가 비어 있습니다/.test(msg), msg);
  admin.props.set('SHEET_ID', p);
}

/* =================== 3. 키 =================== */
section('비밀키');
check('키 틀림 → FORBIDDEN', post({ action: 'config' }, 'nope').code === 'FORBIDDEN');
check('키 없음 → FORBIDDEN', post({ action: 'config' }, null).code === 'FORBIDDEN');
check('JSON 아님 → FORBIDDEN', post('not json').code === 'FORBIDDEN');
check('doGet → FORBIDDEN', JSON.parse(api.ctx.doGet().getContent()).code === 'FORBIDDEN');
check('모르는 action → BAD_REQUEST', post({ action: 'drop' }).code === 'BAD_REQUEST');

/* =================== 4. config =================== */
section('config');
{
  const web = { window: {}, location: { hostname: 'localhost' } }; vm.createContext(web);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web/js/config.js'), 'utf8'), web);
  const res = post({ action: 'config', src: 'sms' });
  check('config ok', res.ok === true);
  check('config = web/js/config.js RFW_CONFIG (시드)', deepEq(res.data, plain(web.window.RFW_CONFIG)), res.data);
  const v = tab('방문집계').getRange(2, 1, 1, 4).getValues()[0];
  check('방문집계: 첫 방문 바로 반영', v[0] === kstNow().slice(0, 10) && v[1] === 'sms' && v[2] === 1, v);
  post({ action: 'config', src: 'sms' }); post({ action: 'config', src: 'evil<script>' });
  api.ctx.flushVisits();
  const rows = tab('방문집계').getRange(2, 1, tab('방문집계').getLastRow() - 1, 4).getValues();
  check('방문집계: 모아 둔 방문 flush, 모르는 src → direct', rows.find((r) => r[1] === 'sms')[2] === 2 && rows.find((r) => r[1] === 'direct')[2] === 1, rows);
}

/* 테스트 고정값 — 아래 시나리오는 날마다 프로그램 4개(d1-1~d1-4, d2-1~d2-4)로 쓰였다. 기본값(날마다 2개)과 따로 시트에 넣는다 */
{
  const fx = (id, ko, en) => ({ id, time: '', ko, en, place: '진수당', placeEn: 'Jinsudang', highlight: false, speaker: '' });
  const cfg = api.ctx.readConfig_(book);
  cfg.program.day1 = { ko: { title: 'BK21 성과공유회', date: '12. 22.', dow: 'Tue' }, en: { title: 'BK21 BRIDGE FORUM', date: '12. 22.', dow: 'Tue' },
    items: [fx('d1-1', 'BK21 4단계 성과공유·운영사례', 'BK21 Phase 4 Achievements & Operating Cases'), fx('d1-2', '교내·외 교육연구단(팀)의 준비 및 선정 경험과 운영 노하우 공유', 'Research Groups (Teams) Share Preparation, Selection & Operating Know-how'),
      fx('d1-3', 'BK21 5단계 추진 방향·동향 안내', 'BK21 Phase 5 Direction & Trends'), fx('d1-4', 'BK21 발전 방향 모색 패널토론', 'Panel Discussion on the Future of BK21')] };
  cfg.program.day2 = { ko: { title: '리서치 컨퍼런스', date: '12. 23.', dow: 'Wed' }, en: { title: 'JBNU Research & Innovation Conference', date: '12. 23.', dow: 'Wed' },
    items: [fx('d2-1', '대학 연구역량·우수 연구성과 및 확산 콘퍼런스', 'Conference on University Research Capacity & Outstanding Achievements'), fx('d2-2', 'BK21 교육연구단(팀) 우수 성과 시상식', 'BK21 Research Group (Team) Excellence Awards'),
      fx('d2-3', '연구자 간 네트워킹·교류', 'Researcher Networking'), fx('d2-4', '폐회 및 기념 촬영', 'Closing & Group Photo')] };
  api.ctx.writeConfig_(book, cfg, false);
  api.cache.clear();
  check('테스트 고정값: 프로그램 날마다 4개', post({ action: 'config' }).data.program.day1.items.length === 4);
}

/* =================== 5. submit =================== */
section('submit');
const p1 = person({ name: '  홍길동 ', phone: '010-1234-5678', email: ' Hong.GD@Example.COM ', day: 'both', programs: ['d2-1', 'd1-3', 'd1-1', 'd1-3'], src: 'sms' });
const s1 = post({ action: 'submit', ...p1 });
check('신청 성공', s1.ok === true, s1);
check('접수번호 RF26-MMDD-0001', s1.data.receiptNo === `RF26-${MMDD}-0001`, s1.data.receiptNo);
check('응답 모양 {receiptNo,name,affiliation,participantType,org,email,day,programs,token}', deepEq(Object.keys(s1.data).sort(), ['affiliation', 'day', 'email', 'name', 'org', 'participantType', 'programs', 'receiptNo', 'token']));
check('이메일 trim·소문자', s1.data.email === 'hong.gd@example.com', s1.data.email);
check('세부 프로그램 중복 제거·설정 순서', deepEq(s1.data.programs, ['d1-1', 'd1-3', 'd2-1']), s1.data.programs);
check('이름 앞뒤 공백 제거', s1.data.name === '홍길동');
check('토큰 32자 이상', s1.data.token.length >= 32);
{
  const row = tab('신청').getRange(2, 1, 1, 18).getValues()[0];
  check('시트: 소속·이메일·세부프로그램(쉼표)·참여자유형', row[12] === 'jbnu' && row[13] === 'hong.gd@example.com' && row[14] === 'd1-1,d1-3,d2-1' && row[15] === 'grad', row.slice(12));
  check('시트: 확인메일 칸 = 보낸 시각, 리마인드메일 칸 빈 값', /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+09:00$/.test(row[16]) && row[17] === '', row.slice(16));
  const m = api.mail.sent[api.mail.sent.length - 1];
  check('확인 메일 발송: 받는 사람·제목·보내는 이름', m && m.to === 'hong.gd@example.com' && m.subject === '[2026 JBNU 리서치페어 위크] 참가 신청이 접수됐어요 (' + s1.data.receiptNo + ')' && m.name === '2026 JBNU 리서치페어 위크', m && { to: m.to, subject: m.subject, name: m.name });
  check('확인 메일: 문의 이메일 없으면 replyTo 없음', m && !('replyTo' in m));
  check('확인 메일 본문: 접수번호·수정 링크, 혜택은 빠짐', m && m.body.includes(s1.data.receiptNo) && m.body.includes('https://rfw.example/?t=' + s1.data.token) && !m.body.includes('사전등록 혜택') && !m.htmlBody.includes('사전등록 혜택') && m.htmlBody.includes('#C62931'));
  check('시트: 번호는 0 으로 시작하는 문자열', row[6] === '01012345678', row[6]);
  check('시트: 상태 신청, 시각 +09:00', row[3] === '신청' && /\+09:00$/.test(row[1]), row);
  const v = tab('방문집계').getRange(2, 1, tab('방문집계').getLastRow() - 1, 4).getValues().find((r) => r[1] === 'sms');
  check('방문집계 신청수 +1', v[3] === 1, v);
  check('확인 문자(스텁) 로그에 수정 링크', api.logs.some((l) => l.includes('[문자 미연동] 010-****-5678') && l.includes('https://rfw.example/?t=' + s1.data.token)));
}
const s2 = post({ action: 'submit', ...person({ phone: '+82 10-1234-5678' }) });
check('같은 번호(+82 표기) → DUPLICATE', s2.code === 'DUPLICATE', s2);
const s3 = post({ action: 'submit', name: '', org: 'x'.repeat(61), phone: '010-12', day: 'day9', consent: false });
check('검증 → VALIDATION + fields 8개(참석일이 틀리면 프로그램은 보지 않음)', s3.code === 'VALIDATION' && deepEq(s3.fields, { name: true, affiliation: true, participantType: true, org: true, phone: true, email: true, day: true, consent: true }), s3);
const s3b = post({ action: 'submit', ...person({ day: 'day1', programs: ['d2-1'] }) });
check('다른 날 프로그램 → VALIDATION fields.programs', s3b.code === 'VALIDATION' && deepEq(s3b.fields, { programs: true }), s3b);
check('오류에 한국어 message', typeof s3.message === 'string' && /[가-힣]/.test(s3.message));
{
  const before = tab('신청').getLastRow();
  const h = post({ action: 'submit', ...person({ hp: 'http://spam' }) });
  check('허니팟: 성공처럼 응답', h.ok === true && h.data.receiptNo === 'RF26-0000-0000' && h.data.token === '');
  check('허니팟: 응답 모양 같음', deepEq(Object.keys(h.data).sort(), Object.keys(s1.data).sort()) && Array.isArray(h.data.programs), h.data);
  const h2 = post({ action: 'submit', hp: 'x' });
  check('허니팟: 빈 본문도 같은 모양', h2.ok && deepEq(Object.keys(h2.data).sort(), Object.keys(s1.data).sort()) && deepEq(h2.data.programs, []), h2);
  check('허니팟: 저장 안 함', tab('신청').getLastRow() === before);
}
const s4 = post({ action: 'submit', ...person({ name: '=HYPERLINK("http://x","y")', org: '+org', src: 'qr' }) });
check('수식 같은 이름도 저장(작은따옴표 처리)', s4.ok === true, s4);
check('접수번호 일련 0002', s4.data.receiptNo === `RF26-${MMDD}-0002`);
check('수식 이름 그대로 조회', post({ action: 'lookup', token: s4.data.token }).data.name === '=HYPERLINK("http://x","y")');

/* =================== 6. lookup/update/cancel =================== */
section('lookup · update · cancel');
{
  const t = s1.data.token;
  const l = post({ action: 'lookup', token: t });
  check('lookup', l.ok && deepEq(l.data, { receiptNo: s1.data.receiptNo, name: '홍길동', affiliation: 'jbnu', participantType: 'grad', org: p1.org, phone: '01012345678', email: 'hong.gd@example.com', day: 'both', programs: ['d1-1', 'd1-3', 'd2-1'], status: 'active' }), l);
  check('lookup 틀린 토큰 → INVALID_TOKEN', post({ action: 'lookup', token: 'x'.repeat(43) }).code === 'INVALID_TOKEN');
  check('lookup 짧은 토큰 → INVALID_TOKEN', post({ action: 'lookup', token: '' }).code === 'INVALID_TOKEN');
  const u = post({ action: 'update', token: t, name: '홍길동', affiliation: 'jbnu', participantType: 'grad', org: '전북대 화학공학과', phone: '01012345678', email: 'hong.gd@example.com', day: 'day2', programs: ['d2-1'] });
  check('update', u.ok && deepEq(u.data, { receiptNo: s1.data.receiptNo, name: '홍길동', affiliation: 'jbnu', participantType: 'grad', org: '전북대 화학공학과', email: 'hong.gd@example.com', day: 'day2', programs: ['d2-1'] }), u);
  const hist = tab('변경이력').getRange(2, 1, 1, 6).getValues()[0];
  check('변경이력: 본인 수정, 바뀐 항목만(프로그램은 쉼표 문자열)', hist[2] === '본인' && hist[3] === '수정' &&
    deepEq(JSON.parse(hist[4]), { org: p1.org, day: 'both', programs: 'd1-1,d1-3,d2-1' }) &&
    deepEq(JSON.parse(hist[5]), { org: '전북대 화학공학과', day: 'day2', programs: 'd2-1' }), hist);
  const uMiss = post({ action: 'update', token: t, name: '홍길동', org: '전북대 화학공학과', phone: '01012345678', day: 'day2' });
  check('update 새 칸 빠짐 → VALIDATION affiliation·participantType·email·programs', uMiss.code === 'VALIDATION' && deepEq(uMiss.fields, { affiliation: true, participantType: true, email: true, programs: true }), uMiss);
  const uDup = post({ action: 'update', token: t, name: 'a', affiliation: 'jbnu', participantType: 'grad', org: 'b', phone: post({ action: 'lookup', token: s4.data.token }).data.phone, email: 'a@b.co', day: 'day2', programs: ['d2-1'] });
  check('update 다른 신청 번호 → DUPLICATE', uDup.code === 'DUPLICATE', uDup);
  check('update 검증', post({ action: 'update', token: t, name: '', org: 'b', phone: '010', day: 'x' }).code === 'VALIDATION');
  const c = post({ action: 'cancel', token: t });
  check('cancel', c.ok && deepEq(c.data, { receiptNo: s1.data.receiptNo, status: 'canceled' }), c);
  check('취소 뒤 lookup status canceled', post({ action: 'lookup', token: t }).data.status === 'canceled');
  check('취소 뒤 update → INVALID_TOKEN', post({ action: 'update', token: t, name: 'a', org: 'b', phone: '01012345678', day: 'day1' }).code === 'INVALID_TOKEN');
  check('취소 뒤 다시 cancel → INVALID_TOKEN', post({ action: 'cancel', token: t }).code === 'INVALID_TOKEN');
  const again = post({ action: 'submit', ...person({ phone: '01012345678', day: 'day1' }) });
  check('취소한 번호로 다시 신청 가능(모의와 같음)', again.ok && again.data.receiptNo === `RF26-${MMDD}-0003`, again);
}

/* =================== 7. resend =================== */
section('resend');
{
  const n0 = api.logs.length;
  check('resend 있는 번호 → sent', deepEq(post({ action: 'resend', phone: '010-1234-5678' }).data, { sent: true }));
  check('resend 문자 스텁 발송', api.logs.slice(n0).some((l) => l.includes('신청 확인·수정·취소 링크') && l.includes('https://rfw.example/?t=')));
  const n1 = api.logs.length;
  check('resend 1분 안 재요청 → sent(발송 안 함)', post({ action: 'resend', phone: '01012345678' }).data.sent === true && api.logs.length === n1);
  check('resend 없는 번호 → sent', post({ action: 'resend', phone: '01099998888' }).data.sent === true && api.logs.length === n1);
  check('resend 형식 틀림 → sent', post({ action: 'resend', phone: 'abc' }).data.sent === true);
}

/* =================== 8. 관리자 권한 =================== */
section('관리자 권한');
{
  as('stranger@example.com');
  const g = admin.ctx.doGet();
  check('명단 밖 doGet → 권한 없음 화면(관리자 화면 아님)', g.html && !g.file && g.title === '권한이 없습니다' && g.html.includes('권한이 없습니다'));
  for (const fn of ['adminWhoAmI', 'adminGetSummary', 'adminList', 'adminUpdate', 'adminCancel', 'adminRestore', 'adminHistory', 'adminGetConfig', 'adminSaveConfig', 'adminLogExport', 'adminExportLog', 'adminConfigLog', 'adminAccessLog']) {
    const r = A(fn);
    check(`명단 밖 ${fn} → FORBIDDEN`, r.ok === false && r.code === 'FORBIDDEN' && /[가-힣]/.test(r.message), r);
  }
  let threw = ''; try { admin.ctx.purgePersonalData(); } catch (e) { threw = e.message; }
  check('명단 밖 purgePersonalData 거부', /관리자 명단/.test(threw));
  let threw2 = ''; try { admin.ctx.setup(); } catch (e) { threw2 = e.message; }
  check('명단 밖 setup 거부', /관리자 명단/.test(threw2), threw2);
  as('');
  check('이메일 없음 → FORBIDDEN', A('adminWhoAmI').code === 'FORBIDDEN');
  as(ADMIN);
  const g2 = admin.ctx.doGet();
  check('명단 안 doGet → Admin.html', g2.file === 'Admin' && g2.title === '관리자 · 2026 JBNU 리서치페어 위크' && g2.metas.viewport === 'width=device-width, initial-scale=1');
  check('adminWhoAmI (대소문자 무시, 이름)', deepEq(A('adminWhoAmI').data, { email: ADMIN, name: '운영팀' }));
  const acc = A('adminAccessLog').data;
  check('로그인 기록', acc.length === 1 && acc[0].email === ADMIN && acc[0].name === '운영팀' && acc[0].action === '로그인', acc);
}

/* =================== 9. 집계 =================== */
section('adminGetSummary');
const regs = {};
{
  // 지금 유효: s4(day1, qr) + again(day1, web). 취소: s1(day2→취소, sms)
  regs.a = post({ action: 'submit', ...person({ day: 'day1', src: 'qr', phone: '010-2222-5678' }) }).data;
  regs.b = post({ action: 'submit', ...person({ day: 'day2', src: 'direct', phone: '010-3333-1234' }) }).data;
  regs.c = post({ action: 'submit', ...person({ day: 'both', src: 'sms', phone: '011-456-7890' }) }).data;
  regs.d = post({ action: 'submit', ...person({ day: 'both', src: 'web' }) }).data;
  post({ action: 'cancel', token: regs.d.token });
  const s = A('adminGetSummary');
  check('summary ok', s.ok, s);
  const d = s.data;
  // 유효: s4 day1, again day1, a day1, b day2, c both → day1 3, day2 1, both 1
  check('byDay (취소 제외, 미정 none)', deepEq(d.byDay, { day1: 3, day2: 1, both: 1, none: 0 }), d.byDay);
  check('total = 5', d.total === 5);
  check('canceled = 2', d.canceled === 2);
  check('createdTotal = total + canceled', d.createdTotal === d.total + d.canceled && d.createdTotal === 7);
  check('perDate: 22일 = day1+both, 23일 = day2+both', deepEq(d.perDate, { d22: 4, d23: 2 }), d.perDate);
  check('bySrc (유효만)', deepEq(d.bySrc, { sms: 1, qr: 2, web: 1, direct: 1 }), d.bySrc);
  check('capacity 없음', deepEq(d.capacity, { d22: null, d23: null }));
  const last = d.daily[d.daily.length - 1];
  check('daily 마지막 cumulative = total', last.cumulative === d.total, d.daily);
  check('daily 오늘 count 7, canceled 2', last.date === kstNow().slice(0, 10) && last.count === 7 && last.canceled === 2 && last.restored === 0, last);
  check('generatedAt +09:00', /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+09:00$/.test(d.generatedAt));
}

/* =================== 10. 목록·검색 =================== */
section('adminList');
{
  const all = A('adminList', { status: 'all' }).data;
  check('목록 전체 7건', all.total === 7 && all.rows.length === 7);
  check('목록 행: 가린 번호만', all.rows.every((r) => /^01\d-\*{4}-\d{4}$/.test(r.phoneMasked) && !('phone' in r) && !('token' in r)));
  check('기본 정렬 createdAt desc', all.rows[0].createdAt >= all.rows[all.rows.length - 1].createdAt);
  const def = A('adminList', {}).data;
  check('기본 상태 필터 = 신청', def.total === 5 && def.rows.every((r) => r.status === 'active'));
  check('뒷자리 4자리 검색', deepEq(A('adminList', { q: '5678', status: 'all' }).data.rows.map((r) => r.receiptNo).sort(), [s1.data.receiptNo, regs.a.receiptNo, `RF26-${MMDD}-0003`].sort()));
  check('4자리는 뒷자리만(가운데 일치 제외)', A('adminList', { q: '2222' }).data.total === 0);
  check('5자리 이상 부분 일치 (2222-56)', deepEq(A('adminList', { q: '2222-56' }).data.rows.map((r) => r.receiptNo), [regs.a.receiptNo]));
  check('전체 번호 하이픈 검색', A('adminList', { q: '011-456-7890' }).data.rows[0].receiptNo === regs.c.receiptNo);
  check('접수번호 검색', A('adminList', { q: regs.b.receiptNo.toLowerCase() }).data.total === 1);
  check('d22 = day1+both', A('adminList', { day: 'd22' }).data.total === 4);
  check('d23 = day2+both', A('adminList', { day: 'd23' }).data.total === 2);
  check('canceled 필터', A('adminList', { status: 'canceled' }).data.total === 2);
  const byName = A('adminList', { sort: 'name:asc', status: 'all' }).data.rows.map((r) => r.name);
  check('이름 정렬', deepEq(byName, byName.slice().sort((a, b) => a.localeCompare(b, 'ko'))));
}

/* =================== 11. 관리자 수정·취소·복원 =================== */
section('adminUpdate · adminCancel · adminRestore · adminHistory');
{
  check('없는 접수번호 → NOT_FOUND', A('adminUpdate', 'RF26-0000-9999', { name: 'x' }).code === 'NOT_FOUND');
  const v = A('adminUpdate', regs.a.receiptNo, { name: '', phone: '123' });
  check('수정 검증 → VALIDATION fields(최상위)', v.code === 'VALIDATION' && deepEq(v.fields, { name: true, phone: true }), v);
  check('수정 다른 번호 → DUPLICATE', A('adminUpdate', regs.a.receiptNo, { phone: '010-3333-1234' }).code === 'DUPLICATE');
  check('취소 건 수정 → CANCELED', A('adminUpdate', regs.d.receiptNo, { name: '새이름' }).code === 'CANCELED');
  const u = A('adminUpdate', regs.a.receiptNo, { phone: '010-2222-9999', org: ' 새 소속 ', day: 'day1' });
  check('관리자 수정', u.ok && u.data.phoneMasked === '010-****-9999' && u.data.org === '새 소속', u);
  const h = A('adminHistory', regs.a.receiptNo).data;
  check('이력: 관리자 이메일, 번호 가림', h.length === 1 && h[0].by === ADMIN && h[0].kind === '수정' && deepEq(h[0].before, { phone: '010-****-5678', org: '전북대학교 대학원' }) && deepEq(h[0].after, { phone: '010-****-9999', org: '새 소속' }), h);
  check('바뀐 것 없으면 이력 안 남김', A('adminUpdate', regs.a.receiptNo, { day: 'day1' }).ok && A('adminHistory', regs.a.receiptNo).data.length === 1);
  const c = A('adminCancel', regs.b.receiptNo);
  check('관리자 취소', c.ok && c.data.status === 'canceled');
  check('이미 취소 → 그대로', A('adminCancel', regs.b.receiptNo).data.status === 'canceled' && A('adminHistory', regs.b.receiptNo).data.length === 1);
  const r = A('adminRestore', regs.b.receiptNo);
  check('관리자 복원', r.ok && r.data.status === 'active');
  const hb = A('adminHistory', regs.b.receiptNo).data;
  check('이력 최근 순(복원 → 취소)', hb.length === 2 && hb[0].kind === '복원' && hb[1].kind === '취소', hb);
  // 같은 번호 유효 신청이 있으면 복원 불가: s1(취소, 01012345678) vs again(유효, 같은 번호)
  check('복원 시 같은 번호 유효 신청 → DUPLICATE', A('adminRestore', s1.data.receiptNo).code === 'DUPLICATE');
  const sum = A('adminGetSummary').data;
  check('복원이 daily.restored 에 잡힘, 누적 = total', sum.daily[sum.daily.length - 1].restored === 1 && sum.daily[sum.daily.length - 1].cumulative === sum.total, sum.daily);
}

/* =================== 12. 설정·정원·마감 =================== */
section('설정 · 정원 · 마감');
{
  const g = A('adminGetConfig');
  check('adminGetConfig', g.ok && g.data.days.length === 3 && g.data.program.day1.items.length === 4);
  const cfg = plain(g.data);
  const cur = A('adminGetSummary').data.perDate;       // 지금 22일 4, 23일 2
  cfg.days[0].capacity = cur.d22 + 1;                  // 22일 한 자리 남김
  cfg.days[1].capacity = 50;
  cfg.program.day2.items.push({ time: '10:00', ko: '추가', en: 'Extra', place: '진수당', placeEn: 'Jinsudang', highlight: false, speaker: '' });
  const s = A('adminSaveConfig', cfg);
  check('설정 저장', s.ok, s);
  check('저장 응답 remaining', s.data.days[0].remaining === 1 && s.data.days[1].remaining === 48 && s.data.days[2].remaining === 1 && s.data.days[2].capacity === null, s.data.days);
  const log = A('adminConfigLog').data;
  check('설정변경 기록 changes', log.length === 1 && deepEq(log[0].changes, [`22일 정원: 없음 → ${cur.d22 + 1}명`, '23일 정원: 없음 → 50명', '세부 프로그램(23일): 항목 4개 → 5개']), log);
  check('설정 시트 → 참가자 config 반영', (() => { api.cache.clear(); const c = post({ action: 'config' }).data; return c.days[0].capacity === cur.d22 + 1 && c.program.day2.items.length === 5; })());
  check('정원 남은 1자리 신청', post({ action: 'submit', ...person({ day: 'day1' }) }).ok);
  check('22일 꽉 참 → day1 DAY_FULL', post({ action: 'submit', ...person({ day: 'day1' }) }).code === 'DAY_FULL');
  check('22일 꽉 참 → both DAY_FULL', post({ action: 'submit', ...person({ day: 'both' }) }).code === 'DAY_FULL');
  check('23일은 신청 가능', post({ action: 'submit', ...person({ day: 'day2' }) }).ok);
  const pc = post({ action: 'config' }).data;
  check('config remaining: day1 0, both 0 (신청 후 캐시 갱신)', pc.days[0].remaining === 0 && pc.days[2].remaining === 0, pc.days);
  check('정원 찬 날로 update → DAY_FULL', post({ action: 'update', token: regs.b.token, name: 'a', affiliation: 'jbnu', participantType: 'grad', org: 'b', phone: '010-3333-1234', email: 'b@b.co', day: 'both', programs: ['d1-1', 'd2-1'] }).code === 'DAY_FULL');
  check('정원 찬 날 복원 → DAY_FULL', A('adminRestore', regs.d.receiptNo).code === 'DAY_FULL');

  const closed = plain(A('adminGetConfig').data); closed.open = false;
  A('adminSaveConfig', closed);
  const r1 = post({ action: 'submit', ...person({ day: 'day2' }) });
  check('open:false → CLOSED (설정 캐시와 무관하게 즉시)', r1.code === 'CLOSED', r1);
  const past = plain(closed); past.open = true; past.closeAt = '2026-01-01T00:00:00+09:00';
  A('adminSaveConfig', past);
  check('마감 시각 지남 → CLOSED', post({ action: 'submit', ...person({ day: 'day2' }) }).code === 'CLOSED');
  const log2 = A('adminConfigLog').data;
  check('설정변경 기록 최근 순', log2.length === 3 && deepEq(log2[0].changes, ['접수 받기: 꺼짐 → 켜짐', '마감 일시: 2026.12.19 18:00 → 2026.01.01 00:00']), log2[0]);
  const reopen = plain(past); reopen.closeAt = '2026-12-19T18:00:00+09:00'; reopen.days[0].capacity = null; reopen.days[1].capacity = null;
  A('adminSaveConfig', reopen);
  check('다시 열면 신청 가능', post({ action: 'submit', ...person({ day: 'both' }) }).ok);
  check('잘못된 설정 → VALIDATION', A('adminSaveConfig', { days: 'x' }).code === 'VALIDATION');
}

/* =================== 13. 내보내기 =================== */
section('adminLogExport · 로그');
{
  const x = A('adminLogExport', 'xlsx', { status: 'all', label: '전체 · 전체 상태' });
  check('명단 내보내기: 전체 번호(하이픈)', x.ok && x.data.rows.length > 0 && x.data.rows.every((r) => /^01\d-\d{3,4}-\d{4}$/.test(r.phone) && r.phoneMasked));
  check('내보내기 entry', x.data.entry.action === '내보내기' && x.data.entry.kind === 'xlsx' && x.data.entry.filterText === '전체 · 전체 상태' && x.data.entry.count === x.data.rows.length && x.data.entry.email === ADMIN);
  const b = A('adminLogExport', 'badge', { status: 'all' }).data;
  check('명찰: 취소 제외', b.rows.length > 0 && b.rows.every((r) => r.status === 'active'));
  const st = A('adminLogExport', 'stats', {}).data;
  check('통계: 행 없음, filterText 접수 통계', st.rows.length === 0 && st.entry.filterText === '접수 통계' && st.entry.count === 0);
  check('잘못된 kind → VALIDATION', A('adminLogExport', 'pdf', {}).code === 'VALIDATION');
  const el = A('adminExportLog').data;
  check('내보내기 기록 3건 최근 순', el.length === 3 && el.every((e) => e.action === '내보내기') && el[0].at >= el[2].at);
}

/* =================== 14. 모의 구현과 모양 비교 =================== */
section('admin/js/api.js 모의 구현과 모양 비교');
{
  const w = { setTimeout, Promise, location: { search: '' } };
  w.window = w;
  const mc = vm.createContext(w);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web/js/config.js'), 'utf8'), mc);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'admin/js/api.js'), 'utf8'), mc);
  const M = w.AdminAPI;
  const mSum = plain(await M.adminGetSummary());
  const mList = plain(await M.adminList({ status: 'all' }));
  let mHist = [];
  for (const r of mList.rows) { mHist = plain(await M.adminHistory(r.receiptNo)); if (mHist.length) break; }
  const mCfg = plain(await M.adminGetConfig());
  const mExp = plain(await M.adminLogExport('xlsx', { label: 'x' }));
  const mRow = plain(await M.adminUpdate(mList.rows[0].receiptNo, {}));

  sameShape('adminWhoAmI', A('adminWhoAmI').data, plain(await M.adminWhoAmI()));
  sameShape('adminGetSummary', A('adminGetSummary').data, mSum);
  sameShape('adminList', A('adminList', { status: 'all' }).data, mList);
  sameShape('adminUpdate 행', A('adminUpdate', regs.a.receiptNo, {}).data, mRow);
  sameShape('adminCancel 행', A('adminCancel', regs.c.receiptNo).data, mRow);
  sameShape('adminRestore 행', A('adminRestore', regs.c.receiptNo).data, mRow);
  sameShape('adminHistory', A('adminHistory', regs.b.receiptNo).data, mHist);
  sameShape('adminGetConfig', A('adminGetConfig').data, mCfg);
  sameShape('adminSaveConfig', A('adminSaveConfig', A('adminGetConfig').data).data, mCfg);
  sameShape('adminLogExport', A('adminLogExport', 'csv', { label: 'x' }).data, mExp);
  sameShape('adminExportLog', A('adminExportLog').data, plain(await M.adminExportLog()));
  sameShape('adminConfigLog', A('adminConfigLog').data, plain(await M.adminConfigLog()));
  sameShape('adminAccessLog', A('adminAccessLog').data, plain(await M.adminAccessLog()));
}

/* =================== 15. 시트를 사람이 고친 경우 =================== */
section('시트 손편집 내성');
{
  const sh = tab('신청');
  // 누군가 서식을 자동으로 바꿔 번호가 숫자가 된 경우
  sh.formats.push({ r1: 2, r2: 2, c1: 7, c2: 7, f: '' });
  shared.locksHeld++; sh.getRange(2, 7).setValue('01012345678'); shared.locksHeld--;
  check('숫자로 바뀐 번호 칸', typeof sh.get(2, 7) === 'number');
  check('숫자 칸도 번호로 읽음', A('adminList', { q: s1.data.receiptNo, status: 'all' }).data.rows[0].phoneMasked === '010-****-5678');
  check('잠금 없이 신청 탭 쓰기는 가짜 시트가 잡음', (() => { try { sh.getRange(3, 1).setValue('x'); return false; } catch (e) { return /잠금/.test(e.message); } })());
}

section('번호별 횟수 제한');
{
  const ph = newPhone();
  let last;
  const seen = [];
  for (let i = 0; i < 6; i++) { last = post({ action: 'submit', ...person({ phone: ph }) }); seen.push(last.ok ? 'ok' : last.code); }
  check('같은 번호 10분 5회 넘으면 RATE_LIMITED', seen.join() === 'ok,DUPLICATE,DUPLICATE,DUPLICATE,DUPLICATE,RATE_LIMITED', seen);
}

/* =================== 15-1. 방문·신청 전환 =================== */
section('방문·신청 전환 (방문집계 → adminGetSummary)');
{
  const vs = tab('방문집계');
  const visitRow = (src) => vs.getRange(2, 1, vs.getLastRow() - 1, 4).getValues().find((r) => r[0] === kstNow().slice(0, 10) && r[1] === src) || ['', src, 0, 0];
  const cache = api.ctx.CacheService.getScriptCache();
  const isoRe = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+09:00$/;
  check('반영 시각: 방문집계 F1·G1 (글자 서식)', vs.get(1, 6) === '방문수 마지막 반영' && isoRe.test(vs.get(1, 7)) && vs.fmt(1, 7) === '@', [vs.get(1, 6), vs.get(1, 7)]);
  check('머리행 A~D 그대로', deepEq(vs.getRange(1, 1, 1, 4).getValues()[0], ['날짜', '유입경로', '방문수', '신청수']));

  // 1) 기회 반영: 마지막 반영이 1분 안이면 캐시에만, 1분이 지나면 다음 방문 때 시트로
  const qr0 = visitRow('qr')[2];
  cache.put('visit:flushedAt', String(Date.now() - 30000), 21600);
  post({ action: 'config', src: 'qr' });
  check('1분 안: 시트에 아직 없음(캐시에 모음)', visitRow('qr')[2] === qr0 && JSON.parse(cache.get('visit:pending'))[kstNow().slice(0, 10) + '|qr'] === 1);
  const seen0 = A('adminGetSummary').data.visits.qr;
  check('관리자는 반영 전 방문을 못 봄', seen0 === qr0, { seen0, qr0 });
  cache.put('visit:flushedAt', String(Date.now() - 61000), 21600);
  vs.set(1, 7, '2000-01-01T00:00:00+09:00');
  post({ action: 'config', src: 'qr' });
  check('1분 지남: 다음 방문 때 모아 둔 것까지 시트에', visitRow('qr')[2] === qr0 + 2 && cache.get('visit:pending') === '{}', visitRow('qr'));
  check('반영 시각 갱신', vs.get(1, 7) > '2000-01-01T00:00:00+09:00' && isoRe.test(vs.get(1, 7)), vs.get(1, 7));
  check('관리자는 반영된 방문을 봄', A('adminGetSummary').data.visits.qr === qr0 + 2);

  // 2) 신청 저장 때 모아 둔 방문도 같은 쓰기로
  cache.put('visit:flushedAt', String(Date.now()), 21600);
  const web0 = visitRow('web');
  post({ action: 'config', src: 'web' });
  check('방문 캐시에만', visitRow('web')[2] === web0[2]);
  vs.set(1, 7, '2000-01-01T00:00:00+09:00');
  const sub = post({ action: 'submit', ...person({ day: 'day2', src: 'web' }) });
  const web1 = visitRow('web');
  check('신청 저장 때 모아 둔 방문 함께 반영', sub.ok && web1[2] === web0[2] + 1 && web1[3] === web0[3] + 1 && cache.get('visit:pending') === '{}', { web0, web1 });
  check('신청 저장 때 반영 시각 갱신', isoRe.test(vs.get(1, 7)) && vs.get(1, 7) > '2000-01-01T00:00:00+09:00');
  const stampBefore = vs.get(1, 7);
  post({ action: 'submit', ...person({ day: 'day2', src: 'web' }) });
  check('모아 둔 방문이 없으면 신청은 반영 시각을 건드리지 않음', vs.get(1, 7) === stampBefore);

  // 3) 매시간 트리거: 모아 둔 것이 없어도 반영 시각은 남김
  vs.set(1, 7, '2000-01-01T00:00:00+09:00');
  api.ctx.flushVisits();
  check('flushVisits: 빈 캐시도 반영 시각 갱신', vs.get(1, 7) > '2000-01-01T00:00:00+09:00');

  // 4) 집계 계산: 방문집계를 알려진 값으로 바꿔 확인 후 되돌림
  const saved = new Map(vs.cells);
  for (const k of [...vs.cells.keys()]) if (Number(k.split(',')[0]) >= 2) vs.cells.delete(k);
  [['2026-12-01', 'sms', 10, 4], ['2026-12-01', 'qr', 5, 0], ['2026-12-02', 'sms', 6, 2], ['2026-12-02', 'web', 0, 1], ['2026-12-02', 'evil', 3, 1]]
    .forEach((r, i) => r.forEach((v, j) => vs.cells.set(`${i + 2},${j + 1}`, v)));
  vs.cells.set('7,1', vm.runInContext("new Date('2026-12-03T01:00:00Z')", admin.ctx));          // 사람이 고쳐 Date 가 된 날짜 칸
  vs.cells.set('7,2', 'direct'); vs.cells.set('7,3', 1); vs.cells.set('7,4', 0);
  vs.cells.set('1,7', '2026-12-03T10:00:00+09:00');
  const d = A('adminGetSummary').data;
  check('visits 경로별·합계 (모르는 경로 → direct)', deepEq(d.visits, { sms: 16, qr: 5, web: 0, direct: 4, total: 25 }), d.visits);
  check('visitSubmits 경로별·합계', deepEq(d.visitSubmits, { sms: 6, qr: 0, web: 1, direct: 1, total: 8 }), d.visitSubmits);
  check('conversion = 신청 ÷ 방문, 방문 0 이면 null', deepEq(d.conversion, { sms: 0.375, qr: 0, web: null, direct: 0.25, total: 0.32 }), d.conversion);
  check('visitsDaily 날짜순', deepEq(d.visitsDaily, [{ date: '2026-12-01', visits: 15, submits: 4 }, { date: '2026-12-02', visits: 9, submits: 4 }, { date: '2026-12-03', visits: 1, submits: 0 }]), d.visitsDaily);
  check('visitsUpdatedAt = G1', d.visitsUpdatedAt === '2026-12-03T10:00:00+09:00', d.visitsUpdatedAt);
  vs.cells.set('1,7', vm.runInContext("new Date('2026-12-03T01:05:00Z')", admin.ctx));
  check('visitsUpdatedAt: Date 칸도 +09:00', A('adminGetSummary').data.visitsUpdatedAt === '2026-12-03T10:05:00+09:00');
  vs.cells.delete('1,7');
  for (const k of [...vs.cells.keys()]) if (Number(k.split(',')[0]) >= 2) vs.cells.delete(k);
  const empty = A('adminGetSummary').data;
  check('방문집계 비어 있으면 0·null', empty.visits.total === 0 && empty.conversion.total === null && empty.visitsDaily.length === 0 && empty.visitsUpdatedAt === null, empty);
  vs.cells = saved;
  check('개인 정보 없음(숫자·날짜만)', !JSON.stringify({ a: d.visits, b: d.visitSubmits, c: d.visitsDaily }).match(/010|@|김전북/));
}

/* =================== 15-2. 소속 · 참여자 유형 · 이메일 · 참석일 · 세부 프로그램 (피드백 2·3) =================== */
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const regRowOf = (no) => { const sh = tab('신청'); for (let r = 2; r <= sh.getLastRow(); r++) if (sh.get(r, 1) === no) return r; return 0; };
function setRegCells(no, values) {      // {열번호(1부터): 값} — 사람이 시트를 고친 것처럼
  const r = regRowOf(no);
  shared.locksHeld++;
  try { for (const [c, v] of Object.entries(values)) tab('신청').getRange(r, Number(c)).setValue(v); } finally { shared.locksHeld--; }
}
const regCell = (no, col) => tab('신청').get(regRowOf(no), col);     // col: 1부터 (17 = 확인메일, 18 = 리마인드메일)
const ISO_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+09:00$/;
const D = plain(api.ctx.RFW_DEFAULT_CONFIG);
const getCfg = () => plain(A('adminGetConfig').data);

section('검증 규칙: 소속 · 참여자 유형 · 이메일 · 참석일 · 세부 프로그램');
{
  const c = api.ctx;
  const cfg = plain(c.RFW_DEFAULT_CONFIG);
  const base = { name: '김', affiliation: 'jbnu', participantType: 'grad', org: 'x', phone: '01012345678', email: 'a@example.com', day: 'day1', programs: ['d1-1'], consent: true };
  const v = (o, conf = cfg) => plain(c.validateReg_(Object.assign({}, base, o), true, conf));
  check('기본 통과', v({}) === null, v({}));
  for (const [x, label] of [[undefined, '없음'], ['', '빈 값'], ['alien', '설정에 없음'], ['_other', '_other'], ['group', '피드백 2 옛 id'], [1, '문자열 아님']]) {
    check(`소속 ${label} → affiliation`, deepEq(v({ affiliation: x }), { affiliation: true }), v({ affiliation: x }));
  }
  for (const [x, label] of [[undefined, '없음'], ['', '빈 값'], ['prof', '설정에 없음'], ['_other', '_other'], [['grad'], '배열']]) {
    check(`참여자 유형 ${label} → participantType`, deepEq(v({ participantType: x }), { participantType: true }), v({ participantType: x }));
  }
  check('affType 만 보내면(옛 모양) → affiliation·participantType', deepEq(v({ affiliation: undefined, participantType: undefined, affType: 'grad' }), { affiliation: true, participantType: true }));
  for (const e of ['', 'no-at', 'a@b', 'a@b.c', 'a b@c.com', 'a@@b.com', 'x'.repeat(95) + '@a.com']) {
    check(`이메일 틀림 ${JSON.stringify(e.slice(0, 20))} → email`, deepEq(v({ email: e }), { email: true }));
  }
  check('이메일 없음 → email', deepEq(v({ email: undefined }), { email: true }));
  check('이메일 앞뒤 공백·대문자 허용', v({ email: '  Kim.JB@JBNU.ac.kr ' }) === null);
  check('이메일 100자 허용', v({ email: 'x'.repeat(94) + '@a.com' }) === null);
  // 2026-12-07: 프로그램은 하나 이상 — 참석일 미정(프로그램 없음)으로는 신청·본인 수정 불가
  check('참석일 미정("") + 프로그램 없음 → programs', deepEq(v({ day: '', programs: [] }), { programs: true }));
  check('참석일·프로그램 칸 없음 → programs', deepEq(v({ day: undefined, programs: undefined }), { programs: true }));
  check('참석일 null → programs', deepEq(v({ day: null, programs: [] }), { programs: true }));
  const noProgs = plain(cfg); noProgs.program.day1.items = []; noProgs.program.day2.items = [];
  check('설정에 프로그램이 하나도 없으면 빈 선택 허용', v({ day: '', programs: [] }, noProgs) === null);
  check('참석일 미정 + 프로그램 → programs', deepEq(v({ day: '', programs: ['d1-1'] }), { programs: true }));
  for (const d of ['day9', 'none', 'DAY1', 0]) check(`참석일 ${JSON.stringify(d)} → day`, deepEq(v({ day: d, programs: [] }), { day: true }));
  // 세부 프로그램: 하나 이상(날마다 최소 1개 규칙은 없음), 고른 날 것만
  check('고른 날 프로그램 없음([]) → programs', deepEq(v({ programs: [] }), { programs: true }));
  check('프로그램 칸 없음 → programs', deepEq(v({ programs: undefined }), { programs: true }));
  check('다른 날 프로그램만 → programs', deepEq(v({ programs: ['d2-1'] }), { programs: true }));
  check('다른 날 프로그램 섞임 → programs', deepEq(v({ programs: ['d1-1', 'd2-1'] }), { programs: true }));
  check('없는 프로그램 id → programs', deepEq(v({ programs: ['d1-1', 'nope'] }), { programs: true }));
  check('배열 아님 → programs', deepEq(v({ programs: 'd1-1' }), { programs: true }));
  check('문자열 아닌 원소 → programs', deepEq(v({ programs: [1] }), { programs: true }));
  check('양일: 22일 것만 → 통과', v({ day: 'both', programs: ['d1-1'] }) === null);
  check('양일: 23일 것만 → 통과', v({ day: 'both', programs: ['d2-2'] }) === null);
  check('양일: 없음 → programs', deepEq(v({ day: 'both', programs: [] }), { programs: true }));
  check('양일: 날마다 하나씩 → 통과', v({ day: 'both', programs: ['d1-2', 'd2-2'] }) === null);
  check('23일: 23일 것 여러 개 → 통과', v({ day: 'day2', programs: ['d2-2', 'd2-1'] }) === null);
  const noDay2 = plain(cfg); noDay2.program.day2.items = [];
  check('항목 없는 날(23일): 지워진 id → programs', deepEq(v({ day: 'day2', programs: ['d2-1'] }, noDay2), { programs: true }));
  check('cleanPrograms_: 중복 제거·설정 순서(22일 먼저)', deepEq(plain(c.cleanPrograms_(['d2-2', 'd1-2', 'd1-1', 'd1-2'], 'both', cfg)), ['d1-1', 'd1-2', 'd2-2']));
  check('cleanPrograms_: 미정이면 빈 배열만', deepEq(plain(c.cleanPrograms_([], '', cfg)), []) && c.cleanPrograms_(['d1-1'], '', cfg) === null);
  check('maskEmail_', c.maskEmail_('abcd@example.com') === 'ab***@example.com' && c.maskEmail_('a@x.com') === 'a***@x.com' && c.maskEmail_('') === '');
  check('htmlEsc_', c.htmlEsc_(`<a href="x">'&'</a>`) === '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;' && c.htmlEsc_(null) === '');
  const r0 = post({ action: 'submit', ...person({ day: '', programs: [] }) });
  check('API submit: 참석일 미정·프로그램 없음 → VALIDATION programs', r0.code === 'VALIDATION' && deepEq(r0.fields, { programs: true }), r0);
  const r1 = post({ action: 'submit', ...person({ day: 'both', programs: [] }) });
  check('API submit: 양일 프로그램 없음 → VALIDATION programs', r1.code === 'VALIDATION' && deepEq(r1.fields, { programs: true }), r1);
  // 예전에 받은 미정 신청(이제는 참가자·관리자 모두 미정으로 못 바꾸므로 시트를 직접 고쳐 만든다)
  const r = post({ action: 'submit', ...person({ day: 'day1', programs: ['d1-1'] }) });
  as(ADMIN);
  const toNone = A('adminUpdate', r.data.receiptNo, { day: '', programs: [] });
  check('관리자 수정: 참석일 미정으로는 못 바꿈 → VALIDATION day', toNone.code === 'VALIDATION' && toNone.fields.day === true, toNone);
  setRegCells(r.data.receiptNo, { 8: '', 15: '' });
  check('관리자 수정: 예전 미정 신청도 다른 칸은 고칠 수 있음', A('adminUpdate', r.data.receiptNo, { org: '미정 그대로' }).ok);
  check('미정은 시트에 빈 칸', regCell(r.data.receiptNo, 8) === '' && regCell(r.data.receiptNo, 15) === '');
  check('API lookup: 미정 그대로', post({ action: 'lookup', token: r.data.token }).data.day === '');
  const r2 = post({ action: 'submit', ...person({ affiliation: 'nope', participantType: 'nope', email: 'nope' }) });
  check('API submit: 소속·참여자 유형·이메일 → VALIDATION', r2.code === 'VALIDATION' && deepEq(r2.fields, { affiliation: true, participantType: true, email: true }), r2);
  const r3 = post({ action: 'submit', ...person({ day: '', programs: ['d1-1'] }) });
  check('API submit: 미정 + 프로그램 → VALIDATION programs', r3.code === 'VALIDATION' && deepEq(r3.fields, { programs: true }), r3);
}

section('옛 시트 이전(setup): 신청 12열·15열 머리행 · 설정 새 항목 · 프로그램 ID · writeConfig_');
{
  const c = api.ctx;
  const put = (sh, r, vals) => vals.forEach((v, j) => sh.set(r, j + 1, v));
  // (1) 아주 옛 시트: 신청 12열, 프로그램 8열(ID 없음), 설정에 open 만
  const old = new FakeBook('sheet-old', '옛 시트');
  const reg = old.insertSheet('신청');
  reg.formats.push({ r1: 1, r2: 1000, c1: 1, c2: 12, f: '@' });
  put(reg, 1, REG_HEADER_15.slice(0, 12));
  put(reg, 2, ['RF26-1201-0001', '2026-12-01T10:00:00+09:00', '2026-12-01T10:00:00+09:00', '신청', '옛사람', '옛소속', '01077778888', 'day1',
    '2026-12-01T10:00:00+09:00', 'ko', 'web', 'x'.repeat(43)]);
  const prog = old.insertSheet('프로그램');
  prog.formats.push({ r1: 1, r2: 1000, c1: 1, c2: 8, f: '@' });
  put(prog, 1, ['날짜', '시간', '국문', '영문', '장소', '장소(영문)', '강조', '연사']);
  put(prog, 2, ['day1', '10:00', '가', 'A', '진수당', 'J', 'TRUE', '']);
  put(prog, 3, ['day1', '', '나', 'B', '진수당', 'J', 'FALSE', '', 'd1-keep']);   // 누군가 ID 를 손으로 넣은 행
  put(prog, 4, ['day2', '', '다', 'C', '진수당', 'J', 'FALSE', '']);
  put(prog, 5, ['day1', '', '라', 'D', '진수당', 'J', 'FALSE', '']);
  const conf = old.insertSheet('설정');
  put(conf, 1, ['항목', '값', '설명']);
  put(conf, 2, ['open', 'true', '접수 받기']);

  const ids = (cfg) => ['day1', 'day2'].map((d) => cfg.program[d].items.map((it) => it.id));
  const before = plain(c.readConfig_(old));
  check('readConfig_: 빈 ID 는 그날 안 순서로 d1-1… (손으로 넣은 ID 는 그대로)', deepEq(ids(before), [['d1-1', 'd1-keep', 'd1-3'], ['d2-1']]), ids(before));
  check('readConfig_: 새 항목이 없으면 기본값', deepEq(before.affiliations, D.affiliations) && deepEq(before.participantTypes, D.participantTypes) &&
    deepEq(before.benefits, D.benefits) && before.confirmMail === true && before.reminderAt === '' && before.materialsUrl === '' && before._mailStatus === null, before);
  const oldReg = plain(c.readRegs_(old))[0];
  check('옛 신청 행: 새 칸은 빈 값', oldReg.affiliation === '' && oldReg.participantType === '' && oldReg.email === '' && deepEq(oldReg.programs, []) &&
    oldReg.mailConfirm === '' && oldReg.mailReminder === '' && oldReg.name === '옛사람', oldReg);

  const made = plain(c.setupSheets_(old));
  check('setup: 신청 12열 머리행 → 새 18열 머리행', deepEq(reg.getRange(1, 1, 1, 18).getValues()[0], REG_HEADER_18), reg.getRange(1, 1, 1, 18).getValues()[0]);
  check('setup: 프로그램 머리행 뒤에 ID', prog.get(1, 9) === 'ID');
  check('setup: 빈 ID 칸 채움(그날 안 순서)', deepEq(prog.getRange(2, 9, 4, 1).getValues().map((r) => r[0]), ['d1-1', 'd1-keep', 'd2-1', 'd1-3']));
  check('setup: 새 열도 글자 서식', reg.fmt(2, 18) === '@' && prog.fmt(2, 9) === '@');
  const confKeys = (sh) => sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map((r) => r[0]);
  check('setup: 설정에 새 항목 행 추가', deepEq(confKeys(conf), ['open', 'affiliations', 'participantTypes', 'benefits', 'confirmMail', 'reminderAt', 'materialsUrl', 'sms']), confKeys(conf));
  check('setup: 새 항목 기본값·설명', deepEq(JSON.parse(conf.get(3, 2)), D.affiliations) && deepEq(JSON.parse(conf.get(4, 2)), D.participantTypes) &&
    deepEq(JSON.parse(conf.get(5, 2)), D.benefits) && conf.get(6, 2) === 'true' && conf.get(7, 2) === '' && conf.get(8, 2) === '' &&
    conf.get(4, 3) === '참여자 유형 목록 (JSON). id 는 바꾸지 마세요' && conf.get(5, 3) === '사전등록 혜택 문구 (JSON)' &&
    conf.get(6, 3) === '신청 확인 메일 자동 발송 (true/false)' && conf.get(7, 3) === '리마인드 메일 발송 시각 (예 2026-12-21T10:00:00+09:00, 비우면 예약 없음)' &&
    conf.get(8, 3) === '리마인드 메일에 넣을 행사 자료 링크 (https://…)');
  check('setup: 한 일 기록', made.includes('신청 탭 머리행을 새 구조로 바꿈') && made.some((m) => /프로그램 ID 3칸/.test(m)) && made.some((m) => /설정 항목 추가/.test(m)), made);
  check('setup: 옛 신청 행 데이터 그대로', deepEq(reg.getRange(2, 1, 1, 12).getValues()[0].slice(0, 6), ['RF26-1201-0001', '2026-12-01T10:00:00+09:00', '2026-12-01T10:00:00+09:00', '신청', '옛사람', '옛소속']));
  check('setup: 이전 뒤 id 가 이전 전 대체값과 같음', deepEq(ids(plain(c.readConfig_(old))), ids(before)));
  check('setup: 설정·프로그램 기본값으로 덮어쓰지 않음', prog.get(2, 3) === '가' && conf.get(2, 1) === 'open');
  const snap = JSON.stringify([[...reg.cells], [...prog.cells], [...conf.cells]]);
  const made2 = plain(c.setupSheets_(old));
  check('setup 다시 실행: 바뀌는 것 없음', made2.length === 0 && JSON.stringify([[...reg.cells], [...prog.cells], [...conf.cells]]) === snap, made2);

  // writeConfig_: id 가 빈 항목을 채우고(cfg 도 같이), 9열로 쓴다. 새 항목도 쓴다.
  const cfg = c.readConfig_(old);
  cfg.program.day2.items.push({ time: '', ko: '새 항목', en: 'New', place: '', placeEn: '', highlight: false, speaker: '', id: '' });
  cfg.reminderAt = '2026-12-21T10:00:00+09:00'; cfg.materialsUrl = 'https://drive.example/x'; cfg.confirmMail = false;
  c.writeConfig_(old, cfg, false);
  const newId = cfg.program.day2.items[1].id;
  check('writeConfig_: 빈 id → d2- + base36 4~6자', /^d2-[0-9a-z]{4,6}$/.test(newId), newId);
  const back = plain(c.readConfig_(old));
  check('writeConfig_ → readConfig_: id 유지', deepEq(ids(back), [['d1-1', 'd1-keep', 'd1-3'], ['d2-1', newId]]), ids(back));
  check('writeConfig_ → readConfig_: 메일 설정', back.reminderAt === '2026-12-21T10:00:00+09:00' && back.materialsUrl === 'https://drive.example/x' && back.confirmMail === false, back);
  const ids2 = {}; for (let i = 0; i < 200; i++) { const x = c.newProgramId_('day1', ids2); ids2[x] = true; }
  check('newProgramId_: 겹치지 않음·형식', Object.keys(ids2).length === 200 && Object.keys(ids2).every((x) => /^d1-[0-9a-z]{4,6}$/.test(x)));

  // (2) 피드백 2 시트: 신청 15열 + 설정 affiliations 가 피드백 2 기본값
  const OLD_AFFS = [{ id: 'group', ko: '교육연구단', en: 'BK21 Research Group' }, { id: 'grad', ko: '대학원', en: 'Graduate School' },
    { id: 'prof', ko: '교수', en: 'Faculty' }, { id: 'student', ko: '학생', en: 'Student' }, { id: 'external', ko: '외부참여자', en: 'External Participant' }];
  const mk2 = (id, affs) => {
    const b = new FakeBook(id, id);
    const rg = b.insertSheet('신청');
    rg.formats.push({ r1: 1, r2: 1000, c1: 1, c2: 15, f: '@' });
    put(rg, 1, REG_HEADER_15);
    put(rg, 2, ['RF26-1201-0002', '2026-12-01T10:00:00+09:00', '2026-12-01T10:00:00+09:00', '신청', '피드백2', '화학과', '01077776666', 'both',
      '2026-12-01T10:00:00+09:00', 'ko', 'qr', 'y'.repeat(43), 'grad', 'fb2@example.com', 'd1-1,d2-1']);
    const cf = b.insertSheet('설정');
    put(cf, 1, ['항목', '값', '설명']);
    put(cf, 2, ['open', 'true', '접수 받기']);
    put(cf, 3, ['affiliations', JSON.stringify(affs), '소속 구분 목록 (JSON). id 는 바꾸지 마세요']);
    put(cf, 4, ['dailyNotes', '{}', '메모']);
    const pg = b.insertSheet('프로그램');
    put(pg, 1, ['날짜', '시간', '국문', '영문', '장소', '장소(영문)', '강조', '연사', 'ID']);
    put(pg, 2, ['day1', '', '가', 'A', '', '', 'FALSE', '', 'd1-1']);
    return { b, rg, cf };
  };
  const f2 = mk2('sheet-fb2', OLD_AFFS);
  const made3 = plain(c.setupSheets_(f2.b));
  check('setup: 피드백 2 신청 15열 머리행 → 새 18열', deepEq(f2.rg.getRange(1, 1, 1, 18).getValues()[0], REG_HEADER_18) && made3.includes('신청 탭 머리행을 새 구조로 바꿈'), made3);
  check('setup: 15열 데이터 행 그대로(12열 값은 새 소속 칸으로 읽힘)', f2.rg.get(2, 13) === 'grad' && f2.rg.get(2, 6) === '화학과' && plain(c.readRegs_(f2.b))[0].affiliation === 'grad');
  check('setup: 피드백 2 기본 소속 → 새 기본값(설명도)', deepEq(JSON.parse(f2.cf.get(3, 2)), D.affiliations) && f2.cf.get(3, 3) === '소속 목록 (JSON). id 는 바꾸지 마세요', [f2.cf.get(3, 2), f2.cf.get(3, 3)]);
  check('setup: 없는 항목만 추가(affiliations 행은 그대로 한 줄)', deepEq(confKeys(f2.cf), ['open', 'affiliations', 'dailyNotes', 'participantTypes', 'benefits', 'confirmMail', 'reminderAt', 'materialsUrl', 'sms']), confKeys(f2.cf));
  const snap2 = JSON.stringify([[...f2.rg.cells], [...f2.cf.cells]]);
  check('setup 다시 실행(15열 → 18열 뒤): 바뀌는 것 없음', plain(c.setupSheets_(f2.b)).length === 0 && JSON.stringify([[...f2.rg.cells], [...f2.cf.cells]]) === snap2);
  // (3) 손으로 고친 소속 목록은 그대로
  const own = [{ id: 'group', ko: '교육연구단', en: '' }, { id: 'inst', ko: '연구기관', en: '' }];
  const f3 = mk2('sheet-own', own);
  c.setupSheets_(f3.b);
  check('setup: 기본값이 아닌 소속 목록은 바꾸지 않음', deepEq(JSON.parse(f3.cf.get(3, 2)), own));
  // (4) 알 수 없는 머리행은 덮어쓰지 않고 로그만
  const f4 = new FakeBook('sheet-weird', 'weird');
  const w = f4.insertSheet('신청'); put(w, 1, ['번호', '이름']);
  c.setupSheets_(f4);
  check('setup: 모르는 머리행은 그대로(로그만)', w.get(1, 1) === '번호' && api.logs.some((l) => l.includes("주의: '신청' 탭 머리행이 예상과 달라요")));
}

section('옛 신청 건 본인 수정: 새 칸을 채워야 저장');
{
  const leg = post({ action: 'submit', ...person({ day: 'day2', email: 'legacy@example.com' }) }).data;
  setRegCells(leg.receiptNo, { 13: '', 14: '', 15: '', 16: '' });
  const l = post({ action: 'lookup', token: leg.token }).data;
  check('새 칸이 빈 신청 lookup: "" / []', l.affiliation === '' && l.participantType === '' && l.email === '' && deepEq(l.programs, []), l);
  const bad = post({ action: 'update', token: leg.token, name: l.name, org: l.org, phone: l.phone, day: 'day2' });
  check('옛 모양 update → VALIDATION affiliation·participantType·email·programs', bad.code === 'VALIDATION' && deepEq(bad.fields, { affiliation: true, participantType: true, email: true, programs: true }), bad);
  const ok = post({ action: 'update', token: leg.token, name: l.name, affiliation: 'external', participantType: 'researcher', org: l.org, phone: l.phone, email: 'New.Mail@Example.com', day: 'day2', programs: ['d2-2'] });
  check('채워서 update → 저장', ok.ok && ok.data.affiliation === 'external' && ok.data.participantType === 'researcher' && ok.data.email === 'new.mail@example.com' && deepEq(ok.data.programs, ['d2-2']), ok);
  const h = A('adminHistory', leg.receiptNo).data[0];
  check('변경이력: 소속·참여자 유형, 이메일 가림, 프로그램 쉼표 문자열', deepEq(h.before, { affiliation: '', participantType: '', email: '', programs: '' }) &&
    deepEq(h.after, { affiliation: 'external', participantType: 'researcher', email: 'ne***@example.com', programs: 'd2-2' }), h);
  const nd = post({ action: 'update', token: leg.token, name: l.name, affiliation: 'external', participantType: 'researcher', org: l.org, phone: l.phone, email: 'new.mail@example.com', day: '', programs: [] });
  check('본인 수정: 프로그램을 모두 빼면 VALIDATION programs', nd.code === 'VALIDATION' && deepEq(nd.fields, { programs: true }), nd);
  // 이력 값 규칙: 참석일 '' 는 "미정" (예전 미정 신청의 이력을 읽을 때 쓰인다)
  const dd = plain(api.ctx.diffReg_({ day: 'day2', programs: ['d2-2'] }, { day: '', programs: [] }));
  check('변경이력: 미정은 "미정"', deepEq(dd.before, { day: 'day2', programs: 'd2-2' }) && deepEq(dd.after, { day: '미정', programs: '' }), dd);
}

section('adminGetSummary byAff · byType · byDay.none · byProgram, adminList 필터');
{
  const cfg = A('adminGetConfig').data;
  const expect = (rows) => {
    const aff = { _other: 0 }, type = { _other: 0 }, byDay = { day1: 0, day2: 0, both: 0, none: 0 }, pc = {};
    cfg.affiliations.forEach((a) => { aff[a.id] = 0; });
    cfg.participantTypes.forEach((a) => { type[a.id] = 0; });
    rows.forEach((r) => {
      aff[r.affiliation && hasOwn(aff, r.affiliation) && r.affiliation !== '_other' ? r.affiliation : '_other']++;
      type[r.participantType && hasOwn(type, r.participantType) && r.participantType !== '_other' ? r.participantType : '_other']++;
      byDay[r.day || 'none']++;
      r.programs.forEach((id) => { pc[id] = (pc[id] || 0) + 1; });
    });
    const prog = [];
    ['day1', 'day2'].forEach((d) => cfg.program[d].items.forEach((it) => prog.push({ id: it.id, day: d, ko: it.ko, en: it.en, count: pc[it.id] || 0 })));
    return { aff, type, byDay, prog };
  };
  const s0 = A('adminGetSummary').data;
  const e0 = expect(A('adminList', {}).data.rows);
  check('byAff = 유효 신청 소속별(설정 항목 0 포함, _other)', deepEq(s0.byAff, e0.aff), { got: s0.byAff, want: e0.aff });
  check('byType = 유효 신청 참여자 유형별(설정 항목 0 포함, _other)', deepEq(s0.byType, e0.type), { got: s0.byType, want: e0.type });
  check('byDay = day1·day2·both·none', deepEq(s0.byDay, e0.byDay) && s0.byDay.none >= 1, { got: s0.byDay, want: e0.byDay });
  check('total = day1 + day2 + both + none', s0.total === s0.byDay.day1 + s0.byDay.day2 + s0.byDay.both + s0.byDay.none);
  check('perDate 는 미정을 세지 않음', s0.perDate.d22 === s0.byDay.day1 + s0.byDay.both && s0.perDate.d23 === s0.byDay.day2 + s0.byDay.both);
  check('byProgram = 설정 순서·유효 신청 기준', deepEq(s0.byProgram, e0.prog), { got: s0.byProgram, want: e0.prog });

  const mk = (o) => post({ action: 'submit', ...person(o) }).data;
  mk({ affiliation: 'external', participantType: 'faculty', day: 'day1', programs: ['d1-2', 'd1-3'] });
  mk({ affiliation: 'external', participantType: 'faculty', day: 'day1', programs: ['d1-3', 'd1-2'] });
  const st = mk({ affiliation: 'jbnu', participantType: 'undergrad', day: 'both', programs: ['d1-2', 'd2-2'], email: 'Unique.Search@Example.org' });
  // 미정 신청은 이제 새로 못 받으므로 예전 신청처럼 관리자 수정으로 만든다
  const nd = mk({ affiliation: 'jbnu', participantType: 'postdoc', day: 'day1', programs: ['d1-1'] });
  setRegCells(nd.receiptNo, { 8: '', 15: '' });
  mk({ affiliation: 'external', participantType: 'other', day: 'both', programs: ['d2-1'] });
  const cx = mk({ affiliation: 'external', participantType: 'faculty', day: 'day1', programs: ['d1-2'] });
  post({ action: 'cancel', token: cx.token });
  const s1x = A('adminGetSummary').data;
  const cnt = (s, id) => s.byProgram.find((p) => p.id === id).count;
  check('byAff: 취소 제외하고 더해짐', s1x.byAff.external === s0.byAff.external + 3 && s1x.byAff.jbnu === s0.byAff.jbnu + 2, { before: s0.byAff, after: s1x.byAff });
  check('byType: 취소 제외하고 더해짐', s1x.byType.faculty === s0.byType.faculty + 2 && s1x.byType.undergrad === s0.byType.undergrad + 1 &&
    s1x.byType.postdoc === s0.byType.postdoc + 1 && s1x.byType.other === s0.byType.other + 1, { before: s0.byType, after: s1x.byType });
  check('byDay: 미정 +1, 22일 +2, 양일 +2', s1x.byDay.none === s0.byDay.none + 1 && s1x.byDay.day1 === s0.byDay.day1 + 2 && s1x.byDay.both === s0.byDay.both + 2 && s1x.total === s0.total + 5, s1x.byDay);
  check('perDate: 미정은 어느 날에도 안 셈', s1x.perDate.d22 === s0.perDate.d22 + 4 && s1x.perDate.d23 === s0.perDate.d23 + 2, s1x.perDate);
  check('byProgram: 취소 제외하고 더해짐', cnt(s1x, 'd1-2') === cnt(s0, 'd1-2') + 3 && cnt(s1x, 'd1-3') === cnt(s0, 'd1-3') + 2 && cnt(s1x, 'd2-2') === cnt(s0, 'd2-2') + 1);

  // 설정에 없는 소속·참여자 유형·빈 값 → _other, 설정에서 지워진 프로그램 id → removed
  setRegCells(st.receiptNo, { 13: '', 16: 'alien', 15: 'd1-2,d2-gone,d2-2' });
  const s2x = A('adminGetSummary').data;
  check('빈 소속 → _other', s2x.byAff._other === s1x.byAff._other + 1 && s2x.byAff.jbnu === s1x.byAff.jbnu - 1, s2x.byAff);
  check('설정에 없는 참여자 유형 → _other', s2x.byType._other === s1x.byType._other + 1 && s2x.byType.undergrad === s1x.byType.undergrad - 1, s2x.byType);
  const last = s2x.byProgram[s2x.byProgram.length - 1];
  check('지워진 프로그램 id → removed 로 뒤에', deepEq(last, { id: 'd2-gone', day: 'day2', ko: 'd2-gone', en: 'd2-gone', count: 1, removed: true }), last);
  setRegCells(st.receiptNo, { 13: 'jbnu', 16: 'undergrad', 15: 'd1-2,d2-2' });
  check('되돌리면 removed 없음', !A('adminGetSummary').data.byProgram.some((p) => p.removed));

  const L = (f) => A('adminList', f).data;
  check('adminList day=none (미정만)', L({ day: 'none' }).total === s1x.byDay.none && L({ day: 'none' }).rows.every((r) => r.day === ''));
  check('adminList d22 = day1+both (미정 제외)', L({ day: 'd22' }).total === s1x.perDate.d22 && !L({ day: 'd22' }).rows.some((r) => r.day === ''));
  check('adminList d23 = day2+both (미정 제외)', L({ day: 'd23' }).total === s1x.perDate.d23 && !L({ day: 'd23' }).rows.some((r) => r.day === ''));
  check('adminList aff 필터', L({ aff: 'external' }).total === s1x.byAff.external && L({ aff: 'external' }).rows.every((r) => r.affiliation === 'external'));
  check('adminList ptype 필터', L({ ptype: 'faculty' }).total === s1x.byType.faculty && L({ ptype: 'faculty' }).rows.every((r) => r.participantType === 'faculty'));
  check('adminList aff + ptype + 상태 전체 = 신청 + 취소', L({ aff: 'external', ptype: 'faculty', status: 'all' }).total ===
    L({ aff: 'external', ptype: 'faculty' }).total + L({ aff: 'external', ptype: 'faculty', status: 'canceled' }).total && L({ aff: 'external', ptype: 'faculty', status: 'canceled' }).total >= 1);
  check('adminList program 필터', L({ program: 'd1-2' }).total === cnt(s1x, 'd1-2') && L({ program: 'd1-2' }).rows.every((r) => r.programs.includes('d1-2')));
  check('adminList aff + program', deepEq(L({ aff: 'jbnu', program: 'd2-2' }).rows.map((r) => r.receiptNo).filter((n) => n === st.receiptNo), [st.receiptNo]));
  check('adminList 빈 필터 = 전체', L({ aff: '', ptype: '', program: '' }).total === L({}).total);
  check('adminList 이메일 검색(대소문자 무시)', L({ q: 'UNIQUE.SEARCH@' }).total === 1 && L({ q: 'unique.search' }).rows[0].receiptNo === st.receiptNo);
  const byDayAsc = L({ sort: 'day:asc' }).rows;
  check('참석일 정렬: 미정은 맨 뒤', byDayAsc[byDayAsc.length - 1].day === '' && byDayAsc[0].day === 'day1');
  const row = L({ q: st.receiptNo }).rows[0];
  check('목록 행: affiliation·participantType·이메일 원문·programs·메일 칸', row.email === 'unique.search@example.org' && deepEq(row.programs, ['d1-2', 'd2-2']) &&
    row.affiliation === 'jbnu' && row.participantType === 'undergrad' && ISO_RE.test(row.mailConfirm) && row.mailReminder === '' && !('affType' in row), row);
  const x = A('adminLogExport', 'csv', { q: st.receiptNo }).data.rows[0];
  check('내보내기 행: affiliation·participantType·email·programs·메일 칸', x.affiliation === 'jbnu' && x.participantType === 'undergrad' && x.email === 'unique.search@example.org' &&
    deepEq(x.programs, ['d1-2', 'd2-2']) && /^010-/.test(x.phone) && ISO_RE.test(x.mailConfirm) && x.mailReminder === '', x);

  // 정원: 미정은 어느 날 정원에도 걸리지 않는다
  const pd = A('adminGetSummary').data.perDate;
  const capCfg = getCfg(); capCfg.days[0].capacity = pd.d22; capCfg.days[1].capacity = pd.d23;
  check('정원 = 지금 인원으로 저장', A('adminSaveConfig', capCfg).ok);
  check('정원이 찬 뒤에도 미정(프로그램 없음) 신청은 프로그램 규칙으로 막힘', post({ action: 'submit', ...person({ day: '', programs: [] }) }).code === 'VALIDATION');
  check('정원이 찬 날 → DAY_FULL', post({ action: 'submit', ...person({ day: 'day1' }) }).code === 'DAY_FULL');
  A('adminCancel', nd.receiptNo);
  check('정원이 차도 미정 신청 복원', A('adminRestore', nd.receiptNo).ok);
  const ndl = post({ action: 'lookup', token: nd.token }).data;
  check('미정 → 정원 찬 날로 본인 수정 → DAY_FULL', post({ action: 'update', token: nd.token, ...ndl, day: 'day2', programs: ['d2-1'] }).code === 'DAY_FULL');
  const capOff = getCfg(); capOff.days[0].capacity = null; capOff.days[1].capacity = null;
  A('adminSaveConfig', capOff);
}

section('adminUpdate: 소속 · 참여자 유형 · 이메일 · 참석일 미정 · 세부 프로그램');
{
  const t = post({ action: 'submit', ...person({ day: 'day1', programs: ['d1-1'], email: 'abcd@example.com' }) }).data;
  const U = (patch) => A('adminUpdate', t.receiptNo, patch);
  const fieldsOf = (r) => r.code === 'VALIDATION' ? r.fields : r;
  check('affiliation 틀림 → fields.affiliation', deepEq(fieldsOf(U({ affiliation: 'alien' })), { affiliation: true }));
  check('affiliation 옛 id(grad) → fields.affiliation', deepEq(fieldsOf(U({ affiliation: 'grad' })), { affiliation: true }));
  check('participantType 틀림 → fields.participantType', deepEq(fieldsOf(U({ participantType: 'prof' })), { participantType: true }));
  check('email 틀림 → fields.email', deepEq(fieldsOf(U({ email: 'bad' })), { email: true }));
  check('programs 다른 날 → fields.programs', deepEq(fieldsOf(U({ programs: ['d2-1'] })), { programs: true }));
  const empty = U({ programs: [] });
  check('programs 빈 배열 → 저장(선택 항목)', empty.ok && deepEq(empty.data.programs, []), empty);
  U({ programs: ['d1-1'] });
  const dOnly = U({ day: 'day2' });
  check('참석일만 바꾸면 기존 프로그램 중 새 날에 맞는 것만 남김(없으면 빈 배열)', dOnly.ok && dOnly.data.day === 'day2' && deepEq(dOnly.data.programs, []), dOnly);
  U({ day: 'day1', programs: ['d1-1'] });
  check('참석일 틀리면 프로그램은 보지 않음', deepEq(fieldsOf(U({ day: 'day9', programs: ['x'] })), { day: true }));
  check('참석일 none(필터 값) → fields.day', deepEq(fieldsOf(U({ day: 'none' })), { day: true }));
  const n = U({ name: '새이름' });
  check('patch 에 없는 칸은 기존 값 유지', n.ok && n.data.affiliation === 'jbnu' && n.data.participantType === 'grad' && n.data.email === 'abcd@example.com' && deepEq(n.data.programs, ['d1-1']), n);
  const u = U({ affiliation: 'external', participantType: 'faculty', email: ' NEW.Mail@Example.com ', programs: ['d1-3', 'd1-1'] });
  check('관리자 수정: 소속·참여자 유형·이메일(소문자)·프로그램(정렬)', u.ok && u.data.affiliation === 'external' && u.data.participantType === 'faculty' &&
    u.data.email === 'new.mail@example.com' && deepEq(u.data.programs, ['d1-1', 'd1-3']), u);
  const h = A('adminHistory', t.receiptNo).data[0];
  check('변경이력: 소속·참여자 유형, 이메일 가림·프로그램 쉼표', deepEq(h.before, { affiliation: 'jbnu', participantType: 'grad', email: 'ab***@example.com', programs: 'd1-1' }) &&
    deepEq(h.after, { affiliation: 'external', participantType: 'faculty', email: 'ne***@example.com', programs: 'd1-1,d1-3' }), h);
  const histText = JSON.stringify(tab('변경이력').getRange(2, 1, tab('변경이력').getLastRow() - 1, 6).getValues());
  check('변경이력 시트에 이메일 원문 없음·affType 없음', !histText.includes('abcd@example.com') && !histText.includes('new.mail@example.com') && !histText.includes('affType'));
  check('참석일 + 프로그램 같이 바꾸기', U({ day: 'both', programs: ['d2-3', 'd1-1'] }).data.day === 'both');
  const d1 = U({ day: 'day1' });
  check('양일 → 22일만 바꾸면 22일 프로그램만 남김', d1.ok && d1.data.day === 'day1' && deepEq(d1.data.programs, ['d1-1']), d1);
  check('22일 + 23일 프로그램을 같이 보내면 → fields.programs', deepEq(fieldsOf(U({ day: 'day1', programs: ['d2-3'] })), { programs: true }));
  const nHist = A('adminHistory', t.receiptNo).data.length;
  check('같은 값(프로그램 순서만 다름)이면 이력 안 남김', U({ programs: ['d1-1', 'd1-1'] }).ok && A('adminHistory', t.receiptNo).data.length === nHist);
  // 참석일 미정 — 관리자도 미정으로는 못 바꾼다(2026-12-08). 예전 미정 신청(시트 직접 수정으로 만듦)은 날짜를 골라 고칠 수 있다
  check('참석일 미정으로 → fields.day', deepEq(fieldsOf(U({ day: '' })), { day: true }));
  check('미정 + 프로그램 같이 → fields.day', deepEq(fieldsOf(U({ day: '', programs: ['d1-1'] })), { day: true }));
  setRegCells(t.receiptNo, { 8: '', 15: '' });
  check('예전 미정인데 프로그램만 → fields.programs', deepEq(fieldsOf(U({ programs: ['d1-1'] })), { programs: true }));
  const back = U({ day: 'day2' });
  check('예전 미정 → 23일 (프로그램 없음)', back.ok && back.data.day === 'day2' && deepEq(back.data.programs, []), back);
  const hb = A('adminHistory', t.receiptNo).data[0];
  check('변경이력: 예전 미정은 "미정"', deepEq(hb.before, { day: '미정' }) && deepEq(hb.after, { day: 'day2' }), hb);
}

section('설정: 소속 · 참여자 유형 · 혜택 · 메일 설정 (adminSaveConfig) · 공개/관리자 설정 구분');
{
  const g = getCfg;
  const cur = g();
  check('adminGetConfig: 소속·참여자 유형·혜택·확인 메일 기본값', deepEq(cur.affiliations, D.affiliations) && deepEq(cur.participantTypes, D.participantTypes) &&
    deepEq(cur.benefits, D.benefits) && cur.confirmMail === true, cur);
  check('adminGetConfig: 관리자 전용 reminderAt·materialsUrl 있음, _mailStatus·_dailyNotes 없음', cur.reminderAt === '' && cur.materialsUrl === '' && !('_mailStatus' in cur) && !('_dailyNotes' in cur), Object.keys(cur));
  check('adminGetConfig: 모든 항목에 id', ['day1', 'day2'].every((d) => cur.program[d].items.every((it) => it.id)));
  api.cache.clear();
  const pub = post({ action: 'config' }).data;
  check('공개 config: reminderAt·materialsUrl·_mailStatus·_dailyNotes 없음', !['reminderAt', 'materialsUrl', '_mailStatus', '_dailyNotes'].some((k) => k in pub), Object.keys(pub));
  check('공개 config: affiliations·participantTypes·benefits·confirmMail', deepEq(pub.affiliations, D.affiliations) && deepEq(pub.participantTypes, D.participantTypes) && deepEq(pub.benefits, D.benefits) && pub.confirmMail === true);
  check('설정 캐시 키 cfg:public:v4', api.ctx.API_CONFIG_CACHE_KEY === 'cfg:public:v4' && api.cache.has('cfg:public:v4') && !api.cache.has('cfg:public:v3'));
  // 피드백 4 — 혜택 아이콘: 예전 값(icon 칸 없음)은 기본 문구와 같으면 기본 아이콘, 다르면 '', 모르는 값은 ''
  const rb = api.ctx.readBenefits_;
  check('혜택 아이콘: 예전 값·모르는 값 정리', deepEq(JSON.parse(JSON.stringify(rb([{ ko: D.benefits[0].ko, en: '' }, { ko: D.benefits[1].ko + ' ', en: 'x' }, { ko: '다른 혜택', en: '' }, { ko: '별', en: '', icon: 'star' }, { ko: '선물', en: '', icon: 'gift' }]))),
    [{ ko: D.benefits[0].ko, en: '', icon: 'doc' }, { ko: D.benefits[1].ko + ' ', en: 'x', icon: 'gift' }, { ko: '다른 혜택', en: '', icon: '' }, { ko: '별', en: '', icon: '' }, { ko: '선물', en: '', icon: 'gift' }]) &&
    D.benefits[0].icon === 'doc' && D.benefits[1].icon === 'gift');

  const nLog = A('adminConfigLog').data.length;
  const bad = (key, value, label) => {
    const c = g(); c[key] = value;
    const r = A('adminSaveConfig', c);
    check(`${key} 검증: ${label}`, r.code === 'VALIDATION' && deepEq(r.fields, { [key]: true }) && /[가-힣]/.test(r.message), r);
  };
  const A1 = (o) => Object.assign({ id: 'a', ko: '가', en: 'A' }, o);
  for (const key of ['affiliations', 'participantTypes']) {
    bad(key, 'x', '배열 아님');
    bad(key, [], '0개');
    bad(key, Array.from({ length: 21 }, (_, i) => A1({ id: 'a' + i })), '21개');
    bad(key, [A1({ id: 'Bad ID' })], 'id 형식');
    bad(key, [A1({ id: 'x'.repeat(21) })], 'id 21자');
    bad(key, [A1({ id: '_other' })], 'id _other(집계용 예약)');
    bad(key, [A1(), A1({ ko: '나' })], 'id 중복');
    bad(key, [A1({ ko: '  ' })], '국문 이름 빈 값');
    bad(key, [A1({ ko: '가'.repeat(31) })], '국문 이름 31자');
    bad(key, [A1({ en: 'e'.repeat(61) })], '영문 이름 61자');
    bad(key, [null], '항목이 객체 아님');
  }
  bad('benefits', 'x', '배열 아님');
  bad('benefits', Array.from({ length: 6 }, () => ({ ko: '가', en: '' })), '6개');
  bad('benefits', [{ ko: ' ', en: 'x' }], '국문 빈 값');
  bad('benefits', [{ ko: '가'.repeat(81), en: '' }], '국문 81자');
  bad('benefits', [{ ko: '가', en: 'e'.repeat(161) }], '영문 161자');
  bad('benefits', [null], '항목이 객체 아님');
  bad('benefits', [{ ko: '가', en: '', icon: 'star' }], '모르는 아이콘');
  bad('confirmMail', 'yes', 'boolean 아님');
  bad('reminderAt', '다음 주쯤', '날짜 아님');
  bad('materialsUrl', 'http://drive.example/x', 'https 아님');
  bad('materialsUrl', 'javascript:alert(1)', 'javascript:');
  bad('materialsUrl', 'https://x.example/' + 'a'.repeat(490), '500자 넘음');
  {
    const c = g(); c.program.day2.items[0].id = 'd1-1';
    const r = A('adminSaveConfig', c);
    check('프로그램 id 중복 → VALIDATION', r.code === 'VALIDATION' && deepEq(r.fields, { program: true }), r);
    const c2 = g(); c2.program.day1.items[0].id = 'd1,1';
    check('프로그램 id 에 쉼표 → VALIDATION', A('adminSaveConfig', c2).code === 'VALIDATION');
  }
  check('실패한 저장은 기록 없음', A('adminConfigLog').data.length === nLog);
  check('20개·영문 빈 값·영문 60자·혜택 0개 허용', (() => {
    const c = g();
    c.affiliations = Array.from({ length: 20 }, (_, i) => A1({ id: 'a' + i, en: '' }));
    c.participantTypes = [A1({ en: 'e'.repeat(60) })];
    c.benefits = [];
    const r = A('adminSaveConfig', c);
    A('adminSaveConfig', cur);
    return r.ok && r.data.affiliations.length === 20 && r.data.participantTypes[0].en.length === 60 && deepEq(r.data.benefits, []);
  })());
  const nLog2 = A('adminConfigLog').data.length;

  const c = g();
  c.affiliations.push({ id: 'inst', ko: ' 연구기관 ', en: 'Institute' });
  c.affiliations.find((a) => a.id === 'external').ko = '외부 기관';
  c.participantTypes = c.participantTypes.filter((a) => a.id !== 'other');
  c.program.day1.items.push({ time: '', ko: '새 세션', en: 'New Session', place: '진수당', placeEn: 'Jinsudang', highlight: false, speaker: '' });
  c.program.day1.items[1].ko = '컨퍼런스 세션';
  c.benefits = [{ ko: ' 기념품 ', en: 'Souvenir', icon: 'gift' }];
  c.confirmMail = false;
  c.reminderAt = '2026-12-21T01:00:00Z';                 // 날짜로 읽히면 +09:00 ISO 로 맞춰 저장
  c.materialsUrl = ' https://drive.example/rfw ';
  const s = A('adminSaveConfig', c);
  check('저장: 소속 3개(앞뒤 공백 정리)·참여자 유형 5개', s.ok && s.data.affiliations.length === 3 && s.data.affiliations[2].ko === '연구기관' && s.data.participantTypes.length === 5, s);
  check('저장: 혜택·확인 메일·리마인드 예약(+09:00)·자료 링크', s.ok && deepEq(s.data.benefits, [{ ko: '기념품', en: 'Souvenir', icon: 'gift' }]) && s.data.confirmMail === false &&
    s.data.reminderAt === '2026-12-21T10:00:00+09:00' && s.data.materialsUrl === 'https://drive.example/rfw', s.data);
  const newId = s.data.program.day1.items[4].id;
  check('저장: 새 항목 id 채움(d1- + base36)', /^d1-[0-9a-z]{4,6}$/.test(newId), newId);
  check('저장: 이름 바꾼 항목 id 유지', s.data.program.day1.items[1].id === 'd1-2' && s.data.program.day1.items[1].ko === '컨퍼런스 세션');
  check('저장: 시트 프로그램 탭 ID 열', tab('프로그램').getRange(2, 9, 5, 1).getValues().map((r) => r[0]).join() === ['d1-1', 'd1-2', 'd1-3', 'd1-4', newId].join());
  const log = A('adminConfigLog').data;
  check('설정변경 기록: 소속·참여자 유형·프로그램·혜택·확인 메일·리마인드·자료 링크 요약', log.length === nLog2 + 1 &&
    deepEq(log[0].changes, ['소속: 추가 연구기관 · 이름 수정 외부기관 → 외부 기관', '참여자 유형: 삭제 기타', '세부 프로그램(22일): 항목 4개 → 5개',
      '사전등록 혜택 문구: 2개 → 1개', '신청 확인 메일: 켜짐 → 꺼짐', '리마인드 메일 예약: 없음 → 2026.12.21 10:00', '행사 자료 링크: 없음 → 넣음']), log[0]);
  api.cache.clear();
  const pc = post({ action: 'config' }).data;
  check('참가자 config: 새 설정 반영, 관리자 전용 항목은 없음', pc.affiliations.length === 3 && pc.affiliations[2].id === 'inst' && pc.participantTypes.length === 5 &&
    pc.confirmMail === false && pc.benefits.length === 1 && pc.program.day1.items[4].id === newId && !('reminderAt' in pc) && !('materialsUrl' in pc), pc);
  // 날짜별 프로그램 제목 — 관리자 설정에서 고칠 수 있다 (2026-12-01)
  const c7 = getCfg(); c7.program.day1.ko.title = '포럼 제목 시험'; c7.program.day1.en.title = 'Forum Title Test';
  const s7 = A('adminSaveConfig', c7);
  check('저장: 날짜별 프로그램 제목(국문·영문)', s7.ok && s7.data.program.day1.ko.title === '포럼 제목 시험' && s7.data.program.day1.en.title === 'Forum Title Test' &&
    s7.data.program.day1.ko.date === '12. 22.', s7.data && s7.data.program && s7.data.program.day1);
  check('설정변경 기록: 프로그램 제목', A('adminConfigLog').data[0].changes.includes('프로그램 제목(22일): BK21 성과공유회 → 포럼 제목 시험'), A('adminConfigLog').data[0]);
  api.cache.clear();
  check('참가자 config: 프로그램 제목 반영', post({ action: 'config' }).data.program.day1.ko.title === '포럼 제목 시험');
  check('기본값: 문의처 운영사무국 전화', getCfg().contact.phone === '02-516-2130', getCfg().contact);
  const c8 = getCfg(); c8.program.day1.ko.title = 'BK21 성과공유회'; c8.program.day1.en.title = 'BK21 BRIDGE FORUM'; A('adminSaveConfig', c8); api.cache.clear();
  const nMail = api.mail.sent.length;
  const sub = post({ action: 'submit', ...person({ affiliation: 'inst', participantType: 'postdoc', day: 'day1', programs: [newId] }) });
  check('새 소속·새 프로그램으로 신청', sub.ok && sub.data.affiliation === 'inst' && deepEq(sub.data.programs, [newId]), sub);
  check('확인 메일 꺼짐 → 보내지 않고 확인메일 칸 SKIP', sub.ok && api.mail.sent.length === nMail && regCell(sub.data.receiptNo, 17) === 'SKIP');
  check('participantType 지운 값(other)으로 신청 → VALIDATION', post({ action: 'submit', ...person({ participantType: 'other' }) }).code === 'VALIDATION');

  const c3 = g(); c3.affiliations = [c3.affiliations[1], c3.affiliations[0]].concat(c3.affiliations.slice(2));
  A('adminSaveConfig', c3);
  check('설정변경 기록: 순서 변경', deepEq(A('adminConfigLog').data[0].changes, ['소속: 순서 변경']), A('adminConfigLog').data[0]);
  const c4 = g(); c4.affiliations = c4.affiliations.filter((a) => a.id !== 'inst'); c4.affiliations.find((a) => a.id === 'jbnu').en = 'JBNU';
  c4.benefits[0].ko = '기념품 증정'; c4.materialsUrl = 'https://drive.example/rfw2'; c4.reminderAt = '';
  A('adminSaveConfig', c4);
  check('설정변경 기록: 삭제·영문 이름 수정·혜택 문구·예약 해제·링크 수정', deepEq(A('adminConfigLog').data[0].changes,
    ['소속: 삭제 연구기관 · 이름 수정 전북대학교(영문)', '사전등록 혜택 문구: 내용 수정', '리마인드 메일 예약: 2026.12.21 10:00 → 없음', '행사 자료 링크: 수정']), A('adminConfigLog').data[0]);
  const sum = A('adminGetSummary').data;
  check('지운 소속으로 신청한 건 → _other', !('inst' in sum.byAff) && sum.byAff._other >= 1, sum.byAff);
  const c5 = g();
  ['affiliations', 'participantTypes', 'benefits', 'confirmMail', 'reminderAt', 'materialsUrl'].forEach((k) => { delete c5[k]; });
  const r5 = A('adminSaveConfig', c5);
  check('새 항목을 빼고 저장하면 지금 값 유지', r5.ok && r5.data.affiliations.length === 2 && r5.data.affiliations[0].id === 'external' && r5.data.participantTypes.length === 5 &&
    r5.data.benefits[0].ko === '기념품 증정' && r5.data.confirmMail === false && r5.data.reminderAt === '' && r5.data.materialsUrl === 'https://drive.example/rfw2', r5.data);
  const c6 = g(); c6.materialsUrl = '';
  A('adminSaveConfig', c6);
  check('설정변경 기록: 링크 삭제', deepEq(A('adminConfigLog').data[0].changes, ['행사 자료 링크: 지움']), A('adminConfigLog').data[0]);
  A('adminSaveConfig', Object.assign(g(), { affiliations: cur.affiliations, participantTypes: cur.participantTypes, benefits: cur.benefits, confirmMail: true, reminderAt: '', materialsUrl: '' }));
  check('설정 되돌림', deepEq(g().affiliations, D.affiliations) && g().confirmMail === true);
}

/* =================== 15-3. 메일 (피드백 3) =================== */
section('메일: 확인 메일 내용 · 이스케이프 · 영문 · 회신 주소 · 실패 기록');
{
  const M = api.mail;
  const lastMail = () => M.sent[M.sent.length - 1];
  const x = post({ action: 'submit', ...person({ name: `<b>김&"'</b>`, org: '<script>alert(1)</script>', email: 'esc@example.com' }) });
  const m = lastMail();
  check('이스케이프 신청 저장', x.ok && m.to === 'esc@example.com', x);
  check('확인 메일은 Gmail API 로: 보내는 주소·이름', m.via === 'gmail' && m.from === 'rfw-sender@example.com' && m.name === '2026 JBNU 리서치페어 위크' && api.ctx.mailLastVia_ === 'gmail', { via: m.via, from: m.from, name: m.name });
  check('HTML 본문: 사용자 값 태그가 그대로 들어가지 않음', !m.htmlBody.includes('<script>') && !m.htmlBody.includes('<b>김') &&
    m.htmlBody.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && m.htmlBody.includes('&lt;b&gt;김&amp;&quot;&#39;&lt;/b&gt;'), m.htmlBody);
  check('HTML 본문: 흰 바탕·강조색·인라인 스타일, 스크립트 없음', /background:#ffffff/.test(m.htmlBody) && m.htmlBody.includes('#C62931') && !/<script|<style|class=/.test(m.htmlBody));
  check('일반 텍스트 본문은 원문', m.body.includes(`<b>김&"'</b>님, 2026 JBNU 리서치페어 위크 참가 신청이 접수됐어요.`));
  check('본문: 접수번호·소속 · 세부 소속·참여자 유형·참석일·프로그램·일시 장소', m.body.includes('접수번호 ' + x.data.receiptNo) &&
    m.body.includes('소속: 전북대학교 · <script>alert(1)</script>') && m.body.includes('참여자 유형: 대학원생(석사·박사)') && m.body.includes('참석일: 12. 22.(화)') &&
    m.body.includes('참석 프로그램: BK21 4단계 성과공유·운영사례') && m.body.includes('일시·장소: 2026년 12월 22일(화)~23일(수) · 전북대학교 진수당'), m.body);
  check('본문: 혜택은 빠짐·수정 링크, 확인 메일에는 자료 링크 없음', !m.body.includes('사전등록 혜택') && !m.body.includes(D.benefits[0].ko) && !m.htmlBody.includes(D.benefits[0].ko) && m.body.includes('신청 내용 확인·수정·취소: https://rfw.example/?t=' + x.data.token) &&
    !m.body.includes('행사 자료 보기') && m.body.includes('문의: 운영사무국 02-516-2130'), m.body);
  // 예전에 받은 미정 신청(이제 새로는 못 받음)에 리마인드가 나갈 때의 문구
  const ndm = api.ctx.mailContent_({ receiptNo: 'RF26-1201-0001', name: '김미정', lang: 'ko', token: 'tok', affiliation: 'jbnu', participantType: 'grad', org: '화학과', day: '', programs: [] },
    api.ctx.readConfig_(api.ctx.rfwSpreadsheet_()), 'reminder');
  check('미정·프로그램 없음 문구', ndm.text.includes('참석일: 미정 — 정해지면 아래 링크에서 고를 수 있어요') && ndm.text.includes('참석 프로그램: 선택 안 함'), ndm.text);
  const en = post({ action: 'submit', ...person({ lang: 'en', email: 'en@example.com', day: 'both', programs: ['d2-1'], participantType: 'faculty' }) });
  const me = lastMail();
  check('영문 확인 메일: 제목·보내는 이름', en.ok && me.subject === '[2026 JBNU Research Fair Week] Registration confirmed (' + en.data.receiptNo + ')' && me.name === '2026 JBNU Research Fair Week', me.subject);
  check('영문 확인 메일: 본문', me.body.startsWith('Dear 김전북, your registration') && me.body.includes('Affiliation: Jeonbuk National University · ') &&
    me.body.includes('Participant type: Faculty') && me.body.includes('Date: Dec 22-23 (both days)') && me.body.includes('Programs: Conference on University Research Capacity & Outstanding Achievements') &&
    !me.body.includes('Pre-registration benefits') && !me.htmlBody.includes(D.benefits[0].en), me.body);
  // 문의처 이메일이 있으면 회신 주소
  const cc = getCfg(); cc.contact = { phone: '063-270-0000', email: 'Office@Example.ac.kr' };
  A('adminSaveConfig', cc);
  post({ action: 'submit', ...person({ email: 'reply@example.com' }) });
  check('문의처 이메일 → replyTo, 본문에 문의', lastMail().replyTo === 'office@example.ac.kr' && lastMail().body.includes('문의: 운영사무국 063-270-0000 · Office@Example.ac.kr'), lastMail());
  cc.contact = { phone: '', email: '' }; A('adminSaveConfig', cc);
  // 실패: 신청은 성공, 확인메일 칸에 ERR + 짧은 이유
  M.fail = (o) => o.to === 'bounce@example.com';
  const f = post({ action: 'submit', ...person({ email: 'bounce@example.com' }) });
  M.fail = null;
  const fc = regCell(f.data.receiptNo, 17);
  check('메일 실패해도 신청 성공', f.ok, f);
  check('확인메일 칸 = ERR + 이유(80자 이내)', /^ERR Invalid email: bounce@example\.com$/.test(fc) && fc.length <= 80, fc);
  M.fail = () => true;
  const sendLongFail = api.ctx.sendMail_({ email: 'x'.repeat(90) + '@example.com', receiptNo: 'RF26-0000-0000', name: 'x', lang: 'ko', token: 't', programs: [], day: '' }, plain(api.ctx.RFW_DEFAULT_CONFIG), 'confirm');
  M.fail = null;
  check('sendMail_: 이유가 길어도 80자에서 자름', /^ERR /.test(sendLongFail) && sendLongFail.length <= 80);
  check('sendMail_: 이메일 없으면 SKIP', api.ctx.sendMail_({ email: '' }, D, 'confirm') === 'SKIP');
  globalThis.__mailF = f.data;
}

section('메일: mailJobs 확인 메일 재시도 · 리마인드 · 한도 · 시간 제한 · _mailStatus');
{
  const M = api.mail;
  const run = (t) => plain(api.ctx.runMailJobs_(typeof t === 'number' ? t : Date.parse(t)));
  const f = globalThis.__mailF;
  const MIN = 60000;
  // 1) 확인 메일 재시도
  const n0 = M.sent.length;
  const r0 = run(Date.now());
  check('재시도: 10분 안 신청은 건너뜀(신청 처리 중 메일과 겹치지 않게)', r0.confirm === 0 && M.sent.length === n0 && /^ERR/.test(regCell(f.receiptNo, 17)), r0);
  const r1 = run(Date.now() + 15 * MIN);
  check('재시도: ERR 칸 다시 보내고 시각으로', r1.confirm === 1 && ISO_RE.test(regCell(f.receiptNo, 17)) && M.sent[M.sent.length - 1].to === 'bounce@example.com', r1);
  const a = post({ action: 'submit', ...person({ email: 'retry-a@example.com' }) }).data;
  const b = post({ action: 'submit', ...person({ email: 'retry-b@example.com' }) }).data;
  const z = post({ action: 'submit', ...person({ email: 'retry-z@example.com' }) }).data;
  post({ action: 'cancel', token: b.token });
  setRegCells(a.receiptNo, { 17: '' }); setRegCells(b.receiptNo, { 17: '' }); setRegCells(z.receiptNo, { 14: '', 17: '' });
  const r2 = run(Date.now() + 15 * MIN);
  check('재시도: 빈 칸도 보냄, 취소·이메일 없음은 제외', r2.confirm === 1 && ISO_RE.test(regCell(a.receiptNo, 17)) && regCell(b.receiptNo, 17) === '' && regCell(z.receiptNo, 17) === '', r2);
  setRegCells(a.receiptNo, { 17: 'ERR boom' });
  check('재시도: 신청일시가 3일 넘으면 안 보냄', run(Date.now() + 4 * 86400000).confirm === 0 && regCell(a.receiptNo, 17) === 'ERR boom');
  const off = getCfg(); off.confirmMail = false; A('adminSaveConfig', off);
  check('재시도: 확인 메일이 꺼져 있으면 건너뜀', run(Date.now() + 15 * MIN).confirm === 0 && regCell(a.receiptNo, 17) === 'ERR boom');
  off.confirmMail = true; A('adminSaveConfig', off);
  check('재시도: 다시 켜면 보냄', run(Date.now() + 15 * MIN).confirm === 1 && ISO_RE.test(regCell(a.receiptNo, 17)));

  // 2) 리마인드
  const rc = getCfg(); rc.reminderAt = '2026-12-21T10:00:00+09:00'; rc.materialsUrl = 'https://drive.example/rfw?a=1&b=2'; A('adminSaveConfig', rc);
  const want = () => A('adminList', {}).data.rows.filter((r) => r.email && r.mailReminder === '').length;
  const total = want();
  check('리마인드 대상 있음', total > 5, total);
  check('리마인드: 예약 시각 전에는 안 보냄', run('2026-12-21T09:59:00+09:00').reminder === 0 && want() === total);
  const caps = [api.ctx.MAIL_CAP_GMAIL, api.ctx.MAIL_CAP_MAILAPP];
  api.props.delete('MAIL_SENT_LOG');
  api.ctx.MAIL_CAP_GMAIL = 2; api.ctx.MAIL_CAP_MAILAPP = 1;
  const s1 = M.sent.length;
  const q1 = run('2026-12-21T12:00:00+09:00');
  check('리마인드: 24시간 한도(Gmail API 2 → MailApp 1)가 차면 멈춤', q1.reminder === 3 && q1.stopped === 'quota' && want() === total - 3 &&
    M.sent.slice(s1).map((x) => x.via || 'mailapp').join() === 'gmail,gmail,mailapp', { q1, via: M.sent.slice(s1).map((x) => x.via || 'mailapp') });
  const st1 = plain(api.ctx.readConfig_(book))._mailStatus;
  check('_mailStatus: 한도 0·멈춘 이유 기록', st1 && st1.quota === 0 && ISO_RE.test(st1.checkedAt) && ISO_RE.test(st1.lastRunAt) && /450통/.test(st1.lastError), st1);
  const sm1 = A('adminGetSummary').data.mail;
  check('summary.mail: 한도·마지막 실행·오류', sm1.quota === 0 && sm1.quotaCheckedAt === st1.checkedAt && sm1.lastRunAt === st1.lastRunAt && sm1.lastError === st1.lastError, sm1);
  // 24시간이 지난 기록은 빠진다 → 다시 Gmail API 부터
  const nowMin = Math.floor(Date.now() / 60000);
  api.props.set('MAIL_SENT_LOG', JSON.stringify({ g: [[nowMin - 1440, 2]], m: [[nowMin - 1441, 1]] }));
  check('24시간 지난 기록은 빠짐 → 다시 Gmail API', api.ctx.mailReserve_('') === 'gmail' && JSON.parse(api.props.get('MAIL_SENT_LOG')).g.length === 1 && JSON.parse(api.props.get('MAIL_SENT_LOG')).m.length === 0);
  api.props.set('MAIL_SENT_LOG', JSON.stringify({ g: [[nowMin - 1439, 2]], m: [] }));
  check('24시간 안 기록은 그대로 → MailApp', api.ctx.mailReserve_('') === 'mailapp' && api.ctx.mailReserve_('') === '');
  api.props.set('MAIL_SENT_LOG', JSON.stringify({ g: [[nowMin, 2]], m: [] }));
  M.quota = 0;
  check('MailApp 자체 한도가 0 이면 MailApp 도 안 씀', api.ctx.mailReserve_('') === '' && api.ctx.mailQuota_() === 0);
  M.quota = 1000;
  api.props.set('MAIL_SENT_LOG', 'not json');
  check('기록이 깨져 있으면 빈 기록으로', api.ctx.mailReserve_('') === 'gmail' && api.ctx.mailQuota_() === 1 + 1);
  // 신청 직후 확인 메일이 한도에 걸리면 칸을 비운 채로 두고, 다음 mailJobs 가 보낸다
  api.props.set('MAIL_SENT_LOG', JSON.stringify({ g: [[nowMin, 2]], m: [[nowMin, 1]] }));
  const w = post({ action: 'submit', ...person({ email: 'wait@example.com' }) }).data;
  check('한도가 찬 때 신청: 신청은 성공, 확인메일 칸은 빈 칸', !!w && regCell(w.receiptNo, 17) === '' && !M.sent.some((x) => x.to === 'wait@example.com'));
  api.props.delete('MAIL_SENT_LOG');
  // Gmail API 가 실패하면 MailApp(50통 안)으로 다시
  M.gmailDown = true;
  const s2 = M.sent.length;
  const fb = api.ctx.sendMail_({ email: 'fb@example.com', receiptNo: 'RF26-0000-0001', name: '대체', lang: 'ko', token: 't', programs: [], day: '' }, plain(api.ctx.RFW_DEFAULT_CONFIG), 'confirm');
  M.gmailDown = false;
  const fbLog = JSON.parse(api.props.get('MAIL_SENT_LOG'));
  check('Gmail API 실패 → MailApp 으로 보냄(두 경로 모두 셈)', ISO_RE.test(fb) && M.sent.length === s2 + 1 && !M.sent[s2].via && M.sent[s2].to === 'fb@example.com' &&
    fbLog.g[0][1] === 1 && fbLog.m[0][1] === 1 && api.ctx.mailLastVia_ === 'mailapp', { fb, fbLog });
  api.props.set('MAIL_SENT_LOG', JSON.stringify({ g: [], m: [[nowMin, 1]] }));
  M.gmailDown = true;
  const fb2 = api.ctx.sendMail_({ email: 'fb2@example.com', receiptNo: 'RF26-0000-0002', name: '대체', lang: 'ko', token: 't', programs: [], day: '' }, plain(api.ctx.RFW_DEFAULT_CONFIG), 'confirm');
  M.gmailDown = false;
  check('Gmail API 실패 + MailApp 도 다 참 → ERR(Gmail 이유)', /^ERR .*Gmail API 일시 오류/.test(fb2) && !M.sent.some((x) => x.to === 'fb2@example.com'), fb2);
  api.props.delete('MAIL_SENT_LOG');
  [api.ctx.MAIL_CAP_GMAIL, api.ctx.MAIL_CAP_MAILAPP] = caps;
  api.ctx.MAIL_FLUSH_EVERY = 2;                      // 몇 통마다 몰아 쓰기
  const q2 = run('2026-12-21T13:00:00+09:00');
  api.ctx.MAIL_FLUSH_EVERY = 20;
  check('리마인드: 다음 실행에서 나머지 이어서(몰아 쓰기, 한도 시험 중 신청 1건 더)', q2.reminder === total - 3 + 1 && q2.stopped === '' && want() === 0 && q2.lastError === null, q2);
  const canceledRows = A('adminList', { status: 'canceled' }).data.rows;
  check('리마인드: 취소 건은 안 보냄', canceledRows.every((r) => r.mailReminder === ''));
  check('리마인드: 이메일 없는 건은 안 보냄', regCell(z.receiptNo, 18) === '');
  const rm = M.sent.filter((x) => x.to === 'esc@example.com').pop();
  check('리마인드 메일: 제목·자료 링크(이스케이프)·인사', rm.subject === '[2026 JBNU 리서치페어 위크] 행사 안내 — 12월 22일(화)~23일(수) 전북대학교 진수당' &&
    rm.body.includes('행사 자료 보기: https://drive.example/rfw?a=1&b=2') && rm.htmlBody.includes('href="https://drive.example/rfw?a=1&amp;b=2"') &&
    rm.body.includes('곧 열려요'), rm.subject);
  const rmEn = M.sent.filter((x) => x.to === 'en@example.com').pop();
  check('영문 리마인드 제목', rmEn.subject === '[2026 JBNU Research Fair Week] See you on Dec 22–23 at Jinsudang, JBNU' && rmEn.body.includes('View event materials: https://'), rmEn.subject);
  const nAll = M.sent.length;
  check('리마인드: 다시 실행해도 두 번 안 보냄', run('2026-12-21T14:00:00+09:00').reminder === 0 && M.sent.length === nAll);
  setRegCells(a.receiptNo, { 18: '' });
  check('리마인드: 행사 끝(12/23 18:00) 뒤에는 안 보냄', run('2026-12-23T18:00:00+09:00').reminder === 0 && regCell(a.receiptNo, 18) === '');
  api.ctx.MAIL_BUDGET_MS = -1;
  const tq = run('2026-12-22T09:00:00+09:00');
  api.ctx.MAIL_BUDGET_MS = 4 * 60000;
  check('시간 제한이 지나면 멈춤', tq.reminder === 0 && tq.stopped === 'time' && regCell(a.receiptNo, 18) === '', tq);
  api.cache.set('mail:running', { v: '1', exp: Date.now() + 60000 });
  check('앞선 작업이 돌고 있으면 건너뜀', api.ctx.runMailJobs_(Date.parse('2026-12-22T09:00:00+09:00')) === null);
  api.cache.delete('mail:running');
  // 본인 수정이 메일 칸을 덮어쓰지 않음
  const pa = post({ action: 'lookup', token: a.token }).data;
  const sentAt = run('2026-12-22T09:00:00+09:00') && regCell(a.receiptNo, 18);
  check('리마인드 이어서(남은 1건)', ISO_RE.test(sentAt), sentAt);
  post({ action: 'update', token: a.token, ...pa, org: '바뀐 소속' });
  A('adminUpdate', a.receiptNo, { name: '관리자수정' });
  check('신청 수정(본인·관리자)이 메일 칸을 덮어쓰지 않음', regCell(a.receiptNo, 18) === sentAt && ISO_RE.test(regCell(a.receiptNo, 17)) && regCell(a.receiptNo, 6) === '바뀐 소속');

  // 3) _mailStatus: 설정 탭 그 한 행만 고친다
  const conf = tab('설정');
  const confRows = () => conf.getRange(1, 1, conf.getLastRow(), 3).getValues();
  const before = confRows();
  run('2026-12-22T10:00:00+09:00');
  const after = confRows();
  const ms = after.findIndex((r) => r[0] === '_mailStatus');
  check('_mailStatus 행은 하나, 다른 행은 그대로', after.filter((r) => r[0] === '_mailStatus').length === 1 && after.length === before.length &&
    after.every((r, i) => i === ms || deepEq(r, before[i])) && after[ms][2] === '메일 발송 현황 (JSON). 서버가 매시간 기록하니 고치지 마세요');
  check('_mailStatus 는 관리자 설정 저장으로 지워지지 않음', (() => { A('adminSaveConfig', getCfg()); return confRows().filter((r) => r[0] === '_mailStatus').length === 1 && JSON.parse(confRows()[ms][1]).quota === api.ctx.mailQuota_(); })());
  api.cache.clear();
  check('공개 config 에 _mailStatus 없음', !('_mailStatus' in post({ action: 'config' }).data));

  // 4) summary.mail
  const rows = A('adminList', {}).data.rows;
  const sm = A('adminGetSummary').data.mail;
  const exp = {
    confirmMail: true, reminderAt: '2026-12-21T10:00:00+09:00', materialsUrl: 'https://drive.example/rfw?a=1&b=2',
    confirmSent: rows.filter((r) => ISO_RE.test(r.mailConfirm)).length,
    confirmFailed: rows.filter((r) => /^ERR/.test(r.mailConfirm)).length,
    confirmPending: rows.filter((r) => r.email && r.mailConfirm === '').length,
    reminderSent: rows.filter((r) => ISO_RE.test(r.mailReminder)).length,
    reminderPending: rows.filter((r) => r.email && r.mailReminder === '').length,
    quota: api.ctx.mailQuota_(), quotaCheckedAt: sm.quotaCheckedAt, lastRunAt: sm.lastRunAt, lastError: null
  };
  check('summary.mail 키·값', deepEq(sm, exp) && ISO_RE.test(sm.quotaCheckedAt) && ISO_RE.test(sm.lastRunAt) && exp.confirmSent > 0 && exp.reminderSent > 0, { got: sm, want: exp });

  // 5) testMail: 실행한 계정으로 두 통, 신청 탭은 그대로
  api.state.user = 'runner@example.com';
  const regSnap = JSON.stringify([...tab('신청').cells]);
  const nT = M.sent.length;
  const q = api.ctx.testMail();
  const two = M.sent.slice(nT);
  check('testMail: 실행 계정으로 확인·리마인드 예시 두 통', two.length === 2 && two.every((x) => x.to === 'runner@example.com') &&
    /참가 신청이 접수됐어요 \(RF26-0000-0000\)/.test(two[0].subject) && /행사 안내/.test(two[1].subject) && two[1].body.includes('행사 자료 보기'), two.map((x) => x.subject));
  check('testMail: 남은 한도 로그·반환·경로', q === api.ctx.mailQuota_() && api.logs.some((l) => l.includes('남은 하루 메일 한도: ' + q + '통')) && api.logs.some((l) => l.includes('보냄 (Gmail API)')));
  check('testMail: 신청 탭 그대로', JSON.stringify([...tab('신청').cells]) === regSnap);
  api.state.user = '';
  let tmErr = ''; try { api.ctx.testMail(); } catch (e) { tmErr = e.message; }
  check('testMail: 계정 주소를 못 읽으면 한국어 오류', /받을 주소를 찾지 못했어요/.test(tmErr), tmErr);
  check('setup 은 메일을 보내지 않음', (() => { const n = M.sent.length; api.ctx.setup(); return M.sent.length === n; })());

  const rc2 = getCfg(); rc2.reminderAt = ''; rc2.materialsUrl = ''; A('adminSaveConfig', rc2);
}

/* =================== 16. 트리거·백업 =================== */
section('트리거 · 백업');
{
  api.ctx.installTriggers(); api.ctx.installTriggers();
  check('트리거 두 번 설치해도 5개(백업·방문수·메일·현황 보고·문자)', api.triggers.length === 5 && api.triggers.map((t) => t.fn).sort().join() === 'backupSpreadsheet,flushVisits,mailJobs,reportJobs,smsJobs', api.triggers.map((t) => t.fn));
  const n = shared.books.size;
  api.ctx.backupSpreadsheet();
  check('백업 사본 생성', shared.books.size === n + 1);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'gas/api/appsscript.json'), 'utf8'));
  check('api appsscript.json: 메일 발송·이메일 확인 권한', manifest.oauthScopes.includes('https://www.googleapis.com/auth/script.send_mail') &&
    manifest.oauthScopes.includes('https://www.googleapis.com/auth/userinfo.email'));
  const adminManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'gas/admin/appsscript.json'), 'utf8'));
  check('admin appsscript.json: 메일 권한 없음(접속한 사용자로 실행)', !adminManifest.oauthScopes.some((s) => /send_mail|gmail/.test(s)));
}

/* =================== 16b. 현황 보고 =================== */
section('현황 보고: 회차 · 그 시각 상태 · 정기/소급 · 목록 · 수시 · 내려받기 자료');
{
  const C = api.ctx;
  const T = (s) => s + '+09:00';
  check('회차: 12/1 17:00 부터 매일 10·17시', deepEq(plain(C.reportSlots_(T('2026-12-01T17:00:00'), Date.parse(T('2026-12-03T12:00:00')))),
    [T('2026-12-01T17:00:00'), T('2026-12-02T10:00:00'), T('2026-12-02T17:00:00'), T('2026-12-03T10:00:00')]));
  check('회차: 정시 포함', plain(C.reportSlots_(T('2026-12-01T17:00:00'), Date.parse(T('2026-12-02T10:00:00')))).length === 2);

  // 그 시각의 상태: 지금 행에서 그 뒤 이력을 되돌린다
  const R = (no, at, o = {}) => ({ receiptNo: no, createdAt: T(at), status: 'active', day: 'day1', programs: ['d1-1'], participantType: 'grad', ...o });
  const regsX = [R('A', '2026-12-02T09:00:00', { status: 'canceled' }), R('B', '2026-12-02T09:30:00', { day: 'both', programs: ['d1-1', 'd2-1'], participantType: 'prof' }),
    R('C', '2026-12-02T10:00:00'), R('D', '2026-12-02T10:00:01'), R('E', '2026-12-01T08:00:00', { status: 'canceled' }), R('F', '2026-12-01T08:00:00')];
  const histX = [
    { at: T('2026-12-01T09:00:00'), receiptNo: 'E', kind: '취소', before: { status: 'active' }, after: { status: 'canceled' } },
    { at: T('2026-12-01T12:00:00'), receiptNo: 'F', kind: '취소', before: { status: 'active' }, after: { status: 'canceled' } },
    { at: T('2026-12-02T10:30:00'), receiptNo: 'A', kind: '취소', before: { status: 'active' }, after: { status: 'canceled' } },
    { at: T('2026-12-02T11:00:00'), receiptNo: 'B', kind: '수정', before: { day: '미정', programs: '', participantType: 'grad' }, after: { day: 'both', programs: 'd1-1,d2-1', participantType: 'prof' } },
    { at: T('2026-12-02T12:00:00'), receiptNo: 'F', kind: '복원', before: { status: 'canceled' }, after: { status: 'active' } }
  ];
  const at10 = plain(C.regsAt_(regsX, histX, T('2026-12-02T10:00:00')));
  check('그 시각 상태: 그 뒤 취소는 신청으로, 그 전 취소는 빠짐, 정각 신청 포함, 1초 뒤 신청 빠짐, 그 사이 취소→복원은 취소',
    at10.map((x) => x.receiptNo).join() === 'A,B,C', at10.map((x) => x.receiptNo));
  const b10 = at10.find((x) => x.receiptNo === 'B');
  check('그 시각 상태: 그 뒤 수정은 변경 전 값(미정·프로그램 없음·유형)', b10.day === '' && b10.programs.length === 0 && b10.participantType === 'grad', b10);
  check('그 시각 상태: 원래 배열은 그대로', regsX[1].programs.length === 2 && regsX[1].day === 'both');
  check('지금 상태(이력 되돌림 없음)', plain(C.regsAt_(regsX, histX, T('2026-12-02T13:00:00'))).map((x) => x.receiptNo).join() === 'F,B,C,D');
  const sum = plain(C.reportSummary_(at10));
  check('집계: 전체·참석일·프로그램·선택 안 함·유형', sum.total === 3 && deepEq(sum.days, { day1: 2, day2: 0, both: 0, none: 1 }) &&
    deepEq(sum.programs, { 'd1-1': 2 }) && sum.noProgram === 1 && deepEq(sum.types, { grad: 3 }), sum);
  const big = Array.from({ length: 2500 }, (_, i) => ({ receiptNo: 'RF26-1207-' + String(i).padStart(4, '0'), createdAt: T('2026-12-07T10:00:00'), day: 'both', programs: ['d1-1', 'd2-2'], participantType: 'grad' }));
  const parts = plain(C.reportEncode_(big));
  check('명단 칸: 45,000자씩 나눠 4칸', parts.length === 4 && parts[0].length === 45000 && parts[1].length > 0 && parts.every((p) => p.length <= 45000));
  let tooBig = ''; try { C.reportEncode_(Array.from({ length: 5000 }, () => big[0])); } catch (e) { tooBig = e.message; }
  check('명단 칸: 4칸 넘으면 알림', /너무 큽니다/.test(tooBig));
  check('명단 칸: 되읽기 같음(신청일시 빼고)', deepEq(plain(C.reportDecode_(parts)), big.map(({ createdAt, ...x }) => x)));

  // 사람 기준 신규·증감 (2026-12-08): 같은 번호로 취소 후 다시 신청 = 재신청 → 새 사람 아님
  {
    const P = (no, at, phone, o = {}) => ({ receiptNo: no, createdAt: T(at), status: 'active', day: 'day1', programs: ['d1-1'], participantType: 'grad', phone, ...o });
    const cancelAt = (no, at) => ({ at: T(at), receiptNo: no, kind: '취소', before: { status: 'active' }, after: { status: 'canceled' } });
    const prev = T('2026-12-08T10:00:00'), now = T('2026-12-08T17:00:00');
    const base = [P('X1', '2026-12-04T09:00:00', '01011110001'), P('X2', '2026-12-04T09:10:00', '01011110002')];
    const stats = (regs, hist) => plain(C.reportPeopleStats_(C.reportPeopleIndex_(regs), regs, hist, now, prev));
    // 가: 예전 신청을 10시 전에 취소하고 10시 뒤 다시 신청 + 오늘 처음 신청 2명 → 건수로는 +3, 사람으로는 +2
    const ra = base.concat([P('H1', '2026-12-04T14:38:00', '01099990000', { status: 'canceled', day: '', programs: [] }),
      P('H2', '2026-12-08T11:00:00', '01099990000'), P('N1', '2026-12-08T12:00:00', '01022220001'), P('N2', '2026-12-08T13:00:00', '01022220002')]);
    const sa = stats(ra, [cancelAt('H1', '2026-12-08T09:30:00')]);
    check('재신청(직전 회차 전 취소): 직전 대비 +2·오늘 신규 2 (건수로는 +3)', sa.diff === 2 && sa.todayNew === 2 &&
      plain(C.regsAt_(ra, [cancelAt('H1', '2026-12-08T09:30:00')], now)).length - plain(C.regsAt_(ra, [cancelAt('H1', '2026-12-08T09:30:00')], prev)).length === 3, sa);
    // 나: 10시 뒤 취소하고 다시 신청 → +2
    const sb = stats(ra, [cancelAt('H1', '2026-12-08T10:30:00')]);
    check('재신청(직전 회차 뒤 취소): 직전 대비 +2·오늘 신규 2', sb.diff === 2 && sb.todayNew === 2, sb);
    // 다: 그냥 취소(다시 신청 안 함)는 -1, 처음 신청 1명 +1 → 0
    const rc = base.concat([P('C1', '2026-12-05T09:00:00', '01033330000', { status: 'canceled' }), P('N3', '2026-12-08T15:00:00', '01044440000')]);
    const sc = stats(rc, [cancelAt('C1', '2026-12-08T14:00:00')]);
    check('그냥 취소 -1 + 처음 신청 +1 = 0, 오늘 신규 1', sc.diff === 0 && sc.todayNew === 1, sc);
    // 라: 직전 회차 없으면 diff null, 파기로 번호가 빈 건은 각자 처음 신청
    check('직전 회차 없으면 diff null', plain(C.reportPeopleStats_(C.reportPeopleIndex_(ra), ra, [], now, '')).diff === null);
    const rd = [P('E1', '2026-12-08T11:00:00', ''), P('E2', '2026-12-08T12:00:00', '')];
    check('번호 없는 건(파기 뒤)은 각자 처음 신청', stats(rd, []).todayNew === 2);
  }

  // 정기 작업: 처음엔 12/1 부터 소급, 정시 2시간 안이면 정기, 다시 돌려도 중복 없음
  check('처음엔 현황보고 탭 없음', !tab('현황보고'));
  const nowMs = Date.now();
  const slots = plain(C.reportSlots_(C.REPORT_FROM, nowMs));
  const lastSlot = Date.parse(slots[slots.length - 1]);
  const r1 = plain(C.runReportJobs_(lastSlot + 3 * 60000));
  const rt = tab('현황보고');
  check('정기 작업: 지난 회차 모두 만듦', r1.made === slots.length && rt && rt.getLastRow() === slots.length + 1, r1);
  check('현황보고 탭 머리행', deepEq(rt.getRange(1, 1, 1, 10).getValues()[0], plain(C.REPORT_HEADERS)));
  const kinds = rt.getRange(2, 2, slots.length, 1).getValues().map((x) => x[0]);
  check('정기 작업: 마지막 회차는 정기, 그 전은 소급', kinds[kinds.length - 1] === '정기' && kinds.slice(0, -1).every((k) => k === '소급'), kinds);
  check('정기 작업: 마지막 회차 기록(REPORT_DONE)', api.props.get('REPORT_DONE') === slots[slots.length - 1]);
  api.props.set('REPORT_DONE', '');   // 기록이 없어도 탭을 보고 중복을 막는지
  check('정기 작업: 기록이 없어도 같은 회차는 다시 안 만듦', plain(C.runReportJobs_(lastSlot + 4 * 60000)).made === 0 && rt.getLastRow() === slots.length + 1);
  check('정기 작업: 다시 돌려도 새로 안 만듦', plain(C.runReportJobs_(nowMs)).made === (Date.parse(C.REPORT_UNTIL) >= nowMs ? plain(C.reportSlots_(C.REPORT_FROM, nowMs)).length - slots.length : 0));
  check('정기 작업: 기준시각·유효신청 칸은 글자', rt.getRange(2, 1, 1, 5).getValues()[0].every((v) => typeof v === 'string'));
  const allCells = rt.getRange(2, 1, rt.getLastRow() - 1, 10).getValues().flat().join(' ');
  check('현황보고 탭에 이름·번호·이메일 없음', !/010-?\d{4}|@example\.com|홍길동|김전북/.test(allCells.replace(/자동/g, '')));

  // 관리자: 목록 · 수시 · 내려받기
  as(ADMIN);
  const list = A('adminReportList').data;
  check('adminReportList: 최근 순, 첫 회차 diff 없음', list.length === rt.getLastRow() - 1 && list[0].at >= list[list.length - 1].at && list[list.length - 1].diff === null && typeof list[0].label === 'string', list.slice(0, 2));
  const total = A('adminGetSummary').data.total;
  const m = A('adminReportMake').data;
  check('adminReportMake: 지금 기준 수시, 유효 신청 = 현황 합계', m.kind === '수시' && m.total === total && ISO_RE.test(m.at) && /수시$/.test(m.label), m);
  const m2 = A('adminReportMake').data;
  check('adminReportMake: 1분 안에 다시 누르면 같은 것', m2.at === m.at && A('adminReportList').data.filter((x) => x.kind === '수시').length === 1);
  const ssx = C.rfwSpreadsheet_(), rgx = C.readRegs_(ssx), hsx = C.readHistory_(ssx);
  const want = plain(C.reportPeopleStats_(C.reportPeopleIndex_(rgx), rgx, hsx, m.at, list[0].at));
  check('수시 diff = 직전 정기 회차 대비(사람 기준)', m.prevAt === list[0].at && m.diff === want.diff && m.todayNew === want.todayNew, { m, want });
  const d = A('adminReportData', m.at, '수시').data;
  const rowsNow = A('adminList', { status: 'active' }).data.rows;
  check('adminReportData: 명단 = 유효 신청, 이름·소속은 지금 행', d.people.length === total && d.people.every((p) => { const r = rowsNow.find((x) => x.receiptNo === p.receiptNo); return r && r.name === p.name && r.org === p.org && r.affiliation === p.affiliation; }));
  check('adminReportData: 신청일시 순', d.people.every((p, i, a) => !i || a[i - 1].createdAt <= p.createdAt));
  check('adminReportData: 연락처 없음', d.people.every((p) => !('phone' in p) && !('email' in p) && !('phoneMasked' in p)));
  check('adminReportData: 추이 = 정기 회차 + 이번 수시, 직전 = 최근 정기', d.trend.length === list.length + 1 && d.trend[d.trend.length - 1].kind === '수시' && d.prev.at === list[0].at);
  check('adminReportData: stats(사람 기준 오늘 신규·직전 대비), 목록 diff 와 같음', typeof d.stats.todayNew === 'number' && d.stats.diff === m.diff && typeof m.todayNew === 'number', { stats: d.stats, m });
  check('adminReportData: 프로그램·유형 이름표', d.programs.length >= 1 && d.programs.every((p) => p.id && (p.day === 'day1' || p.day === 'day2')) && d.participantTypes.length >= 1);
  check('adminReportData: 내보내기 기록(report)', d.entry.kind === 'report' && d.entry.count === total && /^현황 보고서 · /.test(d.entry.filterText) && A('adminExportLog').data[0].kind === 'report');
  const old = A('adminReportData', list[list.length - 1].at, list[list.length - 1].kind).data;
  check('adminReportData: 첫 회차는 직전 없음, 추이 1줄', old.prev === null && old.trend.length === 1);
  check('adminReportData: 없는 회차 → NOT_FOUND', A('adminReportData', '2026-01-01T10:00:00+09:00', '정기').code === 'NOT_FOUND');
  as('stranger@example.com');
  check('현황 보고: 관리자 아니면 FORBIDDEN', A('adminReportList').code === 'FORBIDDEN' && A('adminReportMake').code === 'FORBIDDEN' && A('adminReportData', m.at, '수시').code === 'FORBIDDEN');
  as(ADMIN);

  // 모의 구현과 모양 비교
  const w = { setTimeout, Promise, location: { search: '' } };
  w.window = w;
  const mc = vm.createContext(w);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web/js/config.js'), 'utf8'), mc);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'admin/js/api.js'), 'utf8'), mc);
  const M = w.AdminAPI;
  const mList = plain(await M.adminReportList());
  sameShape('adminReportList', A('adminReportList').data, mList);
  sameShape('adminReportMake', m, plain(await M.adminReportMake()));
  // 집계의 programs·types 는 id 를 키로 쓰는 자유 형식이라 키 이름은 비교하지 않는다
  const noKeys = (x) => { const y = plain(x); [y.report, y.prev, ...(y.trend || [])].forEach((r) => { if (r && r.summary) { r.summary.programs = {}; r.summary.types = {}; } }); return y; };
  sameShape('adminReportData', noKeys(d), noKeys(await M.adminReportData(mList[0].at, mList[0].kind)));
  const late = plain(C.runReportJobs_(Date.parse(C.REPORT_UNTIL) + 5 * 86400000));
  check('마지막 날(12/23 17:00) 뒤에는 회차를 더 만들지 않음', late.slots === plain(C.reportSlots_(C.REPORT_FROM, Date.parse(C.REPORT_UNTIL))).length &&
    tab('현황보고').getRange(tab('현황보고').getLastRow(), 1).getValues()[0][0] === C.REPORT_UNTIL, late);
}

/* =================== 16c. 문자 · 만족도 조사 =================== */
section('문자(솔라피) · 행사 안내 문자 · 만족도 조사 · 재발송 요청');
{
  const C = api.ctx, S = api.sms;
  as(ADMIN);
  const iso = (ms) => C.kstIso_(ms);
  const H = 3600000;
  const saveSms = (o) => { const c = getCfg(); c.sms = Object.assign({}, c.sms, o); const r = A('adminSaveConfig', c); check('문자 설정 저장', r.ok, r); return r; };

  // 미연동: 작업은 아무것도 하지 않고, 확인 문자는 로그만
  check('미연동이면 문자 작업 안 함', plain(C.runSmsJobs_(Date.now())).ready === false && S.requests.length === 0);
  check('설정 기본값: 확인 문자 켬·안내 12/19 18:00·만족도 17:00·마감 12/26', (() => { const s = getCfg().sms;
    return s.confirm === true && s.noticeAt === '2026-12-19T18:00:00+09:00' && s.surveyAt.day1 === '2026-12-22T17:00:00+09:00' && s.surveyAt.day2 === '2026-12-23T17:00:00+09:00' && s.surveyCloseAt === '2026-12-26T23:59:00+09:00'; })());
  check('공개 config 에 문자 설정 없음', !('sms' in post({ action: 'config' }).data) && !('_smsStatus' in post({ action: 'config' }).data));

  // 연동
  api.props.set('SMS_PROVIDER', 'solapi'); api.props.set('SOLAPI_API_KEY', 'key-123'); api.props.set('SOLAPI_API_SECRET', 'secret-456'); api.props.set('SMS_SENDER', '02-516-2130');
  // 안내·만족도는 아직 시각 전으로
  saveSms({ noticeAt: iso(Date.now() + 48 * H), surveyAt: { day1: iso(Date.now() + 48 * H), day2: iso(Date.now() + 49 * H) }, surveyCloseAt: iso(Date.now() + 96 * H) });

  // 신청 확인 문자
  const n0 = S.sent.length;
  const c1 = post({ action: 'submit', ...person({ day: 'day1', programs: ['d1-1'], email: 'smsc1@example.com' }) });
  const m1 = S.sent[S.sent.length - 1];
  check('신청 직후 확인 문자(솔라피): 접수번호·수정 링크, 장문, 발신번호 숫자만', c1.ok && S.sent.length === n0 + 1 && m1.text.includes(c1.data.receiptNo) &&
    m1.text.includes('https://rfw.example/?t=' + c1.data.token) && m1.type === 'LMS' && m1.from === '025162130', m1);
  const log1 = tab('문자발송').getRange(tab('문자발송').getLastRow(), 1, 1, 5).getValues()[0];
  check('문자발송 탭: 종류·접수번호·OK·형식, 번호 없음', log1[1] === 'confirm' && log1[2] === c1.data.receiptNo && log1[3] === 'OK' && log1[4] === 'LMS' && !/010/.test(log1.join(' ')), log1);
  saveSms({ confirm: false });
  const n1 = S.sent.length;
  check('확인 문자 끄면 안 보냄', post({ action: 'submit', ...person({ day: 'day2', programs: ['d2-1'], email: 'smsc2@example.com' }) }).ok && S.sent.length === n1);
  saveSms({ confirm: true });
  S.down = true;
  check('솔라피 장애여도 신청은 성공', post({ action: 'submit', ...person({ day: 'day1', programs: ['d1-1'], email: 'smsc3@example.com' }) }).ok);
  S.down = false;

  // 행사 안내 문자
  check('예약 시각 전에는 안내 안 보냄', (() => { const k = S.sent.length; C.runSmsJobs_(Date.now()); return S.sent.length === k; })());
  saveSms({ noticeAt: iso(Date.now() - 60000) });
  const active = A('adminList', { status: 'active' }).data.rows.filter((r) => r.day);
  const badPhone = post({ action: 'lookup', token: c1.data.token }).data.phone;
  S.failTo = (to) => to === badPhone.replace(/\D/g, '');
  const k1 = S.sent.length;
  const j1 = plain(C.runSmsJobs_(Date.now()));
  check('행사 안내 문자: 참석일 있는 유효 신청 전원(실패 1건 포함)', j1.notice.sent + j1.notice.failed === active.length && j1.notice.failed === 1 && S.sent.length - k1 === active.length - 1, j1.notice);
  const nm = S.sent[S.sent.length - 1];
  check('안내 문자: 장문, 일시·장소·참석일·수정 링크', nm.type === 'LMS' && /행사가 곧 열립니다/.test(nm.text) && /진수당/.test(nm.text) && /\?t=/.test(nm.text), nm.text);
  check('안내 문자: 다시 돌려도 중복 없음(번호 실패 건도 다시 안 보냄)', (() => { const k = S.sent.length; const r = plain(C.runSmsJobs_(Date.now())); return S.sent.length === k && r.notice.sent === 0 && r.notice.failed === 0; })());
  S.failTo = null;

  // 만족도 조사 첫 발송 (1일차)
  saveSms({ surveyAt: { day1: iso(Date.now() - 60000), day2: iso(Date.now() + 49 * H) } });
  const day1People = active.filter((r) => r.day === 'day1' || r.day === 'both');
  const k2 = S.sent.length;
  const j2 = plain(C.runSmsJobs_(Date.now()));
  const targets = plain(C.readSurveyTargets_(C.rfwSpreadsheet_()));
  check('1일차 대상 = 22일·양일 유효 신청, 2일차는 아직', j2.survey.day1.made === day1People.length && targets.every((t) => t.day === 'day1') && !j2.survey.day2, j2.survey);
  const sv = S.sent.slice(k2);
  check('만족도 문자: 단문(90바이트 이하), 개인 링크', sv.length === day1People.length && sv.every((m) => m.type === 'SMS' && /https:\/\/rfw\.example\/s\/[A-Za-z0-9]{6}$/.test(m.text)), sv[0]);
  check('만족도 링크 코드는 모두 다름', new Set(targets.map((t) => t.code)).size === targets.length && targets.every((t) => C.ISO_RE ? true : t.sentAt));
  check('만족도: 다시 돌려도 대상·문자 중복 없음', (() => { const k = S.sent.length; const r = plain(C.runSmsJobs_(Date.now())); return S.sent.length === k && r.survey.day1.made === 0; })());
  check('영문 신청자 만족도 문자는 영어', plain(C.surveySmsText_('ABCDEF', 'en')).startsWith('[JBNU Research Fair Week]') && C.smsType_(C.surveySmsText_('ABCDEF', 'en')) === 'SMS' && C.smsType_(C.surveySmsText_('ABCDEF', 'ko')) === 'SMS');

  // 설문 화면 API
  const t1 = targets[0], t2 = targets[1];
  const g = post({ action: 'survey', c: t1.code });
  check('survey: 1일차 문항·프로그램 2개·척도', g.ok && g.data.day === 'day1' && g.data.programs.length === 2 && g.data.questions.q1 && g.data.scale.sat.length === 5 && g.data.done === false && g.data.closed === false, g);
  check('survey: 없는 코드 → INVALID_TOKEN', post({ action: 'survey', c: 'ZZZZZZ' }).code === 'INVALID_TOKEN' && post({ action: 'survey', c: '<x>' }).code === 'INVALID_TOKEN');
  const bad = post({ action: 'surveySubmit', c: t1.code, a: { q1: 6, q2: { 'd1-1': 5 }, q3: 0, q4: 'x'.repeat(501) } });
  check('surveySubmit: 검증(척도·프로그램 빠짐·의견 500자)', bad.code === 'VALIDATION' && deepEq(bad.fields, { q1: true, q2: true, q3: true, q4: true }), bad);
  check('surveySubmit: 모르는 프로그램 → q2', post({ action: 'surveySubmit', c: t1.code, a: { q1: 5, q2: { 'd1-1': 5, 'd1-2': 0, nope: 3 }, q3: 4 } }).fields.q2 === true);
  const okA = post({ action: 'surveySubmit', c: t1.code, a: { q1: 5, q2: { 'd1-1': 4, 'd1-2': 0 }, q3: 5, q4: ' 좋았어요 ' } });
  check('surveySubmit: 저장', okA.ok && okA.data.done === true, okA);
  check('surveySubmit: 같은 링크 두 번 → DONE', post({ action: 'surveySubmit', c: t1.code, a: { q1: 3, q2: { 'd1-1': 3, 'd1-2': 3 }, q3: 3 } }).code === 'DONE');
  check('survey: 응답 뒤 done=true', post({ action: 'survey', c: t1.code }).data.done === true);
  const ansRow = tab('만족도응답').getRange(2, 1, 1, 6).getValues()[0];
  check('만족도응답 탭: 날짜·언어·답만, 코드·접수번호·시각 없음', ansRow[0] === 'day1' && ansRow[2] === '5' && JSON.parse(ansRow[3])['d1-2'] === 0 && ansRow[5] === '좋았어요' &&
    !ansRow.join(' ').includes(t1.code) && !ansRow.join(' ').includes(t1.receiptNo) && !/\d{4}-\d\d-\d\dT/.test(ansRow.join(' ')), ansRow);
  check('만족도대상 탭: 응답 Y', plain(C.readSurveyTargets_(C.rfwSpreadsheet_())).find((t) => t.code === t1.code).done === true);

  // 관리자 현황
  const st = A('adminSurveyStatus').data;
  const d1 = st.days[0];
  check('adminSurveyStatus: 1일차 대상·발송·응답·미응답자', d1.day === 'day1' && d1.made === day1People.length && d1.sent === day1People.length && d1.responded === 1 &&
    d1.nonResponders.length === day1People.length - 1 && !d1.nonResponders.some((x) => x.receiptNo === t1.receiptNo) && d1.nonResponders.every((x) => !('phone' in x)), d1);
  check('adminSurveyStatus: 방금 보냈으면 재발송 불가(3시간 또는 시간대)', d1.resend.ok === false && /3시간|08:00/.test(d1.resend.reason), d1.resend);
  check('adminSurveyStatus: 문자 현황(확인·안내)·연동 상태', st.sms.confirm.on === true && st.sms.confirm.sent >= 1 && st.sms.notice.sent === active.length - 1 && st.sms.notice.failed === 1 &&
    st.sms.status && st.sms.status.ready === true && typeof st.sms.status.balance === 'number', st.sms);
  check('2일차: 발송 전 예상 대상 수', st.days[1].made === 0 && st.days[1].targets === active.filter((r) => r.day === 'day2' || r.day === 'both').length && st.days[1].resend.ok === false);

  // 재발송 조건 (시각을 정해 확인)
  const kst = (s) => Date.parse(s + '+09:00');
  const sCfg = { surveyAt: { day1: '2026-12-22T17:00:00+09:00' }, surveyCloseAt: '2026-12-26T23:59:00+09:00' };
  const chk = (now, last, pend) => plain(C.surveyResendCheck_(sCfg, 'day1', kst(now), last, pend));
  check('재발송 조건: 3시간 안 → 불가', chk('2026-12-22T19:00:00', '2026-12-22T17:00:00+09:00', false).ok === false);
  check('재발송 조건: 3시간 뒤 낮 → 가능', chk('2026-12-22T20:30:00', '2026-12-22T17:00:00+09:00', false).ok === true);
  check('재발송 조건: 21시 넘으면 불가, 08시부터 가능', chk('2026-12-22T21:10:00', '2026-12-22T17:00:00+09:00', false).ok === false && chk('2026-12-23T08:00:00', '2026-12-22T17:00:00+09:00', false).ok === true);
  check('재발송 조건: 대기 요청 있거나 마감 뒤·첫 발송 전 → 불가', chk('2026-12-23T10:00:00', '2026-12-22T17:00:00+09:00', true).ok === false &&
    chk('2026-12-27T10:00:00', '2026-12-22T17:00:00+09:00', false).ok === false && chk('2026-12-22T10:00:00', '', false).ok === false);

  // 재발송: 첫 발송 시각을 4시간 전으로 돌려 놓고 요청 → api 작업이 미응답자에게만
  plain(C.readSurveyTargets_(C.rfwSpreadsheet_())).forEach((t) => C.setSurveyTargetCell_(C.rfwSpreadsheet_(), t._row, 5, iso(Date.now() - 4 * H)));
  const hourNow = new Date(Date.now() + 9 * H).getUTCHours();
  const rq = A('adminSurveyResend', 'day1');
  if (hourNow >= 8 && hourNow < 21) {
    check('adminSurveyResend: 요청 대기, 예상 비용', rq.ok && rq.data.count === day1People.length - 1 && rq.data.estCost === rq.data.count * 18, rq);
    check('adminSurveyResend: 대기 중 다시 요청 → VALIDATION', A('adminSurveyResend', 'day1').code === 'VALIDATION');
    const k3 = S.sent.length;
    const j3 = plain(C.runSmsJobs_(Date.now()));
    const rs = S.sent.slice(k3);
    check('재발송: 미응답자에게만, 같은 개인 링크', j3.resend.length === 1 && rs.length === day1People.length - 1 && !rs.some((m) => m.text.endsWith('/s/' + t1.code)) &&
      rs.some((m) => m.text.endsWith('/s/' + t2.code)), j3.resend);
    const req = plain(C.readSmsRequests_(C.rfwSpreadsheet_()))[0];
    check('문자요청 탭: 완료·건수', /^완료/.test(req.status) && req.count === day1People.length - 1, req);
    check('재발송 뒤 관리자 현황: 요청 기록', A('adminSurveyStatus').data.days[0].requests[0].status.startsWith('완료'));
  } else {
    check('adminSurveyResend: 밤 시간에는 거절', rq.code === 'VALIDATION' && /08:00/.test(rq.message), rq);
  }
  check('adminSurveyResend: 잘못된 날짜 → VALIDATION', A('adminSurveyResend', 'day9').code === 'VALIDATION');

  // 결과 자료
  const res = A('adminSurveyResults', 'day1').data;
  check('adminSurveyResults: 익명 응답·문항·프로그램 이름, 내보내기 기록', res.answers.length === 1 && res.answers[0].q1 === 5 && !('code' in res.answers[0]) && !('receiptNo' in res.answers[0]) &&
    res.programs.length === 2 && res.questions.q2 && res.entry.kind === 'survey' && A('adminExportLog').data[0].kind === 'survey', res);

  // 마감 뒤
  saveSms({ surveyCloseAt: iso(Date.now() - 60000), surveyAt: { day1: iso(Date.now() - 2 * H), day2: iso(Date.now() - 1.5 * H) } });
  check('마감 뒤 survey: closed=true, 제출 → CLOSED', post({ action: 'survey', c: t2.code }).data.closed === true &&
    post({ action: 'surveySubmit', c: t2.code, a: { q1: 4, q2: { 'd1-1': 4, 'd1-2': 4 }, q3: 4 } }).code === 'CLOSED');
  check('마감 뒤에는 만족도 첫 발송도 안 함', (() => { const k = S.sent.length; const r = plain(C.runSmsJobs_(Date.now())); return S.sent.length === k && !r.survey.day2; })());
  const badSave = (() => { const c = getCfg(); c.sms.surveyCloseAt = c.sms.surveyAt.day1; return A('adminSaveConfig', c); })();
  check('설정 검증: 응답 마감은 발송 시각보다 뒤', badSave.code === 'VALIDATION' && badSave.fields.surveyCloseAt === true, badSave);
  const badTime = (() => { const c = getCfg(); c.sms.noticeAt = '아무때나'; return A('adminSaveConfig', c); })();
  check('설정 검증: 안내 문자 시각 형식', badTime.code === 'VALIDATION' && badTime.fields.smsNoticeAt === true);
  check('설정 변경 기록 문장', A('adminConfigLog').data.some((l) => (l.changes || []).some((c) => /^만족도 조사 응답 마감: /.test(c))) &&
    A('adminConfigLog').data.some((l) => (l.changes || []).some((c) => /^신청 확인 문자: 켜짐 → 꺼짐/.test(c))));

  // 솔라피 장애: 안내 문자는 기록하지 않고 다음에 다시
  saveSms({ noticeAt: iso(Date.now() - 60000), surveyCloseAt: iso(Date.now() + 96 * H), surveyAt: { day1: iso(Date.now() + 48 * H), day2: iso(Date.now() + 49 * H) } });
  const late = post({ action: 'submit', ...person({ day: 'day2', programs: ['d2-1'], email: 'late@example.com' }) }).data;
  S.down = true;
  const j4 = plain(C.runSmsJobs_(Date.now()));
  check('솔라피 장애: 안내 문자 실패로 세고 기록 안 함', j4.notice.failed >= 1 && !plain(C.readSmsLog_(C.rfwSpreadsheet_())).some((l) => l.kind === 'notice' && l.receiptNo === late.receiptNo));
  S.down = false;
  check('장애가 풀리면 다음 실행 때 보냄', plain(C.runSmsJobs_(Date.now())).notice.sent >= 1 &&
    plain(C.readSmsLog_(C.rfwSpreadsheet_())).some((l) => l.kind === 'notice' && l.receiptNo === late.receiptNo && l.result === 'OK'));
  // 모의 구현과 모양 비교
  {
    const w = { setTimeout, Promise, location: { search: '' } };
    w.window = w;
    vm.createContext(w);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'web/js/config.js'), 'utf8'), w);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'admin/js/api.js'), 'utf8'), w);
    const M = w.AdminAPI;
    const strip = (x) => { const y = plain(x); (y.days || []).forEach((d) => { d.nonResponders = d.nonResponders.slice(0, 1); d.requests = d.requests.slice(0, 1); }); return y; };
    const mSt = plain(await M.adminSurveyStatus());
    const sSt = A('adminSurveyStatus').data;
    // 요청 기록 모양은 서버 쪽에 기록이 있을 때만 비교된다 — 모의에도 하나 만든다
    if (sSt.days[0].requests.length && !mSt.days[0].requests.length) mSt.days[0].requests = [{ at: '', by: '', status: '', doneAt: '', count: 0 }];
    sameShape('adminSurveyStatus', strip(sSt), strip(mSt));
    const mRes = plain(await M.adminSurveyResults('day1'));
    sameShape('adminSurveyResults', A('adminSurveyResults', 'day1').data, mRes);
  }
  // 다음 섹션을 위해 미연동으로 되돌림
  ['SMS_PROVIDER', 'SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SMS_SENDER'].forEach((k) => api.props.delete(k));
}

/* =================== 17. 개인정보 파기 =================== */
section('purgePersonalData');
{
  as(ADMIN);
  let msg = ''; try { admin.ctx.purgePersonalData(); } catch (e) { msg = e.message; }
  check('PURGE_CONFIRM 없으면 거부', /PURGE_CONFIRM/.test(msg), msg);
  const before = A('adminGetSummary').data;
  admin.props.set('PURGE_CONFIRM', 'YES');
  const res = admin.ctx.purgePersonalData();
  check('파기 실행', res.rows === before.createdTotal, res);
  check('PURGE_CONFIRM 자동 삭제', !admin.props.has('PURGE_CONFIRM'));
  const after = A('adminGetSummary').data;
  check('파기 후 통계 유지', after.total === before.total && after.createdTotal === before.createdTotal && deepEq(after.perDate, before.perDate) &&
    deepEq(after.byAff, before.byAff) && deepEq(after.byType, before.byType) && deepEq(after.byDay, before.byDay));
  const rows = A('adminList', { status: 'all' }).data.rows;
  check('파기 후 이름·세부 소속·번호·이메일 비어 있음', rows.every((r) => r.name === '' && r.org === '' && r.phoneMasked === '' && r.email === ''));
  check('파기 후 소속·참여자 유형·세부 프로그램·참석일·메일 칸은 남음', rows.some((r) => r.affiliation && r.participantType && r.programs.length && r.day && ISO_RE.test(r.mailConfirm) && ISO_RE.test(r.mailReminder)));
  check('파기 후 토큰 무효', post({ action: 'lookup', token: s4.data.token }).code === 'INVALID_TOKEN');
  const h = A('adminHistory', regs.a.receiptNo).data;
  check('파기 후 이력에서 이름·소속·번호 지움', h.every((x) => !('phone' in x.before) && !('org' in x.after)), h);
  const allHist = tab('변경이력').getRange(2, 1, tab('변경이력').getLastRow() - 1, 6).getValues();
  check('파기 후 이력에서 이메일 지움', allHist.every((row) => !/"email"/.test(row[4]) && !/"email"/.test(row[5])));
  check('파기 기록', A('adminAccessLog').data.length >= 1 && tab('관리자로그').getRange(tab('관리자로그').getLastRow(), 3).getValues()[0][0] === '파기');
  check('파기 뒤 mailJobs 는 이메일 없는 행에 보내지 않음', (() => { const n = api.mail.sent.length; api.ctx.runMailJobs_(Date.now() + 15 * 60000); return api.mail.sent.length === n; })());
}

/* =================== 결과 =================== */
console.log(`\n${failed ? 'FAILED' : 'PASSED'}: ${passed} passed, ${failed} failed`);
if (failed) { console.log(failures.map((f) => ' - ' + f).join('\n')); process.exit(1); }
if (VERBOSE) { console.log('\n[api logs]\n' + api.logs.join('\n')); console.log('\n[admin logs]\n' + admin.logs.join('\n')); }
