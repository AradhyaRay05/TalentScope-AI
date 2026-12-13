import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  useWindowDimensions
} from 'react-native';
import { Colors, Typography, Spacing } from '../theme/colors';
import { useHeaderPaddingTop } from '../theme/useResponsive';
import BrandLogo from './BrandLogo';

export const PUBLIC_NAV_LINKS = [
  { label: 'About', key: 'about' },
  { label: 'Features', key: 'features' },
  { label: 'Plans', key: 'plans' },
  { label: 'Developers', key: 'developers' }
] as const;

export type PublicSectionKey = (typeof PUBLIC_NAV_LINKS)[number]['key'];

interface PublicNavbarProps {
  navigation: any;
  activeScreen: 'Landing' | 'Login' | 'Signup';
  onBrandPress?: () => void;
  onSelectSection?: (key: PublicSectionKey) => void;
  authParams?: Record<string, any>;
}

export default function PublicNavbar({
  navigation,
  activeScreen,
  onBrandPress,
  onSelectSection,
  authParams
}: PublicNavbarProps) {
  const { width } = useWindowDimensions();
  const isMd = width >= 768;
  const headerTop = useHeaderPaddingTop();
  const padH = isMd ? Spacing.marginDesktop : Spacing.marginMobile;

  const handleSectionPress = (key: PublicSectionKey) => {
    if (onSelectSection) {
      onSelectSection(key);
      return;
    }
    navigation.navigate('Landing', { scrollTo: key, ts: Date.now() });
  };

  return (
    <View
      style={[
        styles.header,
        {
          paddingHorizontal: padH,
          paddingTop: headerTop,
          minHeight: 64 + headerTop
        }
      ]}
    >
      <BrandLogo
        navigation={navigation}
        forceLanding
        onPress={onBrandPress}
        style={styles.brand}
      />

      {isMd && (
        <View style={styles.headerNav}>
          {PUBLIC_NAV_LINKS.map(l => (
            <TouchableOpacity key={l.key} onPress={() => handleSectionPress(l.key)}>
              <Text style={styles.headerNavLink}>{l.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {activeScreen === 'Landing' ? (
        <TouchableOpacity
          style={styles.primaryBtn}
          activeOpacity={0.85}
          onPress={() => navigation.navigate('Login')}
        >
          <Text style={styles.primaryBtnText}>Sign Up / Login</Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.authActions}>
          <TouchableOpacity
            style={activeScreen === 'Login' ? styles.activeTabLink : styles.secondaryLink}
            activeOpacity={0.8}
            disabled={activeScreen === 'Login'}
            onPress={() => navigation.navigate('Login', authParams)}
          >
            <Text
              style={
                activeScreen === 'Login'
                  ? styles.activeTabText
                  : styles.secondaryLinkText
              }
            >
              Log In
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.primaryBtn,
              activeScreen === 'Signup' && styles.activePrimaryBtn
            ]}
            activeOpacity={0.85}
            disabled={activeScreen === 'Signup'}
            onPress={() => navigation.navigate('Signup', authParams)}
          >
            <Text style={styles.primaryBtnText}>Sign Up</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(247,249,251,0.94)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(198,198,205,0.2)',
    zIndex: 50
  },
  headerNav: {
    flexDirection: 'row',
    gap: Spacing.md
  },
  headerNavLink: {
    ...Typography.bodyMd,
    color: Colors.onSurfaceVariant
  },
  brand: {
    ...Typography.headlineMd,
    letterSpacing: -1.2,
    color: Colors.primary
  },
  authActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm
  },
  secondaryLink: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs
  },
  secondaryLinkText: {
    ...Typography.labelCaps,
    color: Colors.onSurfaceVariant
  },
  activeTabLink: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderBottomWidth: 2,
    borderBottomColor: Colors.secondary
  },
  activeTabText: {
    ...Typography.labelCaps,
    color: Colors.primary
  },
  primaryBtn: {
    backgroundColor: Colors.primary,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: 8
  },
  activePrimaryBtn: {
    backgroundColor: Colors.secondary
  },
  primaryBtnText: {
    ...Typography.labelCaps,
    color: Colors.onPrimary
  }
});
