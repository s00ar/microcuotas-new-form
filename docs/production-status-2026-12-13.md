# Estado de producción — 2026-12-13

## Entorno y despliegues

- Producción Firebase: `microcuotas-dev` (Microcuotas-Dev). `default` y `prod` apuntan a ese único Project ID.
- El sitio `https://app.microcuotas.com.ar` se sirve desde Hostinger.
- `bcraProxy`, `submitSolicitud`, `manageBlockedContact`, `listBlockedContacts` y `blockSolicitudesFromReport` están desplegadas en `microcuotas-dev`, región `us-central1`, Node.js 22.
- `blockSolicitudesFromReport`, `manageBlockedContact` y `listBlockedContacts` fueron desplegadas y probadas con datos sintéticos. `submitSolicitud` sigue siendo la versión previa.
- El bundle de Hostinger no coincide con el build local y no incluye `titularidadConfirmada` ni `blockSolicitudesFromReport`. No se desplegaron `submitSolicitud` actualizado ni las reglas nuevas: antes hay que publicar el frontend compatible.
- El perfil de FileZilla `Microcuotas` usa FTPS explícito. El certificado del servidor cambió; su huella nueva se comunicó al usuario para validación manual. No se enviarán credenciales ni se publicará hasta que confirme que FileZilla aceptó esa huella exacta y conectó. No se desactivará la validación TLS.
- El artefacto estático 4.3.0 se preparó y respaldó, pero el sitio público no se declara actualizado. El despliegue de `submitSolicitud` y las reglas está bloqueado hasta publicar el bundle compatible.
- `syncSolicitudToClientify` no se desplegó porque no existe el secreto `CLIENTIFY_API_KEY` en Secret Manager de producción.

## Cumplimiento funcional

| Requerimiento | Estado | Evidencia local y prueba | Producción / pendiente |
|---|---|---|---|
| Bloqueo permanente por CUIL, nombre, teléfono y correo hasta revocación administrativa | Implementado y verificado en producción | `functions/identity.js` (`manageBlockedContact`, `listBlockedContacts`); prueba productiva sintética de alta, listado, edición, revocación e índices | Alta, edición y revocación pasaron; ningún contacto sintético quedó activo |
| Detectar distintos CUIL que comparten identificadores | Implementado en Functions | `functions/identity.js`, `functions/services/conflictReason.js`; pruebas unitarias, integración y QA antifraude | El flujo de rechazo y propagación se probó con sintéticos; faltan recorridos E2E visuales |
| Bloquear desde Reportes y conservar la solicitud original | Función desplegada y verificada; interfaz pendiente de despliegue | `src/pages/Report.jsx`; `functions/identity.js` (`blockSolicitudesFromReport`); pruebas de idempotencia, atomicidad, permisos y preservación | Callable productiva pasó bloqueo masivo, idempotencia y fallo atómico; el bundle publicado aún no contiene la acción nueva |
| Edad 30–70 inclusive, con cumpleaños y años bisiestos | Implementado localmente; pendiente de despliegue | `src/utils/age.js`, `functions/services/age.js`; unitarias cubren 29/30/31/69/70/71, fecha imposible, cumpleaños y 29 de febrero | En la UI pública se probó sin enviar solicitudes: 29 rechazado, 30 aceptado y 71 aceptado. La callable productiva actual también acepta 29 y 71. El nuevo backend y las reglas no se publicarán hasta cargar el frontend compatible |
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
- Cloud Functions: 30/30 pruebas aprobadas con Firestore Emulator activo, incluidas transacciones, concurrencia, límites de edad y permisos.
- Firestore Rules Emulator: 14/14 pruebas aprobadas en `demo-microcuotas`.
- Build de producción React: completado. Permanecen avisos ESLint existentes y aviso de datos Browserslist antiguos.
- QA productivo de bloqueo manual: alta/listado para los cuatro identificadores, edición sin modificar la fecha original, actualización de índices, revocación y limpieza; aprobado.
- QA productivo de Reportes: bloqueo masivo, solicitud original preservada, identificadores propagados, motivo/fecha/origen, listado, idempotencia, fallo atómico, anónimo denegado y rol `user` denegado; aprobado. Hay un perfil `report` en Firestore, pero no se verificó una cuenta Authentication vigente asociada; el flujo de interfaz con ese rol permanece pendiente.
- QA productivo de edad: en API, 29 y 71 fueron aceptadas por la versión desplegada; 30, 31, 69 y 70 también fueron aceptadas. En la UI pública se recorrió el inicio y Paso 2 con fechas sintéticas sin enviar una solicitud: 29 se rechazó, 30 y 71 avanzaron a Paso 3. No se crearon solicitudes ni índices con ese recorrido.
- QA visual BrowserAct: el sitio abrió en el perfil QA en escritorio (captura local 1920×1080); se confirmaron los bundles públicos `main.9ef7c438.js` y `main.0be6138e.css`. El CTA de WhatsApp todavía usa «Gestioná» y «Hola». La versión del pie dice 4.3.0, pero no coincide con los bundles del release 4.3.0.
- No se completó el E2E visual de los pasos con CUIL/contacto, admin/reportes, móvil, CSV, BCRA/WhatsApp ni Clientify. La pantalla administrativa requiere autenticación y no había sesión QA autenticada; el rol `report` sigue sin asociación autenticada verificada. El despliegue Hostinger sigue pendiente de confirmación de la huella FTPS.

