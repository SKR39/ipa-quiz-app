import {
  LEVEL_LABELS,
  QuizSession,
  evaluateTextAnswer,
  formatPhoneticChange,
  formatPos,
  getPromptIpa,
  normalizeAnswer,
} from "./quiz.js";
import { initSpeech, isSpeechSupported, speakText, stopSpeech } from "./speech.js";

const dom = {
  loadingState: document.getElementById("loading-state"),
  errorState: document.getElementById("error-state"),
  quizContainer: document.getElementById("quiz-container"),
  quizCard: document.getElementById("quiz-card"),
  completeCard: document.getElementById("complete-card"),

  modeGroup: document.getElementById("mode-group"),
  ipaSpeedWrapper: document.getElementById("ipa-speed-wrapper"),
  ipaSpeedGroup: document.getElementById("ipa-speed-group"),
  answerModeGroup: document.getElementById("answer-mode-group"),
  levelSelect: document.getElementById("level-select"),

  progressText: document.getElementById("progress-text"),
  levelBadge: document.getElementById("level-badge"),
  scoreText: document.getElementById("score-text"),
  resetDeckBtn: document.getElementById("reset-deck-btn"),

  promptLabel: document.getElementById("prompt-label"),
  playPromptAudioBtn: document.getElementById("play-prompt-audio-btn"),
  ipaDisplay: document.getElementById("ipa-display"),

  revealHintBtn: document.getElementById("reveal-hint-btn"),
  hintsList: document.getElementById("hints-list"),

  choiceArea: document.getElementById("choice-area"),
  choicesGrid: document.getElementById("choices-grid"),

  textInputArea: document.getElementById("text-input-area"),
  textAnswerForm: document.getElementById("text-answer-form"),
  textAnswerInput: document.getElementById("text-answer-input"),
  submitTextBtn: document.getElementById("submit-text-btn"),
  giveUpBtn: document.getElementById("give-up-btn"),
  homophoneNotice: document.getElementById("homophone-notice"),

  resultPanel: document.getElementById("result-panel"),
  resultBanner: document.getElementById("result-banner"),
  resultStatus: document.getElementById("result-status"),
  userAnswerNote: document.getElementById("user-answer-note"),
  answerText: document.getElementById("answer-text"),
  answerPos: document.getElementById("answer-pos"),
  playAnswerBtn: document.getElementById("play-answer-btn"),
  answerMeaning: document.getElementById("answer-meaning"),
  homophonesRow: document.getElementById("homophones-row"),
  homophonesList: document.getElementById("homophones-list"),
  ipaComparison: document.getElementById("ipa-comparison"),
  phoneticTagsRow: document.getElementById("phonetic-tags-row"),
  explanationHint: document.getElementById("explanation-hint"),
  exampleSentence: document.getElementById("example-sentence"),
  exampleTranslation: document.getElementById("example-translation"),
  playExampleBtn: document.getElementById("play-example-btn"),
  nextQuestionBtn: document.getElementById("next-question-btn"),

  finalScoreHeading: document.getElementById("final-score-heading"),
  finalScoreSummary: document.getElementById("final-score-summary"),
  retryMissedBtn: document.getElementById("retry-missed-btn"),
  restartBtn: document.getElementById("restart-btn"),
};

let session = null;

function updateSegmentedActive(container, attrName, activeValue) {
  const buttons = container.querySelectorAll(`button[${attrName}]`);
  buttons.forEach((btn) => {
    const isMatch = btn.getAttribute(attrName) === activeValue;
    btn.classList.toggle("is-active", isMatch);
    btn.setAttribute("aria-pressed", String(isMatch));
  });
}

function syncAudioButtonsSupport() {
  const supported = isSpeechSupported();
  const audioButtons = [
    dom.playPromptAudioBtn,
    dom.playAnswerBtn,
    dom.playExampleBtn,
  ];
  audioButtons.forEach((btn) => {
    btn.disabled = !supported;
    if (!supported) {
      btn.title = "お使いのブラウザは Web Speech API に対応していません";
    }
  });
}

