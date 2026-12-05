import { icon } from "../dom.js";

export function renderLanding(authNavigation) {
  const accountActions = renderLandingActions(authNavigation);
  return `
    <section class="hero container py-5">
      <div class="row align-items-center g-5">
        <div class="col-lg-7">
          <p class="eyebrow">UTME preparation, built for focus</p>
          <h1 class="display-3 fw-bold">Practice with purpose.<br><span>Walk in prepared.</span></h1>
          <p class="lead text-secondary mt-4">
            Study syllabus topics with your AI tutor, explore lessons as slides, and prepare
            for exam day with timed, year-specific UTME mock exams.
          </p>
          <div class="d-flex flex-wrap align-items-center gap-3 mt-4" id="landing-account-actions">${accountActions}</div>
          <div class="mt-4 p-3 rounded-3 bg-light border">
            <div class="small text-secondary">1-year mock access</div>
            <div class="fs-5">
              <del class="text-secondary">₦4,500</del>
              <strong class="text-success ms-2">₦2,900 with a referral code</strong>
            </div>
            <p class="small text-secondary mb-0 mt-1">Use a valid sales-agent referral code when you register or before your first subscription payment.</p>
          </div>
          <p class="small text-secondary mt-3 mb-0">AI lessons and voiceovers use separate AI credits.</p>
        </div>
        <div class="col-lg-5">
          <div class="exam-card card text-bg-dark border-0 shadow-lg">
            <div class="card-body p-4 p-md-5">
              <div class="d-flex justify-content-between align-items-center small text-uppercase fw-semibold">
                <span><span class="status-dot me-2"></span>Full mock format</span>
                <span class="badge rounded-pill text-bg-success">2021</span>
              </div>
              <div class="d-flex align-items-baseline gap-2 mt-5">
                <span class="display-1 fw-bold">180</span>
                <span class="text-white-50">questions when available</span>
              </div>
              <div class="progress mt-3" role="progressbar" aria-label="Example exam progress" aria-valuenow="43" aria-valuemin="0" aria-valuemax="100">
                <div class="progress-bar bg-lime" style="width: 43%"></div>
              </div>
              <div class="d-flex justify-content-between mt-3 small text-white-50">
                <span>4 selected subjects</span>
                <strong class="text-white">02:00:00</strong>
              </div>
              <div class="d-flex flex-wrap gap-2 mt-4">
                <span class="badge subject-badge">English</span>
                <span class="badge subject-badge">Mathematics</span>
                <span class="badge subject-badge">Biology</span>
                <span class="badge subject-badge">Economics</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="container py-4" aria-label="Exam format">
      <div class="row g-3">
        <div class="col-4"><div class="fact-card"><strong>180</strong><span>questions targeted per mock</span></div></div>
        <div class="col-4"><div class="fact-card"><strong>2 hours</strong><span>timed exam session</span></div></div>
        <div class="col-4"><div class="fact-card"><strong>One year</strong><span>per mock attempt</span></div></div>
      </div>
    </section>

    <section class="container py-5 my-lg-4" id="how-it-works">
      <div class="row mb-4">
        <div class="col-lg-8">
          <p class="eyebrow">A clear path to preparation</p>
          <h2 class="h1 fw-bold">Learn. Practise. Take your mock.</h2>
          <p class="text-secondary">Build your understanding topic by topic, then put your preparation to the test.</p>
        </div>
      </div>
      <div class="row g-3">
        <div class="col-md-4">
          <article class="card h-100 step-card">
            <div class="card-body p-4">
              <span class="icon-feature">${icon("book-open")}</span>
              <span class="step-number ms-2">01</span>
              <h3 class="h5 mt-4">Explore syllabus topics</h3>
              <p class="text-secondary mb-0">Choose a subject and topic in Practise to focus your study.</p>
            </div>
          </article>
        </div>
        <div class="col-md-4">
          <article class="card h-100 step-card">
            <div class="card-body p-4">
              <span class="icon-feature">${icon("circle-play")}</span>
              <span class="step-number ms-2">02</span>
              <h3 class="h5 mt-4">Learn with your AI tutor</h3>
              <p class="text-secondary mb-0">Create concise lesson slides, export them to PowerPoint, and add an optional downloadable voiceover.</p>
            </div>
          </article>
        </div>
        <div class="col-md-4">
          <article class="card h-100 step-card">
            <div class="card-body p-4">
              <span class="icon-feature">${icon("timer")}</span>
              <span class="step-number ms-2">03</span>
              <h3 class="h5 mt-4">Take a timed mock</h3>
              <p class="text-secondary mb-0">Prepare questions for your four subjects and selected year, then review your answers after the exam.</p>
            </div>
          </article>
        </div>
      </div>
    </section>

    <section class="container py-5" id="faq" aria-labelledby="faq-title">
      <div class="row mb-4">
        <div class="col-lg-8">
          <p class="eyebrow">Good to know</p>
          <h2 class="h1 fw-bold" id="faq-title">Frequently asked questions</h2>
        </div>
      </div>
      <div class="faq-list">
        <details class="faq-item">
          <summary>What can I practise on UTME GoodScores?</summary>
          <div class="faq-answer">Study syllabus topics with AI lessons, or take an AI-generated CBT practice for one subject. Choose 20–60 questions, a 10–60 minute timer, and a topic or subtopic. Practice generation is free and requires at least 50 AI credits in your balance.</div>
        </details>
        <details class="faq-item">
          <summary>Are mock exam questions official JAMB questions?</summary>
          <div class="faq-answer"><strong>Yes. Year-based mock exams use official historical JAMB UTME questions from past exam years.</strong> These are separate from AI subject-practice questions, which are original, generated with syllabus guidance, and are not official JAMB questions. AI content can be inaccurate, so check it against trusted study materials. UTME GoodScores is an independent preparation service, not affiliated with JAMB.</div>
        </details>
        <details class="faq-item">
          <summary>What does one-year mock access include?</summary>
          <div class="faq-answer">A paid subscription provides one year of access to timed UTME mock exams for four selected subjects. A mock targets up to 180 questions, depending on question availability, and paid access can be used on up to two authorized devices. AI lessons and voiceovers use separate credits.</div>
        </details>
        <details class="faq-item">
          <summary>How much does mock access cost, and how do I get the referral price?</summary>
          <div class="faq-answer">The displayed price is ₦4,500 for one year, or ₦2,900 with a valid sales-agent referral code. Enter the code during registration or before your first subscription payment. Prices may change.</div>
        </details>
        <details class="faq-item">
          <summary>How do AI credits work?</summary>
          <div class="faq-answer">New student accounts receive 100 free AI credits on registration. A standard AI lesson costs 25 credits, a comprehensive lesson costs 40, a voiceover costs 45, and a slide explanation costs 10. AI practice generation is free but requires at least 50 credits available. Additional credit packages are available in your account.</div>
        </details>
      </div>
    </section>
  `;
}

export function renderLandingActions(authNavigation) {
  if (authNavigation?.known && authNavigation.authenticated) {
    return `<a class="btn btn-primary btn-lg" href="#${authNavigation.homeRoute}">${icon("layout-dashboard")} ${authNavigation.homeLabel}</a>`;
  }
  return `
    <a class="btn btn-primary btn-lg" href="#/register">${icon("user-plus")} Create your account</a>
    <a class="btn btn-outline-success btn-lg" href="#/login">${icon("log-in")} Sign in</a>
  `;
}
