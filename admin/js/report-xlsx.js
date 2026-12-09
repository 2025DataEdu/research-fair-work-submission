/* 사전접수 현황 보고서 엑셀 (2026-12-07 고객사 승인 양식) — 관리자 화면 '현황 보고서' 카드가 쓴다.
   서버 adminReportData 자료 → ExcelJS 통합문서 → .xlsx Blob. 시트 4개: 요약(A4 1장) · 프로그램 조합(2026-12-08 추가) · 신청자별 프로그램 · 시점별 추이.
   ExcelJS 는 내려받기를 누를 때 CDN 에서 한 번만 불러온다(관리자 화면 첫 로딩을 무겁게 하지 않으려고).
   window.RFWReport = { load(): Promise, build(data): Promise<{blob, name}> } */
(function (global) {
  'use strict';

  var EXCELJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
  var ACCENT = 'FFC62931', PINK = 'FFFDF1F2', PINK2 = 'FFF8DDE0', GRAY = 'FFF4F4F4', LINE = 'FFD9D9D9', SUB = 'FF5C5C5C', BAR = 'FFE89AA0';
  var FONT = '맑은 고딕';
  var DAY_DATE = { day1: '12.22(화)', day2: '12.23(수)' };
  var DAY_TEXT = { day1: '22일(화)', day2: '23일(수)', both: '양일', '': '미정' };
  // 승인 양식의 줄임 이름 · 열 머리 (설정에서 프로그램 이름이 바뀌면 설정 이름을 그대로 쓴다)
  var KNOWN = {
    'd1-1': ['대학원생 토크콘서트', '토크콘서트', '대학원생\n토크콘서트'],
    'd1-2': ['BK21 BRIDGE FORUM', 'BK21 포럼', 'BK21 BRIDGE\nFORUM'],
    'd2-1': ['대학원혁신 프로그램 성과공유회', '성과공유회', '대학원혁신\n성과공유회'],
    'd2-2': ['JBNU Research & Innovation Conference', 'R&I 컨퍼런스', 'JBNU R&I\nConference']
  };
  var WD = ['일', '월', '화', '수', '목', '금', '토'];

  var loading = null;
  function load() {
    if (global.ExcelJS) return Promise.resolve(global.ExcelJS);
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = EXCELJS_URL; s.async = true;
      s.onload = function () { global.ExcelJS ? resolve(global.ExcelJS) : reject(new Error('엑셀 도구를 불러오지 못했습니다.')); };
      s.onerror = function () { loading = null; reject(new Error('엑셀 도구를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 눌러 주시기 바랍니다.')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  // ISO(+09:00) → 표시
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function wd(iso) { return WD[new Date(Date.parse(iso) + 9 * 3600000).getUTCDay()]; }
  function md(iso) { return iso.slice(5, 7) + '.' + iso.slice(8, 10) + '(' + wd(iso) + ') ' + iso.slice(11, 16); }
  function ymd(iso) { return iso.slice(0, 4) + '.' + md(iso); }
  function dtText(iso) { return iso ? iso.slice(0, 4) + '.' + iso.slice(5, 7) + '.' + iso.slice(8, 10) + ' ' + iso.slice(11, 16) : ''; }
  function slotName(r) { if (r.kind === '수시') return '수시'; var h = r.at.slice(11, 16); return h === '10:00' ? '오전' : h === '17:00' ? '오후' : '시점'; }
  function colLetter(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }

  function build(data) {
    return load().then(function (ExcelJS) {
      var rep = data.report, trend = data.trend || [], prevRow = trend.length >= 2 ? trend[trend.length - 2] : null;
      var PROGS = (data.programs || []).map(function (p) {
        var k = KNOWN[p.id] && KNOWN[p.id][0] === p.ko ? KNOWN[p.id] : null;
        return { id: p.id, day: DAY_DATE[p.day] || '', time: p.time, name: p.ko || p.id, place: p.place, short: k ? k[1] : (p.ko || p.id),
          col: (DAY_DATE[p.day] || '') + '\n' + (k ? k[2] : (p.ko || p.id)) };
      });
      var typeName = {}, typeOrder = [];
      (data.participantTypes || []).forEach(function (t) { typeName[t.id] = t.ko; typeOrder.push(t.id); });
      var affName = {};
      (data.affiliations || []).forEach(function (a) { affName[a.id] = a.ko; });
      var people = (data.people || []).map(function (p) {
        return { no: p.receiptNo, at: p.createdAt, name: p.name, aff: affName[p.affiliation] || p.affiliation || '', org: p.org || '',
          ptype: typeName[p.participantType] || p.participantType || '', ptypeId: p.participantType || '',
          day: DAY_TEXT[p.day || ''] || '미정', progs: PROGS.map(function (g) { return (p.programs || []).indexOf(g.id) >= 0; }) };
      });
      var N = people.length;
      var cntProg = function (i) { return people.filter(function (p) { return p.progs[i]; }).length; };
      var dayCnt = function (t) { return people.filter(function (p) { return p.day === t; }).length; };

      var wb = new ExcelJS.Workbook();
      wb.creator = '2026 JBNU 리서치페어 위크 운영사무국';
      wb.calcProperties.fullCalcOnLoad = true;
      var border = { top: { style: 'thin', color: { argb: LINE } }, bottom: { style: 'thin', color: { argb: LINE } }, left: { style: 'thin', color: { argb: LINE } }, right: { style: 'thin', color: { argb: LINE } } };
      var fill = function (argb) { return { type: 'pattern', pattern: 'solid', fgColor: { argb: argb } }; };
      var f = function (o) { var x = { name: FONT, size: 10 }; Object.keys(o || {}).forEach(function (k) { x[k] = o[k]; }); return x; };
      var margins = { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
      var basisText = ymd(rep.at) + (rep.kind === '수시' ? ' (수시)' : ' (' + slotName(rep) + ' 시점)');

      var S = wb.addWorksheet('요약', { views: [{ showGridLines: false }] });   // 맨 앞 시트 — 내용은 아래에서

      /* ---- 시트 2: 프로그램 조합 (2026-12-08 고객 피드백 — 전체 조합 · 선택 수 · 인원) ---- */
      var C = wb.addWorksheet('프로그램 조합', { views: [{ state: 'frozen', ySplit: 3 }] });
      var pickedN = people.filter(function (p) { return p.progs.some(Boolean); }).length;   // 프로그램을 하나 이상 고른 사람
      var CCOLS = [['순위', 7]].concat(PROGS.map(function (p) { return [p.col, 14]; })).concat([['선택 수', 9], ['인원', 10]]);   // 비고 칸은 없앴다(2026-12-08 고객 피드백)
      var CP0 = 2, CSEL = 2 + PROGS.length, CCNT = CSEL + 1;
      CCOLS.forEach(function (c, i) { C.getColumn(i + 1).width = c[1]; });
      C.mergeCells(1, 1, 1, CCOLS.length);
      C.getCell(1, 1).value = '프로그램 조합 전체'; C.getCell(1, 1).font = f({ size: 14, bold: true, color: { argb: ACCENT } });
      C.mergeCells(2, 1, 2, CCOLS.length);
      C.getCell(2, 1).value = '기준 ' + basisText + ' · 유효 신청(취소 제외) ' + N + '명' + (pickedN < N ? ' 중 프로그램을 고른 ' + pickedN + '명' : '') + ' · ● = 고른 프로그램 · 인원 많은 순(같으면 선택 수 많은 순)';
      C.getCell(2, 1).font = f({ color: { argb: SUB } });
      C.getCell(2, 1).alignment = { wrapText: true, vertical: 'top' }; C.getRow(2).height = 30;   // 시트 폭이 좁아 두 줄로
      var ch = C.getRow(3); ch.height = 50;
      CCOLS.forEach(function (c, i) {
        var cell = ch.getCell(i + 1), isP = i + 1 >= CP0 && i + 1 < CSEL;
        cell.value = c[0]; cell.font = f({ bold: true, color: { argb: isP ? 'FFFFFFFF' : 'FF1F1F1F' } });
        cell.fill = fill(isP ? ACCENT : GRAY); cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; cell.border = border;
      });
      var comboCnt = {};
      people.forEach(function (p) { var k = p.progs.map(function (b) { return b ? 1 : 0; }).join(''); comboCnt[k] = (comboCnt[k] || 0) + 1; });
      var keys = [];
      if (PROGS.length <= 6) {                                    // 나올 수 있는 조합 모두(아무도 안 고른 조합은 0명)
        for (var m = 0; m < (1 << PROGS.length); m++) {
          var k = ''; for (var b = 0; b < PROGS.length; b++) k += (m >> (PROGS.length - 1 - b)) & 1;
          keys.push(k);
        }
      } else keys = Object.keys(comboCnt);
      var ones = function (k) { return k.split('').filter(function (x) { return x === '1'; }).length; };
      // 아무 프로그램도 고르지 않은 경우(예전 미정 신청)는 이 시트에서 뺀다 (2026-12-08 고객 피드백)
      keys = keys.filter(function (k) { return ones(k) > 0; });
      keys.sort(function (a, b) { return (comboCnt[b] || 0) - (comboCnt[a] || 0) || ones(b) - ones(a) || (a < b ? 1 : -1); });
      var rank = 0, prevN = null;
      keys.forEach(function (k, idx) {
        var n = comboCnt[k] || 0, row = C.getRow(4 + idx), zero = !n;
        if (n !== prevN) { rank = idx + 1; prevN = n; }
        var vals = [zero ? '–' : rank].concat(k.split('').map(function (x) { return x === '1' ? '●' : ''; })).concat([ones(k) + '개', n]);
        vals.forEach(function (v, i) {
          var c = row.getCell(i + 1), isP = i + 1 >= CP0 && i + 1 < CSEL;
          c.value = v; c.border = border;
          c.alignment = { horizontal: 'center', vertical: 'middle' };
          c.font = f(zero ? { color: { argb: 'FFB0B0B0' } } : isP ? { color: { argb: ACCENT }, bold: true } : i + 1 === CCNT ? { bold: true } : {});
          if (i + 1 === CCNT) c.numFmt = '0"명"';
          if (idx % 2 && !zero) c.fill = fill('FFFAFAFA');
        });
      });
      var CT = 4 + keys.length, ctr = C.getRow(CT); ctr.height = 22;
      C.mergeCells(CT, 1, CT, CSEL);
      ctr.getCell(1).value = '합계 (' + keys.filter(function (k) { return comboCnt[k]; }).length + '가지 조합)';
      ctr.getCell(CCNT).value = keys.length ? { formula: 'SUM(' + colLetter(CCNT) + '4:' + colLetter(CCNT) + (CT - 1) + ')', result: pickedN } : 0;
      ctr.getCell(CCNT).numFmt = '0"명"';
      for (var cti = 1; cti <= CCOLS.length; cti++) {
        var ctc = ctr.getCell(cti); ctc.font = f({ bold: true }); ctc.fill = fill(PINK2); ctc.border = border; ctc.alignment = { horizontal: cti === 1 ? 'right' : 'center', vertical: 'middle' };
      }
      C.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '3:3', margins: margins };
      C.headerFooter.oddFooter = '&C&8 프로그램 조합 전체 · &P / &N쪽';

      /* ---- 시트 2: 신청자별 프로그램 ---- */
      var P0 = 9, PN = P0 + PROGS.length - 1;                     // 프로그램 열 (I~)
      var L = wb.addWorksheet('신청자별 프로그램', { views: [{ state: 'frozen', ySplit: 3, xSplit: 4 }] });
      var LCOLS = [['번호', 6], ['접수번호', 16], ['신청일시', 16], ['이름', 19], ['소속', 11], ['세부 소속', 34], ['참여자 유형', 17], ['참석일', 9]]
        .concat(PROGS.map(function (p) { return [p.col, 14]; })).concat([['선택 수', 7]]);
      LCOLS.forEach(function (c, i) { L.getColumn(i + 1).width = c[1]; });
      L.mergeCells(1, 1, 1, LCOLS.length);
      L.getCell(1, 1).value = '신청자별 참석 프로그램'; L.getCell(1, 1).font = f({ size: 14, bold: true, color: { argb: ACCENT } });
      L.mergeCells(2, 1, 2, LCOLS.length);
      L.getCell(2, 1).value = '기준 ' + basisText + ' · 유효 신청(취소 제외) ' + N + '명 · ● = 참석 신청';
      L.getCell(2, 1).font = f({ color: { argb: SUB } });
      var hr = L.getRow(3); hr.height = 50;
      LCOLS.forEach(function (c, i) {
        var cell = hr.getCell(i + 1), isP = i + 1 >= P0 && i + 1 <= PN;
        cell.value = c[0]; cell.font = f({ bold: true, color: { argb: isP ? 'FFFFFFFF' : 'FF1F1F1F' } });
        cell.fill = fill(isP ? ACCENT : GRAY); cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; cell.border = border;
      });
      var R0 = 4, RN = Math.max(R0, R0 + N - 1);
      people.forEach(function (p, k) {
        var row = L.getRow(R0 + k);
        var vals = [k + 1, p.no, dtText(p.at), p.name, p.aff, p.org, p.ptype, p.day].concat(p.progs.map(function (b) { return b ? '●' : ''; }));
        vals.forEach(function (v, i) {
          var c = row.getCell(i + 1), isP = i + 1 >= P0;
          c.value = v; c.font = f(isP ? { color: { argb: ACCENT }, bold: true } : {}); c.border = border;
          c.alignment = { vertical: 'middle', horizontal: [0, 1, 2, 7].indexOf(i) >= 0 || isP ? 'center' : 'left' };
        });
        var last = row.getCell(LCOLS.length);
        last.value = { formula: 'COUNTIF(' + colLetter(P0) + (R0 + k) + ':' + colLetter(PN) + (R0 + k) + ',"●")', result: p.progs.filter(Boolean).length };
        last.border = border; last.alignment = { horizontal: 'center', vertical: 'middle' }; last.font = f();
        if (k % 2) for (var i = 1; i <= LCOLS.length; i++) row.getCell(i).fill = fill('FFFAFAFA');
      });
      var TR = R0 + N, tot = L.getRow(TR); tot.height = 22;
      L.mergeCells(TR, 1, TR, 8); tot.getCell(1).value = '프로그램별 합계';
      PROGS.forEach(function (g, i) {
        var col = colLetter(P0 + i);
        tot.getCell(P0 + i).value = N ? { formula: 'COUNTIF(' + col + R0 + ':' + col + RN + ',"●")', result: cntProg(i) } : 0;
      });
      for (var ti = 1; ti <= LCOLS.length; ti++) {
        var tc = tot.getCell(ti); tc.font = f({ bold: true }); tc.fill = fill(PINK2); tc.border = border; tc.alignment = { horizontal: ti === 1 ? 'right' : 'center', vertical: 'middle' };
      }
      if (N) L.autoFilter = { from: { row: 3, column: 1 }, to: { row: RN, column: LCOLS.length } };
      L.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '3:3', margins: margins };
      L.headerFooter.oddFooter = '&C&8 신청자별 참석 프로그램 · &P / &N쪽';
      var LR = function (col) { return "'신청자별 프로그램'!$" + col + '$' + R0 + ':$' + col + '$' + RN; };
      var Lf = function (formula, result) { return N ? { formula: formula, result: result } : 0; };   // 명단이 비면 수식 대신 0

      /* ---- 시트 3: 시점별 추이 ---- */
      var T = wb.addWorksheet('시점별 추이', { views: [{ state: 'frozen', ySplit: 3 }] });
      var TCOLS = [['기준 시각', 20], ['시점', 7], ['유효 신청', 10]].concat(PROGS.map(function (p) { return [p.col, 14]; })).concat([['프로그램\n선택 안 함', 11]]);
      TCOLS.forEach(function (c, i) { T.getColumn(i + 1).width = c[1]; });
      T.mergeCells(1, 1, 1, TCOLS.length); T.getCell(1, 1).value = '시점별 접수 추이 (매일 10:00 · 17:00)'; T.getCell(1, 1).font = f({ size: 14, bold: true, color: { argb: ACCENT } });
      T.mergeCells(2, 1, 2, TCOLS.length); T.getCell(2, 1).value = '각 시점의 유효 신청입니다. 그 뒤의 수정·취소는 변경이력으로 되돌려 계산했습니다.'; T.getCell(2, 1).font = f({ color: { argb: SUB } });
      var th = T.getRow(3); th.height = 50;
      TCOLS.forEach(function (c, i) {
        var cell = th.getCell(i + 1), isP = i >= 3 && i < 3 + PROGS.length;
        cell.value = c[0]; cell.font = f({ bold: true, color: { argb: isP ? 'FFFFFFFF' : 'FF1F1F1F' } }); cell.fill = fill(isP ? ACCENT : GRAY);
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; cell.border = border;
      });
      trend.forEach(function (t, k) {
        var r = T.getRow(4 + k), isNow = k === trend.length - 1, sm = t.summary || {};
        [md(t.at), isNow && t.kind === '수시' ? '수시(이번)' : slotName(t), t.total].concat(PROGS.map(function (g) { return (sm.programs || {})[g.id] || 0; })).concat([sm.noProgram || 0])
          .forEach(function (v, i) {
            var c = r.getCell(i + 1); c.value = v; c.border = border; c.alignment = { horizontal: 'center', vertical: 'middle' };
            c.font = f(isNow ? { bold: true } : {}); if (isNow) c.fill = fill(PINK);
          });
      });
      if (trend.length) T.addConditionalFormatting({ ref: 'C4:C' + (3 + trend.length), rules: [{ type: 'dataBar', cfvo: [{ type: 'num', value: 0 }, { type: 'max' }], color: { argb: BAR }, gradient: false }] });
      T.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '3:3', margins: margins };
      var PREV = function (colIdx) { return "'시점별 추이'!" + colLetter(colIdx) + (4 + trend.length - 2); };

      /* ---- 시트 1: 요약 (A4 1장) ---- */
      [11, 13, 30, 17, 10, 10, 10, 10].forEach(function (w, i) { S.getColumn(i + 1).width = w; });
      var y = 1;
      var merge = function (r, c1, c2) { S.mergeCells(r, c1, r, c2); };
      var section = function (title) { y += 1; merge(y, 1, 8); var c = S.getCell(y, 1); c.value = '■ ' + title; c.font = f({ size: 11, bold: true }); S.getRow(y).height = 20; y += 1; };
      var headRow = function (cells, h) {
        var r = S.getRow(y); r.height = h || 30;
        cells.forEach(function (x) {
          if (x[1] > x[0]) merge(y, x[0], x[1]);
          for (var i = x[0]; i <= x[1]; i++) { var cc = r.getCell(i); cc.fill = fill(GRAY); cc.border = border; }
          var c = r.getCell(x[0]); c.value = x[2]; c.font = f({ bold: true }); c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        });
        y += 1;
      };
      var bodyRow = function (cells, opts) {
        opts = opts || {};
        var r = S.getRow(y); r.height = opts.h || 20;
        cells.forEach(function (x) {
          var st = x[3] || {};
          if (x[1] > x[0]) merge(y, x[0], x[1]);
          for (var i = x[0]; i <= x[1]; i++) { var cc = r.getCell(i); cc.border = border; if (opts.fill) cc.fill = fill(opts.fill); }
          var c = r.getCell(x[0]); c.value = x[2]; c.font = f(st.font || {});
          c.alignment = { horizontal: st.h || 'center', vertical: 'middle', wrapText: true };
          if (st.numFmt) c.numFmt = st.numFmt;
        });
        y += 1; return y - 1;
      };
      var NUM = '0"명"', DIFF = '+0"명";-0"명";0"명"';

      merge(y, 1, 8); S.getCell(y, 1).value = '2026 JBNU 리서치페어 위크 사전접수 현황 보고';
      S.getCell(y, 1).font = f({ size: 16, bold: true, color: { argb: ACCENT } }); S.getRow(y).height = 30; y++;
      merge(y, 1, 8);
      S.getCell(y, 1).value = '기준 ' + basisText + '   │   직전 시점 ' + (prevRow ? md(prevRow.at) : '없음') + '   │   유효 신청 = 취소 제외';
      S.getCell(y, 1).font = f({ color: { argb: SUB } }); y++;
      for (var bi = 1; bi <= 8; bi++) S.getCell(y - 1, bi).border = { bottom: { style: 'medium', color: { argb: ACCENT } } };

      // 오늘 신규·직전 시점 대비는 사람 기준(같은 번호로 취소 후 다시 신청한 사람은 새 사람으로 세지 않음, 2026-12-08) — 서버가 계산한 값.
      // 예전 서버 자료(stats 없음)면 건수 기준으로 계산한다
      var st = data.stats || null;
      var today = st ? st.todayNew : people.filter(function (p) { return p.at.slice(0, 10) === rep.at.slice(0, 10); }).length;
      section('전체 접수');
      headRow([[1, 2, '유효 신청'], [3, 3, '직전 시점 대비'], [4, 4, '오늘 신규'], [5, 6, '12.22(화) 참석 예정'], [7, 8, '12.23(수) 참석 예정']]);
      var big = { size: 16, bold: true };
      var kpi = bodyRow([
        [1, 2, Lf('COUNTA(' + LR('B') + ')', N), { numFmt: NUM, font: { size: 16, bold: true, color: { argb: ACCENT } } }],
        [3, 3, prevRow ? null : '–', { numFmt: DIFF, font: big }],
        [4, 4, today, { numFmt: NUM, font: big }],
        [5, 6, Lf('COUNTIF(' + LR('H') + ',"22일(화)")+COUNTIF(' + LR('H') + ',"양일")', dayCnt('22일(화)') + dayCnt('양일')), { numFmt: NUM, font: big }],
        [7, 8, Lf('COUNTIF(' + LR('H') + ',"23일(수)")+COUNTIF(' + LR('H') + ',"양일")', dayCnt('23일(수)') + dayCnt('양일')), { numFmt: NUM, font: big }]
      ], { h: 34 });
      if (prevRow) S.getCell(kpi, 3).value = st && st.diff != null ? st.diff : { formula: 'A' + kpi + '-' + PREV(3), result: N - prevRow.total };

      section('참석일');
      headRow([[1, 2, '22일(화)만'], [3, 3, '23일(수)만'], [4, 4, '양일'], [5, 6, '미정'], [7, 8, '합계']]);
      var dr = y;
      bodyRow([
        [1, 2, Lf('COUNTIF(' + LR('H') + ',"22일(화)")', dayCnt('22일(화)')), { numFmt: NUM }],
        [3, 3, Lf('COUNTIF(' + LR('H') + ',"23일(수)")', dayCnt('23일(수)')), { numFmt: NUM }],
        [4, 4, Lf('COUNTIF(' + LR('H') + ',"양일")', dayCnt('양일')), { numFmt: NUM }],
        [5, 6, Lf('COUNTIF(' + LR('H') + ',"미정")', dayCnt('미정')), { numFmt: NUM }],
        [7, 8, { formula: 'A' + dr + '+C' + dr + '+D' + dr + '+E' + dr, result: N }, { numFmt: NUM, font: { bold: true } }]
      ]);

      section('프로그램별 신청 인원');
      headRow([[1, 1, '날짜'], [2, 2, '시간'], [3, 3, '프로그램'], [4, 4, '장소'], [5, 6, '신청 인원'], [7, 8, '직전 시점 대비']]);
      var p0 = y;
      PROGS.forEach(function (p, i) {
        var col = colLetter(P0 + i), cnt = cntProg(i);
        var r = bodyRow([[1, 1, p.day], [2, 2, p.time], [3, 3, p.name, { h: 'left', font: { bold: true } }], [4, 4, p.place, { font: { size: 9 } }],
          [5, 6, Lf('COUNTIF(' + LR(col) + ',"●")', cnt), { numFmt: NUM, font: { bold: true, size: 11 } }],
          [7, 8, prevRow ? null : '–', { numFmt: DIFF }]], { h: 24 });
        if (prevRow) S.getCell(r, 7).value = { formula: 'E' + r + '-' + PREV(4 + i), result: cnt - ((prevRow.summary.programs || {})[p.id] || 0) };
      });
      if (PROGS.length) S.addConditionalFormatting({ ref: 'E' + p0 + ':E' + (p0 + PROGS.length - 1), rules: [{ type: 'dataBar', cfvo: [{ type: 'num', value: 0 }, { type: 'max' }], color: { argb: BAR }, gradient: false }] });
      // 같은 시간 두 프로그램 안내 줄은 없앴다(2026-12-08 고객 피드백)

      section('많이 고른 프로그램 조합 (상위 5개)');
      headRow([[1, 4, '고른 프로그램'], [5, 6, '선택 수'], [7, 8, '인원']]);
      var combos = {};
      people.forEach(function (p) { var k = p.progs.map(function (b) { return b ? 1 : 0; }).join(''); combos[k] = (combos[k] || 0) + 1; });
      var ranked = Object.keys(combos).map(function (k) { return [k, combos[k]]; }).sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? 1 : -1); });
      // 5위와 6위가 같은 수면 그 동점 묶음은 통째로 '그 밖의 조합'으로
      var top = Math.min(5, ranked.length);
      if (ranked.length > 5 && ranked[4][1] === ranked[5][1]) { while (top > 0 && ranked[top - 1][1] === ranked[5][1]) top--; }
      ranked.slice(0, top).forEach(function (x) {
        var picked = PROGS.filter(function (_, i) { return x[0][i] === '1'; });
        var label = picked.length ? picked.map(function (p) { return p.day.slice(0, 5) + ' ' + p.short; }).join('  +  ') : '선택 안 함 (참석일 미정 포함)';
        // 긴 조합(프로그램 3~4개)은 칸 폭을 넘어 두 줄이 되므로 줄 높이를 늘린다 — 겹쳐 보이지 않게(2026-12-09)
        bodyRow([[1, 4, label, { h: 'left' }], [5, 6, picked.length + '개'], [7, 8, x[1], { numFmt: NUM, font: { bold: true } }]], { h: picked.length >= 3 ? 32 : 20 });
      });
      var rest = ranked.slice(top);
      if (rest.length) {
        var same = rest.length > 1 && rest.every(function (x) { return x[1] === rest[0][1]; });
        bodyRow([[1, 4, '그 밖의 조합 ' + rest.length + '가지' + (same ? ' (각 ' + rest[0][1] + '명)' : ''), { h: 'left', font: { color: { argb: SUB } } }],
          [5, 6, '–', { font: { color: { argb: SUB } } }], [7, 8, rest.reduce(function (a, x) { return a + x[1]; }, 0), { numFmt: NUM, font: { color: { argb: SUB } } }]]);
      }
      if (!ranked.length) bodyRow([[1, 8, '아직 신청이 없습니다.', { font: { color: { argb: SUB } } }]]);
      merge(y, 1, 8); S.getCell(y, 1).value = '※ 모든 조합의 선택 수와 인원은 「프로그램 조합」 시트에 있습니다.';
      S.getCell(y, 1).font = f({ size: 9, color: { argb: SUB } }); y++;

      section('참여자 유형별 인원 · 프로그램');
      var pc = Math.min(PROGS.length, 4);                           // 요약 표는 8열 안 — 프로그램 4개까지
      headRow([[1, 3, '참여자 유형'], [4, 4, '인원']].concat(PROGS.slice(0, pc).map(function (p, i) { return [5 + i, 5 + i, p.day.slice(0, 5) + '\n' + p.short.replace('R&I ', 'R&I\n')]; })), 52);
      var types = typeOrder.filter(function (id) { return people.some(function (p) { return p.ptypeId === id; }); });
      people.forEach(function (p) { if (types.indexOf(p.ptypeId) < 0) types.push(p.ptypeId); });
      var t0 = y;
      types.forEach(function (id) {
        var ps = people.filter(function (p) { return p.ptypeId === id; }), label = typeName[id] || id || '(없음)';
        var crit = '"' + String(typeName[id] || id).replace(/"/g, '""') + '"';
        bodyRow([[1, 3, label, { h: 'left' }], [4, 4, Lf('COUNTIF(' + LR('G') + ',' + crit + ')', ps.length), { numFmt: NUM, font: { bold: true } }]]
          .concat(PROGS.slice(0, pc).map(function (g, i) {
            return [5 + i, 5 + i, Lf('COUNTIFS(' + LR('G') + ',' + crit + ',' + LR(colLetter(P0 + i)) + ',"●")', ps.filter(function (p) { return p.progs[i]; }).length), { numFmt: '0' }];
          })));
      });
      if (types.length) {
        bodyRow([[1, 3, '합계', { h: 'left', font: { bold: true } }], [4, 4, { formula: 'SUM(D' + t0 + ':D' + (y - 1) + ')', result: N }, { numFmt: NUM, font: { bold: true } }]]
          .concat(PROGS.slice(0, pc).map(function (g, i) {
            var c = colLetter(5 + i);
            return [5 + i, 5 + i, { formula: 'SUM(' + c + t0 + ':' + c + (y - 1) + ')', result: cntProg(i) }, { font: { bold: true } }];
          })), { fill: PINK2 });
      }

      y += 1;
      var entryAt = data.entry && data.entry.at ? dtText(data.entry.at) : '';
      [
        '· 산정 기준: ' + ymd(rep.at) + ' 시점의 유효 신청(취소 제외)입니다. 그 뒤에 들어온 수정·취소는 변경이력으로 되돌려 계산했습니다.',
        '· 프로그램별 직전 시점 대비는 「시점별 추이」 시트의 바로 앞 시점과 비교한 증감입니다. 이름·소속은 내려받은 시각(' + entryAt + ')의 값입니다.',
        '· 프로그램은 복수 선택이라 프로그램별 인원의 합은 유효 신청 수보다 클 수 있습니다. 신청자별 내역은 「신청자별 프로그램」 시트에 있습니다.'
      ].forEach(function (t) {
        merge(y, 1, 8); var c = S.getCell(y, 1); c.value = t; c.font = f({ size: 8.5, color: { argb: SUB } }); c.alignment = { wrapText: true, vertical: 'top' }; S.getRow(y).height = 24; y++;
      });
      S.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true, margins: { left: 0.45, right: 0.45, top: 0.5, bottom: 0.45, header: 0.2, footer: 0.2 } };
      S.headerFooter.oddFooter = '&C&8 2026 JBNU 리서치페어 위크 운영사무국';

      var stampAt = rep.at.slice(0, 4) + rep.at.slice(5, 7) + rep.at.slice(8, 10) + '-' + rep.at.slice(11, 13) + rep.at.slice(14, 16);
      var name = 'RFW2026_현황보고_' + stampAt + (rep.kind === '수시' ? '_수시' : '') + '.xlsx';
      return wb.xlsx.writeBuffer().then(function (buf) {
        return { blob: new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name: name };
      });
    });
  }

  /* ---------- 만족도 조사 결과 (2026-12-09) — adminSurveyResults 자료 → 요약 · 응답 목록(익명) ---------- */
  function buildSurvey(data) {
    return load().then(function (ExcelJS) {
      var wb = new ExcelJS.Workbook();
      wb.creator = '2026 JBNU 리서치페어 위크 운영사무국';
      var border = { top: { style: 'thin', color: { argb: LINE } }, bottom: { style: 'thin', color: { argb: LINE } }, left: { style: 'thin', color: { argb: LINE } }, right: { style: 'thin', color: { argb: LINE } } };
      var fill = function (argb) { return { type: 'pattern', pattern: 'solid', fgColor: { argb: argb } }; };
      var f = function (o) { var x = { name: FONT, size: 10 }; Object.keys(o || {}).forEach(function (k) { x[k] = o[k]; }); return x; };
      var A = data.answers || [], N = A.length, P = data.programs || [], sc = data.scale || {};
      var now = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ').replace(/-/g, '.');
      var avg = function (xs) { return xs.length ? Math.round(xs.reduce(function (a, b) { return a + b; }, 0) / xs.length * 100) / 100 : null; };

      /* 요약 */
      var S = wb.addWorksheet('요약', { views: [{ showGridLines: false }] });
      [26, 11, 11, 11, 11, 11, 11, 11].forEach(function (w, i) { S.getColumn(i + 1).width = w; });
      var y = 1;
      var cellRow = function (vals, o) {
        o = o || {};
        var r = S.getRow(y); r.height = o.h || 22;
        vals.forEach(function (v, i) {
          var c = r.getCell(i + 1); c.value = v; c.border = border;
          c.alignment = { horizontal: i === 0 ? 'left' : 'center', vertical: 'middle', wrapText: true };
          c.font = f(o.head ? { bold: true } : o.bold && i === 0 ? { bold: true } : {});
          if (o.head) c.fill = fill(GRAY);
          if (typeof v === 'number' && o.pct && i > 0) c.numFmt = '0.0%';
        });
        y++;
      };
      S.mergeCells(y, 1, y, 8); S.getCell(y, 1).value = data.title + ' 결과'; S.getCell(y, 1).font = f({ size: 15, bold: true, color: { argb: ACCENT } }); S.getRow(y).height = 28; y++;
      S.mergeCells(y, 1, y, 8); S.getCell(y, 1).value = '내려받은 시각 ' + now + ' · 응답은 익명입니다(응답자와 답변은 따로 저장).'; S.getCell(y, 1).font = f({ color: { argb: SUB } }); y += 2;

      S.getCell(y, 1).value = '■ 응답 현황'; S.getCell(y, 1).font = f({ size: 11, bold: true }); y++;
      cellRow(['', '대상', '발송', '응답', '응답률'], { head: true });
      cellRow(['인원', data.targets, data.sent, N, data.sent ? N / data.sent : 0], {});
      S.getCell(y - 1, 5).numFmt = '0.0%';
      y++;

      var dist = function (label, xs, labels) {
        var counts = [1, 2, 3, 4, 5].map(function (k) { return xs.filter(function (v) { return v === k; }).length; });
        cellRow([label, '평균'].concat(labels.map(function (l, i) { return (i + 1) + '점\n' + l; })).concat(['응답 수']), { head: true, h: 34 });
        cellRow(['인원', avg(xs) == null ? '–' : avg(xs)].concat(counts).concat([xs.length]), { bold: true });
        cellRow(['비율', ''].concat(counts.map(function (c) { return xs.length ? c / xs.length : 0; })).concat(['']), { pct: true });
        y++;
      };
      S.getCell(y, 1).value = '■ 1. ' + data.questions.q1; S.getCell(y, 1).font = f({ size: 11, bold: true }); y++;
      dist('전반 만족도', A.map(function (a) { return a.q1; }).filter(Boolean), sc.sat || []);

      S.getCell(y, 1).value = '■ 2. ' + data.questions.q2; S.getCell(y, 1).font = f({ size: 11, bold: true }); y++;
      cellRow(['프로그램', '평균', '1점', '2점', '3점', '4점', '5점', (sc.na || '참석 안 함')], { head: true });
      P.forEach(function (p) {
        var xs = A.map(function (a) { return (a.q2 || {})[p.id]; }), scored = xs.filter(function (v) { return v >= 1 && v <= 5; });
        cellRow([p.label, avg(scored) == null ? '–' : avg(scored)].concat([1, 2, 3, 4, 5].map(function (k) { return scored.filter(function (v) { return v === k; }).length; }))
          .concat([xs.filter(function (v) { return v === 0; }).length]), { bold: true });
      });
      y++;
      S.getCell(y, 1).value = '■ 3. ' + data.questions.q3; S.getCell(y, 1).font = f({ size: 11, bold: true }); y++;
      dist('재참여 의향', A.map(function (a) { return a.q3; }).filter(Boolean), sc.again || []);
      S.getCell(y, 1).value = '■ 4. ' + data.questions.q4 + ' — 「응답 목록」 시트의 의견 칸 (' + A.filter(function (a) { return a.q4; }).length + '건)'; S.getCell(y, 1).font = f({ size: 11, bold: true });
      S.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.45, right: 0.45, top: 0.5, bottom: 0.45, header: 0.2, footer: 0.2 } };

      /* 응답 목록 (익명) */
      var L = wb.addWorksheet('응답 목록', { views: [{ state: 'frozen', ySplit: 1 }] });
      var cols = [['번호', 6], ['언어', 6], ['전반 만족도', 10]].concat(P.map(function (p) { return [p.label, 14]; })).concat([['재참여 의향', 10], ['의견', 60]]);
      cols.forEach(function (c, i) { L.getColumn(i + 1).width = c[1]; });
      var hr = L.getRow(1); hr.height = 40;
      cols.forEach(function (c, i) { var x = hr.getCell(i + 1); x.value = c[0]; x.font = f({ bold: true }); x.fill = fill(GRAY); x.border = border; x.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; });
      A.forEach(function (a, k) {
        var vals = [k + 1, a.lang === 'en' ? '영문' : '국문', a.q1].concat(P.map(function (p) { var v = (a.q2 || {})[p.id]; return v === 0 ? (sc.na || '참석 안 함') : v; })).concat([a.q3, a.q4 || '']);
        var r = L.getRow(2 + k);
        vals.forEach(function (v, i) { var c = r.getCell(i + 1); c.value = v; c.border = border; c.font = f(); c.alignment = { horizontal: i === vals.length - 1 ? 'left' : 'center', vertical: 'top', wrapText: i === vals.length - 1 }; });
      });
      if (N) L.autoFilter = { from: { row: 1, column: 1 }, to: { row: N + 1, column: cols.length } };
      L.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1' };

      var name = 'RFW2026_만족도조사_' + (data.day === 'day1' ? '1일차' : '2일차') + '_' + now.slice(0, 10).replace(/\./g, '') + '.xlsx';
      return wb.xlsx.writeBuffer().then(function (buf) {
        return { blob: new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name: name };
      });
    });
  }

  global.RFWReport = { load: load, build: build, buildSurvey: buildSurvey };
})(window);