function renderStatusBar() {
  const total = session.deck.length;
  const currentNum = Math.min(session.currentIndex + 1, Math.max(total, 1));
  dom.progressText.textContent = `問題 ${currentNum} / ${total}`;
  dom.scoreText.textContent = `正解: ${session.correctCount} / ${session.answeredCount}`;

  const item = session.currentItem;
  if (item) {
    dom.levelBadge.hidden = false;
    dom.levelBadge.textContent = LEVEL_LABELS[item.level] || `Lv.${item.level}`;
  } else {
    dom.levelBadge.hidden = true;
  }
}

function renderPrompt() {
  const item = session.currentItem;
  if (!item) return;

  const { ipa, stageKey } = getPromptIpa(item, session.phraseSpeed);
  dom.ipaDisplay.textContent = ipa;

  if (item.type === "word") {
    dom.promptLabel.textContent = "この発音記号が表す英単語は？";
  } else if (stageKey === "fast") {
    dom.promptLabel.textContent = "この発音記号（高速・カジュアル会話）が表すフレーズは？";
  } else {
    dom.promptLabel.textContent = "この発音記号（標準会話）が表すフレーズは？";
  }
}

function renderHintButtonState() {
  const totalHints = session.currentHints.length;
  const revealed = session.revealedHintCount;
  const isAnswered = Boolean(session.answeredState);

  if (revealed >= totalHints) {
    dom.revealHintBtn.textContent = `💡 ヒント表示済み (${totalHints}/${totalHints})`;
    dom.revealHintBtn.disabled = true;
  } else {
    dom.revealHintBtn.textContent = `💡 ヒントを見る (${revealed + 1}/${totalHints})`;
    dom.revealHintBtn.disabled = isAnswered;
  }
}

function appendHintElement(hintObj) {
  const row = document.createElement("div");
  row.className = "hint-item";

  const tag = document.createElement("span");
  tag.className = "hint-step-tag";
  tag.textContent = hintObj.tag;

  const content = document.createElement("span");
  content.className = "hint-content";
  content.textContent = hintObj.text;

  row.append(tag, content);
  dom.hintsList.appendChild(row);
}

function renderAnswerInputs() {
  const isChoice = session.answerMode === "choice";
  dom.choiceArea.hidden = !isChoice;
  dom.textInputArea.hidden = isChoice;

  const item = session.currentItem;
  if (!item) return;

  const answered = session.answeredState;

  if (isChoice) {
    dom.choicesGrid.replaceChildren();
    session.currentChoices.forEach((choiceText, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-btn";
      btn.dataset.choice = choiceText;

      const keySpan = document.createElement("span");
      keySpan.className = "choice-key";
      keySpan.textContent = String(idx + 1);

      const labelSpan = document.createElement("span");
      labelSpan.lang = "en";
      labelSpan.textContent = choiceText;

      btn.append(keySpan, labelSpan);

      if (answered) {
        btn.disabled = true;
        const isCorrectChoice =
          normalizeAnswer(choiceText) === normalizeAnswer(item.text);
        const isSelectedChoice =
          !answered.gaveUp &&
          normalizeAnswer(choiceText) === normalizeAnswer(answered.userAnswer);

        if (isCorrectChoice) {
          btn.classList.add("is-correct");
        } else if (isSelectedChoice && !answered.isCorrect) {
          btn.classList.add("is-wrong");
        } else {
          btn.classList.add("is-dimmed");
        }
      } else {
        btn.addEventListener("click", () => handleChoiceSelect(choiceText));
      }

      dom.choicesGrid.appendChild(btn);
    });
  } else {
    dom.homophoneNotice.hidden = true;
    dom.homophoneNotice.textContent = "";

    if (answered) {
      dom.textAnswerInput.disabled = true;
      dom.submitTextBtn.disabled = true;
      dom.giveUpBtn.disabled = true;
    } else {
      dom.textAnswerInput.disabled = false;
      dom.submitTextBtn.disabled = false;
      dom.giveUpBtn.disabled = false;
      requestAnimationFrame(() => {
        dom.textAnswerInput.focus();
      });
    }
  }
}

