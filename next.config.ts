import type { NextConfig } from "next";

import { DOCUMENT_ALIASES } from "./lib/document-path";

const nextConfig: NextConfig = {
  // sgaarchives.org/bylaws is the short form of /documents/bylaws, the edition in
  // force (lib/document-path.ts). The mapping itself never changes, so the
  // redirect is permanent; the document behind the alias is what moves.
  redirects() {
    return [
      ...DOCUMENT_ALIASES.map((alias) => ({
        source: `/${alias}`,
        destination: `/documents/${alias}`,
        permanent: true,
      })),
      // A trailing backslash, as in /discussion%5C from a mangled link,
      // matches no app route, and the production launcher then looks for a
      // pages-router module and answers 500. Send it to the address without
      // the backslash. A literal backslash is normalized before this; only the
      // encoded one gets this far.
      {
        source: "/:path(.*)%5C",
        destination: "/:path",
        permanent: true,
      },
      // The site moved from jhusga.org to sgaarchives.org. Old links keep
      // working: every path and query goes to the same page on the new
      // domain, and www goes to the bare domain.
      {
        source: "/:path*",
        has: [{ type: "host", value: "(?:www\\.)?jhusga\\.org" }],
        destination: "https://sgaarchives.org/:path*",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "www\\.sgaarchives\\.org" }],
        destination: "https://sgaarchives.org/:path*",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "fun\\.jhusga\\.org" }],
        destination: "https://fun.sgaarchives.org/:path*",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
