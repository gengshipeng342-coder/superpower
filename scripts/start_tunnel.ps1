# Superpower Aeroplane Chess - Bulletproof One-Click Free Public Tunnel Launcher
# Primary: Built-in Windows OpenSSH -> localhost.run (instant HTTPS + WebSocket, zero signup, immune to CF 429!)
# Fallback: Cloudflare Quick Tunnel (cloudflared.exe)
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# 1. Start local game server if port 3088 is not already listening
$listening = Get-NetTCPConnection -LocalPort 3088 -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
  Write-Host '  [1/2] 正在启动超能力飞行棋服务端 (端口 3088)...' -ForegroundColor Cyan
  Start-Process -FilePath 'node' -ArgumentList 'server/index.mjs' -WorkingDirectory $root -WindowStyle Minimized
  Start-Sleep -Seconds 2
} else {
  Write-Host '  [1/2] 游戏服务端已在运行中 (端口 3088) ✓' -ForegroundColor Green
}

function Show-ReadyBanner([string]$url) {
  try { Set-Clipboard -Value $url } catch {}
  Write-Host ''
  Write-Host '  ============================================================' -ForegroundColor Green
  Write-Host '    🎉 异地公网联机专线已打通！（网址已自动复制到剪贴板）' -ForegroundColor Green
  Write-Host ''
  Write-Host "    👉 公网联机网址： $url" -ForegroundColor Yellow
  Write-Host ''
  Write-Host '    【网页玩家】：直接把上面网址发微信给外地朋友，5G/Wi-Fi点开就能玩！' -ForegroundColor White
  Write-Host '    【App 玩家】：打开手机 App -> 主页点【⚙️ 服务器设置】-> 粘贴上面网址保存！' -ForegroundColor White
  Write-Host '    【房主本机】：电脑直接打开 http://localhost:3088 建房即可！' -ForegroundColor Cyan
  Write-Host ''
  Write-Host '    ⚠️ 游玩期间请勿关闭此窗口；关闭后本次公网网址失效。' -ForegroundColor DarkYellow
  Write-Host '  ============================================================' -ForegroundColor Green
  Start-Process 'http://localhost:3088'
}

# 2. Primary route: localhost.run via built-in ssh.exe (fast, supports WebSocket, zero signup!)
$sshExe = (Get-Command ssh -ErrorAction SilentlyContinue).Source
if ($sshExe) {
  Write-Host '  [2/2] 正在打通免费公网穿透专线 (线路1: localhost.run)，请稍等 3~8 秒...' -ForegroundColor Cyan
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $sshExe
  $psi.Arguments = '-T -o StrictHostKeyChecking=no -o ServerAliveInterval=25 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes -R 80:localhost:3088 nokey@localhost.run'
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true

  $proc = New-Object System.Diagnostics.Process
  $proc.StartInfo = $psi
  [void]$proc.Start()

  $foundUrl = $null
  while (-not $proc.HasExited) {
    $line = $proc.StandardOutput.ReadLine()
    if ($null -eq $line) { break }
    if (-not $foundUrl -and $line -match 'https://[a-zA-Z0-9.-]+\.lhr\.life') {
      $foundUrl = $Matches[0]
      Show-ReadyBanner $foundUrl
    } elseif (-not $foundUrl -and $line -match '([a-zA-Z0-9.-]+\.lhr\.life)') {
      $foundUrl = 'https://' + $Matches[1]
      Show-ReadyBanner $foundUrl
    }
  }
  if ($foundUrl) { exit 0 }
  Write-Host '  线路1未连通，自动切换备用线路2 (Cloudflare Tunnel)...' -ForegroundColor Yellow
}

# 3. Fallback route: Cloudflare Quick Tunnel
$cfExe = Join-Path $root 'tools\cloudflared.exe'
if (-not (Test-Path $cfExe)) {
  Write-Host '  正在下载 Cloudflare 官方免费穿透工具...' -ForegroundColor Yellow
  New-Item -ItemType Directory -Force -Path (Join-Path $root 'tools') | Out-Null
  Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile $cfExe -UseBasicParsing
}
Write-Host '  [2/2] 正在打通免费公网穿透专线 (线路2: Cloudflare)...' -ForegroundColor Cyan
$psi2 = New-Object System.Diagnostics.ProcessStartInfo
$psi2.FileName = $cfExe
$psi2.Arguments = 'tunnel --url http://localhost:3088 --no-autoupdate'
$psi2.UseShellExecute = $false
$psi2.RedirectStandardError = $true
$psi2.RedirectStandardOutput = $true
$psi2.CreateNoWindow = $true

$proc2 = New-Object System.Diagnostics.Process
$proc2.StartInfo = $psi2
[void]$proc2.Start()

$foundUrl2 = $null
while (-not $proc2.HasExited) {
  $line = $proc2.StandardError.ReadLine()
  if ($null -eq $line) { break }
  if (-not $foundUrl2 -and $line -match 'https://[a-zA-Z0-9-]+\.trycloudflare\.com') {
    $foundUrl2 = $Matches[0]
    Show-ReadyBanner $foundUrl2
  }
}
