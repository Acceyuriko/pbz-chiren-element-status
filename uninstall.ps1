# Removes the ChiRenElementStatus Mods Menu mod: its folder, its settings file,
# and its one entry in the menu's list. Other entries stay as they are.
#
#   .\uninstall.ps1
#   .\uninstall.ps1 -GameRoot 'D:\Games\PBZ'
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

$menu = Join-Path $GameRoot 'ProjectPBZ\Content\JavaScript\PBZModsMenu'
$discovered = Join-Path $menu 'discovered.txt'
$folder = Join-Path $menu 'Mods\ChiRenElementStatus'
$settings = Join-Path $GameRoot 'ProjectPBZ\Content\Paks\~mods\ChiRenElementStatus.txt'
$id = 'ChiRenElementStatus'

if (Test-Path -LiteralPath $discovered) {
    $data = [IO.File]::ReadAllText($discovered) | ConvertFrom-Json
    $before = @($data.mods).Count
    $data.mods = @(@($data.mods) | Where-Object { -not [string]::Equals($_.id, $id, 'OrdinalIgnoreCase') })
    [IO.File]::WriteAllText($discovered, (ConvertTo-Json -InputObject $data -Depth 5 -Compress) + "`n", [Text.UTF8Encoding]::new($false))
    "discovered.txt: $before -> $(@($data.mods).Count) entries"
}

if (Test-Path -LiteralPath $folder) {
    Remove-Item -LiteralPath $folder -Recurse -Force
    "removed $folder"
}
if (Test-Path -LiteralPath $settings) {
    Remove-Item -LiteralPath $settings -Force
    "removed $settings"
}
