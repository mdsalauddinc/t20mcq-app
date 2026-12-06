import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { AuthProvider } from './src/context/AuthContext';
import { initDatabase } from './src/db/database';
import { HomeScreen } from './src/screens/HomeScreen';
import { McqPracticeScreen } from './src/screens/McqPracticeScreen';
import { QuestionBankScreen } from './src/screens/QuestionBankScreen';
import { ExamCenterScreen } from './src/screens/ExamCenterScreen';
import { NotesScreen } from './src/screens/NotesScreen';
import { ProfileAuthScreen } from './src/screens/ProfileAuthScreen';
import { COLORS } from './src/theme';

const Tab = createBottomTabNavigator();

export default function App() {
  const [dbReady, setDbReady] = useState(false);

  useEffect(() => {
    initDatabase()
      .then(() => setDbReady(true))
      .catch((err) => {
        console.error('SQLite init error:', err);
        setDbReady(true);
      });
  }, []);

  if (!dbReady) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.bg }}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={{ marginTop: 12, color: COLORS.text, fontWeight: '600' }}>
          Preparing Offline Library...
        </Text>
      </View>
    );
  }

  return (
    <AuthProvider>
      <NavigationContainer>
        <Tab.Navigator
          screenOptions={({ route }) => ({
            headerStyle: { backgroundColor: COLORS.primary },
            headerTintColor: '#FFF',
            headerTitleStyle: { fontWeight: '800' },
            tabBarActiveTintColor: COLORS.primary,
            tabBarInactiveTintColor: COLORS.muted,
            tabBarIcon: ({ color, size }) => {
              const icons: Record<string, keyof typeof Ionicons.glyphMap> = {
                Home: 'home',
                MCQ: 'checkmark-done-circle',
                QuestionBank: 'school',
                Exams: 'timer',
                Notes: 'book',
                Account: 'person',
              };
              return <Ionicons name={icons[route.name] || 'ellipse'} size={size} color={color} />;
            },
          })}
        >
          <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'T20MCQ' }} />
          <Tab.Screen name="MCQ" component={McqPracticeScreen} options={{ title: 'MCQ' }} />
          <Tab.Screen name="QuestionBank" component={QuestionBankScreen} options={{ title: 'Q-Bank' }} />
          <Tab.Screen name="Exams" component={ExamCenterScreen} options={{ title: 'Exams' }} />
          <Tab.Screen name="Notes" component={NotesScreen} options={{ title: 'Notes' }} />
          <Tab.Screen name="Account" component={ProfileAuthScreen} options={{ title: 'Account' }} />
        </Tab.Navigator>
      </NavigationContainer>
    </AuthProvider>
  );
}
