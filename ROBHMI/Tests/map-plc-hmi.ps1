param(
    [string]$Endpoint = 'ws://127.0.0.1:3019/',
    [switch]$ListTargets
)
$ErrorActionPreference = 'Stop'
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$application = Join-Path $workspace 'ROBITF_Application/ROBITF_APP/ROBITF_APP/RUNTIME'
[xml]$tmc = [IO.File]::ReadAllText((Join-Path $application 'RUNTIME.tmc'))
$types = @{}
foreach ($type in $tmc.SelectNodes('//DataType')) {
    $name = $type.SelectSingleNode('Name')
    $types[($name.GetAttribute('Namespace') + '.' + $name.InnerText).TrimStart('.')] = $type
}
function TypeKey($node) { ($node.GetAttribute('Namespace') + '.' + $node.InnerText).TrimStart('.') }
function Members($key) {
    $type = $types[$key]
    if (!$type) { throw "Unknown TMC type: $key" }
    $parent = $type.SelectSingleNode('ExtendsType')
    if ($parent) { Members (TypeKey $parent) }
    $type.SelectNodes('SubItem')
}
$targets = [ordered]@{}
function Collect($path, $key, $depth) {
    if ($depth -gt 16) { throw "Component nesting limit exceeded at $path" }
    foreach ($member in (Members $key)) {
        $name = $member.SelectSingleNode('Name').InnerText
        $typeNode = $member.SelectSingleNode('Type')
        if (!$typeNode -or $typeNode.GetAttribute('PointerTo') -or $typeNode.GetAttribute('ReferenceTo')) { continue }
        if ($name -match '^HMI_.*_[SC]$') { $targets["$path.$name"] = $name.EndsWith('_C') }
        elseif ($typeNode.InnerText -like 'FB_*' -and $types.ContainsKey((TypeKey $typeNode))) {
            Collect "$path.$name" (TypeKey $typeNode) ($depth + 1)
        }
    }
}
foreach ($symbol in $tmc.SelectNodes('//Symbol')) {
    $name = $symbol.SelectSingleNode('Name').InnerText
    $baseType = $symbol.SelectSingleNode('BaseType')
    if ($baseType -and $baseType.InnerText -like 'FB_*') {
        Collect $name (TypeKey $baseType) 0
    }
    elseif ($name -match '(^|\.)HMI_.*_[SC]$') { $targets[$name] = $name.EndsWith('_C') }
}
# Descriptor parameter paths refer to separate application globals.
foreach ($source in (Get-ChildItem -LiteralPath $application -Filter '*.TcPOU' -Recurse)) {
    $code = [regex]::Replace([IO.File]::ReadAllText($source.FullName), '(?s)\(\*.*?\*\)|//[^\r\n]*', '')
    foreach ($match in [regex]::Matches($code, "\.sHmiParameterPath\s*:=\s*'([^']+)'")) {
        $targets[$match.Groups[1].Value] = $true
    }
}
if (!$targets.Contains('GVL_HMI.Registry.HMI_REGISTRY_S')) { throw 'TMC does not expose the HMI registry' }
if ($ListTargets) { $targets.Keys | Sort-Object; return }
$ws = [Net.WebSockets.ClientWebSocket]::new()
$script:requestId = 0
function Request($commands) {
    $script:requestId++
    $ct = [Threading.CancellationTokenSource]::new(20000)
    try {
        $json = @{requestType='ReadWrite'; id=$script:requestId; commands=@($commands)} | ConvertTo-Json -Depth 40 -Compress
        $bytes = [Text.Encoding]::UTF8.GetBytes($json)
        $null = $ws.SendAsync([ArraySegment[byte]]::new($bytes),[Net.WebSockets.WebSocketMessageType]::Text,$true,$ct.Token).GetAwaiter().GetResult()
        do {
            $stream = [IO.MemoryStream]::new()
            do {
                $buffer = [byte[]]::new(65536)
                $part = $ws.ReceiveAsync([ArraySegment[byte]]::new($buffer),$ct.Token).GetAwaiter().GetResult()
                $stream.Write($buffer,0,$part.Count)
            } until ($part.EndOfMessage)
            $reply = [Text.Encoding]::UTF8.GetString($stream.ToArray()) | ConvertFrom-Json -Depth 100
            $stream.Dispose()
        } until ($reply.id -eq $script:requestId)
        if ($reply.error -or @($reply.commands | Where-Object error).Count) { throw ($reply | ConvertTo-Json -Depth 10 -Compress) }
        $reply.commands
    } finally { $ct.Dispose() }
}
try {
    $ct = [Threading.CancellationTokenSource]::new(10000)
    $null = $ws.ConnectAsync([uri]$Endpoint,$ct.Token).GetAwaiter().GetResult()
    # Validate every concrete symbol against the online ADS metadata before mapping.
    foreach ($path in $targets.Keys) {
        $null = Request @{symbol='ADS.GetSchema';writeValue=('PLC1::' + $path.Replace('.', '::'))}
    }
    $existing = (Request @{symbol='ListSymbols'}).readValue
    foreach ($path in $targets.Keys) {
        $name = 'ADS.PLC1.' + $path
        if ($existing.PSObject.Properties[$name]) {
            if ($existing.$name.MAPPING -ne ('PLC1::' + $path.Replace('.', '::'))) { throw "Unexpected mapping for $name" }
            $access = if ($targets[$path]) { 3 } else { 1 }
            if ($existing.$name.ACCESS -ne $access) { throw "Unexpected access for $name; expected $access" }
            continue
        }
        $null = Request @{symbol='AddSymbol';writeValue=@{NAME=$name;DOMAIN='ADS';MAPPING=('PLC1::' + $path.Replace('.', '::'));AUTOMAP=$true;ACCESS=$(if ($targets[$path]) {3} else {1})}}
        Write-Output "Mapped $name"
    }
    foreach ($path in $targets.Keys) {
        if (!$targets[$path]) {
            $null = Request @{symbol=('ADS.PLC1.' + $path)}
        }
    }
    Write-Output "Validated $($targets.Count) online mappings and read all status structures."
    $registry = (Request @{symbol='ADS.PLC1.GVL_HMI.Registry.HMI_REGISTRY_S'}).readValue
    if (!$registry.stHeader.bReady -or $registry.stHeader.bError) { throw 'PLC HMI registry is not ready' }
    foreach ($component in @($registry.aComponents | Select-Object -First $registry.stHeader.nComponentCount)) {
        $status = (Request @{symbol=('ADS.PLC1.' + $component.sPlcPath + '.HMI_COMPONENT_S')}).readValue
        $id = $status.stStatus.stIdentity.nComponentId
        if ($id -ne $component.nComponentId) { throw "Unexpected component identity for $($component.sPlcPath): $id" }
        Write-Output "Verified $($component.sPlcPath) identity $id"
    }
} finally { $ws.Dispose() }
