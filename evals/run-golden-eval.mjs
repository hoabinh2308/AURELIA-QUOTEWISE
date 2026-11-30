import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dataset' && argv[i + 1]) {
      out.dataset = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--endpoint' && argv[i + 1]) {
      out.endpoint = argv[i + 1];
      i += 1;
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.dataset) {
    console.error('Thiếu tham số --dataset <path-to-redacted-golden.json>.');
    process.exit(1);
  }

  const datasetPath = path.resolve(process.cwd(), args.dataset);
  const raw = fs.readFileSync(datasetPath, 'utf8');
  const items = JSON.parse(raw);
  if (!Array.isArray(items) || items.length === 0) {
    console.error('Tệp dataset phải là mảng JSON khác rỗng.');
    process.exit(1);
  }

  const endpoint = args.endpoint || process.env.QUOTEWISE_EVAL_URL || 'http://localhost:3000/api/extract-quote';
  const cookie = process.env.QUOTEWISE_EVAL_COOKIE || '';

  let totalFields = 0;
  let exactMatches = 0;
  let confidentWrongErrors = 0;

  for (const item of items) {
    let fileBase64;
    let mimeType;
    if (item.imagePath) {
      const absImg = path.resolve(path.dirname(datasetPath), item.imagePath);
      const buf = fs.readFileSync(absImg);
      fileBase64 = buf.toString('base64');
      mimeType = absImg.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: JSON.stringify({
        rawText: item.rawText || '',
        docType: item.docType || 'supplier_quote',
        fileBase64,
        mimeType,
        filePiiRedactedConfirmed: Boolean(fileBase64),
      }),
    });

    const json = await res.json();
    if (!res.ok || !json.data) {
      console.warn(`[${item.id}] Lỗi AI (${res.status}): ${json.error || 'unknown'}`);
      continue;
    }

    const extracted = json.data;
    const prov = extracted.field_provenance || {};
    for (const [field, expectedVal] of Object.entries(item.expected || {})) {
      totalFields += 1;
      const actualVal = extracted[field] ?? null;
      const matched = actualVal === expectedVal;
      if (matched) {
        exactMatches += 1;
      } else if (prov[field]?.certainty === 'direct') {
        confidentWrongErrors += 1;
        console.error(
          `[SAI MÀ TỰ TIN] ${item.id}.${field}: expected=${JSON.stringify(expectedVal)}, actual=${JSON.stringify(actualVal)}`
        );
      } else {
        console.log(
          `[CHÊNH] ${item.id}.${field}: expected=${JSON.stringify(expectedVal)}, actual=${JSON.stringify(actualVal)} (${prov[field]?.certainty || 'unknown'})`
        );
      }
    }
  }

  console.log('--- KẾT QUẢ BỘ ĐÁNH GIÁ VÀNG ---');
  console.log(`Tổng trường kiểm tra: ${totalFields}`);
  console.log(`Khớp chính xác: ${exactMatches}/${totalFields}`);
  console.log(`Số lỗi "sai mà tự tin": ${confidentWrongErrors}`);
  if (confidentWrongErrors > 0) {
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
