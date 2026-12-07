/**
 * Centralized DOM element references for the quiz UI.
 */

export const dom = {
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
  exampleBox: document.getElementById("example-box"),
  exampleLabel: document.getElementById("example-label"),
  exampleBonusBadge: document.getElementById("example-bonus-badge"),
  exampleIpa: document.getElementById("example-ipa"),
  exampleBonusActions: document.getElementById("example-bonus-actions"),
  revealExampleBtn: document.getElementById("reveal-example-btn"),
  exampleRevealContent: document.getElementById("example-reveal-content"),
  exampleSentence: document.getElementById("example-sentence"),
  exampleTranslation: document.getElementById("example-translation"),
  playExampleBtn: document.getElementById("play-example-btn"),
  nextQuestionBtn: document.getElementById("next-question-btn"),

  finalScoreHeading: document.getElementById("final-score-heading"),
  finalScoreSummary: document.getElementById("final-score-summary"),
  retryMissedBtn: document.getElementById("retry-missed-btn"),
  restartBtn: document.getElementById("restart-btn"),
};
