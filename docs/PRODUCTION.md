# Producción y despliegues

## Firebase

El único entorno productivo autorizado es el proyecto microcuotas-dev (nombre visible: Microcuotas-Dev). Los alias default y prod deben apuntar a ese mismo Project ID. El frontend de https://app.microcuotas.com.ar se publica en Hostinger.

Los despliegues de reglas, Functions y Hosting de Firebase ejecutan scripts/check-firebase-production.js antes de publicar. El hook cancela la operación cuando GCLOUD_PROJECT no es microcuotas-dev o los alias default/prod no coinciden.

Ejemplo para publicar Functions y reglas:

    .\scripts\deploy-firebase-production.ps1 -Only functions:blockSolicitudesFromReport,functions:manageBlockedContact,functions:listBlockedContacts

Para desplegar `submitSolicitud` y las reglas después de publicar el frontend:

    .\scripts\deploy-firebase-production.ps1 -Only functions:submitSolicitud,firestore:rules -FrontendReleaseManifest .\artifacts\release\manifest-20261213-final.json

Antes de desplegar:
1. Ejecute las pruebas de frontend, Functions y reglas descritas en docs/QA.md.
2. Revise el diff y confirme que no incluye secretos ni archivos .env.
3. Verifique que .firebaserc conserva los dos alias en microcuotas-dev.
4. Use únicamente el wrapper de despliegue productivo.

## Rollback

- Cloud Functions: vuelva a la revisión de código previamente desplegada y publique con el mismo wrapper.
- Firestore Rules: Firebase no ofrece rollback de reglas desde el CLI. Restaure el archivo de reglas validado desde el commit anterior y publíquelo a microcuotas-dev.
- Frontend Hostinger: conserve el artefacto de la versión anterior; reemplace los archivos publicados por ese artefacto y purgue la caché del navegador/CDN si corresponde.
- No elimine colecciones ni proyectos durante un rollback.

Registre commit, versión, destino, fecha y hashes del artefacto generado y del publicado. Un HTTP 200 no demuestra que los archivos publicados coincidan con el build.

## Consolidación de datos

Antes de migrar o desmantelar cualquier proyecto fuera del entorno activo, genere exportaciones recuperables de Firestore, Authentication, Storage y Realtime Database cuando existan. Inventaríe recursos y compare datos, marcas de tiempo, referencias y roles. Prepare una simulación antes de escribir en producción. No sobrescriba registros más recientes ni reactive solicitudes eliminadas o bloqueos revocados. Los conflictos sin evidencia suficiente deben documentarse y quedar sin cambios.
## Estado actual

Consulte [el informe operativo del 2026-12-13](production-status-2026-12-13.md) para el estado de cada requerimiento, los resultados productivos, el inventario respaldado y las dependencias externas.

El wrapper solo admite despliegues de Functions por nombre y no habilita Firebase Hosting. `submitSolicitud` y las reglas de Firestore exigen `-FrontendReleaseManifest`; el wrapper compara commit, hashes locales y hashes de los bundles servidos por Hostinger antes de continuar. Los hooks de Firebase también rechazan un despliegue directo que no pase por el wrapper. No use `firebase deploy --only functions` para publicar todo junto.

Estado confirmado: el frontend público todavía no coincide con el build 4.3.0. No despliegue `submitSolicitud` ni `firestore:rules` hasta publicar primero el frontend compatible y superar la verificación de hashes.
