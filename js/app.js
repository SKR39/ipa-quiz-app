/**
 * Application entry point: session lifecycle, event binding, and user action handlers.
 */

import { dom } from "./dom.js";
import {
  applyMotionPreference,
  cancelCelebrationEffects,
  isSystemReducedMotion,
} from "./effects.js";
import { QuizSession, evaluateTextAnswer, normalizeAnswer } from "./quiz.js";
import {
  appendHintElement,
  renderAnswerInputs,
  renderAnswerOutcome,
  renderExampleBox,
  renderHintButtonState,
  renderIpaComparison,
  renderLearningDashboard,
  renderPrompt,
  renderQuestionView,
  retriggerClass,
  syncAudioButtonsSupport,
  syncControlsFromSession,
  updateSegmentedActive,
} from "./renderer.js";
import { initSpeech, speakText, stopSpeech } from "./speech.js";
import { computeWeaknessStats, getLocalDateKey } from "./srs.js";
import {
  exportProgressJson,
  loadProgress,
  parseImportedProgress,
  recordItemReview,
  resetProgress,
  saveProgress,
} from "./storage.js";
import { APP_VERSION } from "./version.js";

let session = null;
let progressState = null;
let speakingTimer = null;

function playWithIndicator(btn, text) {
  if (!text) return;
  const clear = () => {
    btn.classList.remove("is-speaking");
    if (speakingTimer) {
      clearTimeout(speakingTimer);
      speakingTimer = null;
    }
  };
  const started = speakText(text, { onEnd: clear });
  if (!started) return;
  btn.classList.add("is-speaking");
  speakingTimer = setTimeout(
    () => stopSpeech(),
    Math.min(15000, Math.max(4000, text.length * 160))
  );
}

function syncAndSavePrefs() {
  if (!session || !progressState) return;
  progressState.prefs = {
    mode: session.mode,
    phraseSpeed: session.phraseSpeed,
    answerMode: session.answerMode,
    levelFilter: session.levelFilter,
    sessionLimit: session.sessionLimit,
    deckMode: session.deckMode,
    motion: session.motion,
  };
  saveProgress(progressState);
}

function showBackupStatus(message, isError = false) {
  dom.backupStatusMsg.hidden = false;
  dom.backupStatusMsg.textContent = message;
  dom.backupStatusMsg.classList.toggle("is-error", isError);
  dom.backupStatusMsg.classList.toggle("is-success", !isError);
  retriggerClass(dom.backupStatusMsg, "is-popping");
}

function setStatsPanelOpen(isOpen) {
  dom.statsPanel.hidden = !isOpen;
  dom.toggleStatsBtn.setAttribute("aria-expanded", String(isOpen));
  if (isOpen) {
    dom.motionSystemNote.hidden = !isSystemReducedMotion();
    renderLearningDashboard(session, progressState);
    retriggerClass(dom.statsPanel, "is-opening");
  }
}

function commitAnswer({ isCorrect, userAnswer = "", gaveUp = false }) {
  dom.homophoneNotice.hidden = true;
  const srsResult = recordItemReview(progressState, session.currentItem.id, {
    isCorrect,
    gaveUp,
    revealedHintCount: session.revealedHintCount,
  });
  session.recordAnswer({ isCorrect, userAnswer, gaveUp, srsResult });
  renderAnswerOutcome(session, handleChoiceSelect);
  renderLearningDashboard(session, progressState);
  if (!isCorrect && !gaveUp && session.answerMode === "text") {
    retriggerClass(dom.textAnswerInput, "is-shaking");
  }
}

function resetDeckAndRender(customItems = null) {
  stopSpeech();
  session.resetDeck(customItems);
  renderQuestionView(session, handleChoiceSelect);
}

function handleChoiceSelect(choiceText) {
  const item = session.currentItem;
  if (!item || session.answeredState) return;

  const isCorrect = normalizeAnswer(choiceText) === normalizeAnswer(item.text);
  commitAnswer({ isCorrect, userAnswer: choiceText, gaveUp: false });
}

