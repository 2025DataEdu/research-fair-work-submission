# API·데이터 계약 (v0)

참가자 화면은 **Cloudflare Worker 주소만** 호출한다. Worker → Apps Script 웹앱 → 구글 시트.
Worker가 IP당 횟수 제한을 하고, Apps Script에는 Worker만 아는 비밀값(`k`)을 붙여 전달한다(직접 호출 차단).
화면 개발 단계에서는 `web/js/api.js`의 모의 구현을 쓰며, 같은 함수 시그니처를 유지한 채 실제 호출로 바꾼다.

## 공통
- 요청: `POST {API_BASE}` , `Content-Type: text/plain;charset=utf-8` (CORS 사전요청 회피), 본문 JSON `{ "action": "...", ...payload }`
- 응답: `{ "ok": true, "data": {...} }` 또는 `{ "ok": false, "code": "ERROR_CODE", "message"?: "..." }`
- 오류 코드: `VALIDATION`(fields: {name|affiliation|participantType|org|phone|email|day|programs|consent: true}), `DUPLICATE`, `DAY_FULL`, `CLOSED`, `RATE_LIMITED`, `INVALID_TOKEN`, `SERVER`
  - Apps Script 전용: `FORBIDDEN`(`k` 없음·틀림, JSON 아님), `BAD_REQUEST`(모르는 action). Worker 는 이 둘을 참가자에게 `SERVER` 로 바꿔 보여도 된다
- Worker → Apps Script 본문: 위 본문에 `k`(스크립트 속성 `GAS_KEY` 와 같은 값)를 더한 것. Apps Script 실패 응답에는 항상 한국어 `message` 가 있고, `fields` 같은 추가 값은 봉투 최상위에 둔다
- Apps Script 웹앱의 POST 응답은 `script.googleusercontent.com` 으로 302 리다이렉트된다. Worker 는 리다이렉트를 따라가야 한다(`redirect: "follow"`)

## 참가자 API (`web/js/api.js` 가 노출하는 함수)
| 함수 | action | 입력 | 성공 data |
|---|---|---|---|
| `getConfig()` | `config` | – | `RFW_CONFIG` 와 같은 구조(관리자 전용 `reminderAt`·`materialsUrl`·`_mailStatus`·`dailyNotes` 는 빠짐) |
| `submit(p)` | `submit` | `{name, affiliation, participantType, org, phone, email, day, programs, consent:true, lang, src, hp}` | `{receiptNo, name, affiliation, participantType, org, email, day, programs, token}` |
| `lookup(token)` | `lookup` | `{token}` | `{receiptNo, name, affiliation, participantType, org, phone, email, day, programs, status}` |
| `update(token, p)` | `update` | `{token, name, affiliation, participantType, org, phone, email, day, programs}` | `{receiptNo, name, affiliation, participantType, org, email, day, programs}` |
| `cancel(token)` | `cancel` | `{token}` | `{receiptNo, status:"canceled"}` |
| `resendLink(phone)` | `resend` | `{phone}` | `{sent:true}` |