## Consolidación y respaldos

Se generaron copias privadas en buckets con Public Access Prevention aplicado. Se verificaron hashes y se ensayó la recuperación de los dos exports históricos de Firestore en un emulador local aislado. No se ejecutó una restauración de nube a nube ni se restauraron Authentication, Storage o el export productivo en un proyecto independiente.

| Recurso | Producción | `formulario-reactjs-f7217` | `microcuotas-e86ba` |
|---|---:|---:|---:|
| Firestore | 104.352 documentos / 9 colecciones raíz | 29.285 / 9 | 46 / 2 |
| Authentication | 11.388 cuentas | 27.227 | 4 |
| Firebase Storage de la app | Sin bucket de Storage de la app | 81 objetos respaldados | Buckets revisados: vacíos |
| Realtime Database | Sin instancias | Sin instancias | Sin instancias |

- `formulario-reactjs-f7217`: hay 29.181 rutas Firestore exclusivas de origen. En las 104 rutas compartidas, producción tiene la versión más reciente; no hay documentos compartidos más nuevos en el origen.
- `microcuotas-e86ba`: hay 45 rutas exclusivas de origen. El único documento compartido es más reciente en producción.
- Auth: no hay UIDs comunes entre producción y cada proyecto antiguo; se detectaron 4 colisiones de correo con UIDs distintos en cada comparación.
- No se migraron registros históricos ni se copiaron usuarios o roles: la evidencia no permite distinguir datos faltantes de solicitudes eliminadas intencionalmente. La única limpieza productiva fue revocar un bloqueo sintético de QA y retirar sus índices, conservando el evento de auditoría.
- Los respaldos de Firestore/Auth/Storage y las copias del sitio/build se encuentran en buckets privados; rutas y SHA-256 están en [el informe de reconciliación](data-reconciliation-2026-12-13.md). Los exports Firestore de ambas fuentes históricas se restauraron con coincidencia exacta de contenido en el emulador aislado.
- No se migraron datos históricos: la evidencia no permite distinguir con certeza las solicitudes nunca migradas de eliminaciones intencionales, registros de prueba o históricos. Las colisiones de identidad y candidatos a duplicado quedan para revisión manual.
- Los proyectos antiguos no se eliminaron. La restauración aislada cubrió Firestore histórico, pero no Authentication, Storage ni el export productivo. Cloud Run tampoco se pudo inventariar porque su API está deshabilitada en los proyectos antiguos. Aún no corresponde solicitar una eliminación irreversible.

