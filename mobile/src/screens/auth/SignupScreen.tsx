import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  StyleSheet
} from 'react-native';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import { Colors, Typography, Spacing } from '../../theme/colors';
import PublicNavbar from '../../components/PublicNavbar';
import GoogleLogo from '../../components/GoogleLogo';
import InfoModal, { InfoModalTopic } from '../../components/InfoModal';
import { registerAthlete, googleSignIn } from '../../services/api';
import { requestGoogleAccessToken } from '../../services/googleAuth';
import { saveSession } from '../../services/session';
import { ACTIVE_SPORTS, ActiveSport } from '../../constants/sports';

const GENDERS = ['Select Gender', 'Male', 'Female', 'Non-binary', 'Prefer not to say'];

const mapGenderValue = (label: string): 'male' | 'female' | 'other' | undefined => {
  if (label === 'Male') return 'male';
  if (label === 'Female') return 'female';
  if (label === 'Non-binary' || label === 'Prefer not to say') return 'other';
  return undefined;
};

export default function SignupScreen({ navigation, route }: any) {
  const { width } = useWindowDimensions();
  const isMd = width >= 768;
  const isLg = width >= 1024;
  const redirectTo = route?.params?.redirectTo;
  const reasonParam: string = route?.params?.reason || '';
  const padH = isMd ? Spacing.marginDesktop : Spacing.marginMobile;
  const container = { alignSelf: 'center' as const, width: '100%' as const, maxWidth: 672 };
  const [form, setForm] = useState({
    name: '',
    email: '',
    age: '',
    gender: '',
    weight: '',
    height: '',
    phone: '',
    password: '',
    confirmPassword: ''
  });
  const [selectedSports, setSelectedSports] = useState<ActiveSport[]>([]);
  const [genderIndex, setGenderIndex] = useState(0);
  const [showGenderSheet, setShowGenderSheet] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState('');
  const [legalTopic, setLegalTopic] = useState<InfoModalTopic | null>(null);

  const handleGoogleSignup = async () => {
    if (submitting || googleBusy) return;
    setGoogleBusy(true);
    setError('');
    try {
      const accessToken = await requestGoogleAccessToken();
      const res = await googleSignIn({ accessToken });
      if (res?.token) {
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
        return;
      }
      setError('Google sign-up failed. Please try again.');
    } catch (e: any) {
      setError(e?.message || 'Google sign-up failed. Please try again.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (submitting || googleBusy) return;
    const trimmedName = form.name.trim();
    const trimmedPhone = form.phone.trim();
    const trimmedEmail = form.email.trim().toLowerCase();

    if (!trimmedName || !trimmedPhone || !form.password) {
      setError('Please enter your name, phone number, and password.');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (form.password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    const parsedAge = form.age.trim() ? Number(form.age) : undefined;
    if (parsedAge !== undefined && (Number.isNaN(parsedAge) || parsedAge < 5 || parsedAge > 100)) {
      setError('Age must be between 5 and 100.');
      return;
    }
    const parsedWeight = form.weight.trim() ? Number(form.weight) : undefined;
    if (parsedWeight !== undefined && (Number.isNaN(parsedWeight) || parsedWeight < 20 || parsedWeight > 300)) {
      setError('Weight must be between 20 and 300 kg.');
      return;
    }
    const parsedHeight = form.height.trim() ? Number(form.height) : undefined;
    if (parsedHeight !== undefined && (Number.isNaN(parsedHeight) || parsedHeight < 50 || parsedHeight > 260)) {
      setError('Height must be between 50 and 260 cm.');
      return;
    }
    if (!acceptTerms) {
      setError('Please accept the Terms of Service and Privacy Policy to continue.');
      return;
    }

    if (selectedSports.length === 0) {
      setError('Please select at least one preferred sport from our 4 active AI events.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const res = await registerAthlete({
        name: trimmedName,
        email: trimmedEmail || undefined,
        phone: trimmedPhone,
        password: form.password,
        age: parsedAge,
        gender: genderIndex > 0 ? mapGenderValue(GENDERS[genderIndex]) : undefined,
        weight: parsedWeight,
        height: parsedHeight,
        primarySport: selectedSports[0],
        preferredSports: selectedSports
      });
      if (res?.token) {
        await saveSession(res.token, res.user || res.data || null);
        if (redirectTo?.name) {
          navigation.replace(redirectTo.name, redirectTo.params);
          return;
        }
        navigation.replace('MainTabs');
        return;
      }
      setError('Registration succeeded, but no session token was returned.');
    } catch (e: any) {
      setError(e?.message || 'Registration failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const setField = (key: keyof typeof form) => (value: string) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const toggleSport = (sport: ActiveSport) => {
    setSelectedSports(prev =>
      prev.includes(sport) ? prev.filter(s => s !== sport) : [...prev, sport]
    );
  };

  return (
    <View style={styles.root}>
      <PublicNavbar
        navigation={navigation}
        activeScreen="Signup"
        authParams={redirectTo ? { redirectTo, reason: reasonParam } : undefined}
      />

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingHorizontal: padH }, container, isMd && { paddingVertical: Spacing.xl }]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.pageTitle, isMd && Typography.headlineLg]}>Create your athlete profile.</Text>
        <Text style={[Typography.bodyLg, { color: Colors.onSurfaceVariant }]}>
          Set up your profile to record movement assessments, track progress, and connect with coaches.
        </Text>

        <TouchableOpacity
          style={[styles.googleBtn, (submitting || googleBusy) && { opacity: 0.7 }]}
          activeOpacity={0.85}
          disabled={submitting || googleBusy}
          onPress={handleGoogleSignup}
        >
          <GoogleLogo size={20} />
          <Text style={styles.googleText}>
            {googleBusy ? 'Connecting to Google...' : 'Continue with Google'}
          </Text>
        </TouchableOpacity>

        {/* Section 01 */}
        <View style={styles.sectionHeadingRow}>
          <Text style={styles.sectionHeading}>01 PERSONAL INFORMATION</Text>
          <View style={styles.sectionRule} />
        </View>
        <View style={{ gap: Spacing.md }}>
          <Field label="FULL NAME">
            <TextInput
              value={form.name}
              onChangeText={setField('name')}
              placeholder="Enter your full name"
              placeholderTextColor="rgba(118,119,125,0.5)"
              style={styles.input}
            />
          </Field>
          <View style={{ flexDirection: 'row', gap: Spacing.md }}>
            <View style={{ flex: 1 }}>
              <Field label="AGE">
                <TextInput
                  value={form.age}
                  onChangeText={setField('age')}
                  placeholder="24"
                  placeholderTextColor="rgba(118,119,125,0.5)"
                  keyboardType="number-pad"
                  style={styles.input}
                />
              </Field>
            </View>
            <View style={{ flex: 1 }}>
              <Field label="GENDER">
                <TouchableOpacity style={styles.selectBtn} onPress={() => setShowGenderSheet(true)}>
                  <Text style={[styles.selectText, genderIndex === 0 && { color: 'rgba(118,119,125,0.5)' }]}>
                    {GENDERS[genderIndex]}
                  </Text>
                  <Icon name="expand-more" size={20} color={Colors.outline} />
                </TouchableOpacity>
              </Field>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: Spacing.md }}>
            <View style={{ flex: 1 }}>
              <Field label="WEIGHT (KG)">
                <TextInput
                  value={form.weight}
                  onChangeText={setField('weight')}
                  placeholder="75"
                  placeholderTextColor="rgba(118,119,125,0.5)"
                  keyboardType="decimal-pad"
                  style={styles.input}
                />
              </Field>
            </View>
            <View style={{ flex: 1 }}>
              <Field label="HEIGHT (CM)">
                <TextInput
                  value={form.height}
                  onChangeText={setField('height')}
                  placeholder="185"
                  placeholderTextColor="rgba(118,119,125,0.5)"
                  keyboardType="number-pad"
                  style={styles.input}
                />
              </Field>
            </View>
          </View>
          <Field label="PREFERRED SPORTS (SELECT ACTIVE AI EVENTS)">
            <View style={styles.sportsChipsWrap}>
              {ACTIVE_SPORTS.map(sport => {
                const active = selectedSports.includes(sport);
                return (
                  <TouchableOpacity
                    key={sport}
                    activeOpacity={0.85}
                    onPress={() => toggleSport(sport)}
                    style={[styles.sportChip, active && styles.sportChipActive]}
                  >
                    <Icon
                      name={active ? 'check-circle' : 'add-circle-outline'}
                      size={16}
                      color={active ? Colors.onPrimary : Colors.onSurfaceVariant}
                    />
                    <Text style={[styles.sportChipText, active && styles.sportChipTextActive]}>
                      {sport}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Field>
          <Field label="CONTACT NUMBER">
            <TextInput
              value={form.phone}
              onChangeText={setField('phone')}
              placeholder="+91 98765 43210"
              placeholderTextColor="rgba(118,119,125,0.5)"
              keyboardType="phone-pad"
              style={styles.input}
            />
          </Field>
          <Field label="EMAIL (OPTIONAL)">
            <TextInput
              value={form.email}
              onChangeText={setField('email')}
              placeholder="you@example.com"
              placeholderTextColor="rgba(118,119,125,0.5)"
              autoCapitalize="none"
              keyboardType="email-address"
              style={styles.input}
            />
          </Field>
          <View style={{ flexDirection: 'row', gap: Spacing.md }}>
            <View style={{ flex: 1 }}>
              <Field label="PASSWORD">
                <TextInput
                  value={form.password}
                  onChangeText={setField('password')}
                  placeholder="••••••••"
                  placeholderTextColor="rgba(118,119,125,0.5)"
                  secureTextEntry
                  style={styles.input}
                />
              </Field>
            </View>
            <View style={{ flex: 1 }}>
              <Field label="CONFIRM PASSWORD">
                <TextInput
                  value={form.confirmPassword}
                  onChangeText={setField('confirmPassword')}
                  placeholder="••••••••"
                  placeholderTextColor="rgba(118,119,125,0.5)"
                  secureTextEntry
                  style={styles.input}
                />
              </Field>
            </View>
          </View>
        </View>

        {/* Section 02 */}
        <View style={[styles.sectionHeadingRow, { marginTop: Spacing.xl }]}>
          <Text style={styles.sectionHeading}>02 TERMS & CONSENT</Text>
          <View style={styles.sectionRule} />
        </View>

        <View style={{ marginTop: Spacing.sm, gap: Spacing.md }}>
          <CheckboxRow checked={acceptTerms} onToggle={() => setAcceptTerms(v => !v)}>
            <Text style={styles.checkboxText}>
              I accept the{' '}
              <Text style={styles.linkText} onPress={() => setLegalTopic('Terms of Service')}>
                Terms of Service
              </Text>{' '}
              and{' '}
              <Text style={styles.linkText} onPress={() => setLegalTopic('Privacy Policy')}>
                Privacy Policy
              </Text>
              .
            </Text>
          </CheckboxRow>
          <CheckboxRow checked={marketing} onToggle={() => setMarketing(v => !v)}>
            <Text style={styles.checkboxText}>
              Receive assessment reminders and training tips.
            </Text>
          </CheckboxRow>
        </View>

        {/* Submit */}
        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        <TouchableOpacity
          style={[styles.submitBtn, submitting && { opacity: 0.7 }]}
          activeOpacity={0.9}
          onPress={handleSubmit}
          disabled={submitting}
        >
          <Text style={styles.submitText}>
            {submitting ? 'CREATING PROFILE...' : 'CREATE ACCOUNT'}
          </Text>
          {!submitting && <Icon name="check-circle" size={18} color="#ffffff" />}
        </TouchableOpacity>
        <Text style={styles.copyright}>TALENTSCOPE AI © 2026 • BUILT FOR INDIAN ATHLETES</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'center' }}>
          <Text style={[Typography.bodyMd, { color: Colors.onSurfaceVariant }]}>Already have an account? </Text>
          <TouchableOpacity onPress={() => navigation.navigate('Login')}>
            <Text style={styles.loginLink}>Log In</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {showGenderSheet && (
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => setShowGenderSheet(false)} />
          <View style={styles.sheetPanel}>
            {GENDERS.slice(1).map(g => (
              <TouchableOpacity
                key={g}
                style={styles.sheetOption}
                onPress={() => {
                  setGenderIndex(GENDERS.indexOf(g));
                  setShowGenderSheet(false);
                }}
              >
                <Text style={Typography.bodyMd}>{g}</Text>
                {GENDERS[genderIndex] === g && <Icon name="check" size={20} color={Colors.secondary} />}
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}
      <InfoModal topic={legalTopic} onClose={() => setLegalTopic(null)} />
    </View>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: Spacing.xs }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}

function CheckboxRow({
  checked,
  onToggle,
  children
}: {
  checked: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <TouchableOpacity style={styles.checkboxRow} onPress={onToggle} activeOpacity={0.8}>
      <View style={[styles.checkboxBox, checked && styles.checkboxChecked]}>
        {checked && <Icon name="check" size={16} color="#ffffff" />}
      </View>
      <Text style={styles.checkboxText}>{children}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.surface },
  header: {
    height: 64,
    justifyContent: 'center',
    paddingHorizontal: Spacing.marginMobile,
    backgroundColor: 'rgba(247,249,251,0.92)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(198,198,205,0.15)'
  },
  brand: { ...Typography.headlineMd, letterSpacing: -0.8, color: Colors.primary },
  scroll: {
    paddingHorizontal: Spacing.marginMobile,
    paddingVertical: Spacing.lg
  },
  pageTitle: {
    ...Typography.headlineLgMobile,
    color: Colors.primary,
    marginBottom: Spacing.xs
  },
  googleBtn: {
    marginTop: Spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    borderWidth: 1,
    borderColor: '#dadce0',
    backgroundColor: '#ffffff',
    borderRadius: 8,
    paddingVertical: Spacing.sm,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1
  },
  googleText: { fontFamily: 'Inter_600SemiBold', fontSize: 15, fontWeight: '600', color: '#1f1f1f' },
  sectionHeadingRow: {
    marginTop: Spacing.lg,
    marginBottom: Spacing.md
  },
  sectionHeading: {
    ...Typography.labelCaps,
    color: Colors.secondary,
    letterSpacing: 2.4,
    paddingBottom: Spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(198,198,205,0.3)'
  },
  sectionRule: {},
  fieldLabel: {
    ...Typography.labelCaps,
    fontSize: 11,
    color: Colors.onSurfaceVariant
  },
  input: {
    borderBottomWidth: 2,
    borderColor: Colors.outlineVariant,
    paddingVertical: Spacing.base,
    fontSize: 17,
    fontFamily: 'Inter_400Regular',
    color: Colors.onSurface,
    backgroundColor: Colors.surface
  },
  selectBtn: {
    borderBottomWidth: 2,
    borderColor: Colors.outlineVariant,
    paddingVertical: Spacing.base,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  selectText: { fontSize: 17, fontFamily: 'Inter_400Regular', color: Colors.onSurface },
  sportsChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    paddingTop: Spacing.xs
  },
  sportChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
    borderRadius: 999,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs + 2,
    backgroundColor: Colors.surfaceContainerLowest
  },
  sportChipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary
  },
  sportChipText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 13,
    color: Colors.onSurfaceVariant
  },
  sportChipTextActive: {
    color: Colors.onPrimary
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: Colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2
  },
  checkboxChecked: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  checkboxText: {
    ...Typography.bodyMd,
    flex: 1
  },
  linkText: { color: Colors.secondary, textDecorationLine: 'underline' },
  submitBtn: {
    marginTop: Spacing.lg,
    backgroundColor: Colors.primary,
    borderRadius: 8,
    paddingVertical: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm
  },
  submitText: { ...Typography.labelCaps, color: Colors.onPrimary },
  copyright: {
    ...Typography.labelCaps,
    color: Colors.onSurfaceVariant,
    opacity: 0.6,
    textAlign: 'center',
    marginTop: Spacing.md
  },
  loginLink: { fontFamily: 'Inter_700Bold', fontWeight: '700', color: Colors.secondary },
  errorBox: {
    backgroundColor: 'rgba(186,26,26,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(186,26,26,0.3)',
    borderRadius: 8,
    padding: Spacing.sm,
    marginTop: Spacing.md
  },
  errorText: { fontSize: 13, color: Colors.error, fontFamily: 'Inter_500Medium' },
  sheetBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.3)',
    justifyContent: 'flex-end'
  },
  sheetPanel: {
    backgroundColor: Colors.surfaceBright,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingVertical: Spacing.sm
  },
  sheetOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: 14
  }
});
