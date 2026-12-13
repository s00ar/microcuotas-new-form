# Reconciliación y respaldos de datos — 2026-12-13

## Alcance

Se compararon Firestore y Authentication de producción con las dos bases históricas. Los valores de CUIL, nombre, teléfono, correo, UID y rutas de documentos se procesaron en memoria mediante hashes; el informe conserva únicamente conteos, fechas y categorías agregadas. No se escribieron datos históricos en producción.

El proyecto productivo autorizado es `microcuotas-dev`. Los otros dos IDs que aparecen aquí se mencionan exclusivamente para documentar las fuentes históricas respaldadas; no son destinos operativos.

## Firestore

| Base | Documentos | Colecciones raíz | Periodo de `clientes.timestamp` | Exclusivos / compartidos |
|---|---:|---:|---|---|
| Producción `microcuotas-dev` | 104.352 | 9 | 2026-01-22 a 2026-12-13 UTC | — |
| Histórica `formulario-reactjs-f7217` | 29.285 | 9 | 2024-01-11 a 2025-12-29 UTC | 29.181 exclusivos; 104 compartidos, todos más recientes en producción |
| Histórica `microcuotas-e86ba` | 46 | 2 | 2025-11-13 a 2025-11-14 UTC | 45 exclusivos; una ruta compartida, más reciente en producción |

El conteo actual de producción, después de retirar índices de un bloqueo sintético, es:

| Colección | Documentos |
|---|---:|
| `antifraudEvents` | 156 |
| `bcraCache` | 13.346 |
| `bcraProxyLogs` | 73.376 |
| `blockedContacts` | 154 |
| `blockedIdentifiers` | 347 |
| `clientes` | 8.895 |
| `config` | 1 |
| `identityClaims` | 8.066 |
| `users` | 11 |

### `formulario-reactjs-f7217`

Los 29.181 documentos exclusivos se distribuyen así:

| Colección | Exclusivos | Observación |
|---|---:|---|
| `clientes` | 14.218 | Creados entre 2024-01-11 y 2025-12-29 UTC |
| `_unique_cuil` | 6.503 | Índice histórico con propietario; el esquema vigente usa `identityClaims` |
| `_unique_phones` | 6.752 | Índice histórico con propietario; no se copió a producción |
| `bcraProxyLogs` | 1.423 | Fechas 2026-03-24 a 2026-03-25 UTC |
| `bcraCache` | 280 | Fechas 2026-03-18 a 2026-03-25 UTC; 103 rutas compartidas más antiguas que producción |
| `users` | 3 | Los tres perfiles históricos tienen rol `admin`; sus UIDs no aparecen en producción |
| `contacts` | 1 | Documento sin campos |
| `solicitudes` | 1 | El documento se creó en 2025-08-21 UTC; un campo de fecha indica 2020 y no se tomó como fecha fiable |

En `clientes`, 14.216 documentos no tienen un estado reconocible y 14.214 no tienen origen normalizado. 7.148 tienen campo `owner`. No hay marcadores explícitos de eliminación ni de prueba en los documentos exclusivos. Por eso no se puede inferir si cada solicitud fue eliminada intencionalmente, nunca migrada, histórica o de prueba.

La comparación de identificadores encontró 1.248 documentos exclusivos con CUIL coincidente con producción, 23 con correo, 400 con teléfono y 122 con nombre normalizado; 1.385 coinciden en al menos un identificador. Entre los documentos históricos, 123 casos de teléfono y 6 de correo están asociados a CUIL distintos del registro coincidente en producción. También hay 816 grupos con la misma firma normalizada de identidad dentro de la base histórica; ninguno coincide en todos esos campos con una solicitud actual de producción. Son candidatos para revisión, no evidencia suficiente para fusionar o borrar solicitudes.

Los tres documentos históricos de `users` contienen un campo string `password` que no coincide con los formatos bcrypt o PBKDF2 habituales. No se copiaron ni migraron. No se incluyen valores en este informe.

### `microcuotas-e86ba`

