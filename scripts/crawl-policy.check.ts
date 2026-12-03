import assert from "node:assert/strict";

import { disallowedForCrawlers } from "../lib/crawl-policy";

const refused = (path: string) => {
    const url = new URL(path, "https://example.org");
    return disallowedForCrawlers(url.pathname, url.searchParams);
};

// What robots.txt allows stays open.
for (const path of ["/", "/documents", "/documents?kind=bill", "/documents?archive=1&kind=minutes.senate",
    "/documents?utm_source=x", "/documents/bylaws", "/documents/bylaws?utm_source=x", "/about", "/discussion",
    "/api/cron/sync"]) {
    assert.equal(refused(path), false, path);
}

// What it disallows is refused.
for (const path of ["/documents?q=budget", "/documents?kind=bill&person=p1", "/documents?mode=ask",
    "/documents?sort=newest", "/documents?lineage=x", "/documents?role=author", "/documents?office=o1",
    "/documents/bylaws?version=latest", "/documents/bylaws?diff=1", "/documents/bylaws?returnTo=%2Fdocuments",
    "/documents/bylaws/compare", "/documents/bylaws/compare?from=a", "/documents/bylaws/version",
    "/documents/bylaws/version/default/read"]) {
    assert.equal(refused(path), true, path);
}

console.log("Crawl policy checks passed.");
