/* 행사 설정 기본값 (모의 데이터)
   실제 운영에서는 GET /config 응답으로 대체된다 — 관리자 화면 '설정'에서 수정하는 값과 같은 구조.
   세부 프로그램 시간·장소·연사는 확정 전이므로 코드에 박지 말고 이 구조로만 다룬다. */

/* 확인 문자 연동 여부. false 이면 완료 화면의 '확인 문자를 보냈어요' 안내와 '수정 링크 다시 받기'를 숨긴다.
   문자 업체·발신번호가 정해져 Apps Script 에 연동되면 true 로 바꾼다. */
window.RFW_SMS_ENABLED = false;

/* 접수 API 주소 (Cloudflare Worker, docs/deploy-worker.md)
   운영 주소(rfw2026.pages.dev)에서 열릴 때만 실제 Worker 를 부른다.
   그 밖의 주소(GitHub Pages 시안, localhost)는 모의 API — ?mock=reset|closed|full, ?t=demo-token 으로 확인.
   실제 모드에서는 서버 설정이 아래 기본값 위에 덮어써지고, 서버 설정을 못 받으면 아래 값을 그대로 쓴다. */
window.RFW_LIVE_HOSTS = ["rfw2026.pages.dev"];
window.RFW_API_BASE = window.RFW_LIVE_HOSTS.indexOf(location.hostname) >= 0
  ? "https://rfw-api.rfw2026.workers.dev/"
  : "";

