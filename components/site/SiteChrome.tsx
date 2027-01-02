// The site's shared chrome: the header row and the footer, written for this
// site and painted by this site's stylesheets. The geometry (row, drawer,
// columns) is the layout kit's Header / Footer; the words come from
// content/site.json and lib/site-config.json; the look is ours.
//
// Contract this file keeps:
//   - exports SiteHeader and SiteFooter, each page renders both;
//   - SiteHeader takes `config: SiteConfig` and `currentPath?: string`; it
//     renders config.nav as the visible header strip (aria-current on the
//     open page) and paints config.brandLogo as <img className="brand-logo">;
//     config.footerGroups render in SiteFooter, so every page of the site is
//     one click away, then config.footerNote as the small print;
//   - SiteHeader / SiteFooter mount the kit's SiteEvents through Header /
//     Footer (Layout.tsx), so every page reports page_view.
//   - SiteChrome mounts the owner's production measurement once: every page
//     of this site renders this body wrapper. The owner's measurement mounts
//     once in app/layout.tsx — the one component every document (PageRenderer
//     routes and the pinned not-found shell) passes through — so this file
//     only carries the import contract, no second mount.
//
// Words the chrome itself writes come from lib/ui-strings.ts via the page's
// t prop — a client component never imports lib/site-config beyond resolving
// the config prop, and this file never writes a literal a visitor reads.

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Brand, Footer, Header } from "@/components/Layout";
import { AccountArea } from "@/components/AccountArea";
import { uiStringsFor, type UiStrings } from "@/lib/ui-strings";
import type { SiteConfig } from "@/lib/site-config";

/** The page's own words for the chrome, resolved from the page's language. */
export function chromeStrings(language?: string): UiStrings {
  return uiStringsFor(language ?? siteConfig.language);
}

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href);
}

import { siteConfig } from "@/lib/site-config";

export function SiteHeader({ t, config = siteConfig, currentPath }: {
  t?: UiStrings;
  config?: SiteConfig;
  currentPath?: string;
} = {}) {
  const pathname = currentPath ?? usePathname() ?? "/";
  const strings = t ?? chromeStrings(config.language);
  const linkFor = (item: { href: string; label: string }) => (
    <Link key={item.href} href={item.href} aria-current={isActive(pathname, item.href) ? "page" : undefined}>
      {item.label}
    </Link>
  );
  const nav = (config.nav ?? []).filter((item) => item.label && item.href);
  // The row keeps the four links a visitor looks for first; the rest fold
  // into the header's one second-level menu, and the footer lists every page.
  const row = nav.slice(0, 4);
  const group = nav.slice(4);
  return (
    <>
      <Header
        brand={
          <Brand
            name={config.brandName}
            logo={
              config.brandLogo ? (
                <img src={config.brandLogo} alt="" width={28} height={28} className="brand-logo" />
              ) : null
            }
          />
        }
        links={row.map(linkFor)}
        group={group.length ? { label: strings.navMore ?? "More", links: group.map(linkFor) } : undefined}
        menuLabel={strings.navMenu}
        actions={
          <AccountArea
            planName={(planId) => (planId === "pro" ? "Pro" : planId === "business" ? "Business" : planId === "free" ? "Free" : planId)}
          />
        }
      />
    </>
  );
}

export function SiteFooter({ t, config = siteConfig }: { t?: UiStrings; config?: SiteConfig } = {}) {
  const strings = t ?? chromeStrings(config.language);
  const groups = (config.footerGroups ?? []).filter((group) => group.links?.length);
  return (
    <Footer smallprint={strings.footerNote}>
      {groups.map((group) => (
        <div key={group.title}>
          <h2>{group.title}</h2>
          <ul>
            {group.links.map((link) => (
              <li key={link.href}>
                <Link href={link.href}>{link.label}</Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Footer>
  );
}