function createIpaStageCard({ label, ipaValue, isPrompted }) {
  const card = document.createElement("div");
  card.className = "ipa-stage-card";
  if (isPrompted) {
    card.classList.add("is-prompted");
  }

  const header = document.createElement("div");
  header.className = "ipa-stage-label";
  const titleSpan = document.createElement("span");
  titleSpan.textContent = label;
  header.appendChild(titleSpan);

  if (isPrompted) {
    const pill = document.createElement("span");
    pill.className = "ipa-stage-pill";
    pill.textContent = "出題IPA";
    header.appendChild(pill);
  }

  const val = document.createElement("p");
  val.className = "ipa-stage-value";
  val.lang = "en";
  val.textContent = ipaValue;

  card.append(header, val);
  return card;
}

function renderIpaComparison(item) {
  dom.ipaComparison.replaceChildren();
  const { stageKey } = getPromptIpa(item, session.phraseSpeed);

  if (item.type === "phrase") {
    const stages = [
      { key: "dictionary", label: "辞書形 (Dictionary)", value: item.ipa.dictionary },
      { key: "standard", label: "標準会話 (Standard)", value: item.ipa.standard },
      {
        key: "fast",
        label: "高速会話 (Fast)",
        value: item.ipa.fast || "（標準会話と共通）",
      },
    ];
    stages.forEach((st) => {
      dom.ipaComparison.appendChild(
        createIpaStageCard({
          label: st.label,
          ipaValue: st.value,
          isPrompted: st.key === stageKey,
        })
      );
    });
  } else {
    dom.ipaComparison.appendChild(
      createIpaStageCard({
        label: "標準発音 (General American)",
        ipaValue: item.ipa.standard,
        isPrompted: true,
      })
    );
  }
}

function renderResultPanel() {
  const item = session.currentItem;
  const answered = session.answeredState;

  if (!item || !answered) {
    dom.resultPanel.hidden = true;
    return;
  }

  dom.resultPanel.hidden = false;
  dom.resultBanner.classList.toggle("is-correct", answered.isCorrect);
  dom.resultBanner.classList.toggle("is-wrong", !answered.isCorrect);

  if (answered.isCorrect) {
    dom.resultStatus.textContent = "✓ 正解！";
    dom.userAnswerNote.textContent = "";
  } else if (answered.gaveUp) {
    dom.resultStatus.textContent = "答え合わせ";
    dom.userAnswerNote.textContent = "（スキップ）";
  } else {
    dom.resultStatus.textContent = "✕ 不正解";
    dom.userAnswerNote.textContent = answered.userAnswer
      ? `あなたの回答: "${answered.userAnswer}"`
      : "";
  }

  dom.answerText.textContent = item.text;
  dom.answerPos.textContent = formatPos(item.pos);
  dom.answerMeaning.textContent = item.meaning;

  if (Array.isArray(item.homophones) && item.homophones.length > 0) {
    dom.homophonesRow.hidden = false;
    dom.homophonesList.textContent = item.homophones.join(", ");
  } else {
    dom.homophonesRow.hidden = true;
    dom.homophonesList.textContent = "";
  }

  renderIpaComparison(item);

  dom.phoneticTagsRow.replaceChildren();
  if (Array.isArray(item.phonetic_changes) && item.phonetic_changes.length > 0) {
    dom.phoneticTagsRow.hidden = false;
    item.phonetic_changes.forEach((tag) => {
      const chip = document.createElement("span");
      chip.className = "phonetic-tag";
      chip.textContent = formatPhoneticChange(tag);
      dom.phoneticTagsRow.appendChild(chip);
    });
  } else {
    dom.phoneticTagsRow.hidden = true;
  }

  dom.explanationHint.textContent = item.hint;
  dom.exampleSentence.textContent = item.example.sentence;
  dom.exampleTranslation.textContent = item.example.translation;

  const isLast = session.currentIndex + 1 >= session.deck.length;
  dom.nextQuestionBtn.textContent = isLast ? "結果を見る →" : "次の問題へ →";
}