Los 42 documentos de `clientes` son exclusivos: 41 tienen estado categorizado como rechazado y uno como aprobado. Todos tienen un origen cuyo valor no pertenece a una categoría normalizada. No hay marcadores explícitos de eliminación o prueba. Cuatro CUIL y dos nombres coinciden con registros actuales; no hay firma completa de identidad coincidente. Los 3 perfiles `users` exclusivos se mantuvieron fuera de producción.

## Authentication y roles

| Base | Cuentas exportadas | UIDs compartidos con producción | Correos iguales con UID diferente |
|---|---:|---:|---:|
| Producción `microcuotas-dev` | 11.388 | — | — |
| `formulario-reactjs-f7217` | 27.227 | 0 | 4 |
| `microcuotas-e86ba` | 4 | 0 | 4 |

No se fusionaron cuentas ni se trasladaron roles. En producción hay 8 perfiles `admin`, 2 `user` y 1 `report`. Las colisiones de correo requieren revisión de identidad antes de una eventual migración.

Los exports de Authentication incluyen password hash y salt para 899 cuentas históricas de `formulario-reactjs-f7217`, las 4 de `microcuotas-e86ba` y 5 cuentas de producción. Los archivos se guardaron en buckets privados con Public Access Prevention; los valores no se copiaron a código, logs ni documentación.

## Recursos y copias verificadas

### Producción

- Export nativo de Firestore en `gs://microcuotas-dev-591172272146-prod-backups/firestore/2026-12-13/microcuotas-dev-predeploy-0238Z/`: operación `SUCCESSFUL`, 104.352 documentos, 834 shards y 2 objetos de metadatos, 836 objetos en total y 366.261.031 bytes. El manifiesto está junto al prefijo.
- Point-in-time recovery está deshabilitado. Firebase rechazó la petición con `snapshot-time`; la exportación se hizo sin un timestamp de lectura explícito, por lo que este respaldo no garantiza una instantánea histórica fija.
- Authentication: `gs://microcuotas-dev-591172272146-prod-backups/auth/2026-12-13/predeploy/microcuotas-dev-users.json`, SHA-256 `d0ac8807f9f7f543b782f01ac744f262ed0da52e6943e67a635906147875d2c0`; 11.388 cuentas. Copia descargada de nuevo y hash coincidente.
- Reglas actuales: copia local y en el bucket de respaldos; SHA-256 `2ff0fc9b0e501bd71e8b3f90958068b89c382b695ee833be5f75350bd1e67a7c`.
- Hosting: snapshot público del 2026-12-13, ZIP SHA-256 `56d853648aa519d82548dfe8f0cb901058fd3b986d398afb5e51dbc3940d06f7`.
- Build 4.3.0 del commit `313d2b59c8c592ad19e94156ad5ab974f805ee50`: ZIP SHA-256 `1b5f8c2e955d44896a15ec5cda36286c0eedea6dbb3f4d576e3198a1d407155c`. El bundle JavaScript local es `main.879eab47.js` (SHA-256 `96cf5edd63c5de7f63a6aec11cd098469119f02d44b7460d3088e640a9f40c84`); CSS `main.a24bec25.css` (SHA-256 `b25203c555b19d268704bc3ee136138ae1b33a3162f869caa62e3758a55b0603`). Todavía no coincide con Hostinger.

### Bases históricas

