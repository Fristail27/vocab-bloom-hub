<p align="center">
  <img src="../.github/assets/main-readme-logo.svg" alt="Logótipo do Vocab Bloom Hub" />
</p>

<h1 align="center">Vocab Bloom Hub</h1>

<!-- reviewed: pt · @Enard52 · 2026-10-14 · 7cadc933e92c8b416a8674aa7960c1b15e2bc78e · scope: installation -->

<p align="center">
  Uma plataforma auto-hospedada de dicionários de inglês, com API pública, administração e SDKs. O dataset próprio do projeto contém 300 000 verbetes. Instale datasets existentes, crie os seus ou faça forks, preservando as fontes, licenças e o histórico de cada palavra.
</p>

<p align="center">
  <a href="https://vocab-bloom-hub.com/pt"><strong>vocab-bloom-hub.com</strong></a> ·
  <a href="https://vocab-bloom-hub.com/pt/docs">Documentação</a> ·
  <a href="https://vocab-bloom-hub.com/pt/api">Referência da API</a> ·
  <a href="https://vocab-bloom-hub.com/pt/playground">Playground</a>
</p>

<p align="center">
  <a href="../README.md">🇺🇸 EN</a> | <a href="README.ru.md">🇷🇺 RU</a> | <a href="README.es.md">🇪🇸 ES</a> | <a href="README.fr.md">🇫🇷 FR</a> | <strong>🇵🇹 PT</strong> | <a href="README.de.md">🇩🇪 DE</a> | <a href="README.zh.md">🇨🇳 ZH</a> | <a href="README.ar.md">🌐 AR</a>
</p>

<p align="center">
  <a href="https://github.com/Fristail27/vocab-bloom-hub/actions/workflows/check-pull-request.yml"><img src="https://github.com/Fristail27/vocab-bloom-hub/actions/workflows/check-pull-request.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://github.com/Fristail27/vocab-bloom-hub/actions/workflows/codeql.yml"><img src="https://github.com/Fristail27/vocab-bloom-hub/actions/workflows/codeql.yml/badge.svg?branch=main" alt="CodeQL" /></a>
  <a href="../LICENSE"><img src="https://img.shields.io/github/license/Fristail27/vocab-bloom-hub" alt="Лицензия: MIT" /></a>
  <a href="../DATA_LICENSE.md"><img src="https://img.shields.io/badge/data-CC%20BY%204.0-lightgrey" alt="Данные: CC BY 4.0" /></a>
  <a href="https://www.npmjs.com/package/@vocab-bloom-hub/client"><img src="https://img.shields.io/npm/v/%40vocab-bloom-hub%2Fclient?logo=npm&label=npm" alt="npm: @vocab-bloom-hub/client" /></a>
  <a href="https://pypi.org/project/vocab-bloom-hub/"><img src="https://img.shields.io/pypi/v/vocab-bloom-hub?logo=pypi&logoColor=white" alt="PyPI: vocab-bloom-hub" /></a>
  <a href="https://github.com/Fristail27/vocab-bloom-hub/commits/main"><img src="https://img.shields.io/github/last-commit/Fristail27/vocab-bloom-hub" alt="Последний коммит" /></a>
  <a href="https://github.com/Fristail27/vocab-bloom-hub/issues"><img src="https://img.shields.io/github/issues/Fristail27/vocab-bloom-hub" alt="Открытые issues" /></a>
  <a href="https://github.com/Fristail27/vocab-bloom-hub/pulls"><img src="https://img.shields.io/github/issues-pr/Fristail27/vocab-bloom-hub" alt="Открытые pull requests" /></a>
  <a href="https://github.com/Fristail27/vocab-bloom-hub/stargazers"><img src="https://img.shields.io/github/stars/Fristail27/vocab-bloom-hub?style=flat" alt="Звёзды" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white" alt="Node >= 22" />
  <img src="https://img.shields.io/badge/yarn-4-2C8EBB?logo=yarn&logoColor=white" alt="Yarn 4" />
  <img src="https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white" alt="NestJS 12" />
  <img src="https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/tests-Jest%20%7C%20Playwright-C21325?logo=jest&logoColor=white" alt="Jest и Playwright" />
  <a href="../CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg" alt="PR приветствуются" /></a>
  <a href="../CODE_OF_CONDUCT.md"><img src="https://img.shields.io/badge/code%20of%20conduct-Contributor%20Covenant-5E0D73.svg" alt="Contributor Covenant" /></a>
