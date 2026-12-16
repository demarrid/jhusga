import assert from "node:assert/strict";
import { unlistedIds } from "../lib/document-listing";

delete process.env.JHUSGA_DATA_MODE;
const ids = (time: string) => unlistedIds(new Date(time));
const all = ids("2026-12-16T12:00Z");
assert.equal(new Set(all).size, 3);
assert.deepEqual(ids("2027-11-06T03:59Z"), all);
assert.deepEqual(ids("2027-11-06T04:00Z"), all.slice(1));
assert.deepEqual(ids("2027-11-11T05:00Z"), all.slice(2));
assert.deepEqual(ids("2027-12-07T05:00Z"), []);
