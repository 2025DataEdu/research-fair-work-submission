/* 참가자 API — docs/api.md 계약.
   API 주소(window.RFW_API_BASE, js/config.js)가 비어 있으면 모의 구현(메모리 + localStorage)을 쓰고,
   채워져 있으면 같은 함수 시그니처로 실제 Worker 를 호출한다.
   모든 함수는 { ok: true, data } 또는 { ok: false, code, fields? } 로 resolve 하고 reject 하지 않는다.
   (실제 호출의 시간 초과·네트워크 오류·이상한 응답은 { ok: false, code: "SERVER" }) */

(function () {
  "use strict";

  var API_BASE = String(window.RFW_API_BASE || "").trim();
  var TIMEOUT_MS = 15000;
  var PHONE_RE = /^01[016789]\d{7,8}$/;
  var DAY_VALUES = ["", "day1", "day2", "both"];   // '' = 참석일 미정 (선택 항목)
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  /* ── 실제 호출 ── */
  function serverError() { return { ok: false, code: "SERVER" }; }

  function call(action, payload) {
    var body = Object.assign({}, payload || {}, { action: action });
    return new Promise(function (resolve) {
      var done = false;
      var ctrl = typeof AbortController === "function" ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (ctrl) ctrl.abort();
        finish(serverError());
      }, TIMEOUT_MS);
      function finish(v) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(v);
      }
      try {
        fetch(API_BASE, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" }, // CORS 사전요청 회피
          body: JSON.stringify(body),
          cache: "no-store",
          signal: ctrl ? ctrl.signal : undefined
        }).then(function (res) { return res.json(); })
          .then(function (r) { finish(r && typeof r === "object" && typeof r.ok === "boolean" ? r : serverError()); })
          .catch(function () { finish(serverError()); });
      } catch (e) { finish(serverError()); }
    });
  }

  // 서버 설정을 js/config.js 기본값 위에 덮는다 — 서버가 빠뜨린 항목이 있어도 화면은 그려진다.
  function mergeConfig(base, over) {
    if (!isPlainObject(over)) return base;
    var out = Object.assign({}, base);
    Object.keys(over).forEach(function (k) {
      var v = over[k];
      if (v == null && base[k] != null && typeof base[k] === "object") return;
      out[k] = isPlainObject(v) && isPlainObject(base[k]) ? mergeConfig(base[k], v) : v;
    });
    return out;
  }
  function isPlainObject(v) { return !!v && typeof v === "object" && !Array.isArray(v); }

  // 유입 경로(?src=) — app.js 와 같은 규칙. 방문 집계는 탭 세션의 첫 config 요청에서만 센다:
  // 새로고침·재조회(DAY_FULL·취소 뒤)는 src 없이 보내 Worker 캐시에서 응답받는다.
  var VISIT_KEY = "rfw-visit";
  var visitSent = false;
  function visitSrc() {
    if (visitSent) return null;
    visitSent = true;
    try {
      if (sessionStorage.getItem(VISIT_KEY)) return null;
      sessionStorage.setItem(VISIT_KEY, "1");
    } catch (e) { /* 저장 불가 — 이 페이지 로드에서 한 번만 센다 */ }
    var s = new URLSearchParams(location.search).get("src") || "";
    return s.replace(/[^a-z0-9_-]/gi, "").slice(0, 32) || "direct";
  }

  /* ── 모의 구현 ── */
  var params = new URLSearchParams(location.search);
  var MOCK = params.get("mock"); // closed | full | reset
  // v2: 피드백 3 (소속·참여자 유형 분리) — 옛 모의 데이터(v1, affType)는 버리고 새로 시작한다
  var STORE_KEY = "rfw-mock-v2";
  // 예시 신청 건 — ?t=demo-token (양일·프로그램 선택), ?t=demo-token-2 (참석일 미정·프로그램 없음)
  var SEEDS = [{
    receiptNo: "RF26-1118-0041",
    createdAt: "2026-11-18T10:12:00+09:00",
    updatedAt: "2026-11-18T10:12:00+09:00",
    status: "active",
    name: "김전북",
    affiliation: "jbnu",
    participantType: "grad",
    projects: ["bk21"],
    org: "기계공학과",
    phone: "01011112222",
    email: "kim.jeonbuk@example.com",
    day: "both",
    programs: ["d1-1", "d1-2", "d2-1", "d2-2"],
    consentAt: "2026-11-18T10:12:00+09:00",
    lang: "ko",
    src: "sms",
    token: "demo-token"
  }, {
    receiptNo: "RF26-1120-0042",
    createdAt: "2026-11-20T15:40:00+09:00",
    updatedAt: "2026-11-20T15:40:00+09:00",
    status: "active",
    name: "이연구",
    affiliation: "external",
    participantType: "researcher",
    org: "전북테크노파크 연구기획팀",
    phone: "01033334444",
    email: "lee.research@example.com",
    day: "",
    programs: [],
    consentAt: "2026-11-20T15:40:00+09:00",
    lang: "ko",
    src: "web",
    token: "demo-token-2"
  }];

  function storageGet() {
    try {
      if (MOCK === "reset") localStorage.removeItem(STORE_KEY);
      var raw = localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function storageSet(db) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); } catch (e) { /* 저장 불가 — 메모리로만 유지 */ }
  }

  // 모의 데이터는 모의 모드에서만 준비한다(실제 모드에서 localStorage 를 건드리지 않게).
  var db = { seq: 42, regs: [] };
  if (!API_BASE) {
    try { localStorage.removeItem("rfw-mock-v1"); } catch (e) { /* noop */ }
    db = storageGet();
    if (!db || !Array.isArray(db.regs)) db = { seq: 42, regs: [] };
    SEEDS.slice().reverse().forEach(function (seed) {
      if (!db.regs.some(function (r) { return r.token === seed.token; })) db.regs.unshift(clone(seed));
    });
    storageSet(db);
  }

  function wait(value, ms) {
    return new Promise(function (resolve) { setTimeout(function () { resolve(value); }, ms == null ? 400 : ms); });
  }
  function ok(data) { return wait({ ok: true, data: data }); }
  function fail(code, extra) { return wait(Object.assign({ ok: false, code: code }, extra || {})); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function nowIso() { return new Date().toISOString(); }
  function digits(s) { return String(s || "").replace(/\D/g, ""); }

  function randomToken() {
    var chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    var out = "";
    var buf = new Uint8Array(40);
    try { crypto.getRandomValues(buf); } catch (e) { for (var i = 0; i < 40; i++) buf[i] = Math.floor(Math.random() * 256); }
    for (var j = 0; j < buf.length; j++) out += chars[buf[j] % chars.length];
    return out;
  }

  function active() { return db.regs.filter(function (r) { return r.status === "active"; }); }

  function buildConfig() {
    var cfg = clone(window.RFW_CONFIG || {});
    if (MOCK === "closed") cfg.open = false;

    // 집계: 22일 = day1 + both, 23일 = day2 + both (참석일 미정 '' 은 어느 날에도 안 센다)
    var list = active();
    var c1 = list.filter(function (r) { return r.day === "day1" || r.day === "both"; }).length;
    var c2 = list.filter(function (r) { return r.day === "day2" || r.day === "both"; }).length;
    var byVal = {};
    (cfg.days || []).forEach(function (d) { byVal[d.value] = d; });
    function rem(d, count) { return d && d.capacity != null ? d.capacity - count : null; }
    var r1 = rem(byVal.day1, c1), r2 = rem(byVal.day2, c2);
    if (byVal.day1) byVal.day1.remaining = r1;
    if (byVal.day2) byVal.day2.remaining = r2;
    if (byVal.both) {
      var parts = [r1, r2].filter(function (v) { return v != null; });
      byVal.both.remaining = parts.length ? Math.min.apply(null, parts) : null;
    }

    if (MOCK === "full") {
      if (byVal.day1) { byVal.day1.capacity = 200; byVal.day1.remaining = 0; }
      if (byVal.day2) { byVal.day2.capacity = 200; byVal.day2.remaining = 38; }
      if (byVal.both) { byVal.both.remaining = 0; }
    }
    return cfg;
  }

  function isClosed(cfg) {
    if (!cfg.open) return true;
    var t = Date.parse(cfg.closeAt);
    return !isNaN(t) && Date.now() > t;
  }

  function dayFull(cfg, day) {
    if (!day) return false;   // 참석일 미정은 정원에 걸리지 않는다
    var d = (cfg.days || []).filter(function (x) { return x.value === day; })[0];
    return !!(d && d.remaining != null && d.remaining <= 0);
  }

  /* ── 소속·참여자 유형·세부 프로그램 (피드백 3, docs/api.md · 서버 검증과 같은 규칙) ── */
  function normEmail(v) { return String(v == null ? "" : v).trim().toLowerCase(); }
  // 고른 참석일에 속한 날 — day1 → [day1], day2 → [day2], both → 둘 다
  function dayKeys(day) { return day === "both" ? ["day1", "day2"] : (day === "day1" || day === "day2" ? [day] : []); }
  function programIds(cfg, k) {
    var items = (((cfg.program || {})[k] || {}).items) || [];
    return items.map(function (it, i) { return it.id || (k === "day1" ? "d1-" : "d2-") + (i + 1); });
  }
  // 중복 제거 + 설정 순서(day1 먼저, items 순)
  function sortPrograms(cfg, list) {
    var order = programIds(cfg, "day1").concat(programIds(cfg, "day2"));
    var seen = {};
    return (Array.isArray(list) ? list : []).map(String).filter(function (id) {
      if (seen[id]) return false;
      seen[id] = true;
      return true;
    }).sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
  }

  function validate(p, needConsent, cfg) {
    var f = {};
    var name = String(p.name || "").trim();
    var org = String(p.org || "").trim();
    var email = normEmail(p.email);
    var ids = function (key) { return (cfg[key] || []).map(function (a) { return a && a.id; }); };
    if (!name || name.length > 40) f.name = true;
    if (typeof p.affiliation !== "string" || ids("affiliations").indexOf(p.affiliation) < 0) f.affiliation = true;
    if (typeof p.participantType !== "string" || ids("participantTypes").indexOf(p.participantType) < 0) f.participantType = true;
    // 소속 사업단 — bk21·glamp(함께 가능) 또는 none 단독, 필수 (서버 cleanProjects_ 와 같음)
    var pj = p.projects;
    if (!Array.isArray(pj) || !pj.length || pj.some(function (x) { return ["bk21", "glamp", "none"].indexOf(x) < 0; }) || (pj.indexOf("none") >= 0 && pj.length > 1)) f.projects = true;
    if (!org || org.length > 60) f.org = true;
    if (!PHONE_RE.test(digits(p.phone))) f.phone = true;
    if (!email || email.length > 100 || !EMAIL_RE.test(email)) f.email = true;
    // 참석일은 선택 — '' (미정) 허용, 그 밖의 값만 오류
    var day = p.day == null ? "" : p.day;
    if (DAY_VALUES.indexOf(day) < 0) f.day = true;
    // 프로그램도 선택 — 고른 날의 id 만 허용(참석일 미정이면 빈 배열만). 날마다 최소 1개 규칙은 없앴다
    var progs = p.programs == null ? [] : (Array.isArray(p.programs) ? p.programs.map(String) : null);
    if (!progs) f.programs = true;
    else if (!f.day) {
      var allowed = [];
      dayKeys(day).forEach(function (k) { allowed = allowed.concat(programIds(cfg, k)); });
      if (progs.some(function (id) { return allowed.indexOf(id) < 0; })) f.programs = true;
    }
    if (needConsent && p.consent !== true) f.consent = true;
    return Object.keys(f).length ? f : null;
  }

  function receiptNo() {
    db.seq += 1;
    var d = new Date();
    var mmdd = String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
    return "RF26-" + mmdd + "-" + String(db.seq).padStart(4, "0");
  }

  var mock = {
    getConfig: function () { return ok(buildConfig()); },

    submit: function (p) {
      p = p || {};
      var cfg = buildConfig();
      if (p.hp) { // 봇: 조용히 버림 (성공과 같은 모양)
        return ok({ receiptNo: "RF26-0000-0000", name: p.name, affiliation: p.affiliation || "", participantType: p.participantType || "",
          org: p.org, email: normEmail(p.email), day: p.day || "", programs: Array.isArray(p.programs) ? p.programs : [], token: "" });
      }
      if (isClosed(cfg)) return fail("CLOSED");
      var fields = validate(p, true, cfg);
      if (fields) return fail("VALIDATION", { fields: fields });
      var phone = digits(p.phone);
      if (active().some(function (r) { return r.phone === phone; })) return fail("DUPLICATE");
      if (dayFull(cfg, p.day)) return fail("DAY_FULL");
      var now = nowIso();
      var reg = {
        receiptNo: receiptNo(), createdAt: now, updatedAt: now, status: "active",
        name: String(p.name).trim(), affiliation: p.affiliation, participantType: p.participantType, projects: p.projects.slice(), org: String(p.org).trim(),
        phone: phone, email: normEmail(p.email), day: p.day || "", programs: sortPrograms(cfg, p.programs),
        consentAt: now, lang: p.lang || "ko", src: p.src || "direct", token: randomToken()
      };
      db.regs.push(reg);
      storageSet(db);
      return ok({ receiptNo: reg.receiptNo, name: reg.name, affiliation: reg.affiliation, participantType: reg.participantType, projects: reg.projects.slice(),
        org: reg.org, email: reg.email, day: reg.day, programs: reg.programs.slice(), token: reg.token });
    },

    lookup: function (token) {
      var r = db.regs.filter(function (x) { return token && x.token === token; })[0];
      if (!r) return fail("INVALID_TOKEN");
      return ok({ receiptNo: r.receiptNo, name: r.name, affiliation: r.affiliation || "", participantType: r.participantType || "", projects: (r.projects || []).slice(),
        org: r.org, phone: r.phone, email: r.email || "", day: r.day || "", programs: (r.programs || []).slice(), status: r.status });
    },

    update: function (token, p) {
      p = p || {};
      var r = db.regs.filter(function (x) { return token && x.token === token; })[0];
      if (!r || r.status !== "active") return fail("INVALID_TOKEN");
      var cfg = buildConfig();
      var fields = validate(p, false, cfg);
      if (fields) return fail("VALIDATION", { fields: fields });
      var phone = digits(p.phone);
      if (active().some(function (x) { return x !== r && x.phone === phone; })) return fail("DUPLICATE");
      var day = p.day || "";
      if (day !== (r.day || "") && dayFull(cfg, day)) return fail("DAY_FULL");
      r.name = String(p.name).trim(); r.org = String(p.org).trim(); r.phone = phone; r.day = day;
      r.affiliation = p.affiliation; r.participantType = p.participantType; r.projects = p.projects.slice(); r.email = normEmail(p.email);
      r.programs = day ? sortPrograms(cfg, p.programs) : [];   // 참석일 미정이면 프로그램도 비운다
      r.updatedAt = nowIso();
      storageSet(db);
      return ok({ receiptNo: r.receiptNo, name: r.name, affiliation: r.affiliation, participantType: r.participantType, projects: (r.projects || []).slice(),
        org: r.org, email: r.email, day: r.day, programs: r.programs.slice() });
    },

    cancel: function (token) {
      var r = db.regs.filter(function (x) { return token && x.token === token; })[0];
      if (!r || r.status !== "active") return fail("INVALID_TOKEN");
      r.status = "canceled";
      r.updatedAt = nowIso();
      storageSet(db);
      return ok({ receiptNo: r.receiptNo, status: "canceled" });
    },

    // 번호 존재 여부를 노출하지 않도록 항상 성공으로 응답한다.
    resendLink: function () { return ok({ sent: true }); }
  };

  var real = {
    getConfig: function () {
      var src = visitSrc();
      return call("config", src ? { src: src } : {}).then(function (res) {
        if (!res.ok) return res; // app.js 가 js/config.js 기본값을 그대로 쓴다
        return { ok: true, data: mergeConfig(JSON.parse(JSON.stringify(window.RFW_CONFIG || {})), res.data) };
      });
    },
    submit: function (p) { return call("submit", p); },
    lookup: function (token) { return call("lookup", { token: token }); },
    update: function (token, p) { return call("update", Object.assign({ token: token }, p)); },
    cancel: function (token) { return call("cancel", { token: token }); },
    resendLink: function (phone) { return call("resend", { phone: phone }); }
  };

  window.RFW_API = API_BASE ? real : mock;
})();
