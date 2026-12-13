import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  Image,
  ScrollView,
  TouchableOpacity,
  Animated,
  Easing,
  useWindowDimensions,
  StyleSheet
} from 'react-native';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import { Colors, Typography, Spacing, Glass } from '../../theme/colors';
import { CONTAINER_MAX } from '../../theme/useResponsive';
import PublicNavbar from '../../components/PublicNavbar';
import AppFooter from '../../components/AppFooter';
import InfoModal, { InfoModalTopic } from '../../components/InfoModal';
import { getAuthToken } from '../../services/api';
import { loadSessionToken } from '../../services/session';

const HERO_IMG =
  'https://lh3.googleusercontent.com/aida-public/AB6AXuBnymycV9YWbRrW5SvkuftYaeRke_TiuUq84zQsa-ZXbca4rWGWwe7fjiiOKQti7cT9Guco6ETSBsIjh-ttRGzr4BHr43CRQtgE5C0zO7LQB3qIptAEGrMKNSfFNop_1aQwuiMTAY3b6Svy3jICOPUSPHioCmRI4x5U_ERdXBKwtt444ao1bMJPcv_VW-0b3DVb8nVXaIhJen9ZCRqNVaAWfhmRwr7DTajHLouujNQp2eNOp8G9kTasKkt7zOODt4pu7GUqQ8UA5ik';

const COACH_IMAGES = [
  'https://lh3.googleusercontent.com/aida-public/AB6AXuCWwQVOTVc9mSmJLWAqaOxQvbXdt6ZIKCvoaQxhdZitLlz4VVjM05VQFkqbkIXWzGiy5KhaGQbAptRi81d8KZIvP7L0R5k1jEoD68IOZ5xMmWQQXg652_CCjWzt8TQekYBqOdzRorQ19LEl6MchRMflMuGrp5eIdfe-LtPZDJTO-tt72XGuDBspayA-XtegCoFdy_HLS_EsCdO29csNBlGW0EEKvMsvhOhRFlHe8v4FA_ufUxo8-I6hzWJyNkeSANgASwpYu9ymTC4',
  'https://lh3.googleusercontent.com/aida-public/AB6AXuDQI1V_T74fpWkTUySm6PPa6dcWV6zgdTGAF91MT_uiDrQurwZONZIUnphVMybGl3r7KefWXTA8GkfwaFtqDlZbHeS31d10DwIvmFsIO0VI_nHCVFd7E52TanVTvKYjGAfyaraozyvup1ZvqqgVUv4d-osloRms9KAivo4tpCTRJL_cX3_2YXEjUfomTzkzRnGU0whATXDQkiq4MAnR_OaVzQ1CI2qwSCoY9wkemkAZI6dT3Yfna3iWhacSMjO-NZP1bBguEPnBJkk',
  'https://lh3.googleusercontent.com/aida-public/AB6AXuAj4O6vSKQU3zqSkY1CaiA_LgOiUNHlHc5o-z3apKirbhvdYcjDaYDtWzNm8UheC-gdXLZqvOZy1Xm5GKAfFIA2Jiy4ieVj3Q1i-f-yi9rIhiPdOFTl-FoC6ZB_A47UIOg0xy3g2qipK6mJuJEyRjaRqERjI59a7sR8Y5FgySQSmkm7ZWYZLb1gTxry7_P50J8YHgFaWxIQVsFAeSeXYVDJjJ4xWgPOSKZWWPN83tNPDYlFvnRF_IHYNoAlqSaUptxh39OU55BBvpI'
];

const DEV_IMAGES = {
  aradhya: require('../../assets/developers/aradhya-ray.jpg'),
  aninda: require('../../assets/developers/aninda-sau.jpeg'),
  shankha: require('../../assets/developers/shankha-shubhra-maiti.jpeg'),
  hironmoy: require('../../assets/developers/hironmoy-das.jpeg')
};

const FEATURES = [
  { icon: 'smartphone', title: 'Smartphone-Based', text: 'Use any smartphone camera — no wearables or lab gear needed.' },
  { icon: 'bolt', title: 'Live Pose Tracking', text: 'Guided framing checks and instant landmark alignment.' },
  { icon: 'history', title: 'Trend Analysis', text: 'Track score growth, plateaus, and consistency over weeks.' },
  { icon: 'group', title: 'Multi-Athlete Ready', text: 'Designed for individual athletes, academies, and coaches.' },
  { icon: 'cloud-done', title: 'Offline-First Sync', text: 'Record in low-network areas and sync automatically later.' },
  { icon: 'psychology', title: 'Corrective Drills', text: 'Targeted exercises generated from detected joint deviations.' },
  { icon: 'videocam', title: 'Frame Breakdown', text: 'Inspect landing mechanics, knee angles, and posture balance.' },
  { icon: 'security', title: 'Privacy First', text: 'JWT-protected accounts with scoped coach data sharing.' }
] as const;

