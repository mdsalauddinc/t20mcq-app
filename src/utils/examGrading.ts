import { QuestionItem } from '../types';

export interface GradeResult {
  score: number;
  totalMarks: number;
  correct: number;
  wrong: number;
  skipped: number;
  passed: boolean;
}

/**
 * Grades an exam or self-test identically to T20MCQ's Laravel backend:
 * - Each question is worth (totalMarks / totalQuestions)
 * - Wrong answers deduct (perQuestionMark * negativeMarksPct / 100)
 * - Skipped questions deduct 0
 */
export function gradeExam(
  questions: Pick<QuestionItem, 'id' | 'correct_answer'>[],
  selectedAnswers: Record<number, number>,
  totalMarks: number,
  passingMarks: number,
  negativeMarksPct: number = 25
): GradeResult {
  const total = questions.length;
  if (total === 0) {
    return {
      score: 0,
      totalMarks,
      correct: 0,
      wrong: 0,
      skipped: 0,
      passed: false,
    };
  }

  let correct = 0;
  let wrong = 0;
  let skipped = 0;

  for (const q of questions) {
    const chosen = selectedAnswers[q.id];
    if (!chosen) {
      skipped++;
    } else if (Number(chosen) === Number(q.correct_answer)) {
      correct++;
    } else {
      wrong++;
    }
  }

  const perQuestionMark = totalMarks > 0 ? totalMarks / total : 1;
  const penaltyPerWrong = perQuestionMark * ((negativeMarksPct || 0) / 100);
  const rawScore = correct * perQuestionMark - wrong * penaltyPerWrong;
  const score = Math.round(rawScore * 100) / 100;

  return {
    score,
    totalMarks,
    correct,
    wrong,
    skipped,
    passed: score >= passingMarks,
  };
}

export function formatSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function stripHtmlToText(html: string | null | undefined): string {
  if (!html) return '';
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<\/(p|div|li|h[1-6]|tr|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
