import assert from "node:assert/strict";

import { DEFAULT_VERSION, parseVersionRoute, versionQuery, versionRoutePath } from "../lib/version-route";

// Every query the version route used to read maps to its own cacheable path.
assert.equal(versionRoutePath("bylaws", "v1", null), "/documents/bylaws/version/v1/read");
assert.equal(versionRoutePath("bylaws", "latest", null), "/documents/bylaws/version/latest/read");
assert.equal(versionRoutePath("bylaws", null, "1"), `/documents/bylaws/version/${DEFAULT_VERSION}/history`);
assert.equal(versionRoutePath("bylaws", "", "1"), `/documents/bylaws/version/${DEFAULT_VERSION}/history`, "an empty version is the default");
assert.equal(versionRoutePath("bylaws", "v1", "0"), "/documents/bylaws/version/v1/read", "only diff=1 opens history");
assert.equal(versionRoutePath("bylaws", "a/b", null), "/documents/bylaws/version/a%2Fb/read", "a version cannot add path segments");

assert.deepEqual(parseVersionRoute("v1", "read"), { version: "v1", comparing: false });
assert.deepEqual(parseVersionRoute(DEFAULT_VERSION, "history"), { version: undefined, comparing: true });
assert.equal(parseVersionRoute("v1", "anything"), null);

// A non-canonical address redirects with the same choice.
assert.equal(versionQuery({ version: "v1", comparing: true }), "version=v1&diff=1");
assert.equal(versionQuery({ comparing: false }), "");
for (const [version, diff] of [["v1", null], [null, "1"], ["latest", "1"]] as const) {
    const [, , , , segment, mode] = versionRoutePath("x", version, diff).split("/");
    const view = parseVersionRoute(decodeURIComponent(segment!), mode!)!;
    assert.equal(versionRoutePath("x", view.version ?? null, view.comparing ? "1" : null), versionRoutePath("x", version, diff), "round trip");
}

console.log("Version route checks passed.");