- `phone`: 숫자만 저장(`01012345678`). 화면은 하이픈 자동 삽입. 검증: `^01[016789]\d{7,8}$`
- `day`: `''`(미정 — 선택 항목) | `day1` | `day2` | `both`. 없거나 `null` 이면 `''`. 그 밖의 값만 `fields.day`. 미정은 어느 날 정원에도 걸리지 않는다
- `affiliation`: 소속. 설정 `affiliations[].id` 중 하나(필수, 기본 `jbnu` 전북대학교 · `external` 외부기관). `org` 는 세부 소속 직접 기재(필수, 1~60자)
- `participantType`: 참여자 유형. 설정 `participantTypes[].id` 중 하나(필수, 기본 `faculty` 교수·직원 · `researcher` 연구원 · `grad` 대학원생(석사·박사) · `postdoc` 박사후연구원 · `undergrad` 학부생 · `other` 기타)
- (피드백 2 의 `affType` 은 없어졌다. 보내도 무시하고 `affiliation`·`participantType` 이 없으면 `VALIDATION`)
- `email`: 필수. 앞뒤 공백을 빼고 소문자로 저장. 100자 이내, `^[^\s@]+@[^\s@]+\.[^\s@]{2,}$`
- `programs`: 고른 세부 프로그램 id 배열(`program.day1.items[].id` / `program.day2.items[].id`). **하나 이상 필수**(2026-12-07 고객 피드백 — 빈 배열이면 `fields.programs`. 설정에 프로그램이 하나도 없을 때만 빈 배열 허용. 날마다 최소 1개 규칙은 없음). 참석일은 화면이 고른 프로그램에서 정하므로 새 신청·본인 수정은 미정이 될 수 없고, 예전 미정 신청은 관리자 수정(`adminUpdate`, 이 규칙 없음)으로만 그대로 고칠 수 있다. 고른 참석일(day1 → 22일 항목, day2 → 23일 항목, both → 둘 다)에 속한 id 만 허용하고, 참석일이 미정(`''`)이면 빈 배열만. 정원 없이 인원 집계만. 중복을 빼고 설정 순서(22일 먼저, items 순)로 정렬해 저장
- 새 칸이 빈 옛 신청은 `affiliation: ""`, `participantType: ""`, `email: ""`, `programs: []` 로 읽는다. 본인이 수정(`update`)하려면 새 규칙대로 채워야 저장된다
- `config` 응답에 `affiliations`·`participantTypes`(`[{id, ko, en}]`, 화면 순서), `benefits`(`[{ko, en, icon}]`, 0~5개 — 폼 머리 '사전등록 혜택' 상자, 0개면 숨김. `icon` 은 `doc`(사전 안내자료)·`gift`(경품·기념품)·`''`(별 모양)), `confirmMail`(true 면 완료 화면에 '확인 메일을 보냈어요' 문구)과 프로그램 항목 `id` 가 들어 있다. 캐시 키 `cfg:public:v4`
- `submit` 성공 뒤 `confirmMail` 이 true 면 신청 확인 메일을 보낸다(아래 '메일'). 메일이 실패해도 신청은 성공
- `src`: 유입 경로 `?src=` 값(`sms` | `qr` | `web` | 없으면 `direct`). 이 넷이 아니면 `direct` 로 저장
- `config` 에 `src` 를 붙이면 그날 그 유입경로의 방문수를 센다(없으면 세지 않음). 참가자 화면은 탭 세션의 첫 `config` 에만 `src` 를 붙인다(sessionStorage) — 방문 = 브라우저 탭 단위, 개인 식별 없음. 방문수는 캐시에 모았다가 시트에 더하는 근사치, 신청수는 신청 저장 때 바로 더해 정확
- 방문수 시트 반영(모두 api 프로젝트 스크립트 잠금 안): ① 방문이 들어왔을 때 마지막 반영이 60초(`API_VISIT_FLUSH_MS`)보다 오래됐으면 바로 ② `submit` 때 신청수와 같은 시트 쓰기로 ③ 매시간 트리거 `flushVisits`(조용해진 뒤 남은 꼬리). 방문이 이어지는 동안 관리자 화면 지연은 약 1분, 마지막 방문 뒤 조용하면 최대 1시간. 반영할 때마다 방문집계 탭 G1 에 시각을 남긴다
- `config` 응답은 30초 캐시(신청·수정·취소 때 비움). 마감·정원 판단은 `submit`·`update` 때 캐시 없이 다시 한다
- 같은 번호로 10분에 `submit` 5회를 넘으면 `RATE_LIMITED`. `resend` 는 같은 번호 1분에 1번만 실제로 보내고 응답은 언제나 `{sent:true}`(번호 존재·형식·횟수 초과를 드러내지 않음)
- `submit` 은 `hp` 가 비어 있지 않으면 저장 없이 `{receiptNo:"RF26-0000-0000", …, token:""}` 로 성공한 척한다(정상 응답과 같은 모양: `affiliation`·`participantType`·`email`·`programs` 포함)
- `update`·`cancel` 은 신청 상태가 `신청` 인 토큰만 받는다(취소된 건은 `INVALID_TOKEN`). 마감 뒤에도 수정·취소는 된다(모의 구현과 같음)
- `hp`: 허니팟 필드 값(사람은 항상 빈 문자열)
- 수정 링크: `{SITE}/?t={token}` — token 은 추측 불가능한 32자 이상 무작위 문자열
- 접수번호: `RF26-MMDD-NNNN` (MMDD = 신청일, NNNN = 전체 일련번호, 예 `RF26-1118-0042`)

## 시트 구조 (Apps Script 단계에서 생성)
시각은 모두 `2026-12-01T10:12:00+09:00` 꼴 문자열. 날짜·번호 열은 글자 서식(@)으로 만들어 자동 변환을 막는다. `api` 프로젝트 `setup()` 이 탭을 만든다.

**신청** 탭 (18열, 0부터):

| 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 접수번호 | 신청일시 | 수정일시 | 상태(신청/취소) | 이름 | 세부소속 | 휴대전화번호 | 참석일 | 개인정보동의시각 | 언어 | 유입경로 | 토큰 | 소속 | 이메일 | 세부프로그램 | 참여자유형 | 확인메일 | 리마인드메일 |

