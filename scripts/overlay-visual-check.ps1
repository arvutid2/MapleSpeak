param([string]$Action = 'capture', [string]$Output = '.impeccable/review/overlay.png')
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class OverlayVisual {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left,Top,Right,Bottom; }
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string c,IntPtr n);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd,IntPtr hdc,uint flags);
}
'@
$window = [OverlayVisual]::FindWindow('MapleVoiceOverlay',[IntPtr]::Zero)
$handle = [OverlayVisual]::FindWindow('MapleVoiceOverlayHandle',[IntPtr]::Zero)
if ($window -eq [IntPtr]::Zero) { throw 'Overlay is not running' }
$rect = New-Object OverlayVisual+RECT
[OverlayVisual]::GetWindowRect($window,[ref]$rect) | Out-Null
$width = $rect.Right-$rect.Left
if ($Action -eq 'leave-voice') {
  if (($rect.Bottom-$rect.Top) -lt 60) { throw 'Expand overlay before clicking Leave' }
  [OverlayVisual]::SendMessage($handle,0x202,[IntPtr]::Zero,[IntPtr]((22 -shl 16) -bor ($width-160))) | Out-Null
  Write-Output 'Clicked native overlay Leave control.'
  exit 0
}
if ($Action -in @('expand','capture-window') -and ($rect.Bottom-$rect.Top) -lt 60) {
  [OverlayVisual]::SendMessage($handle,0x202,[IntPtr]::Zero,[IntPtr]((24 -shl 16) -bor ($width-28))) | Out-Null
}
if ($Action -eq 'collapse') {
  if (($rect.Bottom-$rect.Top) -gt 60) {
    [OverlayVisual]::SendMessage($handle,0x202,[IntPtr]::Zero,[IntPtr]((22 -shl 16) -bor ($width-65))) | Out-Null
  }
}
if ($Action -eq 'verify-close-restore') {
  [OverlayVisual]::SendMessage($window,0x8003,[IntPtr]::Zero,[IntPtr]::Zero) | Out-Null
  [OverlayVisual]::SendMessage($handle,0x202,[IntPtr]::Zero,[IntPtr]((22 -shl 16) -bor ($width-29))) | Out-Null
  if ([OverlayVisual]::IsWindowVisible($window) -or [OverlayVisual]::IsWindowVisible($handle)) { throw 'X failed to close the overlay window' }
  Start-Sleep -Milliseconds 700
  if ([OverlayVisual]::IsWindowVisible($window)) { throw 'OCR update unexpectedly reopened the closed window' }
  [OverlayVisual]::SendMessage($window,0x8002,[IntPtr]1,[IntPtr]0x202) | Out-Null
  if (-not [OverlayVisual]::IsWindowVisible($window) -or -not [OverlayVisual]::IsWindowVisible($handle)) { throw 'Tray click callback failed to restore overlay' }
  Write-Output 'X: main+input windows hidden; stayed closed during updates; tray callback: restored.'
}
if ($Action -eq 'close-only') {
  [OverlayVisual]::SendMessage($window,0x10,[IntPtr]::Zero,[IntPtr]::Zero) | Out-Null
  if ([OverlayVisual]::IsWindowVisible($window)) {throw 'Overlay did not close'}
  Write-Output 'Overlay closed; notification-area icon and process remain running.'
  exit 0
}
if ($Action -eq 'close-with-x') {
  [OverlayVisual]::SendMessage($window,0x8003,[IntPtr]::Zero,[IntPtr]::Zero) | Out-Null
  [OverlayVisual]::GetWindowRect($window,[ref]$rect) | Out-Null
  $width = $rect.Right-$rect.Left
  [OverlayVisual]::SendMessage($handle,0x202,[IntPtr]::Zero,[IntPtr]((22 -shl 16) -bor ($width-29))) | Out-Null
  if ([OverlayVisual]::IsWindowVisible($window) -or [OverlayVisual]::IsWindowVisible($handle)) { throw 'X failed to close the overlay' }
  Write-Output 'Overlay closed with X; native process remains available for website restore.'
  exit 0
}
Start-Sleep -Milliseconds 500
if (-not [OverlayVisual]::IsWindowVisible($window)) {throw 'Overlay is hidden; restore it before capture'}
[OverlayVisual]::GetWindowRect($window,[ref]$rect) | Out-Null
$width = $rect.Right-$rect.Left
$height = $rect.Bottom-$rect.Top
if ($Action -eq 'capture-window') {
  Add-Type -AssemblyName System.Drawing
  $bitmap = New-Object System.Drawing.Bitmap($width,$height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $deviceContext = $graphics.GetHdc()
  try { if (-not [OverlayVisual]::PrintWindow($window,$deviceContext,2)) { throw 'PrintWindow failed' } }
  finally { $graphics.ReleaseHdc($deviceContext); $graphics.Dispose() }
  try { $bitmap.Save((Join-Path (Get-Location) $Output),[System.Drawing.Imaging.ImageFormat]::Png) }
  finally { $bitmap.Dispose() }
  Write-Output "PrintWindow $($width)x$($height) $Output (native window rendering; not desktop composition)"
  exit 0
}
$crop = "$($width):$($height):$($rect.Left):$($rect.Top)"
& ffmpeg -hide_banner -loglevel error -y -f gdigrab -framerate 1 -draw_mouse 0 -i desktop -frames:v 1 -vf "crop=$crop" -update 1 $Output
Write-Output "$($rect.Left),$($rect.Top) $($width)x$($height) $Output"
