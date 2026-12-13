# HANDOVER — Microcuotas

Actualizado: 2026-12-13

## Objetivo

Mantener el formulario público de Microcuotas, sus controles antifraude y las herramientas administrativas. El único Firebase de producción autorizado es `microcuotas-dev`; el frontend se sirve desde Hostinger en <https://app.microcuotas.com.ar/>.

## Versión local y productiva

La versión vigente es 4.3.4, publicada desde `26ffbcf` mediante [GitHub Actions 49132937752](https://github.com/s00ar/microcuotas-new-form/actions/runs/49132937752). Solo `release/hostinger` activa la publicación del frontend. Hostinger revisa `hostinger-dist` cada dos minutos. FTPS queda solo para emergencias. Ver [operación y recuperación](PRODUCTION.md).

Consulte [QA](QA.md) y [la distribución vigente](PRODUCTION.md).

### Primera publicación manual de 4.3.3 (histórica)

La versión 4.3.3 se publicó en [Hostinger](https://app.microcuotas.com.ar/) desde `54c6d619b026c9898a039faabab145d7ac37a113` en la rama `codex/microcuotas-4.3.2`. El ZIP local `artifacts/release/microcuotas_20261213_4.3.3_54c6d61.zip` tiene SHA-256 `7199ca5228c3cfa1e653adc625597d41d856cf97123d806921f3c94121fcd925`. El manifiesto `artifacts/release/manifest-20261213-54c6d61.json` incluye 16 entradas. Se transfirieron los cinco estáticos nuevos por FTPS, luego el manifiesto web y al final el HTML.

El único proyecto de producción es `microcuotas-dev`. Las reglas se publicaron junto con 4.3.1 (`983b9c9709fdf616047c68ad73952acc19f26486`). Con 4.3.2 (`1eb121ffd2b2acf8ac3e33c5ddd10c3afa364c88`) se actualizaron `submitSolicitud` y `manageBlockedContact` mediante el wrapper, con controles de hashes antes y después. Siguen activas `bcraProxy`, `blockSolicitudesFromReport` y `listBlockedContacts`. 4.3.3 y 4.3.4 solo modificaron el frontend. No se publicaron índices. La CLI advirtió sobre la limpieza de imágenes. El repositorio gcf-artifacts tiene una política de eliminación a las 24 horas, pendiente de verificar su ejecución.

En la etapa manual el respaldo de emergencia era `artifacts/release/microcuotas_20261213_4.3.2_1eb121f.zip` (SHA-256 `eca196647bb59fecc1f37c72c7886ae129194b0065c30e157020e4efdb0de6a3`). Verifique el ZIP, restaure por FTPS validado en `/public_html/app`, conserve los estáticos anteriores y cargue `index.html` al final. Verifique la versión y los hashes con el manifiesto de esa revisión. El rollback no se ejecutó. El respaldo inicial `artifacts/predeploy/public_html_app_20261213/` incluye .htaccess. Un ZIP antiguo con colisión de tamaño se omitió. Los manifiestos de respaldo de Firebase están en `artifacts/production-backup/`.

El preflight de 4.3.3 pasó con -ValidateOnly. Coincidieron 14/16 hashes públicos, incluidos index.html, asset-manifest.json, main.d3a6ca75.js, main.3018d1f4.css y los mapas. Los dos PNG sin cambios difieren en bytes y se comprobaron píxel por píxel sin diferencias.

## Cambios y comprobaciones

4.3.2 aisló las respuestas simuladas de BCRA, retiró la excepción de duplicados, protegió el registro y preservó la referencia original al editar bloqueos. 4.3.3 corrigió la superposición del pie, el retorno al login sin permisos y la confirmación de solicitud al abrir la URL sin resultado.

- Frontend 4.3.4 con 119/119 en 20 suites y compilación CI=true local y en Actions. Avisos locales de Browserslist y fs.F_OK.
- Functions 31/31 con las seis pruebas transaccionales. Reglas 14/14 contra el emulador ya activo en 127.0.0.1:8185.
- QA productivo mediante scripts/qa-production-submission-age.mjs y scripts/qa-report-blocks.mjs. Se añadieron comprobaciones en memoria de titularidad ausente y falsa, CUIL repetido, edición, revocación y edición posterior sin reactivar. Se verificó la limpieza de solicitudes, perfiles, tres cuentas temporales por ejecución, contactos e índices de prueba. Se conservó la auditoría.
- Navegador en 390×844 y 1280×720. En ambos tamaños se rechazaron 29 y 71 y se avanzó hasta CUIL con 30, 31, 69 y 70. En /clientform el aviso precede al contacto. En móvil se verificó el envío deshabilitado, habilitado al confirmar y deshabilitado al desmarcar. Sin enviar solicitudes desde el navegador.
- En móvil se confirmó el login tras visitar /register, /report, /options, /blocked-contacts y /logs-bcra sin permisos. Se revisó /rechazo-nombre y el regreso al inicio desde /solicitud-exitosa sin estado. El pie ya no tapa Finalizar. La navegación directa a estas vistas no verifica un resultado real de BCRA.

Comandos principales ejecutados con CI=true para React

    npm test -- --watchAll=false --runInBand --forceExit
    npm run build
    node --test profiles.test.cjs
    ./scripts/deploy-firebase-production.ps1 -Only @('functions:submitSolicitud','functions:manageBlockedContact') -FrontendReleaseManifest ./artifacts/release/manifest-20261213-54c6d61.json -ValidateOnly

La prueba de reglas se ejecutó en tests/firestore con FIRESTORE_EMULATOR_HOST=127.0.0.1:8185. Use [QA](QA.md) para reproducirla y [la matriz](production-status-2026-12-13.md) para revisar resultados.

## Autorización y siguiente paso

Se autorizó FTPS explícito con el perfil Microcuotas y certificado verificado. Mantener TLS y usar únicamente el wrapper de Firebase. La automatización está activa con GitHub Actions y Cron Jobs en Hostinger. No se modificó main.

Se verificaron Reportes, Contactos bloqueados y Opciones con cuentas temporales de ambos roles. El [recorrido aislado](qa-bcra-flujo.md) pasó 18/18 casos con el artefacto publicado. Queda la validación con servicios reales y casos autorizados. No se modificó el contacto global ni se enviaron mensajes.

Clientify sigue inactivo. No se encontró CLIENTIFY_API_KEY en Secret Manager ni syncSolicitudToClientify desplegada. Confirmar la necesidad comercial antes de provisionar el secreto. No se migraron ni eliminaron proyectos o datos históricos. Se decidió [archivar las solicitudes en un visor independiente](data-reconciliation-2026-12-13.md#archivo-histórico-independiente). Mantener las cuentas con UID diferente separadas. Se comprobó la recuperación local de los tres respaldos de Firestore y Authentication y de los objetos de Storage. No se crearon recursos en la nube. Ver [reconciliación](data-reconciliation-2026-12-13.md).
