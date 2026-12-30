# Comandos ejecutados y resultados — P4-006

| Comando exacto | Exit | Resultado |
| --- | --- | --- |
| `corepack pnpm install --frozen-lockfile --force` | `0` | `PASS` (`+1189` paquetes) |
| `corepack pnpm run format:check` | `0` | `PASS` (`All matched files use Prettier code style!`) |
| `corepack pnpm run lint` | `0` | `PASS` (`files=321`, `errors=0`, `warnings=0`) |
| `corepack pnpm run typecheck` | `0` | `PASS` |
| `corepack pnpm run test:contract` | `0` | `PASS` (`11/11`) |
| `corepack pnpm run ops:observability-check` | `0` | `PASS` (`4/4`) |
| `corepack pnpm run security:sca` | `0` | `PASS` (`high=0`, `critical=0`, `moderate=5`, `low=1`) |
| `corepack pnpm run security:sast` | `0` | `PASS` (`6/6`, `files=321`, `errors=0`, `warnings=0`) |
| `corepack pnpm run security:secrets` | `0` | `PASS` (`files=736`, `findings=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`) |
| `corepack pnpm run db:migrate:fresh` | `0` | `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`) |
| `corepack pnpm run db:migrate:previous` | `0` | `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`, `refErrors=0`) |
| `corepack pnpm run db:seed:check` | `0` | `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`, `regCents=18650`, `payCents=17050`) |
| `corepack pnpm run test:unit` | `1` | `362/363 PASS` (`tests/unit/auth-pages.test.tsx:517`, no modificado, timeout 5000ms bajo workers por defecto en Windows) |
| `corepack pnpm exec vitest run --project unit --maxWorkers=2 --testTimeout=15000 --coverage --coverage.reportsDirectory=reports/coverage --coverage.reporter=json-summary --coverage.reporter=lcov --coverage.reporter=text` | `0` | `PASS` (`41/41` archivos; global `98.72% L / 95.58% B`; diff `src/` `98.64% L / 94.21% B`; `domain/` `100.00% L / 100.00% B`) |
| `corepack pnpm exec vitest run --project integration --no-file-parallelism` | `0` | `PASS` (`18/18` archivos, `85/85` tests, `298.92s`) |
| `corepack pnpm run build` | `0` | `PASS` (`ƒ /api/webhooks/stripe`, `ƒ /api/v1/registrations/[registrationId]/outcome`) |
