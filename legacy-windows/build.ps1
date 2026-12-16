# Compila Inter-IP.exe con el compilador de C# que ya trae Windows (no necesita instalar nada).
# Uso:  powershell -File build.ps1

$ErrorActionPreference = 'Stop'
$dir = $PSScriptRoot
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) { throw "No se encontro csc.exe en $csc" }

# Icono de la app (se genera una sola vez)
$ico = Join-Path $dir 'app.ico'
if (-not (Test-Path $ico)) {
    Add-Type -AssemblyName System.Drawing
    $bmp = New-Object System.Drawing.Bitmap 64, 64
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $rect = New-Object System.Drawing.Rectangle 0, 0, 63, 63
    $br = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.ColorTranslator]::FromHtml('#0F172A')), ([System.Drawing.ColorTranslator]::FromHtml('#2563EB')), 45
    $g.FillEllipse($br, 1, 1, 61, 61)
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), 3.5
    $pts = @((New-Object System.Drawing.Point 20, 22), (New-Object System.Drawing.Point 44, 20), (New-Object System.Drawing.Point 32, 44))
    $g.DrawPolygon($pen, $pts)
    foreach ($p in $pts) { $g.FillEllipse([System.Drawing.Brushes]::White, $p.X - 7, $p.Y - 7, 14, 14) }
    $h = $bmp.GetHicon()
    $icon = [System.Drawing.Icon]::FromHandle($h)
    $fs = [System.IO.File]::Create($ico); $icon.Save($fs); $fs.Close()
}

$out = Join-Path $dir 'Inter-IP.exe'
& $csc /nologo /target:winexe /optimize+ /platform:anycpu "/out:$out" "/win32icon:$ico" `
    "/win32manifest:$(Join-Path $dir 'app.manifest')" `
    /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
    (Join-Path $dir 'HostsFile.cs') (Join-Path $dir 'Ui.cs') (Join-Path $dir 'Dialogs.cs') (Join-Path $dir 'MainForm.cs')
if ($LASTEXITCODE -ne 0) { throw "Fallo la compilacion" }
Write-Host "Listo: $out"