function renderQuestionView() {
  dom.errorState.hidden = true;

  if (session.deck.length === 0) {
    dom.quizCard.hidden = true;
    dom.completeCard.hidden = true;
    dom.errorState.hidden = false;
    dom.errorState.textContent = "該当する条件の問題がありません。難易度フィルタを変更してください。";
    renderStatusBar();
    return;
  }

  if (session.isComplete) {
    dom.quizCard.hidden = true;
    dom.completeCard.hidden = false;

    const total = session.deck.length;
    const correct = session.correctCount;
    const rate = Math.round((correct / total) * 100);

    dom.finalScoreHeading.textContent =
      correct === total ? "パーフェクト！全問正解です！" : "セッション完了！";
    dom.finalScoreSummary.textContent = `${total}問中 ${correct}問正解（正答率 ${rate}%）`;
    dom.retryMissedBtn.hidden = session.missedItems.length === 0;
    if (session.missedItems.length > 0) {
      dom.retryMissedBtn.textContent = `間違えた ${session.missedItems.length} 問だけ復習する`;
    }
    return;
  }

  dom.completeCard.hidden = true;
  dom.quizCard.hidden = false;

  dom.hintsList.replaceChildren();
  for (let i = 0; i < session.revealedHintCount; i += 1) {
    appendHintElement(session.currentHints[i]);
  }

  if (!session.answeredState) {
    dom.textAnswerInput.value = "";
  }

  renderStatusBar();
  renderPrompt();
  renderHintButtonState();
  renderAnswerInputs();
  renderResultPanel();
}

function handleChoiceSelect(choiceText) {
  const item = session.currentItem;
  if (!item || session.answeredState) return;

  const isCorrect = normalizeAnswer(choiceText) === normalizeAnswer(item.text);
  session.recordAnswer({ isCorrect, userAnswer: choiceText, gaveUp: false });

  renderStatusBar();
  renderHintButtonState();
  renderAnswerInputs();
  renderResultPanel();
}

function handleTextSubmit(event) {
  event.preventDefault();
  const item = session.currentItem;
  if (!item || session.answeredState) return;

  const rawValue = dom.textAnswerInput.value;
  const evaluation = evaluateTextAnswer(item, rawValue);

  if (evaluation.status === "empty") {
    dom.textAnswerInput.focus();
    return;
  }

  if (evaluation.status === "homophone") {
    dom.homophoneNotice.hidden = false;
    dom.homophoneNotice.textContent = `「${evaluation.matched}」は同音異義語です！ヒントを確認して、この問題のスペルを入力してみてください。`;
    dom.textAnswerInput.select();
    return;
  }

  dom.homophoneNotice.hidden = true;
  const isCorrect = evaluation.status === "correct";
  session.recordAnswer({
    isCorrect,
    userAnswer: rawValue.trim(),
    gaveUp: false,
  });

  renderStatusBar();
  renderHintButtonState();
  renderAnswerInputs();
  renderResultPanel();
}

function handleGiveUp() {
  const item = session.currentItem;
  if (!item || session.answeredState) return;

  dom.homophoneNotice.hidden = true;
  session.recordAnswer({
    isCorrect: false,
    userAnswer: "",
    gaveUp: true,
  });

  renderStatusBar();
  renderHintButtonState();
  renderAnswerInputs();
  renderResultPanel();
}

function handleNextQuestion() {
  if (!session || !session.answeredState) return;
  stopSpeech();
  session.nextQuestion();
  renderQuestionView();
}