const STEPS = [
  { num: '01', title: 'Setup', text: 'Place your phone ~3 m away in clear lighting with full-body visibility.' },
  { num: '02', title: 'Record', text: 'Perform your drill while pose tracking maps 28+ key landmarks.' },
  { num: '03', title: 'Evaluate', text: 'Biomechanical rules score form quality, symmetry, and cadence.' },
  { num: '04', title: 'Review', text: 'Get a 0–100 score, joint breakdown, and Low/Medium/High risk rating.' },
  { num: '05', title: 'Connect', text: 'Optionally share assessments with a verified TalentScope coach.' },
  { num: '06', title: 'Improve', text: 'Follow corrective drill plans and measure improvement over time.' }
];

const STATS = [
  { value: '28+', label: 'Body Landmarks Tracked' },
  { value: '0–100', label: 'Form Quality Scoring' },
  { value: '3 Levels', label: 'Injury Risk Screening' },
  { value: 'Offline', label: 'Queue & Auto-Sync Ready' }
];

const COACHES = [
  { img: COACH_IMAGES[0], name: 'Dr. Marcus Vance', role: 'Strength & Sprint Conditioning', price: '₹1,200 / session' },
  { img: COACH_IMAGES[1], name: 'Elena Rodriguez', role: 'Endurance & Swimming Coach', price: '₹1,000 / session' },
  { img: COACH_IMAGES[2], name: 'James Sterling', role: 'Neuromuscular Recovery', price: '₹1,500 / session' }
];

const DEVS = [
  { img: DEV_IMAGES.aradhya, width: 120, height: 120, name: 'Aradhya Ray', role: 'Frontend & Integration Lead', field: '4th Year Student, The Neotia University' },
  { img: DEV_IMAGES.aninda, width: 120, height: 120, name: 'Aninda Sau', role: 'Team Lead • AI/ML Developer', field: '4th Year Student, The Neotia University' },
  { img: DEV_IMAGES.shankha, width: 120, height: 160, name: 'Shankha Shubhra Maiti', role: 'API Developer & AI/ML Support', field: '4th Year Student, The Neotia University' },
  { img: DEV_IMAGES.hironmoy, width: 120, height: 154, name: 'Hiranmoy Das', role: 'AI/ML Support & Deployment', field: '4th Year Student, The Neotia University' }
];

const FAQS = [
  {
    q: 'Do I need special equipment or wearables?',
    a: 'No. TalentScope works directly through your smartphone camera using pose estimation and biomechanical scoring.'
  },
  {
    q: 'How does the biomechanical scoring work?',
    a: 'TalentScope extracts 2D pose landmarks from your drill video and evaluates joint angles, symmetry, and landing mechanics against sport-specific rules to produce a 0–100 score and risk breakdown.'
  },
  {
    q: 'Does it work in low-connectivity or rural areas?',
    a: 'Yes. Assessments can be recorded offline, queued safely on your device, and synced automatically once internet connectivity returns.'
  }
];

