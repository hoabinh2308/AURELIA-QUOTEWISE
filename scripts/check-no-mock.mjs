import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_ALLOWLIST = [
  {
    file: 'DESIGN_BRIEF.md',
    reason: 'Tài liệu thiết kế lịch sử ban đầu ở thư mục gốc, không đi vào mã nguồn hay bản build ứng dụng.',
  },
  {
    file: 'KICH_BAN_TEST_QUOTEWISE.md',
    reason: 'Tài liệu kịch bản kiểm thử thủ công lịch sử ở thư mục gốc, không đi vào bản build ứng dụng.',
  },
  {
    file: 'KICH_BAN_TRAI_NGHIEM_TOAN_BO_QUOTEWISE.md',
    reason: 'Tài liệu kịch bản trải nghiệm và kiểm thử thủ công ở thư mục gốc, không đi vào mã nguồn hay bản build ứng dụng.',
  },
  {
    file: 'TEST_REPORT.md',
    reason: 'Báo cáo kiểm thử lịch sử ở thư mục gốc, không đi vào mã nguồn hay bản build ứng dụng.',
  },
  {
    file: 'README.md',
    reason: 'Tài liệu hướng dẫn cài đặt môi trường và kết nối dịch vụ, không đi vào giao diện ứng dụng.',
  },
  {
    file: 'src/lib/starter-seed.ts',
    reason: 'Cấu hình bộ khởi tạo trải nghiệm 1 cú bấm (P4) tạo đợt [Mẫu] đi qua đúng hàm tạo đợt và lưu báo giá thật của ứng dụng.',
  },
];

const IGNORED_DIRS = new Set([
  'node_modules',
  '.next',
  '.git',
  '.skills',
  'tests',
  'evals',
  'coverage',
  'test-artifacts',
  'image',
]);

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.sql',
  '.json',
  '.md',
]);

const IGNORED_FILES = new Set([
  'package-lock.json',
  'tsconfig.tsbuildinfo',
  'scripts/check-no-mock.mjs',
  'KICH_BAN_TEST_QUOTEWISE_V2.md',
  'Y_TUONG_DEMO_1.md',
]);

function normalizeRel(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).split(path.sep).join('/');
}

function collectFiles(rootDir, currentDir = rootDir, acc = []) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.env')) continue;
    const full = path.join(currentDir, entry.name);
    const rel = normalizeRel(rootDir, full);

    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      collectFiles(rootDir, full, acc);
    } else if (entry.isFile()) {
      if (IGNORED_FILES.has(rel)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (TEXT_EXTENSIONS.has(ext)) {
        acc.push({ full, rel, ext });
      }
    }
  }
  return acc;
}