- `formulario-reactjs-f7217` Firestore: `gs://microcuotas-dev-591172272146-prod-backups/legacy-snapshots/2026-12-13/formulario-reactjs-f7217/firestore/formulario-reactjs-f7217-firestore.ndjson.gz`; 29.285 documentos, SHA-256 `5632d0514b83b7b4573223fc858b1a46a6ddfc4bbd5e5bd8cd338bf80f9cb00e`.
- `microcuotas-e86ba` Firestore: `gs://microcuotas-dev-591172272146-prod-backups/legacy-snapshots/2026-12-13/microcuotas-e86ba/firestore/microcuotas-e86ba-firestore.ndjson.gz`; 46 documentos, SHA-256 `87b84eb9f9bdb433fadbef9aa498f740f8b97a692260bb1c190f26aafb27631e`.
- Authentication de ambas fuentes está en prefijos `legacy-snapshots/2026-12-13/<project>/auth/`; sus manifiestos contienen conteos y hashes, no datos personales.
- Firebase Storage de `formulario-reactjs-f7217`: 81 objetos / 147.892.133 bytes en `gs://microcuotas-dev-591172272146-formulario-backups/storage/2026-12-13/formulario-reactjs-f7217.appspot.com/`. El `rsync --checksums-only --dry-run` no encontró diferencias. El bucket tiene Public Access Prevention y acceso uniforme. Los buckets de Storage revisados para `microcuotas-e86ba` estaban vacíos.
- La fuente desplegada `bcraProxy` de `formulario-reactjs-f7217` usa Node.js 20. Se encontraron y copiaron a respaldo privado sus dos ZIP de código fuente disponibles (versiones 11 y 12, 24.141 bytes combinados); sus tamaños, MD5 y CRC32C coinciden entre origen y copia. Después se descargó la fuente activa directamente mediante generateDownloadUrl y se verificó la copia privada.
- La API directa de Cloud Run está deshabilitada. La búsqueda de recursos de Cloud Asset Inventory no devolvió servicios ni trabajos de Cloud Run en los proyectos antiguos.

Los buckets usados para respaldos tienen Public Access Prevention `enforced`, acceso uniforme y retención de borrado suave de 30 días.

## Ensayo de restauración y decisión de migración

Se restauraron las dos copias Firestore históricas en el emulador local aislado `demo-microcuotas-restore`, con reglas de cliente que niegan lecturas y escrituras. No hubo escrituras en Firebase Cloud:

- `microcuotas-e86ba`: 46/46 documentos recuperados y contenido exacto coincidente.
- `formulario-reactjs-f7217`: 29.285/29.285 documentos recuperados y contenido exacto coincidente en las nueve colecciones.

### Recuperación local adicional del 13 de diciembre

| Respaldo | Comprobación | Resultado |
|---|---|---|
| Firestore productivo | Tamaño y MD5 de los 836 objetos, importación nativa con `--seed_from_export` en la interfaz de bucle local con reglas de denegación | Las nueve colecciones coincidieron con la tabla del respaldo, 104.352 documentos |
| Authentication | SHA-256 y tamaño de cada export contra su manifiesto, importación y lectura paginada en estados independientes del emulador | 11.388, 27.227 y 4 cuentas. Cero errores de importación y diferencias en los campos cotejados |
| Storage histórico | Tamaño y MD5 de descarga y lectura posterior en la capa de almacenamiento del emulador | 81 objetos y 147.892.133 bytes recuperados. Se comprobaron nombres y contenido |

Para repetir la verificación de cuentas, instale las dependencias con `npm ci --prefix tests/firestore` y ejecute `node scripts/verify-auth-recovery.cjs EXPORT MANIFIESTO` con las rutas privadas de cada par. El script usa las clases internas de firebase-tools 13.35.1 en memoria, sin abrir puertos. Compara UID, correo, verificación, estado deshabilitado, hash, salt, fechas de creación y última sesión y referencias de proveedor. No imprime cuentas individuales. Los archivos de origen deben mantenerse fuera del repositorio.

El ensayo no valida contraseñas mediante inicios de sesión, configuración de proveedores, permisos de buckets, enlaces de descarga ni una restauración de nube a nube. En Firestore se contrastaron los totales por colección, sin cotejar campo por campo con la base en vivo. Se detuvo el emulador y se retiraron los archivos temporales creados para la prueba.

### Cruce de los respaldos recuperados

Las 14.260 solicitudes históricas y las 8.895 del export de producción tenían CUIL y fecha comparables. No coincidieron IDs de solicitudes entre los orígenes y producción ni pares de CUIL y timestamp con precisión de milisegundo. Tampoco se repitió ese par dentro del conjunto histórico. Las 7.148 referencias de propietario presentes enlazaron con cuentas del respaldo histórico correspondiente. Las dos fuentes antiguas no comparten rutas entre sí.

