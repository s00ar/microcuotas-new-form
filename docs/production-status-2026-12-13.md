# Estado de producción — 2026-12-13

## Entorno y despliegues

- Producción Firebase: `microcuotas-dev` (Microcuotas-Dev). `default` y `prod` apuntan a ese único Project ID.
- El sitio `https://app.microcuotas.com.ar` se sirve desde Hostinger.
- `bcraProxy`, `submitSolicitud`, `manageBlockedContact`, `listBlockedContacts` y `blockSolicitudesFromReport` están desplegadas en `microcuotas-dev`, región `us-central1`, Node.js 22.
- `blockSolicitudesFromReport`, `manageBlockedContact` y `listBlockedContacts` fueron desplegadas y probadas con datos sintéticos. `submitSolicitud` sigue siendo la versión previa.
- El bundle de Hostinger no coincide con el build local y no incluye `titularidadConfirmada` ni `blockSolicitudesFromReport`. No se desplegaron `submitSolicitud` actualizado ni las reglas nuevas: antes hay que publicar el frontend compatible.
- No se encontró un mecanismo ni credencial de despliegue de Hostinger disponible en esta sesión. El build estático se preparó y respaldó; el sitio público no se declara actualizado.
- `syncSolicitudToClientify` no se desplegó porque no existe el secreto `CLIENTIFY_API_KEY` en Secret Manager de producción.

## Cumplimiento funcional

| Requerimiento | Estado | Evidencia local y prueba | Producción / pendiente |
|---|---|---|---|
| Bloqueo permanente por CUIL, nombre, teléfono y correo hasta revocación administrativa | Implementado y verificado en producción | `functions/identity.js` (`manageBlockedContact`, `listBlockedContacts`); prueba productiva sintética de alta, listado, edición, revocación e índices | Alta, edición y revocación pasaron; ningún contacto sintético quedó activo |
| Detectar distintos CUIL que comparten identificadores | Implementado en Functions | `functions/identity.js`, `functions/services/conflictReason.js`; pruebas unitarias, integración y QA antifraude | El flujo de rechazo y propagación se probó con sintéticos; faltan recorridos E2E visuales |
| Bloquear desde Reportes y conservar la solicitud original | Función desplegada y verificada; interfaz pendiente de despliegue | `src/pages/Report.jsx`; `functions/identity.js` (`blockSolicitudesFromReport`); pruebas de idempotencia, atomicidad, permisos y preservación | Callable productiva pasó bloqueo masivo, idempotencia y fallo atómico; el bundle publicado aún no contiene la acción nueva |
| Edad 30–70 inclusive, con cumpleaños y años bisiestos | Implementado localmente; pendiente de despliegue | `src/utils/age.js`, `functions/services/age.js`; 29/30/31/69/70/71, fecha imposible, cumpleaños y 29 de febrero | La prueba productiva halló el defecto vigente: acepta 29 y 71; acepta 30, 31, 69 y 70. No publicar el backend nuevo antes del frontend |
| Aviso antes de pedir teléfono y correo | Implementado localmente; pendiente de despliegue y validación visual | `src/pages/ClientForm.jsx`; prueba de titularidad en `Paso5.test.jsx` | No aparece en el bundle público actual; validar escritorio y móvil después de publicar |
| Confirmación de titularidad y rechazo antifraude seguro | Implementado localmente; pendiente de despliegue | `src/pages/ClientForm.jsx`, `functions/identity.js`; las pruebas de integración rechazan confirmación ausente e identidades inconsistentes | La Function productiva aún no exige la confirmación; requiere publicar frontend y Functions en secuencia coordinada |
| Tratamiento formal de usted | Implementado en textos del frontend local | Búsqueda de expresiones informales en `src` sin coincidencias de interfaz | Pendiente de publicación y revisión visual integral |
| Eliminar «Hola» y usar «CUIL» donde corresponde | Implementado en interfaz local; no quedan coincidencias «Hola»/«DNI» en `src` | Búsqueda de textos de interfaz; los nombres de campos y contratos técnicos se preservan | Pendiente de publicación y validación visual |
| Conservar fecha original del bloqueo | Implementado y verificado en producción | `functions/identity.js`; prueba de edición conserva `eventAt` | Pasó en QA productivo; también se registra fecha de actualización |
| «Agregar bloqueo» como desplegable | Implementado localmente; pendiente de despliegue y validación visual | `src/pages/BlockedContacts.jsx` contiene `<details>/<summary>` | El sitio público aún muestra la versión anterior |
| Mostrar motivo, tipo, identificadores y origen del bloqueo | Implementado en backend; UI local preparada | `functions/identity.js`, `functions/services/conflictReason.js`, `src/pages/BlockedContacts.jsx` | Motivo y origen se comprobaron en bloqueos sintéticos; revisar presentación visual tras publicación |
| Operaciones antifraude transaccionales y reglas restrictivas | Implementado localmente; reglas pendientes de despliegue | `functions/identity.js`, `firestore.rules`; 5 pruebas de integración transaccional y 14 pruebas de reglas | Callable productiva probó atomicidad e idempotencia. Reglas nuevas no se desplegaron junto con el frontend incompatible |

