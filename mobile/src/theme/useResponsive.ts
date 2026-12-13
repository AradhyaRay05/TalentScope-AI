import { Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export function useResponsive() {
  const { width, height } = useWindowDimensions();
  return {
    width,
    height,
    isSm: width >= 640,
    isMd: width >= 768,
    isLg: width >= 1024,
    isXL: width >= 1280
  };
}

export function useHeaderPaddingTop() {
  const insets = useSafeAreaInsets();
  if (Platform.OS === 'web') return 14;
  return Math.max(insets.top + 8, 16);
}

export const CONTAINER_MAX = 1280;