- '세부소속' = `org`, '소속' = affiliations id(예 `jbnu`), '참여자유형' = participantTypes id(예 `grad`), '참석일' = `day1`/`day2`/`both`/빈 칸(미정), '세부프로그램' = 프로그램 id 를 쉼표로(`d1-1,d1-3,d2-2`)
- '확인메일'·'리마인드메일' = 보낸 시각(+09:00) | `ERR ` + 짧은 이유(80자까지) | `SKIP`(이메일 없음·확인 메일 꺼짐) | 빈 칸(아직). 이 두 칸은 api 프로젝트 메일 코드만 쓴다(신청 수정·취소·파기는 메일 칸 앞 16열까지만 다시 쓴다)
- 예전 머리행(피드백 2 의 15열, 그보다 옛 12열 — 5열 '소속', 12열 '소속구분')이면 `setup()` 이 머리행 전체를 새 18열로 덮어쓴다(데이터 행은 그대로). 여러 번 실행해도 안전
- 운영 중 이 탭의 행을 지우거나 정렬하지 않는다(보기 정렬은 필터 보기). 상태를 시트에서 직접 바꾸면 변경이력이 남지 않아 일별 누적이 어긋난다
**변경이력**: 일시 | 접수번호 | 변경자(본인/관리자 이메일) | 구분(수정/취소/복원) | 변경 전 | 변경 후 — 변경 전·후는 바뀐 항목만 담은 JSON(`name`·`affiliation`·`participantType`·`org`·`phone`·`email`·`day`·`programs`). 번호는 가린 값(`010-****-5678`), 이메일도 가린 값(`ab***@example.com`, @ 앞 2자만), 세부 프로그램은 쉼표 문자열, 참석일 미정은 `미정`
**설정** (항목 | 값 | 설명): `open`, `closeAt`, `showSpeakers`, `capacity_day1`, `capacity_day2`(비우면 정원 없음), `tagline`·`affiliations`(소속 목록 `[{id, ko, en}]`)·`participantTypes`(참여자 유형 목록 `[{id, ko, en}]`)·`benefits`(사전등록 혜택 `[{ko, en, icon}]` — `icon` 칸이 없는 예전 값은 국문이 기본 문구와 같으면 기본 아이콘)·`program_day1`·`program_day2`(제목·날짜)·`contact`(JSON), `privacyUrl`, `confirmMail`(true/false), `dailyNotes`(관리자 일별 현황 메모 JSON `{"2026-12-01":"접수 오픈"}`)
- 관리자 전용(참가자 `config` 에 안 나감): `dailyNotes`, `reminderAt`(리마인드 발송 시각 +09:00 ISO, 빈 값 = 예약 없음), `materialsUrl`(리마인드 메일에 넣을 행사 자료 링크, 빈 값 또는 `https://…`), `_mailStatus`(메일 현황 JSON `{quota, checkedAt, lastRunAt, lastError}` — api 프로젝트 `mailJobs`·`testMail` 이 이 한 행만 고쳐 쓴다. 손대지 않는다)
- 목록 항목이 없거나 비면 기본값(`benefits` 는 빈 배열 `[]` 이면 그대로 0개). id 는 신청 데이터·집계 기준이라 바꾸지 않는다
- `setup()` 이전: `affiliations` 가 피드백 2 기본값(id 가 정확히 `group,grad,prof,student,external`)이면 새 기본값(`jbnu`·`external`)으로 바꾸고, `participantTypes`·`benefits`·`confirmMail`·`reminderAt`·`materialsUrl` 행이 없으면 기본값으로 붙인다
**프로그램**: 날짜(day1/day2) | 시간 | 국문 | 영문 | 장소 | 장소(영문) | 강조(TRUE/FALSE) | 연사 | ID — 한 항목 한 행, 행 순서 = 화면 순서
- ID = 세부 프로그램 선택·집계 기준. 한 번 정하면 이름을 바꿔도 유지. 기본 `d1-1`~`d1-3`, `d2-1`~`d2-3`. 새 항목은 `d1-`/`d2-` + 무작위 base36 4~6자(관리자 저장 때 서버가 채움)
- ID 칸이 비어 있으면 읽을 때 그날 안 순서로 `d1-1`, `d1-2`… 를 쓴다. 옛 8열 시트는 `setup()` 이 `ID` 머리를 붙이고 빈 ID 칸을 같은 값으로 채운다
**관리자로그**: 일시 | 이메일 | 행위(로그인/내보내기/수정/설정변경/파기) | 상세 — 상세는 JSON(`name`, 내보내기면 `kind`·`filterText`·`count`, 설정변경이면 `changes`, 수정이면 `receiptNo`·`detail`)
**방문집계**: 날짜 | 유입경로 | 방문수 | 신청수 — 개인 정보 없이 날짜·경로별 숫자만. 신청수는 취소 포함 접수 건수. F1 = `방문수 마지막 반영`, G1 = 그 시각(+09:00, 글자 서식). 관리자(admin 프로젝트)는 api 프로젝트의 캐시·스크립트 속성을 읽지 못하고 `설정` 탭은 관리자 설정 저장이 통째로 다시 쓰므로, api 프로젝트만 쓰는 이 탭에 둔다

