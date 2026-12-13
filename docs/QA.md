# Guía de QA

## Suites automatizadas

Desde la raíz del repositorio:

    npm test -- --watchAll=false --runInBand
    npm run build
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
## Ejecución verificada 2026-12-13

- Frontend: 19 suites / 106 pruebas aprobadas; se usó `--forceExit` por manejadores asíncronos abiertos preexistentes al final de Jest.
- Functions: 25 pruebas unitarias aprobadas; cinco pruebas con emulador se ejecutaron por separado y aprobaron 5/5.
- Firestore Rules: 14/14 pruebas aprobadas en el emulador `demo-microcuotas`.
- Build de producción: compilado correctamente; mantiene avisos ESLint y Browserslist.
- Producción: QA sintético de bloqueo manual y bloqueo desde Reportes pasó y limpió solicitudes, contactos e índices de prueba. El QA de edad detectó que la Function actualmente publicada acepta 29 y 71 años; consulte el informe operativo antes de cualquier despliegue.
- El QA visual y responsive en Hostinger sigue pendiente. No ejecute pruebas contra clientes reales.
