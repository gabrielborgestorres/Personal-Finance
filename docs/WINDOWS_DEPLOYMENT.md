# Windows deployment and validation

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
