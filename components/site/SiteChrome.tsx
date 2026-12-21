// The site's shared chrome: the header row and the footer, written for this
// site and painted by this site's stylesheets. The geometry (row, drawer,
// columns) is the layout kit's Header / Footer; the words come from
// content/site.json and lib/site-config.json; the look is ours.
//
// Contract this file keeps:
//   - exports SiteHeader and SiteFooter, each page renders both;
//   - the brand is config.brandName + config.brandLogo on the left, the nav
//     (config.nav) grouped in the middle with aria-current on the open page,
//     the account control (<AccountArea /> from @/components/AccountArea) at
//     the right end of the same row, and the phone drawer one short list;
//   - config.footerGroups renders every group it names, so every page of the
//     site is one click away, then config.footerNote as the small print;
//   - SiteHeader / SiteFooter mount the kit's SiteEvents through Header /
//     Footer (Layout.tsx), so every page reports page_view.
//
// Words the chrome itself writes (menu button, nav labels' aria) come from
// lib/ui-strings.ts via the page's t prop — a client component never imports
// lib/site-config, and this file never writes a literal a visitor reads.

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AccountArea } from "@/components/AccountArea";
import { Brand, Footer, Header } from "@/components/Layout";
import { siteConfig } from "@/lib/site-config";
import { uiStringsFor, type UiStrings } from "@/lib/ui-strings";
import { Analytics } from "@/components/site/Analytics";

/** The page's own words for the chrome, resolved from the page's language. */
export function chromeStrings(language?: string): UiStrings {
  return uiStringsFor(language ?? siteConfig.language);
}

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href);
}

export function SiteHeader({ t }: { t?: UiStrings } = {}) {
  const pathname = usePathname() || "/";
  const strings = t ?? chromeStrings();
  const linkFor = (item: { href: string; label: string }) => (
    <Link key={item.href} href={item.href} aria-current={isActive(pathname, item.href) ? "page" : undefined}>
      {item.label}
    </Link>
  );
  const nav = siteConfig.nav.filter((item) => item.label && item.href);
  // The row keeps the four links a visitor looks for first; the rest fold
  // into the header's one second-level menu, and the footer lists every page.
  const row = nav.slice(0, 4);
  const group = nav.slice(4);
  return (
    <>
    <Analytics />
    <Header
      brand={
        <Brand
          name={siteConfig.brandName}
          logo={
            siteConfig.brandLogo ? (
              <img src={siteConfig.brandLogo} alt="" width={28} height={28} />
            ) : null
          }
        />
      }
      links={row.map(linkFor)}
      group={group.length ? { label: "More", links: group.map(linkFor) } : undefined}
      actions={<AccountArea />}
      menuLabel={strings.navMenu}
    />
    </>
  );
}

export function SiteFooter({ t }: { t?: UiStrings } = {}) {
  const strings = t ?? chromeStrings();
  const groups = (siteConfig.footerGroups ?? []).filter((group) => group.links?.length);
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
