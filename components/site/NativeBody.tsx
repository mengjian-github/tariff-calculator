// Every route of this site is a native page component registered in
// components/native/registry.ts, and each of them renders <html><body>…</body>
// </html> for PageRenderer to read (see PageRenderer: "No platform Sources
// strip … the site's own code adds each"). This wrapper is the single place
// that stamps what belongs to every page — it appears exactly once in the
// markup, under that one page component, so nothing can be duplicated.
//
// The owner's analytics tags (GA4, Clarity, GTM, the Cloudflare Web
// Analytics beacon, Plausible) load once, from the production build only:
// components/site/Analytics returns null on the server and appends each
// configured tag to <head> in the browser.
import { Analytics } from "./Analytics";

export function NativeBody() {
  return <Analytics />;
}
