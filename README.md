# Microcuotas

Aplicación React con autenticación de Firebase, solicitudes, reportes administrativos, evaluación BCRA y controles antifraude.

## Producción autorizada

- **Firebase Project ID:** microcuotas-dev
- **Nombre visible actual:** Microcuotas-Dev
- **Alias locales:** default y prod apuntan ambos a microcuotas-dev.
- **Frontend productivo:** https://app.microcuotas.com.ar
- **Hosting del frontend:** Hostinger
- **Cloud Functions:** Node.js 22

microcuotas-dev es el único proyecto Firebase autorizado para operaciones productivas. No agregue otro proyecto o alias de producción a .firebaserc, variables de entorno, scripts o pipelines. Los despliegues de Firebase pasan por scripts/check-firebase-production.js; la validación falla si el destino no es microcuotas-dev o los alias no coinciden.

El frontend se publica en Hostinger. El bloque hosting de firebase.json no es el mecanismo operativo para publicar app.microcuotas.com.ar.

El estado de publicación, las validaciones productivas, la conciliación de datos y los pendientes están registrados en [docs/production-status-2026-12-13.md](docs/production-status-2026-12-13.md). La UI y las Functions nuevas están en el árbol local; el frontend de Hostinger todavía requiere publicación y validación de hashes antes de activar la validación antifraude nueva.

## Flujos principales

- Solicitudes públicas mediante la callable submitSolicitud, con validación de edad de 30 a 70 años y confirmación de titularidad en el servidor.
- Rechazo antifraude con mensaje público sin datos personales de terceros.
- Bloqueo manual desde Contactos bloqueados y bloqueo individual o masivo desde Reportes mediante transacciones.
- Edición de reportes limitada a los roles admin y report. Las solicitudes originales no se eliminan desde Reportes.
- Identificadores antifraude y eventos protegidos de escrituras directas desde el cliente.
- Revocación administrativa de bloqueos con conservación de fecha, motivo y trazabilidad.

## Pruebas y compilación

Desde la raíz del repositorio:

    npm test -- --watchAll=false --runInBand
    npm run build

Pruebas de Cloud Functions:

    Push-Location functions
    npm test
    Pop-Location

Pruebas de reglas Firestore con el proyecto ficticio demo-microcuotas:

    Push-Location tests/firestore
    npm test
    Pop-Location

Las pruebas transaccionales de Functions se ejecutan con Firestore Emulator. Consulte docs/QA.md.

## Despliegue Firebase

Use el wrapper que fuerza el proyecto productivo y el hook de validación:

    .\scripts\deploy-firebase-production.ps1 -Only functions:blockSolicitudesFromReport,functions:manageBlockedContact,functions:listBlockedContacts

Para desplegar `submitSolicitud` y las reglas después de publicar el frontend y verificar sus hashes:

    .\scripts\deploy-firebase-production.ps1 -Only functions:submitSolicitud,firestore:rules -FrontendReleaseManifest .\artifacts\release\manifest-20261213-final.json

No despliegue Firestore ni Functions con un destino distinto de microcuotas-dev. Consulte docs/PRODUCTION.md para el procedimiento de verificación y rollback.

## Datos de prueba BCRA

Estos CUIL están reservados para las respuestas determinísticas de test y no representan clientes:

- 20303948091: aprobada.
- 20303948092: demasiados productos activos.
- 20303948093: mora activa.
- 20303948094: sin productos.
- 20303948095: mora histórica.
- 20303948096: sin datos o error de consulta.

Use identificadores sintéticos únicos para pruebas de persistencia y limpie solamente los registros creados por esa prueba. Conserve los eventos de auditoría.
