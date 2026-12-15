import type {
  CallRecord,
  ChecklistItem,
  CounselorProfile,
  DemoScenario,
  KnowledgeBaseItem,
  StudentProfile,
} from '../types';

export const COUNSELORS: CounselorProfile[] = [
  {
    name: 'Ananya Sharma',
    initials: 'AS',
    role: 'Senior Admissions Counselor',
    campus: 'Pune',
    avatarBg: 'bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)]',
  },
  {
    name: 'Rohan Deshpande',
    initials: 'RD',
    role: 'Admissions Counselor',
    campus: 'Bengaluru',
    avatarBg: 'bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)]',
  },
  {
    name: 'Vikram Mehta',
    initials: 'VM',
    role: 'Admissions Counselor',
    campus: 'Noida',
    avatarBg: 'bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)]',
  },
  {
    name: 'Meera Nair',
    initials: 'MN',
    role: 'Student Success Lead',
    campus: 'Lucknow',
    avatarBg: 'bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)]',
  },
];

export const MANDATORY_CHECKLIST: ChecklistItem[] = [
  { id: 'fees', label: 'Annual tuition & fee breakdown shared' },
  { id: 'scholarship', label: 'Merit / need scholarship eligibility explained' },
  { id: 'entrance', label: 'Entrance exam & application deadline stated' },
  { id: 'placements', label: 'Verified placement or internship outcomes covered' },
  { id: 'next_step', label: 'Concrete next step & follow-up date confirmed' },
];

export const INITIAL_KNOWLEDGE_BASE: KnowledgeBaseItem[] = [
  {
    id: 'KB-01',
    campus: 'Pune',
    category: 'Fees',
    title: 'B.Tech AI & Data Science Tuition (2026–27)',
    content:
      'Annual tuition is INR 2,45,000 per year (4-year program). Registration deposit is INR 25,000 (adjustable in Semester 1 tuition). Zero-cost 9-month EMI is available through Axis & GrayQuest with no collateral.',
    updatedAt: '2026-11-28',
  },
  {
    id: 'KB-02',
    campus: 'Pune',
    category: 'Hostel',
    title: 'Pune Campus Residential Hostel & Mess Charges',
    content:
      'Twin-sharing AC room with 4-meal vegetarian/non-veg mess, Wi-Fi, and 24x7 biometric security is INR 1,18,000 per year. Triple-sharing non-AC option is INR 88,000 per year. Separate guarded wings for girls and boys.',
    updatedAt: '2026-11-26',
  },
  {
    id: 'KB-03',
    campus: 'All Campuses',
    category: 'Scholarships',
    title: 'Merit & JEE / NAT Scholarship Slabs',
    content:
      '90%+ in Class 12 PCM or 92+ percentile in JEE Main qualifies for a 35% tuition waiver across all 4 years (subject to 8.0 CGPA renewal). 85–89.9% qualifies for a 20% tuition waiver. Sibling grant adds an additional 10%.',
    updatedAt: '2026-12-01',
  },
  {
    id: 'KB-04',
    campus: 'Bengaluru',
    category: 'Placements',
    title: 'MBA Finance & FinTech Placement Report (2025–26)',
    content:
      '94.6% placement rate across 112 recruiters including Razorpay, Deloitte, Goldman Sachs Ops, and ICICI. Median CTC is INR 11.4 LPA; highest CTC is INR 22.8 LPA. Mandatory 16-week paid summer internship included.',
    updatedAt: '2026-11-29',
  },
  {
    id: 'KB-05',
    campus: 'Bengaluru',
    category: 'Fees',
    title: 'MBA Program Fee & Education Loan Desk',
    content:
      'Total 2-year MBA tuition is INR 9,20,000 (INR 2,30,000 per semester). Pre-approved SBI Scholar & HDFC Credila loans cover up to 100% of tuition and hostel with repayment starting 6 months post-graduation.',
    updatedAt: '2026-11-20',
  },
  {
    id: 'KB-06',
    campus: 'Lucknow',
    category: 'Admissions',
    title: 'Phase 2 Entrance Test (NAT) & Seat Blocking Dates',
    content:
      'Online NAT Phase 2 exam runs Dec 14–16, 2026 across our Lucknow and partner centres. Application deadline is Dec 11, 2026 (INR 1,200 fee, waived for early-bird counselors). Provisional seat blocking closes 7 days after offer release.',
    updatedAt: '2026-12-02',
  },
  {
    id: 'KB-07',
    campus: 'All Campuses',
    category: 'Admissions',
    title: 'Lateral Entry Eligibility (Diploma to 2nd Year)',
    content:
      'AICTE-approved 3-year engineering diploma holders with minimum 60% aggregate are eligible for direct 2nd-year B.Tech lateral entry. Up to 10% seats per branch reserved; bridge math module included in Semester 3.',
    updatedAt: '2026-11-18',
  },
  {
    id: 'KB-08',
    campus: 'Noida',
    category: 'Campus Life',
    title: 'Noida Campus Tour & Parent Safety Protocol',
    content:
      'Guided parent-student campus tours run Mon–Sat 10 AM to 5 PM at our Noida Sector 62 campus with faculty 1-on-1 Q&A. Campus features 24x7 CCTV perimeter, dedicated female wardens, on-campus clinic, and GPS-tracked shuttle buses across Noida.',
    updatedAt: '2026-11-24',
  },
];

