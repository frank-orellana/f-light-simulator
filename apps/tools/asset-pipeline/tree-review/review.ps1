param([switch]$SheetsOnly, [string]$Blender = 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$dir = [IO.Path]::GetFullPath((Join-Path (Get-Location) '../data/trees/review'))
$font = [Drawing.Font]::new('Segoe UI', 17)
$heading = [Drawing.Font]::new('Segoe UI', 21, [Drawing.FontStyle]::Bold)
$ink = [Drawing.Brushes]::White
foreach ($species in 'Oak','Eastern white pine') {
    $prefix = if ($species -eq 'Oak') { 'O' } else { 'P' }
    $sheet = [Drawing.Bitmap]::new(1840, 2060)
    $g = [Drawing.Graphics]::FromImage($sheet)
    $g.Clear([Drawing.Color]::FromArgb(24,38,42))
    $g.TextRenderingHint = 'AntiAliasGridFit'
    $g.DrawString("$species    /    Ground", $heading, $ink, 15, 16)
    $g.DrawString('Aerial    /    40 degrees', $heading, $ink, 625, 16)
    $g.DrawString('Overhead', $heading, $ink, 1235, 16)
    foreach ($row in 0..2) {
        $id = $prefix + ($row+1)
        if (!$SheetsOnly) {
            & $Blender -b -t 8 --python-exit-code 1 -P "$PSScriptRoot/generate.py" -- $id
            if ($LASTEXITCODE) { throw "Render failed for $id" }
        }
        $stats = Get-Content "$dir/$id.json" -Raw | ConvertFrom-Json
        $y = 72+660*$row
        foreach ($col in 0..2) {
            $img = [Drawing.Image]::FromFile("$dir/$id-$col.png")
            $g.DrawImage($img, [Drawing.Rectangle]::new((10+610*$col), $y, 600, 600))
            $img.Dispose()
        }
        $label = '{0}     /     {1} m     /     {2:N0} triangles     /     {3:N0} fixed cards     /     {4} materials     /     seed {5}' -f $id,$stats.height,$stats.triangles,$stats.cards,$stats.materials,$stats.seed
        $g.DrawString($label, $font, $ink, 15, ($y+611))
    }
    $sheet.Save("$dir/$prefix-review.png", [Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose()
    $sheet.Dispose()
}
$font.Dispose()
$heading.Dispose()