export default function LandingScreen({ navigation, route }: any) {
  const { width } = useWindowDimensions();
  const isMd = width >= 768;
  const isLg = width >= 1024;
  const padH = isMd ? Spacing.marginDesktop : Spacing.marginMobile;
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [modalTopic, setModalTopic] = useState<InfoModalTopic | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const secY = useRef<Record<string, number>>({});

  const track = (key: string) => (e: any) => {
    secY.current[key] = e.nativeEvent.layout.y;
  };
  const goTo = (key: string) => {
    scrollRef.current?.scrollTo({ y: Math.max((secY.current[key] ?? 0) - 64, 0), animated: true });
  };

  const navigateProtected = async (
    targetName: string,
    targetParams: Record<string, any> | undefined,
    reason: string
  ) => {
    const token = getAuthToken() || (await loadSessionToken());
    if (token) {
      navigation.navigate(targetName, targetParams);
      return;
    }
    navigation.navigate('Login', {
      redirectTo: { name: targetName, params: targetParams },
      reason
    });
  };

  useEffect(() => {
    const target = route?.params?.scrollTo;
    if (!target) return;
    const t = setTimeout(() => goTo(target), 80);
    return () => clearTimeout(t);
  }, [route?.params?.scrollTo, route?.params?.ts]);

  const grid = (nodes: React.ReactNode[], cols: number, gap: number) => {
    if (cols <= 1) return <View style={{ gap }}>{nodes}</View>;
    const rows: React.ReactNode[][] = [];
    for (let i = 0; i < nodes.length; i += cols) rows.push(nodes.slice(i, i + cols));
    return (
      <View>
        {rows.map((row, ri) => (
          <View
            key={ri}
            style={{ flexDirection: 'row', gap, marginBottom: ri < rows.length - 1 ? gap : 0 }}
          >
            {row.map((node, ci) => (
              <View key={ci} style={{ flex: 1 }}>
                {node}
              </View>
            ))}
          </View>
        ))}
      </View>
    );
  };

  const container = { alignSelf: 'center' as const, width: '100%' as const, maxWidth: CONTAINER_MAX };

  return (
    <View style={styles.root}>
      <PublicNavbar
        navigation={navigation}
        activeScreen="Landing"
        onBrandPress={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
        onSelectSection={goTo}
      />

      <ScrollView ref={scrollRef} contentContainerStyle={{ paddingBottom: isLg ? 0 : 96 }} showsVerticalScrollIndicator={false}>
        {/* Hero */}
        <View style={[styles.hero, { paddingHorizontal: padH }, isLg && styles.heroLg]} onLayout={track('hero')}>
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <View style={styles.glowTr} />
            <View style={styles.glowTrInner} />
            <View style={styles.glowBl} />
            <View style={styles.glowBlInner} />
          </View>
          <View style={[container, { paddingVertical: Spacing.xl }]}>
            <View style={isLg ? { flexDirection: 'row', alignItems: 'center', gap: Spacing.xl } : undefined}>
              <View style={isLg ? { flex: 1 } : undefined}>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>AI SPORTS ASSESSMENT</Text>
                </View>
                <Text style={[styles.heroTitle, { marginTop: Spacing.md }]}>
                  AI-Powered Sports Assessment for Every Athlete
                </Text>
                <Text style={[styles.heroBody, isLg && { maxWidth: 512 }]}>
                  Score movement form, detect injury risks early, and connect with verified coaches across India using just your smartphone.
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md, marginTop: Spacing.lg }}>
                  <TouchableOpacity
                    style={styles.primaryCta}
                    activeOpacity={0.9}
                    onPress={() => navigation.navigate('Signup')}
                  >
                    <Text style={styles.primaryCtaText}>Start Assessment</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.outlineCta}
                    activeOpacity={0.8}
                    onPress={() => setModalTopic('Demo Walkthrough')}
                  >
                    <Icon name="play-circle" size={24} color={Colors.primary} />
                    <Text style={styles.outlineCtaText}>How Demo Works</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={isLg ? { flex: 1 } : { marginTop: Spacing.xl }}>
                <View style={[styles.visionCard, { height: isLg ? 520 : 440 }]}>
                  <Image source={{ uri: HERO_IMG }} style={styles.visionImage} />
                  <SkeletonMock />
                  <View style={styles.visionTopRow}>
                    <View style={styles.glassChip}>
                      <Text style={styles.chipLabelSecondary}>JOINT ANGLES</Text>
                      <Text style={styles.monoData}>KNEE: 142°</Text>
                      <Text style={styles.monoData}>HIP: 168°</Text>
                    </View>
                    <View style={[styles.glassChip, { alignItems: 'flex-end' }]}>
                      <Text style={styles.chipLabelError}>STRESS ALERT</Text>
                      <Text style={styles.monoData}>LEFT ANKLE: HIGH</Text>
                    </View>
                  </View>
                  <View style={styles.liveAnalysisCard}>
                    <SpinSpinner />
                    <View>
                      <Text style={styles.liveLabel}>POSE TRACKING</Text>
                      <Text style={styles.liveValue}>28+ Landmarks Active</Text>
                    </View>
                  </View>
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* Bento Pillars */}
        <View style={[styles.sectionLow, { paddingHorizontal: padH }]} onLayout={track('about')}>
          <View style={[container, { paddingVertical: isMd ? Spacing.xl : Spacing.lg }]}>
            {grid(
              [
                <View key="p1" style={styles.pillarCard}>
                  <Icon name="biotech" size={40} color={Colors.secondary} />
                  <Text style={styles.pillarTitle}>AI Biomechanics</Text>
                  <Text style={styles.pillarBody}>
                    Computer vision pose tracking measures joint angles, posture balance, and landing mechanics from smartphone video.
                  </Text>
                </View>,
                <View key="p2" style={[styles.pillarCard, { backgroundColor: Colors.secondary }]}>
                  <Icon name="health-and-safety" size={40} color="#ffffff" />
                  <Text style={[styles.pillarTitle, { color: '#ffffff' }]}>Injury Risk Detection</Text>
                  <Text style={[styles.pillarBody, { color: 'rgba(255,255,255,0.9)' }]}>
                    Spot bilateral asymmetry and joint fatigue early so athletes can fix mechanics before injuries occur.
                  </Text>
                </View>,
                <View key="p3" style={styles.pillarCard}>
                  <Icon name="hub" size={40} color={Colors.secondary} />
                  <Text style={styles.pillarTitle}>Verified Coaches</Text>
                  <Text style={styles.pillarBody}>
                    Share your assessment reports directly with certified strength, sprint, and recovery specialists.
                  </Text>
                </View>
              ],
              isMd ? 3 : 1,
              Spacing.gutter
            )}
          </View>
        </View>

        {/* Features */}
        <View style={[styles.section, { paddingHorizontal: padH }]} onLayout={track('features')}>
          <View style={[container, { paddingVertical: isMd ? Spacing.xl : Spacing.lg }]}>
            <Text style={[Typography.headlineLg, styles.sectionTitleCenter]}>
              Built for Every Training Ground
            </Text>
            <Text style={[Typography.bodyLg, styles.sectionSubCenter]}>
              Structured biomechanical screening without expensive sports labs.
            </Text>
            {grid(
              FEATURES.map(f => (
                <View key={f.title} style={styles.featureCard}>
                  <Icon name={f.icon} size={24} color={Colors.secondary} />
                  <Text style={styles.featureTitle}>{f.title}</Text>
                  <Text style={styles.featureBody}>{f.text}</Text>
                </View>
              )),
              width >= 1024 ? 4 : width >= 540 ? 2 : 1,
              Spacing.md
            )}
          </View>
        </View>

        {/* How It Works */}
        <View style={[styles.howSection, { paddingHorizontal: padH }]}>
          <View style={[container, { paddingVertical: isMd ? Spacing.xl : Spacing.lg }]}>
            <Text style={[Typography.headlineLg, { color: '#ffffff', textAlign: 'center', marginBottom: Spacing.xl }]}>
              How TalentScope Works
            </Text>
            {grid(
              STEPS.map(s => (
                <View key={s.num} style={styles.stepRow}>
                  <Text style={styles.stepNum}>{s.num}</Text>
                  <Text style={styles.stepTitle}>{s.title}</Text>
                  <Text style={styles.stepBody}>{s.text}</Text>
                </View>
              )),
              isLg ? 3 : isMd ? 2 : 1,
              Spacing.xl
            )}
          </View>
        </View>

        {/* Stats */}
        <View style={[styles.statsSection, { paddingHorizontal: padH }]}>
          <View style={[container, { paddingVertical: isMd ? Spacing.xl : Spacing.lg }]}>
            {grid(
              STATS.map(s => (
                <View key={s.label} style={{ alignItems: 'center' }}>
                  <Text style={styles.statValue}>{s.value}</Text>
                  <Text style={styles.statLabel}>{s.label}</Text>
                </View>
              )),
              isLg ? 4 : 2,
              Spacing.md
            )}
          </View>
        </View>

        {/* Marketplace Preview */}
        <View style={[styles.marketSection, { paddingHorizontal: padH }]}>
          <View style={[container, { paddingVertical: isMd ? Spacing.xl : Spacing.lg }]}>
            <View
              style={
                isMd
                  ? { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: Spacing.xl, gap: Spacing.md }
                  : { flexDirection: 'column', alignItems: 'flex-end', marginBottom: Spacing.xl, gap: Spacing.md }
              }
            >
              <View style={isMd ? undefined : { alignSelf: 'stretch' }}>
                <Text style={[Typography.headlineLg, { color: Colors.onSurface }]}>Coach Marketplace</Text>
                <Text style={[Typography.bodyLg, { color: Colors.onSurfaceVariant }]}>
                  Connect with specialists who review your assessment data and guide your drills.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() =>
                  void navigateProtected(
                    'MainTabs',
                    { screen: 'Explore' },
                    'Please sign in first to view all verified coaches.'
                  )
                }
                style={styles.viewCoachesBtn}
                activeOpacity={0.85}
              >
                <Text style={styles.viewCoachesText}>View All Coaches</Text>
              </TouchableOpacity>
            </View>
            {grid(
              COACHES.map(c => (
                <View key={c.name} style={styles.coachCard}>
                  <View>
                    <Image source={{ uri: c.img }} style={styles.coachImg} />
                    <View style={styles.verifiedPill}>
                      <Text style={styles.verifiedText}>VERIFIED</Text>
                    </View>
                  </View>
                  <View style={{ padding: Spacing.md }}>
                    <Text style={styles.coachName}>{c.name}</Text>
                    <Text style={styles.coachRole}>{c.role}</Text>
                    <View style={styles.divider} />
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={styles.coachPrice}>{c.price}</Text>
                      <TouchableOpacity
                        onPress={() =>
                          void navigateProtected(
                            'CoachProfile',
                            undefined,
                            'Please sign in first to book a coach consultation.'
                          )
                        }
                      >
                        <Text style={styles.bookLink}>Book Consultation</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              )),
              isMd ? 3 : 1,
              Spacing.gutter
            )}
          </View>
        </View>

        {/* Pricing */}
        <View style={[styles.section, { paddingHorizontal: padH }]} onLayout={track('plans')}>
          <View style={[container, { paddingVertical: isMd ? Spacing.xl : Spacing.lg }]}>
            <Text style={[Typography.headlineLg, styles.sectionTitleCenter, { marginBottom: Spacing.xl }]}>
              Choose Your Plan
            </Text>
            {grid(
              [
                <View key="free" style={styles.tierCard}>
                  <Text style={styles.tierLabel}>STARTER</Text>
                  <Text style={styles.tierPrice}>Free</Text>
                  <View style={styles.tierFeatures}>
                    <TierFeature text="5 Assessments / month" included />
                    <TierFeature text="0–100 Form Scoring" included />
                    <TierFeature text="Injury Risk Heatmaps" included={false} />
                  </View>
                  <TouchableOpacity style={styles.tierOutlineBtn} onPress={() => navigation.navigate('Signup')}>
                    <Text style={styles.tierOutlineText}>Get Started</Text>
                  </TouchableOpacity>
                </View>,
                <View key="pro" style={styles.tierProCard}>
                  <View style={styles.popularPill}>
                    <Text style={styles.popularText}>MOST POPULAR</Text>
                  </View>
                  <Text style={styles.tierLabelDark}>PRO ATHLETE</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', marginBottom: Spacing.md }}>
                    <Text style={styles.tierPriceDark}>₹199</Text>
                    <Text style={styles.tierPerMo}>/mo</Text>
                  </View>
                  <View style={styles.tierFeatures}>
                    <TierFeature dark text="Unlimited Assessments" included />
                    <TierFeature dark text="Injury Risk & Heatmaps" included />
                    <TierFeature dark text="Coach Marketplace Access" included />
                  </View>
                  <TouchableOpacity style={styles.proUnlockBtn} onPress={() => navigation.navigate('Signup')}>
                    <Text style={styles.proUnlockText}>Start Pro Plan</Text>
                  </TouchableOpacity>
                </View>,
                <View key="team" style={styles.tierCard}>
                  <Text style={styles.tierLabel}>ACADEMY / TEAM</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', marginBottom: Spacing.md }}>
                    <Text style={styles.tierPrice}>₹999</Text>
                    <Text style={styles.tierPerMoLight}>/mo</Text>
                  </View>
                  <View style={styles.tierFeatures}>
                    <TierFeature text="Up to 25 Athletes" included />
                    <TierFeature text="Coach Oversight Dashboard" included />
                    <TierFeature text="Progress & Risk Reports" included />
                  </View>
                  <TouchableOpacity style={styles.tierOutlineBtn} onPress={() => setModalTopic('Academy Demo')}>
                    <Text style={styles.tierOutlineText}>Request Academy Access</Text>
                  </TouchableOpacity>
                </View>
              ],
              isMd ? 3 : 1,
              Spacing.gutter
            )}
          </View>
        </View>

        {/* Developers */}
        <View style={[styles.sectionLow, { paddingHorizontal: padH }]} onLayout={track('developers')}>
          <View style={[container, { paddingVertical: isMd ? Spacing.xl : Spacing.lg }]}>
            <Text style={[Typography.headlineLg, styles.sectionTitleCenter]}>
              Developers Behind It
            </Text>
            <Text style={[Typography.bodyLg, styles.sectionSubCenter]}>
              Built by 4th Year Engineering Students at The Neotia University.
            </Text>
            {grid(
              DEVS.map(d => (
                <View key={d.name} style={styles.devCard}>
                  <View style={styles.devImgWrap}>
                    <Image source={d.img} style={{ width: d.width, height: d.height }} resizeMode="cover" />
                  </View>
                  <Text style={styles.devName}>{d.name}</Text>
                  <Text style={styles.devRole}>{d.role}</Text>
                  <Text style={styles.devField}>{d.field}</Text>
                </View>
              )),
              isMd ? (isLg ? 4 : 2) : 1,
              Spacing.md
            )}
          </View>
        </View>

        {/* FAQ */}
        <View style={[styles.section, { paddingHorizontal: padH }]}>
          <View style={[container, { paddingVertical: Spacing.xl, maxWidth: 768 }]}>
            <Text style={[Typography.headlineLg, styles.sectionTitleCenter, { marginBottom: Spacing.xl }]}>
              Common Questions
            </Text>
            {FAQS.map((f, i) => (
              <View key={f.q} style={styles.faqItem}>
                <TouchableOpacity
                  style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
                  onPress={() => setOpenFaq(openFaq === i ? null : i)}
                >
                  <Text style={styles.faqQuestion}>{f.q}</Text>
                  <Icon
                    name="expand-more"
                    size={24}
                    color={Colors.onSurface}
                    style={{ transform: [{ rotate: openFaq === i ? '180deg' : '0deg' }] }}
                  />
                </TouchableOpacity>
                {openFaq === i && <Text style={styles.faqAnswer}>{f.a}</Text>}
              </View>
            ))}
          </View>
        </View>

        {/* Final CTA */}
        <View style={[styles.ctaSection, { paddingHorizontal: padH }]}>
          <View style={[container, { paddingVertical: isMd ? Spacing.xl : Spacing.lg }]}>
            <View style={styles.ctaPanel}>
              <Text style={[isMd ? Typography.displayHero : Typography.headlineLg, { color: Colors.onSurface, textAlign: 'center', marginBottom: Spacing.md }]}>
                Bring Lab-Grade Insights to Any Field
              </Text>
              <Text style={[Typography.bodyLg, { color: Colors.onSurfaceVariant, textAlign: 'center', maxWidth: 672, alignSelf: 'center' }]}>
                Built for athletes, coaches, and sports academies across India — evaluate mechanics, prevent injuries, and track progress even offline.
              </Text>
              <View
                style={
                  isMd
                    ? { flexDirection: 'row', gap: Spacing.md, justifyContent: 'center', alignItems: 'center', marginTop: Spacing.lg }
                    : { flexDirection: 'column', gap: Spacing.md, marginTop: Spacing.lg }
                }
              >
                <TouchableOpacity
                  style={[styles.ctaPrimaryBtn, !isMd && { width: '100%' }]}
                  onPress={() => navigation.navigate('Signup')}
                >
                  <Text style={styles.ctaBtnText}>Get Started Free</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.enterpriseBtn, !isMd && { width: '100%' }]}
                  onPress={() => setModalTopic('Academy Demo')}
                >
                  <Text style={styles.enterpriseText}>Book Academy Demo</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>

        {/* Footer */}
        <AppFooter onBrandPress={() => scrollRef.current?.scrollTo({ y: 0, animated: true })} />
      </ScrollView>

      <InfoModal topic={modalTopic} onClose={() => setModalTopic(null)} />

      {!isLg && (
        <View style={styles.bottomNav}>
          <BottomNavItem icon="home" label="Home" active onPress={() => scrollRef.current?.scrollTo({ y: 0, animated: true })} />
          <BottomNavItem icon="bolt" label="Features" onPress={() => goTo('features')} />
          <BottomNavItem icon="payments" label="Plans" onPress={() => goTo('plans')} />
          <BottomNavItem icon="code" label="Developers" onPress={() => goTo('developers')} />
          <BottomNavItem icon="person" label="Log In" onPress={() => navigation.navigate('Login')} />
        </View>
      )}
    </View>
  );
}

