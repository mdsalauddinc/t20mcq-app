import * as SQLite from 'expo-sqlite';
import {
  BookmarkItem,
  Category,
  Chapter,
  LiveExam,
  NoteItem,
  OfflineAttempt,
  QuestionBank,
  QuestionItem,
  Subject,
  SyncManifest,
} from '../types';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync('t20mcq.db');
  }
  return dbPromise;
}

export async function initDatabase(): Promise<void> {
  const db = await getDb();

  await db.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      parent_id INTEGER,
      mcq INTEGER DEFAULT 0,
      question_bank INTEGER DEFAULT 0,
      notes INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      mcq INTEGER DEFAULT 0,
      notes INTEGER DEFAULT 0,
      category_ids_json TEXT NOT NULL DEFAULT '[]',
      is_unlocked INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS chapters (
      id INTEGER PRIMARY KEY,
      subject_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      mcq INTEGER DEFAULT 0,
      notes INTEGER DEFAULT 0,
      is_locked INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS question_banks (
      id INTEGER PRIMARY KEY,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      is_locked INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS questions (
      uid TEXT PRIMARY KEY,
      id INTEGER NOT NULL,
      parent_id INTEGER NOT NULL,
      source_type TEXT NOT NULL,
      title TEXT,
      question TEXT NOT NULL,
      answer1 TEXT NOT NULL,
      answer2 TEXT NOT NULL,
      answer3 TEXT NOT NULL,
      answer4 TEXT NOT NULL,
      correct_answer INTEGER NOT NULL,
      explanation TEXT,
      html TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_questions_source_parent
      ON questions(source_type, parent_id);

    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY,
      chapter_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      html TEXT
    );

    CREATE TABLE IF NOT EXISTS live_exams (
      id INTEGER PRIMARY KEY,
      topic TEXT NOT NULL,
      slug TEXT NOT NULL,
      description TEXT,
      marks INTEGER NOT NULL,
      passing_marks INTEGER NOT NULL,
      negative_marks INTEGER,
      duration INTEGER NOT NULL,
      live_at TEXT NOT NULL,
      subject_id INTEGER NOT NULL,
      html_content TEXT,
      answer_key TEXT
    );

    CREATE TABLE IF NOT EXISTS bookmarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_type TEXT NOT NULL,
      question_id INTEGER NOT NULL,
      question TEXT NOT NULL,
      correct_answer INTEGER NOT NULL,
      answer1 TEXT NOT NULL,
      answer2 TEXT NOT NULL,
      answer3 TEXT NOT NULL,
      answer4 TEXT NOT NULL,
      explanation TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(source_type, question_id)
    );

    CREATE TABLE IF NOT EXISTS offline_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_type TEXT NOT NULL,
      live_exam_id INTEGER,
      title TEXT NOT NULL,
      score REAL NOT NULL,
      total_marks REAL NOT NULL,
      passing_marks REAL NOT NULL,
      total_questions INTEGER NOT NULL,
      correct_answers INTEGER NOT NULL,
      wrong_answers INTEGER NOT NULL,
      skipped_questions INTEGER NOT NULL,
      time_taken INTEGER NOT NULL,
      answers_json TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  await seedStarterDataIfEmpty();
}

/**
 * Seeds initial T20MCQ structure & sample questions on first install so the
 * app is immediately usable offline even before the first server sync.
 */
async function seedStarterDataIfEmpty(): Promise<void> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM categories'
  );
  if (row && row.count > 0) return;

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO categories (id, name, slug, parent_id, mcq, question_bank, notes) VALUES
       (1, 'আবশ্যিক বিষয়সমূহ', 'common-subjects', NULL, 1, 0, 1),
       (2, 'মানবিক বিভাগ', 'humanities', NULL, 1, 1, 1),
       (3, 'বাণিজ্য বিভাগ', 'commerce', NULL, 1, 1, 1)`
    );

    await db.runAsync(
      `INSERT INTO subjects (id, name, slug, mcq, notes, category_ids_json, is_unlocked) VALUES
       (1, 'English', 'english', 1, 1, '[1]', 1),
       (2, 'ICT', 'ict', 1, 1, '[1]', 1),
       (3, 'বাংলা ১ম পত্র', 'bangla-1st-paper', 1, 1, '[1]', 1)`
    );

    await db.runAsync(
      `INSERT INTO chapters (id, subject_id, name, slug, mcq, notes, is_locked) VALUES
       (1, 1, 'Parts of Speech', 'parts-of-speech', 1, 1, 0),
       (2, 2, 'Number System & Digital Devices', 'number-system', 1, 1, 0),
       (3, 3, 'অপরিচিতা', 'oporichita', 1, 1, 0)`
    );

    await db.runAsync(
      `INSERT INTO question_banks (id, category_id, name, slug, is_locked) VALUES
       (1, 3, 'DU C-Unit 2024-25', 'du-c-2024-25', 0),
       (2, 2, 'DU B-Unit 2024-25', 'du-b-2024-25', 0)`
    );

    await db.runAsync(
      `INSERT INTO questions (uid, id, parent_id, source_type, title, question, answer1, answer2, answer3, answer4, correct_answer, explanation, html) VALUES
       ('mcq_1', 1, 1, 'mcq', NULL, 'Which part of speech is the word "Honesty"?', 'Common Noun', 'Abstract Noun', 'Collective Noun', 'Proper Noun', 2, 'Honesty একটি গুণ বা ভাবের নাম, তাই এটি Abstract Noun।', NULL),
       ('mcq_2', 2, 1, 'mcq', NULL, 'He runs very fast. Here "fast" is a/an—', 'Adjective', 'Verb', 'Adverb', 'Preposition', 3, 'এখানে fast শব্দটি verb "runs"-কে modify করেছে, তাই এটি Adverb।', NULL),
       ('mcq_3', 3, 2, 'mcq', NULL, 'হেক্সাডেসিমেল সংখ্যা পদ্ধতির ভিত্তি (Base) কত?', '2', '8', '10', '16', 4, 'হেক্সাডেসিমেল পদ্ধতিতে 0-9 এবং A-F মোট ১৬টি প্রতীক ব্যবহৃত হয়, তাই এর ভিত্তি ১৬।', NULL),
       ('qb_1', 1, 1, 'qb', NULL, 'What is the synonym of "Pragmatic"?', 'Practical', 'Idealistic', 'Vague', 'Hostile', 1, 'Pragmatic অর্থ বাস্তবধর্মী বা প্রায়োগিক, যার সমার্থক শব্দ Practical।', NULL),
       ('le_1', 1, 1, 'live_exam', NULL, '(1011)₂ এর দশমিক মান কত?', '9', '10', '11', '13', 3, '1×8 + 0×4 + 1×2 + 1×1 = 11।', NULL),
       ('le_2', 2, 1, 'live_exam', NULL, 'HTML এর পূর্ণরূপ কী?', 'Hyper Text Markup Language', 'High Text Machine Language', 'Hyperlink Text Mode Language', 'None of these', 1, 'HTML = Hyper Text Markup Language।', NULL)`
    );

    await db.runAsync(
      `INSERT INTO notes (id, chapter_id, title, html) VALUES
       (1, 1, 'Parts of Speech Short Note', '<h2>Noun & Its Classification</h2><p>Noun ৫ প্রকার: Proper, Common, Collective, Material এবং Abstract Noun।</p>'),
       (2, 2, 'সংখ্যা পদ্ধতি সংক্ষিপ্ত নোট', '<h2>সংখ্যা পদ্ধতির ভিত্তি</h2><p>বাইনারি (২), অক্টাল (৮), ডেসিমেল (১০) এবং হেক্সাডেসিমেল (১৬)।</p>')`
    );

    await db.runAsync(
      `INSERT INTO live_exams (id, topic, slug, description, marks, passing_marks, negative_marks, duration, live_at, subject_id, html_content, answer_key) VALUES
       (1, 'ICT Chapter 1 & 3 Model Test', 'ict-chapter-1-test', 'Offline & Live Practice Model Test with -25% negative marking', 10, 4, 25, 10, '2026-12-06', 2, NULL, NULL)`
    );
  });
}

export async function upsertManifest(manifest: SyncManifest): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM categories');
    for (const c of manifest.categories) {
      await db.runAsync(
        'INSERT INTO categories (id, name, slug, parent_id, mcq, question_bank, notes) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [c.id, c.name, c.slug, c.parent_id, c.mcq, c.question_bank, c.notes]
      );
    }

    await db.runAsync('DELETE FROM subjects');
    for (const s of manifest.subjects) {
      await db.runAsync(
        'INSERT INTO subjects (id, name, slug, mcq, notes, category_ids_json, is_unlocked) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          s.id,
          s.name,
          s.slug,
          s.mcq,
          s.notes,
          JSON.stringify(s.category_ids || []),
          s.is_unlocked ? 1 : 0,
        ]
      );
    }

    await db.runAsync('DELETE FROM chapters');
    for (const ch of manifest.chapters) {
      await db.runAsync(
        'INSERT INTO chapters (id, subject_id, name, slug, mcq, notes, is_locked) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [ch.id, ch.subject_id, ch.name, ch.slug, ch.mcq, ch.notes, ch.is_locked ? 1 : 0]
      );
    }

    await db.runAsync('DELETE FROM question_banks');
    for (const qb of manifest.question_banks) {
      await db.runAsync(
        'INSERT INTO question_banks (id, category_id, name, slug, is_locked) VALUES (?, ?, ?, ?, ?)',
        [qb.id, qb.category_id, qb.name, qb.slug, qb.is_locked ? 1 : 0]
      );
    }

    await db.runAsync('DELETE FROM live_exams');
    for (const le of manifest.live_exams) {
      await db.runAsync(
        'INSERT INTO live_exams (id, topic, slug, description, marks, passing_marks, negative_marks, duration, live_at, subject_id, html_content, answer_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          le.id,
          le.topic,
          le.slug,
          le.description,
          le.marks,
          le.passing_marks,
          le.negative_marks,
          le.duration,
          le.live_at,
          le.subject_id,
          le.html_content ?? null,
          le.answer_key ?? null,
        ]
      );
    }

    await db.runAsync(
      'INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)',
      ['last_sync', manifest.synced_at]
    );
  });
}

export async function upsertQuestions(
  sourceType: 'mcq' | 'qb' | 'live_exam',
  items: QuestionItem[]
): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const q of items) {
      const uid = `${sourceType}_${q.id}`;
      await db.runAsync(
        `INSERT OR REPLACE INTO questions
         (uid, id, parent_id, source_type, title, question, answer1, answer2, answer3, answer4, correct_answer, explanation, html)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          uid,
          q.id,
          q.parent_id,
          sourceType,
          q.title ?? null,
          q.question ?? '',
          q.answer1 ?? '',
          q.answer2 ?? '',
          q.answer3 ?? '',
          q.answer4 ?? '',
          Number(q.correct_answer || 1),
          q.explanation ?? null,
          q.html ?? null,
        ]
      );
    }
  });
}

