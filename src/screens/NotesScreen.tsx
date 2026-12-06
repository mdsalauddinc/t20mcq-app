import React, { useEffect, useState } from 'react';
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
  getCategories,
  getChaptersBySubject,
  getNotesByChapter,
  getSubjectsByCategory,
} from '../db/database';
import { COLORS } from '../theme';
import { Category, Chapter, NoteItem, Subject } from '../types';
import { stripHtmlToText } from '../utils/examGrading';

export function NotesScreen() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);

  const [selectedCat, setSelectedCat] = useState<Category | null>(null);
  const [selectedSub, setSelectedSub] = useState<Subject | null>(null);
  const [selectedChap, setSelectedChap] = useState<Chapter | null>(null);

  useEffect(() => {
    getCategories('notes').then(setCategories);
  }, []);

  const openCategory = async (cat: Category) => {
    setSelectedCat(cat);
    setSelectedSub(null);
    setSelectedChap(null);
    setSubjects(await getSubjectsByCategory(cat.id, 'notes'));
  };

  const openSubject = async (sub: Subject) => {
    setSelectedSub(sub);
    setSelectedChap(null);
    setChapters(await getChaptersBySubject(sub.id, 'notes'));
  };

  const openChapter = async (chap: Chapter) => {
    if (chap.is_locked) {
      Alert.alert(
        'Course Required',
        'Sign in with your t20mcq.com account and purchase a course to unlock all Notes.'
      );
      return;
    }
    setSelectedChap(chap);
    setNotes(await getNotesByChapter(chap.id));
  };

  if (selectedChap) {
    return (
      <View style={styles.container}>
        <View style={styles.breadcrumb}>
          <TouchableOpacity onPress={() => setSelectedChap(null)}>
            <Text style={styles.backLink}>← {selectedSub?.name}</Text>
          </TouchableOpacity>
          <Text style={styles.breadTitle}>{selectedChap.name}</Text>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          {notes.length === 0 ? (
            <Text style={{ color: COLORS.muted, textAlign: 'center', marginTop: 24 }}>
              No offline notes cached for this chapter yet. Download the subject in MCQ tab.
            </Text>
          ) : (
            notes.map((n) => (
              <View key={n.id} style={styles.noteCard}>
                <Text style={styles.noteTitle}>{n.title}</Text>
                <Text style={styles.noteBody}>{stripHtmlToText(n.html)}</Text>
              </View>
            ))
          )}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {selectedSub ? (
        <View style={{ flex: 1 }}>
          <View style={styles.breadcrumb}>
            <TouchableOpacity onPress={() => setSelectedSub(null)}>
              <Text style={styles.backLink}>← {selectedCat?.name}</Text>
            </TouchableOpacity>
            <Text style={styles.breadTitle}>{selectedSub.name}</Text>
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
          ListHeaderComponent={<Text style={styles.headerLabel}>Offline Study Notes</Text>}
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
  listTitle: { fontSize: 15, fontWeight: '600', color: COLORS.text },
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
  noteCard: {
    backgroundColor: '#FFF',
    borderRadius: 14,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  noteTitle: { fontSize: 18, fontWeight: '800', color: COLORS.primary, marginBottom: 10 },
  noteBody: { fontSize: 15, color: COLORS.text, lineHeight: 24 },
});
