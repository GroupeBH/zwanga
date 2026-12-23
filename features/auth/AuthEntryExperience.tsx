import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AuthWelcome } from './AuthWelcome';
import { AuthOnboarding } from './AuthOnboarding';
import { completeIntroduction, hasCompletedIntroduction, readIntroductionCompleted } from './onboardingPreference';
import { WELCOME_COLORS } from './authWelcomeStyles';

type Stage = 'checking' | 'introduction' | 'welcome';

/** Mounted only for guests, after session restoration and resumable auth checks. */
export function AuthEntryExperience({ skipIntroduction = false }: { skipIntroduction?: boolean }) {
  const [stage, setStage] = useState<Stage>(() => skipIntroduction || hasCompletedIntroduction() ? 'welcome' : 'checking');
  useEffect(() => {
    if (stage !== 'checking') return;
    let settled = false;
    const settle = (next: Stage) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      setStage(next);
    };
    // This optional local read must never hold up login, including on a damaged store.
    const deadline = setTimeout(() => settle('welcome'), 600);
    void readIntroductionCompleted().then(
      seen => settle(seen ? 'welcome' : 'introduction'),
      () => settle('welcome'),
    );
    return () => { settled = true; clearTimeout(deadline); };
  }, [stage]);

  if (stage === 'checking') return <View style={s.loading} accessibilityLabel="Ouverture de Zwanga">
    <ActivityIndicator color={WELCOME_COLORS.orange} />
  </View>;
  if (stage === 'introduction') return <AuthOnboarding onComplete={() => {
    completeIntroduction();
    setStage('welcome');
  }} />;
  return <AuthWelcome />;
}

const s = StyleSheet.create({
  loading: { flex: 1, backgroundColor: WELCOME_COLORS.background, alignItems: 'center', justifyContent: 'center' },
});