export const INITIAL_STUDENTS: StudentProfile[] = [
  {
    id: 'STU-101',
    profileCategory: 'existing',
    name: 'Aarav Kulkarni',
    parentName: 'Rajesh Kulkarni (Father)',
    phone: '+91 98230 44192',
    email: 'aarav.kulkarni@example.com',
    preferredCourse: 'B.Tech AI & Data Science',
    campus: 'Pune',
    assignedCounselor: 'Ananya Sharma',
    leadStatus: 'Warm',
    leadRationale: 'Strong student enthusiasm for AI labs, currently paused on combined tuition + hostel budget.',
    preferredLanguage: 'Hinglish (English + Hindi)',
    studentSentiment: 'Positive',
    parentSentiment: 'Concerned',
    preCallBrief:
      'Spoke 3 days ago with Aarav and his father. Aarav scored 88.4% in Class 12 PCM (eligible for 20% merit scholarship). Father is concerned about INR 1.18L AC hostel cost — highlight the INR 88K triple-sharing option and zero-cost 9-month EMI.',
    doNotPitch: ['International exchange add-on (father felt it inflates cost)'],
    nextFollowUp: 'Today, 4:30 PM',
    atRiskFlag: false,
    atRiskReason: '',
  },
  {
    id: 'STU-102',
    profileCategory: 'existing',
    name: 'Diya Nair',
    parentName: 'Sunita Nair (Mother)',
    phone: '+91 98451 77204',
    email: 'diya.nair@example.com',
    preferredCourse: 'MBA Finance & FinTech',
    campus: 'Bengaluru',
    assignedCounselor: 'Rohan Deshpande',
    leadStatus: 'Hot',
    leadRationale: 'Ready to block seat for Phase 2 pending verified FinTech recruiter list and SBI loan letter.',
    preferredLanguage: 'English',
    studentSentiment: 'Positive',
    parentSentiment: 'Positive',
    preCallBrief:
      'Diya has 18 months work experience at a Bengaluru payments startup and wants FinTech specialization. Lives locally in Indiranagar — do not pitch campus hostel. Promised SBI Scholar loan contact by yesterday.',
    doNotPitch: ['Residential hostel (lives locally in Bengaluru)'],
    nextFollowUp: 'Today, 2:00 PM',
    atRiskFlag: false,
    atRiskReason: '',
  },
  {
    id: 'STU-103',
    profileCategory: 'existing',
    name: 'Rohan Verma',
    parentName: 'Mahesh Verma (Father)',
    phone: '+91 98112 60931',
    email: 'rohan.verma@example.com',
    preferredCourse: 'B.Tech Computer Science',
    campus: 'Noida',
    assignedCounselor: 'Vikram Mehta',
    leadStatus: 'Warm',
    leadRationale: 'Comparing Noida campus against two local private universities; frustrated by unanswered lateral entry query.',
    preferredLanguage: 'Hinglish (English + Hindi)',
    studentSentiment: 'Hesitant',
    parentSentiment: 'Concerned',
    preCallBrief:
      'Diploma holder (64% aggregate) inquiring about direct 2nd-year lateral entry. Counselor promised confirmation 48 hours ago and has not sent the eligibility letter yet — address immediately to prevent drop-off.',
    doNotPitch: ['1st-year foundation hostel package'],
    nextFollowUp: 'Overdue (Yesterday)',
    atRiskFlag: true,
    atRiskReason: 'Counselor missed 24h commitment on lateral entry eligibility; parent expressed skepticism about response speed.',
  },
  {
    id: 'STU-104',
    profileCategory: 'lead',
    name: 'Sneha Deshmukh',
    parentName: 'Prakash Deshmukh (Father)',
    phone: '+91 97654 22819',
    email: 'sneha.d@example.com',
    preferredCourse: 'B.Des Product Design',
    campus: 'Pune',
    assignedCounselor: 'Ananya Sharma',
    leadStatus: 'Hot',
    leadRationale: 'Parent approved portfolio review and campus visit scheduled for Saturday morning.',
    preferredLanguage: 'Hinglish (English + Marathi)',
    studentSentiment: 'Positive',
    parentSentiment: 'Positive',
    preCallBrief:
      'Sneha is excited about UX studio access. Mother asked specifically about girls hostel biometric security and mess menu. Send Saturday campus visit pass and parking pin on WhatsApp.',
    doNotPitch: ['Engineering entrance prep workshops'],
    nextFollowUp: 'Tomorrow, 11:00 AM',
    atRiskFlag: false,
    atRiskReason: '',
  },
  {
    id: 'STU-105',
    profileCategory: 'existing',
    name: 'Kabir Malhotra',
    parentName: 'Sanjay Malhotra (Father)',
    phone: '+91 98180 51924',
    email: 'kabir.m@example.com',
    preferredCourse: 'BBA Digital Business',
    campus: 'Lucknow',
    assignedCounselor: 'Meera Nair',
    leadStatus: 'Cold',
    leadRationale: 'Strong refund/transfer hesitation after reading unverified placement reviews online.',
    preferredLanguage: 'English',
    studentSentiment: 'Concerned',
    parentSentiment: 'Concerned',
    preCallBrief:
      'Already paid INR 25K registration deposit last week, now asking about refund policy after hearing mixed placement feedback from a coaching peer. Escalate to Student Success Lead for alumni connect.',
    doNotPitch: ['Upsell certification bundles'],
    nextFollowUp: 'Today, 5:30 PM',
    atRiskFlag: true,
    atRiskReason: 'Explicitly asked about registration deposit refund; requires Student Success intervention and verified alumni call.',
  },
  {
    id: 'STU-106',
    profileCategory: 'lead',
    name: 'Ananya Chatterjee',
    parentName: 'Debashis Chatterjee (Father)',
    phone: '+91 98301 90412',
    email: 'ananya.c@example.com',
    preferredCourse: 'M.Tech Cloud Systems',
    campus: 'Bengaluru',
    assignedCounselor: 'Rohan Deshpande',
    leadStatus: 'Warm',
    leadRationale: 'Interested in weekend industry projects; evaluating GATE score scholarship slab.',
    preferredLanguage: 'English',
    studentSentiment: 'Positive',
    parentSentiment: 'Neutral',
    preCallBrief:
      'Relocating from Kolkata. Wants clarity on Bengaluru shuttle timings from Whitefield PG area and lab GPU compute availability.',
    doNotPitch: ['Undergraduate merit exam'],
    nextFollowUp: 'Dec 6, 3:00 PM',
    atRiskFlag: false,
    atRiskReason: '',
  },
];

