import { GradedAnswer, Quiz, QuizQuestion } from '../types/lms';

export interface StudentDraftAnswer {
  selectedOptionIndex: number | null;
  textAnswer: string;
}

export interface AutoGradeResult {
  score: number;
  earnedPoints: number;
  maxPoints: number;
  passed: boolean;
  answers: GradedAnswer[];
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function gradeQuestion(
  question: QuizQuestion,
  draft: StudentDraftAnswer | undefined
): GradedAnswer {
  const selectedOptionIndex = draft?.selectedOptionIndex ?? null;
  const textAnswer = (draft?.textAnswer ?? '').trim().slice(0, 1000);
  const maxPoints = Math.max(1, question.points);

  if (question.type === 'multiple_choice' || question.type === 'true_false') {
    const isCorrect =
      selectedOptionIndex !== null && selectedOptionIndex === question.correctOptionIndex;
    return {
      questionId: question.id,
      questionType: question.type,
      prompt: question.prompt,
      selectedOptionIndex,
      textAnswer: '',
      earnedPoints: isCorrect ? maxPoints : 0,
      maxPoints,
      isCorrect,
      matchedKeywords: [],
      missingKeywords: [],
      explanation: question.explanation,
    };
  }

  // Short-answer automated keyword & rubric grading
  const normalizedInput = normalizeText(textAnswer);
  const keywords = question.expectedKeywords
    .map((k) => k.trim())
    .filter((k) => k.length > 0);

  if (keywords.length === 0) {
    const hasContent = normalizedInput.length >= 5;
    return {
      questionId: question.id,
      questionType: question.type,
      prompt: question.prompt,
      selectedOptionIndex: null,
      textAnswer,
      earnedPoints: hasContent ? maxPoints : 0,
      maxPoints,
      isCorrect: hasContent,
      matchedKeywords: [],
      missingKeywords: [],
      explanation: question.explanation,
    };
  }

  const matchedKeywords: string[] = [];
  const missingKeywords: string[] = [];

  for (const kw of keywords) {
    const normKw = normalizeText(kw);
    if (normKw && normalizedInput.includes(normKw)) {
      matchedKeywords.push(kw);
    } else {
      missingKeywords.push(kw);
    }
  }

  const ratio = matchedKeywords.length / keywords.length;
  const earnedPoints = Math.round(ratio * maxPoints * 10) / 10;
  const isCorrect = ratio >= 0.7;

  return {
    questionId: question.id,
    questionType: question.type,
    prompt: question.prompt,
    selectedOptionIndex: null,
    textAnswer,
    earnedPoints,
    maxPoints,
    isCorrect,
    matchedKeywords,
    missingKeywords,
    explanation: question.explanation,
  };
}

export function autoGradeQuiz(
  quiz: Quiz,
  draftAnswers: Record<string, StudentDraftAnswer>
): AutoGradeResult {
  const answers = quiz.questions.map((q) => gradeQuestion(q, draftAnswers[q.id]));
  const maxPoints = answers.reduce((sum, a) => sum + a.maxPoints, 0);
  const earnedPoints =
    Math.round(answers.reduce((sum, a) => sum + a.earnedPoints, 0) * 10) / 10;
  const score = maxPoints > 0 ? Math.round((earnedPoints / maxPoints) * 100) : 0;
  const passed = score >= quiz.passingScore;

  return {
    score,
    earnedPoints,
    maxPoints,
    passed,
    answers,
  };
}