function handleTextSubmit(event) {
  event.preventDefault();
  const item = session.currentItem;
  if (!item || session.answeredState) return;

  const rawValue = dom.textAnswerInput.value;
  const evaluation = evaluateTextAnswer(item, rawValue);

  if (evaluation.status === "empty") {
    dom.textAnswerInput.focus();
    retriggerClass(dom.textAnswerInput, "is-shaking");
    return;
  }

  if (evaluation.status === "homophone") {
    dom.homophoneNotice.hidden = false;
    dom.homophoneNotice.textContent = `「${evaluation.matched}」は同音異義語です！ヒントを確認して、この問題のスペルを入力してみてください。`;
    retriggerClass(dom.homophoneNotice, "is-popping");
    retriggerClass(dom.textAnswerInput, "is-shaking");
    dom.textAnswerInput.select();
    return;
  }

  commitAnswer({
    isCorrect: evaluation.status === "correct",
    userAnswer: rawValue.trim(),
    gaveUp: false,
  });
}

function handleGiveUp() {
  if (!session.currentItem || session.answeredState) return;
  commitAnswer({ isCorrect: false, userAnswer: "", gaveUp: true });
}

function handleRevealExample() {
  if (!session || !session.answeredState) return;
  if (session.revealExample()) {
    renderExampleBox(session);
  }
}

function handleNextQuestion() {
  if (!session || !session.answeredState) return;
  stopSpeech();
  session.nextQuestion();
  renderQuestionView(session, handleChoiceSelect);
}

function bindSegmentedGroup(container, attrName, onSelect) {
  container.addEventListener("click", (e) => {
    const btn = e.target.closest(`button[${attrName}]`);
    if (!btn) return;
    onSelect(btn.getAttribute(attrName));
  });
}

