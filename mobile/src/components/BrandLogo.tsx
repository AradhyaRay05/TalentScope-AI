import React from 'react';
import { TouchableOpacity, Text, StyleProp, TextStyle, ViewStyle } from 'react-native';
import { getAuthToken } from '../services/api';
import { loadSessionUser } from '../services/session';

/**
 * Navigates to the appropriate home screen:
 * - 'Landing' when unauthenticated or on auth screens (forceLanding = true)
 * - 'CoachDashboard' when signed in as a coach
 * - 'MainTabs' -> 'Home' when signed in as an athlete
 */
export async function navigateToHome(navigation: any, options?: { forceLanding?: boolean }) {
  if (!navigation) return;
  if (options?.forceLanding || !getAuthToken()) {
    navigation.navigate('Landing');
    return;
  }
  const user = await loadSessionUser();
  if (user?.role === 'coach') {
    navigation.navigate('CoachDashboard');
    return;
  }
  navigation.navigate('MainTabs', { screen: 'Home' });
}

interface BrandLogoProps {
  navigation?: any;
  onPress?: () => void;
  style?: StyleProp<TextStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  forceLanding?: boolean;
  label?: string;
}

export default function BrandLogo({
  navigation,
  onPress,
  style,
  containerStyle,
  forceLanding = false,
  label = 'TalentScope AI'
}: BrandLogoProps) {
  const handlePress = () => {
    if (onPress) {
      onPress();
      return;
    }
    void navigateToHome(navigation, { forceLanding });
  };

  return (
    <TouchableOpacity
      onPress={handlePress}
      activeOpacity={0.75}
      style={containerStyle}
      accessibilityRole="button"
      accessibilityLabel={`${label} home`}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
    >
      <Text style={style}>{label}</Text>
    </TouchableOpacity>
  );
}
