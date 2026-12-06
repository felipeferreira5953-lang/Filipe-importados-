# TODO — Mercado Pago (alternativa futura, NÃO implementado)

> Em 2026-12-06 o Felipe escolheu o **InfinitePay** como pagamento
> automático da loja (Pix 0% + cartão em até 12x, aceita CPF) e o
> Mercado Pago foi preterido. A implementação do InfinitePay está em
> `src/lib/infinitepay.ts` e nas rotas `src/app/api/infinitepay/*`.
> Este arquivo fica só como referência, caso o Mercado Pago vire a
> escolha no futuro.

O Felipe pediu para **esquecer o Mercado Pago por agora**. Esta versão usa
**InfinitePay automático** e, como fallback, **Pix manual**: o cliente paga com a chave Pix do lojista, marca
"Já paguei" e o lojista confirma o pagamento na área do lojista.

Quando ele decidir ativar o Mercado Pago (recebimento na hora, Pix + cartão
parcelado), estes são os passos — sem mexer no resto da loja:

## 1. Conta Mercado Pago
- Criar a conta com CPF, maior de 18 anos, conta bancária no próprio nome.
- Ativar o plano de recebimento **na hora** (vendedor novo pode levar cerca
  de 7 dias para liberar).
- Sem mensalidade; só taxa por venda (Pix ~0,99%, cartão ~4,99% na hora,
  parcelado até 6x recomendado — confirmar as taxas vigentes no site).

## 2. Credenciais (nunca commitar)
Adicionar no `.env.local` e na Vercel (Environment Variables):
```env
MERCADO_PAGO_ACCESS_TOKEN=
NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY=
```

## 3. Pontos de integração no código
- `src/app/carrinho/page.tsx` — no checkout, além de criar o pedido no
  Firestore, criar a preferência / pagamento no Mercado Pago.
- `src/app/pedido/[code]/page.tsx` — mostrar o QR Code / link do Mercado
  Pago no lugar do (ou junto com o) Pix manual, quando o pagamento for
  criado lá.
- Nova rota `src/app/api/mercado-pago/webhook/route.ts` — receber o webhook
  do Mercado Pago e, quando o pagamento for aprovado, atualizar o pedido
  no Firestore para `pagamento_confirmado` (validando a assinatura do
  webhook e o `external_reference` = código do pedido, ex.: FI-1234).
- `src/lib/pix.ts` — manter o Pix manual como alternativa, ou remover
  quando o Mercado Pago estiver 100% ativo.
- `README.md` — atualizar a seção de pagamento e o teste de compra.

## 4. Teste
- Fazer uma compra de teste com Pix e uma com cartão (ambiente de testes
  do Mercado Pago primeiro), confirmar que o webhook atualiza o pedido
  e que o dinheiro cai na conta do lojista no prazo do plano escolhido.
