/* 삼성 인터넷 다크 모드 보정 (2026-12-11, 팀장 승인) — sbr-paint.css 설명 참고.
   삼성 인터넷(html.sbr)일 때만 캔버스로 다시 그린다: 신청하기 버튼 바탕, 상단 로고(흰 바탕 지운 그림),
   하단(산 능선 + 흰 바탕 + 주최·협력 로고와 글자 + 진수당 그림 + 빨강), 푸터 빨강. */
(function () {
  'use strict';
  var root = document.documentElement;
  if (!root.classList.contains('sbr')) return;
  var DPR = Math.min(window.devicePixelRatio || 1, 3);
  var RED = '#C62931', RED_END = '#E8476A', LABEL = '#4A5057';
  var hosts = [];

  function paintBehind(el, draw) {
    var c = el.querySelector(':scope > canvas.sbr-paint');
    if (c) return;
    el.classList.add('sbr-host');
    c = document.createElement('canvas');
    c.className = 'sbr-paint'; c.setAttribute('aria-hidden', 'true');
    el.insertBefore(c, el.firstChild);
    function paint() {
      var w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      c.width = Math.round(w * DPR); c.height = Math.round(h * DPR);
      var x = c.getContext('2d'); x.setTransform(DPR, 0, 0, DPR, 0, 0); x.clearRect(0, 0, w, h); draw(x, w, h, el);
    }
    paint(); hosts.push(paint);
    if (window.ResizeObserver) new ResizeObserver(paint).observe(el);
  }
  function repaintAll() { hosts.forEach(function (p) { p(); }); }
  window.addEventListener('resize', repaintAll);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(repaintAll);

  function load(src, cb) { var im = new Image(); im.onload = function () { cb(im); }; im.src = src; return im; }

  // 그리기
  function gradient(x, w, h) { var g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, RED); g.addColorStop(1, RED_END); x.fillStyle = g; x.fillRect(0, 0, w, h); }
  function solid(x, w, h) { x.fillStyle = RED; x.fillRect(0, 0, w, h); }
  function orgsBack(x, w, h) {   // 투명(삼성의 어두운 바탕) → 분홍 → 흰 바탕, 위쪽 상단과 같은 그라데이션
    var F = 150, g = x.createLinearGradient(0, 0, 0, F);
    [[0, 'rgba(247,216,220,0)'], [.2, 'rgba(247,216,220,.3)'], [.42, 'rgba(247,216,220,.85)'], [.58, '#F7D8DC'], [.8, '#FBEAEA'], [1, '#FFFFFF']].forEach(function (p) { g.addColorStop(p[0], p[1]); });
    x.fillStyle = g; x.fillRect(0, 0, w, F);
    x.fillStyle = '#FFFFFF'; x.fillRect(0, F, w, h - F);
  }
  function labelText(x, w, h, el) {
    var cs = getComputedStyle(el);
    x.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    x.fillStyle = LABEL; x.textBaseline = 'middle'; x.textAlign = 'center';
    x.fillText(el.textContent.trim(), w / 2, h / 2 + 1);
  }
  var scene = null;
  function sceneBack(x, w, h) {
    x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, w, h);
    if (scene && scene.complete && scene.naturalWidth) {
      var fw = Math.min(w, 1060), fx = (w - fw) / 2;
      x.globalCompositeOperation = 'multiply'; x.drawImage(scene, fx, 0, fw, h); x.globalCompositeOperation = 'source-over';
      if (w > 1060) {   // 넓은 화면: 그림 양 끝을 흰색으로 풀어 준다
        var e = fw * 0.06, gl = x.createLinearGradient(fx, 0, fx + e, 0); gl.addColorStop(0, '#FFFFFF'); gl.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = gl; x.fillRect(fx, 0, e, h);
        var gr = x.createLinearGradient(fx + fw - e, 0, fx + fw, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, '#FFFFFF');
        x.fillStyle = gr; x.fillRect(fx + fw - e, 0, e, h);
      }
    }
    var g = x.createLinearGradient(0, h * 0.72, 0, h); g.addColorStop(0, 'rgba(198,41,49,0)'); g.addColorStop(1, RED);
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  }
  // 그림을 캔버스로 옮긴다(src 를 바꿔 그릴 수 있음). 크기는 원래 img 의 class 를 그대로 받아 같다.
  function logoCanvas(img, src) {
    if (img.__sbr) return; img.__sbr = true;
    if (img.loading === 'lazy') img.loading = 'eager';
    load(src || img.currentSrc || img.src, function (im) {
      var c = document.createElement('canvas');
      c.className = img.className + ' sbr-logo';
      c.setAttribute('role', 'img'); c.setAttribute('aria-label', img.alt || '');
      c.width = im.naturalWidth; c.height = im.naturalHeight;
      c.getContext('2d').drawImage(im, 0, 0);
      img.style.display = 'none';
      img.parentNode.insertBefore(c, img.nextSibling);
    });
  }

  /* ── 상단: 흰 바탕 + 제목 뒤 물결 + 로고 + 언어 버튼 + 제목 (모두 캔버스) ── */
  var topCanvas = null, topLogo = null;
  var RIDGE1 = 'M0 150 C120 110 220 70 330 90 C440 110 520 60 640 50 C760 40 860 100 980 95 C1100 90 1200 40 1320 55 C1380 62 1420 80 1440 90 L1440 220 L0 220Z';
  var RIDGE2 = 'M0 190 C160 160 280 130 420 150 C560 170 700 120 860 130 C1020 140 1140 175 1280 150 C1360 136 1410 140 1440 150 L1440 220 L0 220Z';
  function box(el) { var r = el.getBoundingClientRect(); return { x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height }; }
  function drawText(x, el, color) {
    var cs = getComputedStyle(el), b = box(el), t = el.textContent.trim();
    x.save();
    x.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    try { x.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing; x.wordSpacing = cs.wordSpacing === 'normal' ? '0px' : cs.wordSpacing; } catch (e) {}
    x.fillStyle = color; x.textBaseline = 'middle'; x.textAlign = 'left';
    x.fillText(t, b.x, b.y + b.h / 2);
    x.restore();
  }
  function drawTop() {
    var title = document.querySelector('.hero__title'), bar = document.querySelector('.topbar');
    if (!title || !bar || !topCanvas) return;
    var w = document.documentElement.clientWidth, tb = box(title), bb = box(bar);
    var phone = window.matchMedia('(max-width: 720px)').matches, facts = document.querySelector('.facts');
    if (phone && !visible(facts)) phone = false;
    var H = phone ? Math.ceil(box(facts).y + box(facts).h + 8) : Math.ceil(tb.y + tb.h);   // 휴대폰: 일정·장소 줄 아래 / 그 밖: 제목 아래 선
    // 흰 바탕 끝은 물결로 풀어 어두운 화면과 이어 준다 — 다음 글자(마감 안내·소개글)에 닿지 않는 깊이까지만
    var nx = null; (phone ? ['#benefit-jump', '.program'] : ['.hero__status', '.hero__body']).some(function (q) { var e = document.querySelector(q); if (visible(e)) { nx = box(e).y; return true; } return false; });
    var D = Math.max(10, Math.min(150, (nx == null ? H + 150 : nx) - H - 8));
    var CH = H + D + 1;
    topCanvas.style.height = CH + 'px';
    topCanvas.width = Math.round(w * DPR); topCanvas.height = Math.round(CH * DPR);
    var x = topCanvas.getContext('2d'); x.setTransform(DPR, 0, 0, DPR, 0, 0);
    // 흰 바탕 아래쪽은 점점 투명해져 삼성이 어둡게 바꾼 바탕과 자연스럽게 섞인다 (어두운 색을 정하지 않으므로 폰마다 다른 회색에도 맞음)
    var fade = x.createLinearGradient(0, H, 0, H + D);
    // 흰색 → 분홍 → 투명(삼성의 어두운 바탕) — 하단(어두운 바탕 → 분홍 → 흰색)과 위아래 대칭
    [[0, '#FFFFFF'], [.32, '#FFFFFF'], [.46, '#FBEAEA'], [.56, '#F7D8DC'], [.7, 'rgba(247,216,220,.75)'], [.86, 'rgba(247,216,220,.25)'], [1, 'rgba(247,216,220,0)']].forEach(function (p) { fade.addColorStop(p[0], p[1]); });
    x.fillStyle = fade; x.fillRect(0, H, w, D + 1);
    x.fillStyle = '#FFFFFF';
    x.fillRect(0, 0, w, H);
    // 제목 뒤 물결: 원래 SVG 와 같은 자리·크기 (상단 바 바로 아래, 높이 clamp(120px, 15vw, 220px)) — 아래쪽은 흰색으로 풀림
    var rh = Math.max(120, Math.min(220, w * 0.15)), ry = bb.y + bb.h;
    x.save(); x.translate(0, ry); x.scale(w / 1440, rh / 220);
    x.fillStyle = '#FBEAEA'; x.fill(new Path2D(RIDGE1));
    x.fillStyle = '#F7D8DC'; x.fill(new Path2D(RIDGE2));
    x.restore();
    var g = x.createLinearGradient(0, ry + rh * 0.4, 0, ry + rh); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, '#FFFFFF');
    x.fillStyle = g; x.fillRect(0, ry, w, rh);
    // 상단 바 아래 선, 제목 아래 연분홍 선
    x.fillStyle = '#E8E1E1'; x.fillRect(0, bb.y + bb.h - 1, w, 1);
    x.fillStyle = '#E6A4A7'; x.fillRect(tb.x, tb.y + tb.h - 1, tb.w, 1);
    // 로고 (원래 그림)
    var lg = document.querySelector('.topbar__logo');
    if (lg && topLogo && topLogo.complete && topLogo.naturalWidth) { var lb = box(lg); x.drawImage(topLogo, lb.x, lb.y, lb.w, lb.h); }
    // 언어 버튼 '한국어 | English'
    var lang = document.querySelector('.lang');
    if (lang) {
      var L = box(lang);
      x.strokeStyle = '#8C8C8C'; x.lineWidth = 1; rr2(x, L.x + 0.5, L.y + 0.5, L.w - 1, L.h - 1, (L.h - 1) / 2); x.stroke();
      Array.prototype.forEach.call(lang.querySelectorAll('.lang__btn'), function (btn) {
        var on = btn.getAttribute('aria-pressed') === 'true', B = box(btn);
        if (on) {
          x.fillStyle = 'rgba(198,41,49,0.06)'; rr2(x, B.x, B.y, B.w, B.h, B.h / 2); x.fill();
          x.strokeStyle = '#C62931'; x.lineWidth = 1.5; rr2(x, B.x + 0.75, B.y + 0.75, B.w - 1.5, B.h - 1.5, (B.h - 1.5) / 2); x.stroke();
        }
        var cs = getComputedStyle(btn);
        x.font = (on ? 700 : 500) + ' ' + cs.fontSize + ' ' + cs.fontFamily;
        x.fillStyle = on ? '#161D24' : '#5F656B'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(btn.textContent.trim(), B.x + B.w / 2, B.y + B.h / 2 + 0.5);
      });
    }
    // 제목
    var k = document.querySelector('.hero__kicker'), m = document.querySelector('.hero__main');
    if (k) drawText(x, k, '#C62931');
    if (m) drawText(x, m, '#161D24');
    if (phone) drawHeroText(x);
  }
  /* ── 휴대폰(≤720px): 흰 바탕을 일정·장소 줄까지 — 그 사이 글자도 캔버스로 (브라우저가 나눈 줄·글자 자리 그대로) ── */
  var svgCache = {};
  function fontOf(cs) { return cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily; }
  function drawFlow(x, el, color, clip) {
    var r = document.createRange(), wk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), n, chars = [];
    while ((n = wk.nextNode())) {
      var t = n.data, f = fontOf(getComputedStyle(n.parentElement));
      for (var i = 0; i < t.length; i++) {
        var len = (t.charCodeAt(i) >= 0xD800 && t.charCodeAt(i) <= 0xDBFF) ? 2 : 1, ch = t.substr(i, len);
        if (!/\s/.test(ch)) {
          r.setStart(n, i); r.setEnd(n, i + len);
          var rc = r.getClientRects()[0];
          if (rc && rc.width) chars.push({ ch: ch, x: rc.left + window.scrollX, y: rc.top + window.scrollY, w: rc.width, h: rc.height, f: f });
        }
        i += len - 1;
      }
    }
    if (clip && chars.length) {           // 3줄로 줄인 소개글: 4줄째부터 버리고, 3줄째 끝에 '…'
      var cb = box(el);
      if (el.scrollHeight > el.clientHeight + 1) {
        chars = chars.filter(function (c) { return c.y + c.h / 2 < cb.y + cb.h; });
        var lastY = Math.max.apply(null, chars.map(function (c) { return c.y; }));
        x.font = chars[chars.length - 1].f; var ew = x.measureText('…').width;
        chars = chars.filter(function (c) { return Math.abs(c.y - lastY) > 2 || c.x + c.w <= cb.x + cb.w - ew; });
        var lc = chars[chars.length - 1];
        chars.push({ ch: '…', x: lc.x + lc.w, y: lc.y, w: ew, h: lc.h, f: lc.f });
      }
    }
    x.save(); x.fillStyle = color; x.textBaseline = 'alphabetic'; x.textAlign = 'left';
    var base = null;
    chars.forEach(function (c) {
      x.font = c.f;
      var m = x.measureText(c.ch), a = m.fontBoundingBoxAscent, d = m.fontBoundingBoxDescent;
      base = (a != null && d != null) ? c.y + (c.h - (a + d)) / 2 + a : c.y + c.h * 0.8;
      x.fillText(c.ch, c.x, base);
    });
    x.restore();
    return base;
  }
  function drawSvg(x, svg, flip) {
    if (!svg) return;
    var b = box(svg); if (!b.w) return;
    var col = getComputedStyle(svg).color, s = new XMLSerializer().serializeToString(svg).replace(/currentColor/g, col);
    var im = svgCache[s];
    if (!im) { im = svgCache[s] = new Image(); im.onload = drawTop; im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s); return; }
    if (!im.complete || !im.naturalWidth) return;
    x.save();
    if (flip) { x.translate(b.x + b.w / 2, b.y + b.h / 2); x.rotate(Math.PI); x.drawImage(im, -b.w / 2, -b.h / 2, b.w, b.h); }
    else x.drawImage(im, b.x, b.y, b.w, b.h);
    x.restore();
  }
  function visible(el) { return el && !el.hidden && el.offsetParent !== null && el.getClientRects().length; }
  function drawHeroText(x) {
    var st = document.getElementById('hero-status');
    if (visible(st)) { drawFlow(x, st, getComputedStyle(st).color); Array.prototype.forEach.call(st.querySelectorAll('svg'), function (s) { drawSvg(x, s); }); }
    var intro = document.getElementById('intro-body');
    if (visible(intro)) drawFlow(x, intro, getComputedStyle(intro).color, true);
    var more = document.getElementById('intro-more');
    if (visible(more)) {
      var open = more.getAttribute('aria-expanded') === 'true', sp = more.querySelector(open ? '.more__less' : '.more__more');
      if (sp) {
        var bl = drawFlow(x, sp, getComputedStyle(more).color), sb = box(sp);
        if (bl != null) { x.fillStyle = '#B0A8A8'; x.fillRect(sb.x, bl + 4, sb.w, 1); }
      }
      drawSvg(x, more.querySelector('svg'), open);
    }
    var facts = document.querySelector('.facts');
    if (visible(facts)) {
      var fb = box(facts); x.fillStyle = '#E8E1E1'; x.fillRect(fb.x, fb.y, fb.w, 1);
      Array.prototype.forEach.call(facts.querySelectorAll('li'), function (li) { drawFlow(x, li, getComputedStyle(li).color); });
    }
  }
  function rr2(x, X, Y, W, H, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); }
  function drawTopInit() {
    if (topCanvas) return;
    topCanvas = document.createElement('canvas'); topCanvas.className = 'sbr-top'; topCanvas.setAttribute('aria-hidden', 'true');
    document.body.insertBefore(topCanvas, document.body.firstChild);
    var lg = document.querySelector('.topbar__logo');
    topLogo = load(lg ? (lg.currentSrc || lg.src) : 'assets/jbnu-logo.png', drawTop);
    hosts.push(drawTop); drawTop();
    if (window.ResizeObserver) { var ro = new ResizeObserver(drawTop); ['.topbar', '.hero__title', '.hero'].forEach(function (q) { var e = document.querySelector(q); if (e) ro.observe(e); }); }
  }

  function scan() {
    Array.prototype.forEach.call(document.querySelectorAll('.btn-primary'), function (b) { paintBehind(b, gradient); });
    drawTopInit();
    var o = document.querySelector('.orgs'); if (o) paintBehind(o, orgsBack);
    Array.prototype.forEach.call(document.querySelectorAll('.orgs__label'), function (l) { paintBehind(l, labelText); });
    Array.prototype.forEach.call(document.querySelectorAll('img.orgs__logo'), function (i) { logoCanvas(i); });
    var s = document.querySelector('.kv-scene');
    if (s) { if (!scene) scene = load('assets/kv-scene.webp', repaintAll); paintBehind(s, sceneBack); }
    var f = document.querySelector('.footer'); if (f) paintBehind(f, solid);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan); else scan();
  // 완료 화면의 버튼, 언어를 바꿔 글자가 새로 들어간 '주최주관' 등
  if (window.MutationObserver) new MutationObserver(function () { scan(); repaintAll(); }).observe(document.body || root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-expanded', 'lang', 'hidden'] });
})();
