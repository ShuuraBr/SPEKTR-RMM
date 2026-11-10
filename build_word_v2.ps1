$word = New-Object -ComObject Word.Application
$word.Visible = $false

$doc = $word.Documents.Add()
$doc.PageSetup.PageWidth = $word.CentimetersToPoints(21)
$doc.PageSetup.PageHeight = $word.CentimetersToPoints(29.7)
$doc.PageSetup.TopMargin = $word.CentimetersToPoints(3.5)
$doc.PageSetup.BottomMargin = $word.CentimetersToPoints(3.5)
$doc.PageSetup.LeftMargin = $word.CentimetersToPoints(2.5)
$doc.PageSetup.RightMargin = $word.CentimetersToPoints(2.5)

$header = $doc.Sections.Item(1).Headers.Item(1)
$footer = $doc.Sections.Item(1).Footers.Item(1)

$bgPath = "H:\00 - HTML\SPEKTR-RMM\fundo_timbrado.png"
if (Test-Path $bgPath) {
    $shape = $header.Shapes.AddPicture($bgPath, $false, $true)
    $shape.WrapFormat.Type = 3 
    $shape.ZOrder(5) 
    $shape.RelativeHorizontalPosition = 1 
    $shape.RelativeVerticalPosition = 1 
    $shape.Left = -1 * $word.CentimetersToPoints(2.5) 
    $shape.Top = -1 * $word.CentimetersToPoints(3.5)  
    try {
        $shape.LockAspectRatio = $false
        $shape.Width = $word.CentimetersToPoints(21)
        $shape.Height = $word.CentimetersToPoints(29.7)
    } catch {}
}

$logoPath = "H:\00 - HTML\SPEKTR-RMM\logo_final.png"
if (Test-Path $logoPath) {
    $logoShape = $header.Shapes.AddPicture($logoPath, $false, $true)
    $logoShape.WrapFormat.Type = 3
    $logoShape.RelativeHorizontalPosition = 0
    $logoShape.RelativeVerticalPosition = 0
    $logoShape.Left = 0
    $logoShape.Top = 0
    try {
        $logoShape.LockAspectRatio = $true
        $logoShape.Width = $word.CentimetersToPoints(6.5)
    } catch {}
}

$footerRange = $footer.Range
$footerRange.Text = "____________________________________________________________________________________`n"
$footerRange.Font.Color = 0x0B9EF5
$footerRange.Font.Size = 9

$table = $doc.Tables.Add($footer.Range, 1, 2)
$table.Columns.Item(1).Width = $word.CentimetersToPoints(8)
$table.Columns.Item(2).Width = $word.CentimetersToPoints(8)

$cellL = $table.Cell(1, 1).Range
$cellL.Text = "Spektr - RMM Plataform`nBrasília - Distrito Federal"
$cellL.Font.Name = "Arial"
$cellL.Font.Size = 9
$cellL.Font.Color = 0x100805
$words = $cellL.Words
foreach ($w in $words) {
    if ($w.Text.Trim() -eq "RMM" -or $w.Text.Trim() -eq "Plataform") {
        $w.Font.Color = 0x0B9EF5
    }
}
$words.Item(1).Font.Bold = $true

$cellR = $table.Cell(1, 2).Range
$cellR.Text = "E-mail: teninho1508@gmail.com`nTelefone: (61) 9 9229-1746"
$cellR.ParagraphFormat.Alignment = 2
$cellR.Font.Name = "Arial"
$cellR.Font.Size = 9
$cellR.Font.Color = 0x333333

$docxPath = "H:\00 - HTML\SPEKTR-RMM\Spektr_Timbrado_Oficial.docx"
$doc.SaveAs([ref]$docxPath, [ref]16)

$pdfPath = "H:\00 - HTML\SPEKTR-RMM\Spektr_Timbrado_Oficial.pdf"
$doc.ExportAsFixedFormat($pdfPath, 17)

$doc.Close()
$word.Quit()
echo "Word Automation Complete"
