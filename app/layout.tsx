// The site's root layout. PageRenderer owns each route's <html>/<body> and
// mounts this layout inside them; the pinned not-found shell does the same —
// so this is the one component every rendered document passes through, and
// the one place the owner's production measurement mounts (Analytics renders
// null and appends its tags in a useEffect, production build only).
import type { ReactNode } from "react";
import { Analytics } from "@/components/site/Analytics";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Analytics />
      {children}
    </>
  );
}
