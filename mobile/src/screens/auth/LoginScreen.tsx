import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Image,
  ScrollView,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
  StyleSheet
} from 'react-native';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import { Colors, Typography, Spacing } from '../../theme/colors';
import SkeletonOverlay from '../../components/SkeletonOverlay';
import BrandLogo from '../../components/BrandLogo';
import PublicNavbar from '../../components/PublicNavbar';
import GoogleLogo from '../../components/GoogleLogo';
import InfoModal, { InfoModalTopic } from '../../components/InfoModal';
import { loginUser, googleSignIn } from '../../services/api';
import { requestGoogleAccessToken } from '../../services/googleAuth';
import { saveSession } from '../../services/session';

const ATHLETE_IMG =
  'https://lh3.googleusercontent.com/aida-public/AB6AXuAYMw7I7WKGnzA1eHJuJXNMuJbpjwVgTNFaSBx8L5_Uxg3i4SGZnI3xSCzPs5aJNKPYhEt-jxPUJ22W77z-n3vhqh18AffQZxJI3dvq0Qq_KWGucz0VFcf9dDCZGXwwuMLL2sVjLUo2ItyV6zYZtQUFu7bFap_OsvVzQBTh87yloPEHYuDPeMyWRIYuA2NoACG1EiuQsx7IO12BnOab4cihPYcr_V8ot09H2Ss8A9MQ3C25msfBGfQEZdcZrsl85BAEBEGQ1BQA7Pk';