Los cuatro correos en conflicto corresponden al mismo conjunto en ambas fuentes. Esto exige verificar la titularidad antes de resolver cualquier vinculación. La ausencia de coincidencias exactas no demuestra que los registros deban migrarse. Mantener el archivo separado hasta contar con evidencia de retención, bajas y procedencia por lote.

No se migró ningún documento histórico ni usuario a producción. La ausencia de una ruta no demuestra que una solicitud deba reactivarse; los registros coincidentes, repetidos o ambiguos quedan para revisión manual. Los proyectos históricos no se eliminaron.

## Archivo histórico independiente

Se decidió conservar las solicitudes fuera del circuito operativo. El visor local de Windows no conecta a Firebase, no importa datos a Reportes, no evalúa créditos y no escribe en los índices antifraude. El archivo corresponde a las copias del 13 de diciembre de 2026 y no se sincroniza.

Busque **Microcuotas - Historial** en Inicio. Escriba un nombre, CUIL, teléfono, correo o ID. Puede filtrar por grupo y fechas UTC inclusivas en formato AAAA-MM-DD. Pulse Buscar, seleccione una fila y abra Ver detalle. Limpiar restablece los filtros. La lista muestra iniciales y los últimos cuatro dígitos del CUIL. La ficha contiene información personal y solo debe consultarse en una sesión privada.

Se preservaron las líneas originales de 14.218 y 42 documentos de clientes junto con un único documento adicional de solicitudes. El grupo **Fecha por revisar** separa ese último registro, ordenado por fecha de creación por la discrepancia con su fecha declarada. No debe contarse como solicitud nueva. No se incluyen las colecciones de usuarios, credenciales, cachés ni índices. Las referencias a archivos permanecen en los documentos originales, sin descargar adjuntos ni abrir enlaces.

El archivo cifrado reside en `%LOCALAPPDATA%/Microcuotas/Historial` y requiere el perfil Windows que lo creó. Una sesión con ese mismo perfil puede descifrarlo. Mantener los dos respaldos privados originales para reconstruirlo ante una pérdida del perfil. No copiar datos a Git.

### Verificación y reconstrucción

En Windows con Python 3.12 y Tk, ejecute `python -B scripts/test_historial.py` para probar con datos sintéticos. Para verificar el archivo instalado, ejecute `python -B scripts/historial.py --verify COPIA_FORMULARIO COPIA_MICROCUOTAS` sustituyendo los argumentos por las rutas a los dos NDJSON comprimidos, en ese orden. El verificador comprueba ambos SHA-256 y compara los originales con el contenido descifrado en memoria.

En un perfil nuevo prepare una carpeta privada en la ruta indicada, limitada al usuario. Use el mismo comando con `--build` en lugar de `--verify` y vuelva a verificar. La creación no sobrescribe un archivo existente. El visor abre con `pythonw -B scripts/historial.py` sin argumentos. La copia instalada se llama `Historial.pyw`. El acceso directo puede retirarse sin afectar los respaldos o el sitio.

## QA sintético y cambios de producción

La revisión de producción encontró un bloqueo automático generado por QA, con correo de dominio reservado de prueba, sin identificadores compartidos y con un evento de auditoría. Se revocó a través de `manageBlockedContact`: sus 7 índices exclusivos se retiraron, el registro quedó inactivo y el evento se conservó. No quedan bloqueos activos de las marcas de QA conocidas.

## Revisión de baja del 13 de diciembre de 2026

No se solicitó la baja de ningún proyecto. Las lecturas de inventario se hicieron sobre las fuentes originales. Solo se añadieron respaldos en el almacenamiento privado de producción, sin reemplazar objetos existentes.

### Dependencias de la aplicación