export async function upsertNotes(notes: NoteItem[]): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const n of notes) {
      await db.runAsync(
        'INSERT OR REPLACE INTO notes (id, chapter_id, title, html) VALUES (?, ?, ?, ?)',
        [n.id, n.chapter_id, n.title, n.html ?? null]
      );
    }
  });
}

export async function getCategories(
  filter?: 'mcq' | 'question_bank' | 'notes'
): Promise<Category[]> {
  const db = await getDb();
  const where = filter ? `WHERE ${filter} = 1` : '';
  return db.getAllAsync<Category>(
    `SELECT * FROM categories ${where} ORDER BY id ASC`
  );
}

export async function getSubjectsByCategory(
  categoryId: number,
  flag?: 'mcq' | 'notes'
): Promise<Subject[]> {
  const db = await getDb();
  const flagClause = flag ? `WHERE ${flag} = 1` : '';
  const rows = await db.getAllAsync<{
    id: number;
    name: string;
    slug: string;
    mcq: number;
    notes: number;
    category_ids_json: string;
    is_unlocked: number;
  }>(`SELECT * FROM subjects ${flagClause} ORDER BY id ASC`);

  return rows
    .map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      mcq: r.mcq,
      notes: r.notes,
      category_ids: JSON.parse(r.category_ids_json || '[]') as number[],
      is_unlocked: r.is_unlocked === 1,
    }))
    .filter((s) => s.category_ids.includes(categoryId));
}

