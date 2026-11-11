# scripts/bump-version.ps1
# Automates semantic version bumping for Spektr RMM across:
# 1. agent/main.go (const AgentVersion)
# 2. backend/src/lib/context.ts (export const CODE_AGENT_VERSION)
# 3. frontend/components/Sidebar.tsx (default appVersion)
# 4. desktop/package.json
# 5. Compiles agent/main.go into backend/agent-binary/spektr-agent.exe

param(
    [string]$TargetVersion = ""
)

$ErrorActionPreference = "Stop"

$goFile = "agent/main.go"
$contextFile = "backend/src/lib/context.ts"
$sidebarFile = "frontend/components/Sidebar.tsx"
$pkgFile = "desktop/package.json"

# Read current version from agent/main.go
$content = Get-Content $goFile -Raw
if ($content -match 'const AgentVersion = "([^"]+)"') {
    $currentVer = $matches[1]
} else {
    Write-Error "Could not find AgentVersion in $goFile"
}

if (-not $TargetVersion) {
    # Auto increment patch version: 2.50.45 -> 2.50.46
    $parts = $currentVer.Split('.')
    if ($parts.Length -eq 3) {
        $patch = [int]$parts[2] + 1
        $TargetVersion = "$($parts[0]).$($parts[1]).$patch"
    } else {
        Write-Error "Invalid version format: $currentVer"
    }
}

Write-Host "Bumping version from $currentVer to $TargetVersion..." -ForegroundColor Cyan

# 1. Update agent/main.go
$content = $content -replace 'const AgentVersion = "[^"]+"', "const AgentVersion = `"$TargetVersion`""
Set-Content -Path $goFile -Value $content -NoNewline

# 2. Update backend/src/lib/context.ts
if (Test-Path $contextFile) {
    $ctx = Get-Content $contextFile -Raw
    $ctx = $ctx -replace "export const CODE_AGENT_VERSION = '[^']+';", "export const CODE_AGENT_VERSION = '$TargetVersion';"
    Set-Content -Path $contextFile -Value $ctx -NoNewline
}

# 3. Update frontend/components/Sidebar.tsx
if (Test-Path $sidebarFile) {
    $sb = Get-Content $sidebarFile -Raw
    $sb = $sb -replace "useState\('v[0-9.]+'\)", "useState('v$TargetVersion')"
    Set-Content -Path $sidebarFile -Value $sb -NoNewline
}

# 4. Update desktop/package.json
if (Test-Path $pkgFile) {
    $pkg = Get-Content $pkgFile -Raw
    $pkg = $pkg -replace '"version": "[^"]+"', "`"version`": `"$TargetVersion`""
    Set-Content -Path $pkgFile -Value $pkg -NoNewline
}

# 5. Compile Go agent binary
Write-Host "Compiling agent binary for v$TargetVersion..." -ForegroundColor Yellow
Push-Location agent
go build -ldflags="-s -w" -o ../backend/agent-binary/spektr-agent.exe .
Copy-Item ../backend/agent-binary/spektr-agent.exe -Destination spektr-agent.exe
Pop-Location

Write-Host "SUCCESS: Spektr RMM bumped to v$TargetVersion and binary compiled!" -ForegroundColor Green
