# Guía de QA

## Suites automatizadas

Desde la raíz del repositorio:

    $env:CI = 'true'; npm test -- --watchAll=false --runInBand
    $env:CI = 'true'; npm run build
    Push-Location functions; npm test; Pop-Location
    Push-Location tests/firestore; npm test; Pop-Location

Pruebas transaccionales de Functions con Firestore Emulator:

    & .\tests\firestore\node_modules\.bin\firebase.cmd emulators:exec --only firestore --project demo-microcuotas --config .\firebase.rules-test.json "node --test .\functions\identity.integration.test.js"

El proyecto demo-microcuotas se usa solamente en emuladores. No apunte pruebas automatizadas a la base productiva.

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

## Verificación de 4.3.3 el 13 de diciembre de 2026

- Frontend 19 suites, 113/113 con Jest y --forceExit. Build local CI=true aprobado. Quedan avisos de Browserslist y fs.F_OK. No se verificó un job remoto de CI.
- Functions 31/31 con las seis pruebas transaccionales. Reglas 14/14 contra el emulador ya activo en 127.0.0.1:8185.
- QA productivo mediante scripts/qa-production-submission-age.mjs y scripts/qa-report-blocks.mjs. Se añadieron comprobaciones en memoria de titularidad ausente y falsa, CUIL repetido, edición, revocación y edición posterior sin reactivar. Se verificó la limpieza de solicitudes, perfiles, tres cuentas temporales por ejecución, contactos e índices de prueba. Se conservó la auditoría.
- Navegador en 390×844 y 1280×720. En ambos tamaños se rechazaron 29 y 71 y se avanzó hasta CUIL con 30, 31, 69 y 70. En /clientform el aviso precede al contacto. En móvil se verificó el envío deshabilitado, habilitado al confirmar y deshabilitado al desmarcar. Sin enviar solicitudes desde el navegador.
- En móvil se confirmó el login tras visitar /register, /report, /options, /blocked-contacts y /logs-bcra sin permisos. Se revisó /rechazo-nombre y el regreso al inicio desde /solicitud-exitosa sin estado. El pie ya no tapa Finalizar. La navegación directa a estas vistas no verifica un resultado real de BCRA.

Para completar la aceptación hacen falta sesiones de navegador QA de admin y report, con datos sintéticos aislados. Verificar Reportes, CSV, desplegable, Opciones, configuración de contacto y resultados finales del circuito BCRA. No usar usuarios personales ni enviar mensajes comerciales. Las cuentas temporales de API se eliminaron y no tenían contraseña.

Clientify sigue inactivo. No se encontró CLIENTIFY_API_KEY en Secret Manager ni syncSolicitudToClientify desplegada. Confirmar la necesidad comercial antes de provisionar el secreto. No se migraron ni eliminaron proyectos o datos históricos. Las 29.226 rutas exclusivas y las colisiones de correo con UID diferente necesitan evidencia de negocio. La restauración local de Firestore histórico pasó. Quedan Auth, Storage y el export productivo, con autorización previa para cualquier infraestructura facturable. Ver [reconciliación](data-reconciliation-2026-12-13.md).
