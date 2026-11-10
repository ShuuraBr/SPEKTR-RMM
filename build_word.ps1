$word = New-Object -ComObject Word.Application
$word.Visible = $false

$doc = $word.Documents.Add()
$doc.PageSetup.PageWidth = $word.CentimetersToPoints(21)
$doc.PageSetup.PageHeight = $word.CentimetersToPoints(29.7)
$doc.PageSetup.TopMargin = $word.CentimetersToPoints(3.5)
$doc.PageSetup.BottomMargin = $word.CentimetersToPoints(3.5)
$doc.PageSetup.LeftMargin = $word.CentimetersToPoints(2.5)
$doc.PageSetup.RightMargin = $word.CentimetersToPoints(2.5)

$header = $doc.Sections.Item(1).Headers.Item(1) # wdHeaderFooterPrimary = 1
$footer = $doc.Sections.Item(1).Footers.Item(1)

# 1. Insert Background Image (fundo_timbrado.png) in Header, behind text
$bgPath = "H:\00 - HTML\SPEKTR-RMM\fundo_timbrado.png"
if (Test-Path $bgPath) {
    $shape = $header.Shapes.AddPicture($bgPath, $false, $true)
    $shape.WrapFormat.Type = 3 # wdWrapNone (Behind text)
    $shape.ZOrder(5) # msoSendBehindText
    $shape.RelativeHorizontalPosition = 1 # wdRelativeHorizontalPositionMargin
    $shape.RelativeVerticalPosition = 1 # wdRelativeVerticalPositionMargin
    $shape.Left = -1 * $word.CentimetersToPoints(2.5) # Offset left margin
    $shape.Top = -1 * $word.CentimetersToPoints(3.5)  # Offset top margin
    $shape.Width = $word.CentimetersToPoints(21)
    $shape.Height = $word.CentimetersToPoints(29.7)
}

# 2. Insert Logo (logo_final.png) in Header
$logoPath = "H:\00 - HTML\SPEKTR-RMM\logo_final.png"
if (Test-Path $logoPath) {
    $logoShape = $header.Shapes.AddPicture($logoPath, $false, $true)
    $logoShape.WrapFormat.Type = 3 # Behind text (but we'll place it at top left)
    $logoShape.RelativeHorizontalPosition = 0 # wdRelativeHorizontalPositionColumn
    $logoShape.RelativeVerticalPosition = 0 # wdRelativeVerticalPositionParagraph
    $logoShape.Left = 0
    $logoShape.Top = 0
    $logoShape.Width = $word.CentimetersToPoints(6.5) # Approx 2.5 inches
}

# 3. Add Footer
$footerRange = $footer.Range
$footerRange.Text = "____________________________________________________________________________________`n"
$footerRange.Font.Color = 0x0B9EF5 # BGR format: F59E0B -> 0B9EF5
$footerRange.Font.Size = 9

$table = $doc.Tables.Add($footer.Range, 1, 2)
$table.Columns.Item(1).Width = $word.CentimetersToPoints(8)
$table.Columns.Item(2).Width = $word.CentimetersToPoints(8)

# Left column
$cellL = $table.Cell(1, 1).Range
$cellL.Text = "Spektr - RMM Plataform`nBrasília - Distrito Federal"
$cellL.Font.Name = "Arial"
$cellL.Font.Size = 9
$cellL.Font.Color = 0x100805 # Dark
# To color RMM Plataform we need to manipulate words
$words = $cellL.Words
foreach ($w in $words) {
    if ($w.Text.Trim() -eq "RMM" -or $w.Text.Trim() -eq "Plataform") {
        $w.Font.Color = 0x0B9EF5
    }
}
$words.Item(1).Font.Bold = $true # Spektr

# Right column
$cellR = $table.Cell(1, 2).Range
$cellR.Text = "E-mail: teninho1508@gmail.com`nTelefone: (61) 9 9229-1746"
$cellR.ParagraphFormat.Alignment = 2 # wdAlignParagraphRight
$cellR.Font.Name = "Arial"
$cellR.Font.Size = 9
$cellR.Font.Color = 0x333333

# 4. Save DOCX
$docxPath = "H:\00 - HTML\SPEKTR-RMM\Spektr_Timbrado_Exato.docx"
$doc.SaveAs([ref]$docxPath, [ref]16) # wdFormatDocumentDefault = 16

# 5. Export PDF
$pdfPath = "H:\00 - HTML\SPEKTR-RMM\Spektr_Timbrado_Exato.pdf"
$doc.ExportAsFixedFormat($pdfPath, 17) # wdExportFormatPDF = 17

$doc.Close()
$word.Quit()
echo "Word Automation Complete"
