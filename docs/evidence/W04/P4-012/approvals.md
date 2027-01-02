# Aprobaciones P4-012

| Rol | Agente | Estado | SHA evaluado | Notas |
| --- | --- | --- | --- | --- |
| Owner / Auditor técnico | `arquitecto-seguridad` | Entregado (`PEER_REVIEW`) | `cbb14c1ddc39836ec6718075b648c1677f6d8282` (`master` base; candidato en `audit/p4-012-payment-security-review`) | Auditoría ejecutada sin cambios de código ni documentos congelados. Veredicto fail-closed propuesto: **`NO-GO`** por `security:sca` fresco (`exit 1`, `high=5, critical=0` en `devDependencies` `ws@8.23.0` y `js-yaml@4.3.2`). `0` hallazgos `P0`/`P1` en código OAK (`VERIFIED_IN_CODE_AND_PGLITE`). **0 autoaprobación y 0 merge.** |
| Peer Reviewer independiente (`PEER_REVIEW`) | `auditor-no-funcional` | **PENDIENTE** | - | Revisión independiente obligatoria (`auditor-no-funcional != arquitecto-seguridad`) de `allowed_paths`, citas archivo:línea, `AMB-P412-01..07`, matriz `NT-01..NT-17`, detalle SCA (`19` advisories únicos), verificación CI `52849364409` y veredicto `NO-GO`. |
| Release Guardian (verificador independiente) | `release-guardian` | **PENDIENTE** | - | Dictamen independiente antes de transicionar `P4-012`; remediación activa de los `5` advisories dev-only trazada a **`SEC-SCA-01` (`chore/sca-remediation`, DoR `69465e59`)** con certificación `security:sca = PASS` post-parche en `SEC-SCA-01` y `P4-014`/`G5` (aceptación de riesgo exclusiva del usuario). |