export async function getAllSubjects(): Promise<Subject[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    id: number;
    name: string;
    slug: string;
    mcq: number;
    notes: number;
    category_ids_json: string;
    is_unlocked: number;
  }>('SELECT * FROM subjects ORDER BY id ASC');

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    mcq: r.mcq,
    notes: r.notes,
    category_ids: JSON.parse(r.category_ids_json || '[]') as number[],
    is_unlocked: r.is_unlocked === 1,
  }));
}

export async function getChaptersBySubject(
  subjectId: number,
  flag?: 'mcq' | 'notes'
): Promise<Chapter[]> {
  const db = await getDb();
  const extra = flag ? `AND ${flag} = 1` : '';
  const rows = await db.getAllAsync<{
    id: number;
    subject_id: number;
    name: string;
    slug: string;
    mcq: number;
    notes: number;
    is_locked: number;
  }>(
    `SELECT * FROM chapters WHERE subject_id = ? ${extra} ORDER BY id ASC`,
    [subjectId]
  );

  return rows.map((r) => ({ ...r, is_locked: r.is_locked === 1 }));
}

export async function getQuestionBanksByCategory(
  categoryId: number
): Promise<QuestionBank[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    id: number;
    category_id: number;
    name: string;
    slug: string;
    is_locked: number;
  }>('SELECT * FROM question_banks WHERE category_id = ? ORDER BY id ASC', [
    categoryId,
  ]);
  return rows.map((r) => ({ ...r, is_locked: r.is_locked === 1 }));
}

export async function getQuestionsByParent(
  sourceType: 'mcq' | 'qb' | 'live_exam',
  parentId: number
): Promise<QuestionItem[]> {
  const db = await getDb();
  return db.getAllAsync<QuestionItem>(
    'SELECT * FROM questions WHERE source_type = ? AND parent_id = ? ORDER BY id ASC',
    [sourceType, parentId]
  );
}

