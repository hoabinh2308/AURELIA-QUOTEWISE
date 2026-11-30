/**
 * Quy tắc hiển thị theo sự kiện ở Bước 3 & Bản chốt (P12).
 */
export function shouldShowIncidentsPanel(params: {
  incidentCount: number;
  discrepancyCount: number;
  manualOpen: boolean;
}): boolean {
  return params.incidentCount > 0 || params.discrepancyCount > 0 || params.manualOpen;
}

export interface FrozenPlanPanelVisibility {
  showCreateNewVersionButton: boolean;
  showVersionSwitcher: boolean;
  showVersionDiffTable: boolean;
  showCompactOnly: boolean;
}

/**
 * Quy tắc hiển thị FrozenPlanVersionsPanel (P12):
 * - Ẩn nút "Tạo phiên bản chốt mới" khi báo giá gốc chưa thay đổi sau lúc chốt.
 * - Ẩn bảng so sánh v1 → v2 khi chưa có phiên bản trước đó (v1 ban đầu).
 * - Khi mới chốt xong (v1 và chưa sửa báo giá gốc): chỉ hiện gọn "Bản chốt đã lưu (v1)".
 */
export function getFrozenPlanPanelVisibility(params: {
  versionsCount: number;
  liveQuoteModifiedSinceFreeze: boolean;
  previousVersionNumber: number | null;
}): FrozenPlanPanelVisibility {
  const hasMultipleVersions = params.versionsCount > 1;
  return {
    showCreateNewVersionButton: params.liveQuoteModifiedSinceFreeze,
    showVersionSwitcher: hasMultipleVersions,
    showVersionDiffTable: hasMultipleVersions && params.previousVersionNumber !== null,
    showCompactOnly: !params.liveQuoteModifiedSinceFreeze && !hasMultipleVersions,
  };
}
