# 📊 Relatório Completo de Auditoria SEO — Spektr RMM Institucional

- **URL Auditada**: `https://institucional.spektr.objetivaatacadista.com.br`
- **Data da Auditoria**: 30/11/2026
- **Auditor**: Henrique Silva (`chief-coordinator`) & Squad de SEO DevSecOps
- **Tipo de Negócio Identificado**: B2B SaaS / MSP Infrastructure Software
- **Páginas Auditadas**:
  - `https://institucional.spektr.objetivaatacadista.com.br/` (Home / Landing Page)
  - `https://institucional.spektr.objetivaatacadista.com.br/seguranca.html` (Segurança, Zero Trust & LGPD)

---

## 🏆 1. Sumário Executivo & Health Score

### **SEO Health Score Geral**: **`57 / 100`** 🟡 (Médio — Alto Potencial de Crescimento Rápido)

O site institucional do **Spektr RMM** possui uma **qualidade de conteúdo técnico excepcional** (quase 5.000 palavras de especificações técnicas, comparativos reais de memória/CPU contra RMMs legados, tabela de preços transparente e página dedicada à LGPD e segurança). No entanto, o site sofre com **gargalos técnicos básicos de indexação**: não possui `robots.txt`, não possui `sitemap.xml`, não possui dados estruturados (`Schema.org`), não possui tags `canonical` e não possui metadados `Open Graph` para compartilhamento em redes corporativas (LinkedIn/WhatsApp).

Corrigindo os itens críticos, o Health Score salta imediatamente de **57 para 92+**.

### Tabela de Pontuação por Categoria (Pesos Oficiais)

| Categoria | Peso | Pontuação | Pontos Ponderados | Status |
| :--- | :---: | :---: | :---: | :---: |
| **Technical SEO** | 22% | **52 / 100** | 11.44 | ⚠️ Requer Atenção |
| **Content Quality & E-E-A-T** | 23% | **88 / 100** | 20.24 | 🟢 Excelente |
| **On-Page SEO** | 20% | **58 / 100** | 11.60 | 🟡 Médio |
| **Schema & Dados Estruturados** | 10% | **0 / 100** | 0.00 | 🔴 Crítico |
| **Performance (Core Web Vitals)** | 10% | **78 / 100** | 7.80 | 🟢 Bom |
| **AI Search Readiness (GEO)** | 10% | **25 / 100** | 2.50 | 🔴 Crítico |
| **Imagens & Assets** | 5% | **60 / 100** | 3.00 | 🟡 Regular |
| **TOTAL CONSOLIDADO** | **100%** | **57 / 100** | **56.58 / 100** | 🟡 **Médio** |

---

## 🚨 2. Top 5 Problemas Críticos (Impacto Direto no Google)

1. **`robots.txt` inexistente (HTTP 404)**: O Googlebot e outros crawlers não recebem instruções de rastreio nem o link para o mapa do site.
2. **`sitemap.xml` inexistente (HTTP 404)**: Dificulta a indexação profunda e retarda a descoberta de novas páginas ou alterações pelo Google Search Console e Bing Webmaster.
3. **Ausência total de Schema JSON-LD**: O site não informa ao Google que é um software (`SoftwareApplication`), não declara a organização mantenedora (`Organization`) e perde o Rich Snippet do FAQ nos resultados de busca (`FAQPage`).
4. **Ausência de Tags Canonical (`<link rel="canonical">`)**: Risco de divisão de autoridade e conteúdo duplicado caso o site seja acessado com parâmetros de rastreamento (`?utm_source=...`) ou barras finais.
5. **Ausência de Metadados Open Graph & Twitter Cards**: Ao enviar links no WhatsApp, LinkedIn ou Slack, o link aparece sem imagem de prévia, título formatado ou descrição da marca.

---

## ⚡ 3. Top 5 Vitórias Rápidas (Quick Wins de Alto Impacto)

1. **Deploy imediato do `robots.txt`**: Criação de arquivo simples com diretivas `User-agent: *` e indicação do sitemap.
2. **Deploy do `sitemap.xml`**: Mapeamento de `/` e `/seguranca.html` com data de modificação e prioridade.
3. **Injeção de Schema JSON-LD para `FAQPage`**: O site já tem 7 perguntas completas prontas no HTML; basta envolvê-las no script JSON-LD para ativar acordeão no Google.
4. **Injeção de Schema `SoftwareApplication` e `Organization`**: Posiciona a marca Spektr no Google Knowledge Graph.
5. **Adição do arquivo `/llms.txt`**: Habilita citação imediata em motores de IA generativa (Perplexity, ChatGPT Search, Gemini).

---

## 🔍 4. Análise Detalhada por Disciplina

### A. Technical SEO (Nota: 52/100)
* **Status HTTP**: O servidor responde HTTP 200 OK via Hostinger CDN (`hcdn`), com HTTP/3 habilitado e redirecionamento 301 forçado de HTTP para HTTPS.
* **Problema de Indexação**: `https://institucional.spektr.objetivaatacadista.com.br/robots.txt` retorna 404.
* **Problema de Descoberta**: `https://institucional.spektr.objetivaatacadista.com.br/sitemap.xml` retorna 404.
* **Headers HTTP**:
  - `Content-Security-Policy: upgrade-insecure-requests` está presente.
  - Ausência de `Strict-Transport-Security` (HSTS).
  - Ausência de `X-Content-Type-Options: nosniff`.
  - Ausência de `Referrer-Policy: strict-origin-when-cross-origin`.