export const INITIAL_CALLS: CallRecord[] = [
  {
    id: 'CALL-501',
    studentId: 'STU-101',
    counselorName: 'Ananya Sharma',
    campus: 'Pune',
    date: '2026-12-01 16:15',
    durationSec: 462,
    source: 'Live Co-Pilot',
    transcript:
      'Counselor: Good afternoon Mr. Kulkarni and Aarav, thanks for joining from Nashik. Aarav, you mentioned interest in B.Tech AI & Data Science?\nStudent: Yes ma’am, syllabus kaafi practical lag raha hai, especially ML labs. Mera 12th PCM mein 88.4% aaya hai.\nParent: Dekhiye madam, course toh accha hai but Pune campus ki fees 2.45 lakh aur upar se AC hostel 1.18 lakh thoda zyada pad raha hai hamare budget ke liye.\nCounselor: Completely understand sir. With Aarav’s 88.4%, he automatically qualifies for our 20% merit scholarship, which brings tuition down by nearly 49,000 per year. We also have a triple-sharing hostel at 88,000 and 9-month zero-cost EMI.\nParent: Achha, EMI mein koi extra interest nahi lagega? Please send the exact year-wise fee sheet on WhatsApp so we can discuss tonight.',
    detectedLanguage: 'Hinglish (English + Hindi)',
    summaryBullets: [
      'Student Aarav expressed strong interest in the practical ML labs under B.Tech AI & Data Science at Pune campus.',
      'Verified 88.4% Class 12 PCM score qualifies Aarav for the 20% merit tuition waiver (~INR 49,000/yr savings).',
      'Father raised budget concerns regarding combined tuition (INR 2.45L) and AC hostel (INR 1.18L).',
      'Counselor positioned the INR 88K triple-sharing hostel option and zero-cost 9-month EMI via Axis/GrayQuest.',
    ],
    studentInterests: ['B.Tech AI & Data Science', 'Practical ML Labs', 'Pune Campus', '20% Merit Scholarship'],
    concernsAndObjections: [
      {
        topic: 'Hostel & Total Budget',
        detail: 'Parent found combined INR 2.45L tuition + INR 1.18L AC hostel high for annual budget.',
        severity: 'high',
      },
      {
        topic: 'EMI Hidden Charges',
        detail: 'Parent wanted written confirmation that zero-cost EMI carries no extra interest.',
        severity: 'medium',
      },
    ],
    pendingQueries: ['Share net year-wise payable table after 20% scholarship + triple-sharing hostel'],
    commitments: [
      {
        id: 'CMT-1',
        owner: 'Counselor',
        promise: 'Send itemized year-wise fee + 20% scholarship + zero-cost EMI breakdown on WhatsApp',
        deadline: 'Dec 1, 6:00 PM',
        status: 'Completed',
        createdAt: '2026-12-01 16:25',
      },
      {
        id: 'CMT-2',
        owner: 'Parent',
        promise: 'Review fee breakdown with family and confirm Phase 2 NAT test slot',
        deadline: 'Dec 4, 4:30 PM',
        status: 'Pending',
        createdAt: '2026-12-01 16:25',
      },
    ],
    leadTemperature: 'Warm',
    leadRationale: 'High student academic fit; decision hinges on parent comfort with net post-scholarship EMI schedule.',
    studentSentiment: 'Positive',
    parentSentiment: 'Concerned',
    talkToListenRatio: 44,
    empathyScore: 89,
    checklistCoveredCount: 4,
    checklistTotalCount: 5,
    followupRecommendations: {
      bestTimeToCall: 'Today between 4:30 PM and 6:00 PM (after father returns from office)',
      openingTalkingPoints: [
        'Walk through the net INR 1.96L post-scholarship tuition + INR 88K hostel monthly EMI math (~INR 31.5K/mo over 9 months).',
        'Offer a 15-minute live virtual walk-through of the Pune AI lab with a current 2nd-year student.',
        'Confirm NAT Phase 2 application waiver before Dec 11 deadline.',
      ],
      avoidMentioning: ['Optional international semester abroad fees'],
    },
    whatsappDraft:
      'Namaste Mr. Kulkarni & Aarav! Great speaking with you today. As promised, with Aarav’s 88.4% PCM score, his 20% merit scholarship reduces B.Tech AI tuition to INR 1.96L/yr. Paired with the INR 88K triple-sharing hostel and 9-month zero-cost EMI, monthly outgo stays comfortable. Sharing the exact fee sheet below — happy to answer any questions tomorrow at 4:30 PM!',
    emailDraft: {
      subject: 'Aarav Kulkarni — B.Tech AI Pune Scholarship & Zero-Cost EMI Breakdown',
      body: 'Dear Mr. Kulkarni and Aarav,\n\nThank you for speaking with us today regarding B.Tech AI & Data Science at our Pune campus. Based on Aarav’s 88.4% PCM score, he qualifies for a 20% merit tuition waiver. Please find the itemized fee and zero-cost EMI options attached.\n\nWarm regards,\nAnanya Sharma',
    },
    atRiskFlag: false,
    atRiskReason: '',
  },
  {
    id: 'CALL-502',
    studentId: 'STU-102',
    counselorName: 'Rohan Deshpande',
    campus: 'Bengaluru',
    date: '2026-12-02 11:30',
    durationSec: 390,
    source: 'Live Co-Pilot',
    transcript:
      'Counselor: Hi Diya, great to connect regarding the Bengaluru MBA Finance & FinTech batch.\nStudent: Hi Rohan! I currently work at a payments startup in Indiranagar so I will commute from home. My main focus is FinTech placements and whether SBI Scholar loan covers full tuition.\nCounselor: Got it — no hostel needed then. Last year our Bengaluru FinTech & Finance track had 94.6% placement with Razorpay, Deloitte, and Goldman Sachs Ops hiring at an 11.4 LPA median. SBI Scholar covers up to 100% of the INR 9.2L tuition.\nStudent: That sounds solid. Can you send me the exact 2025–26 recruiter breakdown and the SBI desk contact today? If that checks out, I will lock my Phase 2 interview slot.',
    detectedLanguage: 'English',
    summaryBullets: [
      'Diya has 18 months Bengaluru FinTech startup experience and plans to commute from Indiranagar (no hostel required).',
      'Shared verified 94.6% MBA placement rate, 11.4 LPA median CTC, and key FinTech recruiters.',
      'Confirmed 100% tuition coverage under pre-approved SBI Scholar education loan.',
      'Student ready to book Phase 2 interview upon receiving the recruiter PDF and SBI loan desk contact.',
    ],
    studentInterests: ['MBA Finance & FinTech', 'Bengaluru Campus', 'SBI Scholar Loan', 'FinTech Placements'],
    concernsAndObjections: [
      {
        topic: 'Education Loan Approval Speed',
        detail: 'Needs pre-approved SBI loan desk contact before committing to Phase 2 slot.',
        severity: 'low',
      },
    ],
    pendingQueries: ['Send SBI Scholar Bengaluru nodal officer phone number & 2025–26 FinTech recruiter list'],
    commitments: [
      {
        id: 'CMT-3',
        owner: 'Counselor',
        promise: 'WhatsApp 2025–26 FinTech placement report & SBI Scholar loan officer contact',
        deadline: 'Dec 2, 5:00 PM',
        status: 'Overdue',
        createdAt: '2026-12-02 11:40',
      },
    ],
    leadTemperature: 'Hot',
    leadRationale: 'High intent and clear program match; only awaiting promised SBI desk contact to confirm interview.',
    studentSentiment: 'Positive',
    parentSentiment: 'Positive',
    talkToListenRatio: 48,
    empathyScore: 86,
    checklistCoveredCount: 5,
    checklistTotalCount: 5,
    followupRecommendations: {
      bestTimeToCall: 'Today at 2:00 PM (lunch break window)',
      openingTalkingPoints: [
        'Apologize briefly for the delay and confirm receipt of the SBI Scholar contact + FinTech recruiter PDF.',
        'Book her Phase 2 personal interview slot for Dec 15.',
      ],
      avoidMentioning: ['Hostel accommodation'],
    },
    whatsappDraft:
      'Hi Diya! Following up on our Bengaluru MBA Finance & FinTech call — here is the 2025–26 recruiter breakdown (Razorpay, Deloitte, Goldman Sachs Ops) along with our SBI Scholar Loan Desk direct contact. Let me know which Dec 14–16 interview slot works best for you!',
    emailDraft: {
      subject: 'Diya Nair — MBA Finance & FinTech Recruiter List & SBI Loan Contact',
      body: 'Hi Diya,\n\nSharing the verified 2025–26 FinTech placement breakdown and SBI Scholar loan desk contact as discussed.\n\nBest,\nRohan Deshpande',
    },
    atRiskFlag: false,
    atRiskReason: '',
  },
  {
    id: 'CALL-503',
    studentId: 'STU-103',
    counselorName: 'Vikram Mehta',
    campus: 'Noida',
    date: '2026-12-01 18:05',
    durationSec: 518,
    source: 'Uploaded Recording',
    transcript:
      'Counselor: Hello Mr. Verma, calling from Noida admissions desk about Rohan’s B.Tech inquiry.\nParent: Haan ji, mera beta Computer Engineering diploma complete kar chuka hai 64% ke saath. Humein direct 2nd year lateral entry chahiye, 1st year repeat nahi karna.\nStudent: Sir, kya mujhe extra math subjects clear karne honge aur kya meri diploma fee ke baad koi scholarship milegi?\nCounselor: Let me check with the registrar on exact bridge credits and revert within 24 hours. Meanwhile, our placements are very strong and campus infrastructure is top class, we have 40 labs and sports complex...\nParent: Dekhiye facilities hum baad mein dekh lenge, pehle lateral entry confirm karke official mail bhejiye kyunki do aur colleges mein seats bhar rahi hain.',
    detectedLanguage: 'Hinglish (English + Hindi)',
    summaryBullets: [
      'Student Rohan holds an AICTE Computer Engineering diploma (64%) and wants direct 2nd-year B.Tech lateral entry.',
      'Student asked about bridge mathematics requirements and lateral-entry scholarship eligibility.',
      'Counselor spent excess time pitching general facilities instead of confirming AICTE lateral entry policy.',
      'Parent warned they are actively evaluating two competing Noida colleges and need written confirmation urgently.',
    ],
    studentInterests: ['B.Tech CS Lateral Entry (2nd Year)', 'Noida Campus'],
    concernsAndObjections: [
      {
        topic: 'Lateral Entry Ambiguity',
        detail: 'Counselor could not confirm 60% diploma cutoff or bridge math policy during the call.',
        severity: 'high',
      },
      {
        topic: 'Competitor Comparison',
        detail: 'Parent actively considering two rival private colleges with filling seats.',
        severity: 'high',
      },
    ],
    pendingQueries: [
      'Official written confirmation of 2nd-year lateral entry eligibility for 64% diploma',
      'Clarify whether merit scholarships apply to lateral entry students',
    ],
    commitments: [
      {
        id: 'CMT-4',
        owner: 'Counselor',
        promise: 'Email official lateral entry eligibility & Semester 3 bridge module syllabus',
        deadline: 'Dec 2, 6:00 PM',
        status: 'Overdue',
        createdAt: '2026-12-01 18:15',
      },
    ],
    leadTemperature: 'Warm',
    leadRationale: 'Eligible candidate (64% > 60% cutoff) at high drop-off risk due to missed 24-hour response commitment.',
    studentSentiment: 'Hesitant',
    parentSentiment: 'Concerned',
    talkToListenRatio: 74,
    empathyScore: 61,
    checklistCoveredCount: 2,
    checklistTotalCount: 5,
    followupRecommendations: {
      bestTimeToCall: 'Immediate priority call today',
      openingTalkingPoints: [
        'Confirm immediately that 64% AICTE diploma qualifies for direct 2nd-year lateral entry (60% cutoff).',
        'Explain the Semester 3 bridge math module clearly and send the official registrar note.',
        'Offer a guided Noida lab visit this weekend with the CS Head of Department.',
      ],
      avoidMentioning: ['1st-year foundation courses or generic campus sports brochure'],
    },
    whatsappDraft:
      'Namaste Mr. Verma & Rohan! Confirming officially that Rohan’s 64% AICTE diploma meets our 60% eligibility criteria for direct 2nd-year B.Tech CS lateral entry at Noida campus. Sharing the Semester 3 bridge math overview and direct admission link here — let’s connect for 5 minutes today!',
    emailDraft: {
      subject: 'Confirmed: Rohan Verma — Direct 2nd Year B.Tech CS Lateral Entry Eligibility',
      body: 'Dear Mr. Verma and Rohan,\n\nWe are pleased to confirm that with 64% in your AICTE-approved diploma, Rohan is eligible for direct 2nd-year B.Tech lateral entry.\n\nRegards,\nVikram Mehta',
    },
    atRiskFlag: true,
    atRiskReason: 'Overdue 48h counselor promise + parent evaluating 2 competing colleges + high counselor talk ratio (74%).',
  },
  {
    id: 'CALL-504',
    studentId: 'STU-105',
    counselorName: 'Meera Nair',
    campus: 'Lucknow',
    date: '2026-12-03 14:40',
    durationSec: 345,
    source: 'Live Co-Pilot',
    transcript:
      'Parent: Vikram, we paid the 25,000 registration deposit last week for BBA Digital Business, but Kabir’s friend told him placements for BBA are mostly sales roles. We are considering requesting a refund.\nStudent: Yeah, I wanted digital marketing or product analytics roles, not cold-calling sales jobs.\nCounselor: I hear your concern Mr. Malhotra and Kabir. Our BBA Digital Business cohort had 68% analytics and performance marketing roles last cycle. Let me arrange a direct call with an alumnus currently at Nykaa Digital and share the audited role-wise breakdown before you decide.',
    detectedLanguage: 'English',
    summaryBullets: [
      'Parent and student expressed strong post-deposit hesitation due to peer rumors about BBA placement roles.',
      'Student specifically wants digital marketing and product analytics tracks, not sales.',
      'Parent explicitly raised possibility of requesting a INR 25,000 deposit refund.',
      'Counselor offered audited role-wise placement sheet and an alumni connect at Nykaa Digital.',
    ],
    studentInterests: ['BBA Digital Business', 'Product Analytics', 'Performance Marketing'],
    concernsAndObjections: [
      {
        topic: 'Placement Role Quality',
        detail: 'Worried BBA placements skew toward sales rather than digital marketing/analytics.',
        severity: 'high',
      },
      {
        topic: 'Refund / Withdrawal Risk',
        detail: 'Parent mentioned considering a refund of the INR 25,000 registration deposit.',
        severity: 'high',
      },
    ],
    pendingQueries: ['Schedule 15-min call with BBA Digital Business alumnus in product analytics'],
    commitments: [
      {
        id: 'CMT-5',
        owner: 'Counselor',
        promise: 'Arrange 1-on-1 alumni connect call (Nykaa Digital) & send audited BBA role-wise report',
        deadline: 'Dec 4, 5:00 PM',
        status: 'Pending',
        createdAt: '2026-12-03 14:50',
      },
    ],
    leadTemperature: 'Cold',
    leadRationale: 'Active refund risk after seat deposit; requires immediate Student Success intervention and peer validation.',
    studentSentiment: 'Concerned',
    parentSentiment: 'Concerned',
    talkToListenRatio: 52,
    empathyScore: 78,
    checklistCoveredCount: 3,
    checklistTotalCount: 5,
    followupRecommendations: {
      bestTimeToCall: 'Today at 5:30 PM with Student Success Lead on line',
      openingTalkingPoints: [
        'Share verified role-wise placement audit (68% digital marketing & analytics vs. sales).',
        'Confirm 15-min call slot with BBA alumnus working at Nykaa Digital.',
      ],
      avoidMentioning: ['Additional paid workshops or upsell certificates'],
    },
    whatsappDraft:
      'Hello Mr. Malhotra & Kabir, thank you for sharing your honest concerns today. Attached is our audited 2025–26 BBA Digital Business role breakdown (68% analytics & digital marketing). I have also lined up a quick 15-minute call with Riya (Class of 2025, now at Nykaa Digital) for tomorrow evening. Would 6 PM work?',
    emailDraft: {
      subject: 'Kabir Malhotra — Audited BBA Digital Business Roles & Alumni Connect',
      body: 'Dear Mr. Malhotra and Kabir,\n\nSharing the verified role-wise placement outcomes for BBA Digital Business along with alumni connect timings.\n\nWarm regards,\nStudent Success Desk',
    },
    atRiskFlag: true,
    atRiskReason: 'Explicit deposit refund inquiry triggered by placement role skepticism.',
  },
];

