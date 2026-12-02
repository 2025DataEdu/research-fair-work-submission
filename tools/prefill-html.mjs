// web/index.html 의 고정 문구 칸(data-i18n)과 히어로 날짜를 국문 기본값으로 미리 채운다.
// 왜: 예전에는 모든 글자를 app.js 가 DOMContentLoaded 뒤에 넣어서, 첫 화면이 빈 페이지로 그려졌다가
//     글자가 한꺼번에 들어오며 크게 밀렸다(CLS 0.87~0.98, 2026-12-01 Impeccable audit P1).
// 문구의 원본은 여전히 web/js/i18n.js — 문구를 고친 뒤에는 이 스크립트를 다시 돌린다.
//   node tools/prefill-html.mjs          (index.html 고쳐 쓰기)
//   node tools/prefill-html.mjs --check  (어긋난 칸이 있으면 목록을 찍고 exit 1)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const HTML = path.join(ROOT, 'web/index.html');
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web/js/i18n.js'), 'utf8'), ctx);
const KO = ctx.window.RFW_I18N.ko;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const get = (key) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), KO);

const src = fs.readFileSync(HTML, 'utf8');
const stale = [];
// 칸 안에는 글자 또는 nowrap 묶음(<span class="nowrap">…</span>)만 있다
let out = src.replace(/(<([a-z0-9]+)\b[^>]*\bdata-i18n="([^"]+)"[^>]*>)((?:[^<]|<span class="nowrap">[^<]*<\/span>)*)(<\/\2>)/g, (m, open, tag, key, inner, close) => {
  const v = get(key);
  if (typeof v !== 'string') throw new Error('i18n.ko 에 없는 키: ' + key);
  // app.js nowrapName 과 같게: 소개 문단의 '리서치페어 위크'는 줄바꿈되지 않게 묶는다
  const want = key === 'intro.body' ? esc(v).replace(/리서치페어 위크/g, '<span class="nowrap">리서치페어 위크</span>') : esc(v);
  if (inner !== want) stale.push(key);
  return open + want + close;
});

// 히어로 큰 일시는 2026-12-02 고객 피드백으로 삭제 — 일정·장소는 data-i18n 칸(intro.schedule/venue)에만 있다

if (process.argv.includes('--check')) {
  if (stale.length) { console.log('index.html 미리 채운 문구가 i18n.js 와 다름: ' + stale.join(', ')); process.exit(1); }
  console.log('index.html 미리 채운 문구 = i18n.js (국문)');
} else {
  fs.writeFileSync(HTML, out);
  console.log(stale.length ? '갱신: ' + stale.join(', ') : '바뀐 것 없음');
}