export async function getQuestionsForSelfTest(
  chapterIds: number[],
  limit: number
): Promise<QuestionItem[]> {
  if (chapterIds.length === 0) return [];
  const db = await getDb();
  const placeholders = chapterIds.map(() => '?').join(',');
  return db.getAllAsync<QuestionItem>(
    `SELECT * FROM questions WHERE source_type = 'mcq' AND parent_id IN (${placeholders}) ORDER BY RANDOM() LIMIT ?`,
    [...chapterIds, limit]
  );
}

export async function getNotesByChapter(chapterId: number): Promise<NoteItem[]> {
  const db = await getDb();
  return db.getAllAsync<NoteItem>(
    'SELECT * FROM notes WHERE chapter_id = ? ORDER BY id ASC',
    [chapterId]
  );
}

export async function getLiveExams(): Promise<LiveExam[]> {
  const db = await getDb();
  return db.getAllAsync<LiveExam>(
    'SELECT * FROM live_exams ORDER BY live_at DESC, id DESC'
  );
}

export async function getLocalStats(): Promise<{
  questionsCount: number;
  notesCount: number;
  examsCount: number;
  attemptsCount: number;
  unsyncedCount: number;
  lastSync: string | null;
}> {
  const db = await getDb();
  const q = await db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM questions');
  const n = await db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM notes');
  const e = await db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM live_exams');
  const a = await db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM offline_attempts');
  const u = await db.getFirstAsync<{ c: number }>(
    'SELECT COUNT(*) as c FROM offline_attempts WHERE synced = 0 AND exam_type = "live_exam"'
  );
  const s = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM sync_meta WHERE key = "last_sync"'
  );

  return {
    questionsCount: q?.c ?? 0,
    notesCount: n?.c ?? 0,
    examsCount: e?.c ?? 0,
    attemptsCount: a?.c ?? 0,
    unsyncedCount: u?.c ?? 0,
    lastSync: s?.value ?? null,
  };
}

export async function toggleBookmark(q: QuestionItem): Promise<boolean> {
  const db = await getDb();
  const existing = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM bookmarks WHERE source_type = ? AND question_id = ?',
    [q.source_type, q.id]
  );

  if (existing) {
    await db.runAsync('DELETE FROM bookmarks WHERE id = ?', [existing.id]);
    return false;
  }

  await db.runAsync(
    `INSERT INTO bookmarks (source_type, question_id, question, correct_answer, answer1, answer2, answer3, answer4, explanation, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      q.source_type,
      q.id,
      q.question,
      q.correct_answer,
      q.answer1,
      q.answer2,
      q.answer3,
      q.answer4,
      q.explanation ?? null,
      new Date().toISOString(),
    ]
  );
  return true;
}

export async function getBookmarks(): Promise<BookmarkItem[]> {
  const db = await getDb();
  return db.getAllAsync<BookmarkItem>(
    'SELECT * FROM bookmarks ORDER BY id DESC'
  );
}

export async function saveOfflineAttempt(attempt: OfflineAttempt): Promise<number> {
  const db = await getDb();
  const res = await db.runAsync(
    `INSERT INTO offline_attempts
     (exam_type, live_exam_id, title, score, total_marks, passing_marks, total_questions, correct_answers, wrong_answers, skipped_questions, time_taken, answers_json, synced, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      attempt.exam_type,
      attempt.live_exam_id,
      attempt.title,
      attempt.score,
      attempt.total_marks,
      attempt.passing_marks,
      attempt.total_questions,
      attempt.correct_answers,
      attempt.wrong_answers,
      attempt.skipped_questions,
      attempt.time_taken,
      attempt.answers_json,
      attempt.synced,
      attempt.created_at,
    ]
  );
  return res.lastInsertRowId;
}

export async function getOfflineAttempts(): Promise<OfflineAttempt[]> {
  const db = await getDb();
  return db.getAllAsync<OfflineAttempt>(
    'SELECT * FROM offline_attempts ORDER BY id DESC LIMIT 50'
  );
}

export async function getUnsyncedLiveExamAttempts(): Promise<OfflineAttempt[]> {
  const db = await getDb();
  return db.getAllAsync<OfflineAttempt>(
    'SELECT * FROM offline_attempts WHERE synced = 0 AND exam_type = "live_exam" AND live_exam_id IS NOT NULL'
  );
}

export async function markAttemptSynced(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE offline_attempts SET synced = 1 WHERE id = ?', [id]);
}

export async function searchOfflineQuestions(query: string): Promise<QuestionItem[]> {
  const db = await getDb();
  const like = `%${query.trim()}%`;
  return db.getAllAsync<QuestionItem>(
    'SELECT * FROM questions WHERE question LIKE ? OR explanation LIKE ? LIMIT 40',
    [like, like]
  );
}
