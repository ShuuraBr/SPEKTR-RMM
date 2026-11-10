import os
from PIL import Image, ImageDraw, ImageFont
import docx
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

def get_font(name, size):
    try:
        return ImageFont.truetype(name, size)
    except IOError:
        try:
            return ImageFont.truetype("arialbd.ttf", size)
        except IOError:
            return ImageFont.load_default()

def create_images():
    icon_path = r"frontend\public\icon-512.png"
    
    # 1. LOGO FINAL (PNG for Word)
    width, height = 500, 120
    logo = Image.new("RGBA", (width, height), (255, 255, 255, 0))
    if os.path.exists(icon_path):
        icon = Image.open(icon_path).convert("RGBA")
        icon_resized = icon.resize((90, 90), Image.Resampling.LANCZOS)
        logo.paste(icon_resized, (0, 15), icon_resized)
    
    draw = ImageDraw.Draw(logo)
    font_large = get_font("arialbd.ttf", 40)
    font_small = get_font("arialbd.ttf", 16)
    
    draw.text((105, 22), "SPEKTR", fill=(5, 8, 16, 255), font=font_large)
    draw.text((107, 65), "RMM PLATFORM", fill=(245, 158, 11, 255), font=font_small)
    logo.save("logo_final.png")
    
    # 2. FUNDO TIMBRADO (A4 Background for Word)
    # A4 at 300 DPI: 2480 x 3508
    bg_w, bg_h = 2480, 3508
    bg = Image.new("RGBA", (bg_w, bg_h), (255, 255, 255, 0))
    draw_bg = ImageDraw.Draw(bg)
    
    # Top bars (Right edge)
    # Dark bar, then Amber bar
    bar_h = 40
    dark_w, amber_w = 400, 200
    draw_bg.rectangle([bg_w - dark_w - amber_w, 0, bg_w - amber_w, bar_h], fill=(5, 8, 16, 255))
    draw_bg.rectangle([bg_w - amber_w, 0, bg_w, bar_h], fill=(245, 158, 11, 255))
    
    # Bottom bars (Left margin aligned)
    # Left margin ~ 1 inch = 300 pixels
    lm = 300
    amber_w_bot, dark_w_bot = 200, 400
    draw_bg.rectangle([lm, bg_h - bar_h, lm + amber_w_bot, bg_h], fill=(245, 158, 11, 255))
    draw_bg.rectangle([lm + amber_w_bot, bg_h - bar_h, lm + amber_w_bot + dark_w_bot, bg_h], fill=(5, 8, 16, 255))
    
    # Watermark
    wm_size = 1300
    x0 = (bg_w - wm_size) // 2
    y0 = (bg_h - wm_size) // 2
    
    # Rounded rect
    try:
        draw_bg.rounded_rectangle([x0, y0, x0+wm_size, y0+wm_size], radius=280, fill=(244, 244, 244, 255))
    except AttributeError:
        # Fallback if older Pillow
        draw_bg.rectangle([x0, y0, x0+wm_size, y0+wm_size], fill=(244, 244, 244, 255))
        
    # Bolt
    scale = wm_size / 512
    bolt_points = [
        (280*scale + x0, 96*scale + y0),
        (152*scale + x0, 296*scale + y0),
        (232*scale + x0, 296*scale + y0),
        (216*scale + x0, 416*scale + y0),
        (368*scale + x0, 200*scale + y0),
        (280*scale + x0, 200*scale + y0)
    ]
    draw_bg.polygon(bolt_points, fill=(255, 255, 255, 255))
    
    bg.save("fundo_timbrado.png")

def create_docx():
    doc = docx.Document()
    
    # Margins A4
    sections = doc.sections
    for section in sections:
        section.page_height = docx.shared.Mm(297)
        section.page_width = docx.shared.Mm(210)
        section.top_margin = docx.shared.Mm(25)
        section.bottom_margin = docx.shared.Mm(45)
        section.left_margin = docx.shared.Mm(25)
        section.right_margin = docx.shared.Mm(25)
        
        # Header (Logo)
        header = section.header
        p_logo = header.paragraphs[0]
        r_logo = p_logo.add_run()
        r_logo.add_picture("logo_final.png", width=Inches(2.5))
        
        # Footer
        footer = section.footer
        p_line = footer.paragraphs[0]
        # Simulate the yellow border line
        r_line = p_line.add_run("____________________________________________________________________________________")
        r_line.font.color.rgb = RGBColor(245, 158, 11)
        r_line.font.size = Pt(8)
        
        # Add table for footer columns
        table = footer.add_table(rows=1, cols=2, width=Inches(6.5))
        
        # Left cell
        cell_l = table.cell(0, 0)
        p_l = cell_l.paragraphs[0]
        r_l1 = p_l.add_run("Spektr - ")
        r_l1.font.bold = True
        r_l1.font.size = Pt(9)
        r_l1.font.name = "Arial"
        r_l2 = p_l.add_run("RMM Plataform\n")
        r_l2.font.bold = True
        r_l2.font.color.rgb = RGBColor(245, 158, 11)
        r_l2.font.size = Pt(9)
        r_l2.font.name = "Arial"
        r_l3 = p_l.add_run("Brasília - Distrito Federal")
        r_l3.font.size = Pt(9)
        r_l3.font.name = "Arial"
        
        # Right cell
        cell_r = table.cell(0, 1)
        p_r = cell_r.paragraphs[0]
        p_r.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        r_r = p_r.add_run("E-mail: teninho1508@gmail.com\nTelefone: (61) 9 9229-1746")
        r_r.font.size = Pt(9)
        r_r.font.name = "Arial"

    doc.add_paragraph("Documento Formal\n\n[Insira o texto aqui]")
    doc.save("Papel_Timbrado_Final.docx")