## 관리자 API (Apps Script `google.script.run`, 모든 함수가 허용 명단 확인)
모든 함수는 예외를 던지지 않고 `{ok:true, data}` / `{ok:false, code, message, fields?}` 를 돌려준다. `data` 는 `admin/js/api.js` 모의 구현이 resolve 하는 값과 같은 모양(Date 없음, 시각은 +09:00 문자열). 오류 코드: `FORBIDDEN`(허용 명단 밖), `NOT_FOUND`, `VALIDATION`, `DUPLICATE`, `CANCELED`, `DAY_FULL`, `SERVER`
허용 명단 = 스크립트 속성 `ADMIN_EMAILS`(쉼표 구분, 대소문자 무시, `a@x.com:운영팀` 처럼 화면 이름을 붙일 수 있음. 없으면 @ 앞부분)

`adminWhoAmI()`, `adminGetSummary()`, `adminList({q, day, status, aff, ptype, program, sort})`, `adminUpdate(receiptNo, patch)`, `adminCancel(receiptNo)`, `adminRestore(receiptNo)`, `adminHistory(receiptNo)`, `adminGetConfig()`, `adminSaveConfig(cfg)`, `adminLogExport(kind, filter)`, `adminExportLog()`, `adminConfigLog()`, `adminAccessLog()`, `adminReportList()`, `adminReportMake()`, `adminReportData(at, kind)`
화면 개발 단계에서는 `admin/js/api.js` 모의 구현 사용.

