/**
 * Supported athlete preferred sports aligned 1:1 with TalentScope's
 * 4 active AI biomechanics models.
 */
export const ACTIVE_SPORTS = [
  'Push-Up Track',
  '100m Sprint',
  '800m Running',
  'Shotput'
] as const;

export type ActiveSport = (typeof ACTIVE_SPORTS)[number];

export const isActiveSport = (sport: unknown): sport is ActiveSport =>
  typeof sport === 'string' &&
  (ACTIVE_SPORTS as readonly string[]).includes(sport.trim());

export const hasConfiguredActiveSport = (
  preferredSports?: unknown,
  primarySport?: unknown
): boolean => {
  const list = Array.isArray(preferredSports) ? preferredSports : [];
  return list.some(isActiveSport) || isActiveSport(primarySport);
};

export const SPORT_TO_TEST_TYPE: Record<ActiveSport, string> = {
  'Push-Up Track': 'pushup_track',
  '100m Sprint': 'sprint_100m',
  '800m Running': 'running_800m',
  Shotput: 'shotput'
};
