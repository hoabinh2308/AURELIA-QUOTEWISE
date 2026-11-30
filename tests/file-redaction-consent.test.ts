import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

describe('Phase 0.6 — Mandatory PII redaction confirmation for image/PDF before calling AI', () => {
  it('blocks AI call when file is attached without ticking redaction confirmation, and allows text-only or confirmed files', async () => {
    const mod = await import('@/lib/privacy-sanitizer');
    const validate = (
      mod as unknown as {
        validateExtractionInputConsent: (input: {
          rawText: string;
          hasFile: boolean;
          filePiiRedactedConfirmed: boolean;
        }) => { allowed: boolean; error: string | null };
      }
    ).validateExtractionInputConsent;

    expect(typeof validate).toBe('function');

    // Empty input -> blocked
    expect(validate({ rawText: '   ', hasFile: false, filePiiRedactedConfirmed: false }).allowed).toBe(false);

    // Text-only -> allowed without file checkbox
    expect(
      validate({ rawText: '100 cái giá 60k, cọc 70%', hasFile: false, filePiiRedactedConfirmed: false })
    ).toEqual({ allowed: true, error: null });

    // File attached without confirmation -> blocked
    const unconfirmedFile = validate({
      rawText: '',
      hasFile: true,
      filePiiRedactedConfirmed: false,
    });
    expect(unconfirmedFile.allowed).toBe(false);
    expect(unconfirmedFile.error).toContain('Tôi đã che thông tin cá nhân');

    // File attached WITH text but still unconfirmed -> STILL blocked!
    expect(
      validate({
        rawText: 'Xem ảnh đính kèm',
        hasFile: true,
        filePiiRedactedConfirmed: false,
      }).allowed
    ).toBe(false);

    // File attached with confirmation -> allowed
    expect(
      validate({
        rawText: '',
        hasFile: true,
        filePiiRedactedConfirmed: true,
      })
    ).toEqual({ allowed: true, error: null });
  });

  it('renders exact checkbox label "Tôi đã che thông tin cá nhân" in QuoteExtractionDrawer and enforces check in API route', () => {
    const drawer = fs.readFileSync(
      path.join(root, 'src', 'components', 'quotes', 'QuoteExtractionDrawer.tsx'),
      'utf8'
    );
    const route = fs.readFileSync(
      path.join(root, 'src', 'app', 'api', 'extract-quote', 'route.ts'),
      'utf8'
    );

    expect(drawer).toContain('Tôi đã che thông tin cá nhân');
    expect(drawer).toContain('filePiiRedactedConfirmed');
    expect(drawer).toContain('validateExtractionInputConsent');

    expect(route).toContain('validateExtractionInputConsent');
    expect(route).toContain('filePiiRedactedConfirmed');
  });
});