## Roles, seguridad y dependencias

- Auditoría productiva: 11 documentos `users`, con 8 perfiles `admin`, 2 `user` y 1 `report`; 7 UIDs distintos, 4 documentos con ID distinto al UID y ninguna colisión de rol entre documentos. El perfil `report` no se asoció a una cuenta Authentication vigente durante la prueba. No se normalizaron perfiles automáticamente.
- La integración Clientify tiene código local, pero no está desplegada ni forma parte del flujo productivo activo observado. `CLIENTIFY_API_KEY` no está configurada en Secret Manager. Si el cliente confirma que la integración debe activarse, incorpore el secreto con `firebase functions:secrets:set CLIENTIFY_API_KEY --project microcuotas-dev` desde un terminal autenticado, configure los campos requeridos y agregue `syncSolicitudToClientify` al allowlist del wrapper. No registrar ni compartir el valor del secreto.
- `.firebaserc` no conserva alias activos para proyectos antiguos. Las únicas referencias restantes a los IDs antiguos están en scripts de respaldo, comparación o simulación de solo lectura.
- El wrapper de despliegue fuerza `microcuotas-dev`. `submitSolicitud` y Firestore Rules requieren que el manifiesto del build coincida con los bundles publicados; Firebase Hosting queda bloqueado porque el frontend productivo reside en Hostinger.

## Pendientes que bloquean la finalización

1. Confirmar en FileZilla la huella FTPS nueva exacta y avisar cuando haya conectado; luego publicar el artefacto por FTPS verificado. El preflight de solo validación se detiene ahora porque el sitio público referencia hashes/nombres de bundle anteriores.
2. Comparar hashes del bundle publicado con `https://app.microcuotas.com.ar`.
3. Desplegar `submitSolicitud` y las reglas después de que el gate confirme paridad frontend/backend.
4. Probar visualmente todos los flujos y los roles `admin`/`report`, incluyendo móvil, CSV, WhatsApp y BCRA. Crear una cuenta temporal `report` solo si no existe una cuenta QA autenticable y retirarla al terminar, conservando el rastro permitido.
5. Confirmar si Clientify es parte del flujo productivo vigente; su configuración queda aislada y no bloquea la publicación principal.
6. Documentar la resolución manual de los registros exclusivos/colisiones y solicitar autorización de eliminación de los proyectos antiguos únicamente después de cerrar las limitaciones de recuperación e inventario.

## Corrección BCRA local posterior al artefacto 4.3.0

- La versión fuente es ahora 4.3.1. Se corrigieron los escenarios sintéticos determinísticos para que el flujo evalúe la respuesta mock real en vez de convertir todos los rechazos en «muchos productos activos». Los períodos mock se calculan respecto de la fecha actual para que mora activa e histórica sigan dentro de la ventana de 12 meses.
- El escenario sin períodos actuales ni históricos se clasifica como `bcra_sin_productos`. Las pruebas cubren CUIL sintéticos 20303948092–20303948095 y comprueban que no se llamen servicios externos.
- Verificación local: frontend 19 suites / 110 pruebas; Functions 30/30 con Firestore Emulator; reglas 14/14; build de producción 4.3.1 completado. El build sigue mostrando advertencias ESLint preexistentes en `Header-Loged.jsx`, `Register.jsx`, `Report.jsx` y `solicitudes.js`; con `CI=true` esas advertencias hacen fallar el build.
- El build 4.3.1 genera `main.b2685741.js` y `main.a24bec25.css`. Está empaquetado en un ZIP local con manifiesto verificado, pero no publicado; producción aún sirve `main.9ef7c438.js` / `main.0be6138e.css`. El artefacto 4.3.0 existente no incluye esta corrección.
- Sin escrituras productivas ni despliegues nuevos en esta etapa. La publicación y el despliegue backend continúan bloqueados hasta la confirmación de conexión FTPS con la huella exacta y la validación del manifiesto contra el bundle publicado.