- `adminGetSummary()` `daily[]` 날짜 범위: 첫 신청·처리일 ~ max(마지막 처리일, min(오늘, 마감일)), 빈 날은 0. `note` 는 설정 탭 `dailyNotes`
- `adminGetSummary()` 집계 기준: `total` = 유효 신청(상태 신청), `canceled` = 상태 취소, `createdTotal` = 신청일 기준 전체(= total + canceled). `daily[]` = `{date, count(신청일 기준 신규, 이후 취소 포함), canceled·restored(처리일 기준), cumulative(그날 끝 기준 유효 신청, 마지막 값 = total), note}`
- `adminGetSummary()` 방문·신청 전환(방문집계 탭 전체 날짜 합, 개인 식별 없음): `visits` / `visitSubmits` = `{sms, qr, web, direct, total}`(모르는 경로는 direct), `conversion` = 같은 키로 신청 ÷ 방문(소수 넷째 자리, 방문 0 이면 `null`), `visitsDaily` = `[{date, visits, submits}]` 날짜순(행이 있는 날만), `visitsUpdatedAt` = 방문수 마지막 반영 시각(+09:00, 없으면 `null`). 방문은 시트에 반영된 것까지만 보이고, 신청(`visitSubmits`)은 취소 포함이라 `bySrc`(유효 신청)와 다를 수 있다. 반영 시점 차이로 날짜별·경로별 전환율이 잠깐 100% 를 넘을 수 있다
- `adminGetSummary()` 참석일: `byDay` = `{day1, day2, both, none}`(none = 참석일 미정), `total` = 넷의 합. `perDate` = `{d22: day1+both, d23: day2+both}` — 미정은 어느 날에도 세지 않는다
- `adminGetSummary()` 소속·참여자 유형·세부 프로그램(유효 신청 기준): `byAff` = `{[소속 id]: n, _other: n}`, `byType` = `{[참여자 유형 id]: n, _other: n}` — 설정의 항목은 0 이어도 나오고, 설정에 없는 id·빈 값은 `_other`. `byProgram` = `[{id, day:"day1"|"day2", ko, en, count}]` 설정 items 순서(22일 먼저). 설정에서 지워진 id 로 신청된 건은 `{id, day(d2- 로 시작하면 day2, 아니면 day1), ko:id, en:id, count, removed:true}` 로 id 순으로 뒤에 붙인다
- `adminGetSummary()` `mail` = `{confirmMail, confirmSent, confirmFailed, confirmPending, reminderAt, reminderSent, reminderPending, materialsUrl, quota, quotaCheckedAt, lastRunAt, lastError}` — 유효 신청 기준. Sent = 보낸 시각이 찍힌 건, Failed = `ERR`, Pending = 이메일이 있고 칸이 빈 건(`SKIP` 은 어디에도 안 셈). `quota`(남은 하루 메일 한도)·`quotaCheckedAt`·`lastRunAt`·`lastError` 는 설정 탭 `_mailStatus` 값, 아직 없으면 `null`
- 목록·내보내기 행(`publicRow`)에 `affiliation`, `participantType`(id), `email`(원문 — 자료 발송용), `day`(`''` = 미정), `programs`(id 배열), `mailConfirm`·`mailReminder`(메일 칸 값 그대로)가 있다. 내보내기 파일(CSV·엑셀·명찰·통계)은 화면(`admin/js/admin.js`)이 이 행과 설정으로 만든다
- `adminList` 필터 `day`(`all`|`day1`|`day2`|`both`|`none`(미정)|`d22`(day1+both)|`d23`(day2+both)), `aff`(소속 id), `ptype`(참여자 유형 id), `program`(세부 프로그램 id) — `''` = 전체. 검색어 `q` 는 이름·세부 소속·접수번호·이메일에 걸린다. 참석일 정렬에서 미정은 맨 뒤
- `adminUpdate(receiptNo, patch)` patch: `{name?, affiliation?, participantType?, org?, phone?, email?, day?, programs?}` — 참가자와 같은 검증(단, 프로그램 하나 이상 규칙은 없다 — 예전 미정 신청을 고칠 수 있게). 없는 항목은 기존 값 유지. `day` 는 `''`(미정) 도 된다. `programs` 를 보내면 (새) 참석일 기준으로 검사하고(틀리면 `fields.programs`), 참석일만 바꾸면 기존 프로그램 중 새 참석일에 맞는 것만 남긴다(미정이면 모두 비움). 관리자는 정원과 무관하게 참석일을 바꿀 수 있다
- `adminRestore` 정원 확인: 22일 = day1·both, 23일 = day2·both 만. 미정 신청은 정원과 무관하게 복원된다
- `adminGetConfig()` / `adminSaveConfig(cfg)` 응답은 참가자 설정에 관리자 전용 `reminderAt`·`materialsUrl` 을 더한 모양(`_mailStatus`·`dailyNotes` 는 빠짐)
- `adminSaveConfig(cfg)` 검증 — 틀리면 `VALIDATION` + `fields.<항목>`. 항목을 빼고 보내면 지금 값 유지
  - `affiliations`·`participantTypes`: 각각 1~20개, id `^[a-z0-9_-]{1,20}$` 고유(`_other` 는 집계용이라 쓸 수 없음), 국문 이름 1~30자, 영문 0~60자
  - `benefits`: 0~5개, 국문 1~80자, 영문 0~160자, `icon` 은 `doc`·`gift`·`''`(없으면 `''`)
  - `confirmMail`: true/false
  - `reminderAt`: `''` 또는 날짜로 읽히는 문자열 — `+09:00` ISO 로 맞춰 저장
  - `materialsUrl`: `''` 또는 `https://` 로 시작하는 500자 이내(공백 없음)
  - 프로그램 항목 id 가 비면 채우고, 겹치거나 형식(`^[A-Za-z0-9_-]{1,30}$`)이 틀리면 `fields.program`
- 설정변경 기록 문장(`admin/js/api.js` 모의와 같음): `소속: 추가 … · 삭제 … · 이름 수정 A → B · 순서 변경`, `참여자 유형: …`(같은 꼴), `사전등록 혜택 문구: 2개 → 1개` / `사전등록 혜택 문구: 내용 수정`, `신청 확인 메일: 켜짐 → 꺼짐`, `리마인드 메일 예약: 없음 → 2026.12.21 10:00`, `행사 자료 링크: 없음 → 넣음` / `수정` / `지움`
- 개인정보 파기(`purgePersonalData`, 편집기 실행)는 이름·세부 소속·휴대전화번호·이메일·토큰을 비우고 변경이력의 같은 항목도 지운다. 참석일·상태·소속·참여자 유형·세부 프로그램·메일 칸은 통계용으로 남긴다
- `adminList` 검색어가 숫자·하이픈·공백뿐이면 전화번호로 본다: 4자리는 뒷자리 일치, 5자리 이상은 부분 일치(`010-1234-5678`, `1234-5678`)
- `adminLogExport` kind: `xlsx` | `csv` | `badge`(취소 제외 행만) | `stats` | `statsXlsx`(행 없음, 기록만)
- `adminExportLog()` / `adminConfigLog()` / `adminAccessLog()`: 관리자로그 시트에서 행위가 각각 내보내기 / 설정변경 / 로그인인 행, 최근 순. 설정변경 행은 `changes`(사람이 읽는 변경 요약 문장 배열)를 가진다. 로그인 기록은 Apps Script 진입(`doGet`) 때 남긴다
- 모의 전용: 주소에 `?mockFail=summary,list,export,config` 를 붙이면 해당 호출이 실패해 오류 화면을 확인할 수 있다

