# Producción y despliegues

## Firebase

El único entorno productivo autorizado es el proyecto microcuotas-dev (nombre visible: Microcuotas-Dev). Los alias default y prod deben apuntar a ese mismo Project ID. El frontend de https://app.microcuotas.com.ar se publica en Hostinger.

Los despliegues de reglas, Functions y Hosting de Firebase ejecutan scripts/check-firebase-production.js antes de publicar. El hook cancela la operación cuando GCLOUD_PROJECT no es microcuotas-dev o los alias default/prod no coinciden.

Ejemplo para publicar Functions y reglas:

    .\scripts\deploy-firebase-production.ps1 -Only functions:blockSolicitudesFromReport,functions:manageBlockedContact,functions:listBlockedContacts

Para desplegar `submitSolicitud` y las reglas después de publicar el frontend:

    .\scripts\deploy-firebase-production.ps1 -Only functions:submitSolicitud,firestore:rules -FrontendReleaseManifest .\artifacts\release\manifest-20261213-54c6d61.json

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


## Despliegue del 13 de diciembre de 2026

La versión 4.3.3 se publicó en [Hostinger](https://app.microcuotas.com.ar/) desde `54c6d619b026c9898a039faabab145d7ac37a113` en la rama `codex/microcuotas-4.3.2`. El ZIP local `artifacts/release/microcuotas_20261213_4.3.3_54c6d61.zip` tiene SHA-256 `7199ca5228c3cfa1e653adc625597d41d856cf97123d806921f3c94121fcd925`. El manifiesto `artifacts/release/manifest-20261213-54c6d61.json` incluye 16 entradas. Se transfirieron los cinco estáticos nuevos por FTPS, luego el manifiesto web y al final el HTML.

El único proyecto de producción es `microcuotas-dev`. Las reglas se publicaron junto con 4.3.1 (`983b9c9709fdf616047c68ad73952acc19f26486`). Con 4.3.2 (`1eb121ffd2b2acf8ac3e33c5ddd10c3afa364c88`) se actualizaron `submitSolicitud` y `manageBlockedContact` mediante el wrapper, con controles de hashes antes y después. Siguen activas `bcraProxy`, `blockSolicitudesFromReport` y `listBlockedContacts`. 4.3.3 solo modifica el frontend. No se publicaron índices. La CLI advirtió sobre la limpieza de imágenes. El repositorio gcf-artifacts tiene una política de eliminación a las 24 horas, pendiente de verificar su ejecución.

Para revertir el frontend, use `artifacts/release/microcuotas_20261213_4.3.2_1eb121f.zip` (SHA-256 `eca196647bb59fecc1f37c72c7886ae129194b0065c30e157020e4efdb0de6a3`). Verifique el ZIP, restaure por FTPS validado en `/public_html/app`, conserve los estáticos anteriores y cargue `index.html` al final. Verifique la versión y los hashes con el manifiesto de esa revisión. El rollback no se ejecutó. El respaldo inicial `artifacts/predeploy/public_html_app_20261213/` incluye .htaccess. Un ZIP antiguo con colisión de tamaño se omitió. Los manifiestos de respaldo de Firebase están en `artifacts/production-backup/`.

El preflight de 4.3.3 pasó con -ValidateOnly. Coincidieron 14/16 hashes públicos, incluidos index.html, asset-manifest.json, main.d3a6ca75.js, main.3018d1f4.css y los mapas. Los dos PNG sin cambios difieren en bytes y se comprobaron píxel por píxel sin diferencias.

Para repetir la validación del manifiesto se necesita la revisión fuente exacta y su build local. Un commit posterior de documentación cambia HEAD.

## Automatización propuesta, todavía sin configurar

GitHub Actions puede generar el build validado y publicar exclusivamente sus archivos y las reglas de reescritura revisadas en un repositorio privado de distribución. Vincular por SSH desde hPanel a un directorio de prueba vacío y habilitar el webhook únicamente para versiones aprobadas. Comprobar rutas profundas, caché, versión, hashes y reversión antes de cambiar la raíz pública. Mantener el wrapper de Firebase separado. No vaciar /public_html/app. Consulte la [guía de Hostinger](https://www.hostinger.com/es/support/1583302-como-implementar-un-repositorio-git-en-hostinger/).