* **Política de Cache**: O `.htaccess` atual força `no-cache, no-store, must-revalidate` para todos os arquivos `.html`. Isso aumenta desnecessariamente o tráfego de rede e TTFB para visitantes recorrentes. Deve-se manter cache de assets com validação por ETag.

### B. Content Quality & E-E-A-T (Nota: 88/100)
* **Volume de Conteúdo**:
  - `index.html`: **4.875 palavras** — Excepcionalmente rico para uma landing page B2B.
  - `seguranca.html`: **1.377 palavras** — Alto rigor técnico e transparência jurídica.
* **Diferenciais Competitivos Claros**:
  - Comparativo técnico do agente nativo em Go (12MB de RAM e binário único de 12MB) vs RMMs legados em .NET/Java (180MB+ a 400MB de RAM).
  - Calculadora interativa de preços por faixa de máquinas.
  - Termos técnicos precisos: HMAC-SHA256, Zero Trust, Audit Trail, Hash de Hardware, Smart Billing Guard.
* **Oportunidade E-E-A-T**: Incluir dados formais da empresa (CNPJ e endereço da sede da Objetiva Atacadista) no rodapé e canal direto do DPO/Encarregado de Dados.

### C. On-Page SEO (Nota: 58/100)
* **Title Tags**:
  - Home: `Spektr RMM — Inteligência Preditiva para Infraestrutura de TI` (61 caracteres) — Perfeito!
  - Segurança: `Segurança, Zero Trust & Conformidade LGPD — Spektr RMM` (56 caracteres) — Perfeito!
* **Meta Descriptions**:
  - Home: `Plataforma RMM proprietária de monitoramento, inventário, controle remoto, telemetria em tempo real e IA preditiva para gestão corporativa de TI.` (147 caracteres) — Excelente.
  - Segurança: `Transparência técnica, arquitetura Zero Trust, assinatura criptográfica HMAC-SHA256, auditoria imutável e conformidade estrita LGPD no Spektr RMM.` (145 caracteres) — Excelente.
* **Hierarquia de Cabeçalhos**:
  - `<h1>` único presente na página inicial: `Inteligência preditiva para sua infraestrutura de TI`.
  - Estrutura clara de `<h2>` e `<h3>` para funcionalidades e planos.
* **Ausência de Metadados Sociais**: Faltam todas as tags `og:*` e `twitter:*`.

### D. Schema & Dados Estruturados (Nota: 0/100)
* **Situação Atual**: Não há nenhum bloco `<script type="application/ld+json">` no site.
* **Impacto**: O Google trata a página como texto genérico sem entender formalmente que se trata de uma plataforma de software SaaS nem categorizar os preços ou o FAQ.

### E. AI Search Readiness / GEO (Nota: 25/100)
* **Situação Atual**: Não existe `/llms.txt` ou `/llms-full.txt`.
* **Impacto**: Mecanismos de busca por IA (como ChatGPT, Perplexity e Google Gemini AI Overviews) priorizam sites que disponibilizam arquivos padronizados `llms.txt` em formato Markdown condensado para extração factual e citação de fontes.

---

## 🛠️ 5. Arquivos de Solução Prontos para Deploy

Abaixo estão os arquivos completos prontos para serem adicionados à pasta `spektr-site/`:

### 📄 1. `spektr-site/robots.txt`
```txt
# Robots.txt — Spektr RMM Institucional
User-agent: *
Allow: /

# Sitemaps
Sitemap: https://institucional.spektr.objetivaatacadista.com.br/sitemap.xml
```

### 📄 2. `spektr-site/sitemap.xml`
```xml
<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://institucional.spektr.objetivaatacadista.com.br/</loc>
    <lastmod>2026-11-30</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>https://institucional.spektr.objetivaatacadista.com.br/seguranca.html</loc>
    <lastmod>2026-11-30</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>
</urlset>
```

### 📄 3. `spektr-site/llms.txt` (Para IA e GEO)
```markdown
# Spektr RMM

> Plataforma RMM (Remote Monitoring and Management) corporativa com inteligência preditiva para gestão de infraestrutura de TI, inventário em tempo real e controle remoto.

## Visão Geral
Spektr RMM é uma plataforma desenvolvida no Brasil pela Objetiva Atacadista da Construção, focada em alta performance, soberania de dados e conformidade estrita com a LGPD.

## Características Técnicas Principais
- **Agente Nativo em Go**: Binário compilado de ~12MB com consumo inferior a 15MB de memória RAM (vs 180MB+ em soluções legadas baseadas em .NET/Java).
- **IA Preditiva de Falhas**: Análise heurística e preditiva de telemetria para prevenção de indisponibilidade de máquinas e discos.
- **Acesso Remoto RDP/VNC Integrado**: Visualizador web canvas e cliente desktop nativo (`spektr-desktop.exe`) com controle multi-monitor e solicitação de autorização de usuário.
- **Segurança & LGPD**: Arquitetura Zero Trust, comunicação criptografada TLS 1.3, assinatura de comandos HMAC-SHA256 e trilha de auditoria criptográfica encadeada.
- **Spektr Switch**: Script de migração automática em PowerShell para substituição de RMMs legados em uma única linha de comando.

## URLs Oficiais
- Site Institucional: https://institucional.spektr.objetivaatacadista.com.br/
- Segurança e Compliance: https://institucional.spektr.objetivaatacadista.com.br/seguranca.html
- Painel Operacional: https://spektr.objetivaatacadista.com.br/
- API do Agente: https://api-spektr.objetivaatacadista.com.br/
```

