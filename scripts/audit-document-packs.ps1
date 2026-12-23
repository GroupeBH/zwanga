<#
Read-only arithmetic audit of the supplied three-sheet document-pack workbook.
Does not execute Excel formulas, contact a server, or write a workbook/database.
The recomputation implements this workbook's model, not a generic Excel engine.
#>
param([Parameter(Mandatory = $true)][string]$Workbook)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$workbookPath = (Resolve-Path -LiteralPath $Workbook).Path
$workbookZip = [System.IO.Compression.ZipFile]::OpenRead($workbookPath)
try {
  $sheets = @{}
  foreach ($index in 1..3) {
    $entry = $workbookZip.GetEntry("xl/worksheets/sheet$index.xml")
    if (!$entry -or $entry.Length -gt 1000000) { throw 'Unexpected worksheet structure or size.' }
    $reader = [System.IO.StreamReader]::new($entry.Open())
    try {
      $xml = [System.Xml.XmlDocument]::new(); $xml.XmlResolver = $null
      $xml.LoadXml($reader.ReadToEnd()); $grid = @{}
      foreach ($cell in $xml.worksheet.sheetData.row.c) { $grid[[string]$cell.r] = $cell }
      $sheets[$index] = $grid
    } finally { $reader.Dispose() }
  }
  function Value([int]$sheet, [string]$cell) {
    $entry = $sheets[$sheet][$cell]
    if (!$entry -or [string]::IsNullOrWhiteSpace([string]$entry.v)) { return [decimal]0 }
    return [decimal]::Parse([string]$entry.v, [Globalization.CultureInfo]::InvariantCulture)
  }
  $checks = [System.Collections.Generic.List[object]]::new()
  function Check([int]$sheet, [string]$cell, [decimal]$expected) {
    $actual = Value $sheet $cell
    $checks.Add([pscustomobject]@{ sheet=$sheet; cell=$cell; ok=([math]::Abs($actual-$expected) -lt 0.00000001); expected=$expected; actual=$actual })
  }
  $h = @{}; foreach ($row in 2..13) { $h[$row] = Value 3 "B$row" }
  if ($h[2] -le 0 -or $h[7] -ne 12 -or $h[10] -ge 1) { throw 'This audit expects a positive FX rate and a 12-month model.' }
  $results = @()
  $totals = @{ 22=[decimal]0; 23=[decimal]0; 24=[decimal]0; 25=[decimal]0; 26=[decimal]0; 28=[decimal]0 }
  foreach ($column in 'B','C','D','E') {
    $premium = @{ B=100; C=140; D=150; E=275 }[$column]
    Check 2 ($column+'2') ($premium*(1+$h[3])); Check 2 ($column+'5') (14000/$h[2])
    if ($column -eq 'B') { Check 2 B9 (80000/$h[2]); Check 2 B10 (15000/$h[2]) }
    $capital = [decimal]0; $annual = [decimal]0
    foreach ($row in 2..12) {
      $part = Value 2 "$column$row"; $capital += $part
      if ($row -in @(2,4,5,6,8,9,10,11)) { $annual += $part }
    }
    Check 2 ($column+'13') $capital; Check 2 ($column+'14') $annual
    $fee = $capital*$h[4]; $credit = $capital*$h[5]; $gross = $fee+$credit; $vat = $gross*$h[6]
    $total = $capital+$gross+$vat; $monthly = $total/$h[7]; $loss = $total*$h[8]
    $funding = $capital*$h[9]*($h[7]/12)*($h[7]+1)/(2*$h[7])
    $collection = ($total-$loss)*$h[10]; $referral = $capital*$h[12]
    $net = $gross-$loss-$funding-$collection-$h[11]-$referral-$h[13]
    $threshold = ($gross-$funding-$h[11]-$referral-$h[13]-$total*$h[10])/($total*(1-$h[10]))
    $count = Value 1 ($column+'22')
    $values = @{2=$capital;3=$fee;4=$credit;5=$gross;6=$vat;7=$total;8=$monthly;9=($monthly/30);
      10=$loss;11=$funding;12=$collection;13=$h[11];14=$referral;15=$h[13];16=$net;17=($net/$capital);
      18=($net/$total);19=$threshold;23=($count*$capital);24=($count*$total);25=($count*$gross);
      26=($count*$net);27=($net/$capital);28=($count*$monthly*(1-$h[8]))}
    foreach ($row in $values.Keys) { Check 1 "$column$row" $values[$row] }
    $totals[22] += $count; foreach ($row in 23,24,25,26,28) { $totals[$row] += $values[$row] }
    $roundedTotal = [math]::Round($total,2,[MidpointRounding]::AwayFromZero)
    $roundedMonthly = [math]::Round($monthly,2,[MidpointRounding]::AwayFromZero)
    $results += [pscustomobject]@{
      column=$column; capital=$capital; annualRenewalCost=$annual; total=$total; monthly=$monthly;
      net=$net; breakEvenDefaultRate=$threshold;
      netWith15PercentDefault=($gross-$total*0.15-$funding-$total*0.85*$h[10]-$h[11]-$referral-$h[13]);
      roundedTotal=$roundedTotal; monthlyFirst11=$roundedMonthly; lastInstallment=($roundedTotal-11*$roundedMonthly);
      naiveRoundingDifference=(12*$roundedMonthly-$roundedTotal)
    }
  }
  foreach ($row in $totals.Keys) { Check 1 "F$row" $totals[$row] }
  Check 1 F27 ($totals[26]/$totals[23])
  $formulaCells = @($sheets.Keys | ForEach-Object {
    $sheet = $_
    $sheets[$sheet].Values | Where-Object { $_.f } | ForEach-Object { "$sheet`:$($_.r)" }
  })
  $unverified = @($formulaCells | Where-Object { $_ -notin @($checks | ForEach-Object { "$($_.sheet):$($_.cell)" }) })
  $errors = @($checks | Where-Object { !$_.ok })
  [pscustomobject]@{
    sha256=(Get-FileHash -LiteralPath $workbookPath -Algorithm SHA256).Hash;
    formulaCellCount=$formulaCells.Count; checked=$checks.Count; errors=$errors; unverified=$unverified; packs=$results;
    portfolio=[pscustomobject]@{ cases=$totals[22]; capital=$totals[23]; billed=$totals[24]; gross=$totals[25]; net=$totals[26]; monthlyCollections=$totals[28] };
    returnOnCapital=($totals[26]/$totals[23])
  } | ConvertTo-Json -Depth 6
  if ($errors.Count -or $unverified.Count) { exit 1 }
} finally { $workbookZip.Dispose() }
