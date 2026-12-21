# Filipe Importados — versão pública

Loja pública da **Filipe Importados** (com i): produtos do fornecedor do
Paraguai vendidos no Brasil. Frete calculado pelo CEP no checkout
(tabela por região do lojista, ou frete real dos Correios via Melhor
Envio quando configurado; produtos do Paraguai têm frete grátis).
Sem conta de cliente — no checkout o cliente informa só nome,
WhatsApp e endereço de entrega (sem CPF).

**Pagamento nesta versão: InfinitePay AUTOMÁTICO (Checkout Integrado),
com Pix manual como fallback.**
Depois de fechar o pedido, o cliente é levado para a página segura da
InfinitePay e paga com **Pix (sem taxa, cai na hora)** ou **cartão em até
12x**. A loja confirma o pagamento sozinha: a InfinitePay avisa pelo
webhook e o cliente volta para a página do pedido, onde a confirmação é
checada de novo na API da InfinitePay — o pedido só vira
"Pagamento confirmado" quando a InfinitePay responder `paid: true`.
O webhook não tem assinatura, por isso a loja nunca confia só nele.

Se o InfinitePay não estiver configurado (sem `INFINITE_PAY_HANDLE`), o
checkout cai no **Pix manual**: o cliente paga com a chave Pix do lojista,
marca "Já paguei" (pode informar o comprovante) e avisa o lojista no
WhatsApp. O lojista confirma o pagamento na área do lojista. Nesse modo a
loja **não confirma o pagamento sozinha no banco**. Para ativar o
automático, ver "Pagamento automático (InfinitePay)" abaixo. O Mercado
Pago ficou só como alternativa futura — ver `TODO_MERCADO_PAGO.md`.

**Catálogo começa VAZIO (0 produtos).** O lojista cadastra os primeiros
produtos na área do lojista.

## O que a loja tem

- Vitrine com busca e categorias, carrinho, checkout sem conta
- Página do produto com **avaliações de clientes** (estrelas,
  comentários e selo "Compra verificada"); a vitrine mostra só foto,
  nome e preço de cada produto
- Página do pedido com QR Code Pix e código Pix "copia e cola"
- **Meus pedidos**: o cliente digita WhatsApp + código do pedido
  (ex.: `FI-1234`) e vê só os pedidos dele
- **Área do lojista** (link no rodapé, senha via variável de ambiente):
  - Aba **Produtos**: cadastrar ao vivo (foto por URL, nome, preço,
    categoria, estoque, frete grátis ou frete a combinar, tamanhos /
    opções — ex.: sapato 34, 35, 36 — e — só para produtos de
    marketplace — peso e dimensões para o frete real dos Correios),
    editar e excluir. Também dá para **enviar a
    foto do celular**: o botão "Enviar foto do celular" comprime a foto
    (no máximo 1200px, JPEG) e sobe para o Postimages, sem
    precisar colar link nenhum — ver "Fotos dos produtos" abaixo
  - Aba **Pedidos**: confirmar pagamento, mudar status, falar com o
    cliente no WhatsApp
  - Aba **Avaliações**: ver todas as avaliações e excluir as
    ofensivas ou falsas
- Cores branca e azul (fundo branco, detalhes azul-claro, botões e preços
  em azul forte `#0b5ed7`; modo escuro azul-marinho)
- Link da Shopee nas informações da loja
- Prazo de entrega: **confirmado no WhatsApp do cliente após a
  compra** — o Felipe sabe o prazo quando paga o fornecedor e
  repassa direto no WhatsApp do cliente (a loja não promete data
  fixa no checkout)

## Tecnologias (tudo no plano grátis)

- Next.js 14 (App Router, TypeScript) + React
- Firebase / Firestore (banco de dados) — coleções `products` e `orders`
- Vercel Hobby (hospedagem grátis)

## 1. Criar o projeto no Firebase

