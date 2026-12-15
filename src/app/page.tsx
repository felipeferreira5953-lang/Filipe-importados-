import type { Metadata } from "next";
import HomeClient from "./HomeClient";
import { SITE_NAME, SITE_URL } from "@/lib/seo";

const TITLE =
  "Filipe Importados | Perfumes, eletrônicos e achados importados";
const DESCRIPTION =
  "Perfumes, eletrônicos, calçados e achados importados com preço justo. Pague com Pix aprovado na hora ou cartão em até 12x. Frete calculado pelo seu CEP.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: SITE_URL,
    siteName: SITE_NAME,
    locale: "pt_BR",
    type: "website",
    images: [
      {
        url: "/icons/icon-512.png",
        width: 512,
        height: 512,
        alt: "Filipe Importados",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: ["/icons/icon-512.png"],
  },
};

// Dados estruturados da loja (sem endereço/CNPJ inventados:
// é loja online, atendimento pelo WhatsApp).
const storeJsonLd = {
  "@context": "https://schema.org",
  "@type": "OnlineStore",
  name: SITE_NAME,
  url: SITE_URL,
  logo: `${SITE_URL}/icons/icon-512.png`,
  image: `${SITE_URL}/icons/icon-512.png`,
  description: DESCRIPTION,
  currenciesAccepted: "BRL",
  paymentAccepted: "Pix, Cartão de crédito",
  sameAs: [
    "https://www.tiktok.com/@panda.importsbr",
    "https://www.instagram.com/panda.imports.br/",
    "https://www.youtube.com/@panda.importsbr",
  ],
};

export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(storeJsonLd) }}
      />
      <HomeClient />
    </>
  );
}
