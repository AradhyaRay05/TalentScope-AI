import React from 'react';
import { Modal, View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import { Colors, Typography, Spacing } from '../theme/colors';

export type InfoModalTopic =
  | 'Privacy Policy'
  | 'Terms of Service'
  | 'AI Ethics'
  | 'Contact Support'
  | 'Demo Walkthrough'
  | 'Academy Demo'
  | 'Membership Plan'
  | 'Security & Data'
  | 'Account Action';

interface TopicContent {
  badge: string;
  title: string;
  summary: string;
  points: { heading: string; body: string }[];
}

const TOPIC_CONTENT: Record<InfoModalTopic, TopicContent> = {
  'Privacy Policy': {
    badge: 'PRIVACY & DATA PROTECTION',
    title: 'Privacy Policy',
    summary:
      'TalentScope AI collects only the athlete profile attributes, assessment scores, and movement metrics needed to deliver coaching and injury-risk feedback.',
    points: [
      {
        heading: 'Biometric & Video Control',
        body: 'Offline recordings stay on your device until connectivity is restored and are removed from local queue storage once analysis sync completes.'
      },
      {
        heading: 'Authentication & Encryption',
        body: 'Passwords are hashed with bcrypt, API sessions are protected by signed JWT tokens, and athlete records are never sold to third-party advertisers.'
      },
      {
        heading: 'Coach Access Scope',
        body: 'Coaches can only inspect assessment history and injury-risk breakdowns for athletes explicitly assigned to them.'
      }
    ]
  },
  'Terms of Service': {
    badge: 'PLATFORM GUIDELINES',
    title: 'Terms of Service',
    summary:
      'By creating an account on TalentScope AI, athletes, coaches, and academies agree to responsible use of automated movement screening tools.',
    points: [
      {
        heading: 'Training Guidance Only',
        body: 'Form scores, joint-angle alerts, and corrective drill suggestions are biomechanical coaching aids and do not replace clinical diagnosis by a physician.'
      },
      {
        heading: 'Fair Play & Recording Integrity',
        body: 'Assessments should be recorded in clear lighting with full-body visibility. Tampering with videos or submitting another athlete’s footage is prohibited.'
      },
      {
        heading: 'Coach Consultations',
        body: 'Consultation fees are displayed in INR (₹) upfront. Slot confirmation and training schedules are coordinated directly with your selected coach.'
      }
    ]
  },
  'AI Ethics': {
    badge: 'RESPONSIBLE SPORTS AI',
    title: 'AI Ethics & Fairness',
    summary:
      'TalentScope AI is engineered for grassroots and competitive athletes across India so access to biomechanical feedback does not depend on expensive labs.',
    points: [
      {
        heading: 'Explainable Scoring',
        body: 'Every score breaks down into component metrics (movement quality, joint alignment, landing mechanics, stability) alongside clear warning reasons.'
      },
      {
        heading: 'Demographic Fairness',
        body: 'Models are designed to avoid bias across age groups, body builds, genders, and entry-level smartphone cameras.'
      },
      {
        heading: 'Honest Confidence Limits',
        body: 'When lighting, framing, or FPS drops below threshold, the system flags low-confidence captures instead of guessing outcomes.'
      }
    ]
  },
  'Contact Support': {
    badge: 'HELP & TEAM SUPPORT',
    title: 'Contact Support',
    summary:
      'Need help setting up an assessment, syncing offline sessions, or onboarding your sports academy? Reach out to the TalentScope AI team.',
    points: [
      {
        heading: 'Support Desk',
        body: 'Email: support@talentscope.in  •  Hours: Mon–Sat, 9:30 AM – 6:30 PM IST'
      },
      {
        heading: 'Project & Academic Team',
        body: 'Developed by 4th Year Engineering Students at The Neotia University (West Bengal, India).'
      },
      {
        heading: 'Quick Troubleshooting',
        body: 'If an offline session stays in Pending Sync, keep the app open on stable Wi-Fi or 4G and tap Retry Sync on the Assess screen.'
      }
    ]
  },
  'Demo Walkthrough': {
    badge: 'HOW IT WORKS',
    title: '30-Second Assessment Flow',
    summary: 'Complete a biomechanical assessment from any smartphone in four quick steps:',
    points: [
      {
        heading: '1. Pick Sport & Test',
        body: 'Sign in and open Assess. Choose your sport and drill (e.g., Unilateral Squat, Sprint Acceleration, Countermovement Jump).'
      },
      {
        heading: '2. Frame Full Body (~3 m)',
        body: 'Check the lighting and distance status indicators, place your phone steadily, and tap Start Recording.'
      },
      {
        heading: '3. Offline-Safe Sync',
        body: 'No network on the field? Recordings save locally with an idempotency key and sync automatically once you are back online.'
      }
    ]
  },
  'Academy Demo': {
    badge: 'ACADEMIES & INSTITUTIONS',
    title: 'Team & Academy Onboarding',
    summary:
      'TalentScope AI supports multi-athlete monitoring for sports academies, schools, and state coaching centers across India.',
    points: [
      {
        heading: 'Centralized Coach Dashboard',
        body: 'Track athlete readiness, spot high-risk asymmetries early, and monitor improvement curves across training blocks.'
      },
      {
        heading: 'Request Setup',
        body: 'Write to academies@talentscope.in with your academy name, athlete count, and primary sports.'
      }
    ]
  },
  'Membership Plan': {
    badge: 'PLANS & BILLING (INR)',
    title: 'Membership & Consultation Info',
    summary: 'All plans and coaching consultations are priced transparently for Indian athletes and academies.',
    points: [
      {
        heading: 'Starter (Free)',
        body: 'Up to 5 AI assessments per month, core form quality breakdown, and offline recording queue.'
      },
      {
        heading: 'Pro Athlete (₹199/mo)',
        body: 'Unlimited assessments, full injury-risk heatmaps, longitudinal progress trends, and coach booking access.'
      },
      {
        heading: 'Academy / Team (₹999/mo)',
        body: 'Up to 25 athletes, multi-athlete coach dashboard, and comparative progress tracking.'
      }
    ]
  },
  'Security & Data': {
    badge: 'PRIVACY CONTROLS',
    title: 'Data Sharing & Security',
    summary: 'You control who sees your movement telemetry and session records.',
    points: [
      {
        heading: 'Coach Sharing',
        body: 'Assessment reports are private by default unless you book or authorize a verified coach.'
      },
      {
        heading: 'Session Protection',
        body: 'All API requests require an authenticated JWT token, and passwords are never stored in plain text.'
      }
    ]
  },
  'Account Action': {
    badge: 'ACCOUNT MANAGEMENT',
    title: 'Account Deactivation & Deletion',
    summary:
      'Self-service deactivation and permanent deletion requests are verified manually during the pilot phase to prevent accidental loss of athlete history.',
    points: [
      {
        heading: 'How to Request',
        body: 'Contact support@talentscope.in from your registered phone/email to pause or permanently remove your account.'
      }
    ]
  }
};

export default function InfoModal({
  topic,
  onClose,
  customTitle,
  customBody
}: {
  topic: InfoModalTopic | null;
  onClose: () => void;
  customTitle?: string;
  customBody?: string;
}) {
  if (!topic) return null;
  const content = TOPIC_CONTENT[topic];

  return (
    <Modal visible={!!topic} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.badge}>{content.badge}</Text>
              <Text style={styles.title}>{customTitle || content.title}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Icon name="close" size={22} color={Colors.onSurfaceVariant} />
            </TouchableOpacity>
          </View>

          <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
            <Text style={styles.summary}>{customBody || content.summary}</Text>
            <View style={{ gap: Spacing.md, marginTop: Spacing.md }}>
              {content.points.map(p => (
                <View key={p.heading} style={styles.pointBox}>
                  <Text style={styles.pointHeading}>{p.heading}</Text>
                  <Text style={styles.pointBody}>{p.body}</Text>
                </View>
              ))}
            </View>
          </ScrollView>

          <TouchableOpacity style={styles.doneBtn} activeOpacity={0.85} onPress={onClose}>
            <Text style={styles.doneBtnText}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(19, 27, 46, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.marginMobile
  },
  card: {
    width: '100%',
    maxWidth: 540,
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(198,198,205,0.35)',
    padding: Spacing.md,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.2,
    shadowRadius: 24,
    elevation: 12
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginBottom: Spacing.sm
  },
  badge: {
    ...Typography.labelCaps,
    fontSize: 10,
    color: Colors.secondary,
    marginBottom: 4
  },
  title: {
    ...Typography.headlineMd,
    color: Colors.primary
  },
  closeBtn: {
    padding: 4,
    borderRadius: 8,
    backgroundColor: Colors.surfaceContainerLow
  },
  summary: {
    ...Typography.bodyMd,
    color: Colors.onSurfaceVariant,
    lineHeight: 23
  },
  pointBox: {
    backgroundColor: Colors.surfaceContainerLow,
    borderRadius: 12,
    padding: Spacing.sm + 2,
    borderWidth: 1,
    borderColor: 'rgba(198,198,205,0.25)'
  },
  pointHeading: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 14,
    fontWeight: '600',
    color: Colors.onSurface,
    marginBottom: 4
  },
  pointBody: {
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    lineHeight: 20,
    color: Colors.onSurfaceVariant
  },
  doneBtn: {
    marginTop: Spacing.md,
    backgroundColor: Colors.primary,
    borderRadius: 10,
    paddingVertical: Spacing.sm,
    alignItems: 'center'
  },
  doneBtnText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 15,
    fontWeight: '600',
    color: Colors.onPrimary
  }
});
