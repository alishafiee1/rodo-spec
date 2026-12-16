# rodo-setup.ps1
# Checks this Windows PC for what RODO needs (Node.js 20+, Git, the rodo command),
# installs what is missing with winget, and writes a plain-text report.
# It never downloads or runs new code of its own: it only installs the tools above.

$InstallerVersion = '1.0.0'
$ReportPath = Join-Path $env:USERPROFILE 'rodo-setup-report.txt'
$NeedRestart = $false
$Lines = New-Object System.Collections.Generic.List[string]

function Add-Line([string]$Status, [string]$Text) {
  $line = "[$Status] $Text"
  $Lines.Add($line)
  Write-Host $line
}

function Test-Command([string]$Name) {
  return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Install-WithWinget([string]$Id, [string]$Label) {
  if (-not (Test-Command 'winget')) {
    Add-Line 'FAIL' "${Label}: winget (Windows installer tool) is missing; install $Label by hand from its website."
    return $false
  }
  Add-Line 'FIX' "${Label}: installing with winget, please wait..."
  & winget install --id $Id --exact --silent --accept-package-agreements --accept-source-agreements | Out-Null
  if ($LASTEXITCODE -eq 0) {
    $script:NeedRestart = $true
    Add-Line 'FIX' "${Label}: installed. Close this window and run the setup again."
    return $true
  }
  Add-Line 'FAIL' "${Label}: winget could not install it (code $LASTEXITCODE)."
  return $false
}

Add-Line 'INFO' "Installer version $InstallerVersion. Started $(Get-Date -Format 'yyyy-MM-dd HH:mm')."

# 1. Windows
$os = [System.Environment]::OSVersion.Version
if ($os.Major -ge 10) { Add-Line 'OK' "Windows $($os.Major).$($os.Minor) is supported." }
else { Add-Line 'FAIL' "Windows is too old for RODO (found $($os.Major).$($os.Minor), need 10 or newer)." }

# 2. Node.js 20 or newer
if (Test-Command 'node') {
  $nodeMajor = [int]((& node -p 'process.versions.node') -split '\.')[0]
  if ($nodeMajor -ge 20) { Add-Line 'OK' "Node.js $nodeMajor found." }
  else {
    Add-Line 'WARN' "Node.js $nodeMajor is too old (need 20 or newer)."
    Install-WithWinget 'OpenJS.NodeJS.LTS' 'Node.js' | Out-Null
  }
} else {
  Add-Line 'MISSING' 'Node.js is not installed.'
  Install-WithWinget 'OpenJS.NodeJS.LTS' 'Node.js' | Out-Null
}

# 3. Git
if (Test-Command 'git') { Add-Line 'OK' ((& git --version) -join ' ') }
else {
  Add-Line 'MISSING' 'Git is not installed.'
  Install-WithWinget 'Git.Git' 'Git' | Out-Null
}

# 4. The rodo command (the rodo-spec package)
if (Test-Command 'rodo') {
  Add-Line 'OK' "rodo command found, kit $((& rodo version --json | ConvertFrom-Json).kit)"
} elseif (Test-Command 'npm') {
  Add-Line 'FIX' 'Installing the rodo-spec package (npm install -g rodo-spec)...'
  & npm install -g rodo-spec@latest
  if ($LASTEXITCODE -eq 0) { Add-Line 'FIX' 'rodo-spec installed.' }
  else { Add-Line 'FAIL' "npm could not install rodo-spec (code $LASTEXITCODE). Check the internet connection." }
} else {
  Add-Line 'MISSING' 'npm is not available yet; the rodo package needs Node.js first.'
}

# 5. Internet reach to the package registry
if (Test-Command 'npm') {
  $latest = (& npm view rodo-spec version 2>$null)
  if ($latest) { Add-Line 'OK' "Latest rodo-spec on npm: $latest" }
  else { Add-Line 'WARN' 'Could not reach the npm registry; check the internet or a proxy.' }
}

if ($NeedRestart) {
  Add-Line 'NOTE' 'Some tools were just installed. Windows only sees them in a NEW window: close this one and run the setup again.'
}

$Lines.Add('')
$Lines | Set-Content -Path $ReportPath -Encoding utf8
Write-Host ''
Write-Host "Report saved to: $ReportPath"
Write-Host 'Send that file to the person who gave you this installer if something says FAIL or MISSING.'


