# Producción y despliegues

## Despliegue automático activo desde el 13 de diciembre de 2026

El canal de producción del frontend es `release/hostinger`. El sitio sigue en [app.microcuotas.com.ar](https://app.microcuotas.com.ar/). La rama main no dispara este flujo. Solo personal autorizado debe actualizar la rama de publicación.

1. Parta de la última revisión de release/hostinger e integre los cambios revisados, incluido el workflow. Compruebe el diff. Desde el commit que se quiere publicar ejecute `git push origin HEAD:refs/heads/release/hostinger` sin forzar. No suba el contenido de build manualmente.
2. [GitHub Actions](https://github.com/s00ar/microcuotas-new-form/actions/workflows/hostinger.yml) instala las dependencias, ejecuta las pruebas React, compila con CI=true y publica los archivos permitidos y release.json en `hostinger-dist`. Esta rama pública solo contiene los recursos del sitio y el manifiesto. Nunca incluya datos de clientes, secretos, configuración privada ni backend. El token temporal con escritura solo se usa en el trabajo de publicación.
3. La tarea de Hostinger se ejecuta cada dos minutos. El intervalo empieza después de que GitHub haga visible el paquete y puede haber caché. El programa instalado fuera de public_html es `mc-release-73fe30b.php`, correspondiente a scripts/hostinger/microcuotas-deploy.php de 73fe30b. La tarea lo invoca primero sin argumentos y después con --apply si el primer comando termina bien. Los cambios al programa del servidor requieren una instalación independiente y revisada. No hay credenciales de Hostinger en GitHub ni acceso FTPS en el flujo.
4. El programa consulta el resultado de Actions para la revisión nueva, comprueba los hashes, conserva los estáticos anteriores y valida JS y CSS públicos antes de sustituir index.html por renombrado atómico. Comprueba / y /login y restaura los archivos reemplazados si falla la comprobación. Las reglas .htaccess se conservan. Se guardan estado y respaldos bajo `.microcuotas-releases/` junto a public_html. Revisar periódicamente el espacio disponible.
5. Compruebe en hPanel → Cron Jobs → Ver resultado. ACTIVE identifica la activación, Current indica una revisión ya instalada y STOP requiere revisar la causa. El éxito de GitHub por sí solo no confirma la publicación. Ejecute `node scripts/hostinger/verify.mjs SHA_COMPLETO` con el commit publicado. Código 0 indica hashes idénticos, 2 pide comparar PNG y 1 indica fallo. El script compara la distribución más reciente con el sitio y puede mostrar la anterior durante la propagación.
6. Para revertir, revierta el cambio en Git con un commit nuevo y publíquelo por el mismo canal. El servidor omite identificadores de ejecución anteriores. Si GitHub o la tarea fallan, pause la tarea antes de recuperar manualmente la versión validada. **FTPS queda reservado para emergencias** con TLS verificado, assets primero e index.html al final. Verifique antes de reactivar el cron que la rama apunta a la versión segura. No vacíe la carpeta ni modifique DNS.

Firebase queda separado. Para validar desde el commit indicado en gitHead, extraiga el artefacto frontend de esa misma ejecución en build/ en una copia limpia. Si usa git archive sobre el commit de distribución, añada `-c core.autocrlf=false` a git antes de archive. Use el wrapper con `-FrontendReleaseManifest ./build/release.json -ValidateOnly`. No reconstruya en Windows para comparar artefactos de Linux.

## Producción 4.3.4 · 13 de diciembre de 2026

[GitHub Actions 49132937752](https://github.com/s00ar/microcuotas-new-form/actions/runs/49132937752) compiló la revisión `26ffbcf83471e9c2a4ff7f9dd67d75f7df4edbc2` de `release/hostinger`. Distribución `33b5e16f4dc2c441fa9acc2f753f82082c6c2d53` en `hostinger-dist`. El paquete local `artifacts/release/hostinger-49132937752-lf.zip` tiene SHA-256 `b2babc836ae8e12eda625738ff264e56c6532916fe9fa37c5765b2fa63be0818`. Manifiesto `artifacts/staging/gh49132937752-lf/release.json`. JS `main.91b7e3e2.js`, CSS `main.41218bdf.css`. GitHub y la ejecución local aprobaron 20 suites y 119 pruebas. Pasaron 14 pruebas de reglas en el emulador y el ensayo de instalación, reversión y repetición en PHP.

Correcciones verificables en `src/pages/Report.jsx`, `src/utils/report.js`, `src/pages/Options.jsx`, `src/components/RequireAdmin.jsx` y `src/components/Header-Loged.jsx`. La revisión anterior devolvía cero de tres solicitudes al filtrar por el día local en Buenos Aires, exportaba una columna vacía, mostraba accesos administrativos a report y consideraba válido un teléfono de dos cifras. Ahora se usan límites de fecha locales, CSV de 16 columnas con escape de valores y un menú según el rol verificado. Se retiró la caché persistente de solicitudes compartida por distintas sesiones. El servidor de producción sigue en `microcuotas-dev`, sin publicación nueva de Functions ni reglas. FTPS queda solo para emergencias. La última distribución anterior es `0156fc9` (4.3.3).

Durante la transición se observaron 33 respuestas sin errores. El verificador público confirmó 13 de 15 hashes, incluidas las tres rutas HTML. Ambos PNG coincidieron píxel por píxel. Pasó el wrapper de Firebase con `-ValidateOnly`. Véase [QA](QA.md) para el detalle por rol.

### Evidencia de la primera publicación automática de 4.3.3

[Actions 49126318511](https://github.com/s00ar/microcuotas-new-form/actions/runs/49126318511) publicó 4.3.3 desde `2cc7d1d3949ca057ec1b2326ece770aa258fdacc`. Distribución `0156fc9ba8b2c41099f376defeb9c3b900317ad9`. El ZIP local de distribución `artifacts/release/hostinger-49126318511-lf.zip` tiene SHA-256 `006cec2809256975e0baa88e1b8022968523feacee719f93485f041f22d44dce`. El ZIP sin sufijo -lf es inválido por conversión de saltos de línea.

Se verificaron ACTIVE y Current en Hostinger. Coincidieron 10 de 12 archivos por SHA-256, incluidos main.f2fe804e.js y main.e947f555.css. Los dos PNG muestran cero píxeles diferentes. Inicio, /login y /report coincidieron con el HTML. Chrome mostró 4.3.3 y avanzó a fecha de nacimiento. El wrapper pasó en modo validación para submitSolicitud y reglas. Se probó localmente el rechazo de un paquete alterado, la recuperación tras fallo de /login y la repetición sin escritura mediante `php scripts/hostinger/test.php artifacts/staging/gh49126318511-lf`.

## Firebase

El único entorno productivo autorizado es el proyecto microcuotas-dev (nombre visible: Microcuotas-Dev). Los alias default y prod deben apuntar a ese mismo Project ID. El frontend de https://app.microcuotas.com.ar se publica en Hostinger.

Los despliegues de reglas, Functions y Hosting de Firebase ejecutan scripts/check-firebase-production.js antes de publicar. El hook cancela la operación cuando GCLOUD_PROJECT no es microcuotas-dev o los alias default/prod no coinciden.

Ejemplo para publicar Functions y reglas:

    .\scripts\deploy-firebase-production.ps1 -Only functions:blockSolicitudesFromReport,functions:manageBlockedContact,functions:listBlockedContacts

Para desplegar `submitSolicitud` y las reglas después de publicar el frontend:

    .\scripts\deploy-firebase-production.ps1 -Only functions:submitSolicitud,firestore:rules -FrontendReleaseManifest ./build/release.json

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


## Antecedente del despliegue manual, sustituido por GitHub Actions

La versión 4.3.3 se publicó en [Hostinger](https://app.microcuotas.com.ar/) desde `54c6d619b026c9898a039faabab145d7ac37a113` en la rama `codex/microcuotas-4.3.2`. El ZIP local `artifacts/release/microcuotas_20261213_4.3.3_54c6d61.zip` tiene SHA-256 `7199ca5228c3cfa1e653adc625597d41d856cf97123d806921f3c94121fcd925`. El manifiesto `artifacts/release/manifest-20261213-54c6d61.json` incluye 16 entradas. Se transfirieron los cinco estáticos nuevos por FTPS, luego el manifiesto web y al final el HTML.

El único proyecto de producción es `microcuotas-dev`. Las reglas se publicaron junto con 4.3.1 (`983b9c9709fdf616047c68ad73952acc19f26486`). Con 4.3.2 (`1eb121ffd2b2acf8ac3e33c5ddd10c3afa364c88`) se actualizaron `submitSolicitud` y `manageBlockedContact` mediante el wrapper, con controles de hashes antes y después. Siguen activas `bcraProxy`, `blockSolicitudesFromReport` y `listBlockedContacts`. 4.3.3 solo modifica el frontend. No se publicaron índices. La CLI advirtió sobre la limpieza de imágenes. El repositorio gcf-artifacts tiene una política de eliminación a las 24 horas, pendiente de verificar su ejecución.

En la etapa manual el respaldo de emergencia era `artifacts/release/microcuotas_20261213_4.3.2_1eb121f.zip` (SHA-256 `eca196647bb59fecc1f37c72c7886ae129194b0065c30e157020e4efdb0de6a3`). Verifique el ZIP, restaure por FTPS validado en `/public_html/app`, conserve los estáticos anteriores y cargue `index.html` al final. Verifique la versión y los hashes con el manifiesto de esa revisión. El rollback no se ejecutó. El respaldo inicial `artifacts/predeploy/public_html_app_20261213/` incluye .htaccess. Un ZIP antiguo con colisión de tamaño se omitió. Los manifiestos de respaldo de Firebase están en `artifacts/production-backup/`.

El preflight de 4.3.3 pasó con -ValidateOnly. Coincidieron 14/16 hashes públicos, incluidos index.html, asset-manifest.json, main.d3a6ca75.js, main.3018d1f4.css y los mapas. Los dos PNG sin cambios difieren en bytes y se comprobaron píxel por píxel sin diferencias.

Para repetir la validación del manifiesto se necesita la revisión fuente exacta y su build local. Un commit posterior de documentación cambia HEAD.
