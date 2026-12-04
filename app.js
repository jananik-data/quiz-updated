const questions = [
  { text: 'Which tag is a heading?', choices: ['h1', 'p', 'div'], answer: 0 },
  { text: 'Which language styles a page?', choices: ['CSS', 'SQL', 'C++'], answer: 0 },
  { text: 'How many days in a week?', choices: ['5', '7', '9'], answer: 1 }
];

const SVG_NS = 'http://www.w3.org/2000/svg';

// Quiz state
let index = 0;
let score = 0;
let answered = false;
let results = [];
let isTransitioning = false;
let transitionTimer = null;
let counterRaf = null;
let celebrationTimers = [];

// DOM references
const quizCard = document.getElementById('quiz-card');
const quizStage = document.getElementById('quiz-stage');
const resultStage = document.getElementById('result-stage');
const questionEl = document.getElementById('question');
const answersEl = document.getElementById('answers');
const feedbackEl = document.getElementById('feedback');
const nextBtn = document.getElementById('next');
const restartBtn = document.getElementById('restart');
const scoreEl = document.getElementById('score');
const scoreCounterEl = document.getElementById('score-counter');
const scoreTotalEl = document.getElementById('score-total');
const resultTitleEl = document.getElementById('result-title');
const resultBreakdownEl = document.getElementById('result-breakdown');
const trophyWrapEl = document.getElementById('trophy-wrap');
const perfectBadgeEl = document.getElementById('perfect-badge');
const perfectOverlayEl = document.getElementById('perfect-overlay');
const progressLabelEl = document.getElementById('progress-label');
const progressPercentEl = document.getElementById('progress-percent');
const progressBarEl = document.getElementById('progress-bar');
const progressTrackEl = document.querySelector('.progress-track');
const stepDotsContainer = document.getElementById('step-dots');
const soundToggleBtn = document.getElementById('sound-toggle');
const confettiCanvas = document.getElementById('confetti-canvas');

