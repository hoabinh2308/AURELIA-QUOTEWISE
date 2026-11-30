import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  normalizeUiMode,
  shouldSuggestAdvancedMode,
} from '../src/lib/ui-mode-hints';
import { simulateSqlScripts } from './helpers/sql-catalog-simulator';

describe('Phase 3.1 — Chế độ Chuyên sâu (advanced) trên user_profiles, Cài đặt & AppShell', () => {
  it('Migration và schema.sql mở rộng CHECK constraint của user_profiles.ui_mode gồm basic, full, advanced và đồng bộ schema', () => {
    const schema = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/schema.sql'),
      'utf8'
    );
    const mig = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'supabase/migrations/20261126000800_phase3_advanced_ui_mode.sql'
      ),
      'utf8'
    );

    expect(schema).toContain("'basic', 'full', 'advanced'");
    expect(mig).toContain("'basic', 'full', 'advanced'");

    const migDir = path.resolve(process.cwd(), 'supabase/migrations');
    const files = fs
      .readdirSync(migDir)
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => fs.readFileSync(path.join(migDir, f), 'utf8'));

    const fromSchema = simulateSqlScripts([schema]);
    const fromMigs = simulateSqlScripts(files);
    expect(fromMigs).toEqual(fromSchema);
  });

  it('Chuẩn hóa uiMode hỗ trợ basic / full / advanced và chỉ gợi ý mở Chuyên sâu khi chứng từ & sau chốt đã sẵn sàng (không tự đổi)', () => {
    expect(normalizeUiMode('basic')).toBe('basic');
    expect(normalizeUiMode('full')).toBe('full');
    expect(normalizeUiMode('advanced')).toBe('advanced');
    expect(normalizeUiMode(null)).toBe('full');

    // Chưa có chứng từ hoặc chưa có dữ liệu sau chốt -> chưa gợi ý Chuyên sâu
    expect(
      shouldSuggestAdvancedMode({
        currentMode: 'full',
        hasReconciledDocument: false,
        hasPostFinalizeActivity: true,
        multiBatchCount: 3,
      })
    ).toBe(false);

    // Đã xong chứng từ & sau chốt -> gợi ý mở Chuyên sâu
    expect(
      shouldSuggestAdvancedMode({
        currentMode: 'full',
        hasReconciledDocument: true,
        hasPostFinalizeActivity: true,
        multiBatchCount: 2,
      })
    ).toBe(true);

    // Đã ở Chuyên sâu rồi thì không hiện banner nữa
    expect(
      shouldSuggestAdvancedMode({
        currentMode: 'advanced',
        hasReconciledDocument: true,
        hasPostFinalizeActivity: true,
        multiBatchCount: 2,
      })
    ).toBe(false);
  });

  it('AppShell bảo toàn ui_mode = advanced và Settings có nút chọn Chế độ Chuyên sâu', () => {
    const appShellSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/layout/AppShell.tsx'),
      'utf8'
    );
    expect(appShellSrc).toContain('normalizeUiMode');

    const settingsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(workspace)/settings/page.tsx'),
      'utf8'
    );
    expect(settingsSrc).toContain("setSelectedUiMode('advanced')");
    expect(settingsSrc).toContain('Chế độ chuyên sâu');
  });
});