export const LIVE_DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: 'SCEN-PUNE-AI',
    title: 'B.Tech AI & Hostel Fee Objection (Hinglish)',
    studentId: 'STU-101',
    languageLabel: 'Hinglish (English + Hindi)',
    description: 'Student loves the Pune AI labs; father pushes back on combined tuition + AC hostel budget and asks about scholarships and EMI.',
    turns: [
      {
        speaker: 'Counselor',
        text: 'Namaste Mr. Kulkarni and Aarav! Thanks for taking time for this follow-up on Pune B.Tech AI & Data Science.',
      },
      {
        speaker: 'Student',
        text: 'Hi ma’am, maine kal syllabus dekha — GenAI aur robotics electives kaafi acche lage. Mera PCM score 88.4% hai.',
      },
      {
        speaker: 'Parent',
        text: 'Haan course toh badhiya hai, par Pune campus ki hostel fees aur annual tuition mila kar budget tight ho raha hai. Exactly kitna padega aur koi scholarship ya zero-cost EMI milegi kya?',
      },
      {
        speaker: 'Counselor',
        text: 'Bilkul sir, let me give you the exact official numbers. Annual tuition is 2,45,000, and with Aarav’s 88.4% PCM score he qualifies for our 20% merit scholarship — saving 49,000 every year.',
      },
      {
        speaker: 'Parent',
        text: 'Achha, 20% waiver ke baad toh kaafi relief hai. Aur hostel mein non-AC option aur security kaisi hai? First time ghar se bahar ja raha hai.',
      },
      {
        speaker: 'Counselor',
        text: 'We have a triple-sharing non-AC hostel with 4-meal mess and 24x7 biometric security at 88,000 per year, plus 9-month zero-cost EMI via Axis and GrayQuest. Also our Phase 2 NAT application deadline is December 11.',
      },
      {
        speaker: 'Student',
        text: 'Sounds great ma’am! Kya aap aaj shaam tak 2nd-year AI lab projects ki list aur final post-scholarship fee sheet WhatsApp kar sakti hain? Hum Saturday campus visit bhi karna chahenge.',
      },
      {
        speaker: 'Counselor',
        text: 'Done Aarav! I will WhatsApp the itemized scholarship sheet, zero-cost EMI schedule, and your Saturday 11 AM Pune campus tour pass by 6 PM today, and call you Friday at 4:30 PM to confirm.',
      },
    ],
  },
  {
    id: 'SCEN-BLR-MBA',
    title: 'MBA FinTech Placements & Education Loan',
    studentId: 'STU-102',
    languageLabel: 'English',
    description: 'Working professional asks for verified Bengaluru MBA placement stats, recruiter mix, and 100% SBI Scholar loan terms.',
    turns: [
      {
        speaker: 'Counselor',
        text: 'Hi Diya, thanks for hopping on during your break. Did you get a chance to review the Bengaluru MBA Finance & FinTech brochure?',
      },
      {
        speaker: 'Student',
        text: 'Yes! Since I already work in Bengaluru I will not need hostel. My main question is on actual FinTech placement numbers — what was the median CTC last year and which banks cover 100% of the 9.2 lakh fee?',
      },
      {
        speaker: 'Counselor',
        text: 'Great question. Our 2025–26 Bengaluru MBA batch recorded a 94.6% placement rate with an 11.4 LPA median CTC and 22.8 LPA highest across Razorpay, Deloitte, Goldman Sachs Ops, and ICICI.',
      },
      {
        speaker: 'Student',
        text: 'And how does the SBI Scholar loan work? Do I need collateral for the full 9.2 lakh tuition?',
      },
      {
        speaker: 'Counselor',
        text: 'Our Bengaluru campus is on the pre-approved SBI Scholar and HDFC Credila list, covering up to 100% of tuition with repayment starting 6 months after graduation. Phase 2 NAT runs Dec 14 to 16 and applications close Dec 11.',
      },
      {
        speaker: 'Student',
        text: 'Perfect. Please send me the SBI loan officer number and waive my Phase 2 application fee if possible. Let us lock my interview for December 15 afternoon.',
      },
      {
        speaker: 'Counselor',
        text: 'I will send the SBI nodal contact and your early-bird fee waiver code on WhatsApp within 30 minutes, and confirm your Dec 15 interview slot tomorrow at 2 PM.',
      },
    ],
  },
  {
    id: 'SCEN-NOIDA-LATERAL',
    title: 'Rohan Verma — Noida Lateral Entry & Safety (Hinglish)',
    studentId: 'STU-103',
    languageLabel: 'Hinglish (English + Hindi)',
    description: 'Frustrated parent compares rival colleges, demands clarity on diploma lateral entry cutoff, bridge math, and Noida shuttle safety.',
    turns: [
      {
        speaker: 'Counselor',
        text: 'Namaste Mr. Verma and Rohan, sincere apologies for the delay on your lateral entry confirmation — I have the official registrar policy right in front of me.',
      },
      {
        speaker: 'Parent',
        text: 'Dekhiye hum do din se wait kar rahe the. Doosre colleges admission close kar rahe hain. Seedha bataiye 64% AICTE diploma pe direct 2nd year B.Tech CS milega ya nahi?',
      },
      {
        speaker: 'Counselor',
        text: 'Yes sir, 100% confirmed. Our cutoff for AICTE 3-year diploma holders is 60% aggregate, so Rohan’s 64% qualifies directly for 2nd-year B.Tech CS lateral entry at Noida. Only one bridge math module is included in Semester 3.',
      },
      {
        speaker: 'Student',
        text: 'That is a relief! Aur Noida Sector 62 se daily shuttle bus available hai kya? Parents campus safety ko lekar bhi confirm karna chahte the.',
      },
      {
        speaker: 'Counselor',
        text: 'Yes Rohan, we run GPS-tracked shuttles across Noida, with 24x7 CCTV perimeter and on-campus medical clinic. You and Mr. Verma can visit this Saturday between 10 AM and 5 PM to meet the CS HOD.',
      },
      {
        speaker: 'Parent',
        text: 'Theek hai, pehle written lateral entry eligibility mail aur Saturday visit confirmation bhej dijiye. Hum Saturday subah 11 baje aayenge.',
      },
    ],
  },
  {
    id: 'SCEN-PUNE-BDES',
    title: 'Sneha Deshmukh — B.Des Studio & Hostel Security',
    studentId: 'STU-104',
    languageLabel: 'Hinglish (English + Marathi)',
    description: 'New lead excited about Pune UX design labs; parent checks girls hostel security and Saturday portfolio visit pass.',
    turns: [
      {
        speaker: 'Counselor',
        text: 'Namaste Mr. Deshmukh and Sneha! I am calling to confirm everything ahead of your Saturday Pune campus visit for B.Des Product Design.',
      },
      {
        speaker: 'Student',
        text: 'Hi ma’am, I checked the prototyping studio photos! Will 1st-year B.Des students get direct UX lab and 3D fabrication access?',
      },
      {
        speaker: 'Counselor',
        text: 'Yes Sneha, studio access starts in Semester 1 itself, and our faculty advisor will walk you through live student prototypes during Saturday’s portfolio review.',
      },
      {
        speaker: 'Parent',
        text: 'Mrs. Deshmukh was asking about girls hostel security and mess facilities for Pune campus. Please share exact hostel fee and safety rules.',
      },
      {
        speaker: 'Counselor',
        text: 'Our Pune residential wing has dedicated female wardens, 24x7 biometric entry, and CCTV perimeter. Twin-sharing AC with 4-meal mess is 1,18,000 per year and triple-sharing non-AC is 88,000. Sending your Saturday pass on WhatsApp now.',
      },
    ],
  },
  {
    id: 'SCEN-LUCKNOW-BBA',
    title: 'Kabir Malhotra — BBA Deposit Retention & Placement Roles',
    studentId: 'STU-105',
    languageLabel: 'English',
    description: 'Parent considers refund of INR 25K registration deposit after hearing rumors about sales-heavy BBA placements at Lucknow.',
    turns: [
      {
        speaker: 'Parent',
        text: 'Meera, we paid the 25,000 registration deposit last week for BBA Digital Business at Lucknow, but Kabir heard placements are mostly sales jobs. Honestly, we are considering requesting a refund.',
      },
      {
        speaker: 'Student',
        text: 'Yeah, I joined because I want product analytics and performance marketing roles, not cold-calling field sales.',
      },
      {
        speaker: 'Counselor',
        text: 'I completely understand why you both raised this directly, and thank you for giving me a chance to share verified data before you decide.',
      },
      {
        speaker: 'Counselor',
        text: 'In our audited 2025–26 BBA Digital Business cohort, 68% of accepted offers were in growth analytics, SEO/performance marketing, and D2C brand management. I can also connect Kabir directly with Riya from Class of 2025, who is now at Nykaa Digital.',
      },
      {
        speaker: 'Student',
        text: 'Speaking with an alumnus actually working in digital marketing would clear things up a lot. Can we set up a 15-minute call tomorrow evening?',
      },
      {
        speaker: 'Counselor',
        text: 'Done Kabir — sending the audited role-wise placement PDF now and locking your 6 PM call with Riya tomorrow.',
      },
    ],
  },
  {
    id: 'SCEN-BLR-MTECH',
    title: 'Ananya Chatterjee — Bengaluru M.Tech Cloud & Shuttle',
    studentId: 'STU-106',
    languageLabel: 'English',
    description: 'Applicant relocating from Kolkata compares GATE scholarship slabs, GPU compute availability, and Whitefield shuttle timings.',
    turns: [
      {
        speaker: 'Counselor',
        text: 'Good morning Mrs. Chatterjee and Ananya, calling from Bengaluru M.Tech Cloud Systems admissions desk.',
      },
      {
        speaker: 'Student',
        text: 'Hi Rohan! I am planning to relocate from Kolkata to Bengaluru for the 2026 batch and wanted to check GATE scholarship slabs and dedicated GPU cluster availability.',
      },
      {
        speaker: 'Counselor',
        text: 'Valid GATE qualifiers receive up to a 25% tuition waiver alongside dedicated cloud GPU sandboxes for weekend industry capstone tracks.',
      },
      {
        speaker: 'Student',
        text: 'That helps! Could you also confirm Whitefield PG shuttle bus timings and Phase 2 NAT exam windows?',
      },
      {
        speaker: 'Counselor',
        text: 'I will share the Whitefield morning/evening shuttle schedule on WhatsApp today along with our Dec 14–16 Phase 2 schedule and application deadline of December 11.',
      },
    ],
  },
];
