# Desfaz o instalar-inicializacao.ps1: o WhatsApp Conector deixa de abrir sozinho com o Windows.
$atalho = Join-Path ([Environment]::GetFolderPath('Startup')) 'WhatsApp Conector.lnk'

if (Test-Path $atalho) {
    Remove-Item $atalho
    Write-Host 'Pronto: o WhatsApp Conector não abre mais sozinho com o Windows.' -ForegroundColor Green
} else {
    Write-Host 'Não havia inicialização automática configurada.'
}