## 메일 (api 프로젝트)
api 웹앱은 배포한 계정으로 실행되므로 그 계정 이름으로 보낸다. 경로(2026-12-04): **Gmail API**(고급 서비스 `Gmail`, 권한 `gmail.send`)를 먼저 쓰고, 최근 24시간 400통이 차면 **`MailApp`**(권한 `script.send_mail`)으로 50통 더, 둘 다 차면 기다렸다 다음 실행 때 이어서 보낸다(합 450통 — 개인 Gmail 계정 한도 약 500통 아래). Gmail API 발송은 MailApp 하루 100명 한도에서 빠지지 않는다(시험으로 확인). Gmail API 가 실패하면 MailApp 50통 안에서 다시 보낸다. 센 기록은 스크립트 속성 `MAIL_SENT_LOG`(분 단위 개수, 24시간 지난 칸은 지움)에 스크립트 잠금 안에서 남긴다. 관리자 웹앱은 접속한 사용자로 실행되므로 메일을 보내지 않는다. 보내는 이름 `2026 JBNU 리서치페어 위크` / `2026 JBNU Research Fair Week`(신청 언어), 설정 `contact.email` 이 있으면 회신 주소(replyTo)
- **신청 확인 메일**: `submit` 저장 뒤 잠금 밖에서 바로 보내고 결과를 '확인메일' 칸에 남긴다(보낸 시각 / `ERR …` / `confirmMail` 이 꺼져 있으면 `SKIP`). 실패해도 신청은 성공
- **매시간 트리거 `mailJobs`**(`installTriggers` 가 만든다)
  1. 확인 메일 재시도: 상태 신청 · 이메일 있음 · 확인메일 칸이 빈 칸이거나 `ERR` · 신청일시가 3일 이내인 건. 방금(10분 안) 들어온 신청은 `submit` 이 보내는 중일 수 있어 다음 차례로 미룬다. `confirmMail` 이 꺼져 있으면 건너뜀
  2. 리마인드: `reminderAt` 이 있고 `reminderAt` ≤ 지금 < 2026-12-23 18:00(KST) 이면 상태 신청 · 이메일 있음 · 리마인드메일 칸이 빈 건에 보낸다(`ERR` 은 다시 보내지 않음)
  3. 최근 24시간 한도(Gmail API 400 + MailApp 50)가 차거나 4분이 지나면 멈추고 다음 실행 때 이어서 한다. `quota` = 지금 더 보낼 수 있는 수(Gmail API 남은 수 + MailApp 남은 수). 결과는 20통마다 몰아서 시트에 쓴다. 끝나면 설정 탭 `_mailStatus` 한 행만 `{quota, checkedAt, lastRunAt, lastError}` 로 고쳐 쓴다(한도로 멈췄으면 `lastError` 에 그 사실)
- 편집기용 `testMail()`: 실행한 계정 주소로 확인 메일·리마인드 메일 예시 두 통을 보내고 남은 하루 한도를 로그에 남긴다(`_mailStatus` 의 `quota`·`checkedAt` 도 고침). 신청 탭은 건드리지 않는다. `setup()` 은 메일을 보내지 않는다
- 제목: 확인 `[2026 JBNU 리서치페어 위크] 참가 신청이 접수됐어요 (RF26-…)` / `[2026 JBNU Research Fair Week] Registration confirmed (RF26-…)`, 리마인드 `[2026 JBNU 리서치페어 위크] 행사 안내 — 12월 22일(화)~23일(수) 전북대학교 진수당` / `[2026 JBNU Research Fair Week] See you on Dec 22–23 at Jinsudang, JBNU`
- 본문(HTML + 일반 텍스트, 신청 언어): 인사 → 접수번호 → 신청 내용(이름, 소속 · 세부 소속, 참여자 유형, 참석일 — 미정이면 '미정 — 정해지면 아래 링크에서 고를 수 있어요', 참석 프로그램 — 없으면 '선택 안 함') → 일시·장소 → (리마인드이고 `materialsUrl` 이 있으면) 행사 자료 보기 → 신청 내용 확인·수정·취소 링크(`{SITE_URL}/?t={token}`) → 문의(`contact`, 없으면 생략). 사전등록 혜택은 넣지 않는다(접수 페이지에만, 2026-12-04). HTML(2026-12-04 디자인)은 표 배치·인라인 스타일: 진수당 머리 그림(`{접수 페이지}/assets/mail-header.jpg`) → 흰 카드(접수번호 분홍 상자, 신청 내용 표, 빨간 버튼) → 꼬리(전북대 로고·문의). 강조색 `#C62931`, 사용자 값은 모두 HTML 이스케이프

