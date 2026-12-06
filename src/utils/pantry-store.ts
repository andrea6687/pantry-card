import { PantryItem } from '../types/pantry-types';

export type PantryItemPatch = Partial<Pick<PantryItem, 'category' | 'purchase_date' | 'expiry_date'>>;

export function upsertPantryItems(
    existing: readonly PantryItem[],
    incoming: readonly PantryItem[],
): PantryItem[] {
    const items = existing.map(item => ({ ...item }));

    for (const entry of incoming) {
        const addedQty = entry.quantity ?? 1;
        const idx = items.findIndex(i => i.barcode === entry.barcode);
        if (idx >= 0) {
            const current = items[idx];
            items[idx] = {
                ...current,
                quantity: (current.quantity || 1) + addedQty,
                purchase_date: entry.purchase_date ?? current.purchase_date,
                expiry_date: entry.expiry_date ?? current.expiry_date,
                category: entry.category ?? current.category,
            };
        } else {
            items.unshift({ ...entry, quantity: addedQty });
        }
    }

    return items;
}

export function updatePantryItem(
    existing: readonly PantryItem[],
    barcode: string,
    patch: PantryItemPatch,
): PantryItem[] {
    return existing.map(item =>
        item.barcode === barcode ? { ...item, ...patch } : item,
    );
}

export function adjustPantryItemQuantity(
    existing: readonly PantryItem[],
    barcode: string,
    delta: number,
): PantryItem[] {
    const result: PantryItem[] = [];
    for (const item of existing) {
        if (item.barcode !== barcode) {
            result.push(item);
            continue;
        }
        const nextQty = (item.quantity || 1) + delta;
        if (nextQty > 0) {
            result.push({ ...item, quantity: nextQty });
        }
    }
    return result;
}

export function removePantryItem(
    existing: readonly PantryItem[],
    barcode: string,
): PantryItem[] {
    return existing.filter(item => item.barcode !== barcode);
}
