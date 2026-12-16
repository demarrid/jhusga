import { demoModeEnabled } from "@/lib/data-mode";

// Reviewed archive IDs and their first public listing day, in Baltimore time.
// Keep the exception limited to these files even if their titles change.
const releaseDates = [
    ["4e18a0b7-01c5-4f8f-b4e0-3a6ad8c63332", "2027-11-06"],
    ["d21bec18-d793-4f79-84dd-8ee084860b2c", "2027-11-11"],
    ["439d34b3-e529-4a6a-8625-eeebb1d225e4", "2027-12-07"],
] as const;

const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" });

export function unlistedIds(now = new Date()): string[] {
    if (demoModeEnabled()) return [];
    const today = calendar.format(now);
    return releaseDates.filter(([, date]) => today < date).map(([id]) => id);
}

export function listedOnly() {
    return { id: { notIn: unlistedIds() } };
}
