import type { NextConfig } from "next";

import { DOCUMENT_ALIASES } from "./lib/document-path";

const nextConfig: NextConfig = {
  // jhusga.org/bylaws is the short form of /documents/bylaws, the edition in
  // force (lib/document-path.ts). The mapping itself never changes, so the
  // redirect is permanent; the document behind the alias is what moves.
  redirects() {
    return DOCUMENT_ALIASES.map((alias) => ({
      source: `/${alias}`,
      destination: `/documents/${alias}`,
      permanent: true,
    }));
  },
};

export default nextConfig;
