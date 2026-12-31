# Proteside para Medusa

[English](../README.md) · [Español](README.es.md)

**Instalação:** `npm install @proteside/medusa`, ou baixe o pacote anexado à [versão mais recente](https://github.com/proteside-app/proteside-medusa/releases/latest). Este repositório é publicado pela equipe Proteside só para download; ele não aceita contribuições. Dúvidas: [team@proteside.com](mailto:team@proteside.com).

Plugin do Medusa que carrega a proteção client-side do [Proteside](https://proteside.com) nas páginas de
pagamento da sua vitrine, usando a chave pública do SDK da sua conta Proteside. O Proteside monitora o
checkout no navegador do cliente contra e-skimming (Magecart), adulteração de pagamento (Pix, cartão,
cripto), injeção de scripts maliciosos, sequestro de formulários e sobreposição de tela. Ele ajuda a
atender os requisitos 6.4.3 e 11.6.1 do PCI DSS 4.0; o plugin sozinho não torna a loja conforme, o que
é avaliado pelo seu adquirente ou QSA.

Veja como funciona o golpe do QR Code Pix na loja virtual:

[![Golpe do QR Code Pix na loja virtual: como funciona](https://img.youtube.com/vi/nsJxGjpvqLo/hqdefault.jpg)](https://www.youtube.com/watch?v=nsJxGjpvqLo)

## Como funciona

O Medusa é headless: a vitrine é um app separado (Next.js no starter oficial). O plugin tem duas partes.

**No servidor Medusa (este pacote)**

- Uma página no admin em **Configurações → Proteside** para colar a chave do SDK e escolher as páginas.
- Um módulo que guarda as configurações e o status da assinatura no seu banco. O status é verificado
  com o Proteside quando você salva, quando clica em **Verificar status** e por um job agendado (a cada
  6, 12 ou 24 horas). Nunca durante uma requisição da vitrine.
- Uma rota da loja, `GET /store/proteside/snippet`, que devolve o script inline pronto.

**Na vitrine (poucas linhas que você adiciona)**

- Um único `<script>` inline, impresso como primeiro item do `<head>` do layout raiz. Ele contém:
  1. o **bootstrapper** (embutido no plugin, versão em `bootstrapper/VERSION`), com as suas regras de
     bloqueio ativas e os containers GTM permitidos quando "Embutir regras de bloqueio" está ligado;
  2. um pequeno **carregador** que insere o `shield.js` (o SDK, assíncrono) só quando o caminho bate com
     as páginas escolhidas, no primeiro carregamento ou depois de uma navegação interna. Entre páginas
     escolhidas, ele chama `Proteside.pageChanged(caminho)`.

O bootstrapper roda em toda página que imprime a tag. Ele só registra e intercepta APIs do navegador;
não envia nada e não conta visualizações. Ele precisa estar lá desde a primeira página porque uma
vitrine Next.js chega ao checkout a partir do carrinho sem carregar um novo documento. As visualizações
são contadas pelo SDK, que só carrega nas páginas escolhidas.

## Requisitos

- Medusa **2.22** ou mais novo (testado no 2.22.7 e no 2.25.8) e Node.js 22.
- Uma vitrine em que você possa editar o `<head>` raiz: o starter Next.js oficial (testado com Next.js
  15.3 e 16.5, React 19) ou qualquer outro framework.
- Uma conta Proteside. A chave do SDK fica no dashboard em **Configurações → Páginas e Domínios**.

## Instalação

### 1. Instale o plugin no servidor Medusa

```bash
npm install @proteside/medusa
```

Em `medusa-config.ts`:

```ts
module.exports = defineConfig({
  // …
  plugins: [
    {
      resolve: "@proteside/medusa",
      options: {
        // opcional: URL da vitrine enviada ao Proteside quando o campo do admin está vazio
        storefrontUrl: "https://loja.exemplo.com.br",
      },
    },
  ],
})
```

Rode a migração e reinicie o Medusa:

```bash
npx medusa db:migrate
```

### 2. Ative no admin

Abra **Configurações → Proteside**, cole a chave do SDK (`pk_live_…`) e salve. O status fica **Ativo**
quando a assinatura está ativa. Confira a URL da vitrine (enviada ao Proteside para identificar a sua
loja; por padrão, a primeira origem de `STORE_CORS`).

### 3. Adicione o script na vitrine

**Starter Next.js (App Router).** Copie `storefront/nextjs/proteside.tsx` deste pacote para a vitrine
(por exemplo `src/lib/proteside.tsx`) e renderize como primeiro filho do `<head>` em
`src/app/layout.tsx`:

```tsx
import { ProtesideScript } from "@lib/proteside"

export default function RootLayout(props: { children: React.ReactNode }) {
  return (
    <html lang="en" data-mode="light">
      <head>
        <ProtesideScript />
      </head>
      <body>
        <main className="relative">{props.children}</main>
      </body>
    </html>
  )
}
```

Ele usa as variáveis que o starter já tem: `NEXT_PUBLIC_MEDUSA_BACKEND_URL` (ou `MEDUSA_BACKEND_URL`,
usada pelos starters antigos) e `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY`. Se uma delas faltar, ou se o Medusa
não responder, o script não é impresso e um aviso `[proteside]` aparece no log do servidor da vitrine.
O Next.js guarda o script por 5 minutos. Use um `<script>` comum como no componente, não
`next/script`: o bootstrapper precisa rodar enquanto o HTML é lido.

**Outras vitrines.** No servidor, faça a requisição:

```bash
curl -H "x-publishable-api-key: pk_…" https://medusa.exemplo.com.br/store/proteside/snippet
```

Quando `enabled` for `true`, imprima `html` (ou `script.js` dentro de um `<script>` com
`script.attributes`) como primeiro item do `<head>`, antes de qualquer outro script, inclusive o Google
Tag Manager. Guarde a resposta em cache por alguns minutos; não chame a rota pelo navegador a cada
página. Quando `enabled` for `false`, não imprima nada (`reason` diz o motivo).

### 4. Confira

Abra o checkout e rode `Proteside.getStatus()` no console do navegador. `initialized` deve ser `true`.

## Configurações

| Configuração | Padrão | Observações |
| --- | --- | --- |
| Chave do SDK | vazia | `pk_live_` ou `pk_test_` + 32 caracteres hexadecimais. Pública por design. Vazia = desconectado. |
| URL da vitrine | primeira origem de `STORE_CORS` | Enviada ao Proteside como `site`. Um domínio diferente só gera aviso. |
| Páginas | checkout, confirmação do pedido | Também: carrinho, minha conta e login, páginas da loja/produto/categoria/coleção, vitrine inteira. |
| Padrões de URL personalizados | vazio | Um por linha, começando com `/`; `*` casa com qualquer coisa. Exemplo: `/*/promo/*`. |
| Embutir regras de bloqueio | ligado | Copia as suas regras ativas e os containers GTM permitidos para o bootstrapper. |
| Canal de release | seguir o dashboard | Ou forçar `stable` / `latest`. |
| Verificar status a cada | 12 horas | 6, 12 ou 24. |
| Calibração | vazia | 10 a 120 s; só é usada quando a configuração remota não carrega. |

As páginas prontas aceitam um primeiro segmento opcional no caminho (o prefixo de país ou idioma do
starter, como `/dk/checkout` ou `/pt-br/checkout`). O admin mostra os padrões exatos em Diagnóstico.

## Quando a proteção carrega

| Última resposta definitiva do Proteside | Proteside agora | Carrega? |
| --- | --- | --- |
| ativo / carência | acessível | sim (carência mostra aviso de cobrança) |
| suspenso / inativo / chave inválida | acessível | não |
| nunca verificado | inacessível | não |
| ativo / carência, último sucesso há ≤ 48 h | inacessível | sim |
| ativo / carência, último sucesso há > 48 h | inacessível | não |

Só HTTP 200 e 401 mudam a decisão; 429, 5xx e timeouts mantêm o estado anterior. Depois de uma mudança,
a vitrine acompanha em cerca de 6 minutos (1 minuto de cache na rota da loja mais 5 minutos no
componente Next.js).

## Ordem de instalação

O SDK confere se o bootstrapper é o primeiro script da página. Numa vitrine Next.js ele não é: o React
sempre coloca os scripts `async` do próprio Next.js acima de qualquer script inline do `<head>`, então
o SDK registra `INSTALLATION_ORDER_WARNING` e `Proteside.getStatus().installationOrderValid` fica
`false`. Testamos o starter oficial (Next.js 15.3.9 e 16.5, build de produção): quando o
bootstrapper rodou, nenhum desses scripts do Next.js tinha executado (`webpackChunk_N_E` ainda não
existia). Para esconder o aviso, abra o alerta no dashboard Proteside (**Alertas**) e escolha **Não
avisar mais nesta loja**. Em vitrines que geram o HTML sem esse reordenamento, coloque a tag em primeiro
e o aviso não aparece.

## Content-Security-Policy

- `script-src`: o hash mostrado no admin em Diagnóstico (ou um nonce: `<ProtesideScript nonce={…} />`)
  e `https://cdn.proteside.com`.
- `connect-src`: `https://app.proteside.com` e `https://cdn.proteside.com`.

O hash muda quando as suas regras inline mudam; com CSP estrita, prefira nonce.

## Serviços externos e dados enviados

- **Do servidor Medusa** (ao salvar, em **Verificar status** e pelo job agendado):
  `GET https://app.proteside.com/api/sdk/status` com a chave do SDK, a URL da vitrine,
  `platform=medusa` e a versão do plugin, e `GET https://app.proteside.com/api/sdk/config` com a chave
  do SDK (regras ativas, containers GTM, canal de release). Nenhum dado de cliente é enviado.
- **Do navegador do cliente**, só nas páginas escolhidas, o SDK carrega
  `https://cdn.proteside.com/v1/shield.js` e chama `https://app.proteside.com/api/sdk/config`,
  `/api/sdk/events` (eventos de segurança, sem número de cartão, CVV, senhas e chaves de pagamento) e,
  quando um Pix dinâmico aparece na tela, `/api/sdk/pix-location`. Para detectar scripts alterados, ele
  baixa os scripts externos que a página já carrega, sem cookies.

Ao usar o Proteside você concorda com os [Termos de Uso](https://proteside.com/termos) e a
[Política de Privacidade](https://proteside.com/privacidade). Como dono da loja, informe os seus
clientes conforme a LGPD / GDPR. Detalhes do que o SDK coleta: <https://docs.proteside.com>.

## O que ele não faz

- Não adiciona o selo do Proteside: o selo é um snippet estático que você copia do dashboard
  (Configurações → Loja).
- Nunca chama o Proteside durante a renderização de uma página e não guarda segredo (a chave do SDK é
  pública).

## Limitações

- Quando uma página Next.js responde 404 via `notFound()` (por exemplo, o checkout do starter sem
  carrinho), o Next.js monta o `<head>` no navegador e o script inline não roda nessa página. Não há
  pagamento ali; a próxima página com resposta normal carrega a proteção.
- Testado apenas com o Medusa 2.22.7 e 2.25.8 e o starter Next.js oficial.
- O `proteside.tsx` fica na sua vitrine: atualizar o pacote npm não atualiza esse arquivo. Copie de novo
  quando o changelog disser que ele mudou (última mudança: 1.0.3).

## Desenvolvimento

```bash
npm install
npm test                 # testes unitários (node --test)
npm run typecheck
npm run build            # medusa plugin:build
npx medusa plugin:publish && npx medusa plugin:add @proteside/medusa   # instalação local (yalc)
```

## Suporte

<team@proteside.com> · <https://docs.proteside.com>

## Licença

MIT