function SpinSpinner() {
  const rot = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(rot, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [rot]);
  return (
    <Animated.View
      style={[styles.spinner, { transform: [{ rotate: rot.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]}
    />
  );
}

function TierFeature({ text, included, dark }: { text: string; included: boolean; dark?: boolean }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: Spacing.xs }, !included && { opacity: 0.5 }]}>
      <Icon
        name={included ? 'check' : 'close'}
        size={18}
        color={!included ? Colors.outline : dark ? Colors.secondaryContainer : Colors.secondary}
      />
      <Text style={[Typography.bodyMd, dark ? { color: '#ffffff' } : {}]}>{text}</Text>
    </View>
  );
}

function SkeletonMock() {
  return (
    <View style={styles.skeletonArea} pointerEvents="none">
      <View style={[styles.skDot, { top: '25%', left: '50%' }]} />
      <View style={[styles.skDot, { top: '33%', left: '33%' }]} />
      <View style={[styles.skDot, { top: '33%', left: '66%' }]} />
      <View style={[styles.skLine, { width: 96, top: '27%', left: '48%', transform: [{ rotate: '45deg' }] }]} />
      <View style={[styles.skLine, { width: 96, top: '27%', left: '48%', transform: [{ rotate: '135deg' }] }]} />
    </View>
  );
}