</p>

---

## 📖 O que é

Um servidor de dicionário que você executa por conta própria. Vem com os dados, uma API para
lê-los, um painel de administração para editá-los e SDKs para construir em cima. Uma instância
guarda vários dicionários — datasets — e serve um deles; os outros são lidos ao lado.

**O dicionário** — o dataset próprio do projeto, aquele com que uma instância começa

- 89 000 palavras e 26 000 expressões em inglês, 161 000 sentidos com definições e exemplos
- transcrição IPA, nível CEFR, marcas de registro e de domínio, formas flexionadas
- ligações de sinônimos e antônimos entre verbetes, verbos frasais ligados ao seu verbo base
- traduções para russo, espanhol, francês, alemão, português, chinês e árabe
- dados abertos: [CC BY 4.0](../DATA_LICENSE.md), publicados no HuggingFace, carregados em uma
  instância vazia na primeira inicialização; gerados por modelos de linguagem, sem verificação humana

**Mais datasets** — instalados ao lado dele, cada um completo e sob a licença da sua fonte

- Wiktionary inglês (CC BY-SA 4.0), Open English WordNet (CC BY 4.0), Princeton WordNet
  3.1 (licença WordNet) e OpenGloss 2.4 (CC BY 4.0, mais os termos WordNet nas palavras marcadas)
- download dos arquivos diretamente no servidor ou envio manual; o servidor converte e importa
  os dados. As pronúncias CMUdict são opcionais para WordNet
- criação de um dataset vazio ou de um fork de um instalado, com versão e licença de contribuição
  próprias; preenchimento de palavras a partir de outro dataset e declaração manual das fontes
- nomes, versões, links, avisos e múltiplas licenças por palavra. Cópias sem alterações conservam
  os termos originais; edições acrescentam os termos da contribuição do fork e seu histórico
- leitura separada: a API principal serve um dataset; `GET /api/v1/words/{word}/datasets`
  e as abas das palavras mostram todos os instalados com seus próprios termos

**A API** — `/api/v1`, somente leitura, sem chaves

- busca com camadas de relevância e tolerância a erros de digitação; um verbete com tudo que está ligado a ele
- listas filtradas com paginação por cursor, um verbete aleatório, uma consulta em lote de até 50 palavras
- um verbete de todos os datasets da instância de uma vez, o histórico das suas edições, os termos
  do dataset servido em `/meta` — sua licença, atribuição e avisos
- limite de requisições por cliente, cada resposta em cache com ETag, um documento OpenAPI para gerar clientes

**Os SDKs** — gerados a partir desse documento OpenAPI

- Node.js / TypeScript: `npm install @vocab-bloom-hub/client`
- Python: `pip install vocab-bloom-hub` (síncrono, assíncrono, um auxiliar para pandas)

**O painel de administração** — oito idiomas de interface

- editar palavras, sentidos, traduções e ligações de qualquer dataset, servido ou não; cada
  alteração fica em um histórico com os valores antes e depois, visível para os leitores e
  reversível com um clique
- moderar as correções que os leitores enviam das páginas de palavras
- disparar requisições em massa a um modelo de linguagem sobre um recorte filtrado do dicionário
- instalar, ativar, importar, exportar e apagar datasets a partir dos seus cartões; um aviso quando
  uma fonte tem um arquivo mais novo e quando sai uma nova versão do aplicativo

**O site** — a documentação, a referência da API com trechos de requisição em cinco linguagens e nos dois SDKs, um
playground, páginas públicas de palavras com uma aba por dataset que contém a palavra

