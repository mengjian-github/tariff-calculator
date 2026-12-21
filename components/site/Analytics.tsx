import Script from "next/script";
import config from "@/lib/site-config.json";

const tags = (config as { analyticsTags?: { clarity?: string; gtm?: string; plausible?: { src?: string; domain?: string } } }).analyticsTags;

export function Analytics() {
  if (!tags) return null;
  return (
    <>
      {tags.plausible?.src && (
        <Script defer data-domain={tags.plausible.domain} src={tags.plausible.src} />
      )}
      {tags.clarity && (
        <Script id="ms-clarity" strategy="afterInteractive" dangerouslySetInnerHTML={{
          __html: `(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${tags.clarity}");`
        }} />
      )}
      {tags.gtm && (
        <Script id="gtm" strategy="afterInteractive" dangerouslySetInnerHTML={{
          __html: `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${tags.gtm}');`
        }} />
      )}
    </>
  );
}