const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------------- Web Audio Sound Effects ---------------- */
const soundFX = (() => {
  let ctx = null;
  let muted = false;

  try {
    muted = window.localStorage.getItem('neonQuizMuted') === 'true';
  } catch {
    muted = false;
  }

  function ensureContext() {
    if (muted) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playTone({ freq, endFreq = freq, duration = 0.14, type = 'sine', gain = 0.11, delay = 0 }) {
    const audio = ensureContext();
    if (!audio) return;

    const start = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const amp = audio.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }

    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(amp);
    amp.connect(audio.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  return {
    isMuted: () => muted,
    toggle() {
      muted = !muted;
      try {
        window.localStorage.setItem('neonQuizMuted', String(muted));
      } catch {
        // Ignore storage errors in restricted contexts
      }
      if (!muted) {
        this.click();
      }
      return muted;
    },
    click() {
      playTone({ freq: 520, endFreq: 740, duration: 0.07, type: 'triangle', gain: 0.07 });
    },
    correct() {
      playTone({ freq: 523.25, duration: 0.12, type: 'triangle', gain: 0.11, delay: 0 });
      playTone({ freq: 659.25, duration: 0.14, type: 'triangle', gain: 0.11, delay: 0.08 });
      playTone({ freq: 783.99, duration: 0.22, type: 'sine', gain: 0.12, delay: 0.16 });
    },
    wrong() {
      playTone({ freq: 240, endFreq: 170, duration: 0.16, type: 'sawtooth', gain: 0.06, delay: 0 });
      playTone({ freq: 185, endFreq: 130, duration: 0.22, type: 'sawtooth', gain: 0.06, delay: 0.11 });
    },
    next() {
      playTone({ freq: 420, endFreq: 660, duration: 0.1, type: 'sine', gain: 0.06 });
    },
    restart() {
      playTone({ freq: 340, endFreq: 680, duration: 0.14, type: 'triangle', gain: 0.08, delay: 0 });
      playTone({ freq: 510, endFreq: 860, duration: 0.14, type: 'sine', gain: 0.07, delay: 0.07 });
    },
    complete(isPerfect) {
      if (isPerfect) {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((n, i) => {
          playTone({ freq: n, duration: 0.24, type: 'triangle', gain: 0.12, delay: i * 0.09 });
        });
        playTone({ freq: 1318.5, duration: 0.42, type: 'sine', gain: 0.11, delay: 0.38 });
      } else {
        playTone({ freq: 440, duration: 0.16, type: 'triangle', gain: 0.09, delay: 0 });
        playTone({ freq: 554.37, duration: 0.22, type: 'sine', gain: 0.09, delay: 0.1 });
      }
    }
  };
})();

function syncSoundButtonUI() {
  const muted = soundFX.isMuted();
  soundToggleBtn.classList.toggle('muted', muted);
  soundToggleBtn.setAttribute('aria-pressed', String(muted));
  const label = soundToggleBtn.querySelector('.sound-label');
  if (label) {
    label.textContent = muted ? 'Muted' : 'Sound On';
  }
}

/* ---------------- Confetti Particle Engine ---------------- */
const confetti = (() => {
  const ctx = confettiCanvas ? confettiCanvas.getContext('2d') : null;
  const colors = ['#00f0ff', '#ff2a85', '#00ff9d', '#ffe66d', '#a855f7', '#ffffff'];
  let particles = [];
  let rafId = null;
  let width = 0;
  let height = 0;

  function resize() {
    if (!confettiCanvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    confettiCanvas.width = Math.floor(width * dpr);
    confettiCanvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  if (typeof window !== 'undefined') {
    resize();
    window.addEventListener('resize', resize);
  }

  function step() {
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);

    particles = particles.filter((p) => p.alpha > 0.02 && p.y < height + 40);

    for (const p of particles) {
      p.vy += p.gravity;
      p.vx *= p.drag;
      p.vy *= p.drag;
      p.x += p.vx;
      p.y += p.vy;
      p.rotation += p.spin;
      p.alpha -= p.decay;

      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;

      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.48, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.size / 2, -p.size * 0.32, p.size, p.size * 0.64);
      }
      ctx.restore();
    }

    if (particles.length > 0) {
      rafId = window.requestAnimationFrame(step);
    } else {
      ctx.clearRect(0, 0, width, height);
      rafId = null;
    }
  }

  function burst({ originX, originY, count = 55, spread = Math.PI * 2, baseAngle = -Math.PI / 2, speedMin = 4, speedMax = 11 }) {
    if (!ctx || prefersReducedMotion()) return;
    if (!width || !height) resize();

    for (let i = 0; i < count; i++) {
      const angle = baseAngle + (Math.random() - 0.5) * spread;
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 6 + Math.random() * 6,
        color: colors[Math.floor(Math.random() * colors.length)],
        shape: Math.random() > 0.35 ? 'rect' : 'circle',
        rotation: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.24,
        gravity: 0.24,
        drag: 0.985,
        alpha: 1,
        decay: 0.011 + Math.random() * 0.008
      });
    }

    if (!rafId) {
      rafId = window.requestAnimationFrame(step);
    }
  }

  function clear() {
    particles = [];
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (ctx) {
      ctx.clearRect(0, 0, width, height);
    }
  }

  return { burst, clear };
})();

/* ---------------- UI Helpers ---------------- */
function createStatusSvg(isCorrect) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', isCorrect ? '#00ff9d' : '#ff3b6b');
  svg.setAttribute('stroke-width', '3');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('status-svg');

  if (isCorrect) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M5 13l4 4L19 7');
    svg.appendChild(path);
  } else {
    const p1 = document.createElementNS(SVG_NS, 'path');
    p1.setAttribute('d', 'M6 6l12 12');
    const p2 = document.createElementNS(SVG_NS, 'path');
    p2.setAttribute('d', 'M18 6L6 18');
    svg.appendChild(p1);
    svg.appendChild(p2);
  }
  return svg;
}

function updateProgressUI(completedCount, isResultScreen = false) {
  const total = questions.length;
  const pct = Math.round((completedCount / total) * 100);

  if (isResultScreen) {
    progressLabelEl.textContent = `Completed ${total} of ${total}`;
  } else {
    progressLabelEl.textContent = `Question ${index + 1} of ${total}`;
  }

  progressPercentEl.textContent = `${pct}%`;
  progressBarEl.style.width = `${pct}%`;
  progressTrackEl.setAttribute('aria-valuenow', String(pct));

  const dots = stepDotsContainer.querySelectorAll('.step-dot');
  dots.forEach((dot, dotIdx) => {
    dot.className = 'step-dot';
    if (dotIdx < results.length) {
      dot.classList.add(results[dotIdx] ? 'done-correct' : 'done-wrong');
    } else if (!isResultScreen && dotIdx === index) {
      dot.classList.add('active');
    }
  });
}

