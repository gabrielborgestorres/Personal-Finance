# Windows deployment and validation

## Testar a branch em um projeto separado

Abra o Docker Desktop e execute no PowerShell. O Git cria uma cópia de teste ao
lado da pasta principal. Use uma pasta de teste nova se `settl-teste` já existir.

```powershell
Set-Location 'C:\Users\gabri\settl-dev'
git fetch https://github.com/gabrielborgestorres/Personal-Finance.git refs/heads/feature/monthly-variable-income
if ($LASTEXITCODE -ne 0) { throw 'Falha ao baixar a branch de teste.' }
git worktree add --detach '..\settl-teste' FETCH_HEAD
if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar a pasta de teste.' }
Set-Location '..\settl-teste'
git rev-parse --short HEAD
Copy-Item config.example.yaml config.yaml

function New-SettlTestSecret {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
}

@"
DB_PASSWORD=$(New-SettlTestSecret)
SECRET_KEY=$(New-SettlTestSecret)
PRIMARY_PASSWORD=$(New-SettlTestSecret)
SECONDARY_PASSWORD=$(New-SettlTestSecret)
COMPOSE_PROFILES=
LLM_PROVIDER=none
EMBEDDING_PROVIDER=hash
BACKUPS_ENABLED=false
UPDATE_CHECK=false
"@ | Set-Content -Encoding ascii .env

@'
services:
  db:
    ports: !override []
  backend:
    ports: !override []
  frontend:
    depends_on: !override
      backend:
        condition: service_started
    ports: !override ["127.0.0.1:3080:80"]
'@ | Set-Content -Encoding ascii docker-compose.override.yml

$env:PWD = (Get-Location).Path
docker compose -p settl-validation up --build -d --wait db backend frontend
if ($LASTEXITCODE -ne 0) { throw 'Falha ao subir o ambiente de teste.' }
Invoke-RestMethod 'http://127.0.0.1:3080/api/health'
Start-Process 'http://127.0.0.1:3080'
```

O exemplo usa Docker Compose 2.24.4 ou mais recente. As duas senhas de teste
estão em `PRIMARY_PASSWORD` e `SECONDARY_PASSWORD` no arquivo `.env` da pasta
`settl-teste`. Em **Configurações → Casa**, escolha BRL e `R$` para testar em reais.

Em **Renda**, cadastre três previsões no mês atual. Confirme uma pelo valor
previsto. Para a segunda, informe um valor diferente em **Editar valor e confirmar**
e confira se **Previsto** e **Recebido** mostram os valores corretos. Exclua a
terceira. Entre com a outra senha e confira a mesma lista.

Na pasta `settl-teste`, use `docker compose -p settl-validation down` para parar
o projeto de teste. O comando preserva seus dados de teste.

## Testar a importação do Nubank no Windows

Se o projeto de teste do guia anterior já estiver rodando, abra o PowerShell
e atualize o checkout separado.

```powershell
Set-Location 'C:\Users\gabri\settl-teste'
git fetch https://github.com/gabrielborgestorres/Personal-Finance.git refs/heads/fix/nubank-statement-import
if ($LASTEXITCODE -ne 0) { throw 'Falha ao baixar a correção.' }
git switch --detach FETCH_HEAD
if ($LASTEXITCODE -ne 0) { throw 'Falha ao trocar a revisão de teste.' }
$env:PWD = (Get-Location).Path
docker compose -p settl-validation up -d --build --wait db backend frontend
```

Abra o Settl em `http://127.0.0.1:3080`. A moeda base em **Configurações → Casa**
deve ser **BRL**. Em **Configurações → Contas**, cadastre o Nubank como **Cartão
de crédito**. Em **Importar extrato**, selecione essa conta e envie o CSV ou o
PDF da fatura. Use um arquivo por fatura, pois os dois formatos podem registrar
alguns itens de maneiras diferentes.

O Settl lê esses dois formatos sem IA. Compras, estornos e pagamentos entram
com o sinal correto. O pagamento da fatura aparece como transferência. Para
categorizar com a IA desligada, confira as compras pendentes em **Revisão**.

## Check the local installation

Open Docker Desktop with the WSL 2 engine. In PowerShell, inspect the checkout and Docker setup.

```powershell
Set-Location 'C:\Users\gabri\settl-dev'
git status --short --branch
git rev-parse --short HEAD
docker version
docker compose version
wsl --status
Get-PSDrive -Name C
```

If Docker Desktop stores its disk image on another drive, check that drive's free
space as well. Preserve the existing local changes and use a separate checkout
of the V1 commit for validation. Use a separate copy of `config.example.yaml` as
`config.yaml` and a dedicated `.env` in that checkout with unique test passwords,
a generated signing secret, `COMPOSE_PROFILES=`, `LLM_PROVIDER=none`,
`EMBEDDING_PROVIDER=hash`, `BACKUPS_ENABLED=false` and `UPDATE_CHECK=false`.

## Run the isolated stack

In the validation checkout, put the following settings in
`docker-compose.override.yml`. Compose 2.24.4 or later supports `!override`.
They leave only the validation frontend on a loopback port.

```yaml
services:
  db:
    ports: !override []
  backend:
    ports: !override []
  frontend:
    ports: !override ["127.0.0.1:3080:80"]
```

```powershell
$env:PWD = (Get-Location).Path
docker compose -p settl-validation config --services
docker compose -p settl-validation up --build -d db backend frontend
docker compose -p settl-validation ps
Invoke-RestMethod 'http://127.0.0.1:3080/api/health'
docker compose -p settl-validation exec backend pytest -v
docker compose -p settl-validation exec backend ruff check .
```

Use only synthetic data in this project. The Compose project creates its own
volumes and the test fixture creates its own PostgreSQL test database inside the
validation stack. Use the acceptance checks in the [implementation plan](MONTHLY_INCOME_IMPLEMENTATION_PLAN.md#windows-acceptance-checklist),
including testing both logins, a 50/50 and proportional split, and a closed month
whose successor receives new income. The validation project can be stopped with
`docker compose -p settl-validation down`, which retains its volumes.

For local frontend checks, run `npm ci`, `npm run lint`,
`npm exec -- tsc --noEmit`, `npm test` and `npm run build` from `frontend`.

## Backup, upgrade and rollback

In the existing installation, use **Settings → System → Backups → Back up now**
and download a pre-upgrade dump. Securely retain the installation's `.env`,
`config.yaml`, Compose overrides and any retained statements. Restore the dump
to a separate database and verify its totals and closed settlements before using
the fork on the existing database. Keep test fixtures on the synthetic stack.

When the Windows acceptance checks pass and the upgrade is approved, use the
existing Compose project name and preserve its data volume and configuration.
Check for any prior updater container or override that enables automatic
updates. The fork's default uses a manual rebuild. Review the target branch and
commit before running `docker compose up -d --build backend frontend` from
that installation. The backend applies the idempotent PostgreSQL migration at
startup. Existing closed snapshots keep their recorded values. Open proportional
periods use monthly actual income once the fork is running.

For rollback, retain a copy of the upgraded database, rebuild the prior commit,
and restore the pre-upgrade dump into a fresh separate volume. Verify balances
and closed months there before switching back. Review any entries made after
the pre-upgrade dump before retiring the fork database. An upstream build
running directly against a migrated database is unsupported.