function bindEvents() {
  bindSegmentedGroup(dom.modeGroup, "data-mode", (newMode) => {
    if (newMode === session.mode) return;
    session.mode = newMode;
    updateSegmentedActive(dom.modeGroup, "data-mode", newMode);
    dom.ipaSpeedWrapper.hidden = newMode !== "phrase";
    syncAndSavePrefs();
    renderLearningDashboard(session, progressState);
    resetDeckAndRender();
  });

  bindSegmentedGroup(dom.ipaSpeedGroup, "data-speed", (newSpeed) => {
    if (newSpeed === session.phraseSpeed) return;
    session.phraseSpeed = newSpeed;
    updateSegmentedActive(dom.ipaSpeedGroup, "data-speed", newSpeed);
    syncAndSavePrefs();
    renderPrompt(session);
    if (session.answeredState && session.currentItem) {
      renderIpaComparison(session, session.currentItem);
    }
  });

  bindSegmentedGroup(dom.answerModeGroup, "data-answer-mode", (newAnswerMode) => {
    if (newAnswerMode === session.answerMode) return;
    session.answerMode = newAnswerMode;
    updateSegmentedActive(dom.answerModeGroup, "data-answer-mode", newAnswerMode);
    syncAndSavePrefs();
    renderAnswerInputs(session, handleChoiceSelect);
  });

  bindSegmentedGroup(dom.deckModeGroup, "data-deck-mode", (newDeckMode) => {
    if (newDeckMode === session.deckMode) return;
    session.deckMode = newDeckMode;
    updateSegmentedActive(dom.deckModeGroup, "data-deck-mode", newDeckMode);
    syncAndSavePrefs();
    renderLearningDashboard(session, progressState);
    resetDeckAndRender();
  });

  dom.levelSelect.addEventListener("change", () => {
    session.levelFilter = dom.levelSelect.value;
    syncAndSavePrefs();
    renderLearningDashboard(session, progressState);
    resetDeckAndRender();
  });

  dom.sessionLimitSelect.addEventListener("change", () => {
    session.sessionLimit = dom.sessionLimitSelect.value;
    syncAndSavePrefs();
    renderLearningDashboard(session, progressState);
    resetDeckAndRender();
  });

  dom.toggleStatsBtn.addEventListener("click", () => {
    setStatsPanelOpen(dom.statsPanel.hidden);
  });
  dom.closeStatsBtn.addEventListener("click", () => setStatsPanelOpen(false));

  dom.startWeakReviewBtn.addEventListener("click", () => {
    const stats = computeWeaknessStats(
      session.allItems,
      progressState.cards,
      progressState.daily
    );
    if (stats.weakTotal === 0) return;

    const currentCounts = session.getDeckCounts();
    if (currentCounts.weak === 0) {
      if (session.mode === "word" && stats.weakWords === 0 && stats.weakPhrases > 0) {
        session.mode = "phrase";
      } else if (session.mode === "phrase" && stats.weakPhrases === 0 && stats.weakWords > 0) {
        session.mode = "word";
      }
      session.levelFilter = "all";
    }
    session.deckMode = "weak";
    setStatsPanelOpen(false);
    syncControlsFromSession(session);
    syncAndSavePrefs();
    renderLearningDashboard(session, progressState);
    resetDeckAndRender();
  });

  bindSegmentedGroup(dom.motionGroup, "data-motion", (newMotion) => {
    if (newMotion === session.motion) return;
    session.motion = newMotion;
    updateSegmentedActive(dom.motionGroup, "data-motion", newMotion);
    applyMotionPreference(newMotion);
    syncAndSavePrefs();
  });

  dom.exportProgressBtn.addEventListener("click", () => {
    const jsonText = exportProgressJson(progressState);
    const blob = new Blob([jsonText], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ipa-quiz-progress-${getLocalDateKey()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showBackupStatus("学習データを JSON ファイルに書き出しました。");
  });

  dom.importProgressBtn.addEventListener("click", () => {
    dom.importProgressInput.click();
  });

  dom.importProgressInput.addEventListener("change", async () => {
    const file = dom.importProgressInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedProgress(text);
      progressState = imported;
      saveProgress(progressState);
      session.progressState = progressState;
      session.mode = progressState.prefs.mode;
      session.phraseSpeed = progressState.prefs.phraseSpeed;
      session.answerMode = progressState.prefs.answerMode;
      session.levelFilter = progressState.prefs.levelFilter;
      session.sessionLimit = progressState.prefs.sessionLimit;
      session.deckMode = progressState.prefs.deckMode;
      session.motion = progressState.prefs.motion;
      applyMotionPreference(session.motion);
      syncControlsFromSession(session);
      renderLearningDashboard(session, progressState);
      resetDeckAndRender();
      showBackupStatus("学習データを読み込みました。");
    } catch (err) {
      showBackupStatus(`読み込みに失敗しました: ${err.message}`, true);
    } finally {
      dom.importProgressInput.value = "";
    }
  });

  dom.resetProgressBtn.addEventListener("click", () => {
    const confirmed = window.confirm(
      "すべての学習履歴・SRSデータを初期化しますか？この操作は取り消せません。"
    );
    if (!confirmed) return;

    progressState = resetProgress();
    session.progressState = progressState;
    session.sessionLimit = progressState.prefs.sessionLimit;
    session.deckMode = "all";
    applyMotionPreference(session.motion);
    syncControlsFromSession(session);
    syncAndSavePrefs();
    renderLearningDashboard(session, progressState);
    resetDeckAndRender();
    showBackupStatus("学習履歴を初期化しました。");
  });

  dom.resetDeckBtn.addEventListener("click", () => resetDeckAndRender());
  dom.restartBtn.addEventListener("click", () => resetDeckAndRender());

  dom.retryMissedBtn.addEventListener("click", () => {
    if (session.missedItems.length === 0) return;
    resetDeckAndRender([...session.missedItems]);
  });

  dom.revealHintBtn.addEventListener("click", () => {
    if (session.answeredState) return;
    const nextHint = session.revealNextHint();
    if (nextHint) {
      appendHintElement(nextHint);
      renderHintButtonState(session);
    }
  });

  dom.textAnswerForm.addEventListener("submit", handleTextSubmit);
  dom.giveUpBtn.addEventListener("click", handleGiveUp);
  dom.revealExampleBtn.addEventListener("click", handleRevealExample);
  dom.nextQuestionBtn.addEventListener("click", handleNextQuestion);

  dom.playPromptAudioBtn.addEventListener("click", () => {
    if (session.currentItem) {
      playWithIndicator(dom.playPromptAudioBtn, session.currentItem.text);
    }
  });
  dom.playAnswerBtn.addEventListener("click", () => {
    if (session.currentItem) {
      playWithIndicator(dom.playAnswerBtn, session.currentItem.text);
    }
  });
  dom.playExampleBtn.addEventListener("click", () => {
    if (session.currentItem) {
      playWithIndicator(dom.playExampleBtn, session.currentItem.example.sentence);
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopSpeech();
      cancelCelebrationEffects();
    }
  });
  window.addEventListener("pagehide", () => {
    stopSpeech();
    cancelCelebrationEffects();
  });

  const reducedMotionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  reducedMotionQuery?.addEventListener?.("change", () => {
    dom.motionSystemNote.hidden = !isSystemReducedMotion();
    if (isSystemReducedMotion()) {
      cancelCelebrationEffects();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (!dom.statsPanel.hidden) {
      if (e.key === "Escape") {
        e.preventDefault();
        setStatsPanelOpen(false);
      }
      return;
    }

    if (!session || session.isComplete || e.isComposing) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const activeEl = document.activeElement;
    const tag = activeEl?.tagName;
    const isActiveControl = Boolean(activeEl && !activeEl.disabled);
    const isTypingField =
      isActiveControl && (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT");

    if (!session.answeredState && session.answerMode === "choice" && !isTypingField) {
      if (["1", "2", "3", "4"].includes(e.key)) {
        const choice = session.currentChoices[Number(e.key) - 1];
        if (choice !== undefined) {
          e.preventDefault();
          handleChoiceSelect(choice);
        }
      }
      return;
    }

    if (session.answeredState && !isTypingField) {
      const isFocusedOtherButton =
        isActiveControl && tag === "BUTTON" && activeEl !== dom.nextQuestionBtn;

      if (
        (e.key === " " || e.code === "Space") &&
        !session.exampleRevealed &&
        !isFocusedOtherButton
      ) {
        e.preventDefault();
        handleRevealExample();
        return;
      }

      if (e.key === "Enter" && !isFocusedOtherButton) {
        e.preventDefault();
        handleNextQuestion();
      }
    }
  });
}

async function bootstrap() {
  if (dom.appVersion) {
    dom.appVersion.textContent = `v${APP_VERSION}`;
  }
  progressState = loadProgress();
  applyMotionPreference(progressState.prefs.motion);
  initSpeech();
  syncAudioButtonsSupport();

  try {
    const response = await fetch("./data/words.json", { cache: "no-cache" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} (${response.statusText})`);
    }
    const payload = await response.json();
    if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) {
      throw new Error("問題データが空か、不正な形式です。");
    }

    session = new QuizSession(payload.items, progressState);
    dom.loadingState.hidden = true;
    dom.quizContainer.hidden = false;

    syncControlsFromSession(session);
    bindEvents();
    renderLearningDashboard(session, progressState);
    renderQuestionView(session, handleChoiceSelect);
  } catch (err) {
    dom.loadingState.hidden = true;
    dom.errorState.hidden = false;
    dom.errorState.textContent = `問題データの読み込みに失敗しました: ${err.message}`;
  }
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const isSecureContext =
    window.location.protocol === "https:" ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";
  if (!isSecureContext) return;

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

registerServiceWorker();
bootstrap();
