# Pruebas del formulario y BCRA

## Recorrido aislado de 4.3.4

El 13 de diciembre de 2026 se ejecutaron 18 casos en Chrome con el paquete de Actions 49132937752, fuente `26ffbcf`. Se verificaron los hashes del manifiesto antes de cargar el paquete. El navegador sirve los archivos locales con el origen del sitio, intercepta todas las peticiones y descarta las que no están previstas. Los datos son sintéticos. Las respuestas del BCRA, la consulta vacía de Firestore y el envío a submitSolicitud son simulados. No se crean cuentas ni se guardan solicitudes. Ningún código de prueba se incluye en el sitio.

Desde la raíz, con Chrome instalado y el artefacto de confianza extraído sin conversión de saltos de línea, ejecute

    npm ci --prefix tests/production
    node tests/production/flow-offline.mjs artifacts/staging/gh49132937752-lf

Las capturas quedan en `artifacts/qa/flow-*` fuera de Git. La prueba usa un contexto nuevo por caso. Si cambia el transporte Listen de Firestore, revise la simulación antes de interpretar un fallo de navegación.

| Caso | Resultado comprobado a 390×844 y 1600×940 |
|---|---|
| Situación normal | Paso 5, preaprobación, estado interno aceptada, evento de conversión único y texto del enlace a WhatsApp |
| Mora actual o histórica | Dos rechazos con códigos diferenciados |
| Sin productos o exceso de entidades | Dos rechazos con códigos diferenciados |
| Historial de hace 15 meses | Rechazo por falta de datos recientes |
| Falta el historial, falta la consulta actual o fallan ambas | Tres resultados pendientes con indicadores de verificación diferenciados, sin conversión ni enlace de continuación, con regreso al inicio |

Se comprobó un único envío simulado por caso. El aviso de titularidad aparece antes de ambos campos. La casilla habilita el envío y volver a desmarcarla lo impide. Las fechas de evaluación se calculan en cada ejecución.

## Límites

El recorrido no certifica disponibilidad del proxy, respuestas externas ni persistencia real. Para la aceptación con servicios reales se necesitan casos de prueba autorizados que no involucren datos de clientes ni generen contactos comerciales. Mantener separada la prueba de errores y reintentos de `src/pages/__tests__/Paso4.bcra-fetch.test.jsx`.
