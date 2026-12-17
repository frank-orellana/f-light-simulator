# Compare the exported variants in the same WebGL pass, using the original Cycles views for reference.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = [IO.Path]::GetFullPath((Join-Path (Get-Location) '../data/trees/review'))
$font = [Drawing.Font]::new('Segoe UI', 15)
$bold = [Drawing.Font]::new('Segoe UI', 19, [Drawing.FontStyle]::Bold)
function Add-TreeView($file, $x, $y, $w, $h) {
    $image = [Drawing.Image]::FromFile($file)
    $g.DrawImage($image, [Drawing.Rectangle]::new($x,$y,$w,$h))
    $image.Dispose()
}
foreach ($id in 'O2','P1','O1','P3') {
    $dir = "$root/$id"
    $stats = Get-Content "$dir/results.json" -Raw | ConvertFrom-Json
    $master = Get-Content "$root/$id.json" -Raw | ConvertFrom-Json
    $sheet = [Drawing.Bitmap]::new(1472, 2830)
    $g = [Drawing.Graphics]::FromImage($sheet)
    $g.Clear([Drawing.Color]::FromArgb(188,193,198))
    $g.TextRenderingHint = 'AntiAliasGridFit'
    $ink = [Drawing.Brushes]::White
    $g.FillRectangle([Drawing.Brushes]::DarkSlateGray,0,0,1472,80)
    $g.FillRectangle([Drawing.Brushes]::DarkSlateGray,0,0,320,2830)
    $g.DrawString("$id   /   $($master.height) m",$bold,$ink,20,22)
    $g.DrawString('Ground',$bold,$ink,440,22)
    $g.DrawString('Aerial   /   40 degrees',$bold,$ink,750,22)
    $g.DrawString('Overhead',$bold,$ink,1200,22)
    $g.DrawString('Master   /   Cycles',$bold,$ink,20,190)
    $g.DrawString(('{0:N0} triangles' -f $master.triangles),$font,$ink,20,240)
    $g.DrawString('Framed to fit each view',$font,$ink,20,285)
    foreach ($i in 0..2) { Add-TreeView "$root/$id-$i.png" (320+384*$i) 80 384 384 }
    $y = 464
    foreach ($row in $stats.rows) {
        $name = $row.shape + $row.level
        Add-TreeView "$dir/$name.png" 320 $y 1152 384
        $g.DrawLine([Drawing.Pens]::White,0,$y,1472,$y)
        $g.DrawString("LOD$($row.level)   /   $($row.shape)",$bold,$ink,20,($y+78))
        $g.DrawString(('{0:N0} triangles' -f $row.triangles),$font,$ink,20,($y+130))
        $g.DrawString("$($row.layers) layers at 40 deg",$font,$ink,20,($y+168))
        $g.DrawString(('{0:N3} ms per 64 trees' -f $row.ms[2]),$font,$ink,20,($y+206))
        $g.DrawString('WebGL   /   RTX 2060',$font,$ink,20,($y+244))
        $y += 384
    }
    $g.FillRectangle([Drawing.Brushes]::DarkSlateGray,0,$y,1472,64)
    $g.DrawString('WebGL rows use a common scale. Times include two instanced draws and amortized readback. Layers count coverage before alpha testing.',$font,$ink,18,($y+16))
    $sheet.Save("$dir/comparison.png",[Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose()
    $sheet.Dispose()
}
$font.Dispose()
$bold.Dispose()
