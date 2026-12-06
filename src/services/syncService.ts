import * as Network from 'expo-network';
import {
  apiFetchLiveExamsPack,
  apiFetchManifest,
  apiFetchMcqPack,
  apiFetchNotesPack,
  apiFetchQbPack,
  apiSubmitLiveExam,
  getStoredToken,
} from '../api/client';
import {
  getUnsyncedLiveExamAttempts,
  markAttemptSynced,
  upsertManifest,
  upsertNotes,
  upsertQuestions,
} from '../db/database';

export async function isOnline(): Promise<boolean> {
  try {
    const state = await Network.getNetworkStateAsync();
    return Boolean(state.isConnected && state.isInternetReachable !== false);
  } catch {
    return false;
  }
}

export async function syncManifestFromServer(): Promise<{
  ok: boolean;
  message: string;
}> {
  if (!(await isOnline())) {
    return { ok: false, message: 'Offline mode: using local SQLite data.' };
  }

  try {
    const manifest = await apiFetchManifest();
    await upsertManifest(manifest);

    // Also pull latest live exam questions in background
    const livePack = await apiFetchLiveExamsPack().catch(() => null);
    if (livePack?.questions?.length) {
      await upsertQuestions(
        'live_exam',
        livePack.questions.map((q) => ({
          ...q,
          parent_id: q.live_exam_id,
          source_type: 'live_exam',
        }))
      );
    }

    return {
      ok: true,
      message: `Synced ${manifest.categories.length} categories & ${manifest.subjects.length} subjects.`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Sync failed.',
    };
  }
}

export async function downloadSubjectOffline(subjectId: number): Promise<{
  questionsCount: number;
  notesCount: number;
}> {
  const [mcqPack, notesPack] = await Promise.all([
    apiFetchMcqPack(subjectId),
    apiFetchNotesPack(subjectId),
  ]);

  if (mcqPack.questions.length > 0) {
    await upsertQuestions(
      'mcq',
      mcqPack.questions.map((q) => ({
        ...q,
        parent_id: q.chapter_id,
        source_type: 'mcq',
      }))
    );
  }

  if (notesPack.notes.length > 0) {
    await upsertNotes(notesPack.notes);
  }

  return {
    questionsCount: mcqPack.questions.length,
    notesCount: notesPack.notes.length,
  };
}

export async function downloadQuestionBankOffline(
  questionBankId: number
): Promise<number> {
  const pack = await apiFetchQbPack(questionBankId);
  if (pack.questions.length > 0) {
    await upsertQuestions(
      'qb',
      pack.questions.map((q) => ({
        ...q,
        parent_id: q.question_bank_id,
        source_type: 'qb',
      }))
    );
  }
  return pack.questions.length;
}

export async function flushPendingAttempts(): Promise<number> {
  const token = await getStoredToken();
  if (!token || !(await isOnline())) return 0;

  const pending = await getUnsyncedLiveExamAttempts();
  let synced = 0;

  for (const attempt of pending) {
    if (!attempt.id || !attempt.live_exam_id) continue;
    try {
      const answers = JSON.parse(attempt.answers_json) as Record<number, number>;
      await apiSubmitLiveExam(attempt.live_exam_id, answers, attempt.time_taken);
      await markAttemptSynced(attempt.id);
      synced++;
    } catch {
      // Keep queued if server temporarily rejects or network drops
    }
  }

  return synced;
}