export default function LoginScreen({ navigation, route }: any) {
  const { width } = useWindowDimensions();
  const isMd = width >= 768;
  const isLg = width >= 1024;
  const redirectTo = route?.params?.redirectTo;
  const reasonParam: string = route?.params?.reason || '';
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [authenticating, setAuthenticating] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(reasonParam);
  const [infoTopic, setInfoTopic] = useState<InfoModalTopic | null>(null);

  useEffect(() => {
    if (reasonParam) setNotice(reasonParam);
  }, [reasonParam]);

  const completeAuthSession = async (res: any) => {
    if (!res?.token) {
      setError('Invalid credentials. Please try again.');
      return;
    }
    await saveSession(res.token, res.user || res.data || null);
    const role = res?.user?.role || res?.data?.user?.role || 'athlete';
    if (role === 'coach') {
      navigation.replace('CoachDashboard');
      return;
    }
    if (redirectTo?.name) {
      navigation.replace(redirectTo.name, redirectTo.params);
      return;
    }
    navigation.replace('MainTabs');
  };

  const handleLogin = async () => {
    if (authenticating || googleBusy) return;
    const trimmed = identifier.trim();
    if (!trimmed || !password) {
      setError('Please enter your phone number (or email) and password.');
      return;
    }
    setAuthenticating(true);
    setError('');
    setNotice('');
    try {
      const credentials = trimmed.includes('@')
        ? { email: trimmed.toLowerCase(), password }
        : { phone: trimmed, password };
      const res = await loginUser(credentials);
      await completeAuthSession(res);
    } catch (e: any) {
      const message = e?.message || 'Unable to reach server. Please try again.';
      setError(message);
    } finally {
      setAuthenticating(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (authenticating || googleBusy) return;
    setGoogleBusy(true);
    setError('');
    setNotice('');
    try {
      const accessToken = await requestGoogleAccessToken();
      const res = await googleSignIn({ accessToken });
      await completeAuthSession(res);
    } catch (e: any) {
      setError(e?.message || 'Google Sign-In failed. Please try again.');
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <PublicNavbar
        navigation={navigation}
        activeScreen="Login"
        authParams={redirectTo ? { redirectTo, reason: reasonParam } : undefined}
      />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? undefined : undefined} style={{ flex: 1 }}>
        <View style={[styles.main, isLg && { flexDirection: 'row' }]}>
          {isLg && (
            <View style={styles.visualPanel}>
              <Image source={{ uri: ATHLETE_IMG }} style={styles.visualImage} />
              <View style={styles.visualGradient} />
              <View style={styles.skeletonWrap} pointerEvents="none">
                <SkeletonOverlay variant="hero" animate />
              </View>
              <View style={styles.brandingBlock}>
                <BrandLogo
                  navigation={navigation}
                  forceLanding
                  style={styles.brandTitle}
                  containerStyle={{ alignSelf: 'flex-start' }}
                />
                <Text style={styles.brandBody}>
                  Turn any smartphone video into biomechanical insights — score movement quality, spot injury risks early, and train with verified coaches.
                </Text>
                <View style={styles.brandStatsRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.statLabel}>POSE TRACKING</Text>
                    <Text style={styles.statValue}>28+ LANDMARKS</Text>
                  </View>
                  <View style={styles.verticalDivider} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.statLabel}>FIELD READY</Text>
                    <Text style={styles.statValue}>OFFLINE SYNC</Text>
                  </View>
                </View>
              </View>
            </View>
          )}

          <View style={[styles.formPanel, isMd && { paddingHorizontal: Spacing.marginDesktop }]}>
            {(() => {
              const formContent = (
                <View style={[styles.formInner, isMd && { maxWidth: 448 }]}>
                  <View style={styles.header}>
                    <Text style={[Typography.headlineLg, styles.welcomeTitle]}>Welcome back</Text>
                    <Text style={[Typography.bodyMd, { color: Colors.onSurfaceVariant }]}>
                      Log in to your performance dashboard
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={[styles.googleBtn, (authenticating || googleBusy) && { opacity: 0.7 }]}
                    activeOpacity={0.85}
                    disabled={authenticating || googleBusy}
                    onPress={handleGoogleLogin}
                  >
                    <GoogleLogo size={20} />
                    <Text style={styles.googleText}>
                      {googleBusy ? 'Connecting to Google...' : 'Continue with Google'}
                    </Text>
                  </TouchableOpacity>

                  <View style={styles.orDivider}>
                    <View style={styles.orLine} />
                    <Text style={styles.orText}>OR PHONE / EMAIL</Text>
                  </View>

                  <View style={{ gap: 14 }}>
                    <View>
                      <Text style={styles.fieldLabel}>PHONE NUMBER OR EMAIL</Text>
                      <TextInput
                        value={identifier}
                        onChangeText={setIdentifier}
                        placeholder="+91 98765 43210 or you@example.com"
                        placeholderTextColor="rgba(118,119,125,0.5)"
                        autoCapitalize="none"
                        keyboardType="email-address"
                        style={styles.input}
                      />
                    </View>
                    <View>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={styles.fieldLabel}>PASSWORD</Text>
                        <TouchableOpacity onPress={() => setInfoTopic('Contact Support')}>
                          <Text style={styles.forgotLink}>Forgot Password?</Text>
                        </TouchableOpacity>
                      </View>
                      <TextInput
                        value={password}
                        onChangeText={setPassword}
                        placeholder="••••••••"
                        placeholderTextColor="rgba(118,119,125,0.5)"
                        secureTextEntry
                        returnKeyType="go"
                        onSubmitEditing={handleLogin}
                        style={styles.input}
                      />
                    </View>
                  </View>

                  {notice ? (
                    <View style={styles.noticeBox}>
                      <Text style={styles.noticeText}>{notice}</Text>
                    </View>
                  ) : null}

                  {error ? (
                    <View style={styles.errorBox}>
                      <Text style={styles.errorText}>{error}</Text>
                    </View>
                  ) : null}

                  <TouchableOpacity
                    style={[styles.loginBtn, (authenticating || googleBusy) && { opacity: 0.7 }]}
                    activeOpacity={0.9}
                    onPress={handleLogin}
                    disabled={authenticating || googleBusy}
                  >
                    <Text style={styles.loginBtnText}>{authenticating ? 'Authenticating...' : 'Log In'}</Text>
                  </TouchableOpacity>

                  <View style={styles.footerLinks}>
                    <Text style={Typography.bodyMd}>Don't have an account? </Text>
                    <TouchableOpacity
                      onPress={() =>
                        navigation.navigate(
                          'Signup',
                          redirectTo ? { redirectTo, reason: reasonParam } : undefined
                        )
                      }
                    >
                      <Text style={styles.createAccount}>Create Account</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.trustRow}>
                    <View style={styles.trustItem}>
                      <Icon name="verified-user" size={20} color={Colors.onSurface} />
                      <Text style={styles.trustLabel}>JWT AUTH SECURED</Text>
                    </View>
                    <View style={styles.trustItem}>
                      <Icon name="enhanced-encryption" size={20} color={Colors.onSurface} />
                      <Text style={styles.trustLabel}>OFFLINE-FIRST READY</Text>
                    </View>
                  </View>
                </View>
              );

              if (isLg) {
                return <View style={styles.desktopFormWrap}>{formContent}</View>;
              }

              return (
                <ScrollView
                  contentContainerStyle={styles.formScroll}
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                >
                  {formContent}
                </ScrollView>
              );
            })()}
          </View>
        </View>
      </KeyboardAvoidingView>
      <InfoModal topic={infoTopic} onClose={() => setInfoTopic(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.surface },
  main: { flex: 1 },
  visualPanel: {
    width: '50%',
    backgroundColor: '#000000',
    justifyContent: 'center',
    overflow: 'hidden'
  },
  visualImage: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.6
  },
  visualGradient: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(25,28,30,0.4)'
  },
  skeletonWrap: { ...StyleSheet.absoluteFillObject, opacity: 0.4 },
  brandingBlock: {
    maxWidth: 576,
    padding: Spacing.xl
  },
  brandTitle: {
    ...Typography.displayHero,
    color: '#ffffff',
    marginBottom: Spacing.md
  },
  brandBody: {
    ...Typography.bodyLg,
    color: 'rgba(255,255,255,0.8)'
  },
  brandStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: Spacing.lg
  },
  statLabel: { ...Typography.labelCaps, color: Colors.secondaryContainer },
  statValue: { ...Typography.headlineMd, color: '#ffffff', marginTop: 2 },
  verticalDivider: { width: 1, height: 48, backgroundColor: 'rgba(255,255,255,0.2)' },
  formPanel: {
    flex: 1,
    backgroundColor: Colors.surface,
    overflow: 'hidden'
  },
  desktopFormWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: 12
  },
  formScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: 16
  },
  formInner: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 440,
    paddingHorizontal: Spacing.marginMobile
  },
  header: { marginBottom: 16 },
  welcomeTitle: { fontSize: 28, lineHeight: 34 },
  mobileBrand: {
    ...Typography.headlineMd,
    letterSpacing: -0.8,
    color: Colors.primary,
    marginBottom: Spacing.md
  },
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    borderWidth: 1,
    borderColor: '#dadce0',
    backgroundColor: '#ffffff',
    borderRadius: 8,
    paddingVertical: 10,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1
  },
  googleText: { fontFamily: 'Inter_600SemiBold', fontSize: 15, fontWeight: '600', color: '#1f1f1f' },
  orDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14
  },
  orLine: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderTopColor: Colors.outlineVariant },
  orText: {
    ...Typography.labelCaps,
    fontSize: 12,
    color: Colors.onSurfaceVariant,
    backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.sm,
    alignSelf: 'center'
  },
  fieldLabel: { ...Typography.labelCaps, color: Colors.onSurfaceVariant, marginBottom: Spacing.xs },
  errorBox: {
    backgroundColor: 'rgba(186,26,26,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(186,26,26,0.3)',
    borderRadius: 8,
    padding: Spacing.sm,
    marginTop: Spacing.sm
  },
  errorText: { fontSize: 13, color: Colors.error, fontFamily: 'Inter_500Medium' },
  noticeBox: {
    backgroundColor: Colors.surfaceContainerHigh,
    padding: Spacing.sm,
    borderRadius: 8,
    marginTop: Spacing.sm
  },
  noticeText: { fontSize: 13, lineHeight: 19, color: Colors.onSurfaceVariant, fontFamily: 'Inter_500Medium' },
  input: {
    borderBottomWidth: 1,
    borderColor: Colors.outline,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    fontSize: 16,
    fontFamily: 'Inter_400Regular',
    color: Colors.onSurface
  },
  forgotLink: { fontSize: 12, fontFamily: 'Inter_600SemiBold', fontWeight: '600', color: Colors.secondary },
  loginBtn: {
    marginTop: Spacing.base,
    backgroundColor: Colors.primary,
    borderRadius: 8,
    paddingVertical: Spacing.sm + 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2
  },
  loginBtnText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 16,
    fontWeight: '600',
    color: '#ffffff',
    textAlign: 'center'
  },
  footerLinks: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 14
  },
  createAccount: { fontFamily: 'Inter_700Bold', fontWeight: '700', color: Colors.primary, marginLeft: 4 },
  trustRow: {
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(198,198,205,0.3)',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.lg,
    opacity: 0.45
  },
  trustItem: { alignItems: 'center' },
  trustLabel: { ...Typography.labelCaps, fontSize: 10, marginTop: Spacing.xs }
});
