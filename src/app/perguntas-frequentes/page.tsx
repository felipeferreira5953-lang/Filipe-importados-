import type { Metadata } from "next";
import Link from "next/link";
import { STORE } from "@/lib/firebase";
import { SITE_NAME, SITE_URL } from "@/lib/seo";

const TITLE = `Perguntas frequentes | ${SITE_NAME}`;
const DESCRIPTION =
  "Como pagar (Pix ou cartão em até 12x), como o frete é calculado pelo CEP, prazo de entrega confirmado no WhatsApp e trocas na Filipe Importados.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/perguntas-frequentes" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: `${SITE_URL}/perguntas-frequentes`,
    siteName: SITE_NAME,
    locale: "pt_BR",
    type: "website",
    images: [{ url: "/icons/icon-512.png", alt: SITE_NAME }],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: ["/icons/icon-512.png"],
  },
};

const FAQS: { q: string; a: string }[] = [
  {
    q: "Como posso pagar?",
    a: "Você pode pagar com Pix, com aprovação na hora, ou com cartão de crédito em até 12x. No checkout você escolhe a forma de pagamento que preferir.",
  },
  {
    q: "Preciso criar conta ou informar CPF para comprar?",
    a: "Não. Você compra só com nome, WhatsApp e endereço de entrega. Se quiser, pode criar uma conta gratuita para salvar seus dados e acompanhar seus pedidos, mas é opcional.",
  },
  {
    q: "Como o frete é calculado?",
    a: "O frete é calculado pelo seu CEP no checkout, uma única vez por pedido. Alguns produtos têm frete grátis (aparece o selo \"Frete grátis\" no produto) e, se todos os itens do carrinho forem de frete grátis, você não paga frete. Produtos marcados como \"Frete a combinar\" têm o frete confirmado com você no WhatsApp depois da compra.",
  },
  {
    q: "Qual é o prazo de entrega?",
    a: "O prazo depende do produto e da sua cidade, por isso confirmamos o prazo no seu WhatsApp logo após a compra, junto com as informações do pedido. Não prometemos uma data fixa antes disso para não te passar uma informação errada.",
  },
  {
    q: "E se o produto chegar com defeito?",
    a: "Se o produto chegar com defeito, fale com a gente no WhatsApp assim que receber. A gente resolve com você: troca do produto ou devolução do valor, conforme o caso.",
  },
  {
    q: "Posso desistir da compra?",
    a: "Sim. Como a compra é feita pela internet, você tem o direito de arrependimento em até 7 dias corridos após o recebimento do produto, conforme o Código de Defesa do Consumidor. É só chamar no WhatsApp dentro desse prazo.",
  },
  {
    q: "Como acompanho meu pedido?",
    a: "Depois da compra, você recebe um código de pedido e pode consultar em \"Meus pedidos\" aqui na loja. Quando o envio tiver código de rastreio, ele aparece lá também. Qualquer dúvida, chama no WhatsApp.",
  },
  {
    q: "Como falo com a loja?",
    a: "Pelo WhatsApp, no botão \"Falar no WhatsApp\" no rodapé da loja. É por lá que confirmamos prazo, frete a combinar e qualquer dúvida sobre o seu pedido.",
  },
];

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map((f) => ({
    "@type": "Question",
    name: f.q,
    acceptedAnswer: { "@type": "Answer", text: f.a },
  })),
};

export default function FaqPage() {
  return (
    <div className="page-enter">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <p>
        <Link href="/">← Voltar para a loja</Link>
      </p>
      <h1 style={{ fontSize: "1.5rem", margin: "8px 0 4px" }}>
        Perguntas frequentes
      </h1>
      <p className="muted">
        Pagamento, frete, prazo e trocas na Filipe Importados — sem
        letra miúda.
      </p>
      {FAQS.map((f) => (
        <section key={f.q} style={{ marginTop: 20 }}>
          <h2 style={{ fontSize: "1.1rem", margin: "0 0 6px" }}>{f.q}</h2>
          <p className="muted" style={{ margin: 0 }}>
            {f.a}
          </p>
        </section>
      ))}
      {STORE.whatsapp ? (
        <p style={{ marginTop: 28 }}>
          <a
            className="social-button whatsapp-button"
            href={`https://wa.me/${STORE.whatsapp}`}
            target="_blank"
            rel="noreferrer"
          >
            Falar no WhatsApp
          </a>
        </p>
      ) : null}
    </div>
  );
}