function triggerClassAnimation(el, className) {
  el.classList.remove(className);
  // Force style reflow so repeated transitions animate reliably
  void el.offsetWidth;
  el.classList.add(className);
}

function clearPendingTimers() {
  if (transitionTimer) {
    window.clearTimeout(transitionTimer);
    transitionTimer = null;
  }
  if (counterRaf) {
    window.cancelAnimationFrame(counterRaf);
    counterRaf = null;
  }
  celebrationTimers.forEach((id) => window.clearTimeout(id));
  celebrationTimers = [];
}

function stopCelebration() {
  clearPendingTimers();
  perfectOverlayEl.classList.remove('active');
  perfectBadgeEl.hidden = true;
  confetti.clear();
}

function launchFullScreenCelebration() {
  perfectOverlayEl.classList.add('active');
  perfectBadgeEl.hidden = false;

  const w = window.innerWidth || 800;
  const h = window.innerHeight || 600;

  confetti.burst({ originX: w * 0.15, originY: h * 0.78, count: 75, spread: 1.1, baseAngle: -Math.PI * 0.35, speedMin: 7, speedMax: 15 });
  confetti.burst({ originX: w * 0.85, originY: h * 0.78, count: 75, spread: 1.1, baseAngle: -Math.PI * 0.65, speedMin: 7, speedMax: 15 });

  celebrationTimers.push(
    window.setTimeout(() => {
      confetti.burst({ originX: w * 0.5, originY: h * 0.32, count: 95, spread: Math.PI * 2, speedMin: 5, speedMax: 13 });
    }, 350),
    window.setTimeout(() => {
      confetti.burst({ originX: w * 0.28, originY: h * 0.45, count: 65, spread: Math.PI * 1.6, speedMin: 5, speedMax: 12 });
      confetti.burst({ originX: w * 0.72, originY: h * 0.45, count: 65, spread: Math.PI * 1.6, speedMin: 5, speedMax: 12 });
    }, 850),
    window.setTimeout(() => {
      confetti.burst({ originX: w * 0.5, originY: h * 0.25, count: 80, spread: Math.PI * 2, speedMin: 4, speedMax: 11 });
    }, 1450)
  );
}

function animateScoreCounter(targetScore) {
  scoreCounterEl.classList.remove('pop');
  if (prefersReducedMotion() || targetScore === 0) {
    scoreCounterEl.textContent = String(targetScore);
    scoreCounterEl.classList.add('pop');
    return;
  }

  const duration = 680;
  const startTime = performance.now();

  function tick(now) {
    const elapsed = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - elapsed, 3);
    const currentVal = Math.round(eased * targetScore);
    scoreCounterEl.textContent = String(currentVal);

    if (elapsed < 1) {
      counterRaf = window.requestAnimationFrame(tick);
    } else {
      scoreCounterEl.textContent = String(targetScore);
      scoreCounterEl.classList.add('pop');
      counterRaf = null;
    }
  }

  scoreCounterEl.textContent = '0';
  counterRaf = window.requestAnimationFrame(tick);
}

/* ---------------- Core Quiz Logic ---------------- */
function handleAnswerClick(choiceIndex, clickedBtn) {
  if (answered || isTransitioning) return;

  answered = true;
  const current = questions[index];
  const isCorrect = choiceIndex === current.answer;
  const allButtons = Array.from(answersEl.querySelectorAll('button'));

  allButtons.forEach((btn, idx) => {
    btn.disabled = true;
    if (idx !== choiceIndex) {
      btn.classList.add('muted-option');
    }
  });

  results[index] = isCorrect;

  if (isCorrect) {
    score += 1;
    clickedBtn.classList.add('correct');
    clickedBtn.appendChild(createStatusSvg(true));
    feedbackEl.textContent = 'Correct!';
    feedbackEl.className = 'feedback-banner visible is-correct';
    soundFX.correct();

    const rect = clickedBtn.getBoundingClientRect();
    confetti.burst({
      originX: rect.left + rect.width / 2,
      originY: rect.top + rect.height / 2,
      count: 60,
      spread: Math.PI * 1.4,
      baseAngle: -Math.PI / 2,
      speedMin: 4,
      speedMax: 10
    });
  } else {
    clickedBtn.classList.add('wrong');
    clickedBtn.appendChild(createStatusSvg(false));

    const correctBtn = allButtons[current.answer];
    if (correctBtn) {
      correctBtn.classList.remove('muted-option');
      correctBtn.classList.add('correct-reveal');
    }

    feedbackEl.textContent = `Incorrect. The correct answer is ${current.choices[current.answer]}.`;
    feedbackEl.className = 'feedback-banner visible is-wrong';
    soundFX.wrong();
  }

  updateProgressUI(index + 1, false);
  nextBtn.disabled = false;
}

