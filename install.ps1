# Copies ChiRenElementStatus into the game's Mods Menu folder and adds its one
# entry to the menu's list. Existing entries and switches stay as they are.
#
#   .\install.ps1
#   .\install.ps1 -GameRoot 'D:\Games\PBZ'
param(
    [string]$GameRoot = 'E:\SteamLibrary\steamapps\common\PBZ'
)

$ErrorActionPreference = 'Stop'

$root = $GameRoot.TrimEnd('\') + '\'
$running = Get-Process -Name PBZ -ErrorAction SilentlyContinue | Where-Object {
    -not $_.Path -or $_.Path.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)
}
if ($running) {
    throw "PBZ is running (pid $($running.Id -join ', ')): close the game and run this again"
}

$source = Join-Path $PSScriptRoot 'mod\ChiRenElementStatus'
$mods = Join-Path $GameRoot 'ProjectPBZ\Content\JavaScript\PBZModsMenu\Mods'
$target = Join-Path $mods 'ChiRenElementStatus'
$discovered = Join-Path (Split-Path $mods) 'discovered.txt'

if (-not (Test-Path -LiteralPath (Join-Path $source 'main.js'))) {
    throw "no ChiRenElementStatus mod in this checkout: $source"
}
if (-not (Test-Path -LiteralPath $mods)) {
    throw "no Mods Menu folder in $GameRoot; install Mods Menu first"
}

New-Item -ItemType Directory -Force -Path $target | Out-Null
Copy-Item -Path (Join-Path $source '*') -Destination $target -Recurse -Force
"copied $(@(Get-ChildItem -LiteralPath $source -Recurse -File).Count) files to $target"

# discovered.txt may not exist yet: the menu's own loader writes it on the next start.
if (Test-Path -LiteralPath $discovered) {
    $id = 'ChiRenElementStatus'
    $menu = [IO.File]::ReadAllText($discovered) | ConvertFrom-Json
    $entries = @($menu.mods)
    $found = $false
    foreach ($m in $entries) {
        if ([string]::Equals($m.id, $id, 'OrdinalIgnoreCase')) {
            $m.entry = 'PBZModsMenu/Mods/' + $id + '/main'
            $m.enabled = $true
            $found = $true
        }
    }
    if (-not $found) {
        $entries += [pscustomobject]@{ id = $id; entry = 'PBZModsMenu/Mods/' + $id + '/main'; enabled = $true }
    }
    $menu.mods = $entries
    [IO.File]::WriteAllText($discovered, (ConvertTo-Json -InputObject $menu -Depth 5 -Compress) + "`n", [Text.UTF8Encoding]::new($false))
    "discovered.txt: $($entries.Count) entries"
}
else {
    "discovered.txt not found yet; the menu writes it on the next start"
}