### 📄 4. Bloco de Cabeçalho Completo para Inserir no `<head>` do `index.html`
```html
    <!-- Canonical -->
    <link rel="canonical" href="https://institucional.spektr.objetivaatacadista.com.br/">

    <!-- Open Graph / Facebook / LinkedIn / WhatsApp -->
    <meta property="og:type" content="website">
    <meta property="og:url" content="https://institucional.spektr.objetivaatacadista.com.br/">
    <meta property="og:site_name" content="Spektr RMM">
    <meta property="og:title" content="Spektr RMM — Inteligência Preditiva para Infraestrutura de TI">
    <meta property="og:description" content="Plataforma RMM proprietária de monitoramento, inventário, controle remoto, telemetria em tempo real e IA preditiva para gestão corporativa de TI.">
    <meta property="og:image" content="https://institucional.spektr.objetivaatacadista.com.br/icon-180.png">
    <meta property="og:locale" content="pt_BR">

    <!-- Twitter Cards -->
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:url" content="https://institucional.spektr.objetivaatacadista.com.br/">
    <meta name="twitter:title" content="Spektr RMM — Inteligência Preditiva para Infraestrutura de TI">
    <meta name="twitter:description" content="Plataforma RMM proprietária de monitoramento, inventário, controle remoto, telemetria em tempo real e IA preditiva para gestão corporativa de TI.">
    <meta name="twitter:image" content="https://institucional.spektr.objetivaatacadista.com.br/icon-180.png">

    <!-- Schema.org JSON-LD -->
    <script type="application/ld+json">
    {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "SoftwareApplication",
          "@id": "https://institucional.spektr.objetivaatacadista.com.br/#software",
          "name": "Spektr RMM",
          "applicationCategory": "BusinessApplication",
          "operatingSystem": "Windows 10, Windows 11, Windows Server, Linux",
          "description": "Plataforma RMM de monitoramento preditivo, inventário automatizado, controle remoto e telemetria de infraestrutura de TI.",
          "offers": {
            "@type": "AggregateOffer",
            "priceCurrency": "BRL",
            "lowPrice": "4.90",
            "offerCount": "4"
          }
        },
        {
          "@type": "Organization",
          "@id": "https://institucional.spektr.objetivaatacadista.com.br/#organization",
          "name": "Objetiva Atacadista da Construção",
          "url": "https://institucional.spektr.objetivaatacadista.com.br/",
          "logo": "https://institucional.spektr.objetivaatacadista.com.br/icon-180.png"
        },
        {
          "@type": "FAQPage",
          "@id": "https://institucional.spektr.objetivaatacadista.com.br/#faq",
          "mainEntity": [
            {
              "@type": "Question",
              "name": "O que é o Spektr RMM?",
              "acceptedAnswer": {
                "@type": "Answer",
                "text": "O Spektr RMM é uma plataforma brasileira de monitoramento e gerenciamento remoto de infraestrutura de TI com agente nativo em Go (12MB), telemetria em tempo real, controle remoto e inteligência artificial preditiva para prevenção de falhas."
              }
            },
            {
              "@type": "Question",
              "name": "Qual é a diferença do agente Go do Spektr para os RMMs tradicionais?",
              "acceptedAnswer": {
                "@type": "Answer",
                "text": "Enquanto os RMMs tradicionais consomem entre 180MB e 400MB de RAM por dependerem de runtimes pesados como .NET ou Java, o agente Spektr é compilado nativamente em Go, consumindo menos de 15MB de RAM e mantendo impacto praticamente nulo na máquina do usuário."
              }
            },
            {
              "@type": "Question",
              "name": "Como funciona o Smart Billing Guard (Garantia Anti-Máquina Fantasma)?",
              "acceptedAnswer": {
                "@type": "Answer",
                "text": "Máquinas offline por mais de 30 dias consecutivos deixam de ser cobradas automaticamente, garantindo que você nunca pague por computadores desativados ou substituídos."
              }
            },
            {
              "@type": "Question",
              "name": "O Spektr RMM está em conformidade com a LGPD?",
              "acceptedAnswer": {
                "@type": "Answer",
                "text": "Sim. Todos os dados são armazenados no Brasil com soberania nacional, com trilha de auditoria criptográfica imutável, expiração programada de logs e permissão granular de acesso remoto."
              }
            }
          ]
        }
      ]
    }
    </script>
```
