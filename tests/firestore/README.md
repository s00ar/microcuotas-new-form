# Pruebas de perfiles y reglas

Desde esta carpeta, ejecutar `npm ci` y `npm test`. Requiere Java para el emulador de Firestore. Se utiliza exclusivamente el proyecto ficticio `demo-microcuotas`, sin acceder a datos reales.

La creacion de perfiles nuevos solo acepta el rol `user`. Los roles privilegiados se asignan mediante herramientas de confianza, por ejemplo `scripts/set-firestore-user-role.ps1`, no mediante escrituras del cliente.

La migracion de un perfil legacy indica `legacyProfileId`. Las reglas verifican que ese documento ya existe, pertenece al mismo UID y contiene exactamente el rol solicitado. No se modifica el perfil fuente. Los perfiles canonicos existentes se leen y se devuelven sin escribirlos.

Estos tests verifican creacion segura, rechazo de referencias falsas y conservacion de datos y permisos para perfiles canonicos y legacy con roles `admin`, `report` y `user`.

Validacion realizada: 8 pruebas de reglas aprobadas en el emulador y 83 pruebas del frontend aprobadas (17 suites). No se escribieron datos en Firebase real.

Despliegue: publicar primero el frontend que envia `legacyProfileId` y despues las reglas. Una version anterior del frontend no envia esa referencia y no puede migrar perfiles privilegiados con las reglas nuevas. No borrar ni recrear perfiles existentes. No se ha realizado el despliegue desde este cambio.
