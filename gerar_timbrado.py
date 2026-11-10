import os
import sys
from PIL import Image, ImageDraw, ImageFont
import docx
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH

# Cores
AMBER = (245, 158, 11) # #F59E0B
DARK = (5, 8, 16) # #050810
MUTED = (100, 116, 139)

def get_font(size):
    try:
        return ImageFont.truetype("C:\\Windows\\Fonts\\arialbd.ttf", size)
    except IOError:
        return ImageFont.load_default()

def create_logo():
    width, height = 400, 120
    img = Image.new("RGBA", (width, height), (255, 255, 255, 0))
    draw = ImageDraw.Draw(img)
    
    font_large = get_font(60)
    
    # Draw SPEKTR
    draw.text((10, 20), "SPEKTR", fill=DARK, font=font_large)
    
    # Estimate width to draw RMM
    # textbbox returns (left, top, right, bottom)
    bbox = draw.textbbox((10, 20), "SPEKTR", font=font_large)
    spektr_width = bbox[2] - bbox[0]
    
    # Draw RMM
    draw.text((10 + spektr_width + 15, 20), "RMM", fill=AMBER, font=font_large)
    
    # Draw Slogan below
    font_small = get_font(20)
    draw.text((15, 90), "Inteligência para sua Infraestrutura de TI", fill=MUTED, font=font_small)
    
    img.save("logo_spektr.png")

def create_watermark():
    width, height = 800, 800
    img = Image.new("RGBA", (width, height), (255, 255, 255, 0))
    
    # Create a separate image for rotated text
    txt_img = Image.new("RGBA", (width, height), (255, 255, 255, 0))
    draw = ImageDraw.Draw(txt_img)
    
    font_wm = get_font(120)
    font_rmm = get_font(100)
    
    # Fill with very low opacity
    color_spektr = (5, 8, 16, 10) # 4% opacity approx
    color_rmm = (245, 158, 11, 15)
    
    draw.text((200, 300), "SPEKTR", fill=color_spektr, font=font_wm)
    draw.text((300, 420), "RMM", fill=color_rmm, font=font_rmm)
    
    # Rotate
    rotated = txt_img.rotate(45, expand=1)
    
    # Paste centered
    img.paste(rotated, (0, 0), rotated)
    img.save("marca_dagua.png")

def create_docx():
    doc = docx.Document()
    
    # Set margins
    sections = doc.sections
    for section in sections:
        section.top_margin = Inches(1)
        section.bottom_margin = Inches(1)
        section.left_margin = Inches(1)
        section.right_margin = Inches(1)
        
        # Header
        header = section.header
        htable = header.add_table(1, 2, Inches(6))
        
        # Add logo to left cell
        cell_left = htable.cell(0, 0)
        cell_left.width = Inches(3)
        p_logo = cell_left.paragraphs[0]
        r_logo = p_logo.add_run()
        r_logo.add_picture("logo_spektr.png", width=Inches(2.5))
        
        # Add contact info to right cell
        cell_right = htable.cell(0, 1)
        cell_right.width = Inches(3)
        p_contact = cell_right.paragraphs[0]
        p_contact.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        
        r_contact = p_contact.add_run("teninho1508@gmail.com\n+55 61 9 9229-1746")
        r_contact.font.name = 'Arial'
        r_contact.font.size = Pt(10)
        r_contact.font.color.rgb = RGBColor(100, 116, 139)

        # To add watermark, typically Word uses shapes in header. 
        # python-docx doesn't natively support floating watermark images behind text easily through the high-level API.
        # But we can add it to the body as a centered placeholder if we can't do floating, OR just add the watermark image 
        # to the header and let the user adjust wrap if needed. Let's skip trying to float it via xml and just provide the image.
        
        # Footer
        footer = section.footer
        p_footer = footer.paragraphs[0]
        p_footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r_footer = p_footer.add_run("SPEKTR RMM - Inteligência para sua Infraestrutura de TI")
        r_footer.font.name = 'Arial'
        r_footer.font.size = Pt(9)
        r_footer.font.color.rgb = RGBColor(245, 158, 11)

    # Add a title in the document body
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("Documento Formal")
    r.font.size = Pt(14)
    r.bold = True
    
    doc.add_paragraph("\n[Insira o conteúdo do documento aqui]\n")
    
    doc.save("Papel_Timbrado_Spektr.docx")

def create_html():
    html_content = """<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <title>Papel Timbrado - Spektr RMM</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;800&display=swap" rel="stylesheet">
    <style>
        body {
            margin: 0;
            padding: 0;
            background-color: #f0f0f0;
            font-family: 'Inter', sans-serif;
        }
        .page {
            width: 210mm;
            min-height: 297mm;
            padding: 20mm;
            margin: 10mm auto;
            background: #ffffff url('marca_dagua.png') center center no-repeat;
            background-size: 80%;
            box-shadow: 0 0 10px rgba(0,0,0,0.1);
            position: relative;
            box-sizing: border-box;
        }
        header {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            border-bottom: 2px solid #F59E0B;
            padding-bottom: 15px;
            margin-bottom: 30px;
        }
        .logo img {
            max-width: 200px;
        }
        .contact-info {
            text-align: right;
            font-size: 10pt;
            color: #64748B;
            line-height: 1.5;
        }
        .contact-info strong {
            color: #050810;
        }
        .content {
            font-size: 11pt;
            color: #333;
            line-height: 1.6;
            min-height: 180mm;
        }
        footer {
            border-top: 1px solid #E2E8F0;
            padding-top: 10px;
            text-align: center;
            font-size: 9pt;
            color: #F59E0B;
            font-weight: 600;
        }
        
        @media print {
            body { background-color: #ffffff; }
            .page {
                margin: 0;
                box-shadow: none;
                width: 100%;
                height: 100%;
            }
        }
    </style>
</head>
<body>
    <div class="page">
        <header>
            <div class="logo">
                <img src="logo_spektr.png" alt="Spektr RMM Logo">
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
            <p>[Corpo do documento começa aqui. Você pode digitar os termos do contrato, proposta comercial, ou relatório de infraestrutura de TI.]</p>
        </div>
        
        <footer>
            SPEKTR RMM - Inteligência para sua Infraestrutura de TI
        </footer>
    </div>
</body>
</html>"""
    with open("Papel_Timbrado_Spektr.html", "w", encoding="utf-8") as f:
        f.write(html_content)

if __name__ == "__main__":
    print("Gerando Arte (Logo e Marca d'água)...")
    create_logo()
    create_watermark()
    print("Gerando Word (.docx)...")
    create_docx()
    print("Gerando HTML...")
    create_html()
    print("Concluído!")
