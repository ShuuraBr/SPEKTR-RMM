# 🌐 Análise GEO (Generative Engine Optimization) & AI Search Readiness

- **Alvo**: `https://institucional.spektr.objetivaatacadista.com.br`
- **Data da Análise**: 30/11/2026
- **Auditor**: Henrique Silva (`chief-coordinator`) & Squad de SEO DevSecOps
- **Superfícies Avaliadas**: Google AI Overviews, Google AI Mode, ChatGPT Search, Perplexity AI, Claude Search

---

## 📊 1. GEO Readiness Score: **`64 / 100`** 🟡

| Critério GEO | Peso | Nota | Justificativa |
| :--- | :---: | :---: | :--- |
| **Citability Score** | 25% | **75 / 100** | Dados estatísticos precisos (Go 12MB RAM vs 180MB+ legados, Smart Billing Guard 30 dias, HMAC-SHA256). Blocos de definição fáceis de extrair. |
| **Structural Readability** | 20% | **85 / 100** | Hierarquia limpa H1->H2->H3, tabelas comparativas de planos, listas com marcadores e seção de Perguntas e Respostas em formato Q&A. |
| **Multi-Modal Content** | 15% | **60 / 100** | Uso intensivo de gráficos e ícones em SVG vetorial e calculadora interativa; ausência de vídeo demonstrativo e infográficos rasterizados indexáveis. |
| **Authority & Brand Signals** | 20% | **40 / 100** | Marca nova no mercado; ausência de perfis e menções consolidadas no Wikipedia/Wikidata/Reddit/YouTube; falta CNPJ e endereço no rodapé. |
| **Technical Accessibility** | 20% | **60 / 100** | **Ponto forte:** O site é 100% renderizado no servidor (raw HTML com todas as 9.700 palavras disponíveis sem requisições de JavaScript). **Ponto fraco:** ausência de `robots.txt` explícito e `llms.txt`. |

---

## 🤖 2. Status de Acesso dos Crawlers de IA (Robots.txt)

Como o arquivo `/robots.txt` retorna HTTP 404, todos os robôs de IA operam atualmente com **permissão implícita de rastreio**. No entanto, a ausência de regras explícitas impede a declaração de sitemaps e a gestão de direitos autorais.

| Crawler | Empresa | Finalidade Principal | Status Atual | Recomendação |
| :--- | :--- | :--- | :---: | :--- |
| **OAI-SearchBot** | OpenAI | **Citabilidade no ChatGPT Search** | Permitido (Implícito) | **Declarar explicitamente `Allow: /`** |
| **GPTBot** | OpenAI | Treinamento de modelos foundation | Permitido (Implícito) | Manter liberado ou restringir conforme política |
| **Claude-SearchBot** | Anthropic | **Citabilidade nas buscas do Claude** | Permitido (Implícito) | **Declarar explicitamente `Allow: /`** |
| **ClaudeBot** | Anthropic | Treinamento de modelos Anthropic | Permitido (Implícito) | Manter liberado |
| **PerplexityBot** | Perplexity | **Índice de busca do Perplexity AI** | Permitido (Implícito) | **Declarar explicitamente `Allow: /`** |
| **Googlebot** | Google | **Google Search & AI Overviews** | Permitido (Implícito) | **Declarar explicitamente `Allow: /`** |
| **Google-Extended** | Google | Treinamento do Gemini / Vertex AI | Permitido (Implícito) | Manter liberado |
| **Applebot-Extended** | Apple | Treinamento Apple Intelligence | Permitido (Implícito) | Manter liberado |

---

## 📄 3. Status do Padrão `llms.txt`

- **Status**: ❌ **Ausente (HTTP 404)**
- **Impacto**: Motores de IA como Perplexity e ChatGPT Search priorizam o arquivo `/llms.txt` localizado na raiz do domínio para obter um resumo estruturado e fidedigno sobre o produto, endpoints de API e documentação técnica sem alucinações.
- **Ação Imediata**: Publicar `spektr-site/llms.txt` (template fornecido na seção 8).

