import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { publicMeetingText } from "../server/meeting-source";
import { meetingMarkdown } from "../app/documents/meeting/meeting-reader";

const row = { id: "4:1", speaker: "Example", text: "Here.", explicit: true, start: 2, end: 5 };
const file = {
    format: "sga.meeting.v1", id: "a".repeat(64), revision: 0, key: "private-token",
    minutes: { front: ["Minutes"], sections: [{ title: "Business", items: [
        { text: "Member answered.", entry: 1, sources: ["7"], children: [] },
    ] }] },
    prose: [{ ...row, id: "7", sources: ["4:1"] }],
    raw: [{ ...row, text: "Here. SSN 123-45-6789", privateNotes: "private-notes" }],
};

function read(input: unknown) {
    const bytes = Buffer.from(JSON.stringify(input));
    return publicMeetingText(bytes, createHash("sha256").update(bytes).digest("hex"));
}
const safe = read(file);
assert.ok(safe);
assert.doesNotMatch(safe, /private-|123-45-6789/);
assert.match(safe, /REDACTED/);
const parsed = JSON.parse(safe);
assert.match(meetingMarkdown(parsed, "minutes"), /Member answered/);
assert.match(meetingMarkdown(parsed, "prose"), /Example: Here/);
assert.equal(publicMeetingText(Buffer.from(safe), "0".repeat(64)), null);
assert.equal(read({ ...file, raw: [] }), null);
assert.equal(read({ ...file, prose: [{ ...file.prose[0], id: "8" }] }), null);
assert.equal(read({ ...file, prose: [{ ...file.prose[0], sources: ["7"] }] }), null);
assert.equal(read({ ...file, raw: [row, row] }), null);
console.log("Meeting file checks passed.");
