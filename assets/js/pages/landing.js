import { icon } from "../dom.js";

export function renderLanding(authNavigation) {
  const accountActions = renderLandingActions(authNavigation);
  return `
    <section class="hero container">
      <div class="row align-items-center g-4 g-lg-5">
        <div class="col-lg-7">
          <h1 class="display-3 fw-bold">Prepare for UTME<br><span>with confidence.</span></h1>
          <p class="lead text-secondary mt-3">
            Study your syllabus, practise questions, and take timed mocks—all in one place.
          </p>
          <div class="d-flex flex-wrap align-items-center gap-3 mt-3" id="landing-account-actions">${accountActions}</div>
          <div class="landing-price mt-3 p-3 p-sm-4 rounded-3 border">
            <div class="d-flex flex-wrap justify-content-between align-items-baseline gap-2">
              <span class="small fw-semibold text-secondary">One year of mock access</span>
              <span class="small text-secondary">Standard <del>₦4,500</del></span>
            </div>
            <p class="mb-1 mt-2"><strong class="fs-4">₦2,900</strong> <span class="text-secondary">with a valid referral code</span></p>
            <p class="small text-secondary mb-0">Enter the code during registration or before your first subscription payment. Prices may change.</p>
          </div>
          <p class="small text-secondary mt-3 mb-0">AI lessons and voiceovers use separate AI credits.</p>
        </div>
        <div class="col-lg-5">
          <div class="exam-preview card border-0 shadow-sm">
            <div class="exam-preview-header p-4">
              <div class="d-flex justify-content-between align-items-center gap-3">
                <div>
                  <p class="small text-uppercase fw-semibold mb-2">Mock exam preview</p>
                  <h2 class="h4 fw-bold mb-0">Your exam, your subjects</h2>
                </div>
                <span class="exam-preview-icon">${icon("clipboard-list")}</span>
              </div>
            </div>
            <div class="card-body p-4">
              <div class="d-flex justify-content-between align-items-center pb-3 border-bottom">
                <span class="small text-secondary">Timed practice</span>
                <span class="small fw-semibold">${icon("timer")} 2 hours</span>
              </div>
              <div class="d-flex justify-content-between align-items-baseline mt-4 mb-2">
                <h3 class="h6 fw-bold mb-0">Choose four subjects</h3>
                <span class="small text-secondary">Up to 180 questions</span>
              </div>
              <div class="exam-subject-list">
                <div>${icon("check")}<span>English</span><span>Selected</span></div>
                <div>${icon("check")}<span>Mathematics</span><span>Selected</span></div>
                <div>${icon("check")}<span>Biology</span><span>Selected</span></div>
                <div>${icon("check")}<span>Economics</span><span>Selected</span></div>
              </div>
              <p class="small text-secondary mt-3 mb-0">Choose an available year when preparing your mock.</p>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="container py-4" aria-label="Exam format">
      <div class="row g-3">
        <div class="col-4"><div class="fact-card"><strong>4 subjects</strong><span>English plus your selected subjects</span></div></div>
        <div class="col-4"><div class="fact-card"><strong>Up to 180</strong><span>questions, per timed mock</span></div></div>
        <div class="col-4"><div class="fact-card"><strong>2 hours</strong><span>for each timed mock</span></div></div>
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
              <p class="text-secondary mb-0">Choose a subject and syllabus topic to focus your study.</p>
            </div>
          </article>
        </div>
        <div class="col-md-4">
          <article class="card h-100 step-card">
            <div class="card-body p-4">
              <span class="icon-feature">${icon("circle-play")}</span>
              <span class="step-number ms-2">02</span>
              <h3 class="h5 mt-4">Learn with your AI tutor</h3>
              <p class="text-secondary mb-0">Use focused slide lessons or in-depth written lessons, then ask follow-up questions about a topic.</p>
            </div>
          </article>
        </div>
        <div class="col-md-4">
          <article class="card h-100 step-card">
            <div class="card-body p-4">
              <span class="icon-feature">${icon("timer")}</span>
              <span class="step-number ms-2">03</span>
              <h3 class="h5 mt-4">Take a timed mock</h3>
              <p class="text-secondary mb-0">Choose an available exam year, take a timed mock for your four subjects, and review your answers afterwards.</p>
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
          <div class="faq-answer">New student accounts receive 100 free AI credits on registration. A standard AI lesson costs 25 credits, a comprehensive lesson costs 40, a voiceover costs 45, slide explanations cost 10, and comprehensive lesson follow-up questions cost 25 credits. AI practice generation is free but requires at least 50 credits available. Additional credit packages are available in your account.</div>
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
    <a class="btn btn-primary btn-lg" href="#/register">${icon("user-plus")} Create account</a>
    <a class="landing-signin-link" href="#/login">Already have an account? Sign in</a>
  `;
}
