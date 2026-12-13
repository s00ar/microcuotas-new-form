# Guía de QA

## Suites automatizadas

Desde la raíz del repositorio:

    $env:CI = 'true'; npm test -- --watchAll=false --runInBand
    $env:CI = 'true'; npm run build
    Push-Location functions; npm test; Pop-Location
    Push-Location tests/firestore; npm test; Pop-Location

Pruebas transaccionales de Functions con Firestore Emulator:

    & .\tests\firestore\node_modules\.bin\firebase.cmd emulators:exec --only firestore --project demo-microcuotas --config .\firebase.rules-test.json "node --test .\functions\identity.integration.test.js"

El proyecto demo-microcuotas se usa solamente en emuladores. Nunca apunte estas suites a la base productiva.

## Casos funcionales obligatorios

- Edades 29, 30, 31, 69, 70 y 71 años; cumpleaños anterior y posterior; fecha imposible; nacimiento del 29 de febrero.
- Aviso y confirmación de titularidad antes de pedir teléfono y correo electrónico.
- Solicitud duplicada y ventana vigente de 30 días.
- CUIL, nombre, teléfono o correo electrónico bloqueados.
- CUIL diferentes que comparten un identificador.
- Bloqueo manual por cada tipo de identificador.
- Bloqueo individual y masivo desde Reportes, con motivo específico y conservación de las solicitudes originales.
- Concurrencia, idempotencia, atomicidad y revocación administrativa sin reactivación accidental.
- Permisos admin, report, user y anónimo en rutas, callables y reglas.
- BCRA, persistencia de resultados, edición/exportación de reportes, configuración, WhatsApp y Clientify cuando la dependencia esté disponible.
- Escritorio y móvil, incluida la advertencia y los controles de bloqueo.

## QA productivo

Después del despliegue, use únicamente accesos de prueba e identificadores sintéticos únicos. Antes de crear registros, anote los IDs generados para limpiar solo esos registros y sus índices relacionados. No elimine eventos de auditoría. Verifique frontend y Functions mediante sus artefactos, hashes, interfaz y operaciones del sistema; el código HTTP 200 no basta.

## Formulario y BCRA

[Procedimiento y resultados del recorrido aislado](qa-bcra-flujo.md). Se aprobaron nueve escenarios en dos tamaños de pantalla.

## Pruebas de roles en producción · 4.3.4

Chrome en sesiones aisladas, zona America/Argentina/Buenos_Aires, a 1600×940 y 390×844. Se verificaron los siguientes resultados el 13 de diciembre de 2026.

| Pantalla | report | admin |
|---|---|---|
| Reportes | Tres solicitudes del día, CSV con 16 columnas, cambio de estado y bloqueo individual | Mismos filtros, CSV y edición. Bloqueo de dos solicitudes en lote |
| Contactos bloqueados | Enlace oculto y acceso directo redirigido al login | Tres bloqueos con motivo y origen. Búsqueda, selección de los cuatro tipos, alta por correo, edición y revocación |
| Opciones | Enlace oculto y acceso directo redirigido al login | Rangos y contacto cotejados con la configuración. Se aceptó un número con formato y se rechazaron dos cifras |

Cada solicitud conservó su vínculo y cuatro identificadores. Editar el bloqueo manual conservó la fecha original y cambió la de actualización. No se guardaron parámetros en producción. La prueba comprobó la marca de actualización antes y después. El guardado del teléfono normalizado y el manejo de errores se probaron en Jest. Se eliminaron cuentas, perfiles, solicitudes, contactos e índices sintéticos y se conservó la auditoría.

Para repetir con autorización, use Chrome, las dependencias del proyecto y `npm ci --prefix tests/production`. Ejecute `node tests/production/roles.mjs --production-qa` desde la raíz con las credenciales locales autorizadas. Esta prueba escribe en producción y se ejecuta por separado del CI. Compruebe los dos mensajes finales de limpieza. Mantenga las capturas de `artifacts/qa/` fuera de Git.

## Verificación histórica de 4.3.3 el 13 de diciembre de 2026

