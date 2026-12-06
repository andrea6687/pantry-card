import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

function loadTsModule(relPath) {
    const absPath = path.join(repoRoot, relPath);
    const source = fs.readFileSync(absPath, 'utf8');
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
        },
        fileName: absPath,
    });
    const mod = { exports: {} };
    const fn = new Function('exports', 'module', outputText);
    fn(mod.exports, mod);
    return mod.exports;
}

function listTsFiles(dir) {
    const results = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...listTsFiles(full));
        } else if (entry.name.endsWith('.ts')) {
            results.push(full);
        }
    }
    return results;
}

const {
    DEFAULT_EXPIRY_WARNING_DAYS,
    getExpiryWarningDays,
    getDaysUntilExpiry,
    getExpiryStatus,
    formatExpiryLabel,
    formatExpiringSummary,
} = loadTsModule('src/utils/expiry.ts');

test('getExpiryWarningDays normalizes config values with safe default', () => {
    assert.equal(getExpiryWarningDays(undefined), DEFAULT_EXPIRY_WARNING_DAYS);
    assert.equal(getExpiryWarningDays({}), DEFAULT_EXPIRY_WARNING_DAYS);
    assert.equal(getExpiryWarningDays({ expiry_warning_days: 5 }), 5);
    assert.equal(getExpiryWarningDays({ expiry_warning_days: 0 }), 0);
    assert.equal(getExpiryWarningDays({ expiry_warning_days: '10' }), 10);
    assert.equal(getExpiryWarningDays({ expiry_warning_days: -2 }), DEFAULT_EXPIRY_WARNING_DAYS);
    assert.equal(getExpiryWarningDays({ expiry_warning_days: Number.NaN }), DEFAULT_EXPIRY_WARNING_DAYS);
});

test('getDaysUntilExpiry computes exact calendar-day diffs across local times and DST', () => {
    const lateEvening = new Date(2026, 2, 28, 23, 30, 0); // day before EU spring DST
    assert.equal(getDaysUntilExpiry('2026-03-27', lateEvening), -1);
    assert.equal(getDaysUntilExpiry('2026-03-28', lateEvening), 0);
    assert.equal(getDaysUntilExpiry('2026-03-29', lateEvening), 1);
    assert.equal(getDaysUntilExpiry('2026-03-30', lateEvening), 2);
});

test('getExpiryStatus and formatExpiryLabel honor configured warningDays', () => {
    const today = new Date(2026, 3, 10, 12, 0, 0);

    assert.equal(getExpiryStatus(undefined, 7, today), 'ok');
    assert.equal(getExpiryStatus('2026-04-09', 7, today), 'expired');
    assert.equal(getExpiryStatus('2026-04-15', 7, today), 'soon');
    assert.equal(getExpiryStatus('2026-04-15', 3, today), 'ok');

    assert.equal(formatExpiryLabel('2026-04-08', 7, today), 'Scaduto 2g fa');
    assert.equal(formatExpiryLabel('2026-04-10', 7, today), 'Scade oggi!');
    assert.equal(formatExpiryLabel('2026-04-11', 7, today), 'Scade domani');
    assert.equal(formatExpiryLabel('2026-04-15', 7, today), 'Scade in 5g');
    assert.equal(formatExpiryLabel('2026-04-15', 3, today), '2026-04-15');
});

test('formatExpiringSummary sorts ascending, returns ok when empty, and never truncates mid-entry', () => {
    const today = new Date(2026, 3, 10, 9, 0, 0);

    assert.equal(formatExpiringSummary([], 7, today), 'ok');
    assert.equal(
        formatExpiringSummary(
            [
                { barcode: '1', name: 'Burro', added_at: '', expiry_date: '2026-04-15' },
                { barcode: '2', name: 'Yogurt', added_at: '', expiry_date: '2026-04-08' },
                { barcode: '3', name: 'Latte', added_at: '', expiry_date: '2026-04-11' },
                { barcode: '4', name: 'Pasta', added_at: '', expiry_date: '2026-05-10' },
            ],
            7,
            today,
        ),
        'Yogurt:-2,Latte:1,Burro:5',
    );

    const many = Array.from({ length: 20 }, (_, i) => ({
        barcode: String(i),
        name: `ProdottoLungoooo_${i}`,
        added_at: '',
        expiry_date: '2026-04-11',
    }));
    const compact = formatExpiringSummary(many, 7, today, 60);
    assert.ok(compact.length <= 60);
    for (const part of compact.split(',')) {
        assert.match(part, /^.+:-?\d+$/, `must keep complete Name:days pairs, got "${part}"`);
    }
});

test('architectural invariant: expiry date math and thresholds live only in src/utils/expiry.ts', () => {
    const files = listTsFiles(path.join(repoRoot, 'src'));
    const violations = [];

    for (const file of files) {
        const rel = path.relative(repoRoot, file).replace(/\\/g, '/');
        if (rel === 'src/utils/expiry.ts') continue;

        const lines = fs.readFileSync(file, 'utf8').split('\n');
        lines.forEach((line, idx) => {
            const lineNo = idx + 1;
            if (/\b86_?400_?000\b/.test(line)) {
                violations.push(
                    `${rel}:${lineNo}: duplicates ms-per-day math (86400000); use getDaysUntilExpiry/getExpiryStatus/formatExpiryLabel/formatExpiringSummary from src/utils/expiry.ts`,
                );
            }
            if (/new\s+Date\s*\([^)]*expiry_date/.test(line)) {
                violations.push(
                    `${rel}:${lineNo}: parses expiry_date directly with new Date(); use src/utils/expiry.ts helpers`,
                );
            }
            if (/prossimi\s+3\s+giorni/.test(line)) {
                violations.push(
                    `${rel}:${lineNo}: hardcodes 3-day expiry threshold; use getExpiryWarningDays(this.config) from src/utils/expiry.ts`,
                );
            }
        });
    }

    assert.deepEqual(violations, [], `Expiry calculation invariant violations:\n${violations.join('\n')}`);
});
