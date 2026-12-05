# Prepara immagine e volume Docker per l'addestramento. Da eseguire sul PC con la GPU.
# In una sessione SSH l'archivio credenziali di Windows non è disponibile: si usa una copia
# di docker.exe senza i programmi delle credenziali nel percorso (le immagini sono pubbliche).
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:USERPROFILE 'coc'
$bin = Join-Path $root 'bin'
New-Item -ItemType Directory -Force $bin, (Join-Path $root 'dockercfg') | Out-Null
Set-Content -Path (Join-Path $root 'dockercfg\config.json') -Value '{}' -Encoding ascii
$source = (Get-Command docker.exe).Source
Copy-Item $source (Join-Path $bin 'docker.exe') -Force
$plugins = Join-Path $root 'dockercfg\cli-plugins'
New-Item -ItemType Directory -Force $plugins | Out-Null
$buildx = Get-ChildItem 'C:\Program Files\Docker' -Recurse -Filter docker-buildx.exe -ErrorAction SilentlyContinue | Select-Object -First 1
if ($buildx) { Copy-Item $buildx.FullName $plugins -Force }
$env:PATH = "$env:SystemRoot\System32;$env:SystemRoot"
$env:DOCKER_CONFIG = Join-Path $root 'dockercfg'
$docker = Join-Path $bin 'docker.exe'
$ErrorActionPreference = 'Continue'
& $docker pull -q pytorch/pytorch:2.5.1-cuda12.4-cudnn9-runtime 2>&1
if ($LASTEXITCODE -ne 0) { Write-Output 'PULL FALLITO'; exit 1 }
Set-Location $root
tar -xzf coc.tgz
& $docker build -q -t coc-train -f pc/Dockerfile pc 2>&1
if ($LASTEXITCODE -ne 0) { Write-Output 'BUILD FALLITO'; exit 1 }
& $docker volume create cocwork 2>&1
& $docker run --rm --gpus all -v cocwork:/work -v "${root}:/src:ro" coc-train bash -c "cd /work && tar -xzf /src/coc.tgz && python -c 'import torch,torchvision,numpy,PIL; print(torch.__version__, torch.cuda.is_available(), torch.cuda.get_device_name(0))' && ls /work /work/ml/weights" 2>&1
Write-Output 'PRONTO'
