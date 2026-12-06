import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  getCategories,
  getChaptersBySubject,
  getQuestionsByParent,
  getSubjectsByCategory,
  searchOfflineQuestions,
  toggleBookmark,
} from '../db/database';
import { downloadSubjectOffline } from '../services/syncService';
import { COLORS } from '../theme';
import { Category, Chapter, QuestionItem, Subject } from '../types';
import { stripHtmlToText } from '../utils/examGrading';

export function McqPracticeScreen() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);

  const [selectedCat, setSelectedCat] = useState<Category | null>(null);
  const [selectedSub, setSelectedSub] = useState<Subject | null>(null);
  const [selectedChap, setSelectedChap] = useState<Chapter | null>(null);

  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [expandedExp, setExpandedExp] = useState<Record<number, boolean>>({});
  const [downloading, setDownloading] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<QuestionItem[] | null>(null);

  useEffect(() => {
    getCategories('mcq').then(setCategories);
  }, []);

  const openCategory = async (cat: Category) => {
    setSelectedCat(cat);
    setSelectedSub(null);
    setSelectedChap(null);
    setQuestions([]);
    setSubjects(await getSubjectsByCategory(cat.id, 'mcq'));
  };

  const openSubject = async (sub: Subject) => {
    setSelectedSub(sub);
    setSelectedChap(null);
    setQuestions([]);
    setChapters(await getChaptersBySubject(sub.id, 'mcq'));
  };

  const openChapter = async (chap: Chapter) => {
    if (chap.is_locked) {
      Alert.alert(
        'Course Required',
        'Sign in with your t20mcq.com account and purchase a course to unlock all chapters.'
      );
      return;
    }
    setSelectedChap(chap);
    setAnswers({});
    setExpandedExp({});
    setQuestions(await getQuestionsByParent('mcq', chap.id));
  };

  const handleDownloadSubject = async () => {
    if (!selectedSub) return;
    setDownloading(true);
    try {
      const res = await downloadSubjectOffline(selectedSub.id);
      if (selectedChap) {
        setQuestions(await getQuestionsByParent('mcq', selectedChap.id));
      }
      Alert.alert(
        'Saved Offline',
        `Downloaded ${res.questionsCount} MCQs and ${res.notesCount} notes for ${selectedSub.name}.`
      );
    } catch (e) {
      Alert.alert('Download Failed', e instanceof Error ? e.message : 'Check connection');
    } finally {
      setDownloading(false);
    }
  };

  const handleSearch = async (text: string) => {
    setSearchText(text);
    if (text.trim().length < 2) {
      setSearchResults(null);
      return;
    }
    setSearchResults(await searchOfflineQuestions(text));
  };

  const renderQuestion = ({ item, index }: { item: QuestionItem; index: number }) => {
    const chosen = answers[item.id];
    const isAnswered = chosen !== undefined;
    const isCorrect = Number(chosen) === Number(item.correct_answer);
    const opts = [item.answer1, item.answer2, item.answer3, item.answer4];

    return (
      <View style={styles.qCard}>
        <View style={styles.qHeader}>
          <Text style={styles.qNum}>Q{index + 1}</Text>
          <TouchableOpacity
            onPress={async () => {
              const saved = await toggleBookmark(item);
              Alert.alert(saved ? 'Bookmarked' : 'Removed', saved ? 'Saved to offline bookmarks.' : 'Removed from bookmarks.');
            }}
          >
            <Ionicons name="bookmark-outline" size={20} color={COLORS.primary} />
          </TouchableOpacity>
        </View>

        <Text style={styles.qText}>{stripHtmlToText(item.question)}</Text>

        {opts.map((opt, idx) => {
          const optNum = idx + 1;
          let bg = '#F8FAFC';
          let border = COLORS.border;
          if (isAnswered) {
            if (optNum === Number(item.correct_answer)) {
              bg = COLORS.accentSoft;
              border = COLORS.accent;
            } else if (optNum === chosen) {
              bg = COLORS.dangerSoft;
              border = COLORS.danger;
            }
          }

          return (
            <TouchableOpacity
              key={optNum}
              style={[styles.optBtn, { backgroundColor: bg, borderColor: border }]}
              onPress={() => setAnswers((prev) => ({ ...prev, [item.id]: optNum }))}
            >
              <Text style={styles.optLabel}>
                {String.fromCharCode(64 + optNum)}. {stripHtmlToText(opt)}
              </Text>
            </TouchableOpacity>
          );
        })}

        {isAnswered && (
          <View style={styles.feedbackRow}>
            <Text style={{ color: isCorrect ? COLORS.accent : COLORS.danger, fontWeight: '700' }}>
              {isCorrect
                ? 'Correct Answer! Great job.'
                : `Incorrect · Correct: Option ${String.fromCharCode(64 + Number(item.correct_answer))}`}
            </Text>
            {!!item.explanation && (
              <TouchableOpacity
                onPress={() =>
                  setExpandedExp((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                }
              >
                <Text style={styles.expLink}>
                  {expandedExp[item.id] ? 'Hide Explanation' : 'View Explanation'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {isAnswered && expandedExp[item.id] && !!item.explanation && (
          <View style={styles.expBox}>
            <Text style={styles.expText}>{stripHtmlToText(item.explanation)}</Text>
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {/* Offline Search Bar */}
      <View style={styles.searchWrap}>
        <Ionicons name="search" size={18} color={COLORS.muted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search offline MCQs..."
          value={searchText}
          onChangeText={handleSearch}
        />
        {searchText.length > 0 && (
          <TouchableOpacity onPress={() => handleSearch('')}>
            <Ionicons name="close-circle" size={18} color={COLORS.muted} />
          </TouchableOpacity>
        )}
      </View>

      {searchResults !== null ? (
        <FlatList
          data={searchResults}
          keyExtractor={(item) => `${item.source_type}_${item.id}`}
          renderItem={renderQuestion}
          contentContainerStyle={{ padding: 14 }}
          ListEmptyComponent={
            <Text style={styles.emptyText}>No matching offline questions found.</Text>
          }
        />
      ) : selectedChap ? (
        <View style={{ flex: 1 }}>
          <View style={styles.breadcrumb}>
            <TouchableOpacity onPress={() => setSelectedChap(null)}>
              <Text style={styles.backLink}>← {selectedSub?.name}</Text>
            </TouchableOpacity>
            <Text style={styles.breadTitle} numberOfLines={1}>
              {selectedChap.name} ({questions.length})
            </Text>
          </View>
          <FlatList
            data={questions}
            keyExtractor={(item) => `mcq_${item.id}`}
            renderItem={renderQuestion}
            contentContainerStyle={{ padding: 14 }}
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>
                  No offline questions cached for this chapter yet.
                </Text>
                <TouchableOpacity style={styles.dlBtn} onPress={handleDownloadSubject}>
                  <Text style={styles.dlBtnText}>Download Subject for Offline</Text>
                </TouchableOpacity>
              </View>
            }
          />
        </View>
      ) : selectedSub ? (
        <View style={{ flex: 1 }}>
          <View style={styles.breadcrumb}>
            <TouchableOpacity onPress={() => setSelectedSub(null)}>
              <Text style={styles.backLink}>← {selectedCat?.name}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.saveChip}
              onPress={handleDownloadSubject}
              disabled={downloading}
            >
              {downloading ? (
                <ActivityIndicator size="small" color="#FFF" />
              ) : (
                <Ionicons name="download-outline" size={15} color="#FFF" />
              )}
              <Text style={styles.saveChipText}>
                {downloading ? 'Saving...' : 'Save Offline'}
              </Text>
            </TouchableOpacity>
          </View>
          <FlatList
            data={chapters}
            keyExtractor={(c) => String(c.id)}
            contentContainerStyle={{ padding: 14 }}
            renderItem={({ item }) => (
              <TouchableOpacity style={styles.listCard} onPress={() => openChapter(item)}>
                <Text style={styles.listTitle}>{item.name}</Text>
                <Ionicons
                  name={item.is_locked ? 'lock-closed' : 'chevron-forward'}
                  size={18}
                  color={item.is_locked ? COLORS.warning : COLORS.muted}
                />
              </TouchableOpacity>
            )}
          />
        </View>
      ) : selectedCat ? (
        <View style={{ flex: 1 }}>
          <View style={styles.breadcrumb}>
            <TouchableOpacity onPress={() => setSelectedCat(null)}>
              <Text style={styles.backLink}>← All Categories</Text>
            </TouchableOpacity>
            <Text style={styles.breadTitle}>{selectedCat.name}</Text>
          </View>
          <FlatList
            data={subjects}
            keyExtractor={(s) => String(s.id)}
            contentContainerStyle={{ padding: 14 }}
            renderItem={({ item }) => (
              <TouchableOpacity style={styles.listCard} onPress={() => openSubject(item)}>
                <Text style={styles.listTitle}>{item.name}</Text>
                <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
              </TouchableOpacity>
            )}
          />
        </View>
      ) : (
        <FlatList
          data={categories}
          keyExtractor={(c) => String(c.id)}
          contentContainerStyle={{ padding: 14 }}
          ListHeaderComponent={
            <Text style={styles.headerLabel}>Select MCQ Category</Text>
          }
          renderItem={({ item }) => (
            <TouchableOpacity style={styles.listCard} onPress={() => openCategory(item)}>
              <Text style={styles.listTitle}>{item.name}</Text>
              <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
            </TouchableOpacity>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    margin: 12,
    marginBottom: 4,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  searchInput: { flex: 1, paddingVertical: 10, paddingHorizontal: 8, fontSize: 14 },
  headerLabel: { fontSize: 15, fontWeight: '700', color: COLORS.text, marginBottom: 10 },
  listCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFF',
    padding: 16,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  listTitle: { fontSize: 15, fontWeight: '600', color: COLORS.text, flex: 1 },
  breadcrumb: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFF',
    borderBottomWidth: 1,
    borderColor: COLORS.border,
  },
  backLink: { color: COLORS.primary, fontWeight: '700', fontSize: 14 },
  breadTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text, maxWidth: '55%' },
  saveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  saveChipText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  qCard: {
    backgroundColor: '#FFF',
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  qHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  qNum: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  qText: { fontSize: 15, fontWeight: '600', color: COLORS.text, marginBottom: 12, lineHeight: 22 },
  optBtn: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 8,
  },
  optLabel: { fontSize: 14, color: COLORS.text },
  feedbackRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
  },
  expLink: { color: COLORS.primary, fontWeight: '700', fontSize: 13 },
  expBox: {
    marginTop: 10,
    backgroundColor: '#F8FAFC',
    padding: 12,
    borderRadius: 8,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.primary,
  },
  expText: { fontSize: 13, color: COLORS.text, lineHeight: 20 },
  emptyBox: { alignItems: 'center', padding: 24 },
  emptyText: { textAlign: 'center', color: COLORS.muted, marginTop: 16 },
  dlBtn: {
    marginTop: 14,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  dlBtnText: { color: '#FFF', fontWeight: '700' },
});
