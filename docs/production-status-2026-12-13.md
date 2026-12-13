# Estado de producción del 13 de diciembre de 2026

La versión vigente es 4.3.4, publicada desde `26ffbcf` mediante [GitHub Actions 49132937752](https://github.com/s00ar/microcuotas-new-form/actions/runs/49132937752). Solo `release/hostinger` activa la publicación del frontend. Hostinger revisa `hostinger-dist` cada dos minutos. FTPS queda solo para emergencias. Ver [operación y recuperación](PRODUCTION.md).

## Producción 4.3.4 · 13 de diciembre de 2026

[GitHub Actions 49132937752](https://github.com/s00ar/microcuotas-new-form/actions/runs/49132937752) compiló la revisión `26ffbcf83471e9c2a4ff7f9dd67d75f7df4edbc2` de `release/hostinger`. Distribución `33b5e16f4dc2c441fa9acc2f753f82082c6c2d53` en `hostinger-dist`. El paquete local `artifacts/release/hostinger-49132937752-lf.zip` tiene SHA-256 `b2babc836ae8e12eda625738ff264e56c6532916fe9fa37c5765b2fa63be0818`. Manifiesto `artifacts/staging/gh49132937752-lf/release.json`. JS `main.91b7e3e2.js`, CSS `main.41218bdf.css`. GitHub y la ejecución local aprobaron 20 suites y 119 pruebas. Pasaron 14 pruebas de reglas en el emulador y el ensayo de instalación, reversión y repetición en PHP.

Correcciones verificables en `src/pages/Report.jsx`, `src/utils/report.js`, `src/pages/Options.jsx`, `src/components/RequireAdmin.jsx` y `src/components/Header-Loged.jsx`. La revisión anterior devolvía cero de tres solicitudes al filtrar por el día local en Buenos Aires, exportaba una columna vacía, mostraba accesos administrativos a report y consideraba válido un teléfono de dos cifras. Ahora se usan límites de fecha locales, CSV de 16 columnas con escape de valores y un menú según el rol verificado. Se retiró la caché persistente de solicitudes compartida por distintas sesiones. El servidor de producción sigue en `microcuotas-dev`, sin publicación nueva de Functions ni reglas. FTPS queda solo para emergencias. La última distribución anterior es `0156fc9` (4.3.3).

Durante la transición se observaron 33 respuestas sin errores. El verificador público confirmó 13 de 15 hashes, incluidas las tres rutas HTML. Ambos PNG coincidieron píxel por píxel. Pasó el wrapper de Firebase con `-ValidateOnly`. Véase [QA](QA.md) para el detalle por rol.

### Primera publicación manual de 4.3.3 (histórica)

La versión 4.3.3 se publicó en [Hostinger](https://app.microcuotas.com.ar/) desde `54c6d619b026c9898a039faabab145d7ac37a113` en la rama `codex/microcuotas-4.3.2`. El ZIP local `artifacts/release/microcuotas_20261213_4.3.3_54c6d61.zip` tiene SHA-256 `7199ca5228c3cfa1e653adc625597d41d856cf97123d806921f3c94121fcd925`. El manifiesto `artifacts/release/manifest-20261213-54c6d61.json` incluye 16 entradas. Se transfirieron los cinco estáticos nuevos por FTPS, luego el manifiesto web y al final el HTML.

El único proyecto de producción es `microcuotas-dev`. Las reglas se publicaron junto con 4.3.1 (`983b9c9709fdf616047c68ad73952acc19f26486`). Con 4.3.2 (`1eb121ffd2b2acf8ac3e33c5ddd10c3afa364c88`) se actualizaron `submitSolicitud` y `manageBlockedContact` mediante el wrapper, con controles de hashes antes y después. Siguen activas `bcraProxy`, `blockSolicitudesFromReport` y `listBlockedContacts`. 4.3.3 y 4.3.4 solo modificaron el frontend. No se publicaron índices. La CLI advirtió sobre la limpieza de imágenes. El repositorio gcf-artifacts tiene una política de eliminación a las 24 horas, pendiente de verificar su ejecución.

En la etapa manual el respaldo de emergencia era `artifacts/release/microcuotas_20261213_4.3.2_1eb121f.zip` (SHA-256 `eca196647bb59fecc1f37c72c7886ae129194b0065c30e157020e4efdb0de6a3`). Verifique el ZIP, restaure por FTPS validado en `/public_html/app`, conserve los estáticos anteriores y cargue `index.html` al final. Verifique la versión y los hashes con el manifiesto de esa revisión. El rollback no se ejecutó. El respaldo inicial `artifacts/predeploy/public_html_app_20261213/` incluye .htaccess. Un ZIP antiguo con colisión de tamaño se omitió. Los manifiestos de respaldo de Firebase están en `artifacts/production-backup/`.

El preflight de 4.3.3 pasó con -ValidateOnly. Coincidieron 14/16 hashes públicos, incluidos index.html, asset-manifest.json, main.d3a6ca75.js, main.3018d1f4.css y los mapas. Los dos PNG sin cambios difieren en bytes y se comprobaron píxel por píxel sin diferencias.

## Matriz de aceptación de Alberto

| Requisito implementado y publicado | Archivos principales | Prueba automatizada | Evidencia productiva y límites |
|---|---|---|---|
| 6.1 Bloquear desde Reportes | Report.jsx, functions/identity.js, firestore.rules | Report, integración y reglas | API aprobada para lote admin e individual report. Conservó originales e índices, rechazó anónimo y user, confirmó idempotencia y lote atómico. UI aprobada en ambos roles. |
| 6.2 Rango 30–70 | Paso2.jsx, src/utils/age.js, functions/services/age.js | Edades, cumpleaños, bisiestos y fechas imposibles | API, escritorio y móvil pasaron las seis edades. |
| 6.3 Aviso previo | Paso5.jsx, ClientForm.jsx | Paso5 | Aviso visible antes de teléfono y correo en ClientForm en ambos tamaños. Paso 5 verificado desde el inicio en el paquete publicado con servicios simulados. |
| 6.4 Titularidad y antifraude | Paso5.jsx, functions/identity.js, conflictReason.js | Paso5, integración y reglas | Casilla probada. API rechazó omisión, falso y duplicado. Propagación verificada, conflicto entre CUIL probado en QA anterior. Recorrido aislado aprobado. Falta integrar el BCRA real en la prueba. |
| 6.5 Tratamiento formal | Header.jsx, WhatsAppButton.jsx, Paso2–5, SolicitudExitosa.jsx | Pruebas de textos y resultados | Revisados inicio, errores, contacto, rechazo y enlaces sin enviar mensajes. Revisados también menú, Reportes, bloqueos y Opciones con sesión. |
| 6.6 CUIL y saludo | Paso3.jsx, Rechazo-nombre.jsx, config/whatsapp.js | Revisión de textos en src | CUIL visible en formulario y rechazo. Sin saludo informal en enlaces revisados. Revisadas las páginas administrativas y el mensaje de preaprobación sin abrir WhatsApp. |
| 6.7 Agregar bloqueo | BlockedContacts.jsx | BlockedContacts.test.jsx prueba apertura y selección | Admin seleccionó los cuatro tipos y completó un alta por correo. |
| 6.8 Fecha, motivo y origen | BlockedContacts.jsx, functions/identity.js | Integración y componentes | Listado, origen, motivo, actualización, fecha original y vínculo aprobados por API. Tabla y edición verificadas con admin. |

## Verificación

- Frontend 4.3.4 con 119/119 en 20 suites y compilación CI=true local y en Actions. Avisos locales de Browserslist y fs.F_OK.
- Functions 31/31 con las seis pruebas transaccionales. Reglas 14/14 contra el emulador ya activo en 127.0.0.1:8185.
- QA productivo mediante scripts/qa-production-submission-age.mjs y scripts/qa-report-blocks.mjs. Se añadieron comprobaciones en memoria de titularidad ausente y falsa, CUIL repetido, edición, revocación y edición posterior sin reactivar. Se verificó la limpieza de solicitudes, perfiles, tres cuentas temporales por ejecución, contactos e índices de prueba. Se conservó la auditoría.
- Navegador en 390×844 y 1280×720. En ambos tamaños se rechazaron 29 y 71 y se avanzó hasta CUIL con 30, 31, 69 y 70. En /clientform el aviso precede al contacto. En móvil se verificó el envío deshabilitado, habilitado al confirmar y deshabilitado al desmarcar. Sin enviar solicitudes desde el navegador.
- En móvil se confirmó el login tras visitar /register, /report, /options, /blocked-contacts y /logs-bcra sin permisos. Se revisó /rechazo-nombre y el regreso al inicio desde /solicitud-exitosa sin estado. El pie ya no tapa Finalizar. La navegación directa a estas vistas no verifica un resultado real de BCRA.

## Pendientes

Se verificaron Reportes, Contactos bloqueados y Opciones con cuentas temporales de ambos roles. El [recorrido aislado](qa-bcra-flujo.md) pasó 18/18 casos con el artefacto publicado. Queda la validación con servicios reales y casos autorizados. No se modificó el contacto global ni se enviaron mensajes.

Clientify sigue inactivo. No se encontró CLIENTIFY_API_KEY en Secret Manager ni syncSolicitudToClientify desplegada. Confirmar la necesidad comercial antes de provisionar el secreto. No se migraron ni eliminaron proyectos o datos históricos. Las 29.226 rutas exclusivas y las colisiones de correo con UID diferente necesitan evidencia de negocio. Se comprobó la recuperación local de los tres respaldos de Firestore y Authentication y de los objetos de Storage. No se crearon recursos en la nube. Ver [reconciliación](data-reconciliation-2026-12-13.md).

## Consolidación y respaldos

Se generaron copias privadas en buckets con Public Access Prevention aplicado. Se verificaron hashes y se recuperaron los datos en emuladores locales aislados. El [informe de recuperación](data-reconciliation-2026-12-13.md) detalla las verificaciones y los límites de la prueba.

| Recurso | Producción | `formulario-reactjs-f7217` | `microcuotas-e86ba` |
|---|---:|---:|---:|
| Firestore | 104.352 documentos / 9 colecciones raíz | 29.285 / 9 | 46 / 2 |
| Authentication | 11.388 cuentas | 27.227 | 4 |
| Firebase Storage de la app | Sin bucket de Storage de la app | 81 objetos respaldados | Buckets revisados: vacíos |
| Realtime Database | API deshabilitada en la comprobación directa | Una instancia activa vacía | Una instancia activa con siete valores raíz |

- `formulario-reactjs-f7217`: hay 29.181 rutas Firestore exclusivas de origen. En las 104 rutas compartidas, producción tiene la versión más reciente; no hay documentos compartidos más nuevos en el origen.
- `microcuotas-e86ba`: hay 45 rutas exclusivas de origen. El único documento compartido es más reciente en producción.
- Auth: no hay UIDs comunes entre producción y cada proyecto antiguo; se detectaron 4 colisiones de correo con UIDs distintos en cada comparación.
- No se migraron registros históricos ni se copiaron usuarios o roles: la evidencia no permite distinguir datos faltantes de solicitudes eliminadas intencionalmente. En la primera revisión se procedió a revocar un bloqueo sintético de QA y retirar sus índices, conservando el evento de auditoría.
- Los respaldos de Firestore/Auth/Storage y las copias del sitio/build se encuentran en buckets privados; rutas y SHA-256 están en [el informe de reconciliación](data-reconciliation-2026-12-13.md). Los exports Firestore de ambas fuentes históricas se restauraron con coincidencia exacta de contenido en el emulador aislado.
- No se migraron datos históricos: la evidencia no permite distinguir con certeza las solicitudes nunca migradas de eliminaciones intencionales, registros de prueba o históricos. Las colisiones de identidad y candidatos a duplicado quedan para revisión manual.
- Los proyectos antiguos no se eliminaron. La recuperación local no prueba el inicio de sesión ni la configuración de un proyecto independiente en la nube. Cloud Asset Inventory no mostró servicios de Cloud Run en las fuentes antiguas. Consulte [la evaluación de baja por proyecto](data-reconciliation-2026-12-13.md#revisión-de-baja-del-13-de-diciembre-de-2026).

## Roles, seguridad y dependencias

- La nueva auditoría de solo lectura distingue las cuentas habilitadas por ID de documento de los perfiles agrupados por UID. Los duplicados cotejados tienen el mismo rol que su perfil principal y no están vinculados a cuentas adicionales. Sin cambios de permisos. La política de limpieza de imágenes está activa y al revisar todavía no había imágenes con 24 horas de antigüedad.
- Auditoría anterior a las pruebas de roles: 11 documentos `users`, con 8 perfiles `admin`, 2 `user` y 1 `report`; 7 UIDs distintos, 4 documentos con ID distinto al UID y ninguna colisión de rol entre documentos. El perfil `report` no se asoció a una cuenta Authentication vigente durante la prueba. No se normalizaron perfiles automáticamente.
- La integración Clientify tiene código local, pero no está desplegada ni forma parte del flujo productivo activo observado. `CLIENTIFY_API_KEY` no está configurada en Secret Manager. Si el cliente confirma que la integración debe activarse, incorpore el secreto con `firebase functions:secrets:set CLIENTIFY_API_KEY --project microcuotas-dev` desde un terminal autenticado, configure los campos requeridos y agregue `syncSolicitudToClientify` al allowlist del wrapper. No registrar ni compartir el valor del secreto.
- `.firebaserc` no conserva alias activos para proyectos antiguos. Los identificadores anteriores se mantienen para archivo, respaldo, comparación y comprobaciones que impiden publicarlos en el paquete.
- El wrapper de despliegue fuerza `microcuotas-dev`. `submitSolicitud` y Firestore Rules requieren que el manifiesto del build coincida con los bundles publicados; Firebase Hosting queda bloqueado porque el frontend productivo reside en Hostinger.
