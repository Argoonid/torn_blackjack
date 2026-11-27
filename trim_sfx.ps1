$dir = "dist\sfx\toxic"
$tmp = "dist\sfx\_tmp"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

Get-ChildItem $dir -File | Where-Object { $_.Extension -in ".mp3", ".wav", ".ogg" } | ForEach-Object {
    $out = Join-Path $tmp ($_.BaseName + ".mp3")
    $rawDur = (ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 $_.FullName).Trim()
    $dur = if ($rawDur) { [double]$rawDur } else { 0 }

    if ($dur -gt 5.0) {
        ffmpeg -y -i $_.FullName -t 5.0 -af "afade=t=out:st=4.75:d=0.25" -c:a libmp3lame -b:a 128k -ac 1 $out -loglevel error
        Write-Host "[TRIM 5.0s] $($_.Name) (было $([math]::Round($dur,1))s)"
    } else {
        ffmpeg -y -i $_.FullName -c:a libmp3lame -b:a 128k -ac 1 $out -loglevel error
        Write-Host "[OK] $($_.Name) ($([math]::Round($dur,1))s)"
    }
    Remove-Item $_.FullName -Force
    Move-Item $out (Join-Path $dir ($_.BaseName + ".mp3")) -Force
}
Remove-Item $tmp -Force