## Resultado de pruebas

- Frontend: 19 suites, 106/106 pruebas aprobadas.
- Cloud Functions: 25/25 pruebas unitarias aprobadas; 5 pruebas que requieren emulador se ejecutaron aparte y aprobaron 5/5.
- Firestore Rules Emulator: 14/14 pruebas aprobadas en `demo-microcuotas`.
- Build de producción React: completado. Permanecen avisos ESLint existentes y aviso de datos Browserslist antiguos.
- QA productivo de bloqueo manual: alta/listado para los cuatro identificadores, edición sin modificar la fecha original, actualización de índices, revocación y limpieza; aprobado.
- QA productivo de Reportes: bloqueo masivo, solicitud original preservada, identificadores propagados, motivo/fecha/origen, listado, idempotencia, fallo atómico, anónimo denegado y rol `user` denegado; aprobado. El rol `report` no pudo probarse porque su perfil no tiene cuenta Authentication vigente.
- QA productivo de edad: 29 y 71 fueron aceptadas por la versión desplegada; 30, 31, 69 y 70 fueron aceptadas. El script eliminó solicitudes e índices sintéticos y verificó la limpieza.
- No se completó el E2E visual de todos los flujos, responsive, CSV, BCRA/WhatsApp ni Clientify. No hubo sesión de navegador funcional ni acceso de despliegue a Hostinger. Clientify además depende del secreto ausente.

## Consolidación y respaldos

Se generaron copias privadas en buckets con Public Access Prevention aplicado. Se verificaron los hashes de los paquetes y exportaciones disponibles; no se ejecutó una restauración de extremo a extremo en un proyecto de recuperación independiente.

| Recurso | Producción | `formulario-reactjs-f7217` | `microcuotas-e86ba` |
|---|---:|---:|---:|
| Firestore | 104.317 documentos / 9 colecciones raíz | 29.285 / 9 | 46 / 2 |
| Authentication | 11.387 cuentas | 27.227 | 4 |
| Firebase Storage de la app | Sin bucket de Storage de la app | 81 objetos respaldados | Buckets revisados: vacíos |
| Realtime Database | Sin instancias | Sin instancias | Sin instancias |

- `formulario-reactjs-f7217`: hay 29.181 rutas Firestore exclusivas de origen. En las 104 rutas compartidas, producción tiene la versión más reciente; no hay documentos compartidos más nuevos en el origen.
- `microcuotas-e86ba`: hay 45 rutas exclusivas de origen. El único documento compartido es más reciente en producción.
- Auth: no hay UIDs comunes entre producción y cada proyecto antiguo; se detectaron 4 colisiones de correo con UIDs distintos en cada comparación.
- No se migraron los registros exclusivos de origen porque no hay evidencia suficiente para distinguir datos faltantes de solicitudes eliminadas intencionalmente. No se modificaron usuarios, roles, solicitudes ni bloqueos productivos.
- Los respaldos de Firestore/Auth/Storage y las copias del sitio/build se encuentran en los buckets privados de respaldo del proyecto productivo. El export REST de Firestore de `microcuotas-e86ba` está comprimido, inventariado y con SHA-256 verificado.
- Los proyectos antiguos no se eliminaron. La consolidación conserva conflictos sin resolver y la recuperación no fue ensayada en un entorno independiente; no corresponde solicitar todavía una eliminación irreversible.

## Roles, seguridad y dependencias

- Auditoría productiva: 11 documentos `users`, 7 UIDs distintos, 4 documentos con ID de documento distinto al UID y ninguna colisión de rol entre documentos. El perfil `report` encontrado no tiene usuario Authentication vigente. No se normalizaron perfiles automáticamente.
- `CLIENTIFY_API_KEY` no está configurada en Secret Manager. No registrar ni compartir su valor cuando se aprovisione.
- `.firebaserc` no conserva alias activos para proyectos antiguos. Las únicas referencias restantes a los IDs antiguos están en scripts de respaldo, comparación o simulación de solo lectura.
- El wrapper de despliegue fuerza `microcuotas-dev`. `submitSolicitud` y Firestore Rules requieren que el manifiesto del build coincida con los bundles publicados; Firebase Hosting queda bloqueado porque el frontend productivo reside en Hostinger.

## Pendientes que bloquean la finalización

1. Proveer acceso de publicación a Hostinger o habilitar el mecanismo de despliegue existente.
2. Publicar y comparar los hashes del artefacto con `https://app.microcuotas.com.ar`.
3. Desplegar `submitSolicitud` y las reglas después de que el gate confirme paridad frontend/backend.
4. Probar visualmente todos los flujos y los roles `admin`/`report`, incluyendo móvil, CSV, WhatsApp y BCRA.
5. Resolver la cuenta Authentication del rol `report` y el secreto de Clientify si esa integración sigue siendo productiva.
6. Documentar resolución de los registros exclusivos/colisiones; solicitar autorización de eliminación de los proyectos antiguos únicamente después de verificar consolidación y recuperación.
