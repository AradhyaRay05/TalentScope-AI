import React, { useState } from 'react';
import { View, Text, TouchableOpacity, useWindowDimensions, StyleSheet } from 'react-native';
import { Colors, Typography, Spacing } from '../theme/colors';
import { CONTAINER_MAX } from '../theme/useResponsive';
import BrandLogo from './BrandLogo';
import InfoModal, { InfoModalTopic } from './InfoModal';

const FOOTER_LINKS: InfoModalTopic[] = [
  'Privacy Policy',
  'Terms of Service',
  'AI Ethics',
  'Contact Support'
];

export default function AppFooter({
  navigation,
  onBrandPress
}: {
  navigation?: any;
  onBrandPress?: () => void;
}) {
  const { width } = useWindowDimensions();
  const isMd = width >= 768;
  const padH = isMd ? Spacing.marginDesktop : Spacing.marginMobile;
  const [activeTopic, setActiveTopic] = useState<InfoModalTopic | null>(null);

  return (
    <>
      <View style={[styles.footerWrap, { paddingHorizontal: padH }]}>
        <View style={[styles.footerInner, isMd && styles.footerInnerMd]}>
          <View style={[styles.brandCol, isMd && { alignItems: 'flex-start' }]}>
            <BrandLogo
              navigation={navigation}
              onPress={onBrandPress}
              style={styles.footerBrand}
              containerStyle={isMd ? { alignSelf: 'flex-start' } : undefined}
            />
            <Text style={[styles.footerCopy, isMd && { textAlign: 'left' }]}>
              © 2026 TalentScope AI • Built for Indian Athletes & Coaches.
            </Text>
          </View>
          <View style={styles.linksRow}>
            {FOOTER_LINKS.map(link => (
              <TouchableOpacity
                key={link}
                onPress={() => setActiveTopic(link)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={link}
                hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
              >
                <Text style={styles.footerLink}>{link}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>

      <InfoModal topic={activeTopic} onClose={() => setActiveTopic(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  footerWrap: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(198,198,205,0.2)',
    backgroundColor: Colors.surfaceContainerLowest,
    paddingVertical: Spacing.lg
  },
  footerInner: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: CONTAINER_MAX,
    alignItems: 'center',
    gap: Spacing.md
  },
  footerInnerMd: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  brandCol: {
    alignItems: 'center',
    gap: Spacing.xs
  },
  footerBrand: {
    ...Typography.headlineMd,
    letterSpacing: -0.8,
    color: Colors.primary
  },
  footerCopy: {
    ...Typography.bodyMd,
    fontSize: 14,
    color: Colors.onSurfaceVariant,
    textAlign: 'center'
  },
  linksRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.md
  },
  footerLink: {
    ...Typography.bodyMd,
    fontSize: 14,
    color: Colors.secondary,
    fontFamily: 'Inter_500Medium',
    fontWeight: '500'
  }
});
