import LegalProse from "./LegalProse";
import type { NativeRouteProps } from "./registry";

export default function TermsPage(props: NativeRouteProps) {
  return <LegalProse {...props} />;
}
