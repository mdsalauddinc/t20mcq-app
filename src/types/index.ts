export interface ActiveCourse {
  id: number;
  title: string;
  expires_at: string | null;
}

export interface User {
  id: number;
  name: string;
  email: string;
  role: string;
  points: number;
  active_courses: ActiveCourse[];
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  parent_id: number | null;
  mcq: number;
  question_bank: number;
  notes: number;
}

export interface Subject {
  id: number;
  name: string;
  slug: string;
  mcq: number;
  notes: number;
  category_ids: number[];
  is_unlocked: boolean;
}

export interface Chapter {
  id: number;
  subject_id: number;
  name: string;
  slug: string;
  mcq: number;
  notes: number;
  is_locked: boolean;
}

export interface QuestionItem {
  id: number;
  parent_id: number; // chapter_id, question_bank_id, or live_exam_id
  source_type: 'mcq' | 'qb' | 'live_exam';
  title: string | null;
  question: string;
  answer1: string;
  answer2: string;
  answer3: string;
  answer4: string;
  correct_answer: number; // 1..4
  explanation: string | null;
  html: string | null;
}

export interface QuestionBank {
  id: number;
  category_id: number;
  name: string;
  slug: string;
  is_locked: boolean;
}

export interface NoteItem {
  id: number;
  chapter_id: number;
  title: string;
  html: string | null;
}

export interface LiveExam {
  id: number;
  topic: string;
  slug: string;
  description: string | null;
  marks: number;
  passing_marks: number;
  negative_marks: number | null; // percentage e.g. 25
  duration: number; // minutes
  live_at: string;
  subject_id: number;
  html_content?: string | null;
  answer_key?: string | null;
}

export interface OfflineAttempt {
  id?: number;
  exam_type: 'live_exam' | 'self_test';
  live_exam_id: number | null;
  title: string;
  score: number;
  total_marks: number;
  passing_marks: number;
  total_questions: number;
  correct_answers: number;
  wrong_answers: number;
  skipped_questions: number;
  time_taken: number; // seconds
  answers_json: string;
  synced: number; // 0 or 1
  created_at: string;
}

export interface BookmarkItem {
  id?: number;
  source_type: 'mcq' | 'qb' | 'live_exam';
  question_id: number;
  question: string;
  correct_answer: number;
  answer1: string;
  answer2: string;
  answer3: string;
  answer4: string;
  explanation: string | null;
  created_at: string;
}

export interface SyncManifest {
  synced_at: string;
  stats: {
    mcq_count: number;
    qb_count: number;
    notes_count: number;
    live_exam_count: number;
  };
  categories: Category[];
  subjects: Subject[];
  chapters: Chapter[];
  question_banks: QuestionBank[];
  live_exams: LiveExam[];
}
