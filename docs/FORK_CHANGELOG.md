# Fork changelog

## Monthly income V1

- Added monthly income sources, forecasts, dated manual receipts, history and per-member results.
- Added an actual-income basis to the existing proportional strategy. The household still chooses between proportional and equal allocation.
- Added income basis and attributed expenses to close snapshots. Existing closed settlements retain their recorded data.
- Gave both authenticated household members the same application permissions and retained member identity for attribution.
- Made the updater opt-in. Version checks and the updater connection are disabled by default in Compose.

### Validation

- Backend pytest passed 733 tests with PostgreSQL 16 and pgvector. Backend and updater Ruff checks passed.
- Frontend Vitest passed 520 tests across 58 files. ESLint, TypeScript and the Vite production build passed.
- Chromium smoke testing used both logins, manual sources and receipts, BRL, both allocation modes, closing, subsequent-month income changes and mobile width.
- A disposable database created with upstream commit `0019534` migrated twice. A custom-format backup restored to a second database with the legacy closed balance and the new forecast and receipt intact.
- Compose configuration for the validation stack passed with loopback-only frontend access and the updater disabled. Backend and frontend images built separately with the Cloud proxy certificate. Docker storage limited the full stack run. The complete Compose run on Windows with Docker Desktop and WSL 2 is pending.
