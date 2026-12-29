# MoneyLens

O pacote Python, o comando de linha (`financeiro`) e o nome do Worker no Cloudflare continuam `financeiro`; só a
marca que aparece para quem usa passou a ser MoneyLens.

Ferramenta web de finanças pessoais que substitui a planilha "Controle de Gastos". Ela mantém o que a planilha
fazia bem (orçamento 50/30/20, termômetro, despesas fixas previstas, cartões, metas, balanço anual) e corrige o
que fazia mal: datas em texto, uma aba copiada por mês, fatura sem ciclo de fechamento, parcelas em texto livre e
lançamentos que sumiam dos totais. O estudo de caso em [jpaulos.dev](https://jpaulos.dev) resume as decisões de
produto e de arquitetura.

- **Backend:** Python 3.12, [uv](https://docs.astral.sh/uv/), FastAPI, SQLAlchemy e Alembic, sobre **PostgreSQL**
  (em produção, no [Supabase](https://supabase.com/)). Sem configuração, usa SQLite local para começar rápido.
- **Frontend:** React, TypeScript, Vite, Tailwind e shadcn/ui, publicado no **Cloudflare** (Workers).

```
navegador ──► Cloudflare Worker ──┬─► arquivos do React (dist/)
             (mesma origem)       └─► /api/* ──► backend (container) ──► PostgreSQL (Supabase)
```

## Pré-requisitos

- `uv`: `curl -LsSf https://astral.sh/uv/install.sh | sh` (ele baixa o Python certo sozinho).
- Node.js 22 ou mais novo, com npm.
- Opcional: Docker, para rodar o Postgres local (`compose.yaml`) e gerar a imagem do backend.

## Desenvolvimento

```bash
# 1. Backend
cd backend
uv sync                               # instala as dependências
uv run financeiro set-password        # cria o usuário (pede a senha duas vezes, mínimo 8 caracteres)
uv run financeiro serve --reload      # API em http://127.0.0.1:8000

# 2. Frontend (outro terminal)
cd frontend
npm install
npm run dev                           # abra http://localhost:5173
```

O Vite repassa `/api` para o backend, então tela e API ficam na mesma origem e o login funciona sem
configuração extra.

Sem `FIN_DATABASE_URL`, o backend usa um SQLite em `backend/data/`. Para desenvolver no mesmo banco da
produção, suba o Postgres local e aponte para ele:

```bash
docker compose up -d
echo 'FIN_DATABASE_URL=postgresql://financeiro:financeiro-local@127.0.0.1:5432/financeiro' >> backend/.env
```

## Testes e qualidade

| Onde | Comando | O que verifica |
|---|---|---|
| backend | `uv run pytest` | regras de negócio, API, segurança, migrações e CLI (no SQLite) |
| backend | `FIN_TEST_DATABASE_URL=postgresql://… uv run pytest` | a mesma suíte num Postgres, mais migrações e RLS |
| backend | `uv run ruff check src tests && uv run ruff format --check src tests` | lint e formatação |
| backend | `uv run mypy src` | tipos (modo estrito) |
| frontend | `npm test` | utilitários, formulários e o Worker do Cloudflare (Vitest) |
| frontend | `npm run lint && npm run typecheck && npm run format:check` | ESLint, TypeScript e Prettier |
| frontend | `npm run e2e` | fluxos completos num navegador de verdade (Playwright) |

A suíte do backend não roda com `FIN_DATABASE_URL` no ambiente: alguns testes descem migrações e trocam senhas no
banco configurado. Rode num terminal sem a variável (ou com `env -u FIN_DATABASE_URL`); para o Postgres de teste, use
`FIN_TEST_DATABASE_URL`.

O `npm run e2e` gera o build, sobe o backend com um banco temporário e roda os testes no desktop e no celular.
Antes da primeira vez, rode `npx playwright install chromium`. A CI (`.github/workflows/ci.yml`) roda tudo isso
a cada push.

### Capturas para o portfólio

`npm run tour` (no `frontend/`) refaz as imagens e o vídeo do MoneyLens que aparecem no portfólio. Ele sobe o app
com o mesmo banco temporário do E2E e cria uma conta de demonstração **só com dados inventados**
(`frontend/tour/seed.ts`): 4 meses de histórico, dois cartões, uma compra parcelada, fixas, uma fatura sintética
e dois tetos. O banco é sempre um SQLite novo, criado só para o tour (nunca o do `backend/.env`); antes de semear,
o tour ainda confere que entrou com o usuário de teste e que o mês atual está vazio. Depois percorre as telas e grava em `frontend/tour-output/` (fora do git):

- `screens/{light,dark}/*.png`: Início (`painel.png`), Lançamentos, Cartões, Importar, Previsão e Tetos, em 1440×900;
- `tour.mp4` (H.264, 1280×720) e `poster.jpg`;
- `chapters.json`: o momento de cada parada, com o texto em português e em inglês (vira as legendas do vídeo).

A conversão para MP4 usa o `ffmpeg` instalado (`sudo apt install ffmpeg`) ou, sem ele, a imagem Docker
`jrottenberg/ffmpeg:7.1-alpine`. O mês atual só recebe lançamentos até o dia de hoje: rodando a partir do dia 15,
as telas saem mais cheias. Rode de novo sempre que o visual do app mudar e copie a pasta para o portfólio.

## Banco de dados no Supabase

1. Crie um projeto no Supabase na região mais próxima do backend. O Render não tem região na América do Sul;
   este projeto usa `us-west-2`, a mesma do Render `oregon` (o `render.yaml` já usa `oregon`).
2. Em **Connect**, copie a URI do **Session pooler**. A conexão direta (`db.<ref>.supabase.co`) só tem
   IPv6 e **não funciona no Render**. O pooler funciona em qualquer rede. O formato é
   `postgresql://postgres.<ref>:<SENHA>@aws-<n>-<região>.pooler.supabase.com:5432/postgres`. Se a senha tiver
   caracteres especiais, codifique-os (`@` vira `%40`).
3. Coloque a URI em `FIN_DATABASE_URL` (no `backend/.env` ou nas variáveis do servidor). O backend troca o
   driver para o psycopg e liga `sslmode=require` sozinho.
4. Crie as tabelas e o usuário:
   ```bash
   cd backend
   uv run financeiro migrate        # tabelas, categorias padrão e proteção do Supabase
   uv run financeiro set-password
   ```
5. **Recomendado:** em *Project Settings → Data API*, desligue a Data API, porque a ferramenta não a usa. Mesmo
   ligada, as migrações ativam RLS sem políticas e revogam o acesso dos papéis `anon` e `authenticated`, então a
   chave pública do projeto não lê nem altera nada.

Para verificar também o certificado do servidor (`require` cifra, mas não confere quem responde), baixe o
certificado em *Project Settings → Database → SSL* e acrescente à URI
`?sslmode=verify-full&sslrootcert=/caminho/prod-ca-2021.crt`.

Observações: no plano gratuito, o projeto pausa depois de uma semana sem uso, e o backup diário automático
existe só nos planos pagos. Para backup próprio, use `pg_dump "$FIN_DATABASE_URL" > backup.sql`.

## Publicação: frontend no Cloudflare, backend em container

### 1. Backend

A pasta `backend/` tem um `Dockerfile` que funciona em qualquer plataforma de containers (Render, Fly.io,
Railway, Cloud Run, uma VPS…). A plataforma precisa entregar HTTPS. Configure estas variáveis:

| Variável | Valor |
|---|---|
| `FIN_DATABASE_URL` | URI do Supabase (passo anterior) |
| `FIN_SECRET_KEY` | segredo aleatório (`python3 -c "import secrets; print(secrets.token_urlsafe(48))"`) |
| `FIN_PROXY_SECRET` | **outro** segredo aleatório; o mesmo valor vai para o Worker |
| `FIN_ALLOWED_HOSTS` | o domínio do backend na plataforma, ex.: `financeiro-api.onrender.com` |
| `FIN_PROXY_ONLY` | `true`: a API só atende quem chega pelo Worker (acesso direto ao backend recebe 403; `/api/health` fica livre) |

A imagem já sobe com `FIN_COOKIE_SECURE=true`, usa a porta da variável `PORT` e aplica as migrações ao
iniciar. O health check fica em `/api/health`. Se a plataforma checar a saúde com outro nome de host, inclua
esse nome em `FIN_ALLOWED_HOSTS`.

```bash
docker build -t financeiro-api backend      # para testar a imagem localmente
```

#### Render

O [render.yaml](render.yaml) descreve o serviço (Docker, plano gratuito, região `oregon`, health check e
variáveis). No Render, não é preciso definir `FIN_ALLOWED_HOSTS`, porque o endereço `xxx.onrender.com` é
aceito sozinho (o Render informa esse endereço em `RENDER_EXTERNAL_HOSTNAME`).

1. Suba o repositório para o GitHub.
2. No painel do Render: **New → Blueprint** e escolha o repositório.
3. O Render pede dois valores. Em `FIN_DATABASE_URL`, cole a URI do **Session pooler**. Em
   `FIN_PROXY_SECRET`, cole um segredo novo e guarde-o para o Worker. O `FIN_SECRET_KEY` é gerado sozinho.
4. Depois do primeiro deploy, anote o endereço do serviço (ex.: `https://financeiro-api.onrender.com`) e
   confira que `/api/health` responde `{"status":"ok"}`.
5. Em **Environment**, defina `TZ=America/Sao_Paulo`. A data de "hoje" do servidor (saldo de hoje, fixas do dia,
   faturas vencidas) passa a ser a de São Paulo; sem ela, das 21h à meia-noite o servidor já estaria no dia seguinte.
   O serviço em produção tem essa variável no painel, e não no `render.yaml`.

No plano gratuito, o serviço dorme depois de 15 minutos sem acesso, e o primeiro acesso depois disso demora
cerca de um minuto.

### 2. Frontend (Cloudflare Workers)

O Worker serve o build do React e repassa `/api/*` ao backend. Para o navegador, tudo fica na mesma origem:
o cookie de sessão funciona sem CORS e sem cookie de terceiros. O Worker também envia ao backend o IP real de
quem acessa, assinado com o `PROXY_SECRET`, para o limite de tentativas de login valer por pessoa.

```bash
cd frontend
npx wrangler login
# em wrangler.jsonc, troque BACKEND_ORIGIN pelo endereço HTTPS do backend
npx wrangler secret put PROXY_SECRET        # cole o mesmo valor de FIN_PROXY_SECRET
npm run cloudflare:deploy                   # npm ci (dependências do lock) + build + publicação
```

Para publicar a cada push em vez de pela linha de comando, conecte o repositório em *Workers & Pages →
Create → Import a repository*, com *Root directory* `frontend`, *Build command* `npm run build` e *Deploy
command* `npx wrangler deploy`. O `PROXY_SECRET` continua sendo configurado com `wrangler secret put` ou no
painel, em *Settings → Variables and Secrets*.

**Endereço:** o app fica em **`https://moneylens.jpaulos.dev`**, declarado em `routes` no `wrangler.jsonc`
(`custom_domain: true`). Como o domínio `jpaulos.dev` está na mesma conta do Cloudflare, o `npm run
cloudflare:deploy` cria o registro de DNS e o certificado sozinho. O endereço antigo (`financeiro.<conta>.workers.dev`)
continua ativo enquanto `workers_dev` for `true`; quando ninguém mais usar, troque para `false` e publique de novo. O
login é guardado por endereço, então quem usa entra de novo no endereço novo. Para trocar de domínio, mude a rota
(ou use o painel, em *Workers → financeiro → Settings → Domains & Routes*). Os cabeçalhos de segurança dos arquivos
estáticos (CSP, HSTS…) ficam em `frontend/public/_headers`.

Para testar a pilha inteira antes de publicar, com o backend rodando em `127.0.0.1:8000` e `FIN_PROXY_SECRET`
definido, crie `frontend/.dev.vars` com `PROXY_SECRET=<o mesmo valor>` e rode `npm run cloudflare:dev`. A suíte
de ponta a ponta roda através dele com `E2E_BASE_URL=http://127.0.0.1:8787 npm run e2e`.

### Sem Cloudflare (uma máquina só)

O backend também serve o build do React. Gere o build com `npm run build`, rode `uv run financeiro serve` e
coloque na frente um proxy reverso com HTTPS (Caddy, por exemplo), usando `FIN_COOKIE_SECURE=true` e
`FIN_ALLOWED_HOSTS` com o seu domínio.

## Navegação e aparência

A barra do topo fica presa ao rolar. Nela estão a lupa do MoneyLens e o mês, que aparece em Início, Lançamentos e
Tetos e acompanha a navegação entre essas três páginas. Também ficam ali o olho, que esconde os valores neste
aparelho, o sino dos avisos, o claro/escuro e o menu da conta (Configurações, Usuários e Sair). Embaixo, a barra
flutuante leva a Início, Lançamentos, Cartões e Metas; o resto fica no **Mais** (no celular, Metas também). Em
**Configurações → Aparência**, cada pessoa escolhe a paleta (Cobre e petróleo, Lente ou Preto e branco) e o modo
(claro, escuro ou automático), e a escolha vale em todos os aparelhos.

## Usuários e primeiro acesso

Cada pessoa tem os próprios dados (lançamentos, cartões, categorias, regras e faturas) e não vê os dos outros.

- **Primeiro administrador:** `uv run financeiro set-password` num banco vazio cria o primeiro usuário, já como
  administrador e com o pacote padrão (24 categorias, palavras-chave das faturas e orçamento 50/30/20). Num banco que
  já tinha dados, a migração `0004` passa tudo para o usuário existente, que vira administrador.
- **Convidar alguém:** na página **Usuários** (só para administradores), cadastre o nome e envie à pessoa o texto com
  o código de convite. O código aparece uma única vez, vale 7 dias e é de uso único.
- **Primeiro acesso:** na tela de login, a pessoa clica em **Primeiro acesso**, informa o usuário e o código e escolhe a
  senha (de 8 a 128 caracteres).
- **Esqueceu a senha:** o administrador gera um novo convite. A senha antiga deixa de funcionar e as sessões abertas
  da pessoa caem.
- **Nomes de usuário:** de 3 a 50 caracteres, com letras, números, ponto, hífen ou sublinhado, sem espaços. Variações
  só de maiúsculas ou acentos contam como o mesmo nome ("João.Silva" e "joao.silva"), tanto no cadastro quanto no
  login.
- **Isolamento:** um teste percorre todas as rotas da API como outro usuário e falha se surgir uma rota nova sem regra
  de isolamento (`backend/tests/test_isolation.py`).

## Leitor de faturas

Na página **Importar**, escolha **Fatura do cartão**, o cartão e o PDF da fatura (por enquanto, do Inter ou do
Nubank) e clique em **Ler fatura**.

- **Senha do PDF:** se a fatura tiver senha, um pop-up pede a senha. Ela é usada só naquela leitura, a menos que
  você marque "Salvar a senha no cartão". Nesse caso, ela fica cifrada no banco com uma chave derivada do
  `FIN_SECRET_KEY` e nunca volta pela API. Para apagá-la, use **Esquecer senha** na página Cartões. O PDF nunca é
  gravado: ele é lido em memória e descartado.
- **Conferência:** se algo não bater, nada é importado.
  - **Inter:** a soma das compras lidas precisa bater com o total que o banco imprime para cada cartão.
  - **Nubank:** a soma das linhas (com estornos e outros créditos subtraindo) precisa bater com o resumo da fatura
    (total a pagar − fatura anterior + pagamento recebido), e a soma dos pagamentos, com o total do bloco
    "Pagamentos". O subtotal impresso por pessoa não conta, porque o banco arredonda diferente.
- **Fatura do Nubank:** as linhas não trazem o ano, que vem da data de emissão (vale a data mais recente que não passa
  dela). O IOF de compra internacional é uma linha própria; uma regra "contém LOJA" leva o IOF para a categoria da
  compra. Parcelas vêm como "Parcela k/N"; "parcela" em outro formato recusa a fatura, para nenhuma compra parcelada
  entrar como à vista. Da segunda parcela em diante, se a data impressa cai dentro do período da fatura, ela é a da
  cobrança, e o app volta os meses até a compra; fora do período, é a da compra. Também recusam a fatura: a mesma
  compra com mais de uma parcela nela (antecipação de parcelas), a parcela cuja cobrança cairia mais de dois meses
  antes do período e, num período mais longo que um mês (troca de vencimento), a data que serve tanto como compra
  quanto como cobrança. Os finais dos cartões (físico e virtual) e o NuPay entram todos no cartão escolhido. No bloco
  "Pagamentos", só cabem linhas "Pagamento…" com sinal de menos; qualquer outra linha nele recusa a fatura. O total
  da importação é o líquido do mês (compras menos estornos e créditos), que difere do "Total a pagar" quando sobrou
  algo da fatura anterior ou houve antecipação.
- **Reconhecimento:** primeiro valem as suas regras exatas e depois as palavras-chave do dicionário inicial (ex.:
  UBER → Transporte). O que não for reconhecido fica **em standby**. Ao resolver um gasto com "lembrar", o app
  aprende a regra e resolve na hora os iguais, inclusive em outras faturas. As regras ficam editáveis na mesma
  página.
- **Ficam fora da importação:**
  - pagamentos da fatura;
  - estornos (no Nubank, "Estorno de …"), junto com a compra igual de data mais próxima até a deles (sem nenhuma
    até ela, a mais próxima depois);
  - créditos sem compra correspondente, como o estorno de uma compra de outra fatura;
  - parcelas que já existem;
  - possíveis duplicados de lançamentos feitos à mão (mesmo cartão e valor, data até 3 dias de diferença), que
    têm a opção "importar mesmo assim".
- **Pagamentos lidos na fatura** ("PAGAMENTO …" no Inter; "Pagamento em DD MMM", no bloco "Pagamentos", no
  Nubank): cada um vira um pagamento, em ordem de data:
  1. no cartão de outra pessoa, nunca (é o pagamento de quem é dono do cartão ao banco);
  2. se já existe pagamento do mesmo valor na fatura anterior ou na importada, não se repete. Vale o pagamento com
     data a até 3 dias do crédito ou o marcado à mão com data no período da fatura importada (quem pagou em 12/11
     e marcou como paga em 17/11). Cada pagamento registrado cobre um crédito só;
  3. se o crédito tem data até o vencimento da fatura anterior, se ela não tem compras no app ou se ainda tem algo
     a pagar (contando o que esta importação já registrou), ele vai para ela, como pagamento dela;
  4. senão, é uma antecipação e vai para a fatura importada.
- **Confirmar:** cria os lançamentos (numa compra parcelada, também as parcelas futuras; duas compras parceladas
  iguais na mesma fatura criam cada uma a sua série) e põe na fatura importada as compras das linhas que você já
  tinha lançado (possível duplicado e parcela já lançada). Sem nada novo para lançar, o botão se chama Confirmar
  fatura. **Desfazer importação** apaga tudo o que a fatura criou e devolve à fatura da data as compras que ela
  mudou.
- **Limites:** até 5 MiB e 30 páginas por arquivo. A mesma fatura (mesmo cartão e vencimento) não entra duas vezes.
  O cartão que já recebeu faturas de um banco recusa a fatura de outro banco, para os pagamentos lidos nela não
  caírem no cartão errado.

Guarde faturas reais só na pasta `referencia/`, que fica fora do git. Os testes usam faturas sintéticas, geradas
por `backend/tests/invoice_samples.py` (Inter) e `backend/tests/nubank_invoice_samples.py` (Nubank).

## Extrato da conta

Na mesma página **Importar**, escolha **Extrato da conta** e o PDF do extrato (por enquanto, do Nubank ou do
PicPay). O extrato não usa cartão. A revisão é a mesma da fatura: identificados, standby e o que ficou fora.

- **Conferência:** se algo não bater, nada é importado.
  - **Nubank:** a soma das linhas precisa bater com o total de cada bloco do dia, com o total de entradas e de
    saídas e com o saldo final (saldo inicial + entradas − saídas).
  - **PicPay:** o saldo do dia anterior mais as movimentações do dia precisa dar o "Saldo ao final do dia", e o
    último dia, o "Saldo final do período". O primeiro dia do PDF não tem saldo anterior e fica sem essa conferência.
- **Compras no cartão PicPay:** as feitas "Com cartão" não mexem no saldo e ficam de fora (entram pela fatura). Nas
  "Com saldo + cartão", entra só a parte que saiu do saldo, que o PDF não imprime: é a diferença que sobra na conta
  do dia (com mais de uma no mesmo dia, ela é dividida a partir da mais antiga). No primeiro dia do PDF, a compra
  entra pelo valor inteiro; corrija na revisão, se for o caso.
- **Entradas e saídas:** o que saiu vira despesa e o que entrou vira receita, com a forma de pagamento da linha
  (Pix, débito ou transferência). As regras têm tipo: uma entrada só casa com regra de categoria de receita.
  Assim, um Pix enviado e um recebido da mesma pessoa podem ter categorias diferentes.
- **Ficam fora da importação:**
  - pagamento da fatura do cartão (os gastos já vêm pela fatura);
  - transferências entre contas do próprio titular;
  - linhas que outro extrato do mesmo banco já trouxe (mesma data, valor, sentido e nome), para que extratos com
    períodos sobrepostos não lancem nada duas vezes. Vale também para o "Pagamento de fatura": ele é registrado pela
    linha do primeiro extrato;
  - aplicações e resgates (RDB no Nubank, cofrinhos no PicPay), um a um;
  - saídas (Pix, transferência, débito ou boleto) com o valor de um pagamento de fatura feito à mão, com data a até
    3 dias: aparecem como "Já registrado à mão" e têm a opção "importar mesmo assim". É o caso do Pix da sua parte
    mandado para quem é dono do cartão, já registrado. Cada pagamento cobre uma linha só, de qualquer extrato, e
    a linha "Pagamento de fatura" do mesmo valor fica com ele antes de um Pix comum. Importar a linha mesmo assim, ou
    registrá-la como pagamento de outra fatura, libera o pagamento à mão para outra linha;
  - possíveis duplicados de um lançamento feito à mão (fora do cartão) ou de uma fixa ainda não confirmada, com
    a opção "importar mesmo assim".
- **Pagamento de fatura:** a linha pode ir para a fatura que estava aberta na data dela (antecipação) ou para uma que
  já fechou. Quando repete um pagamento já registrado, aparece sem sugestão e só com "É outro pagamento": "Já
  registrado à mão" (mesmo valor de um pagamento feito à mão) ou "Já registrado pela fatura do cartão" (o
  pagamento lido na fatura do Inter ou do Nubank, lida antes, mesmo valor e data a até 3 dias).
- **Dinheiro guardado:** aplicações menos resgates do período viram **uma** linha "Dinheiro guardado no período",
  que a regra padrão leva para Investimentos. Se o saldo for negativo, nada entra.
- **Não lançar:** tira uma linha da importação (um Pix entre amigos, por exemplo). Ela fica na seção "fora" e pode
  voltar para o standby.
- **Repetido:** o mesmo extrato (mesmo banco e período) não entra duas vezes.

Os testes usam extratos sintéticos, gerados por `backend/tests/statement_samples.py` (Nubank) e
`backend/tests/picpay_samples.py` (PicPay).

## Pagamento das faturas

Pagar a fatura **não cria lançamento**: as compras no cartão já são as despesas, cada uma no mês em que a fatura vence
(veja [Mês de pagamento](#mês-de-pagamento)). O app só registra que a fatura foi quitada, para mostrar a situação real,
separar o realizado do previsto e calcular o limite usado.

- **Situação:** "Paga em DD/MM", "Paga em parte (faltam R$ X)", "Vencida, sem pagamento", "Fechada", "Aberta"
  (ou "Aberta · antecipado R$ X"), "Futura" ou "Paga (antes do registro)".
- **Antecipar:** a fatura aberta também recebe pagamento ("Antecipar pagamento"). Ao fechar, ela vira "Paga" ou "Paga
  em parte" pelas mesmas regras; o que passar do total se perde, como num pagamento a mais. A data do pagamento vai até
  hoje, em qualquer forma de registro feita à mão.
- **Cartão de outra pessoa:** marque "A fatura é de outra pessoa; eu mando a minha parte" no cadastro do cartão. Nele,
  lance só as suas compras; mandar a sua parte para quem é dono do cartão é registrar um pagamento (ou uma antecipação)
  daquela fatura. O pagamento lido na fatura importada desse cartão nunca vira pagamento seu, e a conta de
  "quanto vai sobrar" mostra "Sua parte da fatura do X". **Marque a opção nos cartões de outras pessoas:** sem ela, o
  pagamento feito pelo dono ao banco entraria como seu.
- **Vencimento em dia útil:** se o dia de vencimento cair num sábado, domingo ou feriado nacional (inclusive Carnaval,
  Sexta-feira Santa e Corpus Christi), a fatura vence no dia útil seguinte, como nos bancos: é essa a data mostrada, a
  dos lembretes e a que separa "Fechada" de "Vencida". O mês de pagamento continua pelo dia do vencimento do cartão.
- **Marco:** cada cartão registra pagamentos a partir de uma data (a da migração, nos cartões que já existiam; a do
  cadastro, nos novos). Faturas que venceram antes disso contam como pagas.
- **Limite usado:** fatura aberta e parcelas futuras, mais o que falta pagar das faturas fechadas desde o marco. Uma
  fatura vencida sem pagamento continua ocupando o limite. O que já foi antecipado na fatura aberta libera o limite, até
  o total dela.
- **Três formas de registrar:**
  - **à mão:** em Cartões → Ver faturas → "Marcar como paga" ou "Antecipar pagamento" (data e valor; valor menor
    registra pagamento em parte);
  - **pela fatura seguinte:** ao importar a fatura do Inter ou do Nubank, o pagamento lido nela registra o pagamento
    da fatura anterior ou antecipa a importada (veja [Leitor de faturas](#leitor-de-faturas)); desfazer a importação
    apaga o registro;
  - **pelo extrato:** o "Pagamento de fatura" (no PicPay, "Fatura PicPay Card") ou um Pix com o valor exato do que
    falta numa fatura perto do vencimento fica fora da importação como sugestão; "Registrar pagamento" confirma e "Não
    é pagamento" devolve a linha ao fluxo normal. Sem sugestão, "Fatura paga" oferece, pelas datas do cartão
    escolhido (veja [Datas das faturas](#datas-das-faturas)), a fatura aberta na data da linha e as duas anteriores;
    vem marcada a última fechada.
- **Sem registro em dobro:** um pagamento feito à mão não se repete pelo extrato nem pela fatura do cartão (mesmo
  valor, data a até 3 dias). No extrato, a linha aparece como "Já registrado à mão", e registrá-la na mesma fatura é
  recusado. Quando o pagamento à mão ficou com um Pix de outro extrato, lido antes, a linha "Pagamento de fatura"
  aparece sem a marca, mas o registro na mesma fatura também é recusado; se o Pix era outra despesa, use "Importar
  mesmo assim" nele. Uma fatura paga em duas vezes do mesmo valor, com só uma marcada à mão, aceita a outra pelo
  extrato. O pagamento que veio pela fatura do cartão (mesmo cartão e valor, data a até 3 dias) também não se registra
  de novo pelo extrato.

## Datas das faturas

Cada fatura tem um fechamento e um vencimento, e o Início mostra de onde vem cada data: **(fatura importada)**, quando
veio do PDF; **(conferido)**, quando você conferiu no app do banco; ou **(previsto)**, pela regra do cartão. O Início
mostra o dia em que o banco cobra: um vencimento num fim de semana ou feriado aparece no dia útil seguinte (ou no
anterior, no cartão em que o banco cobra antes).

- **Conferir datas:** no card Cartões do Início, na fatura aberta e na fechada que ainda vai vencer. A janela traz as
  datas previstas, ou as que você já conferiu, para conferir com o app do banco; "Está certo" confirma, e "Salvar"
  grava as que você digitou.
  - **Vencimento num fim de semana ou feriado:** pode digitar como o banco mostra (o sábado) ou o dia útil da cobrança.
    Entre um e outro, o fechamento não se mexe.
  - **O fechamento acompanha o vencimento** só nos cartões que fecham alguns dias antes do vencimento (como o Nubank),
    só na fatura aberta e até você mexer no fechamento. Na fechada, o fechamento já aconteceu e só muda se você mudar
    o campo dele. Nos de fechamento em dia fixo, mude cada data no seu campo.
  - **Antes de gravar:** se o fechamento novo trocar compras de fatura, a lista aparece antes, com "Salvar mesmo assim".
    Um fechamento de hoje ou de antes fecha a fatura na hora, e o app pergunta antes ("A fatura de novembro fecha
    agora…"). Esse fechamento digitado ainda pode ser corrigido até a fatura vencer, em Conferir datas no Início do mês
    em que ela vence (nos cartões que vencem no mês seguinte, ela aparece no Início do mês seguinte); para depois de
    hoje, ela volta a ficar aberta.
  - **Recusas:** um vencimento que já passou; uma data a mais de 10 dias da prevista (na aberta, se o banco mudou o
    dia do cartão, mude os dias em Cartões → Editar; se o fechamento novo já passou, a aberta segue os dias antigos e
    os novos valem da fatura seguinte); um fechamento que não fica entre o da fatura anterior e o da seguinte; e a data
    que veio da fatura importada, que só muda desfazendo a importação.
- **Aprendizado:** as datas conferidas e as impressas nas faturas importadas (o vencimento e, no Nubank, também o
  fechamento: o dia seguinte ao fim do "Período vigente") ensinam a regra de cada cartão. Regras candidatas (fechamento
  em dia fixo ou alguns dias antes do vencimento; vencimento no dia útil seguinte ou no anterior) competem nas últimas 6
  faturas conferidas, e ganha a que mais acerta; no empate, a do cadastro. Quando o app aprende outra regra, o Início
  avisa ("O Inter agora fecha dia 6 e vence dia 13 (ou no dia útil seguinte). Acertou as 3 últimas faturas.") e o
  cadastro do cartão a mostra. Não precisa copiar a regra para o cadastro: os dias do cadastro só mudam quando o banco
  muda o cartão.
- **Mudar os dias do cartão** (Cartões → Editar): os dias novos valem da fatura aberta em diante (se o fechamento novo
  já passou, da seguinte). As datas que você conferiu da aberta em diante saem, e o aprendizado recomeça: datas de
  faturas de antes dos dias novos continuam valendo para a própria fatura, mas não ensinam mais. Pôr no cadastro a
  regra que o app já usa não apaga nada.
- **Faturas fechadas ficam como estão:** uma regra aprendida, um dia novo no cadastro ou uma data conferida valem da
  fatura aberta em diante. Compras de faturas que já fecharam não mudam de fatura nem de mês; a exceção é corrigir o
  fechamento que você mesmo digitou, até a fatura vencer.
- **Lembrete:** "Confira as datas no app do banco" aparece, no mês atual, enquanto a fatura aberta só tem datas
  previstas e a regra ainda não acertou as 3 últimas faturas conferidas. O aviso da regra aprendida também aparece só
  no mês atual.

## Compra cobrada em outra fatura

Às vezes o banco lança uma compra depois do fechamento e a cobra na fatura seguinte, mesmo com a data dentro do período
da anterior. Nenhuma data de fechamento representa esse atraso, então a própria compra guarda **a fatura em que o banco
cobrou**. Ela vale em todas as contas: total e lista da fatura, limite usado, mês de pagamento (Início, Balanço anual,
Tetos e Previsão), quanto vai sobrar, avisos de vencimento e pagamentos lidos na fatura.

- **Mover:** em Cartões → Ver faturas, cada compra tem "Mover", para a fatura anterior ou para a seguinte à da data. Na
  compra movida, a janela diz "A data é de outra fatura; o banco cobrou nesta." e oferece "Voltar para a fatura da
  data". A compra sai da fatura de origem e aparece na escolhida. Exemplo: compra de 10/12, um dia antes do
  fechamento, que o banco cobrou na fatura de janeiro: abra a fatura de dezembro, toque Mover na compra e escolha Para
  a fatura de janeiro.
- **Parcelas:** mover uma parcela leva as seguintes junto, uma por fatura a partir da escolhida, porque o banco cobra
  uma parcela por fatura. As anteriores não mudam. Voltar numa parcela devolve ela e as seguintes, cada uma à fatura
  da própria data; as anteriores continuam onde estão.
- **Importação da fatura em PDF:** o banco manda. Cada compra das linhas vai para a fatura importada: a lançada pela
  importação (com as parcelas seguintes), a parcela que já existia e a compra lançada à mão que a linha repete
  ("possível duplicado"). Se você usar Importar mesmo assim num possível duplicado, a linha vira uma compra nova e a
  sua compra à mão volta para a fatura da data: se as duas forem a mesma compra, ela passa a contar duas vezes. O
  possível duplicado só muda de fatura quando a fatura da data da compra é vizinha da importada; mais longe (o Inter
  imprime nas parcelas a data da compra original), ele fica onde está.
- **Desfazer a importação** devolve para a fatura da data as compras que ela mudou. Uma escolha sua que a importação
  trocou não volta.
- **Editar a compra:** mudar a data, a forma de pagamento ou o cartão devolve a compra à fatura da data, e o formulário
  avisa. Descrição, categoria, valor, meta e observações não mexem na fatura. Numa parcela, mudar a data devolve só
  ela; as seguintes ficam onde estão. A parcela não troca de forma de pagamento nem de cartão.
- **A data não muda:** a compra continua com a data dela, e Lançamentos a lista por essa data. Conferir datas também
  não mexe na compra movida: ela fica na fatura escolhida.

## Mês de pagamento

O Início, o Balanço anual, os Tetos e a Previsão contam cada despesa no **mês em que o dinheiro sai da conta**:

- **Cartão de crédito:** o mês em que vence a fatura da compra (o fechamento define a fatura; o vencimento, o mês).
  Na compra cobrada em outra fatura, vale a fatura em que o banco cobrou (veja a seção anterior).
  Uma compra de 10/11 num cartão que fecha no dia 29 e vence no dia 5 conta em dezembro. Compra no próprio dia do
  fechamento já vai para a fatura seguinte. No Nubank, esse dia é o que a fatura chama de "Fechamento" (o dia seguinte
  ao fim do "Período vigente"). Vale o dia de vencimento da regra do cartão: se ele cair num fim de semana no fim
  do mês e o banco só cobrar no dia útil seguinte, já no outro mês, a compra continua no mês do vencimento.
- **Pix, débito, dinheiro, boleto e transferência:** o mês da data. Receitas sempre ficam no mês da data.
- **Parcelas e fixas no cartão:** cada parcela cai na fatura dela; a fixa no cartão entra no mês da fatura onde vai
  cair (em "Fixas a confirmar" ela mostra "entra em dez/2026").
- **Realizado ou previsto:** as compras de uma fatura paga (ou paga antes do registro) contam como realizadas; as de
  uma fatura ainda não paga, como previstas. Fatura paga em parte: a parte paga conta como realizada, em proporção.
- **Para pagar depois:** o card do Início mostra as compras do mês no cartão que entram em faturas dos meses
  seguintes, por cartão.
- **Lançamentos** continua listado pela data da compra; uma compra paga em outro mês ganha a etiqueta "paga em
  dez/2026". O rodapé soma as linhas listadas, não o caixa do mês.
- **Meses passados:** também seguem a regra. Por isso, os números de meses anteriores (inclusive o Balanço anual)
  mudaram na versão que trouxe o mês de pagamento: as compras no cartão passaram para o mês da fatura.

## Quanto vai sobrar

O card **Até o próximo salário**, no topo da coluna da direita do Início (só no mês atual), mostra quanto vai sobrar na
conta até a véspera do próximo salário, linha por linha. Com saldo informado, o 4º número do topo passa a ser "Vai
sobrar até DD/MM" (ou "Vai faltar até DD/MM", em vermelho); sem saldo, ele continua como **Resultado do mês**
(receitas menos despesas do mês).

- **Saldo em conta:** em "Informar saldo", some o saldo das contas de onde saem os pagamentos, sem caixinhas e
  aplicações, e escolha a data (de hoje até 60 dias atrás; "Estou no negativo" para o cheque especial). Está dentro
  do saldo o que já estava registrado com data até ela, e as fixas a confirmar até essa data (a janela lista quais).
  Vale o último informado.
- **Saldo de hoje:** o informado, mais as receitas, menos as despesas fora do cartão (inclusive as que vão para a
  poupança) e os pagamentos de fatura, com data depois do saldo e até hoje. Compra no cartão só mexe no saldo pelo
  pagamento da fatura.
- **Saldo informado no próprio dia:** a despesa ou o pagamento com a data dele, registrado depois de informá-lo, conta
  como saída (informou de manhã, pagou à tarde). Por isso, marque como paga antes de salvar o saldo a fatura que já
  saiu da conta. Ficam dentro do saldo a receita desse dia (se ela já tivesse caído antes, contá-la de novo deixaria a
  conta otimista) e a fixa que a janela listou, mesmo confirmada depois. O saldo de um dia que já passou tem o dia
  inteiro: o que se registrar depois com a data dele não muda nada.
- **Até quando:** a véspera da próxima ocorrência ainda não confirmada da maior fixa de receita (o salário). Confirmar o
  salário antes do dia leva a conta para o ciclo seguinte. Sem fixa de receita, a conta vai até o fim do mês.
- **O que entra:**
  - as faturas a pagar, na data em que o banco cobra; a vencida entra hoje, com "sem pagamento registrado" e o botão
    "Marcar como paga";
  - as fixas a confirmar fora do cartão. As atrasadas entram hoje, com "era para DD/MM, ainda não confirmada" e o
    botão "Confirmar" ali mesmo;
  - os lançamentos com data futura.
- **Fica de fora:** o gasto do dia a dia que ainda vai acontecer (mercado, transporte, comida).
- **Saldo antigo:** um saldo de antes do último salário confirmado (sem salário, de antes do dia 1º do mês), ou o saldo
  informado no próprio dia antes de um salário ser confirmado, continua valendo, mas o card pede para atualizar. O salário atrasado
  entra na conta como se caísse hoje, e o card só pede outro saldo depois que ele é confirmado: antes disso, o saldo
  novo o tiraria da conta.
- **Fixa vencida:** confirmar uma fixa fora do cartão cuja data já passou pergunta o dia em que o dinheiro entrou ou
  saiu, com o dia da agenda marcado: no caso comum ela foi paga em dia e só confirmada depois. Quem recebeu com atraso
  troca o dia, e o lançamento fica no mês e do lado do saldo certos. A fixa no cartão confirma direto, com a data da
  agenda, que escolhe a fatura. No mês atual, "Fixas a confirmar" também lista as do mês anterior ainda a confirmar,
  com o mês delas.
- **Avisos:** "Vai faltar dinheiro" quando algum dia fica negativo, e "Vai sobrar pouco" quando o fim fica abaixo de 10%
  do salário (sem salário, de R$ 100,00). Veja [Avisos](#avisos).

## Previsão do mês

A página **Previsão** mostra, no mês atual e pelo [mês de pagamento](#mês-de-pagamento), quanto deve sair da conta
até o fim do mês em cada categoria. O **comprometido** é exato: o que já tem pagamento no mês (as compras nas faturas
que vencem nele, os gastos já feitos e as fixas, parcelas e lançamentos com data futura). O modelo prevê só o que
ainda pode entrar, e a página mostra um **valor provável** (metade das vezes o mês fecha abaixo dele) e um **máximo
provável** (o mês não deve passar dele em 9 de cada 10 vezes). Ao lado vem a **estatística**, uma conta sem IA:
comprometido + média diária das compras avulsas feitas e pagas no próprio mês, nos meses anteriores, × dias que
faltam. Uma categoria ganha o selo **"Acima do normal"** quando o comprometido já chegou ao máximo provável, ou vai
chegar no ritmo do mês (a partir do dia 7 e com pelo menos R$ 50 comprometidos). O Início mostra só um resumo
(provável, já comprometido e máximo provável) e, com menos de 3 meses fechados de histórico, diz "Dados insuficientes
para prever".

- **Modelo:** uma rede neural pequena, em PyTorch, com perda quantílica (prevê a mediana e o quantil de 90%). Ela
  recebe medidas do seu histórico, todas pelo mês de pagamento: gasto até hoje, fixas e parcelas a vir, média e último
  mês da categoria, quanto do mês já passou, fins de semana restantes e meses de histórico.
- **Só o restante:** o modelo aprende o que ainda entra depois de cada dia, não o total do mês. O provável é o
  comprometido mais essa previsão, e nunca fica abaixo do comprometido. Quando quase tudo já é conhecido (faturas e
  fixas), o restante tende a zero e o erro cai junto.
- **Nunca pior que a estatística:** o treino testa o modelo no último mês fechado, com a mesma conta do app, ao lado da
  estatística. Se a estatística errar menos, o app usa ela no valor provável daquela pessoa (a página Previsão avisa) e
  o modelo continua dando o máximo provável. A linha da pessoa no comando de treino diz quando isso acontece.
- **Versão das medidas:** cada modelo guarda a versão das medidas com que foi treinado (hoje, a 3: mês de pagamento e
  alvo no restante).
  Quando ela muda, os modelos antigos deixam de ser usados e todo mundo fica no modelo base, refeito junto, até o
  próximo treino.
- **Modelo base:** treinado só com dados sintéticos (`financeiro treinar-base`), fica no repositório
  (`backend/src/financeiro/forecast/base.onnx`). É o que vale para quem ainda não tem modelo próprio.
- **Modelo próprio:** cada usuário ganha o seu, ajustado a partir do base só com os dados dele, a partir de 2 meses
  fechados. O treino roda fora do servidor, na sua máquina:

  ```bash
  cd backend
  uv sync --group ml          # PyTorch (só CPU) e ONNX, só para treinar; a produção não instala
  uv run financeiro treinar   # ou: uv run financeiro treinar --username ana
  ```

  O comando lê o banco configurado, valida cada modelo no último mês fechado, grava a versão nova no banco e
  imprime só métricas: erro médio do modelo, erro da estatística no mesmo teste e cobertura do máximo provável (o ideal é
  perto de 90%). Ele nunca imprime lançamentos.
- **No app:** o modelo roda com `onnxruntime`, sem PyTorch. O modelo de cada pessoa fica no banco (tabela
  `forecast_models`, com RLS) e nunca vai para o repositório. A estatística aparece ao lado, como referência.

### Rotina de treino

Uma vez por mês, entre os dias 1 e 5, na sua máquina:

```bash
cd backend
uv sync --group ml          # só na primeira vez ou depois de atualizar as dependências
uv run financeiro treinar   # todos os usuários; ou --username ana para um só
```

- **Por que no começo do mês:** o treino só usa meses fechados. Rodar de novo no mesmo mês não ensina nada e só cria
  uma versão repetida. A exceção é depois de importar muitos extratos antigos de uma vez.
- **Banco:** o comando lê o banco do `backend/.env` (o de produção). Ele não migra nada: sem a tabela
  `forecast_models`, avisa e para. Publique a versão nova (com as migrações) antes de treinar.
- **Quem ganha modelo:** cada usuário com pelo menos 2 meses fechados ganha uma versão nova; quem tem menos continua
  no modelo base, e usuário novo usa o base sem fazer nada. O app usa sempre a versão mais recente de cada pessoa.
- **Depois de uma versão nova das medidas** (como a do mês de pagamento): publique o app e rode o treino logo em
  seguida, fora do dia 1 a 5 se precisar. Até lá, todos usam o modelo base.
- **Privacidade:** o treino carrega em memória os dados de todos os usuários treinados e imprime só métricas. Para
  treinar só o seu modelo, use `--username`.
- **Agendar na sua máquina** (`crontab -e`), por exemplo todo dia 2 às 9h:

  ```cron
  0 9 2 * * cd $HOME/acompanhamento-financeiro/backend && uv run financeiro treinar >> $HOME/financeiro-treino.log 2>&1
  ```

### Manutenção da previsão

- **Atualizar o PyTorch:** `uv lock --upgrade-package torch`, depois
  `uv sync --group ml && uv run pytest tests/test_forecast_training.py`. O CI não instala o grupo `ml`, então esses
  testes só rodam na sua máquina; rode-os antes do commit. O `test_onnx_export_matches_pytorch` confere que o modelo
  exportado dá o mesmo resultado no `onnxruntime` do servidor.
- **Atualizar o `onnxruntime`** (o lado do servidor): rode a suíte completa. Se um modelo antigo deixar de carregar, o
  app usa o modelo base daquela pessoa até o próximo treino, e o log avisa "Modelo de previsão ilegível".
- **Mudar as medidas** (`forecast/features.py`): suba `FEATURE_VERSION`, gere o modelo base de novo
  (`uv run financeiro treinar-base`) e faça commit de `base.onnx` e `base.pt`. Depois da publicação, todos usam o base
  até você rodar `treinar` de novo.
- **Voltar a uma versão anterior:** não há comando. Apague a versão nova no editor SQL do Supabase
  (`DELETE FROM forecast_models WHERE user_id = <id> AND version = <versão>;`) e o app volta a usar a anterior.
- **Se algo der errado no servidor:** sem modelo legível, a previsão usa o base; sem previsão nenhuma, os tetos de
  gasto continuam avisando 50/90/100% (só o "vai estourar" fica de fora).

## Tetos de gasto

Na página **Tetos**, cada categoria de despesa pode ter um teto mensal, de duas formas:

- **Valor fixo:** "Comida fora: R$ 300".
- **Porcentagem da renda:** "Lazer: 10% da renda". A conta usa a renda prevista do mês, a mesma do card Orçamento
  (receitas lançadas mais as fixas de receita ainda a confirmar). O valor em reais muda a cada mês e também no meio do
  mês, se entrar uma renda extra; os alertas comparam com o valor atual. Num mês sem renda prevista, o teto por
  porcentagem fica inativo ("Sem renda neste mês").

O teto vale todo mês até você mudar. A sugestão do app é só um ponto de partida: você define o valor ou a
porcentagem.

- **Mês de pagamento:** o gasto do teto é o que é pago no mês (veja [Mês de pagamento](#mês-de-pagamento)), contando
  só lançamentos com data até hoje. Uma compra de hoje no cartão conta no teto do mês em que a fatura vence. A tela
  Tetos tem navegação de mês para ver quanto do teto dos próximos meses já está comprometido.
- **Alertas:** o app avisa quando esse gasto chega a **50%**, **90%** e **100%** do teto, e também **antes de
  estourar**, quando a previsão do mês indica que vai passar ("deve passar do teto"). Esse último só vale para o mês
  atual e a partir do dia 7. Uma compra no cartão pode gerar alerta de um mês seguinte, e o texto diz qual ("Comida
  fora chegou a 90% do teto de dez/2026"). O app confere o mês atual e os dois seguintes.
- **Um aviso por vez:** cada marco avisa uma vez por mês por teto e volta a valer no mês seguinte. Se um gasto pula
  vários marcos, aparece só o mais grave (100% > vai estourar > 90% > 50%); os outros ficam registrados em silêncio.
- **Mudar o valor ou a forma** (R$ ou %) recomeça os alertas do teto no mês atual e nos dois seguintes. **Teto inativo:** o de uma categoria
  arquivada não gera alerta e volta a valer se ela for desarquivada.
- **Sugestão:** ao escolher a categoria, o app sugere um valor (o provável do mês pela previsão, ou a média dos
  últimos meses, arredondado para cima de R$ 10 em R$ 10) e mostra quanto você costuma gastar. No modo porcentagem,
  a sugestão vem em % da renda prevista, arredondada para cima. Categoria sem histórico: você informa o valor, e a
  sugestão vem depois do primeiro mês.
- **Onde aparecem:** no sino **Avisos** (na barra do topo), junto com os outros
  [avisos](#avisos), num aviso no topo do Início, no card "Tetos do mês" e num aviso rápido: ao entrar no app (uma vez
  por sessão) e quando surge um alerta novo, como logo depois de um lançamento.
- **Quando o app confere:** depois de lançar, editar ou excluir, confirmar uma fixa, confirmar ou desfazer uma
  importação, e ao abrir o Início ou o sino (para pegar a virada do dia). Se a previsão estiver indisponível, os
  marcos de percentual continuam valendo.

## Avisos

O sino **Avisos** junta os alertas dos tetos com lembretes de vencimento e com cobranças que merecem uma conferida.
Tudo é calculado quando o app é aberto e depois de cada lançamento, edição, exclusão ou importação. Nesta versão não há
notificação no celular.

**Lembretes de vencimento**
- **Faturas:** de cartões ativos com algo a pagar (fechada, vencida ou paga em parte). Avisam 1 ou 2 dias antes ("vence
  amanhã"), no dia e depois do vencimento ("venceu em 05/11 sem pagamento: faltam R$ 78,80"). O vencido fica aberto
  até pagar. Faturas que venceram antes do marco do cartão contam como pagas e não avisam. "Marcar como paga" abre a
  fatura do aviso.
- **Fixas de despesa** pagas fora do cartão (boleto, Pix, débito, transferência, dinheiro): avisam nos mesmos
  momentos, pela data da ocorrência. O aviso de vencida vale para ocorrências dos últimos 31 dias. "Confirmar" faz a
  mesma confirmação de "Fixas a confirmar". Fixa no cartão é cobrada pela fatura e receitas não ganham lembrete.

**Cobranças para conferir** (nas despesas do mês atual e dos dois anteriores; "mesmo estabelecimento" é o mesmo nome,
sem diferença de maiúsculas, acentos e "(Parcela k de N)"):
- **Possível cobrança duplicada:** mesmo estabelecimento e mesmo valor no mesmo dia (corridas de mesmo valor em dias
  seguidos são rotina, não cobrança dobrada). "É duplicada" exclui o lançamento mais novo (com confirmação); "Não é"
  fecha o aviso. Parcelas da mesma compra nunca contam.
- **Assinatura que subiu:** uma cobrança em cada um dos dois meses anteriores, com valores a até 10% um do outro, e
  neste mês pelo menos 5% e R$ 1 mais cara ("Streaming subiu: R$ 39,90 em out → R$ 44,90 em nov").
- **Cobrança nova que se repete:** uma cobrança parecida (até 10%) em cada um de 3 meses seguidos, sem fixa com o mesmo
  nome. "Virar fixa" abre o formulário de fixa preenchido para conferir e salvar; "Agora não" fecha o aviso.

**Quanto vai sobrar** (só com saldo informado; veja [Quanto vai sobrar](#quanto-vai-sobrar)):
- **Vai faltar dinheiro:** o primeiro dia em que o saldo fica negativo e o que levou a isso ("Vai faltar dinheiro em
  10/12: depois de Aluguel, o saldo fica em -R$ 150,00"). Quando a causa é uma fatura vencida sem pagamento registrado,
  o aviso diz isso.
- **Vai sobrar pouco:** o fim fica abaixo de 10% do salário (sem salário, de R$ 100,00) e nenhum dia fica negativo
  ("Vai sobrar pouco até 24/12: R$ 50,00").
- Há um de cada por ciclo, de salário a salário. Se o valor muda, o texto se atualiza sem voltar a ser "Novo". Quando
  deixa de valer, o aviso sai do sino, e volta como novo se voltar a valer no mesmo ciclo. "Ver no Início" abre o
  Início; o X fecha o aviso até o próximo salário.

**O que fecha cada aviso:** pagar a fatura, confirmar a fixa, excluir ou editar um dos lançamentos da duplicada, criar a
fixa com o mesmo nome, ou a virada do mês (assinatura que subiu). Um aviso que fechou sozinho volta se voltar a valer
(por exemplo, se o pagamento da fatura for excluído). O fechado com "Não é" ou "Agora não" não volta. Os fechados ficam
no sino como "Resolvido", menos os de quanto vai sobrar, que somem.

**Onde aparecem:** todos no sino. Os lembretes de hoje, os vencidos e o "Vai faltar dinheiro" também entram no aviso do
topo do Início e no aviso rápido; os de 1 ou 2 dias, as cobranças para conferir e o "Vai sobrar pouco" ficam só no
sino.

## Configuração

Todas as variáveis são opcionais e podem ficar em `backend/.env`. Há um modelo comentado em
[backend/.env.example](backend/.env.example).

| Variável | Padrão | Para que serve |
|---|---|---|
| `FIN_DATA_DIR` | `backend/data` | Pasta do banco e da chave de sessão (criada com permissão 700) |
| `FIN_DATABASE_URL` | SQLite em `FIN_DATA_DIR` | PostgreSQL (Supabase ou local), no formato que o Supabase entrega |
| `FIN_SECRET_KEY` | gerada em `FIN_DATA_DIR/secret_key` | Chave que assina o cookie de sessão (mínimo 32 caracteres) |
| `FIN_PROXY_SECRET` | — | Segredo compartilhado com o Worker do Cloudflare (mínimo 32 caracteres) |
| `FIN_PROXY_ONLY` | `false` | Recusa requisições à API que não venham pelo Worker (exige `FIN_PROXY_SECRET`) |
| `FIN_COOKIE_SECURE` | `false` (`true` na imagem Docker) | `true` quando o acesso for por HTTPS |
| `FIN_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Nomes de host aceitos (barra DNS rebinding). No Render, `RENDER_EXTERNAL_HOSTNAME` entra sozinho |
| `FIN_SESSION_MAX_AGE_SECONDS` | `604800` (7 dias) | Duração da sessão |
| `FIN_LOGIN_MAX_ATTEMPTS` / `FIN_LOGIN_WINDOW_SECONDS` | `5` / `900` | Tentativas de login antes do bloqueio temporário |
| `FIN_MAX_BODY_BYTES` | `1048576` | Tamanho máximo de uma requisição |
| `FIN_MAX_UPLOAD_BYTES` | `5242880` | Tamanho máximo do PDF da fatura (só no envio de faturas) |
| `FIN_ENABLE_DOCS` | `false` | Documentação interativa da API em `/api/docs` (só em desenvolvimento) |
| `FIN_FRONTEND_DIST` | `frontend/dist` | Pasta do build do frontend servido pelo backend |

## Dados, backup e senha

- No Supabase, faça backup com `pg_dump` (veja acima). No SQLite local, o banco fica em
  `backend/data/financeiro.db` com permissão 600; copie-o com
  `sqlite3 backend/data/financeiro.db ".backup 'financeiro-backup.db'"`.
- **Trocar a senha:** `uv run financeiro set-password`. Todas as sessões abertas são encerradas.
- **Sair** no menu também encerra a sessão em todos os aparelhos.
- Não versione `backend/data/`, `backend/.env`, `frontend/.dev.vars` nem `referencia/` (que guarda a planilha
  com dados reais). O `.gitignore` já exclui todos.

## Estrutura

```
backend/
  src/financeiro/
    domain/       regras puras: meses, ciclo do cartão, parcelas, fixas, orçamento, metas
    services/     operações com banco reaproveitadas pelas rotas (resumos, faturas, validações)
    routers/      rotas da API, uma por recurso
    schemas/      formatos de entrada e saída (Pydantic)
    migrations/   migrações Alembic (a primeira já cadastra as categorias padrão)
    app.py        montagem da aplicação, middlewares de segurança e servidor da SPA
    cli.py        comandos serve, migrate, set-password e openapi
  tests/          (test_postgres.py roda só com FIN_TEST_DATABASE_URL)
  Dockerfile      imagem do backend para produção
frontend/
  src/
    features/     uma pasta por tela (painel, lançamentos, fixas, cartões, metas…)
    components/   componentes compartilhados (ui/ = gerados pelo shadcn)
    lib/          cliente da API, tipos, dinheiro, datas, validação
  worker/         Worker do Cloudflare: serve o build e repassa /api ao backend
  e2e/            testes de ponta a ponta (Playwright)
  wrangler.jsonc  configuração do Cloudflare
docs/             (local, fora do git) análises, specs e planos de cada entrega
compose.yaml      Postgres 17 local para desenvolvimento
render.yaml       blueprint do backend no Render
```

## Documentação

As análises, specs e planos de cada entrega ficam em `docs/`, fora do repositório, porque partem de dados reais de
uso (a planilha e extratos). Este README cobre como usar, publicar e manter o app; o estudo de caso em
[jpaulos.dev](https://jpaulos.dev) conta o porquê das principais decisões.