function BottomNavItem({
  icon,
  label,
  active,
  onPress
}: {
  icon: keyof typeof Icon.glyphMap;
  label: string;
  active?: boolean;
  onPress?: () => void;
}) {
  return (
    <TouchableOpacity style={styles.bottomNavItem} onPress={onPress} disabled={!onPress}>
      <Icon name={icon} size={24} color={active ? Colors.secondary : Colors.onSurfaceVariant} />
      <Text style={[styles.bottomNavLabel, active && { color: Colors.secondary }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.surface },
  header: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(247,249,251,0.92)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(198,198,205,0.15)',
    zIndex: 50
  },
  headerNav: { flexDirection: 'row', gap: Spacing.md },
  headerNavLink: { ...Typography.bodyMd, color: Colors.onSurfaceVariant },
  brand: {
    ...Typography.headlineMd,
    letterSpacing: -1.2,
    color: Colors.primary
  },
  loginBtn: {
    backgroundColor: Colors.primary,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: 8
  },
  loginBtnText: { ...Typography.labelCaps, color: Colors.onPrimary },
  hero: {
    backgroundColor: Colors.surface,
    overflow: 'hidden'
  },
  heroLg: { minHeight: 620, justifyContent: 'center' },
  glowTr: {
    position: 'absolute',
    top: -120,
    right: -120,
    width: 420,
    height: 420,
    borderRadius: 210,
    backgroundColor: 'rgba(87,223,254,0.08)'
  },
  glowTrInner: {
    position: 'absolute',
    top: -40,
    right: -40,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(87,223,254,0.12)'
  },
  glowBl: {
    position: 'absolute',
    bottom: -140,
    left: -140,
    width: 440,
    height: 440,
    borderRadius: 220,
    backgroundColor: 'rgba(0,104,122,0.04)'
  },
  glowBlInner: {
    position: 'absolute',
    bottom: -60,
    left: -60,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(0,104,122,0.05)'
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: Colors.secondaryContainer,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: 999
  },
  badgeText: { ...Typography.labelCaps, color: Colors.onSecondaryContainer },
  heroTitle: {
    ...Typography.displayHero,
    color: Colors.onSurface,
    maxWidth: 576
  },
  heroBody: {
    ...Typography.bodyLg,
    color: Colors.onSurfaceVariant,
    marginTop: Spacing.md
  },
  primaryCta: {
    backgroundColor: Colors.primary,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryCtaText: { fontFamily: 'Inter_600SemiBold', fontSize: 16, lineHeight: 24, fontWeight: '600', color: Colors.onPrimary, textAlign: 'center' },
  outlineCta: {
    borderWidth: 2,
    borderColor: Colors.primary,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm
  },
  outlineCtaText: { fontFamily: 'Inter_600SemiBold', fontSize: 16, lineHeight: 24, fontWeight: '600', color: Colors.primary },
  visionCard: {
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#dfe3ea',
    borderWidth: 1,
    borderColor: Glass.borderColor,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 12
  },
  visionImage: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.3
  },
  visionTopRow: {
    position: 'absolute',
    top: Spacing.md,
    left: Spacing.md,
    right: Spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between'
  },
  glassChip: {
    backgroundColor: Glass.backgroundColor,
    borderRadius: 12,
    padding: Spacing.sm
  },
  chipLabelSecondary: {
    ...Typography.labelCaps,
    color: Colors.secondary
  },
  chipLabelError: {
    ...Typography.labelCaps,
    color: Colors.error
  },
  monoData: { ...Typography.monoData, color: Colors.onSurface },
  skeletonArea: { ...StyleSheet.absoluteFillObject, top: 150, bottom: 160 },
  skDot: {
    position: 'absolute',
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#ffffff',
    shadowColor: 'rgba(87,223,254,0.8)',
    shadowOpacity: 1,
    shadowRadius: 8
  },
  skLine: {
    position: 'absolute',
    height: 2,
    backgroundColor: 'rgba(87,223,254,0.5)'
  },
  liveAnalysisCard: {
    position: 'absolute',
    bottom: Spacing.md,
    left: Spacing.md,
    right: Spacing.md,
    backgroundColor: Glass.backgroundColor,
    borderRadius: 16,
    padding: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md
  },
  spinner: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 4,
    borderColor: Colors.secondary,
    borderTopColor: 'transparent'
  },
  liveLabel: { ...Typography.labelCaps },
  liveValue: { fontFamily: 'Inter_600SemiBold', fontSize: 16, lineHeight: 24, fontWeight: '600', color: Colors.onSurface },
  sectionLow: {
    backgroundColor: Colors.surfaceContainerLow
  },
  section: {
    backgroundColor: Colors.surface
  },
  sectionTitleCenter: { textAlign: 'center', marginBottom: Spacing.base, color: Colors.onSurface },
  sectionSubCenter: { textAlign: 'center', color: Colors.onSurfaceVariant, marginBottom: Spacing.lg },
  pillarCard: {
    backgroundColor: Glass.backgroundColor,
    borderWidth: 1,
    borderColor: Glass.borderColor,
    borderRadius: 24,
    padding: Spacing.lg,
    gap: Spacing.sm
  },
  pillarTitle: { ...Typography.headlineMd, color: Colors.onSurface },
  pillarBody: { ...Typography.bodyMd, color: Colors.onSurfaceVariant },
  featureCard: {
    borderWidth: 1,
    borderColor: 'rgba(198,198,205,0.35)',
    borderRadius: 16,
    padding: Spacing.md
  },
  featureTitle: {
    fontFamily: 'Geist_700Bold',
    fontSize: 18,
    lineHeight: 29,
    fontWeight: '700',
    color: Colors.onSurface,
    marginBottom: Spacing.xs
  },
  featureBody: { ...Typography.bodyMd, color: Colors.onSurfaceVariant },
  howSection: {
    backgroundColor: Colors.primary
  },
  stepRow: {
    borderLeftWidth: 1,
    borderLeftColor: 'rgba(124,131,155,0.3)',
    paddingLeft: Spacing.md,
    paddingBottom: Spacing.base
  },
  stepNum: {
    ...Typography.displayHero,
    color: 'rgba(255,255,255,0.1)',
    position: 'absolute',
    left: -16,
    top: -24
  },
  stepTitle: { ...Typography.headlineMd, color: '#ffffff', marginBottom: Spacing.xs },
  stepBody: { ...Typography.bodyMd, color: Colors.onPrimaryContainer, zIndex: 1 },
  statsSection: {
    backgroundColor: Colors.surface
  },
  statValue: { ...Typography.displayHero, color: Colors.secondary, textAlign: 'center' },
  statLabel: { ...Typography.labelCaps, textAlign: 'center', marginTop: Spacing.xs, color: Colors.onSurface },
  marketSection: {
    backgroundColor: Colors.surfaceContainerHighest
  },
  viewCoachesBtn: {
    backgroundColor: Colors.secondary,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: 8
  },
  viewCoachesText: { ...Typography.labelCaps, color: Colors.onSecondary },
  coachCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3
  },
  coachImg: { width: '100%', height: 256 },
  verifiedPill: {
    position: 'absolute',
    top: 16,
    right: 16,
    backgroundColor: Glass.backgroundColor,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: 999
  },
  verifiedText: { ...Typography.labelCaps, fontSize: 10, lineHeight: 15, letterSpacing: 1.2, color: Colors.secondary },
  coachName: { fontFamily: 'Geist_700Bold', fontSize: 18, lineHeight: 29, fontWeight: '700', color: Colors.onSurface },
  coachRole: { ...Typography.bodyMd, color: Colors.onSurfaceVariant },
  divider: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(198,198,205,0.2)',
    marginVertical: Spacing.sm
  },
  coachPrice: { fontFamily: 'Inter_700Bold', fontSize: 16, lineHeight: 24, fontWeight: '700', color: Colors.secondary },
  bookLink: {
    ...Typography.labelCaps,
    color: Colors.primary,
    borderBottomWidth: 2,
    borderBottomColor: Colors.primary,
    paddingBottom: 2
  },
  tierCard: {
    borderWidth: 1,
    borderColor: 'rgba(198,198,205,0.4)',
    borderRadius: 24,
    padding: Spacing.lg
  },
  tierLabel: { ...Typography.labelCaps, color: Colors.onSurfaceVariant, marginBottom: Spacing.xs },
  tierLabelDark: { ...Typography.labelCaps, color: 'rgba(255,255,255,0.7)', marginBottom: Spacing.xs },
  tierPrice: { ...Typography.headlineLg, color: Colors.onSurface, marginBottom: Spacing.md },
  tierPriceDark: { ...Typography.headlineLg, color: '#ffffff' },
  tierPerMo: { ...Typography.bodyMd, color: 'rgba(255,255,255,0.7)', marginLeft: 4 },
  tierPerMoLight: { ...Typography.bodyMd, color: Colors.onSurfaceVariant, marginLeft: 4 },
  tierProCard: {
    backgroundColor: Colors.primary,
    borderRadius: 24,
    padding: Spacing.lg,
    borderWidth: 2,
    borderColor: Colors.secondary,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 10
  },
  popularPill: {
    position: 'absolute',
    top: 16,
    right: 16,
    backgroundColor: Colors.secondaryContainer,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: 999
  },
  popularText: { ...Typography.labelCaps, fontSize: 10, lineHeight: 15, letterSpacing: 1.2, color: Colors.onSecondaryContainer },
  tierFeatures: { gap: Spacing.sm, marginBottom: Spacing.xl, flexGrow: 1 },
  tierOutlineBtn: {
    borderWidth: 2,
    borderColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: Spacing.sm,
    alignItems: 'center'
  },
  tierOutlineText: { fontFamily: 'Inter_600SemiBold', fontSize: 16, lineHeight: 24, fontWeight: '600', color: Colors.primary },
  proUnlockBtn: {
    backgroundColor: Colors.secondary,
    borderRadius: 12,
    paddingVertical: Spacing.sm,
    alignItems: 'center'
  },
  proUnlockText: { fontFamily: 'Inter_600SemiBold', fontSize: 16, lineHeight: 24, fontWeight: '600', color: Colors.onSecondary },
  devCard: {
    width: '100%',
    backgroundColor: Glass.backgroundColor,
    borderWidth: 1,
    borderColor: Glass.borderColor,
    borderRadius: 24,
    padding: Spacing.md,
    alignItems: 'center'
  },
  devImgWrap: {
    width: 128,
    height: 128,
    borderRadius: 64,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginBottom: Spacing.md,
    borderWidth: 4,
    borderColor: 'rgba(87,223,254,0.3)'
  },
  devImg: { width: '100%', height: '100%' },
  devName: { fontFamily: 'Geist_700Bold', fontSize: 18, lineHeight: 29, fontWeight: '700', color: Colors.onSurface, textAlign: 'center' },
  devRole: { fontFamily: 'Inter_500Medium', fontSize: 16, lineHeight: 24, fontWeight: '500', color: Colors.secondary, textAlign: 'center' },
  devField: { ...Typography.bodyMd, color: Colors.onSurfaceVariant, textAlign: 'center', marginTop: Spacing.xs },
  faqItem: {
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(198,198,205,0.35)',
    paddingBottom: Spacing.md,
    marginBottom: Spacing.md
  },
  faqQuestion: { fontFamily: 'Geist_600SemiBold', fontSize: 18, lineHeight: 28, fontWeight: '600', color: Colors.onSurface, flex: 1, paddingRight: 8 },
  faqAnswer: { ...Typography.bodyMd, color: Colors.onSurfaceVariant, marginTop: Spacing.sm },
  ctaSection: {
    backgroundColor: Colors.surfaceContainerLowest
  },
  ctaPanel: {
    backgroundColor: Glass.backgroundColor,
    borderWidth: 1,
    borderColor: Glass.borderColor,
    borderRadius: 24,
    padding: Spacing.lg
  },
  ctaPrimaryBtn: {
    backgroundColor: Colors.primary,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center'
  },
  ctaBtnText: { fontFamily: 'Inter_600SemiBold', fontSize: 16, lineHeight: 24, fontWeight: '600', color: Colors.onPrimary },
  enterpriseBtn: {
    borderWidth: 1,
    borderColor: Colors.outline,
    borderRadius: 16,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center'
  },
  enterpriseText: { fontFamily: 'Inter_600SemiBold', fontSize: 16, lineHeight: 24, fontWeight: '600', color: Colors.onSurface },
  footer: {
    alignItems: 'center',
    paddingVertical: Spacing.xl,
    borderTopWidth: 1,
    borderTopColor: 'rgba(198,198,205,0.2)',
    backgroundColor: Colors.surfaceContainerLowest,
    gap: Spacing.md
  },
  footerBrandCol: { alignItems: 'center', gap: Spacing.xs },
  footerBrand: { ...Typography.headlineMd, color: Colors.primary },
  footerCopy: { ...Typography.bodyMd, color: Colors.onSurfaceVariant, textAlign: 'center' },
  footerLink: { ...Typography.bodyMd, color: Colors.onSurfaceVariant },
  bottomNav: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    backgroundColor: 'rgba(247,249,251,0.94)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(198,198,205,0.35)',
    paddingVertical: Spacing.base,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12
  },
  bottomNavItem: { alignItems: 'center', justifyContent: 'center' },
  bottomNavLabel: { ...Typography.labelCaps, marginTop: 2, color: Colors.onSurfaceVariant }
});