Se comprobó la distribución 4.3.4 de la revisión `26ffbcf` en la web. El paquete identifica la aplicación web de producción, sin coincidencias con los identificadores de las aplicaciones antiguas. Las cinco funciones activas de producción no tenían referencias a los dos proyectos en los archivos de código y configuración inspeccionados ni en las variables de servicio. Se revisaron alias, configuración de compilación, flujos de GitHub, dominios y políticas IAM visibles. No se detectaron vínculos operativos entre proyectos. Esto no descarta consumidores externos, referencias por identificadores diferentes ni clientes antiguos.

### Evidencia por proyecto

| Control | microcuotas-e86ba | formulario-reactjs-f7217 |
|---|---|---|
| Firestore | 46 documentos en las colecciones inventariadas | 29.285 documentos en las colecciones inventariadas |
| Authentication | 4 UID coincidentes con el respaldo | 27.227 UID coincidentes con el respaldo |
| Realtime Database | Una instancia activa con siete valores raíz | Una instancia activa vacía |
| Hosting | Sin publicación ni dominio propio asociado | Publicación con nueve archivos y una ruta a la función antigua, sin dominio propio asociado |
| Cloud Functions | Ninguna | Una función activa sin ejecuciones registradas en 90 días |
| Decisión | Mantener activo hasta identificar las consultas de configuración | Conservar hasta aclarar el tráfico y los consumidores antiguos |

No se observaron escrituras ni eliminaciones de Firestore en los últimos 30 días en las métricas consultadas. Las lecturas observadas se concentran en la fecha del inventario. Hosting registró transferencia en varios días del período solo en el segundo proyecto. El tráfico por sí solo no permite identificar usuarios ni diferenciar solicitudes automatizadas. La portada histórica no carga el paquete de la aplicación actual.

### Recuperación y condiciones previas

Se corrigió el inventario previo de Realtime Database. Se copiaron datos y reglas de ambas instancias y se verificó la descarga con SHA-256. El emulador local aceptó las reglas y reprodujo el contenido de cada copia. Se respaldaron además las reglas publicadas de Firestore y Storage. El prefijo privado de cada proyecto contiene el manifiesto retirement-inventory.json. Se guardó una copia de los nueve archivos públicos de Hosting y su configuración. La copia de Storage independiente coincide en nombre, tamaño y MD5 para los 81 objetos. Las 144 referencias de las solicitudes apuntan a 68 objetos distintos incluidos en esa copia. Los enlaces originales dependen del bucket antiguo y perderían su destino al retirarlo. El visor local no los utiliza.