**Por baixo** — PostgreSQL (SQLite para desenvolvimento), imagens Docker, migrações na
inicialização, sondas de saúde, métricas Prometheus, logs JSON.

> [!NOTE]
> Status: `1.1`, versão estável: a API pública em `/api/v1` segue o versionamento semântico; uma mudança incompatível implica uma nova versão principal.

> [!IMPORTANT]
> **A licença do dataset servido vincula o que você serve.** O dataset do projeto é CC BY 4.0.
> Um dataset de uma fonte pública mantém a licença dessa fonte: o Wiktionary é de compartilhamento
> igual (o que você construir sobre ele fica sob CC BY-SA 4.0), os WordNets pedem que o seu aviso
> acompanhe cada cópia. Leia os termos no cartão de um dataset antes de instalá-lo e mostre a
> `attribution` de `GET /api/v1/meta` onde quer que mostre os dados — [`datasets.md`](datasets.md).

---

## ⚡ Primeiros passos

Três opções para começar, da mais rápida à mais flexível. Todas terminam com o painel de administração,
a API e o dicionário carregados: com Docker em <http://localhost:3241> e
<http://localhost:3240>, ou sem ele em <http://localhost:3000> e <http://localhost:3010>.

### 1. Executar as imagens publicadas

Sem necessidade de clonar o repositório — uma pasta, dois ficheiros, Docker:

```bash
mkdir vocab-bloom-hub && cd vocab-bloom-hub
curl -fsSLO https://raw.githubusercontent.com/Fristail27/vocab-bloom-hub/main/docker-compose.yml
curl -fsSL  https://raw.githubusercontent.com/Fristail27/vocab-bloom-hub/main/.env.example -o .env
```

Abra o ficheiro `.env` e defina duas palavras-passe: `ADMIN_PASSWORD` (o acesso de administração) e
`POSTGRES_PASSWORD` (a base de dados incluída). A seguir:

```bash
docker compose up -d
```

A primeira inicialização descarrega o dicionário e importa-o — demora alguns minutos. `GET /api/ready`
responde `503` enquanto a importação decorre e `200` ao terminar; depois inicie sessão com
`ADMIN_USERNAME` / `ADMIN_PASSWORD` definidos no `.env`.

```bash
curl -s localhost:3240/api/ready            # {"status":"ok"}
curl -s 'localhost:3240/api/v1/words/run?dataset=default'     # o dicionário responde

# busca: os verbetes correspondentes a um termo, a melhor correspondência primeiro
curl -s 'localhost:3240/api/v1/search?dataset=default&search=run&limit=5'
# o mesmo com significados, exemplos e traduções
curl -s 'localhost:3240/api/v1/search/detailed?dataset=default&search=run&with_meanings=true'
```

> [!TIP]
> Para fixar uma versão específica em vez da build de desenvolvimento `main`, defina `VBH_TAG=1.3.0` no `.env`. Para
> adicionar o site (documentação, referência da API, playground, páginas de palavras) em
> <http://localhost:3242>, defina `COMPOSE_PROFILES=db,site`.

### 2. Executar a partir do repositório

O mesmo ficheiro compose, compilado diretamente a partir do código-fonte — para um fork ou uma alteração não
publicada:

