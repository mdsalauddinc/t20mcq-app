import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  getAllSubjects,
  getChaptersBySubject,
  getLiveExams,
  getQuestionsByParent,
  getQuestionsForSelfTest,
  saveOfflineAttempt,
} from '../db/database';
import { flushPendingAttempts } from '../services/syncService';
import { COLORS } from '../theme';
import { Chapter, LiveExam, QuestionItem, Subject } from '../types';
import { formatSeconds, gradeExam, GradeResult, stripHtmlToText } from '../utils/examGrading';

export function ExamCenterScreen() {
  const [tab, setTab] = useState<'live' | 'self'>('live');
  const [liveExams, setLiveExams] = useState<LiveExam[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(null);
  const [selectedChapterIds, setSelectedChapterIds] = useState<number[]>([]);
  const [selfCount, setSelfCount] = useState(10);

  // Active exam runner state
  const [activeTitle, setActiveTitle] = useState('');
  const [activeExamType, setActiveExamType] = useState<'live_exam' | 'self_test'>('live_exam');
  const [activeLiveExamId, setActiveLiveExamId] = useState<number | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<QuestionItem[]>([]);
  const [activeTotalMarks, setActiveTotalMarks] = useState(10);
  const [activePassMarks, setActivePassMarks] = useState(4);
  const [activeNegPct, setActiveNegPct] = useState(25);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [initialDurationSec, setInitialDurationSec] = useState(0);
  const [result, setResult] = useState<GradeResult | null>(null);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    getLiveExams().then(setLiveExams);
    getAllSubjects().then(setSubjects);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (selectedSubjectId) {
      getChaptersBySubject(selectedSubjectId, 'mcq').then((chs) =>
        setChapters(chs.filter((c) => !c.is_locked))
      );
    }
  }, [selectedSubjectId]);

  const startTimer = (durationMinutes: number) => {
    if (timerRef.current) clearInterval(timerRef.current);
    const totalSec = Math.max(1, durationMinutes) * 60;
    setInitialDurationSec(totalSec);
    setSecondsLeft(totalSec);

    timerRef.current = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          if (timerRef.current) clearInterval(timerRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  useEffect(() => {
    if (activeQuestions.length > 0 && !result && secondsLeft === 0 && initialDurationSec > 0) {
      handleSubmitExam();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft]);

  const startLiveExam = async (exam: LiveExam) => {
    const qs = await getQuestionsByParent('live_exam', exam.id);
    if (qs.length === 0) {
      Alert.alert(
        'Not Cached Offline',
        'Tap "Sync Latest Content" on Home while online to cache Live Exam questions.'
      );
      return;
    }
    setResult(null);
    setSelectedAnswers({});
    setActiveExamType('live_exam');
    setActiveLiveExamId(exam.id);
    setActiveTitle(exam.topic);
    setActiveQuestions(qs);
    setActiveTotalMarks(exam.marks || qs.length);
    setActivePassMarks(exam.passing_marks || Math.ceil(qs.length * 0.4));
    setActiveNegPct(exam.negative_marks ?? 25);
    startTimer(exam.duration || 10);
  };

  const startSelfTest = async () => {
    if (selectedChapterIds.length === 0) {
      Alert.alert('Select Chapters', 'Please pick at least one chapter.');
      return;
    }
    const qs = await getQuestionsForSelfTest(selectedChapterIds, selfCount);
    if (qs.length === 0) {
      Alert.alert(
        'No Offline Questions',
        'Download the subject in the MCQ tab first to take an offline self-test.'
      );
      return;
    }
    setResult(null);
    setSelectedAnswers({});
    setActiveExamType('self_test');
    setActiveLiveExamId(null);
    setActiveTitle(`Self Test (${qs.length} MCQs)`);
    setActiveQuestions(qs);
    setActiveTotalMarks(qs.length);
    setActivePassMarks(Math.ceil(qs.length * 0.4));
    setActiveNegPct(25);
    startTimer(Math.max(5, Math.ceil(qs.length * 0.8)));
  };

  const handleSubmitExam = async () => {
    if (timerRef.current) clearInterval(timerRef.current);
    const timeTaken = Math.max(1, initialDurationSec - secondsLeft);
    const graded = gradeExam(
      activeQuestions,
      selectedAnswers,
      activeTotalMarks,
      activePassMarks,
      activeNegPct
    );
    setResult(graded);

    await saveOfflineAttempt({
      exam_type: activeExamType,
      live_exam_id: activeLiveExamId,
      title: activeTitle,
      score: graded.score,
      total_marks: graded.totalMarks,
      passing_marks: activePassMarks,
      total_questions: activeQuestions.length,
      correct_answers: graded.correct,
      wrong_answers: graded.wrong,
      skipped_questions: graded.skipped,
      time_taken: timeTaken,
      answers_json: JSON.stringify(selectedAnswers),
      synced: 0,
      created_at: new Date().toISOString(),
    });

    const synced = await flushPendingAttempts();
    if (synced > 0) {
      Alert.alert('Score Synced', 'Your exam result has been uploaded to t20mcq.com.');
    }
  };

  const exitExam = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    setActiveQuestions([]);
    setResult(null);
  };

  // Active Exam or Result Screen
  if (activeQuestions.length > 0) {
    return (
      <View style={styles.container}>
        <View style={styles.examTopBar}>
          <TouchableOpacity onPress={exitExam}>
            <Text style={{ color: '#FFF', fontWeight: '700' }}>✕ Exit</Text>
          </TouchableOpacity>
          <Text style={styles.examTimer}>⏳ {formatSeconds(secondsLeft)}</Text>
          {!result && (
            <TouchableOpacity style={styles.submitChip} onPress={handleSubmitExam}>
              <Text style={{ color: COLORS.primary, fontWeight: '800' }}>Submit</Text>
            </TouchableOpacity>
          )}
        </View>

        {result && (
          <View style={styles.resultBanner}>
            <Text style={styles.resultTitle}>
              {result.passed ? '🎉 Passed!' : 'Keep Practicing!'} · Score: {result.score} / {result.totalMarks}
            </Text>
            <Text style={styles.resultSub}>
              Correct: {result.correct} · Wrong: {result.wrong} (-{activeNegPct}%) · Skipped: {result.skipped}
            </Text>
          </View>
        )}

        <FlatList
          data={activeQuestions}
          keyExtractor={(q) => `${q.source_type}_${q.id}`}
          contentContainerStyle={{ padding: 14 }}
          renderItem={({ item, index }) => {
            const chosen = selectedAnswers[item.id];
            const opts = [item.answer1, item.answer2, item.answer3, item.answer4];
            return (
              <View style={styles.qCard}>
                <Text style={styles.qNum}>Question {index + 1}</Text>
                <Text style={styles.qText}>{stripHtmlToText(item.question)}</Text>
                {opts.map((opt, idx) => {
                  const optNum = idx + 1;
                  let bg = '#F8FAFC';
                  let border = COLORS.border;
                  if (!result) {
                    if (chosen === optNum) {
                      bg = '#DBEAFE';
                      border = COLORS.primary;
                    }
                  } else {
                    if (optNum === Number(item.correct_answer)) {
                      bg = COLORS.accentSoft;
                      border = COLORS.accent;
                    } else if (chosen === optNum) {
                      bg = COLORS.dangerSoft;
                      border = COLORS.danger;
                    }
                  }
                  return (
                    <TouchableOpacity
                      key={optNum}
                      disabled={Boolean(result)}
                      style={[styles.optBtn, { backgroundColor: bg, borderColor: border }]}
                      onPress={() => setSelectedAnswers((p) => ({ ...p, [item.id]: optNum }))}
                    >
                      <Text style={styles.optLabel}>
                        {String.fromCharCode(64 + optNum)}. {stripHtmlToText(opt)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                {result && !!item.explanation && (
                  <View style={styles.expBox}>
                    <Text style={{ fontSize: 13 }}>{stripHtmlToText(item.explanation)}</Text>
                  </View>
                )}
              </View>
            );
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'live' && styles.tabActive]}
          onPress={() => setTab('live')}
        >
          <Text style={[styles.tabText, tab === 'live' && styles.tabTextActive]}>
            Live & Model Exams
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'self' && styles.tabActive]}
          onPress={() => setTab('self')}
        >
          <Text style={[styles.tabText, tab === 'self' && styles.tabTextActive]}>
            Offline Self-Test
          </Text>
        </TouchableOpacity>
      </View>

      {tab === 'live' ? (
        <FlatList
          data={liveExams}
          keyExtractor={(e) => String(e.id)}
          contentContainerStyle={{ padding: 14 }}
          renderItem={({ item }) => (
            <View style={styles.examCard}>
              <Text style={styles.examTitle}>{item.topic}</Text>
              <Text style={styles.examMeta}>
                ⏳ {item.duration} Min · Marks: {item.marks} · Negative: -{item.negative_marks ?? 0}%
              </Text>
              <TouchableOpacity style={styles.startBtn} onPress={() => startLiveExam(item)}>
                <Ionicons name="play" size={16} color="#FFF" />
                <Text style={styles.startBtnText}>Start Exam (Offline Ready)</Text>
              </TouchableOpacity>
            </View>
          )}
        />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 14 }}>
          <Text style={styles.label}>1. Choose Subject</Text>
          <View style={styles.chipWrap}>
            {subjects.map((s) => (
              <TouchableOpacity
                key={s.id}
                style={[styles.chip, selectedSubjectId === s.id && styles.chipActive]}
                onPress={() => {
                  setSelectedSubjectId(s.id);
                  setSelectedChapterIds([]);
                }}
              >
                <Text
                  style={[
                    styles.chipText,
                    selectedSubjectId === s.id && { color: '#FFF' },
                  ]}
                >
                  {s.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {chapters.length > 0 && (
            <>
              <Text style={styles.label}>2. Select Chapters</Text>
              {chapters.map((ch) => {
                const checked = selectedChapterIds.includes(ch.id);
                return (
                  <TouchableOpacity
                    key={ch.id}
                    style={styles.checkRow}
                    onPress={() =>
                      setSelectedChapterIds((prev) =>
                        checked ? prev.filter((id) => id !== ch.id) : [...prev, ch.id]
                      )
                    }
                  >
                    <Ionicons
                      name={checked ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={COLORS.primary}
                    />
                    <Text style={{ marginLeft: 10, fontSize: 14 }}>{ch.name}</Text>
                  </TouchableOpacity>
                );
              })}
            </>
          )}

          <Text style={styles.label}>3. Number of Questions</Text>
          <View style={styles.chipWrap}>
            {[5, 10, 20, 30].map((n) => (
              <TouchableOpacity
                key={n}
                style={[styles.chip, selfCount === n && styles.chipActive]}
                onPress={() => setSelfCount(n)}
              >
                <Text style={[styles.chipText, selfCount === n && { color: '#FFF' }]}>
                  {n} MCQs
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity style={styles.startBtn} onPress={startSelfTest}>
            <Ionicons name="flash" size={18} color="#FFF" />
            <Text style={styles.startBtnText}>Generate Offline Self-Test</Text>
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  tabs: { flexDirection: 'row', backgroundColor: '#FFF', borderBottomWidth: 1, borderColor: COLORS.border },
  tabBtn: { flex: 1, paddingVertical: 13, alignItems: 'center' },
  tabActive: { borderBottomWidth: 3, borderBottomColor: COLORS.primary },
  tabText: { fontWeight: '600', color: COLORS.muted },
  tabTextActive: { color: COLORS.primary, fontWeight: '800' },
  examCard: {
    backgroundColor: '#FFF',
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  examTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text },
  examMeta: { fontSize: 13, color: COLORS.muted, marginTop: 4, marginBottom: 12 },
  startBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
  },
  startBtnText: { color: '#FFF', fontWeight: '700', fontSize: 14 },
  examTopBar: {
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  examTimer: { color: '#FEF08A', fontSize: 16, fontWeight: '800' },
  submitChip: { backgroundColor: '#FFF', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 8 },
  resultBanner: { backgroundColor: '#ECFDF5', padding: 14, borderBottomWidth: 1, borderColor: COLORS.accent },
  resultTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  resultSub: { fontSize: 13, color: COLORS.muted, marginTop: 2 },
  qCard: {
    backgroundColor: '#FFF',
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  qNum: { fontSize: 12, fontWeight: '800', color: COLORS.primary, marginBottom: 4 },
  qText: { fontSize: 15, fontWeight: '600', color: COLORS.text, marginBottom: 10 },
  optBtn: { padding: 12, borderRadius: 10, borderWidth: 1, marginBottom: 8 },
  optLabel: { fontSize: 14, color: COLORS.text },
  expBox: { marginTop: 8, backgroundColor: '#F8FAFC', padding: 10, borderRadius: 8 },
  label: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 12, marginBottom: 8 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    padding: 12,
    borderRadius: 10,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
});
