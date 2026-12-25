/**
 * Visual celebration effects and unified motion preference helpers.
 * Kept dependency-free to avoid circular imports with renderer/dom modules.
 */

let scoreRingRafId = null;
let confettiRafId = null;
let confettiCanvas = null;
let confettiResizeHandler = null;

const CONFETTI_COLORS = ["#3b5bdb", "#1b8a5a", "#f59f00", "#4dabf7", "#ff6b6b"];

export function isSystemReducedMotion() {
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
}

export function isReducedMotion() {
  return isSystemReducedMotion() || document.documentElement.dataset.motion === "reduced";
}

export function applyMotionPreference(motion) {
  const normalized = motion === "reduced" ? "reduced" : "full";
  document.documentElement.dataset.motion = normalized;
  if (normalized === "reduced") {
    cancelCelebrationEffects();
  }
}

function cancelConfetti() {
  if (confettiRafId !== null) {
    cancelAnimationFrame(confettiRafId);
    confettiRafId = null;
  }
  if (confettiResizeHandler) {
    window.removeEventListener("resize", confettiResizeHandler);
    confettiResizeHandler = null;
  }
  if (confettiCanvas) {
    confettiCanvas.remove();
    confettiCanvas = null;
  }
}

export function cancelCelebrationEffects() {
  if (scoreRingRafId !== null) {
    cancelAnimationFrame(scoreRingRafId);
    scoreRingRafId = null;
  }
  cancelConfetti();
}

export function animateScoreRing({ ringCircleEl, valueEl, rate, durationMs = 650 }) {
  if (scoreRingRafId !== null) {
    cancelAnimationFrame(scoreRingRafId);
    scoreRingRafId = null;
  }
  if (!ringCircleEl || !valueEl) return;

  const targetRate = Math.max(0, Math.min(100, Math.round(Number(rate) || 0)));
  const radius = Number(ringCircleEl.getAttribute("r")) || 52;
  const circumference = 2 * Math.PI * radius;

  ringCircleEl.style.strokeDasharray = String(circumference);
  ringCircleEl.classList.remove("is-tier-perfect", "is-tier-high", "is-tier-normal");
  if (targetRate === 100) {
    ringCircleEl.classList.add("is-tier-perfect");
  } else if (targetRate >= 80) {
    ringCircleEl.classList.add("is-tier-high");
  } else {
    ringCircleEl.classList.add("is-tier-normal");
  }

  const targetOffset = circumference * (1 - targetRate / 100);
  if (isReducedMotion() || durationMs <= 0) {
    ringCircleEl.style.strokeDashoffset = String(targetOffset);
    valueEl.textContent = `${targetRate}%`;
    return;
  }

  ringCircleEl.style.strokeDashoffset = String(circumference);
  valueEl.textContent = "0%";
  const startTime = performance.now();
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

  const step = (now) => {
    const elapsed = now - startTime;
    const progress = Math.min(1, elapsed / durationMs);
    const eased = easeOutCubic(progress);
    const currentRate = Math.round(targetRate * eased);
    const currentOffset = circumference * (1 - (targetRate * eased) / 100);

    ringCircleEl.style.strokeDashoffset = String(currentOffset);
    valueEl.textContent = `${currentRate}%`;

    if (progress < 1) {
      scoreRingRafId = requestAnimationFrame(step);
    } else {
      ringCircleEl.style.strokeDashoffset = String(targetOffset);
      valueEl.textContent = `${targetRate}%`;
      scoreRingRafId = null;
    }
  };

  scoreRingRafId = requestAnimationFrame(step);
}

export function launchConfetti({ rate, total }) {
  if (isReducedMotion()) return false;

  const isPerfect = rate === 100 && total >= 3;
  const isHigh = rate >= 80 && total >= 5;
  if (!isPerfect && !isHigh) return false;

  cancelConfetti();

  const canvas = document.createElement("canvas");
  canvas.className = "confetti-canvas";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  confettiCanvas = canvas;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    cancelConfetti();
    return false;
  }

  let width = 0;
  let height = 0;
  const syncSize = () => {
    width = window.innerWidth;
    height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  syncSize();
  confettiResizeHandler = syncSize;
  window.addEventListener("resize", confettiResizeHandler);

  const count = isPerfect ? 56 : 40;
  const originY = Math.min(height * 0.25, 200);
  const particles = Array.from({ length: count }, (_, idx) => ({
    x: width * (0.2 + Math.random() * 0.6),
    y: originY,
    vx: (Math.random() - 0.5) * 320,
    vy: -(140 + Math.random() * 240),
    w: 6 + Math.random() * 4,
    h: 4 + Math.random() * 3,
    rotation: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * 10,
    swayPhase: Math.random() * Math.PI * 2,
    color: CONFETTI_COLORS[idx % CONFETTI_COLORS.length],
    lifeMs: 1750 + Math.random() * 500,
    ageMs: 0,
  }));

  const gravity = 620;
  const drag = 0.99;
  const fadeMs = 450;
  const startTime = performance.now();
  let lastTime = startTime;

  const tick = (now) => {
    const dtMs = Math.min(50, Math.max(0, now - lastTime));
    const dt = dtMs / 1000;
    lastTime = now;

    if (now - startTime > 2500) {
      cancelConfetti();
      return;
    }

    ctx.clearRect(0, 0, width, height);
    let aliveCount = 0;

    particles.forEach((p) => {
      p.ageMs += dtMs;
      if (p.ageMs >= p.lifeMs) return;

      p.vy += gravity * dt;
      p.vx *= Math.pow(drag, dt * 60);
      p.x += (p.vx + Math.sin(p.swayPhase + p.ageMs * 0.008) * 18) * dt;
      p.y += p.vy * dt;
      p.rotation += p.vRot * dt;

      if (p.y > height + 30) return;

      aliveCount += 1;
      const remaining = p.lifeMs - p.ageMs;
      const alpha = remaining < fadeMs ? Math.max(0, remaining / fadeMs) : 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    });

    if (aliveCount === 0) {
      cancelConfetti();
      return;
    }

    confettiRafId = requestAnimationFrame(tick);
  };

  confettiRafId = requestAnimationFrame(tick);
  return true;
}
