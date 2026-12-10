# Faz o WhatsApp Conector abrir sozinho quando você entra no Windows.
# Cria um atalho na pasta "Inicializar" do seu usuário (não precisa de administrador).
# Para desfazer: npm run remover-inicializacao
$ErrorActionPreference = 'Stop'

$projeto = Split-Path -Parent $PSScriptRoot
$iniciar = Join-Path $projeto 'iniciar.cmd'
$atalho = Join-Path ([Environment]::GetFolderPath('Startup')) 'WhatsApp Conector.lnk'

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host 'O Node.js não foi encontrado. Instale em https://nodejs.org e tente de novo.' -ForegroundColor Red
    exit 1
}

$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut($atalho)
$lnk.TargetPath = $iniciar
$lnk.WorkingDirectory = $projeto
$lnk.WindowStyle = 7  # abre minimizado na barra de tarefas
$lnk.Description = 'Conector local do WhatsApp (WhatsApp Conector)'
$lnk.Save()

Write-Host "Pronto: o WhatsApp Conector vai abrir sozinho (minimizado) quando você entrar no Windows." -ForegroundColor Green
Write-Host "Atalho criado em: $atalho"