```bash
git clone https://github.com/Fristail27/vocab-bloom-hub.git
cd vocab-bloom-hub
cp .env.example .env                           # defina as mesmas duas palavras-passe
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

### 3. Executar sem Docker

Uma execução em produção diretamente na própria máquina: Node.js 22.13+, Yarn 4 (`corepack enable`) e um
PostgreSQL acessível ([`docs/database.md`](database.md)).

```bash
git clone https://github.com/Fristail27/vocab-bloom-hub.git
cd vocab-bloom-hub
yarn install
printf 'NODE_ENV=production\nDATABASE_URL=postgres://user:password@localhost:5432/vocab_bloom\nADMIN_USERNAME=admin\nADMIN_PASSWORD=change-me\nNEXT_PUBLIC_BASE_API_URL=http://localhost:3010/api\nDICTIONARY_AUTO_IMPORT=true\n' > .env
yarn build && yarn start                       # API :3010, administração :3000; o dicionário carrega sozinho na primeira inicialização
yarn site:build && yarn start:site             # o site :3020, opcional, noutro terminal
```

Para implementar atrás de um domínio e TLS, com systemd ou PM2: [`docs/deployment/`](deployment/README.md).

### Para desenvolvimento

Não é necessária base de dados: sem `DATABASE_URL`, o servidor usa um ficheiro SQLite local, e cada
aplicação reinicia automaticamente ao ser alterada.

```bash
printf 'NODE_ENV=development\nADMIN_USERNAME=admin\nADMIN_PASSWORD=change-me\nNEXT_PUBLIC_BASE_API_URL=http://localhost:3010/api\n' > .env
yarn dev                                       # API :3010, administração :3000, site :3020
```

> [!IMPORTANT]
> Carregue o dicionário com _Managing → Datasets → Import_ no painel de administração.

Tudo o resto para contribuidores: [`CONTRIBUTING.md`](../CONTRIBUTING.md).

### A seguir

- A documentação como site, com a referência da API e um playground:
  [vocab-bloom-hub.com](https://vocab-bloom-hub.com/pt/docs).
- Colocar em um servidor: [`docs/deployment/`](deployment/README.md) — TLS e proxy reverso,
  systemd / PM2, atualizações.
- O banco de dados: [`docs/database.md`](database.md) — requisitos do Postgres, migrações,
  backups, tamanho.
- Todas as configurações: [`docs/environment.md`](environment.md).
- Métricas e logs: [`docs/observability.md`](observability.md) — Prometheus e Grafana com um
  comando, ou os seus.
- Ler os dados: [`docs/api.md`](api.md), os SDKs de [Node.js](../packages/npm-sdk/README.md) e
  [Python](../packages/python-sdk/README.md).

No PostgreSQL, adicione outro dicionário em **Managing → Datasets → How to install**:
o download no servidor é o padrão; o envio manual é a alternativa. O OpenGloss precisa dos
seis arquivos Parquet (cerca de 1,32 GB). Fontes, licenças, forks e limites de conversão:
[`datasets.md`](datasets.md).

---

## 🤝 Contribuir

Contribuições são bem-vindas. O [`CONTRIBUTING.md`](../CONTRIBUTING.md) tem o fluxo de trabalho
(nomes de branches, mensagens de commit, o checklist de PR), a stack tecnológica e a estrutura
do repositório, todos os scripts, o índice da documentação e o roadmap; o
[Código de conduta](../CODE_OF_CONDUCT.md) vale para toda interação. Encontrou um bug ou tem uma
ideia? Abra uma [issue](https://github.com/Fristail27/vocab-bloom-hub/issues/new/choose) — os
modelos orientam você.

---

## 📄 Licença

- **Código** — [MIT](../LICENSE) © Aleksei Ryzhov (Fristail27)
- **Dados do dicionário do projeto** (exportações, a API pública, o dataset no HuggingFace) — [CC BY 4.0](../DATA_LICENSE.md): livres para usar e adaptar, inclusive comercialmente, com atribuição.
- **Outros datasets e materiais reutilizados** conservam seus termos: Wiktionary CC BY-SA 4.0,
  Open English WordNet CC BY 4.0, Princeton WordNet sua própria licença e OpenGloss CC BY 4.0
  com termos adicionais WordNet 3.0 nas palavras marcadas. A licença das contribuições do seu
  dataset não substitui as licenças herdadas das palavras:
  [`DATA_LICENSE.md`](../DATA_LICENSE.md#datasets-of-other-sources).

> [!IMPORTANT]
> O dataset do projeto e o OpenGloss contêm texto gerado por modelos de linguagem.
> Wiktionary e os WordNets são fontes escritas por pessoas. Cada dataset tem seus próprios
> avisos e limitações; leia [`data.md`](data.md) antes de confiar nos dados.
