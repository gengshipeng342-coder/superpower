# Superpower Aeroplane Chess - One-Click Free Public Tunnel Launcher (Cloudflare Quick Tunnel)
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$cfExe = Join-Path $root 'tools\cloudflared.exe'
if (-not (Test-Path $cfExe)) {
  Write-Host ''
  Write-Host '  正在首次下载 Cloudflare 官方免费穿透工具，请稍等 10~20 秒...' -ForegroundColor Yellow
  New-Item -ItemType Directory -Force -Path (Join-Path $root 'tools') | Out-Null
  Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile $cfExe -UseBasicParsing
}

# 1. Start local game server if port 3088 is not already listening
$listening = Get-NetTCPConnection -LocalPort 3088 -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
  Write-Host '  [1/2] 正在启动超能力飞行棋服务端 (端口 3088)...' -ForegroundColor Cyan
  Start-Process -FilePath 'node' -ArgumentList 'server/index.mjs' -WorkingDirectory $root -WindowStyle Minimized
  Start-Sleep -Seconds 2
} else {
  Write-Host '  [1/2] 游戏服务端已在运行中 (端口 3088) ✓' -ForegroundColor Green
}

Write-Host '  [2/2] 正在打通 Cloudflare 免费公网专线（无需注册账号），请稍等 5~10 秒...' -ForegroundColor Cyan
Write-Host ''

# 2. Launch cloudflared and watch stderr for the generated https://*.trycloudflare.com URL
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $cfExe
$psi.Arguments = 'tunnel --url http://localhost:3088 --no-autoupdate'
$psi.UseShellExecute = $false
$psi.RedirectStandardError = $true
$psi.RedirectStandardOutput = $true
$psi.CreateNoWindow = $true

$proc = New-Object System.Diagnostics.Process
$proc.StartInfo = $psi
[void]$proc.Start()

$foundUrl = $null
while (-not $proc.HasExited) {
  $line = $proc.StandardError.ReadLine()
  if ($null -eq $line) { break }
  if (-not $foundUrl -and $line -match 'https://[a-zA-Z0-9-]+\.trycloudflare\.com') {
    $foundUrl = $Matches[0]
    try { Set-Clipboard -Value $foundUrl } catch {}
    Write-Host '  ============================================================' -ForegroundColor Green
    Write-Host '    🎉 异地公网联机专线已打通！（网址已自动复制到剪贴板）' -ForegroundColor Green
    Write-Host ''
    Write-Host "    👉 公网联机网址： $foundUrl" -ForegroundColor Yellow
    Write-Host ''
    Write-Host '    【网页玩家】：直接把上面网址发微信给外地朋友，5G/Wi-Fi点开就能玩！' -ForegroundColor White
    Write-Host '    【App 玩家】：打开手机 App -> 主页点【⚙️ 服务器设置】-> 粘贴上面网址保存！' -ForegroundColor White
    Write-Host '    【房主本机】：电脑直接打开 http://localhost:3088 建房即可！' -ForegroundColor Cyan
    Write-Host ''
    Write-Host '    ⚠️ 游玩期间请勿关闭此窗口；关闭后本次公网网址失效。' -ForegroundColor DarkYellow
    Write-Host '  ============================================================' -ForegroundColor Green
    Start-Process 'http://localhost:3088'
  }
}