function render() {
  const current = questions[index];

  quizStage.hidden = false;
  resultStage.hidden = true;
  answered = false;

  questionEl.textContent = current.text;
  feedbackEl.textContent = '';
  feedbackEl.className = 'feedback-banner';
  scoreEl.textContent = '';
  nextBtn.disabled = true;
  nextBtn.textContent = index === questions.length - 1 ? 'Finish Quiz' : 'Next';

  answersEl.innerHTML = '';
  current.choices.forEach((choiceText, choiceIndex) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'answer-btn';
    btn.dataset.letter = String.fromCharCode(65 + choiceIndex);
    btn.textContent = choiceText;
    btn.addEventListener('click', () => handleAnswerClick(choiceIndex, btn));
    answersEl.appendChild(btn);
  });

  updateProgressUI(index, false);
}

function showResults() {
  isTransitioning = false;
  quizStage.hidden = true;
  quizStage.classList.remove('stage-leave', 'stage-enter');
  resultStage.hidden = false;
  triggerClassAnimation(resultStage, 'stage-enter');

  updateProgressUI(questions.length, true);

  const total = questions.length;
  const isPerfect = score === total;
  scoreTotalEl.textContent = String(total);
  scoreEl.textContent = `Final Score: ${score} out of ${total}`;

  trophyWrapEl.classList.remove('is-perfect', 'is-low');
  if (isPerfect) {
    trophyWrapEl.classList.add('is-perfect');
    resultTitleEl.textContent = 'PERFECT ARENA MASTER!';
    launchFullScreenCelebration();
  } else if (score === 2) {
    resultTitleEl.textContent = 'GREAT PERFORMANCE!';
  } else {
    trophyWrapEl.classList.add('is-low');
    resultTitleEl.textContent = 'GOOD TRY — PLAY AGAIN!';
  }

  resultBreakdownEl.innerHTML = '';
  results.forEach((ok, idx) => {
    const pill = document.createElement('span');
    pill.className = `breakdown-pill ${ok ? 'is-correct' : 'is-wrong'}`;
    pill.textContent = `Q${idx + 1}: ${ok ? 'Correct' : 'Incorrect'}`;
    resultBreakdownEl.appendChild(pill);
  });

  animateScoreCounter(score);
  soundFX.complete(isPerfect);
}

function advanceQuiz() {
  if (!answered || isTransitioning) return;

  isTransitioning = true;
  nextBtn.disabled = true;
  soundFX.next();

  const leaveDelay = prefersReducedMotion() ? 10 : 190;
  quizStage.classList.remove('stage-enter');
  quizStage.classList.add('stage-leave');

  transitionTimer = window.setTimeout(() => {
    transitionTimer = null;
    quizStage.classList.remove('stage-leave');

    if (index < questions.length - 1) {
      index += 1;
      render();
      triggerClassAnimation(quizStage, 'stage-enter');
      isTransitioning = false;
    } else {
      showResults();
    }
  }, leaveDelay);
}

function restartQuiz() {
  stopCelebration();
  index = 0;
  score = 0;
  answered = false;
  results = [];
  isTransitioning = false;

  soundFX.restart();
  render();
  triggerClassAnimation(quizCard, 'card-restart');
  triggerClassAnimation(quizStage, 'stage-enter');
}

/* ---------------- Event Wiring & Init ---------------- */
nextBtn.addEventListener('click', advanceQuiz);
restartBtn.addEventListener('click', restartQuiz);
soundToggleBtn.addEventListener('click', () => {
  soundFX.toggle();
  syncSoundButtonUI();
});

syncSoundButtonUI();
render();