## 현황 보고 (2026-12-07, `gas/shared/Report.gs`)
- 매일 10:00 · 17:00(KST) 회차마다 **그 시각의 유효 신청**을 '현황보고' 탭에 한 줄로 남긴다. 첫 회차 12/1 17:00, 마지막 12/23 17:00. 탭은 처음 쓸 때 만든다(글자 서식)
- api 프로젝트 `reportJobs`(5분마다 트리거, `installTriggers` 가 만든다)가 지난 회차 중 없는 것을 모두 만든다. 정시 2시간 안이면 구분 `정기`, 늦으면 `소급`(처음 켰을 때 12/1 부터 소급). 같은 회차는 두 번 만들지 않는다(api 스크립트 잠금 안에서 다시 확인)
- 그 시각의 상태 = 지금 신청 행에서 그 시각 **뒤**의 변경이력을 최근 것부터 되돌린 것: 취소 → 신청, 복원 → 취소, 수정 → 변경 전 참석일(`미정` → 빈 값)·세부 프로그램·참여자 유형. 그 뒤 신청한 건은 뺀다. 그래서 트리거가 몇 분 늦게 돌아도 정시 기준이다
- 탭 열: 기준시각 | 구분(정기/소급/수시) | 만든시각 | 만든사람(`자동` 또는 관리자 이메일) | 유효신청 | 집계 JSON `{total, days:{day1,day2,both,none}, programs:{id:n}, noProgram, types:{id:n}}` | 명단1~4 — `[[접수번호, 참석일, '세부1|세부2', 참여자유형], …]` JSON 을 45,000자씩(약 3,900명까지). 이름·연락처는 넣지 않는다(파기 뒤에도 남기는 통계 칸과 같은 범위라 `purgePersonalData` 는 이 탭을 건드리지 않는다)
- `adminReportList()` = `[{at, kind, madeAt, by, total, label, prevAt, diff, todayNew}]` 최근 순. `label` 예 `12.08(화) 10:00 시점` / `12.08(화) 14:23 수시`. `diff`·`todayNew` 는 **사람 기준**(2026-12-08): 같은 휴대전화번호로 예전에 신청한 적이 있는 건(취소 후 재신청)은 새 사람으로 세지 않는다. `todayNew` = 그 시각 유효 신청 중 그날 접수된 그 번호의 첫 신청, `diff` = 직전 정기 회차(정기·소급 중 바로 앞) 뒤 처음 신청해 지금 유효한 사람 − 직전 회차에 유효했는데 지금은 그 번호로 유효 신청이 없는 사람(첫 회차는 `null`). `total`(유효 신청 건수)은 그대로. 번호는 서버 안에서만 비교한다(`reportPeopleStats_`)
- `adminReportMake()` = 지금 시각 `수시` 줄을 만들고 목록 항목 하나를 돌려준다. 1분 안에 다시 부르면 방금 것을 돌려준다(admin 스크립트 잠금)
- `adminReportData(at, kind)` = `{report, prev, stats:{todayNew, diff}, trend:[{at, kind, total, summary}], people:[{receiptNo, createdAt, name, affiliation, org, day, programs, participantType}], programs:[{id, day, time, ko, place}], participantTypes, affiliations, entry}`. `people` 은 신청일시 순, 이름·세부 소속·소속·신청일시는 **내려받는 지금** 신청 행 값(파기 뒤면 빈 값), 연락처 없음. `trend` = 그 회차까지의 정기·소급 회차(+ 수시면 맨 끝에 그 줄). 관리자로그에 `내보내기` kind `report` 를 남기고, 못 남기면 자료를 주지 않는다. 없는 회차 → `NOT_FOUND`
- 엑셀은 관리자 화면 `admin/js/report-xlsx.js` 가 만든다(ExcelJS 4.4.0 을 내려받기 때 cdnjs 에서 불러옴, 2026-12-07 승인 양식): 요약(A4 1장 — 전체 접수·직전 대비·오늘 신규·날짜별 예정, 참석일, 프로그램별 인원과 직전 대비, 많이 고른 조합 상위 5개(5·6위 동점이면 그 묶음은 '그 밖의 조합'), 참여자 유형 × 프로그램) · 프로그램 조합(2026-12-08 — 프로그램을 하나 이상 고른 조합 모두(프로그램 6개 이하일 때, 0명은 흐리게). 아무것도 안 고른 예전 미정 신청은 이 시트에서 빼고 머리글에 '유효 신청 N명 중 프로그램을 고른 M명'으로 적는다. ●·선택 수·인원·순위(동점 같은 순위), 합계 = M. 비고 칸과 요약의 '같은 시간 두 프로그램' 안내 줄은 2026-12-08 고객 피드백으로 없앴다) · 신청자별 프로그램(●, 연락처 없음) · 시점별 추이. 파일 이름 `RFW2026_현황보고_YYYYMMDD-HHMM[_수시].xlsx`

