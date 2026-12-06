import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { getLocalStats } from '../db/database';
import { flushPendingAttempts, syncManifestFromServer } from '../services/syncService';
import { COLORS } from '../theme';

export function HomeScreen({ navigation }: { navigation: any }) {
  const { user, online, refreshUser } = useAuth();
  const [stats, setStats] = useState({
    questionsCount: 0,
    notesCount: 0,
    examsCount: 0,
    attemptsCount: 0,
    unsyncedCount: 0,
    lastSync: null as string | null,
  });
  const [syncing, setSyncing] = useState(false);

  const loadStats = useCallback(async () => {
    const s = await getLocalStats();
    setStats(s);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadStats();
    }, [loadStats])
  );

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await syncManifestFromServer();
      const flushed = await flushPendingAttempts();
      await refreshUser();
      await loadStats();
      Alert.alert(
        res.ok ? 'Sync Complete' : 'Offline Mode',
        `${res.message}${flushed > 0 ? `\nUploaded ${flushed} offline exam(s).` : ''}`
      );
    } finally {
      setSyncing(false);
    }
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={syncing} onRefresh={handleSyncNow} />
      }
    >
      {/* Header Banner */}
      <View style={styles.hero}>
        <View style={styles.heroTop}>
          <View>
            <Text style={styles.brand}>T20MCQ Offline</Text>
            <Text style={styles.subtitle}>
              {user ? `Welcome, ${user.name}` : 'Admission, HSC & BCS Preparation'}
            </Text>
          </View>
          <View
            style={[
              styles.statusBadge,
              { backgroundColor: online ? '#16A34A' : '#D97706' },
            ]}
          >
            <Ionicons
              name={online ? 'cloud-done-outline' : 'cloud-offline-outline'}
              size={14}
              color="#FFF"
            />
            <Text style={styles.statusText}>{online ? 'Online' : 'Offline'}</Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.syncButton}
          onPress={handleSyncNow}
          disabled={syncing}
        >
          {syncing ? (
            <ActivityIndicator size="small" color={COLORS.primary} />
          ) : (
            <Ionicons name="sync-outline" size={18} color={COLORS.primary} />
          )}
          <Text style={styles.syncButtonText}>
            {syncing ? 'Syncing with t20mcq.com...' : 'Sync Latest Content & Results'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Offline Storage Stats */}
      <Text style={styles.sectionTitle}>Offline Library Ready</Text>
      <View style={styles.statsGrid}>
        <View style={styles.statCard}>
          <Text style={styles.statNum}>{stats.questionsCount}</Text>
          <Text style={styles.statLabel}>Saved MCQs</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statNum}>{stats.notesCount}</Text>
          <Text style={styles.statLabel}>Saved Notes</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statNum}>{stats.examsCount}</Text>
          <Text style={styles.statLabel}>Exams Cached</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statNum}>{stats.unsyncedCount}</Text>
          <Text style={styles.statLabel}>Pending Upload</Text>
        </View>
      </View>

      {/* Quick Actions */}
      <Text style={styles.sectionTitle}>Study Modes (100% Offline)</Text>
      <View style={styles.menuGrid}>
        <TouchableOpacity
          style={styles.menuCard}
          onPress={() => navigation.navigate('MCQ')}
        >
          <Ionicons name="checkmark-done-circle" size={28} color={COLORS.primary} />
          <Text style={styles.menuTitle}>MCQ Practice</Text>
          <Text style={styles.menuSub}>Chapter-wise instant check</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuCard}
          onPress={() => navigation.navigate('QuestionBank')}
        >
          <Ionicons name="school" size={28} color="#7C3AED" />
          <Text style={styles.menuTitle}>Question Bank</Text>
          <Text style={styles.menuSub}>DU, CU, RU, NU past papers</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuCard}
          onPress={() => navigation.navigate('Exams')}
        >
          <Ionicons name="timer" size={28} color="#DC2626" />
          <Text style={styles.menuTitle}>Exam & Self-Test</Text>
          <Text style={styles.menuSub}>Timed with -25% negative</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuCard}
          onPress={() => navigation.navigate('Notes')}
        >
          <Ionicons name="book" size={28} color="#0D9488" />
          <Text style={styles.menuTitle}>Study Notes</Text>
          <Text style={styles.menuSub}>Offline Bengali/English guides</Text>
        </TouchableOpacity>
      </View>

      {/* Account Prompt */}
      <TouchableOpacity
        style={styles.accountCard}
        onPress={() => navigation.navigate('Account')}
      >
        <Ionicons
          name={user ? 'person-circle' : 'log-in'}
          size={30}
          color={COLORS.primary}
        />
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.accountTitle}>
            {user ? `${user.name} (${user.email})` : 'Sign in with your t20mcq.com account'}
          </Text>
          <Text style={styles.accountSub}>
            {user
              ? `${user.active_courses.length} active course(s) · Tap to view history & bookmarks`
              : 'One account for website & app — unlock your purchased courses'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={COLORS.muted} />
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 16, paddingBottom: 32 },
  hero: {
    backgroundColor: COLORS.primary,
    borderRadius: 16,
    padding: 18,
    marginBottom: 20,
  },
  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  brand: { color: '#FFF', fontSize: 22, fontWeight: '800' },
  subtitle: { color: '#CBD5E1', fontSize: 13, marginTop: 4 },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  syncButton: {
    marginTop: 16,
    backgroundColor: '#FFF',
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  syncButtonText: { color: COLORS.primary, fontWeight: '700', fontSize: 14 },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: 10,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 22,
  },
  statCard: {
    width: '48%',
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statNum: { fontSize: 22, fontWeight: '800', color: COLORS.primary },
  statLabel: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  menuGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 20,
  },
  menuCard: {
    width: '48%',
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  menuTitle: { fontSize: 15, fontWeight: '700', color: COLORS.text, marginTop: 10 },
  menuSub: { fontSize: 12, color: COLORS.muted, marginTop: 3 },
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  accountTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  accountSub: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
});
