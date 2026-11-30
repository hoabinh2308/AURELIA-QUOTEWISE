'use client';
import { createContext, useContext } from 'react';
import type { UiMode } from '@/lib/ui-mode-hints';
import type { Quote } from '@/types/database';

export interface DrawerOpenOptions {
  quote?: Quote;
  batchId?: string | null;
  focusField?: string | null;
  focusReviewQueue?: boolean;
}

export interface DrawerApi {
  openDrawer: (o?: DrawerOpenOptions) => void;
  version: number; // tăng mỗi khi dữ liệu thay đổi để các trang tải lại
  shopLabel?: string;
  uiMode?: UiMode;
  setUiMode?: (mode: UiMode) => void;
  reopenOnboarding?: () => void;
  resetGuidedTours?: () => Promise<void>;
}
export const DrawerCtx = createContext<DrawerApi>({
  openDrawer: () => {},
  version: 0,
  uiMode: 'full',
});
export const useDrawer = () => useContext(DrawerCtx);
