import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  getCategories,
  getQuestionBanksByCategory,
  getQuestionsByParent,
  toggleBookmark,
} from '../db/database';
import { downloadQuestionBankOffline } from '../services/syncService';
import { COLORS } from '../theme';
import { Category, QuestionBank, QuestionItem } from '../types';
import { stripHtmlToText } from '../utils/examGrading';

export function QuestionBankScreen() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [banks, setBanks] = useState<QuestionBank[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [selectedCat, setSelectedCat] = useState<Category | null>(null);
  const [selectedBank, setSelectedBank] = useState<QuestionBank | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    getCategories('question_bank').then(setCategories);
  }, []);

  const openCategory = async (cat: Category) => {
    setSelectedCat(cat);
    setSelectedBank(null);
    setBanks(await getQuestionBanksByCategory(cat.id));
  };

  const openBank = async (bank: QuestionBank) => {
    if (bank.is_locked) {
      Alert.alert(
        'Course Required',
        'Sign in with your t20mcq.com account and purchase a course to unlock all Question Banks.'
      );
      return;
    }
    setSelectedBank(bank);
    setAnswers({});
    setQuestions(await getQuestionsByParent('qb', bank.id));
  };

  const handleDownloadBank = async () => {
    if (!selectedBank) return;
    setDownloading(true);
    try {
      const count = await downloadQuestionBankOffline(selectedBank.id);
      setQuestions(await getQuestionsByParent('qb', selectedBank.id));
      Alert.alert('Saved Offline', `Downloaded ${count} questions for ${selectedBank.name}.`);
    } catch (e) {
      Alert.alert('Download Failed', e instanceof Error ? e.message : 'Check connection');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <View style={styles.container}>
      {selectedBank ? (
        <View style={{ flex: 1 }}>
          <View style={styles.breadcrumb}>
            <TouchableOpacity onPress={() => setSelectedBank(null)}>
              <Text style={styles.backLink}>← {selectedCat?.name}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.saveChip}
              onPress={handleDownloadBank}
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
            data={questions}
            keyExtractor={(q) => `qb_${q.id}`}
            contentContainerStyle={{ padding: 14 }}
            renderItem={({ item, index }) => {
              const chosen = answers[item.id];
              const isAnswered = chosen !== undefined;
              const opts = [item.answer1, item.answer2, item.answer3, item.answer4];
              return (
                <View style={styles.qCard}>
                  <View style={styles.qHeader}>
                    <Text style={styles.qNum}>Q{index + 1}</Text>
                    <TouchableOpacity onPress={() => toggleBookmark(item)}>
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
                        onPress={() => setAnswers((p) => ({ ...p, [item.id]: optNum }))}
                      >
                        <Text style={styles.optLabel}>
                          {String.fromCharCode(64 + optNum)}. {stripHtmlToText(opt)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  {isAnswered && !!item.explanation && (
                    <View style={styles.expBox}>
                      <Text style={styles.expText}>{stripHtmlToText(item.explanation)}</Text>
                    </View>
                  )}
                </View>
              );
            }}
            ListEmptyComponent={
              <View style={{ alignItems: 'center', padding: 24 }}>
                <Text style={{ color: COLORS.muted }}>No offline questions cached yet.</Text>
                <TouchableOpacity style={styles.dlBtn} onPress={handleDownloadBank}>
                  <Text style={{ color: '#FFF', fontWeight: '700' }}>Download Now</Text>
                </TouchableOpacity>
              </View>
            }
          />
        </View>
      ) : selectedCat ? (
        <View style={{ flex: 1 }}>
          <View style={styles.breadcrumb}>
            <TouchableOpacity onPress={() => setSelectedCat(null)}>
              <Text style={styles.backLink}>← All Units</Text>
            </TouchableOpacity>
            <Text style={styles.breadTitle}>{selectedCat.name}</Text>
          </View>
          <FlatList
            data={banks}
            keyExtractor={(b) => String(b.id)}
            contentContainerStyle={{ padding: 14 }}
            renderItem={({ item }) => (
              <TouchableOpacity style={styles.listCard} onPress={() => openBank(item)}>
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
      ) : (
        <FlatList
          data={categories}
          keyExtractor={(c) => String(c.id)}
          contentContainerStyle={{ padding: 14 }}
          ListHeaderComponent={<Text style={styles.headerLabel}>University Question Banks</Text>}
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
  breadTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text },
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
  qText: { fontSize: 15, fontWeight: '600', color: COLORS.text, marginBottom: 12 },
  optBtn: { padding: 12, borderRadius: 10, borderWidth: 1, marginBottom: 8 },
  optLabel: { fontSize: 14, color: COLORS.text },
  expBox: {
    marginTop: 8,
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: 8,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.primary,
  },
  expText: { fontSize: 13, color: COLORS.text },
  dlBtn: {
    marginTop: 12,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
});
