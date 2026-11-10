import os

# Cores e Constantes
AMBER = "#F59E0B"
DARK = "#050810"

# --- SVGs ---

logo_svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 100" width="400" height="100">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#78350f"/>
      <stop offset="100%" stop-color="#451a03"/>
    </linearGradient>
  </defs>
  
  <g transform="translate(10, 10) scale(0.15)">
    <rect width="512" height="512" rx="112" fill="url(#bg)"/>
    <path d="M280 96 L152 296 L232 296 L216 416 L368 200 L280 200 Z"
          fill="#fbbf24" stroke="#fbbf24" stroke-width="8" stroke-linejoin="round"/>
  </g>

  <text x="105" y="55" font-family="'Inter', Arial, sans-serif" font-weight="800" font-size="34" fill="{DARK}" letter-spacing="2">SPEKTR</text>
  <text x="107" y="75" font-family="'Inter', Arial, sans-serif" font-weight="600" font-size="14" fill="{AMBER}" letter-spacing="3">RMM PLATFORM</text>
</svg>
"""

marca_dagua_svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#78350f"/>
      <stop offset="100%" stop-color="#451a03"/>
    </linearGradient>
  </defs>
  <g opacity="0.05">
    <rect width="512" height="512" rx="112" fill="url(#bg)"/>
    <path d="M280 96 L152 296 L232 296 L216 416 L368 200 L280 200 Z"
          fill="#fbbf24" stroke="#fbbf24" stroke-width="8" stroke-linejoin="round"/>
  </g>
</svg>
"""

# Prepare inline SVG for CSS background
import urllib.parse
marca_dagua_inline = "data:image/svg+xml;utf8," + urllib.parse.quote(marca_dagua_svg)

# --- HTML Template ---

html_content = f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <title>Papel Timbrado - Spektr RMM</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;800&display=swap" rel="stylesheet">
    <style>
        :root {{
            --amber: #F59E0B;
            --dark: #050810;
            --muted: #64748B;
        }}
        body {{
            margin: 0;
            padding: 0;
            background-color: #e2e8f0;
            font-family: 'Inter', sans-serif;
            display: flex;
            justify-content: center;
        }}
        .page {{
            width: 210mm;
            min-height: 297mm;
            background: #ffffff;
            box-shadow: 0 10px 20px rgba(0,0,0,0.1);
            margin: 10mm 0;
            position: relative;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            overflow: hidden;
        }}
        
        /* Marca d'água no centro exato da página */
        .watermark {{
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            width: 500px;
            height: 500px;
            background: url('{marca_dagua_inline}') center center no-repeat;
            background-size: contain;
            pointer-events: none;
            z-index: 1;
        }}

        /* Linhas de contraste (Design) */
        .top-bar {{
            height: 8px;
            width: 100%;
            background: linear-gradient(90deg, var(--dark) 0%, var(--dark) 40%, var(--amber) 40%, var(--amber) 100%);
        }}
        .left-border {{
            position: absolute;
            top: 0;
            left: 0;
            width: 8px;
            height: 100%;
            background: var(--dark);
        }}

        header {{
            padding: 20mm 20mm 10mm 25mm;
            display: flex;
            justify-content: space-between;
            align-items: center;
            z-index: 2;
        }}
        .logo {{
            width: 250px;
        }}
        .contact-info {{
            text-align: right;
            font-size: 10pt;
            color: var(--muted);
            line-height: 1.6;
        }}
        .contact-info strong {{
            color: var(--dark);
        }}

        .content {{
            padding: 10mm 20mm 10mm 25mm;
            font-size: 11pt;
            color: #333;
            line-height: 1.6;
            flex-grow: 1;
            z-index: 2;
        }}

        footer {{
            margin-top: auto;
            padding: 15mm 20mm 15mm 25mm;
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-top: 1px solid #e2e8f0;
            z-index: 2;
            background-color: #fafafa;
        }}
        .slogan {{
            font-size: 9pt;
            font-weight: 800;
            color: var(--dark);
            letter-spacing: 1px;
            text-transform: uppercase;
        }}
        .slogan span {{
            color: var(--amber);
        }}
        .bottom-bar {{
            height: 4px;
            width: 100%;
            background: var(--amber);
            position: absolute;
            bottom: 0;
            left: 0;
        }}

        @media print {{
            body {{ background-color: #ffffff; margin: 0; }}
            .page {{ margin: 0; box-shadow: none; width: 100%; height: 100%; page-break-after: always; }}
            .watermark {{ -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
        }}
    </style>
</head>
<body>
    <div class="page">
        <!-- Elementos de design -->
        <div class="top-bar"></div>
        <div class="left-border"></div>
        
        <div class="watermark"></div>

        <header>
            <div class="logo">
                <img src="logo_spektr_v2.svg" alt="Spektr RMM Logo" style="width: 100%;">
            </div>
            <div class="contact-info">
                <strong>E-mail:</strong> teninho1508@gmail.com<br>
                <strong>Telefone:</strong> +55 61 9 9229-1746
            </div>
        </header>
        
        <div class="content">
            <p><strong>Para:</strong> [Nome do Destinatário]</p>
            <p><strong>Data:</strong> 02 de Outubro de 2026</p>
            <br>
            <p>Prezado(a),</p>
            <p>[Corpo do documento.]</p>
        </div>
        
        <footer>
            <div class="slogan">SPEKTR <span>Inteligência para sua Infraestrutura de TI</span></div>
        </footer>
        <div class="bottom-bar"></div>
    </div>
</body>
</html>"""

if __name__ == "__main__":
    with open("logo_spektr_v2.svg", "w", encoding="utf-8") as f:
        f.write(logo_svg)
    with open("marca_dagua_v2.svg", "w", encoding="utf-8") as f:
        f.write(marca_dagua_svg)
    with open("Papel_Timbrado_Spektr_v2.html", "w", encoding="utf-8") as f:
        f.write(html_content)
    print("Arquivos atualizados gerados com sucesso!")
