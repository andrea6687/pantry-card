import { PantryCardConfig, PantryItem } from '../types/pantry-types';

export const DEFAULT_EXPIRY_WARNING_DAYS = 7;
const MS_PER_DAY = 86_400_000;

export type ExpiryStatus = 'ok' | 'soon' | 'expired';

export function getExpiryWarningDays(
    config?: Pick<PantryCardConfig, 'expiry_warning_days'>,
): number {
    const raw = config?.expiry_warning_days;
    if (raw === undefined || raw === null) return DEFAULT_EXPIRY_WARNING_DAYS;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_EXPIRY_WARNING_DAYS;
    return parsed;
}

function toUtcCalendarDayMs(date: Date): number {
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

function parseDateInput(dateStr: string): Date {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (match) {
        return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }
    return new Date(dateStr);
}

export function getDaysUntilExpiry(dateStr: string, now: Date = new Date()): number {
    const expiry = parseDateInput(dateStr);
    return Math.round((toUtcCalendarDayMs(expiry) - toUtcCalendarDayMs(now)) / MS_PER_DAY);
}

export function getExpiryStatus(
    expiryDate: string | undefined,
    warningDays: number = DEFAULT_EXPIRY_WARNING_DAYS,
    now: Date = new Date(),
): ExpiryStatus {
    if (!expiryDate) return 'ok';
    const diffDays = getDaysUntilExpiry(expiryDate, now);
    if (diffDays < 0) return 'expired';
    if (diffDays <= warningDays) return 'soon';
    return 'ok';
}

export function formatExpiryLabel(
    dateStr: string,
    warningDays: number = DEFAULT_EXPIRY_WARNING_DAYS,
    now: Date = new Date(),
): string {
    const diffDays = getDaysUntilExpiry(dateStr, now);
    if (diffDays < 0) return `Scaduto ${Math.abs(diffDays)}g fa`;
    if (diffDays === 0) return 'Scade oggi!';
    if (diffDays === 1) return 'Scade domani';
    if (diffDays <= warningDays) return `Scade in ${diffDays}g`;
    return dateStr;
}

export function formatExpiringSummary(
    items: readonly PantryItem[],
    warningDays: number = DEFAULT_EXPIRY_WARNING_DAYS,
    now: Date = new Date(),
    maxLength = 250,
): string {
    const entries = items
        .filter((item): item is PantryItem & { expiry_date: string } => Boolean(item.expiry_date))
        .map(item => ({
            name: item.name.substring(0, 20),
            diff: getDaysUntilExpiry(item.expiry_date, now),
        }))
        .filter(item => item.diff <= warningDays)
        .sort((a, b) => a.diff - b.diff)
        .map(item => `${item.name}:${item.diff}`);

    if (!entries.length) return 'ok';

    let summary = '';
    for (const entry of entries) {
        const next = summary ? `${summary},${entry}` : entry;
        if (next.length > maxLength) {
            if (!summary) return entry.substring(0, maxLength);
            break;
        }
        summary = next;
    }

    return summary || 'ok';
}
