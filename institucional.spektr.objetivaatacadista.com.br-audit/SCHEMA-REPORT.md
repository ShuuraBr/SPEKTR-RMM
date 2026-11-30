# 🏷️ Relatório de Dados Estruturados (SEO-Schema)

- **URL Auditada**: `https://institucional.spektr.objetivaatacadista.com.br`
- **Data da Auditoria**: 30/11/2026
- **Auditor**: Henrique Silva (`chief-coordinator`) & Squad de SEO DevSecOps

---

## 🔍 1. Diagnóstico de Detecção

- **Formato Analisado**: JSON-LD, Microdados (`itemscope`), RDFa.
- **Blocos JSON-LD Encontrados**: **0**.
- **Erros de Sintaxe**: Nenhum (ausência total de blocos).
- **Status Geral**: 🔴 **Crítico (0/100)** — O site perde oportunidades essenciais no Google Knowledge Graph e na compreensão por motores de IA.

---

## 📋 2. Tabela de Validação de Schemas Recomendados

| Schema | Tipo | Status Atual | Status Recomendado | Finalidade Principal |
| :--- | :--- | :---: | :---: | :--- |
| **SoftwareApplication** | Entidade de Software | ❌ Ausente | ✅ Gerado | Declarar categoria, SOs (Windows/Linux), preços e autor. |
| **Organization** | Organização | ❌ Ausente | ✅ Gerado | Fortalecer autoridade da Objetiva Atacadista da Construção. |
| **WebSite** | Site Oficial | ❌ Ausente | ✅ Gerado | Estabelecer o domínio institucional como autoritário. |
| **FAQPage / QAPage** | Perguntas e Respostas | ❌ Ausente | ✅ Gerado | Habilitar respostas estruturadas para motores de IA e Bing. |
| **BreadcrumbList** | Trilha de Navegação | ❌ Ausente | ✅ Gerado (Segurança) | Hierarquia de navegação nos snippets de busca. |

> **Nota sobre FAQPage (Atualização Maio 2026)**:
> O Google descontinuou os Rich Results de acordeão para `FAQPage` em buscas gerais em 7 de maio de 2026. No entanto, o markup `FAQPage` **continua plenamente ativo e recomendado** para:
> 1. Indexação e citação direta por motores de IA (ChatGPT Search, Perplexity, Claude e Gemini).
> 2. Rich Snippets no Bing e ecossistema Copilot.
> 3. Entendimento semântico da página.

---

## 💻 3. Código Gerado e Validado

O arquivo JSON-LD completo e validado contra a especificação Schema.org foi gerado em:
👉 [`institucional.spektr.objetivaatacadista.com.br-audit/generated-schema.json`](file:///h:/00%20-%20HTML/SPEKTR-RMM/institucional.spektr.objetivaatacadista.com.br-audit/generated-schema.json)

Para implementar, basta envolver o JSON em uma tag `<script type="application/ld+json">` dentro do `<head>` de `spektr-site/index.html`.