def create_html():
    svg_logo = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 100" width="220" height="60">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#78350f"/><stop offset="100%" stop-color="#451a03"/>
    </linearGradient>
  </defs>
  <g transform="translate(10, 5) scale(0.18)">
    <rect width="512" height="512" rx="112" fill="url(#bg)"/>
    <path d="M280 96 L152 296 L232 296 L216 416 L368 200 L280 200 Z" fill="#fbbf24" stroke="#fbbf24" stroke-width="8" stroke-linejoin="round"/>
  </g>
  <text x="115" y="48" font-family="'Inter', Arial, sans-serif" font-weight="800" font-size="36" fill="#050810">SPEKTR</text>
  <text x="117" y="72" font-family="'Inter', Arial, sans-serif" font-weight="800" font-size="14" fill="#F59E0B">RMM PLATFORM</text>
</svg>'''

    wm_svg = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%">
  <rect width="512" height="512" rx="112" fill="#F4F4F4"/>
  <path d="M280 96 L152 296 L232 296 L216 416 L368 200 L280 200 Z" fill="#FFFFFF"/>
</svg>'''
    import urllib.parse
    wm_inline = "data:image/svg+xml;utf8," + urllib.parse.quote(wm_svg)

    html = f'''<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <title>Papel Timbrado Oficial - Spektr</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap" rel="stylesheet">
    <style>
        :root {{
            --amber: #F59E0B;
            --dark: #050810;
        }}
        body {{
            margin: 0; padding: 0; background: #e2e8f0; font-family: 'Inter', sans-serif;
            display: flex; justify-content: center;
        }}
        .page {{
            width: 210mm; min-height: 297mm; background: #ffffff;
            margin: 10mm 0; position: relative; box-sizing: border-box;
            display: flex; flex-direction: column; overflow: hidden;
            box-shadow: 0 10px 20px rgba(0,0,0,0.1);
        }}
        
        .top-bars {{
            position: absolute; top: 0; right: 0;
            display: flex; height: 16px; width: 100px;
        }}
        .top-dark {{ width: 60mm; background: var(--dark); }}
        .top-amber {{ width: 30mm; background: var(--amber); }}

        .bottom-bars {{
            position: absolute; bottom: 0; left: 25mm;
            display: flex; height: 16px;
        }}
        .bot-amber {{ width: 30mm; background: var(--amber); }}
        .bot-dark {{ width: 60mm; background: var(--dark); }}

        .watermark {{
            position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
            width: 600px; height: 600px;
            background: url('{wm_inline}') center center no-repeat; background-size: contain;
            pointer-events: none; z-index: 1;
        }}

        header {{
            padding: 25mm 25mm 10mm 25mm; z-index: 2;
        }}
        
        .content {{
            padding: 5mm 25mm 10mm 25mm; font-size: 11pt; line-height: 1.6;
            flex-grow: 1; z-index: 2; color: #111;
        }}

        footer {{
            margin-top: auto; padding: 0 25mm 20mm 25mm; z-index: 2;
        }}
        
        .footer-line {{
            width: 100%; height: 2px; background: var(--amber); margin-bottom: 8px;
        }}
        
        .footer-grid {{
            display: flex; justify-content: space-between; align-items: flex-start;
            font-size: 9.5pt;
        }}
        .footer-left {{ color: #333; }}
        .footer-left strong {{ color: var(--dark); font-weight: 800; }}
        .footer-left strong span {{ color: var(--amber); }}
        .footer-right {{ color: #333; text-align: right; }}

        @media print {{
            body {{ background: #fff; }}
            .page {{ margin: 0; box-shadow: none; width: 100%; height: 100%; page-break-after: always; }}
            .watermark, .top-dark, .top-amber, .bot-amber, .bot-dark, .footer-line {{ -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
        }}
    </style>
</head>
<body>
    <div class="page">
        <!-- Bars -->
        <div style="position:absolute; top:0; right:0; display:flex; height:16px;">
            <div class="top-dark"></div><div class="top-amber"></div>
        </div>
        
        <div class="watermark"></div>

        <header>
            {svg_logo}
        </header>
        
        <div class="content">
            <p><strong>Para:</strong> [Nome do Destinatário]</p>
            <p><strong>Data:</strong> 02 de Outubro de 2026</p>
            <br>
            <p>Prezado(a),</p>
            <p>[Corpo do documento.]</p>
        </div>
        
        <footer>
            <div class="footer-line"></div>
            <div class="footer-grid">
                <div class="footer-left">
                    <strong>Spektr - <span>RMM Plataform</span></strong><br>
                    Brasília - Distrito Federal
                </div>
                <div class="footer-right">
                    E-mail: teninho1508@gmail.com<br>
                    Telefone: (61) 9 9229-1746
                </div>
            </div>
        </footer>
        
        <!-- Bottom Bars -->
        <div class="bottom-bars">
            <div class="bot-amber"></div><div class="bot-dark"></div>
        </div>
    </div>
</body>
</html>'''
    with open("Papel_Timbrado_Final.html", "w", encoding="utf-8") as f:
        f.write(html)

if __name__ == "__main__":
    create_images()
    create_docx()
    create_html()
    print("Arquivos finais gerados!")
