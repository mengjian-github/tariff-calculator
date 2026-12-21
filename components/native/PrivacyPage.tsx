import LegalProse from "./LegalProse";
import type { NativeRouteProps } from "./registry";

export default function PrivacyPage(props: NativeRouteProps) {
  return <LegalProse {...props} />;
}
