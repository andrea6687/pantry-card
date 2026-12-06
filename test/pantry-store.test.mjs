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
    upsertPantryItems,
    updatePantryItem,
    adjustPantryItemQuantity,
    removePantryItem,
} = loadTsModule('src/utils/pantry-store.ts');

const sampleMilk = {
    barcode: '8001',
    name: 'Latte',
    added_at: '2026-01-01T00:00:00.000Z',
    quantity: 2,
    expiry_date: '2026-01-10',
};

test('upsertPantryItems adds new items and respects incoming quantity without mutating inputs', () => {
    const existing = [sampleMilk];
    const incoming = [
        { barcode: '8001', name: 'Latte', added_at: '2026-01-02T00:00:00.000Z', quantity: 3 },
        { barcode: '8002', name: 'Pasta', added_at: '2026-01-02T00:00:00.000Z', quantity: 1 },
    ];

    const next = upsertPantryItems(existing, incoming);

    assert.equal(existing[0].quantity, 2, 'must not mutate existing item in place');
    assert.equal(next.length, 2);
    assert.equal(next[0].barcode, '8002');
    assert.equal(next[1].barcode, '8001');
    assert.equal(next[1].quantity, 5, 'must add incoming quantity instead of hardcoded +1');
    assert.equal(next[1].expiry_date, '2026-01-10', 'must preserve existing expiry when incoming omits it');
});

test('updatePantryItem patches matching item immutably', () => {
    const existing = [sampleMilk];
    const next = updatePantryItem(existing, '8001', {
        category: 'Latticini',
        expiry_date: '2026-01-20',
    });

    assert.equal(existing[0].category, undefined);
    assert.equal(next[0].category, 'Latticini');
    assert.equal(next[0].expiry_date, '2026-01-20');
});

test('adjustPantryItemQuantity increments, decrements, and removes item at 0', () => {
    const increased = adjustPantryItemQuantity([sampleMilk], '8001', 1);
    assert.equal(increased[0].quantity, 3);
    assert.equal(sampleMilk.quantity, 2);

    const decremented = adjustPantryItemQuantity([sampleMilk], '8001', -1);
    assert.equal(decremented[0].quantity, 1);

    const removed = adjustPantryItemQuantity(decremented, '8001', -1);
    assert.deepEqual(removed, []);
});

test('removePantryItem removes matching barcode', () => {
    const next = removePantryItem([sampleMilk], '8001');
    assert.deepEqual(next, []);
});

test('architectural invariant: all pantry writes, expiry syncs, and pantry-updated dispatches go through BaseCard', () => {
    const files = listTsFiles(path.join(repoRoot, 'src'));
    const violations = [];

    for (const file of files) {
        const rel = path.relative(repoRoot, file).replace(/\\/g, '/');
        const content = fs.readFileSync(file, 'utf8');

        if (rel !== 'src/cards/base-card.ts') {
            if (/\b(?:savePantryItems|_commitPantryItems)\s*\(/.test(content)) {
                violations.push(
                    `${rel}: calls savePantryItems/_commitPantryItems directly; use BaseCard mutation methods (addItem, addItems, updateItem, adjustItemQuantity, removeItem)`,
                );
            }
            if (/\b_?syncExpiryToHA\s*\(/.test(content)) {
                violations.push(
                    `${rel}: calls syncExpiryToHA directly; BaseCard._commitPantryItems runs expiry sync automatically`,
                );
            }
            if (/dispatchEvent\s*\(\s*new\s+CustomEvent\s*\(\s*(?:['"]pantry-updated['"]|PANTRY_UPDATED_EVENT)/.test(content)) {
                violations.push(
                    `${rel}: dispatches pantry-updated directly; BaseCard._commitPantryItems emits PANTRY_UPDATED_EVENT automatically`,
                );
            }
        }

        if (rel !== 'src/consts.ts' && /['"]pantry-updated['"]/.test(content)) {
            violations.push(
                `${rel}: hardcodes 'pantry-updated'; import PANTRY_UPDATED_EVENT from src/consts.ts`,
            );
        }
    }

    assert.deepEqual(violations, [], `Pantry mutation invariant violations:\n${violations.join('\n')}`);
});