1. Acesse [console.firebase.google.com](https://console.firebase.google.com)
   e crie um projeto (nome sugerido: `filipe-importados`).
2. Em **Build > Firestore Database**, clique em **Criar banco de dados**,
   escolha o modo de produção e a região mais próxima (ex.:
   `southamerica-east1`).
3. Em **Regras** (Rules), cole o conteúdo do arquivo `firestore.rules`
   deste projeto e clique em **Publicar**.
4. Em **Configurações do projeto > Seus apps**, crie um app **Web**
   (nome: `filipe-importados`) e copie as chaves `apiKey`,
   `authDomain`, `projectId`, `storageBucket`, `messagingSenderId` e
   `appId`. São elas que vão para as variáveis `NEXT_PUBLIC_FIREBASE_*`.

## Fotos dos produtos (botão "Enviar foto do celular", via Postimages)

Na área do lojista, o botão **"Enviar foto do celular"** sobe a foto
direto para o Postimages — não precisa colar link de foto nem criar
conta. A foto é comprimida no navegador antes de subir (no máximo
1200px no lado maior, JPEG qualidade 0.8) e fica leve. O Postimages
foi escolhido porque o Firebase Storage exige conta de faturamento
(plano Blaze, pago) e a loja está no plano gratuito, sem orçamento.
Antes foi usado o ImgBB, mas os uploads dele pararam de funcionar em
2026-12-07 (erro "Internal upload error" em todos os caminhos: API,
site e celular). Antes do ImgBB foi tentado o Imgur, mas o registro
de app no Imgur falhou (a página de registro redireciona para a home
do Imgur, sem gerar Client ID).

Não precisa configurar nenhuma variável de ambiente para a foto
funcionar. Ao cadastrar um produto, escolha a foto do celular,
aguarde "Enviando foto..." e a prévia aparece no formulário. O campo
de URL continua existindo para quem preferir colar um link de imagem.
As fotos enviadas nunca expiram por inatividade no Postimages.

## Notificações push (sininho)

No topo da loja tem um sininho **"Avisos"**. O cliente toca nele,
permite as notificações e passa a receber um aviso no celular ou no
computador quando um produto entra em promoção — mesmo com a loja
fechada. É o Web Push, grátis e sem serviço pago: a inscrição do
navegador fica salva no Firestore (coleção `pushSubscriptions`, só
endpoint + chaves, nenhum dado pessoal) e o envio é feito pelo
pacote `web-push` na rota `/api/push/notify`.

Quando o vigia de preços baixa o preço de um produto na loja, ele
chama essa rota sozinho e todo mundo com o sininho ativo é avisado
("Promoção na Filipe Importados — {produto} de R$ X por R$ Y").
Altas de preço não geram notificação.

Para funcionar, configure na Vercel as variáveis
`NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e
`PUSH_NOTIFY_SECRET` (chaves geradas com
`npx web-push generate-vapid-keys`; o segredo é uma string aleatória
longa). Sem a chave pública, o sino nem aparece. Sem o segredo
correto, a rota de envio responde 401.

Limitação: no iPhone a notificação só chega se a loja estiver
instalada na tela inicial (iOS 16.4+). No Android e no computador
funciona direto no navegador.

## Avaliações de produtos

Cada produto tem uma página própria (`/produto/[id]`) com a média
de estrelas, a lista de avaliações e um formulário para o cliente
avaliar (nome, nota de 1 a 5 e comentário; o WhatsApp é opcional).
Na vitrine, cada cartão mostra só a foto, o nome e o preço; a média e
a quantidade de avaliações ficam na página do produto.

Se o cliente informar o WhatsApp de um pedido com pagamento
confirmado deste produto, a avaliação ganha o selo **"Compra
verificada ✓"** (a rota `/api/reviews/submit` confere o pedido
antes de salvar). O mesmo WhatsApp só tem uma avaliação por
produto — avaliar de novo atualiza a anterior. Na área do lojista,
a aba **"Avaliações"** lista todas, com o selo, e permite excluir
avaliações ofensivas ou falsas (rota `/api/admin/delete-review`,
com a senha do admin).

As avaliações ficam na coleção `reviews` do Firestore (regras
publicadas em `firestore.rules`). Avaliações começam vazias —
nunca inventar avaliação falsa: as estrelas só aparecem quando
clientes reais avaliarem.

## Pagamento automático (InfinitePay)

1. Crie a conta do lojista na InfinitePay (aceita CPF) em
   [infinitepay.io](https://www.infinitepay.io).
2. No app / conta web, em **Configurações do Checkout**, ligue
   **"Habilitar checkout integrado"**.
3. Na mesma tela, crie uma **API Key** (começa com `inchk_`, aparece
   uma só vez — guarde em local seguro). Anote também a sua
   **InfiniteTag** (o handle é ela sem o `$`).
4. Configure no `.env.local` (e na Vercel, como **Secret**):
   ```env
   INFINITE_PAY_HANDLE=sua-tag-sem-o-cifrão
   INFINITE_PAY_API_KEY=inchk_...
   ```
   Sem `INFINITE_PAY_HANDLE` a loja continua no Pix manual (fallback).
   A API Key é opcional para o link básico, mas obrigatória para as
   opções do checkout (pagamento único, etc.).
5. Faça o redeploy. O plano de recebimento (na hora / 1 dia útil) é o
   da sua conta InfinitePay — não é definido por pedido. Taxas a
   confirmar no app: Pix 0% (cai na hora); cartão até 12x com as taxas
   do plano da conta (à vista em 1 dia útil ~4,20%, na hora ~5,49%).
6. Fluxo: checkout cria o pedido → a loja cria o link na InfinitePay
   → o cliente paga na página da InfinitePay → volta para
   `/pedido/FI-XXXX?retorno=infinitepay` (a página confere o pagamento
   na API) e a InfinitePay também avisa pelo webhook
   `/api/infinitepay/webhook` (o pedido só é liberado com `paid: true`).

> Não há ambiente de testes na InfinitePay: o teste é uma compra real
> de R$ 1,00, com estorno depois no app da InfinitePay.

## Frete por CEP (tabela do lojista, por tamanho e região)

O frete NÃO é o frete exato da Shopee — não existe conexão para isso.
É uma tabela do lojista, por tamanho (P/M/G) e região, guardada no
Firestore (coleção `settings`, documento `freight`) e editável na
área do lojista, aba **Frete**. O frete cobrado é o do MAIOR produto
do pedido. Valores iniciais (frete real da Shopee consultado em
07/12/2026, Entrega Padrão sem cupom, com margem): Pequeno —
Nordeste R$ 16, Sudeste R$ 10, Sul R$ 12, Centro-Oeste R$ 15, Norte
R$ 24; Médio — Nordeste R$ 25, Sudeste R$ 12, Sul R$ 18,
Centro-Oeste R$ 25, Norte R$ 36; Grande — Nordeste R$ 44, Sudeste
R$ 28, Sul R$ 33, Centro-Oeste R$ 42, Norte R$ 64.

O tamanho é detectado sozinho no cadastro do produto, pelo peso e
pelas medidas: pequeno até 0,5 kg e 25 cm no maior lado; médio até
2 kg e 45 cm; grande acima disso. O lojista pode mudar o tamanho no
campo "Tamanho" se quiser.

No checkout o cliente digita o CEP; a loja consulta o ViaCEP
(gratuito, sem chave) para descobrir a cidade/UF, acha a região e
soma o frete da tabela ao total do pedido. Se o ViaCEP falhar, o
cliente escolhe o estado manualmente. O pedido guarda CEP, UF,
região e o valor do frete; o total (produtos + frete) é o que vai
para o InfinitePay (o frete vai como um item) e para o Pix manual.
As regras do Firestore para `settings` estão em `firestore.rules`
— publique-as junto quando mudar as regras.

### Frete real dos Correios (Melhor Envio) — opcional

Para produtos de marketplace (que pagam frete), a loja pode cotar o
frete REAL dos Correios (PAC e SEDEX) em vez da tabela. Para isso
precisa de 3 coisas, e **sem elas nada muda — o frete continua
sendo o da tabela**:

1. **Peso e dimensões de cada produto** — no cadastro do produto,
   na área do lojista: peso (kg), comprimento, largura e altura
   (cm). Produtos do Paraguai (frete grátis) não precisam.
2. **CEP de origem** — na aba **Frete** da área do lojista: o CEP
   de onde o pacote sai.
3. **Token do Melhor Envio** — crie a conta grátis em
   [melhorenvio.com.br](https://www.melhorenvio.com.br), vá em
   **Meus tokens** e crie um token de **produção**. Configure na
   Vercel como variável de ambiente (Secret, servidor):
   ```env
   MELHOR_ENVIO_TOKEN=seu-token-de-producao
   ```
   e faça o redeploy. A consulta é gratuita; o token nunca vai
   para o navegador do cliente (só a rota do servidor o usa).

Com tudo configurado, ao digitar o CEP o cliente vê as opções
reais (ex.: "Correios PAC — R$ 18,90 · 5 dias úteis") e escolhe
uma; o pedido guarda o valor e o nome do serviço escolhido. Se o
Melhor Envio falhar, a loja cai para a tabela sem travar o
checkout. O pacote cotado é um só: peso total somado e a maior
medida de cada dimensão entre os produtos — com vários produtos o
frete real pode sair um pouco maior que a cotação.

## 2. Configurar as variáveis de ambiente

Copie o arquivo de exemplo e preencha com os seus dados:

```bash
cp .env.example .env.local
```

Preencha no `.env.local`:

| Variável | O que é |
| --- | --- |
| `NEXT_PUBLIC_FIREBASE_API_KEY` etc. | Chaves do app Web do Firebase (passo 1) |
| `NEXT_PUBLIC_PIX_KEY` | Sua chave Pix (CPF, e-mail, telefone ou aleatória) |
| `NEXT_PUBLIC_PIX_KEY_TYPE` | `CPF`, `CNPJ`, `email`, `telefone` ou `aleatoria` |
| `NEXT_PUBLIC_PIX_RECEIVER_NAME` | Nome no Pix (máx. 25 caracteres) |
| `NEXT_PUBLIC_STORE_WHATSAPP` | Seu WhatsApp só com números, com DDI (ex.: `5581999999999`) |
| `NEXT_PUBLIC_SHOPEE_URL` | Link da sua loja na Shopee |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Chave pública VAPID do sininho de notificações (navegador) |
| `VAPID_PRIVATE_KEY` | Chave privada VAPID do sininho (servidor, Secret) |
| `PUSH_NOTIFY_SECRET` | Segredo do vigia de preços para chamar /api/push/notify (servidor, Secret) |
| `INFINITE_PAY_HANDLE` | InfiniteTag do lojista sem o `$` (pagamento automático; servidor) |
| `INFINITE_PAY_API_KEY` | Chave do Checkout Integrado da InfinitePay, começa com `inchk_` (servidor, Secret) |
| `MELHOR_ENVIO_TOKEN` | Token de produção do Melhor Envio para cotar o frete real dos Correios (opcional; servidor, Secret — sem ele, o frete é o da tabela) |
| `LOJINHAS_ADMIN_SECRET` | Secret compartilhado com o Worker das lojinhas (mesmo valor do `ADMIN_SHARED_SECRET` do Worker); sem ele, pagamento de lojinha confirmado NÃO é liberado no Worker (servidor, Secret) |
| `LOJINHAS_API_URL` | Base do Worker das lojinhas no servidor (opcional; padrão `https://lojinhas-filipeimportados.felipeferreira5953.workers.dev`) |
| `NEXT_PUBLIC_LOJINHAS_API_URL` | Base pública do Worker das lojinhas no navegador/painel do lojista (opcional; mesmo padrão acima) |
| `ADMIN_PASSWORD` | Senha da área do lojista (escolha uma senha forte) |

> **Nunca** commite o `.env.local` nem cole senhas/chaves em mensagens ou
> em prints. O `.gitignore` já bloqueia arquivos `.env*`.

## 3. Subir o código para o GitHub

```bash
git init
git add .
git commit -m "Loja Filipe Importados — versão pública (Pix manual)"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/filipe-importados.git
git push -u origin main
```

> O repositório **não pode estar vazio**: é preciso ter feito pelo menos
> um commit com o código (foi esse o erro "repository does not contain
> the requested branch" na Vercel — o repositório ligado estava vazio).

## 4. Conectar na Vercel (plano grátis)

1. Acesse [vercel.com](https://vercel.com) e entre com a sua conta.
2. Clique em **Add New > Project** e escolha o repositório
   `filipe-importados` do GitHub.
3. Em **Vercel Team**, escolha o seu time pessoal (ex.: `filipe achados`)
   no plano **Hobby** (grátis). **Não** crie um Team novo nem escolha o
   plano **Pro** — o Pro é pago (cerca de US$ 20/mês por usuário) e o
   Pro Trial só é grátis por 14 dias.
4. Em **Project Name**, digite exatamente (tudo minúsculo, sem hífen no
   final):
   ```
   filipe-importados
   ```
5. Em **Environment Variables**, adicione **todas** as variáveis do
   `.env.example` com os mesmos valores do seu `.env.local`
   (inclusive `ADMIN_PASSWORD`).
6. Clique em **Deploy** e aguarde. Ao final, a Vercel mostra o link
   público da loja (algo como
   `https://filipe-importados.vercel.app`).

## 5. Testar uma compra

1. Abra a loja pública, entre na **Área do lojista** (link no rodapé),
   faça login com a senha do `ADMIN_PASSWORD` e cadastre 1 produto de
   teste (foto, nome, preço, categoria, estoque).
2. Na vitrine, toque no produto para abrir a página dele, adicione-o ao carrinho e finalize a compra com
   nome, WhatsApp e endereço de teste.
3. O checkout tenta criar o pagamento no InfinitePay e leva você para
   a página da InfinitePay: pague com **Pix** (ou cartão) e volte para
   a página do pedido — ela mostra "Confirmando pagamento..." e depois
   "Pagamento confirmado!". Confira também na aba **Pedidos** da área
   do lojista se o pedido virou "Pagamento confirmado".
4. Se o InfinitePay não estiver configurado, a página do pedido mostra
   o QR Code Pix manual e o código "copia e cola": toque em
   **Já paguei** e avise no WhatsApp; na área do lojista, aba
   **Pedidos**, confirme o pagamento e mude o status.
5. Em **Meus pedidos**, digite o WhatsApp e o código do pedido
   (ex.: `FI-1234`) e confira se aparece só aquele pedido.
6. Se tudo funcionar, exclua o produto e o pedido de teste e cadastre os
   produtos reais.

> Teste do InfinitePay: não há ambiente de testes — faça uma compra
> real de **R$ 1,00** (produto de teste com esse preço), confira se o
> webhook e a volta do cliente marcam o pedido como pago, e depois
> estorne o pagamento no app da InfinitePay.

## Rodar localmente (opcional)

```bash
npm install
npm run dev
# abra http://localhost:3000
```

Para validar a build de produção antes de subir:

```bash
npm run build
npm start
```

## Segurança — leia com atenção

- A senha do lojista fica só na variável `ADMIN_PASSWORD` (servidor).
  O login é feito pela rota `/api/admin/login`, que grava um cookie
  `httpOnly` de 12 horas. Não é um sistema de autenticação forte.
- As regras do `firestore.rules` são de um **MVP simples**: leitura
  pública de produtos, criação de pedidos sem login e escrita liberada
  para o lojista. Quando a loja crescer, restrinja a escrita com
  Firebase Auth (ou Cloud Functions + Admin SDK) — ver o comentário no
  próprio arquivo `firestore.rules`. O botão de foto usa o Postimages
  (sem conta e sem chave) — a foto enviada fica pública no
  Postimages, como qualquer foto hospedada lá.
- As chaves do InfinitePay (`INFINITE_PAY_HANDLE`,
  `INFINITE_PAY_API_KEY`) são variáveis de **servidor** e nunca vão
  para o navegador. A API Key (`inchk_...`) só é usada nas rotas
  `/api/infinitepay/*` e nunca aparece em logs ou respostas. O webhook
  da InfinitePay **não tem assinatura**: por isso a loja sempre
  confirma cada aviso em `/payment_check` (`paid: true`) antes de
  liberar o pedido.
- Não colete CPF do cliente: o checkout não pede CPF, conforme o Felipe
  definiu.

## Estrutura do projeto

```
src/
  app/
    page.tsx              # vitrine (busca, categorias)
    carrinho/page.tsx     # carrinho + checkout
    pedido/[code]/page.tsx # confirmação + Pix manual + "Já paguei"
    meus-pedidos/page.tsx # WhatsApp + código do pedido
    admin/page.tsx        # área do lojista (Produtos / Pedidos)
    api/admin/            # login / check / logout do lojista
    api/infinitepay/      # create-link / webhook / check (InfinitePay)
    api/freight/quote/    # cotação de frete (Melhor Envio ou tabela)
  lib/
    firebase.ts  types.ts  format.ts  pix.ts  cart.tsx  uploadPhoto.ts
    infinitepay.ts        # Checkout Integrado (só servidor)
firestore.rules  .env.example  TODO_MERCADO_PAGO.md
```
