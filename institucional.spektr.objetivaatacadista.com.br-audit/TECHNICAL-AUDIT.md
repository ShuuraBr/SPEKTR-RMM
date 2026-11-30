# 🛠️ Auditoria Técnica de SEO (SEO-Technical)

- **URL Auditada**: `https://institucional.spektr.objetivaatacadista.com.br`
- **Data da Auditoria**: 30/11/2026
- **Auditor**: Henrique Silva (`chief-coordinator`) & Squad de SEO DevSecOps

---

## 📊 1. Pontuação Técnica Geral: **`58 / 100`** 🟡

| Categoria Técnica | Status | Nota | Detalhes Principais |
| :--- | :---: | :---: | :--- |
| **Crawlability (Rastreabilidade)** | 🔴 Fail | **45 / 100** | `robots.txt` e `sitemap.xml` retornam 404; raw HTML de 115KB está bem abaixo do teto de 2MB do Googlebot. |
| **Indexability (Indexabilidade)** | ⚠️ Warn | **60 / 100** | URLs limpas e conteúdo rico, porém sem tag `<link rel="canonical">` auto-referencial. |
| **Security (Segurança & Transporte)** | ⚠️ Warn | **70 / 100** | HTTPS ativo com redirect 301 de HTTP, TLS 1.3, mas sem HSTS, `X-Content-Type-Options: nosniff` ou `Referrer-Policy`. |
| **URL Structure (Estrutura de URLs)** | 🟢 Pass | **95 / 100** | URLs curtas, descritivas e limpas (`/`, `/seguranca.html`), sem parâmetros desnecessários ou cadeias de redirecionamento. |
| **Mobile & Page Experience** | 🟢 Pass | **85 / 100** | Viewport responsivo correto, layout adaptável, alvos de toque adequados, sem interstitials intrusivos. |
| **Core Web Vitals (Estimativa Lab)** | 🟢 Pass | **80 / 100** | Zero frameworks pesados (vanilla JS/CSS), sem bloqueio de renderização por scripts externos, CLS próximo de zero. |
| **Structured Data (Dados Estruturados)** | 🔴 Fail | **0 / 100** | Zero schemas JSON-LD presentes no código HTML. |
| **JS Rendering (Renderização)** | 🟢 Pass | **95 / 100** | Todo o conteúdo crítico é entregue no HTML inicial bruto (SSR/estático), legível sem necessidade de execução de JavaScript. |
| **IndexNow Protocol** | ⚠️ Warn | **0 / 100** | Chave IndexNow não configurada para indexação instantânea no Bing e Yandex. |

---

## 🚨 2. Problemas Críticos (Fix Imediato)

1. **`robots.txt` Retornando HTTP 404**:
   - *Impacto*: Crawlers como Googlebot e Bingbot assumem rastreamento sem restrições, mas não conseguem descobrir a localização do sitemap.
   - *Solução*: Criar `spektr-site/robots.txt` com `Allow: /` e apontamento para `https://institucional.spektr.objetivaatacadista.com.br/sitemap.xml`.
2. **`sitemap.xml` Retornando HTTP 404**:
   - *Impacto*: Dificulta a descoberta automática e imediata de páginas novas e datas de alteração (`lastmod`).
   - *Solução*: Publicar `spektr-site/sitemap.xml` com as URLs oficiais.

---

## 🟠 3. Alta Prioridade (Fix em até 1 semana)

3. **Tags Canonical Ausentes**:
   - *Impacto*: Se a página for acessada via `https://institucional.spektr.objetivaatacadista.com.br/?ref=promo` ou `http://...`, motores de busca podem considerar páginas duplicadas.
   - *Solução*: Inserir `<link rel="canonical" href="https://institucional.spektr.objetivaatacadista.com.br/">` no `index.html` e na página `seguranca.html`.
4. **Ausência de Cabeçalhos HTTP de Proteção**:
   - *Impacto*: Não atinge nota máxima de segurança e trust.
   - *Solução*: Configurar no `.htaccess`:
     ```apache
     <IfModule mod_headers.c>
         Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains"
         Header always set X-Content-Type-Options "nosniff"
         Header always set X-Frame-Options "SAMEORIGIN"
         Header always set Referrer-Policy "strict-origin-when-cross-origin"
     </IfModule>
     ```

---

## 🟡 4. Média Prioridade (Fix em até 1 mês)

5. **Política de Cache de Arquivos HTML**:
   - *Impacto*: O `.htaccess` atual força `Cache-Control: no-cache, no-store, must-revalidate` para todos os arquivos `.html`.
   - *Solução*: Permitir revalidação via ETag com `Cache-Control: public, max-age=0, must-revalidate`.
6. **Implementação do Protocolo IndexNow**:
   - *Impacto*: Submissão automática em tempo real para o índice do Bing e ecossistema Copilot.
   - *Solução*: Gerar chave IndexNow de 32 caracteres hexadecimais e disponibilizar arquivo na raiz.
