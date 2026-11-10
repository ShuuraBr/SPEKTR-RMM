import os
from PIL import Image, ImageDraw, ImageFont
import docx
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH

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
    if not os.path.exists(icon_path):
        print(f"Icon not found at {icon_path}")
        return False

    try:
        icon = Image.open(icon_path).convert("RGBA")
    except Exception as e:
        print(f"Error opening icon: {e}")
        return False

    # --- Logo ---
    width, height = 400, 100
    logo = Image.new("RGBA", (width, height), (255, 255, 255, 0))
    
    # Resize icon to fit height
    icon_resized = icon.resize((80, 80), Image.Resampling.LANCZOS)
    logo.paste(icon_resized, (10, 10), icon_resized)
    
    draw = ImageDraw.Draw(logo)
    font_large = get_font("arialbd.ttf", 34)
    font_small = get_font("arialbd.ttf", 16)
    
    draw.text((105, 15), "SPEKTR", fill=(5, 8, 16, 255), font=font_large)
    draw.text((107, 55), "RMM PLATFORM", fill=(245, 158, 11, 255), font=font_small)
    
    logo.save("logo_spektr_v2.png")
    
    # --- Watermark ---
    wm_size = 512
    wm = Image.new("RGBA", (wm_size, wm_size), (255, 255, 255, 0))
    icon_wm = icon.resize((wm_size, wm_size), Image.Resampling.LANCZOS)
    
    # Apply opacity (around 5-10%)
    alpha = icon_wm.split()[3]
    alpha = alpha.point(lambda p: p * 0.08)
    icon_wm.putalpha(alpha)
    
    wm.paste(icon_wm, (0, 0), icon_wm)
    wm.save("marca_dagua_v2.png")
    return True

def create_docx():
    doc = docx.Document()
    
    # Set margins
    sections = doc.sections
    for section in sections:
        section.top_margin = Inches(0.8)
        section.bottom_margin = Inches(0.8)
        section.left_margin = Inches(1)
        section.right_margin = Inches(1)
        
        # Header
        header = section.header
        htable = header.add_table(1, 2, Inches(6.5))
        
        # Logo in header
        cell_left = htable.cell(0, 0)
        cell_left.width = Inches(3)
        p_logo = cell_left.paragraphs[0]
        if os.path.exists("logo_spektr_v2.png"):
            r_logo = p_logo.add_run()
            r_logo.add_picture("logo_spektr_v2.png", width=Inches(2.5))
        
        # Contacts in header
        cell_right = htable.cell(0, 1)
        cell_right.width = Inches(3.5)
        p_contact = cell_right.paragraphs[0]
        p_contact.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        r_contact = p_contact.add_run("teninho1508@gmail.com\n+55 61 9 9229-1746")
        r_contact.font.name = 'Arial'
        r_contact.font.size = Pt(10)
        r_contact.font.color.rgb = RGBColor(100, 116, 139)

        # Footer
        footer = section.footer
        p_footer = footer.paragraphs[0]
        p_footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
        
        r_footer1 = p_footer.add_run("SPEKTR ")
        r_footer1.font.name = 'Arial'
        r_footer1.font.size = Pt(9)
        r_footer1.bold = True
        r_footer1.font.color.rgb = RGBColor(5, 8, 16)
        
        r_footer2 = p_footer.add_run("Inteligência para sua Infraestrutura de TI")
        r_footer2.font.name = 'Arial'
        r_footer2.font.size = Pt(9)
        r_footer2.font.color.rgb = RGBColor(245, 158, 11)

    # Body
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("Documento Formal")
    r.font.size = Pt(14)
    r.bold = True
    
    doc.add_paragraph("\n[Insira o conteúdo do documento aqui]\n")
    
    doc.save("Papel_Timbrado_Spektr_v2.docx")

if __name__ == "__main__":
    if create_images():
        create_docx()
        print("DOCX gerado com sucesso!")
    else:
        print("Falha ao gerar imagens.")