function bindEvents() {
  dom.modeGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-mode]");
    if (!btn) return;
    const newMode = btn.dataset.mode;
    if (newMode === session.mode) return;

    stopSpeech();
    session.mode = newMode;
    updateSegmentedActive(dom.modeGroup, "data-mode", newMode);
    dom.ipaSpeedWrapper.hidden = newMode !== "phrase";
    session.resetDeck();
    renderQuestionView();
  });

  dom.ipaSpeedGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-speed]");
    if (!btn) return;
    const newSpeed = btn.dataset.speed;
    if (newSpeed === session.phraseSpeed) return;

    session.phraseSpeed = newSpeed;
    updateSegmentedActive(dom.ipaSpeedGroup, "data-speed", newSpeed);
    renderPrompt();
    if (session.answeredState && session.currentItem) {
      renderIpaComparison(session.currentItem);
    }
  });

  dom.answerModeGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-answer-mode]");
    if (!btn) return;
    const newAnswerMode = btn.dataset.answerMode;
    if (newAnswerMode === session.answerMode) return;

    session.answerMode = newAnswerMode;
    updateSegmentedActive(dom.answerModeGroup, "data-answer-mode", newAnswerMode);
    renderAnswerInputs();
  });

  dom.levelSelect.addEventListener("change", () => {
    stopSpeech();
    session.levelFilter = dom.levelSelect.value;
    session.resetDeck();
    renderQuestionView();
  });

  dom.resetDeckBtn.addEventListener("click", () => {
    stopSpeech();
    session.resetDeck();
    renderQuestionView();
  });

  dom.revealHintBtn.addEventListener("click", () => {
    if (session.answeredState) return;
    const nextHint = session.revealNextHint();
    if (nextHint) {
      appendHintElement(nextHint);
      renderHintButtonState();
    }
  });

  dom.textAnswerForm.addEventListener("submit", handleTextSubmit);
  dom.giveUpBtn.addEventListener("click", handleGiveUp);
  dom.nextQuestionBtn.addEventListener("click", handleNextQuestion);

  dom.playPromptAudioBtn.addEventListener("click", () => {
    if (session.currentItem) {
      speakText(session.currentItem.text);
    }
  });

  dom.playAnswerBtn.addEventListener("click", () => {
    if (session.currentItem) {
      speakText(session.currentItem.text);
    }
  });

  dom.playExampleBtn.addEventListener("click", () => {
    if (session.currentItem) {
      speakText(session.currentItem.example.sentence);
    }
  });

  dom.restartBtn.addEventListener("click", () => {
    stopSpeech();
    session.resetDeck();
    renderQuestionView();
  });

  dom.retryMissedBtn.addEventListener("click", () => {
    if (session.missedItems.length === 0) return;
    stopSpeech();
    const missedCopy = [...session.missedItems];
    session.resetDeck(missedCopy);
    renderQuestionView();
  });

  document.addEventListener("keydown", (e) => {
    if (!session || session.isComplete || e.isComposing) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const tag = document.activeElement?.tagName;
    const isTypingField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

    if (!session.answeredState && session.answerMode === "choice" && !isTypingField) {
      if (["1", "2", "3", "4"].includes(e.key)) {
        const idx = Number(e.key) - 1;
        const choice = session.currentChoices[idx];
        if (choice !== undefined) {
          e.preventDefault();
          handleChoiceSelect(choice);
        }
      }
      return;
    }

    if (session.answeredState && e.key === "Enter") {
      e.preventDefault();
      handleNextQuestion();
    }
  });
}

async function bootstrap() {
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

    session = new QuizSession(payload.items);
    dom.loadingState.hidden = true;
    dom.quizContainer.hidden = false;

    bindEvents();
    renderQuestionView();
  } catch (err) {
    dom.loadingState.hidden = true;
    dom.errorState.hidden = false;
    dom.errorState.textContent = `問題データの読み込みに失敗しました: ${err.message}`;
  }
}

bootstrap();