- Frontend 19 suites, 113/113 con Jest y --forceExit. Build local CI=true aprobado. Quedan avisos de Browserslist y fs.F_OK. No se verificó un job remoto de CI.
- Functions 31/31 con las seis pruebas transaccionales. Reglas 14/14 contra el emulador ya activo en 127.0.0.1:8185.
- QA productivo mediante scripts/qa-production-submission-age.mjs y scripts/qa-report-blocks.mjs. Se añadieron comprobaciones en memoria de titularidad ausente y falsa, CUIL repetido, edición, revocación y edición posterior sin reactivar. Se verificó la limpieza de solicitudes, perfiles, tres cuentas temporales por ejecución, contactos e índices de prueba. Se conservó la auditoría.
- Navegador en 390×844 y 1280×720. En ambos tamaños se rechazaron 29 y 71 y se avanzó hasta CUIL con 30, 31, 69 y 70. En /clientform el aviso precede al contacto. En móvil se verificó el envío deshabilitado, habilitado al confirmar y deshabilitado al desmarcar. Sin enviar solicitudes desde el navegador.
- En móvil se confirmó el login tras visitar /register, /report, /options, /blocked-contacts y /logs-bcra sin permisos. Se revisó /rechazo-nombre y el regreso al inicio desde /solicitud-exitosa sin estado. El pie ya no tapa Finalizar. La navegación directa a estas vistas no verifica un resultado real de BCRA.

Se verificaron Reportes, Contactos bloqueados y Opciones con cuentas temporales de ambos roles. El [recorrido aislado](qa-bcra-flujo.md) pasó 18/18 casos con el artefacto publicado. Queda la validación con servicios reales y casos autorizados. No se modificó el contacto global ni se enviaron mensajes.

Clientify sigue inactivo. No se encontró CLIENTIFY_API_KEY en Secret Manager ni syncSolicitudToClientify desplegada. Confirmar la necesidad comercial antes de provisionar el secreto. No se migraron ni eliminaron proyectos o datos históricos. Las 29.226 rutas exclusivas y las colisiones de correo con UID diferente necesitan evidencia de negocio. Se comprobó la recuperación local de los tres respaldos de Firestore y Authentication y de los objetos de Storage. No se crearon recursos en la nube. Ver [reconciliación](data-reconciliation-2026-12-13.md).

## Prueba de publicación

La versión vigente es 4.3.4, publicada desde `26ffbcf` mediante [GitHub Actions 49132937752](https://github.com/s00ar/microcuotas-new-form/actions/runs/49132937752). Solo `release/hostinger` activa la publicación del frontend. Hostinger revisa `hostinger-dist` cada dos minutos. FTPS queda solo para emergencias. Ver [operación y recuperación](PRODUCTION.md).

[Actions 49126318511](https://github.com/s00ar/microcuotas-new-form/actions/runs/49126318511) publicó 4.3.3 desde `2cc7d1d3949ca057ec1b2326ece770aa258fdacc`. Distribución `0156fc9ba8b2c41099f376defeb9c3b900317ad9`. El ZIP local de distribución `artifacts/release/hostinger-49126318511-lf.zip` tiene SHA-256 `006cec2809256975e0baa88e1b8022968523feacee719f93485f041f22d44dce`. El ZIP sin sufijo -lf es inválido por conversión de saltos de línea.

Se verificaron ACTIVE y Current en Hostinger. Coincidieron 10 de 12 archivos por SHA-256, incluidos main.f2fe804e.js y main.e947f555.css. Los dos PNG muestran cero píxeles diferentes. Inicio, /login y /report coincidieron con el HTML. Chrome mostró 4.3.3 y avanzó a fecha de nacimiento. El wrapper pasó en modo validación para submitSolicitud y reglas. Se probó localmente el rechazo de un paquete alterado, la recuperación tras fallo de /login y la repetición sin escritura mediante `php scripts/hostinger/test.php artifacts/staging/gh49126318511-lf`.

## Clientify en la rama de QA

La integración permanece fuera de producción. Las pruebas nuevas de `functions/handlers/clientifySync.test.js` y `functions/identity.integration.test.js` cubren el dominio sintético de QA, un marcador falsificado, eventos obsoletos, fallos de lectura y borrados concurrentes. Se simula el CRM. Para incluir la prueba con actualizaciones reales del emulador, ejecutar la suite de Functions con FIRESTORE_EMULATOR_HOST dirigido al emulador local de pruebas.

La actualización de estado exige que la solicitud exista y conserva metadatos ajenos a la operación. Si se elimina la solicitud durante una llamada al CRM, el resultado no reconstruye el documento en Firestore. Esto no cancela una llamada que ya haya salido. No se hicieron envíos externos durante las pruebas.