## 문자 · 만족도 조사 (2026-12-09, `gas/shared/Survey.gs` · `gas/api/Sms.gs`)
- 발송은 api 프로젝트만 한다(솔라피 `POST /messages/v4/send-many/detail`, HMAC-SHA256 인증). 스크립트 속성 `SMS_PROVIDER=solapi` · `SOLAPI_API_KEY` · `SOLAPI_API_SECRET` · `SMS_SENDER`(등록 발신번호) 가 모두 있어야 '연동'. 없으면 신청 확인 문자는 로그만, 자동 작업은 아무것도 하지 않는다. 단문(90바이트 이하) SMS, 넘으면 LMS 로 형식을 정해 보낸다
- 설정 `sms`(관리자 전용) = `{confirm, noticeAt, surveyAt:{day1, day2}, surveyCloseAt}` 기본 `true` · 12/19 18:00 · 12/22 17:00 · 12/23 17:00 · 12/26 23:59. 공개 config 에는 나가지 않는다. `_smsStatus` = `{ready, balance, lastRunAt, lastError}` (smsJobs 가 기록)
- 신청 직후 확인 문자(`sms.confirm`) · 수정 링크 재발송(`resend`)은 요청 처리 중에 한 통씩. 참가 페이지는 바꾸지 않는다(`RFW_SMS_ENABLED=false` 그대로 — 완료 화면 문자 안내와 '다시 받기' 버튼은 숨김 유지)
- `smsJobs`(5분마다): ① 행사 안내 문자 — `noticeAt` ≤ 지금 < 12/23 18:00, 참석일 있는 유효 신청 중 '문자발송' 탭에 notice 기록이 없는 사람 ② 만족도 첫 발송 — `surveyAt[day]` ≤ 지금 ≤ 마감, 그날(또는 양일) 유효 신청자의 대상 줄을 만들고(코드 6자) 개인 링크 `{SITE_URL}/s/{코드}` 를 보냄 ③ 관리자 재발송 요청('문자요청' 탭 `대기`) — 응답 안 한 대상에게 같은 링크. 솔라피 요청 자체가 실패하면 기록하지 않고 다음 실행 때 다시, 번호별 실패는 기록하고 다시 보내지 않는다
- 탭: 문자발송(일시·종류·접수번호·결과·형식, 번호 없음) · 만족도대상(코드·접수번호·날짜·언어·발송·재발송·응답 Y) · 만족도응답(날짜·언어·답만 — 코드·접수번호·시각 없음 → 익명) · 문자요청(요청시각·요청자·종류·날짜·상태·처리시각·건수)
- 참가자 API: `survey {c}` → `{day, lang, title, questions, programs:[{id,label}], scale, closeAt, done, closed}`, `surveySubmit {c, a:{q1, q2:{id: 1~5 | 0(참석 안 함)}, q3, q4}}` → `{done:true}`. 한 코드에 한 번(`DONE`), 마감 뒤 `CLOSED`, 없는 코드 `INVALID_TOKEN`. 문항은 `SURVEY_DEF`(1일차 토크콘서트·BK21 브릿지 포럼, 2일차 R&I 컨퍼런스·성과공유회·로비 프로그램). 설문 화면 `web/survey.html`(`_redirects` 가 `/s/*` 를 이 파일로)
- 관리자 API: `adminSurveyStatus()` = `{sms:{status, confirm, link, notice, surveyCloseAt}, days:[{day, scheduledAt, targets, made, sent, failed, responded, lastSentAt, nonResponders, resend:{ok, reason, pending, count, estCost}, requests}]}`, `adminSurveyResend(day)` = 요청을 남김(마지막 발송 3시간 뒤 · 08~21시 · 마감 전 · 대기 요청 없음일 때만), `adminSurveyResults(day)` = 익명 응답 + 문항(내보내기 기록 kind `survey`). 결과 엑셀은 `admin/js/report-xlsx.js` `buildSurvey`

## 집계 규칙
- 날짜별 예상 인원: 22일 = day1 + both, 23일 = day2 + both (취소 제외, 참석일 미정은 어느 날에도 안 셈)
- 정원이 있으면 남은 자리 = 정원 − 해당 날짜 예상 인원, 0 이하이면 그 날짜가 포함된 선택지를 '마감'. 참석일 미정 신청은 정원이 다 차도 받는다
