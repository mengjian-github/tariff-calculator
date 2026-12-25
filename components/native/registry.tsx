import type { ComponentType } from "react";

import type { Route, SiteConfig } from "../../lib/site-config";

import type { PageContent } from "../../lib/content";

import ExamplesPage from "./ExamplesPage";
import HomePage from "./HomePage";
import ContactPage from "./ContactPage";
import CookiesPage from "./CookiesPage";
import HtsPage from "./HtsPage";
import DutyRatePage from "./DutyRatePage";
import LandedCostPage from "./LandedCostPage";
import ImportDutyCalculationPage from "./ImportDutyCalculationPage";
import PricingPage from "./PricingPage";
import PrivacyPage from "./PrivacyPage";
import RefundPage from "./RefundPage";
import TermsPage from "./TermsPage";

// AUTO-COMPOSED by the per-route native authoring pass — entries are
// merged per route from each accepted patch; hand edits are overwritten.
// An unregistered route renders the deterministic composition.

export type NativeRouteProps = {
  route: Route;
  content: PageContent;
  config: SiteConfig;
};

export const nativeRoutes: Record<string, ComponentType<NativeRouteProps>> = {
  "/": HomePage,
  "/contact/": ContactPage,
  "/cookies/": CookiesPage,
  "/examples/": ExamplesPage,
  "/hts/": HtsPage,
  "/import-duty-calculation/": ImportDutyCalculationPage,
  "/hts-code-duty-rate/": DutyRatePage,
  "/landed-cost-calculator/": LandedCostPage,
  "/pricing/": PricingPage,
  "/privacy/": PrivacyPage,
  "/refund/": RefundPage,
  "/terms/": TermsPage,
};