Antes de cada baja, confirmar el uso de los datos y la ausencia de clientes externos, repetir el cotejo de cambios y respaldar cualquier diferencia. Mantener el historial fuera del circuito operativo y las cuentas con UID distintos separadas. Obtener autorización final específica por proyecto. Tras la primera baja, verificar formulario, acceso, Reportes y funciones de producción antes de considerar la segunda. Conservar los respaldos independientes. La [recuperación del proyecto en Google Cloud](https://docs.cloud.google.com/resource-manager/docs/delete-restore-projects) tiene límites y no garantiza recuperar todos los recursos.

### Comprobación adicional de consumidores externos

Se mantienen los dos proyectos. El cotejo de microcuotas-e86ba confirmó el contenido de los 46 documentos, las cuatro cuentas en los campos del export, los datos y las reglas de Realtime Database y los nueve objetos del inventario de recuperación. No se observaron escrituras o eliminaciones en Firestore ni tráfico de Hosting en los 90 días revisados. La actividad de lectura de datos fue compatible con el inventario. No se encontraron identificadores antiguos en el código de la aplicación, el paquete de distribución o los 23 scripts revisados de la web principal.

Para comparar las peticiones GetProjectConfig de los últimos 180 días, ejecute `python -B scripts/compare-config-traffic.py` con Python 3.12 y una sesión de gcloud autorizada para consultar Monitoring. La herramienta compara los finales de intervalos de las métricas, sin mostrar claves ni datos de usuarios. Las cuatro consultas del proyecto coincidieron dentro de un minuto con actividad equivalente de los otros dos. No se identificó al consumidor en los registros de las cuatro ventanas. Los permisos disponibles tampoco permitieron leer los informes de Analytics. El patrón temporal no permite atribuir las consultas.

Formulario presentó transferencias en 31 días de los 90 revisados, incluidas comprobaciones propias. No se identificaron los solicitantes a partir de los registros disponibles. Se verificó un índice privado de las 144 referencias de adjuntos de 48 solicitudes contra las 68 generaciones de objeto correspondientes. El índice no contiene direcciones de descarga ni tokens. La recuperación independiente no redirige los enlaces antiguos.

La verificación funcional posterior a la revisión, sin baja de proyectos, confirmó el formulario hasta CUIL a 390 y 1600 píxeles, ambas sesiones de QA, los controles de acceso, los reportes, los bloqueos y la lectura de Opciones. Se eliminaron los registros y cuentas sintéticos y se conservó la auditoría.

### Atribución y observación del Hosting

Se comparó la etiqueta de credencial de cada intervalo con el identificador de clave registrado para su propia aplicación web. Los cuatro intervalos coincidieron en los tres proyectos, cada uno con su propia clave. Las doce respuestas fueron HTTPS 200. Las métricas agrupan solicitudes por intervalos. Sus fechas de cierre no permiten inferir el orden exacto de las llamadas. La coincidencia no identifica a una persona ni prueba que una clave se usara desde el sitio registrado.

En la ventana de 90 días revisada el 13 de diciembre, ninguno de los cuatro intervalos tuvo transferencias de Hosting de Formulario a cinco minutos o menos. La actividad periódica se concentró en el dominio firebaseapp.com. Se observaron 18 intervalos de 38.357 bytes en 17 fechas con separaciones de cinco días de calendario y siete de 1.166 bytes en otras tantas fechas, con separaciones de 12 o 13 días. El dominio web.app tuvo transferencias en tres fechas, incluidas comprobaciones propias. Un intervalo con bytes transferidos no equivale a una visita. Las cifras no demuestran el origen ni el contenido descargado.

Se habilitó el registro de solicitudes únicamente para el Hosting de Formulario, con facturación ya activa. Se verificó el campo cloudLoggingEnabled en los tres sitios. Se mantuvo inactivo en e86ba y en producción. La integración no reconstruye solicitudes históricas. Las peticiones directas a otros servicios, como Identity Toolkit, pueden no pasar por Hosting.

- Con la sesión autorizada de gcloud, ejecute `python -B scripts/compare-config-traffic.py` para contrastar la actividad de configuración con las transferencias por dominio. Use `python -B scripts/hosting-traffic.py` para revisar los registros nuevos por hora UTC, dominio, clase de cliente, tipo de ruta y respuesta. Un navegador o robot puede declarar un agente distinto del real.
- `python -B scripts/test_traffic.py` valida agrupación y privacidad con ejemplos sintéticos. Los scripts de consulta no imprimen direcciones IP, nombres de usuario, URL completas ni identificadores de credenciales. Los registros de origen pueden contener información personal y se deben consultar solo con acceso autorizado.
- Revise el consumo y desactive la exportación desde la integración de Cloud Logging en Firebase cuando deje de ser necesaria. [Registro de solicitudes de Firebase Hosting](https://firebase.google.com/docs/hosting/web-request-logs-and-metrics).

### Acceso a Analytics

Cada proyecto tiene una propiedad GA4 vinculada, con un flujo por propiedad. La identidad de Cloud dispone de los permisos de análisis en Firebase. La sesión de consola usada para las consultas de API devolvió ACCESS_TOKEN_SCOPE_INSUFFICIENT. Para una revisión manual, abrir Analytics con la cuenta del proyecto y comparar en cada propiedad el nombre de host, los eventos y los usuarios activos en las fechas relevantes. Verificar la zona horaria de la propiedad antes de comparar con UTC. Para automatizar lecturas se requiere [autorización OAuth de Analytics](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport) y acceso efectivo a cada propiedad. Si no aparece la propiedad, comprobar los [permisos heredados de Firebase](https://support.google.com/analytics/answer/9305587) antes de conceder permisos adicionales. GA4 no cubre necesariamente las llamadas al servicio de identidad.
