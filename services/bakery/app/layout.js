import "./globals.css";
import {street} from "./location.mjs";

const siteUrl = "https://velvetpawbakery.com";
const description = "Homemade baked goods by Taylor Driver in Westchase, Florida. Order for pickup in Tampa. Contact Taylor in advance for other arrangements.";
const logo = {
  "@type": "ImageObject",
  url: `${siteUrl}/logo-circle.png`,
  width: 1024,
  height: 1024,
};
const websiteJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${siteUrl}/#website`,
      name: "Velvet Paw Bakery",
      url: siteUrl,
      publisher: { "@id": `${siteUrl}/#organization` },
    },
    {
      "@type": "Organization",
      "@id": `${siteUrl}/#organization`,
      name: "Velvet Paw Bakery",
      url: siteUrl,
      logo,
      description,
      email: "tay@velvetpawbakery.com",
      telephone: "+17276677911",
      areaServed: "Westchase, Florida",
      address: {
        "@type": "PostalAddress",
        streetAddress: street,
        addressLocality: "Tampa",
        addressRegion: "FL",
        postalCode: "33626",
        addressCountry: "US",
      },
      sameAs: [
        "https://www.instagram.com/velvetpawbakery/",
        "https://www.tiktok.com/@velvetpawbakery",
      ],
      contactPoint: {
        "@type": "ContactPoint",
        name: "Taylor Driver",
        contactType: "Customer inquiries",
        email: "tay@velvetpawbakery.com",
        telephone: "+17276677911",
      },
    },
  ],
};

export const metadata = {
  manifest: "/manifest.webmanifest",
  metadataBase: new URL(siteUrl),
  title: "Velvet Paw Bakery",
  description,
  alternates: { canonical: `${siteUrl}/` },
  icons: {
    icon: { url: "/favicon.png", type: "image/png", sizes: "96x96" },
    shortcut: "/favicon.png",
    apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
  },
  openGraph: {
    title: "Velvet Paw Bakery",
    description,
    url: `${siteUrl}/`,
    siteName: "Velvet Paw Bakery",
    type: "website",
    images: [{ url: "/logo-circle.png", width: 1024, height: 1024, alt: "Velvet Paw Bakery logo" }],
  },
  twitter: {
    card: "summary",
    title: "Velvet Paw Bakery",
    description,
    images: ["/logo-circle.png"],
  },
  robots: { index: true, follow: true },
};

export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd).replace(/</g, "\\u003c") }} />
        {children}
      </body>
    </html>
  );
}
