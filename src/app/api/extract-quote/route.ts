import { NextResponse } from 'next/server';
import { executeStructuredAiTask } from '@/lib/ai/gateway';
import {
  compareFreightRatePasses,
  validateFreightRateTiers,
} from '@/lib/ai/freight-validator';
import {
  compareInvoiceOrOrderPasses,
  validateInvoiceExtraction,
  validateOrderScreenshotExtraction,
} from '@/lib/ai/invoice-validator';
import {
  DOCUMENT_CLASSIFIER_PROMPT,
  FREIGHT_RATE_PASS1_PROMPT,
  FREIGHT_RATE_PASS2_PROMPT,
  INVOICE_PASS1_PROMPT,
  INVOICE_PASS2_PROMPT,
  ORDER_SCREENSHOT_PASS1_PROMPT,
  ORDER_SCREENSHOT_PASS2_PROMPT,
  QUOTE_EXTRACTION_PROMPT,
} from '@/lib/ai/prompts';
import { validateAndSanitizeExtractedQuote } from '@/lib/ai/validators';
import { SENSITIVE_DOC_TYPES } from '@/lib/browser-redactor';
import {
  sanitizePIIBeforeAI,
  validateExtractionInputConsent,
} from '@/lib/privacy-sanitizer';
import { createClient } from '@/lib/supabase/server';
import type { DocType } from '@/types/database';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const rawText: string = typeof body.rawText === 'string' ? body.rawText : '';
  const fileBase64: string | undefined =
    typeof body.fileBase64 === 'string' && body.fileBase64 ? body.fileBase64 : undefined;
  const mimeType: string | undefined = typeof body.mimeType === 'string' ? body.mimeType : undefined;
  const filePiiRedactedConfirmed: boolean = body.filePiiRedactedConfirmed === true;
  const redactedInBrowser: boolean = body.redactedInBrowser === true;
  const requestedDocType: DocType =
    typeof body.docType === 'string' ? (body.docType as DocType) : 'supplier_quote';
  const classifyOnly: boolean = body.classifyOnly === true;
  const uploadedPageCount: number =
    typeof body.uploadedPageCount === 'number' && Number.isFinite(body.uploadedPageCount) && body.uploadedPageCount >= 1
      ? Math.floor(body.uploadedPageCount)
      : 1;
  const batchUnitLabel: string | null =
    typeof body.batchUnitLabel === 'string' ? body.batchUnitLabel : null;

  const consentCheck = validateExtractionInputConsent({
    rawText,
    hasFile: Boolean(fileBase64),
    filePiiRedactedConfirmed,
  });
  if (!consentCheck.allowed) {
    return NextResponse.json({ error: consentCheck.error }, { status: 400 });
  }

  if (fileBase64 && mimeType === 'application/pdf') {
    return NextResponse.json(
      {
        error:
          'Không nhận tệp PDF thô lên máy chủ. Vui lòng chuyển từng trang PDF sang ảnh và kéo khung che ngay trên trình duyệt trước khi gửi AI.',
      },
      { status: 400 }
    );
  }

  if (fileBase64 && SENSITIVE_DOC_TYPES.has(requestedDocType) && !redactedInBrowser) {
    return NextResponse.json(
      {
        error:
          'Hợp đồng, hóa đơn và ảnh đơn hàng chỉ mở đọc tệp sau khi đi qua bước che vùng nhạy cảm ngay trên trình duyệt. Bạn hãy kéo khung che hoặc nhập tay bên phải.',
      },
      { status: 400 }
    );
  }

  // Luật F: Luôn che PII văn bản trước khi đưa qua cổng AI trung gian
  const sanitized = sanitizePIIBeforeAI(rawText);
  const fileAttachment = fileBase64 && mimeType ? { base64: fileBase64, mimeType } : undefined;

  if (classifyOnly) {
    const classRes = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: DOCUMENT_CLASSIFIER_PROMPT,
      userText: sanitized.sanitizedText,
      file: fileAttachment,
    });
    if (!classRes.ok) {
      return NextResponse.json(
        { error: classRes.userMessage, code: classRes.code },
        { status: classRes.httpStatus }
      );
    }
    return NextResponse.json({
      classification: classRes.data,
      promptVersion: classRes.meta.promptVersion,
    });
  }

  if (requestedDocType === 'freight_rate') {
    const pass1Res = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: FREIGHT_RATE_PASS1_PROMPT,
      userText: sanitized.sanitizedText,
      file: fileAttachment,
    });
    if (!pass1Res.ok) {
      return NextResponse.json(
        { error: pass1Res.userMessage, code: pass1Res.code },
        { status: pass1Res.httpStatus }
      );
    }

    const pass2Res = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: FREIGHT_RATE_PASS2_PROMPT,
      userText: sanitized.sanitizedText,
      file: fileAttachment,
    });

    const carrierDefault = pass1Res.data.carrier_name ?? 'Chưa rõ hãng vận chuyển';
    const tierInput = (pass1Res.data.lines ?? []).map((line) => ({
      carrier_name: carrierDefault,
      destination: line.destination,
      tier_basis: line.tier_basis,
      min_value: line.min_value,
      max_value: line.max_value,
      boundary_rule: line.boundary_rule,
      volumetric_divisor: line.volumetric_divisor,
      unit_rate: line.unit_rate,
    }));
    const tierValidation = validateFreightRateTiers(tierInput);

    if (!pass2Res.ok) {
      return NextResponse.json({
        docType: 'freight_rate',
        freightData: pass1Res.data,
        freightDualPass: null,
        tierValidation,
        defaultStatus: 'draft',
        hasPass2Verification: false,
        pass2Error: pass2Res.userMessage,
        promptVersion: pass1Res.meta.promptVersion,
        masked: {
          phone: sanitized.maskedPhoneCount,
          email: sanitized.maskedEmailCount,
          bank: sanitized.maskedBankAccountCount,
        },
      });
    }

    const freightDualPass = compareFreightRatePasses(pass1Res.data, pass2Res.data);
    return NextResponse.json({
      docType: 'freight_rate',
      freightData: pass1Res.data,
      freightDualPass,
      tierValidation,
      defaultStatus: 'draft',
      hasPass2Verification: true,
      promptVersion: `${pass1Res.meta.promptVersion}+${pass2Res.meta.promptVersion}`,
      masked: {
        phone: sanitized.maskedPhoneCount,
        email: sanitized.maskedEmailCount,
        bank: sanitized.maskedBankAccountCount,
      },
    });
  }

  if (requestedDocType === 'invoice') {
    const pass1Res = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: INVOICE_PASS1_PROMPT,
      userText: sanitized.sanitizedText,
      file: fileAttachment,
    });
    if (!pass1Res.ok) {
      return NextResponse.json(
        { error: pass1Res.userMessage, code: pass1Res.code },
        { status: pass1Res.httpStatus }
      );
    }

    const pass2Res = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: INVOICE_PASS2_PROMPT,
      userText: sanitized.sanitizedText,
      file: fileAttachment,
    });

    const validation = validateInvoiceExtraction({
      extracted: pass1Res.data,
      uploadedPageCount,
      rawText: sanitized.sanitizedText,
    });

    const passDiffs = pass2Res.ok
      ? compareInvoiceOrOrderPasses(
          pass1Res.data as unknown as Record<string, unknown>,
          pass2Res.data as unknown as Record<string, unknown>,
          [
            'supplier_name',
            'invoice_number',
            'invoice_status_label',
            'subtotal_before_tax',
            'tax_amount',
            'vat_percent',
            'stated_total',
            'page_indicator',
          ]
        )
      : null;

    return NextResponse.json({
      docType: 'invoice',
      invoiceData: validation.sanitized,
      validation,
      normalizedCostLines: validation.normalizedCostLines,
      passDiffs,
      pass2Error: pass2Res.ok ? null : pass2Res.userMessage,
      promptVersion: pass2Res.ok
        ? `${pass1Res.meta.promptVersion}+${pass2Res.meta.promptVersion}`
        : pass1Res.meta.promptVersion,
      masked: {
        phone: sanitized.maskedPhoneCount,
        email: sanitized.maskedEmailCount,
        bank: sanitized.maskedBankAccountCount,
      },
    });
  }

  if (requestedDocType === 'order_screenshot') {
    const pass1Res = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: ORDER_SCREENSHOT_PASS1_PROMPT,
      userText: sanitized.sanitizedText,
      file: fileAttachment,
    });
    if (!pass1Res.ok) {
      return NextResponse.json(
        { error: pass1Res.userMessage, code: pass1Res.code },
        { status: pass1Res.httpStatus }
      );
    }

    const pass2Res = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: ORDER_SCREENSHOT_PASS2_PROMPT,
      userText: sanitized.sanitizedText,
      file: fileAttachment,
    });

    const validation = validateOrderScreenshotExtraction({
      extracted: pass1Res.data,
      uploadedPageCount,
      rawText: sanitized.sanitizedText,
    });

    const passDiffs = pass2Res.ok
      ? compareInvoiceOrOrderPasses(
          pass1Res.data as unknown as Record<string, unknown>,
          pass2Res.data as unknown as Record<string, unknown>,
          [
            'platform_or_supplier',
            'subtotal_before_tax',
            'shipping_fee',
            'tax_amount',
            'stated_total',
            'page_indicator',
            'total_quantity',
            'unit_price',
          ]
        )
      : null;

    return NextResponse.json({
      docType: 'order_screenshot',
      orderData: validation.sanitized,
      validation,
      normalizedCostLines: validation.normalizedCostLines,
      passDiffs,
      pass2Error: pass2Res.ok ? null : pass2Res.userMessage,
      promptVersion: pass2Res.ok
        ? `${pass1Res.meta.promptVersion}+${pass2Res.meta.promptVersion}`
        : pass1Res.meta.promptVersion,
      masked: {
        phone: sanitized.maskedPhoneCount,
        email: sanitized.maskedEmailCount,
        bank: sanitized.maskedBankAccountCount,
      },
    });
  }

  const outcome = await executeStructuredAiTask({
    supabase: supabase as never,
    userId: user.id,
    prompt: QUOTE_EXTRACTION_PROMPT,
    userText: sanitized.sanitizedText,
    file: fileAttachment,
  });

  if (!outcome.ok) {
    return NextResponse.json(
      {
        error: outcome.userMessage,
        code: outcome.code,
      },
      { status: outcome.httpStatus }
    );
  }

  const validated = validateAndSanitizeExtractedQuote({
    rawText: sanitized.sanitizedText,
    extracted: outcome.data,
    batchUnitLabel,
  });

  return NextResponse.json({
    docType: requestedDocType,
    data: validated.sanitized,
    validationSummary: validated.validationSummary,
    promptVersion: outcome.meta.promptVersion,
    masked: {
      phone: sanitized.maskedPhoneCount,
      email: sanitized.maskedEmailCount,
      bank: sanitized.maskedBankAccountCount,
    },
  });
}
