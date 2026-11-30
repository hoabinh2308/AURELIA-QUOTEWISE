import type { TourProgressMap } from '@/lib/tour-steps';
import type { UiMode } from '@/lib/ui-mode-hints';
import { isMissingSchemaObjectError, type DbErrorLike } from '@/components/layout/db-error';

export interface LocalProfileFallback {
  ui_mode?: UiMode;
  onboarding_completed?: boolean;
  legacy_mode_notified?: boolean;
  tour_progress?: TourProgressMap;
  dismissed_hints?: string[];
  sourcing_types?: string[];
}

const KEY_PREFIX = 'qw_user_profile_v1:';
let profilesTableUnavailable = false;

export function markUserProfilesUnavailable(err: DbErrorLike | null | undefined): boolean {
  if (isMissingSchemaObjectError(err)) {
    profilesTableUnavailable = true;
    return true;
  }
  return false;
}

export function isUserProfilesTableKnownMissing(): boolean {
  return profilesTableUnavailable;
}

export function readLocalProfile(userId: string): LocalProfileFallback {
  if (typeof window === 'undefined' || !userId) return {};
  try {
    const raw = window.localStorage.getItem(`${KEY_PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as LocalProfileFallback) : {};
  } catch {
    return {};
  }
}

export function mergeLocalProfile(
  userId: string,
  patch: Partial<LocalProfileFallback>
): LocalProfileFallback {
  const next: LocalProfileFallback = { ...readLocalProfile(userId), ...patch };
  if (typeof window !== 'undefined' && userId) {
    try {
      window.localStorage.setItem(`${KEY_PREFIX}${userId}`, JSON.stringify(next));
    } catch {
      // ignore quota/private mode errors
    }
  }
  return next;
}
