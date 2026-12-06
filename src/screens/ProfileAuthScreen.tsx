import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { getBookmarks, getOfflineAttempts } from '../db/database';
import { COLORS } from '../theme';
import { BookmarkItem, OfflineAttempt } from '../types';

export function ProfileAuthScreen() {
  const { user, login, register, logout } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const [attempts, setAttempts] = useState<OfflineAttempt[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);

  useFocusEffect(
    useCallback(() => {
      getOfflineAttempts().then(setAttempts);
      getBookmarks().then(setBookmarks);
    }, [])
  );

  const handleSubmit = async () => {
    if (!identifier.trim() || !password) {
      Alert.alert('Required', 'Enter your email or mobile number and password.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(identifier.trim(), password);
      } else {
        if (!name.trim()) {
          Alert.alert('Required', 'Please enter your full name.');
          return;
        }
        await register({
          name: name.trim(),
          identifier: identifier.trim(),
          password,
          password_confirmation: confirmPassword,
        });
      }
      setPassword('');
      setConfirmPassword('');
    } catch (e) {
      Alert.alert('Authentication Failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {user ? (
        <View style={styles.card}>
          <Text style={styles.title}>{user.name}</Text>
          <Text style={styles.sub}>{user.email} · Points: {user.points}</Text>

          <Text style={styles.sectionLabel}>Active Courses</Text>
          {user.active_courses.length === 0 ? (
            <Text style={styles.mutedText}>No active paid courses yet.</Text>
          ) : (
            user.active_courses.map((c) => (
              <View key={c.id} style={styles.coursePill}>
                <Text style={{ color: COLORS.accent, fontWeight: '700' }}>✓ {c.title}</Text>
              </View>
            ))
          )}

          <TouchableOpacity
            style={styles.webBtn}
            onPress={() => WebBrowser.openBrowserAsync('https://t20mcq.com/course')}
          >
            <Text style={styles.webBtnText}>Browse / Purchase Courses on t20mcq.com</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
            <Text style={{ color: COLORS.danger, fontWeight: '700' }}>Sign Out</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.title}>
            {mode === 'login' ? 'Sign In to T20MCQ' : 'Create T20MCQ Account'}
          </Text>
          <Text style={styles.sub}>
            Uses your exact same t20mcq.com account & database.
          </Text>

          {mode === 'register' && (
            <TextInput
              style={styles.input}
              placeholder="Full Name"
              value={name}
              onChangeText={setName}
            />
          )}

          <TextInput
            style={styles.input}
            placeholder="Email or Mobile (e.g. 01712345678)"
            autoCapitalize="none"
            value={identifier}
            onChangeText={setIdentifier}
          />

          <TextInput
            style={styles.input}
            placeholder="Password"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />

          {mode === 'register' && (
            <TextInput
              style={styles.input}
              placeholder="Confirm Password"
              secureTextEntry
              value={confirmPassword}
              onChangeText={setConfirmPassword}
            />
          )}

          <TouchableOpacity style={styles.primaryBtn} onPress={handleSubmit} disabled={busy}>
            {busy ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <Text style={styles.primaryBtnText}>
                {mode === 'login' ? 'Sign In' : 'Register'}
              </Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={{ marginTop: 14, alignItems: 'center' }}
            onPress={() => setMode(mode === 'login' ? 'register' : 'login')}
          >
            <Text style={{ color: COLORS.primary, fontWeight: '700' }}>
              {mode === 'login'
                ? "Don't have an account? Register free"
                : 'Already have an account? Sign in'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Offline Exam History */}
      <Text style={styles.heading}>Recent Offline & Live Attempts ({attempts.length})</Text>
      {attempts.map((a) => (
        <View key={a.id} style={styles.historyCard}>
          <Text style={{ fontWeight: '700', color: COLORS.text }}>{a.title}</Text>
          <Text style={styles.mutedText}>
            Score: {a.score}/{a.total_marks} · Correct {a.correct_answers} · Wrong {a.wrong_answers} ·{' '}
            {a.synced ? 'Synced' : a.exam_type === 'live_exam' ? 'Pending Upload' : 'Local'}
          </Text>
        </View>
      ))}

      {/* Saved Bookmarks */}
      <Text style={styles.heading}>Saved Offline Bookmarks ({bookmarks.length})</Text>
      {bookmarks.map((b) => (
        <View key={b.id} style={styles.historyCard}>
          <Text style={{ fontWeight: '600', color: COLORS.text }}>{b.question}</Text>
          {!!b.explanation && (
            <Text style={[styles.mutedText, { marginTop: 4 }]}>{b.explanation}</Text>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 16, paddingBottom: 32 },
  card: {
    backgroundColor: '#FFF',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 20,
  },
  title: { fontSize: 19, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 13, color: COLORS.muted, marginTop: 4, marginBottom: 14 },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
    fontSize: 14,
  },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: '#FFF', fontWeight: '800', fontSize: 15 },
  sectionLabel: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 8, marginBottom: 6 },
  mutedText: { fontSize: 12, color: COLORS.muted },
  coursePill: {
    backgroundColor: COLORS.accentSoft,
    padding: 10,
    borderRadius: 8,
    marginBottom: 6,
  },
  webBtn: {
    marginTop: 12,
    backgroundColor: '#EFF6FF',
    padding: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  webBtnText: { color: COLORS.primary, fontWeight: '700', fontSize: 13 },
  logoutBtn: {
    marginTop: 12,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.dangerSoft,
    alignItems: 'center',
  },
  heading: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginBottom: 8, marginTop: 6 },
  historyCard: {
    backgroundColor: '#FFF',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
});