window.RFW_CONFIG = {
  open: true,                                   // 접수 열기/닫기 (관리자 설정)
  closeAt: "2026-12-19T18:00:00+09:00",         // 사전 접수 마감 — 이후 자동으로 마감 안내
  showSpeakers: false,                          // 연사 이름 노출 (기본 숨김)
  tagline: {                                    // (안) 고객사 확정 필요
    ko: [
      [{ t: "4단계", em: true }, { t: "의 " }, { t: "성과", em: true }],
      [{ t: "5단계", em: true }, { t: "의 " }, { t: "미래", em: true }, { t: "로 " }, { t: "잇다", em: true }]
    ],
    en: "From Phase 4 to Phase 5"
  },
  // 참석일 — 저장값 '' (미정) | day1 | day2 | both. 신청 폼은 22일·23일 토글 두 개(둘 다 = both, 안 고르면 '').
  // 정원은 날짜별(day1·day2)로 본다. both 의 remaining 은 두 날 중 적은 쪽. capacity: null 이면 정원 없음.
  // remaining: 서버가 계산해 내려주는 남은 자리(정원 있을 때만). 0이면 '마감'.
  days: [
    { value: "day1", capacity: null, remaining: null },
    { value: "day2", capacity: null, remaining: null },
    { value: "both", capacity: null, remaining: null }
  ],
  // 소속 — 순서 = 화면 순서. 관리자 '설정'에서 수정. id 는 저장값이라 바꾸지 않는다.
  affiliations: [
    { id: "jbnu", ko: "전북대학교", en: "Jeonbuk National University" },
    { id: "external", ko: "외부기관", en: "External Organization" }
  ],
  // 참여자 유형 — 순서 = 화면 순서. id 는 저장값이라 바꾸지 않는다.
  participantTypes: [
    { id: "faculty", ko: "교수·교원", en: "Faculty" },
    { id: "researcher", ko: "연구원", en: "Researcher" },
    { id: "grad", ko: "대학원생(석사·박사)", en: "Graduate Student (Master's/PhD)" },
    { id: "postdoc", ko: "박사후연구원", en: "Postdoctoral Researcher" },
    { id: "undergrad", ko: "학부생", en: "Undergraduate Student" },
    { id: "other", ko: "기타", en: "Other" }
  ],
  // 사전등록 혜택 — 폼 머리 강조 상자(0개면 숨김), 0~5개. 문구 확정 전 기본값 — 관리자 '설정'에서 수정
  // icon: 'doc'(사전 안내자료) · 'gift'(경품·기념품) · ''(기본 별 모양) — 피드백 4
  benefits: [
    { ko: "신청하시면 행사 전에 행사 관련 자료를 이메일로 보내 드려요.", en: "We'll email you the event materials before the event.", icon: "doc" },
    { ko: "사전 등록 후 현장 참석자 대상 기념품 제공", en: "Souvenirs for pre-registered attendees on site", icon: "gift" }
  ],
  confirmMail: true,                            // 신청 확인 메일 자동 발송 (관리자 설정) — 완료 화면 안내 문구가 달라진다
  // 이틀 프로그램 안내 (확정 전). 신청 폼의 '참석할 프로그램' 카드도 이 items 를 그대로 쓴다.
  // id: 세부 프로그램 저장·집계 기준 — 한 번 정해지면 이름을 바꿔도 유지(새 항목은 d1-/d2- + 무작위 4~6자)
  // 2026-12-01 키비주얼(refs/키비주얼 확정.png) 기준: 22일 BK21 BRIDGE FORUM(국문 'BK21 성과공유회'), 23일 JBNU Research & Innovation Conference(국문 '리서치 컨퍼런스').
  // 운영 값은 시트(관리자 '설정')에 있다 — 여기는 모의 모드·새 시트의 기본값.
  program: {
    day1: {
      ko: { title: "BK21 성과공유회", subtitle: "BK21 성과공유 및 5단계 사업 준비", date: "12. 22.", dow: "Tue" },
      en: { title: "BK21 BRIDGE FORUM", subtitle: "BK21 Achievements & Preparing for Phase 5", date: "12. 22.", dow: "Tue" },
      items: [
        { id: "d1-1", time: "", ko: "BK21 4단계 성과공유·운영사례", en: "BK21 Phase 4 Achievements & Operating Cases", place: "진수당", placeEn: "Jinsudang", highlight: false, speaker: "" },
        { id: "d1-2", time: "", ko: "교내·외 교육연구단(팀)의 준비 및 선정 경험과 운영 노하우 공유", en: "Research Groups (Teams) Share Preparation, Selection & Operating Know-how", place: "진수당", placeEn: "Jinsudang", highlight: false, speaker: "" },
        { id: "d1-3", time: "", ko: "BK21 5단계 추진 방향·동향 안내", en: "BK21 Phase 5 Direction & Trends", place: "진수당", placeEn: "Jinsudang", highlight: false, speaker: "" },
        { id: "d1-4", time: "", ko: "BK21 발전 방향 모색 패널토론", en: "Panel Discussion on the Future of BK21", place: "진수당", placeEn: "Jinsudang", highlight: false, speaker: "" }
      ]
    },
    day2: {
      ko: { title: "리서치 컨퍼런스", subtitle: "대학 연구성과 확산 및 연구자 교류", date: "12. 23.", dow: "Wed" },
      en: { title: "JBNU Research & Innovation Conference", subtitle: "Sharing University Research & Researcher Exchange", date: "12. 23.", dow: "Wed" },
      items: [
        { id: "d2-1", time: "", ko: "대학 연구역량·우수 연구성과 및 확산 콘퍼런스", en: "Conference on University Research Capacity & Outstanding Achievements", place: "진수당", placeEn: "Jinsudang", highlight: false, speaker: "" },
        { id: "d2-2", time: "", ko: "BK21 교육연구단(팀) 우수 성과 시상식", en: "BK21 Research Group (Team) Excellence Awards", place: "진수당", placeEn: "Jinsudang", highlight: false, speaker: "" },
        { id: "d2-3", time: "", ko: "연구자 간 네트워킹·교류", en: "Researcher Networking", place: "진수당", placeEn: "Jinsudang", highlight: false, speaker: "" },
        { id: "d2-4", time: "", ko: "폐회 및 기념 촬영", en: "Closing & Group Photo", place: "진수당", placeEn: "Jinsudang", highlight: false, speaker: "" }
      ]
    }
  },
  contact: { phone: "02-516-2130", email: "" },   // 운영사무국 (2026-12-02 팀장 피드백) — 비어 있으면 '추후 안내'
  privacyUrl: "#privacy"
};