export function scanWorkspace(rootDir, allowlist = DEFAULT_ALLOWLIST) {
  if (!Array.isArray(allowlist)) {
    throw new Error('Allowlist must be an array.');
  }

  const allowMap = new Map();
  for (const item of allowlist) {
    if (!item || typeof item.file !== 'string' || !item.file.trim()) {
      throw new Error('Allowlist entry is missing a valid "file" path.');
    }
    if (typeof item.reason !== 'string' || item.reason.trim().length < 5) {
      throw new Error(`Allowlist entry for "${item.file}" must provide a clear non-empty "reason".`);
    }
    allowMap.set(item.file.replace(/\\/g, '/'), item.reason.trim());
  }

  const files = collectFiles(rootDir);
  const violations = [];

  const bannedKeywordRegex =
    /\b(?:faker|lorem|ipsum|mock|mocks|mocked|mockData|sampleData|demoMode)\b|\bdemo\b|\bsample\b|đợt\s+mẫu|dữ\s+liệu\s+mẫu/i;
  const sqlInsertUserTableRegex =
    /\bINSERT\s+INTO\s+(?!storage\.buckets\b)(?!public\.auth_rate_limits\s*\(\s*action_key\s*,\s*ip_hash\s*\)\s*VALUES\s*\(\s*'register'\s*,\s*p_ip_hash\s*\))(?:public\.)?([a-zA-Z0-9_."]+)/gi;
  const hardcodedNumberArrayRegex = /\[\s*-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?){2,}\s*\]/g;
  const hardcodedCurrencyPropRegex =
    /\bvalue\s*:\s*['"][\d.,]+\s*(?:đ|vnđ|vnd|\$|usd|¥|ndt)['"]/gi;
  const numericPlaceholderRegex =
    /placeholder\s*=\s*(?:["'][^"']*(?:VD|Ví\s*dụ)[^"']*\d[^"']*["']|["']\s*\d+\s*["'])/gi;
  const fakeDashNumberRegex = /['"]—['"]/g;

  for (const { full, rel, ext } of files) {
    if (allowMap.has(rel)) continue;

    const content = fs.readFileSync(full, 'utf8');
    const lines = content.split(/\r?\n/);

    // 1. Banned mock/demo/faker/sample keywords across non-test files
    lines.forEach((line, idx) => {
      const cleanedLine = line.replace(/check[-:]no-mock/gi, '');
      const m = cleanedLine.match(bannedKeywordRegex);
      if (m) {
        violations.push({
          file: rel,
          line: idx + 1,
          rule: 'banned-keyword',
          detail: `Từ khóa cấm "${m[0]}" xuất hiện ngoài thư mục tests.`,
        });
      }
    });

    // 2. SQL user-table inserts in migrations / schema / seed
    if (ext === '.sql') {
      let m;
      sqlInsertUserTableRegex.lastIndex = 0;
      while ((m = sqlInsertUserTableRegex.exec(content)) !== null) {
        const lineNo = content.slice(0, m.index).split(/\r?\n/).length;
        violations.push({
          file: rel,
          line: lineNo,
          rule: 'user-table-insert',
          detail: `Câu lệnh INSERT vào bảng dữ liệu "${m[1]}" bị cấm trong SQL/migration.`,
        });
      }
    }

    // 3. UI Component checks (src/components & src/app)
    const isUiFile =
      (rel.startsWith('src/components/') || rel.startsWith('src/app/')) &&
      (ext === '.tsx' || ext === '.ts');

    if (isUiFile) {
      let m;
      hardcodedNumberArrayRegex.lastIndex = 0;
      while ((m = hardcodedNumberArrayRegex.exec(content)) !== null) {
        const lineNo = content.slice(0, m.index).split(/\r?\n/).length;
        violations.push({
          file: rel,
          line: lineNo,
          rule: 'hardcoded-number-array',
          detail: `Mảng số cứng trong component giao diện: ${m[0]}`,
        });
      }

      hardcodedCurrencyPropRegex.lastIndex = 0;
      while ((m = hardcodedCurrencyPropRegex.exec(content)) !== null) {
        const lineNo = content.slice(0, m.index).split(/\r?\n/).length;
        violations.push({
          file: rel,
          line: lineNo,
          rule: 'hardcoded-number-array',
          detail: `Số tiền cứng trong dữ liệu hiển thị component: ${m[0]}`,
        });
      }

      numericPlaceholderRegex.lastIndex = 0;
      while ((m = numericPlaceholderRegex.exec(content)) !== null) {
        const lineNo = content.slice(0, m.index).split(/\r?\n/).length;
        violations.push({
          file: rel,
          line: lineNo,
          rule: 'numeric-example-placeholder',
          detail: `Placeholder chứa con số ví dụ điền sẵn: ${m[0]}`,
        });
      }

      fakeDashNumberRegex.lastIndex = 0;
      while ((m = fakeDashNumberRegex.exec(content)) !== null) {
        const lineNo = content.slice(0, m.index).split(/\r?\n/).length;
        violations.push({
          file: rel,
          line: lineNo,
          rule: 'fake-dash-number',
          detail: `Dùng gạch ngang '—' giả làm số thay vì trạng thái rõ ràng.`,
        });
      }
    }
  }

  return { violations, scannedCount: files.length };
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  const repoRoot = path.resolve(path.dirname(currentFile), '..');
  const { violations, scannedCount } = scanWorkspace(repoRoot);
  if (violations.length > 0) {
    console.error(`[check:no-mock] PHÁT HIỆN ${violations.length} VI PHẠM LUẬT A (trên ${scannedCount} tệp):`);
    for (const v of violations) {
      console.error(`  - ${v.file}:${v.line} [${v.rule}] ${v.detail}`);
    }
    process.exit(1);
  } else {
    console.log(`[check:no-mock] ĐẠT — Đã quét ${scannedCount} tệp ngoài tests/, 0 vi phạm dữ liệu giả/số cứng.`);
  }
}
