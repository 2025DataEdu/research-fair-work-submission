/* 화면 문구 — 한국어는 명세서 4장 '고객사 양식' 원문을 글자 하나까지 그대로 쓴다.
   ⚠ ko 의 form/intro/days 문구는 수정 금지 (검수 기준: 원문과 글자 단위 일치). 바꾸려면 고객사 승인 필요.
   2026-11-25 고객사 피드백(소속·참여자 유형 분리, 혜택 안내, 참석일 선택 항목화) 반영본 기준.
   (2026-11-19 피드백 2 의 이메일 문구 포함 — 요청 원문 그대로)
   말투: '…해 주세요 / …했어요'. 버튼은 눌렀을 때 일어나는 일 그대로. */
window.RFW_I18N = {
  ko: {
    topbar: { brand: "전북대학교", langGroup: "언어 선택 / Language" },

    hero: {
      // 제목 3줄 — 2026-12-01 키비주얼식(사용자 확정): 빨강 연도·기관 → 가장 큰 국문 행사명 → 가는 영문 행사명.
      // 큰 제목은 키비주얼 로고처럼 '리서치 페어 위크'(띄어 씀). 본문·신청서 제목의 공식 명칭('리서치페어 위크')은 고객사 확인 전까지 그대로
      kicker: "2026 JBNU",          // 2026-12-02 고객 피드백: 행사명 '2026 JBNU 리서치페어 위크'
      main: "리서치페어 위크",
      dateStart: { y: "2026.", md: "12. 22.", dow: "Tue" },
      dateEnd: { md: "12. 23.", dow: "Wed" },
      place: "전북대학교 진수당",
      slogan: "Bridge to JeonbuK NU : From Phase 4 to Phase 5"
    },

    // ── 4장 양식 원문 (수정 금지) ──
    intro: {
      title: "2026 JBNU 리서치페어 위크 참가 신청",
      body: "전북대학교의 연구성과를 나누고 대학과 지역의 미래 발전 방향을 함께 모색하는 2026 JBNU 리서치페어 위크에 여러분을 초대합니다. 대학원생과 연구자의 발표를 통해 BK21 4단계의 성과를 살펴보고, 이를 바탕으로 5단계의 추진 과제와 지역 기업·연구기관과의 새로운 협력 기회를 논의합니다.",
      schedule: "▪일정 : 2026년 12월 22일(화)~23일(수)",
      venue: "▪장소 : 전북대학교 진수당(77주년기념홀, 글로컬홀)",
      more: "더 보기",   // 피드백 3 — 휴대폰에서 소개 문단 펼치기
      less: "접기",
      benefitsJump: "사전등록 혜택 보기"   // 피드백 4 — 1단 화면(≤900px) 히어로에서 폼 머리 혜택 상자로
    },
    form: {
      lead: "참가를 희망하시는 분은 아래 항목을 작성해 주세요.",
      benefitsTitle: "사전등록 혜택",   // 피드백 3 — 폼 머리 혜택 상자 (목록은 설정 benefits)
      name: { label: "이름", hint: "성함을 입력해 주세요.", error: "이름을 입력해 주세요." },
      // 피드백 3 — 소속(칩) + 세부 소속(입력). placeholder 는 고른 소속 id 에 따라 바뀐다(안 골랐거나 모르는 id 면 비움)
      affiliation: { label: "소속", error: "소속을 선택해 주세요." },
      org: {
        label: "세부 소속", hint: "소속 학교·학과 또는 기관·부서명을 입력해 주세요.", error: "세부 소속을 입력해 주세요.",
        placeholder: { jbnu: "예시) 컴퓨터공학과", external: "예시) ○○연구원 연구기획팀" }
      },
      participantType: { label: "참여자 유형", error: "참여자 유형을 선택해 주세요." },
      // 2026-12-02 소속 사업단(BK21·G-LAMP) 인원 집계 — 여러 개 선택, '해당 없음'은 단독
      projects: { label: "소속 사업단", hint: "소속된 사업단을 모두 골라 주세요.", none: "해당 없음", error: "소속 사업단을 골라 주세요." },
      phone: { label: "휴대전화번호", placeholder: "예시) 010-1234-5678", error: "행사 운영 및 참가 안내를 위한 연락처로 활용됩니다.", hint: "" },  // hint: 영문 전용 — 국문 양식에는 안내 문구 없음 (빈 값이면 표시 안 함)
      email: { label: "이메일", placeholder: "예시) name@example.com", error: "행사 자료를 받아보실 수 있게 정확한 이메일 주소를 입력해주세요" },   // 피드백 3 — 힌트 삭제(혜택 상자와 중복)
      // 피드백 3 — 참석일·프로그램은 선택 항목. 날짜 토글(누르면 선택, 다시 누르면 해제) + 고른 날의 프로그램 카드
      day: {
        label: "참석일·프로그램", optional: "(선택)",
        hint: "참석하실 날짜를 누르면 그날 프로그램이 나와요. 아직 정하지 않았다면 비워 두셔도 돼요.",
        error: "참석일을 확인해 주세요.",   // 서버가 이상한 값을 거절했을 때만
        day1: "12. 22.(화)", day2: "12. 23.(수)"
      },
      programs: {
        hint: "참석하실 프로그램을 모두 골라 주세요. 고르지 않아도 돼요.",
        groupTitle: "{date} 프로그램",
        error: "고르신 날의 프로그램만 선택할 수 있어요."   // 서버가 거절했을 때만
      },
      consent: {
        label: "개인정보 수집·이용에 동의합니다.",
        required: "(필수)",
        more: "내용 보기",
        less: "접기",
        error: "동의해 주셔야 신청할 수 있어요.",
        locked: "신청할 때 동의하셨어요."   // 추가 — 수정 모드 안내
      },
      submit: "신청하기",
      submitting: "신청하는 중…",
      full: "마감",
      remaining: "남은 자리 {n}석"
    },
    days: {
      day1: "12월 22일(화)",   // 2026-12-02 고객 피드백: 날짜 옆 행사명(BK21 성과공유회·리서치 컨퍼런스) 삭제
      day2: "12월 23일(수)",
      both: "12월 22일(화)~23일(수) · 양일 모두 참석"
    },
    // ── 원문 끝 ──

    privacy: {
      title: "개인정보 수집·이용 안내",
      rows: [
        ["수집 항목", "이름, 소속·세부 소속, 참여자 유형, 휴대전화번호, 이메일, 참석일·참석 프로그램(선택)"],
        ["수집·이용 목적", "참가 확인, 신청 확인·행사 안내 문자와 이메일 발송, 행사 자료 이메일 발송, 명찰·좌석 준비, 결과보고 통계"],
        ["보유·이용 기간", "행사 종료 6개월 후 파기"],
        ["동의 거부 권리", "동의를 거부할 수 있어요. 다만 동의하지 않으면 사전 참가 신청을 할 수 없어요."]
      ]
    },

    program: { title: "주요 프로그램", show: "주요 프로그램 보기", note: "세부 시간·장소는 확정 후 안내해 드려요.", place: "장소", foot: "* 행사 기간에는 따뜻한 음료와 다과가 제공됩니다." },   // 2026-12-02 키비주얼 포스터 문구

    done: {
      title: "신청이 완료됐어요",
      receipt: "접수번호",
      name: "이름", org: "소속", projects: "소속 사업단", participantType: "참여자 유형", email: "이메일", day: "참석일", programs: "참석 프로그램", when: "일시·장소",
      dayNone: "미정", programsNone: "선택 안 함",
      mail: "행사 전에 {email} 로 행사 자료를 보내 드릴게요.",   // 설정 confirmMail 이 꺼져 있을 때
      mailConfirm: "{email} 로 신청 확인 메일을 보냈어요.",       // 설정 confirmMail 이 켜져 있을 때
      sms: "확인 문자를 보냈어요. 문자 속 링크로 언제든 신청 내용을 수정하거나 취소할 수 있어요.",
      edit: "신청 내용 수정"
    },
    edit: {
      title: "신청 내용 수정",
      save: "수정 내용 저장",
      saving: "저장하는 중…",
      cancel: "신청 취소",
      cancelConfirm: "정말 신청을 취소할까요? 취소한 뒤에는 다시 신청해 주셔야 해요.",
      cancelYes: "신청 취소하기",
      cancelNo: "돌아가기",
      saved: "수정 내용을 저장했어요.",
      canceled: "신청을 취소했어요.",
      canceledBody: "다시 참가를 원하시면 새로 신청해 주세요.",
      reapply: "다시 신청하기",
      invalid: "링크가 올바르지 않거나 만료됐어요. 확인 문자의 링크로 다시 들어와 주세요."
    },
    duplicate: {
      message: "이미 신청하셨어요. 수정 링크를 문자로 다시 보내 드릴까요?",
      messageNoSms: "이미 신청하셨어요.",   // 문자 연동 전(RFW_SMS_ENABLED=false) 임시 — 원문 첫 문장만
      resend: "수정 링크 다시 받기",
      sent: "수정 링크를 문자로 다시 보냈어요."
    },
    closed: {
      title: "사전 접수가 끝났어요",
      body: "사전 접수가 끝났어요. 현장 등록은 행사 당일 가능합니다"
    },
    errors: {
      network: "잠시 연결이 원활하지 않아요. 다시 시도해 주세요.",
      rate: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
      dayFull: "선택하신 참석일이 마감됐어요. 다른 날을 선택해 주세요."
    },
    cta: "신청하기",
    ctaEdit: "신청 내용 수정",
    skip: "신청 폼으로 바로가기",
    footer: {
      host: "주최주관",
      coop: "공동협력",
      hostLogo: "전북대학교 JBNU-BK혁신추진단",
      coopLogo: "전북대학교 G-램프사업단",
      orgs: "주최주관·공동협력",
      contact: "운영문의",
      contactName: "리서치페어 운영사무국",
      contactTbd: "운영사무국 연락처는 추후 안내해 드려요.",
      privacy: "개인정보 처리방침",
      logoAlt: "전북대학교 BK혁신추진단"
    }
  },

  en: {
    topbar: { brand: "Jeonbuk National University", langGroup: "언어 선택 / Language" },
    hero: {
      kicker: "2026 JBNU",
      main: "Research Fair Week",
      dateStart: { y: "2026.", md: "12. 22.", dow: "Tue" },
      dateEnd: { md: "12. 23.", dow: "Wed" },
      place: "Jinsudang, Jeonbuk National University",
      slogan: "Bridge to JeonbuK NU : From Phase 4 to Phase 5"
    },
    intro: {
      title: "2026 JBNU Research Fair Week Registration",
      body: "You are invited to the 2026 JBNU Research Fair Week, where we share Jeonbuk National University's research achievements and explore the future of the university and the region together. Through presentations by graduate students and researchers, we will review the achievements of BK21 Phase 4 and discuss Phase 5 initiatives and new opportunities for collaboration with local companies and research institutes.",
      schedule: "▪Date : Dec 22 (Tue) – 23 (Wed), 2026",
      venue: "▪Venue : Jinsudang (77th Anniversary Hall, Glocal Hall), Jeonbuk National University",
      more: "Read more",
      less: "Show less",
      benefitsJump: "See pre-registration benefits"
    },
    form: {
      lead: "If you would like to attend, please fill out the form below.",
      benefitsTitle: "Pre-registration benefits",
      name: { label: "Name", hint: "Please enter your full name.", error: "Please enter your name." },
      affiliation: { label: "Affiliation", error: "Please choose your affiliation." },
      org: {
        label: "Department / Organization", hint: "Enter your school and department, or organization and team.", error: "Please enter your department or organization.",
        placeholder: { jbnu: "e.g. Dept. of Computer Science", external: "e.g. Research Planning Team, ○○ Institute" }
      },
      participantType: { label: "Participant type", error: "Please choose your participant type." },
      projects: { label: "Program affiliation", hint: "Select all that apply.", none: "None", error: "Please select your program affiliation, or None." },
      phone: { label: "Mobile phone", placeholder: "e.g. 010-1234-5678", error: "We use this number for event operations and attendance notices.", hint: "Korean mobile number (starts with 010)" },
      email: { label: "Email", placeholder: "e.g. name@example.com", error: "Please enter an accurate email address so you can receive the event materials." },
      day: {
        label: "Date & programs", optional: "(optional)",
        hint: "Tap a date to see its programs. You can leave this blank if you haven't decided yet.",
        error: "Please check your attendance date.",
        day1: "Dec 22 (Tue)", day2: "Dec 23 (Wed)"
      },
      programs: {
        hint: "Choose any programs you'd like to attend (optional).",
        groupTitle: "{date} programs",
        error: "You can only choose programs on the dates you selected."
      },
      consent: {
        label: "I agree to the collection and use of personal information.",
        required: "(Required)",
        more: "View details",
        less: "Hide",
        error: "You need to agree before registering.",
        locked: "You agreed to this when you registered."
      },
      submit: "Register",
      submitting: "Registering…",
      full: "Full",
      remaining: "{n} seats left"
    },
    days: {
      day1: "Dec 22 (Tue)",
      day2: "Dec 23 (Wed)",
      both: "Dec 22 (Tue) – 23 (Wed) · Both days"
    },
    privacy: {
      title: "Collection and Use of Personal Information",
      rows: [
        ["Items collected", "Name, affiliation and department/organization, participant type, mobile phone number, email, attendance date and programs (optional)"],
        ["Purpose", "Confirming attendance, confirmation and event notices by text message and email, emailing event materials, name tags and seating, statistics for the final report"],
        ["Retention", "Destroyed 6 months after the event"],
        ["Right to refuse", "You may refuse, but you cannot pre-register without agreeing."]
      ]
    },
    program: { title: "Program", show: "View program", note: "Detailed times and rooms will be announced once confirmed.", place: "Venue", foot: "* Warm drinks and refreshments are served throughout the event." },
    done: {
      title: "You're registered",
      receipt: "Registration No.",
      name: "Name", org: "Affiliation", projects: "Program affiliation", participantType: "Participant type", email: "Email", day: "Date", programs: "Programs", when: "When & where",
      dayNone: "Not decided", programsNone: "None selected",
      mail: "We'll send the event materials to {email} before the event.",
      mailConfirm: "We've sent a confirmation email to {email}.",
      sms: "We sent you a confirmation text. Use the link in it to change or cancel your registration anytime.",
      edit: "Edit registration"
    },
    edit: {
      title: "Edit registration",
      save: "Save changes",
      saving: "Saving…",
      cancel: "Cancel registration",
      cancelConfirm: "Cancel your registration? You'll need to register again to attend.",
      cancelYes: "Cancel registration",
      cancelNo: "Go back",
      saved: "Your changes have been saved.",
      canceled: "Your registration has been canceled.",
      canceledBody: "If you'd like to attend, please register again.",
      reapply: "Register again",
      invalid: "This link is invalid or has expired. Please use the link in your confirmation text."
    },
    duplicate: {
      message: "You've already registered. Shall we text you your edit link again?",
      messageNoSms: "You've already registered.",
      resend: "Resend edit link",
      sent: "We've texted you your edit link again."
    },
    closed: {
      title: "Pre-registration has closed",
      body: "Pre-registration has closed. On-site registration is available on the day of the event."
    },
    errors: {
      network: "Connection problem. Please try again.",
      rate: "Too many requests. Please try again shortly.",
      dayFull: "The date you selected is full. Please choose another."
    },
    cta: "Register",
    ctaEdit: "Edit registration",
    skip: "Skip to registration form",
    footer: {
      host: "Host",
      coop: "In cooperation with",
      hostLogo: "JBNU BK21 Innovation Division, Jeonbuk National University",
      coopLogo: "JBNU G-LAMP Project Group, Jeonbuk National University",
      orgs: "Host and partner",
      contact: "Contact",
      contactName: "Research Fair Secretariat",
      contactTbd: "Contact details will be announced.",
      privacy: "Privacy Policy",
      logoAlt: "Jeonbuk National University BK21 Innovation Division"
    }
  }
};
