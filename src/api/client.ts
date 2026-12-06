import * as SecureStore from 'expo-secure-store';
import { LiveExam, NoteItem, QuestionItem, SyncManifest, User } from '../types';

const TOKEN_KEY = 't20mcq_auth_token';
const USER_KEY = 't20mcq_user_profile';

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'https://t20mcq.com/api/v1';

export async function getStoredToken(): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function setStoredToken(token: string | null): Promise<void> {
  if (token) {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
  } else {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  }
}

export async function getStoredUser(): Promise<User | null> {
  const raw = await SecureStore.getItemAsync(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

export async function setStoredUser(user: User | null): Promise<void> {
  if (user) {
    await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user));
  } else {
    await SecureStore.deleteItemAsync(USER_KEY);
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = await getStoredToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const firstError =
      data?.errors && typeof data.errors === 'object'
        ? (Object.values(data.errors)[0] as string[])?.[0]
        : null;
    throw new Error(firstError || data?.message || `Request failed (${response.status})`);
  }

  return data as T;
}

export async function apiLogin(
  login: string,
  password: string
): Promise<{ token: string; user: User }> {
  const res = await apiRequest<{ token: string; user: User }>('/login', {
    method: 'POST',
    body: JSON.stringify({ login, password, device_name: 't20mcq-android' }),
  });
  await setStoredToken(res.token);
  await setStoredUser(res.user);
  return res;
}

export async function apiRegister(payload: {
  name: string;
  identifier: string;
  password: string;
  password_confirmation: string;
  referral?: string;
}): Promise<{ token: string; user: User }> {
  const res = await apiRequest<{ token: string; user: User }>('/register', {
    method: 'POST',
    body: JSON.stringify({ ...payload, device_name: 't20mcq-android' }),
  });
  await setStoredToken(res.token);
  await setStoredUser(res.user);
  return res;
}

export async function apiLogout(): Promise<void> {
  try {
    await apiRequest('/logout', { method: 'POST' });
  } catch {
    // Ignore network errors when clearing local session
  }
  await setStoredToken(null);
  await setStoredUser(null);
}

export async function apiFetchMe(): Promise<User> {
  const res = await apiRequest<{ user: User }>('/me');
  await setStoredUser(res.user);
  return res.user;
}

export async function apiFetchManifest(): Promise<SyncManifest> {
  return apiRequest<SyncManifest>('/sync/manifest');
}

export async function apiFetchMcqPack(subjectId: number): Promise<{
  subject_id: number;
  unlocked_chapter_ids: number[];
  questions: Array<
    Omit<QuestionItem, 'parent_id' | 'source_type'> & { chapter_id: number }
  >;
}> {
  return apiRequest(`/sync/mcq-pack?subject_id=${subjectId}`);
}

export async function apiFetchQbPack(questionBankId: number): Promise<{
  question_bank_id: number;
  questions: Array<
    Omit<QuestionItem, 'parent_id' | 'source_type'> & {
      question_bank_id: number;
    }
  >;
}> {
  return apiRequest(`/sync/qb-pack?question_bank_id=${questionBankId}`);
}

export async function apiFetchNotesPack(subjectId: number): Promise<{
  subject_id: number;
  unlocked_chapter_ids: number[];
  notes: NoteItem[];
}> {
  return apiRequest(`/sync/notes-pack?subject_id=${subjectId}`);
}

export async function apiFetchLiveExamsPack(): Promise<{
  questions: Array<
    Omit<QuestionItem, 'parent_id' | 'source_type'> & { live_exam_id: number }
  >;
  syllabi: Array<{ id: number; title?: string; subject_id?: number; data?: unknown }>;
  corrections: Array<{ id: number; title?: string; created_at?: string }>;
}> {
  return apiRequest('/sync/live-exams');
}

export async function apiSubmitLiveExam(
  liveExamId: number,
  answers: Record<number, number>,
  timeTaken: number
): Promise<{ attempt: unknown; passed: boolean }> {
  return apiRequest(`/live-exams/${liveExamId}/submit`, {
    method: 'POST',
    body: JSON.stringify({ answers, time_taken: timeTaken }),
  });
}

export async function apiFetchLeaderboard(
  period: 'daily' | 'weekly' | 'monthly' = 'daily'
): Promise<{
  period: string;
  leaders: Array<{
    user_id: number;
    exams_attempted: number;
    total_score: number;
    user?: { id: number; name: string };
  }>;
}> {
  return apiRequest(`/leaderboard?period=${period}`);
}

export type { LiveExam };