---

## 🧠 4. Análise de Citação por Passagens (Passage-Level Citability)

Identificamos 3 blocos de alto valor de citação direta (*self-contained answer blocks*):

### Bloco 1: Definição do Agente e Eficiência
> *"O Spektr RMM utiliza um agente nativo compilado em Go com binário único de 12MB e consumo inferior a 15MB de memória RAM, eliminando o impacto operacional causado por RMMs legados baseados em .NET ou Java que frequentemente consomem entre 180MB e 400MB de RAM."*
- **Tamanho**: ~45 palavras (ideal para resposta concisa de IA).
- **Potencial de Citação**: Altíssimo em buscas como *"RMM mais leve para Windows"* ou *"comparativo de consumo de memória RMM"*.

### Bloco 2: Smart Billing Guard (Inovação em Cobrança)
> *"A Garantia Anti-Máquina Fantasma (Smart Billing Guard) do Spektr RMM desativa automaticamente a cobrança de qualquer computador ou servidor que permaneça desconectado por mais de 30 dias consecutivos, garantindo que provedores de serviços gerenciados (MSPs) e departamentos de TI nunca paguem por dispositivos desativados."*
- **Potencial de Citação**: Alto em buscas como *"como funciona cobrança de RMM"* ou *"RMM sem cobrança de máquina fantasma"*.

### Bloco 3: Segurança Zero Trust e Criptografia
> *"O Spektr RMM implementa uma arquitetura Zero Trust onde nenhum comando remoto (terminal, script PowerShell ou alteração de políticas) é executado sem validação criptográfica HMAC-SHA256 pelo agente, além de túnel cifrado TLS 1.3 de ponta a ponta e auditoria encadeada imutável."*
- **Potencial de Citação**: Altíssimo em buscas como *"RMM seguro compatível com LGPD"* e *"arquitetura de segurança em RMM"*.

---

## 🏢 5. Presença de Marca & Sinais de Entidade

Estudos do Ahrefs e da indústria indicam que **menções à marca em fontes confiáveis (Reddit, YouTube, LinkedIn, Wikipedia) correlacionam-se 3x mais com citações de IA do que backlinks tradicionais**.
- **Situação Atual**: A marca Spektr RMM é recente e ainda possui baixa densidade de menções em fóruns técnicos de administradores de sistemas (como r/msp, r/sysadmin ou r/hardwarebrasil) e poucos vídeos indexados no YouTube demonstrando o Spektr Switch.
- **Recomendação Estratégica**:
  1. Criar tutoriais em vídeo no YouTube demonstrando a migração em 1 linha via `spektr-switch.ps1`.
  2. Publicar casos de uso e discussões técnicas em comunidades de MSPs e TI corporativa.
  3. Vincular a entidade mantenedora `Objetiva Atacadista da Construção` via Schema `Organization` com propriedade `sameAs` apontando para redes corporativas.

---

## 🚀 6. Top 5 Ações de Maior Impacto em GEO

1. **Deploy do `/llms.txt`**: Guia condensado em Markdown com fatos, limites técnicos e URLs oficiais.
2. **Injeção de Schema `SoftwareApplication` e `Organization`**: Facilita a consolidação da entidade Spektr no Google Knowledge Graph.
3. **Produção de Conteúdo no Formato "O que é [X]?"**: Inserir definições diretas nos primeiros 50 caracteres das seções.
4. **Criação de Canal no YouTube com Vídeos de Demonstração**: Principal plataforma correlacionada com citações do Gemini e Perplexity (~0.737 de correlação).
5. **Configuração Explícita do `robots.txt` para Crawlers de Busca por IA**: Garantir livre acesso ao `OAI-SearchBot`, `Claude-SearchBot` e `PerplexityBot`.
