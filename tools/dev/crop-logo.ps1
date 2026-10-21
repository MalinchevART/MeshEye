Add-Type -AssemblyName System.Drawing
$srcPath = 'C:\Users\niki5\.zcode\workspace\default\OkotoNaMesha\mesheye-logo-sheet.png'
$src = [System.Drawing.Bitmap]::FromFile($srcPath)
Write-Host ("source: " + $src.Width + "x" + $src.Height)

$rect = New-Object System.Drawing.Rectangle(455, 60, 620, 460)
$crop = $src.Clone($rect, $src.PixelFormat)
$crop.Save('C:\Users\niki5\.zcode\workspace\default\OkotoNaMesha\server\public\logo.png', [System.Drawing.Imaging.ImageFormat]::Png)
$crop.Dispose()

$rect2 = New-Object System.Drawing.Rectangle(250, 725, 195, 200)
$icon = $src.Clone($rect2, $src.PixelFormat)
$icon.Save('C:\Users\niki5\.zcode\workspace\default\OkotoNaMesha\server\public\icon.png', [System.Drawing.Imaging.ImageFormat]::Png)
$icon.Dispose()

$src.Dispose()
Write-Host 'CROP_OK'
