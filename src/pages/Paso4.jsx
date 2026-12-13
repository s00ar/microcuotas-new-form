import "../css/Pasos.css";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Banner from "../components/Header";
import LottieAnim from "../components/LottieAnim";
import { FaCheckSquare } from "react-icons/fa";
import { saveRechazo, mapReasonToResultado } from "../services/solicitudes";
import { useGlobalLoadingEffect } from "../components/GlobalLoadingProvider";

const formatDate = (value) => {
  if (!value) {
    return "";
  }
  if (typeof value === "string" && value.includes("-")) {
    const parts = value.split("-");
    if (parts.length === 3) {
      return `${parts[2]}-${parts[1]}-${parts[0]}`;
    }
  }
  try {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      const day = String(date.getDate()).padStart(2, "0");
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const year = String(date.getFullYear());
      return `${day}-${month}-${year}`;
    }
  } catch (err) {
    console.warn("Paso4.formatDate error", err);
  }
  return String(value);
};

const formatCuil = (value) => {
  if (!value) {
    return "";
  }
  const digits = String(value).replace(/[^0-9]/g, "");
  if (digits.length !== 11) {
    return String(value);
  }
  return `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits.slice(10)}`;
};

const extractName = (payload) => {
  if (!payload) {
    return "";
  }
  if (typeof payload === "string") {
    return payload;
  }

  const direct =
    payload.denominacion ||
    payload.razonSocial ||
    payload.razon_social ||
    payload.nombreCompleto ||
    payload.nombre_completo;
  if (direct) {
    return direct;
  }

  if (payload.nombre && payload.apellido) {
    return `${payload.nombre} ${payload.apellido}`.trim();
  }
  if (payload.nombre) {
    return payload.nombre;
  }
  if (payload.apellido) {
    return payload.apellido;
  }

  if (payload.results?.denominacion) {
    return payload.results.denominacion;
  }

  const nestedCandidates = [
    payload.results,
    payload.result,
    payload.resultado,
    payload.persona,
    Array.isArray(payload.personas) ? payload.personas[0] : null,
    payload.cliente,
    payload.deudor,
    payload.sujeto,
    payload.data,
  ];

  for (const candidate of nestedCandidates) {
    const nestedName = extractName(candidate);
    if (nestedName) {
      return nestedName;
    }
  }

  return "";
};

const buildPeriod = (periodo, entidades) => ({
  periodo,
  entidades: entidades.map(({ entidad, situacion }) => ({
    entidad,
    situacion,
  })),
});

const buildCurrentPeriod = () => {
  const now = new Date();
  return String(now.getFullYear() * 100 + now.getMonth() + 1);
};

const rejectionMessages = {
  tooManyActive:
    "Lamentablemente, su solicitud de préstamo personal fue rechazada porque el BCRA registra muchos productos activos.",
  activeMora:
    "Lamentablemente, su solicitud de préstamo personal fue rechazada porque el BCRA registra mora activa con alguna entidad.",
  historicalMora:
    "Lamentablemente, su solicitud de préstamo personal fue rechazada porque el BCRA registra atrasos recientes.",
  missingData:
    "No pudimos validar la información del BCRA. Reintente la consulta o verifique el CUIL/CUIT. Si tiene consultas, llame al 11 4268 1704 de lunes a viernes de 9:30 a 17:30 y sábados de 9:30 a 13:00.",
  noProducts:
    "No pudimos continuar porque el BCRA no registra productos históricos asociados a este CUIL/CUIT. Verifique los datos o comuníquese con nosotros para recibir asistencia.",
};

const BCRA_MISSING_DATA_SHORT = "No pudimos validar la informacion del BCRA";

const normalizePeriodValue = (value) => {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
};

const getBcraHistoricalPeriodRange = (referenceDate = new Date()) => {
  const endYear = referenceDate.getFullYear();
  const endMonth = referenceDate.getMonth() + 1;
  const startDate = new Date(endYear, endMonth - 12, 1);

  return {
    start: startDate.getFullYear() * 100 + startDate.getMonth() + 1,
    end: endYear * 100 + endMonth,
  };
};

const isValidBcraPeriod = (period) => {
  const normalized = normalizePeriodValue(period);
  const month = normalized % 100;
  return normalized >= 100001 && month >= 1 && month <= 12;
};

const filterRecentBcraPeriods = (periods, referenceDate) => {
  const { start, end } = getBcraHistoricalPeriodRange(referenceDate);
  return periods.filter((period) => {
    if (!isValidBcraPeriod(period?.periodo)) {
      return false;
    }
    const normalized = normalizePeriodValue(period.periodo);
    return normalized >= start && normalized <= end;
  });
};

const normalizeSituacionValue = (value) => {
  if (value === null || value === undefined) {
    return 0;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value === "object") {
    if (value === null) {
      return 0;
    }
    if ("codigo" in value) {
      return normalizeSituacionValue(value.codigo);
    }
    if ("code" in value) {
      return normalizeSituacionValue(value.code);
    }
    if ("valor" in value) {
      return normalizeSituacionValue(value.valor);
    }
    if ("value" in value) {
      return normalizeSituacionValue(value.value);
    }
  }
  return 0;
};

const normalizeMontoValue = (value) => {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const normalized = value.replace(",", ".").trim();
    const parsed = Number(normalized);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (typeof value === "object") {
    if ("monto" in value) {
      return normalizeMontoValue(value.monto);
    }
    if ("valor" in value) {
      return normalizeMontoValue(value.valor);
    }
    if ("value" in value) {
      return normalizeMontoValue(value.value);
    }
  }
  return null;
};

const normalizeEntities = (period) => (Array.isArray(period?.entidades) ? period.entidades.filter(Boolean) : []);
const uniqueActiveEntities = (entities = []) => {
  const uniqueMap = new Map();
  entities.forEach((entity) => {
    if (!entity) {
      return;
    }
    const rawName = typeof entity.entidad === "string" ? entity.entidad.trim() : "";
    const key = rawName ? rawName.toLowerCase() : JSON.stringify(entity);
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, entity);
    }
  });
  return Array.from(uniqueMap.values());
};

	const BCRA_PROXY_URL = process.env.REACT_APP_BCRA_PROXY_URL || "/api/bcra";
	
	const LOG_MAX_BODY_CHARS = 400;
	// Evitamos que el usuario quede "cargando" varios minutos si el proxy del BCRA se cuelga.
	// Con 20s + 1 reintento el peor caso ronda ~40s por endpoint (y los pedimos en paralelo).
	const LOG_TIMEOUT_MS = 20000;
	const LOG_RETRY_MAX = 1;

	const logBcraEvent = (level, message, context = {}) => {
	  const payload = {
	    message,
	    ...context,
	    timestamp: new Date().toISOString(),
	  };
  if (level === "error") {
    console.error("BCRA", payload);
  } else if (level === "warn") {
    console.warn("BCRA", payload);
  } else {
    console.info("BCRA", payload);
	  }
	};
	
	const isAbortError = (error) => {
	  if (!error) {
	    return false;
	  }
	  if (error.name === "AbortError") {
	    return true;
	  }
	  const message = String(error?.message || "").toLowerCase();
	  return message.includes("signal is aborted");
	};
	
	const shouldRetryBcra = (error) => {
	  if (!error) {
	    return false;
	  }
	  if (isAbortError(error)) {
	    return true;
	  }
	  if (error?.status && [429, 500, 502, 503, 504].includes(error.status)) {
	    return true;
	  }
	  const message = String(error?.message || "").toLowerCase();
	  return message.includes("failed to fetch") || message.includes("networkerror");
	};

const truncateBody = (value) => {
  if (!value) {
    return "";
  }
  const asString = typeof value === "string" ? value : JSON.stringify(value);
  if (asString.length <= LOG_MAX_BODY_CHARS) {
    return asString;
  }
  return `${asString.slice(0, LOG_MAX_BODY_CHARS)}...`;
};

const buildBcraProxyUrl = (cuil, historico = false, requestId) => {
  const params = new URLSearchParams({
    cuil: String(cuil || ""),
    historico: historico ? "1" : "0",
  });
  if (requestId) {
    params.set("requestId", String(requestId));
  }
  return `${BCRA_PROXY_URL}?${params.toString()}`;
};

const buildRequestId = () => {
  if (typeof crypto !== "undefined" && crypto?.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}_${Math.random().toString(16).slice(2)}`;
};

export const evaluateBcraEligibility = (
  bcraData,
  bcraHistoricalData,
  messages = rejectionMessages,
  referenceDate = new Date()
) => {
  if (!bcraData && !bcraHistoricalData) {
    return { ok: false, message: messages.missingData, reason: "bcra_sin_datos" };
  }

  // Para aprobar es obligatorio contar con el endpoint historico (evita aprobar sin validar historial).
  if (!bcraHistoricalData) {
    return { ok: false, message: messages.missingData, reason: "bcra_sin_datos" };
  }

  const allHistoricalPeriods = Array.isArray(bcraHistoricalData?.periodos)
    ? bcraHistoricalData.periodos
    : [];
  const historicalPeriods = filterRecentBcraPeriods(allHistoricalPeriods, referenceDate);

  // El historico es obligatorio y solo resulta util si informa algun periodo de los ultimos 12 meses.
  if (!historicalPeriods.length) {
    console.warn("Paso4.evaluateBcraEligibility sin historicos recientes en BCRA", bcraHistoricalData);
    return { ok: false, message: messages.missingData, reason: "bcra_sin_datos" };
  }

  const recentHistoricalData = { ...bcraHistoricalData, periodos: historicalPeriods };

  const activeSource =
    bcraData && Array.isArray(bcraData?.periodos) && bcraData.periodos.length ? bcraData : recentHistoricalData;

  const periodos = Array.isArray(activeSource?.periodos) ? [...activeSource.periodos] : [];
  periodos.sort((a, b) => normalizePeriodValue(b?.periodo) - normalizePeriodValue(a?.periodo));
  const [activePeriod] = periodos;
  const activeEntities = activePeriod ? normalizeEntities(activePeriod) : [];
  const normalizedActiveEntities = uniqueActiveEntities(activeEntities).filter((entity) => {
    const situacion = normalizeSituacionValue(entity?.situacion);
    if (situacion <= 0) {
      return false;
    }
    const monto = normalizeMontoValue(entity?.monto);
    if (monto === null) {
      return true;
    }
    return monto > 0;
  });

  if (normalizedActiveEntities.length >= 5) {
    return { ok: false, message: messages.tooManyActive, reason: "bcra_demasiados_activos" };
  }

  const hasActiveMorosos = normalizedActiveEntities.some((entity) => {
    const situacion = normalizeSituacionValue(entity?.situacion);
    return situacion >= 2;
  });
  if (hasActiveMorosos) {
    return { ok: false, message: messages.activeMora, reason: "bcra_mora_activa" };
  }

  const historicalEntities = historicalPeriods.flatMap((period) => normalizeEntities(period));
  if (!historicalEntities.length && !activeEntities.length) {
    console.warn("Paso4.evaluateBcraEligibility sin historicos en BCRA", bcraHistoricalData);
    return { ok: false, message: messages.noProducts, reason: "bcra_sin_productos" };
  }

  const hasHistoricalMorosos = historicalEntities.some((entity) => {
    const situacion = normalizeSituacionValue(entity?.situacion);
    return situacion > 2;
  });
  if (hasHistoricalMorosos) {
    return { ok: false, message: messages.historicalMora, reason: "bcra_mora_historica" };
  }

  return { ok: true };
};

export const BCRA_TEST_CUILS = Object.freeze({
  APROBADO: "20303948091",
  DEMASIADOS_ACTIVOS: "20303948092",
  MORA_ACTIVA: "20303948093",
  SIN_PRODUCTOS: "20303948094",
  HISTORIAL_MORA: "20303948095",
  SIN_DATOS: "20303948096",
  API_404: "20303948097",
  API_500: "20303948098",
  RESPUESTA_SIN_NOMBRE: "20303948099",
  RESPUESTA_INVALIDA: "20303948100",
});

const MOCK_BCRA_RESPONSES = Object.freeze({
  [BCRA_TEST_CUILS.APROBADO]: {
    results: {
      identificacion: 20303948091,
      denominacion: "CLIENTE DE PRUEBA",
      periodos: [
        buildPeriod(buildCurrentPeriod(), [
          { entidad: "BANCO DE LA CIUDAD DE BUENOS AIRES", situacion: 1 },
          { entidad: "MERCADOLIBRE S.R.L.", situacion: 1 },
        ]),
        buildPeriod(buildCurrentPeriod(), [
          { entidad: "RECUPERO DE ACTIVOS FIDEICOMISO FINANCIERO", situacion: 1 },
        ]),
      ],
    },
  },
  [BCRA_TEST_CUILS.DEMASIADOS_ACTIVOS]: {
    results: {
      identificacion: 20303948092,
      denominacion: "BCRA TEST DEMASIADOS ACTIVOS",
      periodos: [
        buildPeriod("202507", [
          { entidad: "BANCO 1", situacion: 1 },
          { entidad: "BANCO 2", situacion: 1 },
          { entidad: "BANCO 3", situacion: 1 },
          { entidad: "BANCO 4", situacion: 1 },
          { entidad: "BANCO 5", situacion: 1 },
          { entidad: "BANCO 6", situacion: 1 },
        ]),
      ],
    },
  },
  [BCRA_TEST_CUILS.MORA_ACTIVA]: {
    results: {
      identificacion: 20303948093,
      denominacion: "BCRA TEST MORA ACTIVA",
      periodos: [
        buildPeriod("202507", [
          { entidad: "BANCO MOROSO", situacion: 3 },
          { entidad: "BANCO NORMAL", situacion: 1 },
        ]),
        buildPeriod("202506", [
          { entidad: "BANCO HISTORICO", situacion: 1 },
        ]),
      ],
    },
  },
  [BCRA_TEST_CUILS.SIN_PRODUCTOS]: {
    results: {
      identificacion: 20303948094,
      denominacion: "BCRA TEST SIN PRODUCTOS",
      periodos: [],
    },
  },
  [BCRA_TEST_CUILS.HISTORIAL_MORA]: {
    results: {
      identificacion: 20303948095,
      denominacion: "BCRA TEST HISTORICO",
      periodos: [
        buildPeriod("202507", [
          { entidad: "BANCO ACTUAL", situacion: 1 },
        ]),
        buildPeriod("202506", [
          { entidad: "BANCO HISTORICO", situacion: 3 },
        ]),
      ],
    },
  },
  [BCRA_TEST_CUILS.SIN_DATOS]: {
    error: "Simulamos un error genérico en la consulta al BCRA para este CUIL de prueba.",
  },
  [BCRA_TEST_CUILS.API_404]: {
    error: "Simulamos un error 404 del servicio del BCRA.",
    status: 404,
  },
  [BCRA_TEST_CUILS.API_500]: {
    error: "Simulamos un error interno (500) del servicio del BCRA.",
    status: 500,
  },
  [BCRA_TEST_CUILS.RESPUESTA_SIN_NOMBRE]: {
    results: {
      identificacion: 20303948099,
      denominacion: "",
      periodos: [
        buildPeriod("202507", [
          { entidad: "BANCO SIN NOMBRE", situacion: 1 },
        ]),
      ],
    },
  },
  [BCRA_TEST_CUILS.RESPUESTA_INVALIDA]: null,
});

function Paso4() {
  const navigate = useNavigate();
  const location = useLocation();
  const { cuil, cuotas, monto, birthdate } = location.state || {};
  const [personName, setPersonName] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [manualName, setManualName] = useState("");
  const [allowManualName, setAllowManualName] = useState(false);
  const [bcraData, setBcraData] = useState(null);
  const [bcraHistoricalData, setBcraHistoricalData] = useState(null);
  const [bcraRequestId, setBcraRequestId] = useState(null);
  const [bcraDeudaActualVerificada, setBcraDeudaActualVerificada] = useState(false);
  const [bcraDeudaHistoricaVerificada, setBcraDeudaHistoricaVerificada] = useState(false);
  const [rejectionPrompt, setRejectionPrompt] = useState(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const normalizedCuil = useMemo(() => String(cuil || "").replace(/\D/g, ""), [cuil]);
  const isTestCuil = useMemo(
    () => Object.values(BCRA_TEST_CUILS || {}).includes(normalizedCuil),
    [normalizedCuil]
  );
  const rejectionPersistedRef = useRef(false);
  const lastRejectionKeyRef = useRef(null);
  const confirmLockRef = useRef(false);
  const rejectionLockRef = useRef(0);
  useGlobalLoadingEffect(isLoading);

  const formattedDate = useMemo(() => formatDate(birthdate), [birthdate]);
  const formattedCuil = useMemo(() => formatCuil(cuil), [cuil]);
  const finalName = useMemo(() => (personName || manualName || "").trim(), [personName, manualName]);

  useEffect(() => {
    if (personName) {
      setManualName("");
    }
  }, [personName]);

  useEffect(() => {
    if (!cuil || cuotas === undefined || monto === undefined || !birthdate) {
      navigate("/paso1", { replace: true });
    }
  }, [cuil, cuotas, monto, birthdate, navigate]);

	  useEffect(() => {
	    if (!cuil) {
	      return;
	    }
	    let isMounted = true;
	    const activeControllers = new Set();

	    const requestBcraPayload = async (url, requestIdForLog) => {
	      let lastError = null;
	      for (let attempt = 0; attempt <= LOG_RETRY_MAX; attempt++) {
	        const controller = new AbortController();
	        activeControllers.add(controller);
	        const timeoutId = setTimeout(() => controller.abort(), LOG_TIMEOUT_MS);
	        const startedAt = Date.now();
	        try {
	          const response = await fetch(url, {
	            headers: {
              Accept: "application/json",
              "Cache-Control": "no-cache",
            },
            cache: "no-store",
            signal: controller.signal,
          });
          const contentType = response.headers.get("content-type") || "";
          const bodyText = await response.text();
          let payload = null;
          try {
            payload = bodyText ? JSON.parse(bodyText) : null;
          } catch (jsonErr) {
            payload = bodyText;
          }

          if (!response.ok) {
            const err = new Error(`BCRA status ${response.status}`);
            err.status = response.status;
            err.payload = payload;
            err.contentType = contentType;
            throw err;
          }

          const apiStatus =
            typeof payload === "object" && payload !== null && "status" in payload
              ? Number(payload.status)
              : null;
          if (apiStatus && apiStatus !== 200) {
            const err = new Error(`BCRA status ${apiStatus}`);
            err.status = apiStatus;
            err.payload = payload;
            err.contentType = contentType;
            throw err;
          }

          if (payload && typeof payload === "string" && !contentType.includes("json")) {
            const err = new Error("BCRA invalid payload (non-JSON)");
            err.status = response.status;
            err.payload = payload;
            err.contentType = contentType;
            throw err;
          }

          const elapsedMs = Date.now() - startedAt;
          logBcraEvent("info", "BCRA response ok", {
            url,
            requestId: requestIdForLog,
            status: response.status,
            elapsedMs,
            contentType,
          });

          return typeof payload === "object" && payload !== null && "results" in payload
            ? payload.results
            : payload;
        } catch (err) {
          const elapsedMs = Date.now() - startedAt;
          lastError = err;
          logBcraEvent("warn", "BCRA request failed", {
            url,
            requestId: requestIdForLog,
            attempt,
            elapsedMs,
            status: err?.status ?? null,
            contentType: err?.contentType ?? null,
            errorMessage: err?.message,
            payloadSnippet: truncateBody(err?.payload),
          });
          if (!shouldRetryBcra(err) || attempt >= LOG_RETRY_MAX) {
            throw err;
          }
	          await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
	        } finally {
	          clearTimeout(timeoutId);
	          activeControllers.delete(controller);
	        }
	      }
	      throw lastError || new Error("BCRA request failed");
	    };

    const fetchData = async () => {
      const requestId = buildRequestId();
      setBcraRequestId(requestId);
      setIsLoading(true);
      setError("");
      setBcraData(null);
      setBcraHistoricalData(null);
      setPersonName("");
      setAllowManualName(false);
      setBcraDeudaActualVerificada(false);
      setBcraDeudaHistoricaVerificada(false);

      try {
        const mockScenario = MOCK_BCRA_RESPONSES[normalizedCuil];
        if (mockScenario !== undefined) {
          if (mockScenario && typeof mockScenario === "object" && "error" in mockScenario) {
            const errorMessage = mockScenario.error || "Error en la consulta simulada al BCRA.";
            const status = mockScenario.status;
            const err = new Error(errorMessage);
            err.status = status;
            err.mockMessage = errorMessage;
            throw err;
          }

          const normalizedResults =
            typeof mockScenario === "object" && mockScenario !== null && "results" in mockScenario
              ? mockScenario.results
              : mockScenario;
          const normalizedHistory =
            typeof mockScenario === "object" && mockScenario !== null && "historicalResults" in mockScenario
              ? mockScenario.historicalResults
              : normalizedResults;
          const name = extractName(normalizedResults);
          const normalized = String(name || "").trim();
          if (!normalized) {
            const err = new Error("Respuesta sin nombre");
            err.mockMessage = "La respuesta simulada no trae denominacion.";
            throw err;
          }
           if (isMounted) {
             setBcraData(normalizedResults);
             setBcraHistoricalData(normalizedHistory);
             setPersonName(normalized.toUpperCase());
             setBcraDeudaActualVerificada(true);
             setBcraDeudaHistoricaVerificada(true);
           }
           return;
         }

	        const endpointActual = buildBcraProxyUrl(cuil, false, requestId);
	        const endpointHistorico = buildBcraProxyUrl(cuil, true, requestId);

	        let normalizedResults = null;
	        let historicalResults = null;
	        let actualError = null;
	        let historicalError = null;
	
	        const [actualSettled, historicoSettled] = await Promise.allSettled([
	          requestBcraPayload(endpointActual, requestId),
	          requestBcraPayload(endpointHistorico, requestId),
	        ]);
	
	        if (actualSettled.status === "fulfilled") {
	          normalizedResults = actualSettled.value;
            if (isMounted) {
              setBcraDeudaActualVerificada(true);
            }
	        } else {
	          actualError = actualSettled.reason;
            if (isMounted) {
              setBcraDeudaActualVerificada(false);
            }
	          logBcraEvent("warn", "BCRA actual fallo, continuo con historico", {
	            requestId,
	            status: actualError?.status ?? null,
	            errorMessage: actualError?.message,
	            payloadSnippet: truncateBody(actualError?.payload),
	          });
	          normalizedResults = null;
	        }
	
	        if (historicoSettled.status === "fulfilled") {
	          historicalResults = historicoSettled.value;
            if (isMounted) {
              setBcraDeudaHistoricaVerificada(true);
            }
	        } else {
	          historicalError = historicoSettled.reason;
            if (isMounted) {
              setBcraDeudaHistoricaVerificada(false);
            }
	          logBcraEvent("warn", "BCRA historico fallo", {
	            requestId,
	            status: historicalError?.status ?? null,
	            errorMessage: historicalError?.message,
	            payloadSnippet: truncateBody(historicalError?.payload),
	          });
	          // Solo propagamos si tampoco tenemos datos del endpoint actual
	          if (!normalizedResults) {
	            throw historicalError;
	          }
	          historicalResults = null;
	        }

	        if (!normalizedResults && !historicalResults) {
	          throw actualError || new Error("Sin datos de BCRA");
	        }

        // Si no pudimos obtener el historico, no aprobamos (evita falsos positivos por no mirar el historial).
        if (historicalError && normalizedResults) {
          if (isMounted) {
            setBcraData(normalizedResults);
            setBcraHistoricalData(null);
            setPersonName("");
            setManualName("");
            setAllowManualName(true);
            setError(rejectionMessages.missingData);
            setBcraDeudaActualVerificada(true);
            setBcraDeudaHistoricaVerificada(false);
          }
          return;
        }

        // Si no hay datos en la consulta actual, usamos el historico como fuente principal para nombre y periodos
        const primaryResults =
          (normalizedResults && Array.isArray(normalizedResults?.periodos) && normalizedResults.periodos.length
            ? normalizedResults
            : null) || historicalResults || normalizedResults;

        const name = extractName(primaryResults || historicalResults || normalizedResults);
        const normalizedName = String(name || "").trim();
        if (!normalizedName) {
          if (isMounted) {
            setBcraData(primaryResults || normalizedResults || historicalResults);
            setBcraHistoricalData(historicalResults);
            setPersonName("");
            setManualName("");
            setAllowManualName(true);
            setError("No pudimos obtener su nombre del BCRA. Ingréselo manualmente para continuar.");
          }
          return;
        }
        if (isMounted) {
          setBcraData(primaryResults || normalizedResults || historicalResults);
          setBcraHistoricalData(historicalResults);
          setPersonName(normalizedName.toUpperCase());
          setAllowManualName(false);
          if (actualError) {
            setError("");
          }
        }
      } catch (err) {
        logBcraEvent("error", "Paso4 BCRA fetch error", {
          requestId,
          status: err?.status ?? null,
          errorMessage: err?.message,
          payloadSnippet: truncateBody(err?.payload),
        });
        if (isMounted) {
          setBcraData(null);
          setBcraHistoricalData(null);
          setPersonName("");
          setAllowManualName(true);
          setBcraDeudaActualVerificada(false);
          setBcraDeudaHistoricaVerificada(false);
          const statusInfo = err?.status ? ` (estado ${err.status})` : "";
          if (err?.mockMessage) {
            setError(`${err.mockMessage}${statusInfo}`);
	          } else {
	            const detailMessage =
	              err?.message &&
	              err.message !== `BCRA status ${err?.status ?? ""}` &&
	              err.message !== "Failed to fetch" &&
	              !isAbortError(err)
	                ? ` Detalle: ${err.message}`
	                : isAbortError(err)
	                  ? " Detalle: Se agotó el tiempo de espera."
	                : "";
	            setError(`${rejectionMessages.missingData}${statusInfo}.${detailMessage}`);
	          }
	        }
	      } finally {
	        if (isMounted) {
	          setIsLoading(false);
	        }
	      }
	    };

	    fetchData();
	    return () => {
	      isMounted = false;
	      activeControllers.forEach((controller) => {
	        try {
	          controller.abort();
	        } catch (abortErr) {
	          // Ignoramos.
	        }
	      });
	      activeControllers.clear();
	    };
	  }, [cuil, normalizedCuil, reloadToken]);

  const handleRetry = () => {
    if (!isLoading) {
      setReloadToken((value) => value + 1);
    }
  };

  const persistRejection = async (motivo, motivoCodigo, origen = "paso4", extra = {}) => {
    if (!motivo || !cuil) {
      return;
    }
    const motivoNormalizado =
      motivoCodigo === "bcra_sin_datos" ? BCRA_MISSING_DATA_SHORT : motivo;
    const key = `${cuil}:${motivoCodigo || "sin_codigo"}`;
    if (rejectionPersistedRef.current && lastRejectionKeyRef.current === key) {
      return;
    }
    const now = Date.now();
    if (rejectionLockRef.current && now - rejectionLockRef.current < 1500) {
      return;
    }
    rejectionLockRef.current = now;
	    try {
	      const {
	        resultadoEvaluacionCodigo: extraResultadoCodigo,
	        resultadoEvaluacionDescripcion: extraResultadoDescripcion,
	        ...restExtra
      } = extra || {};
      const resultadoMapeado = mapReasonToResultado(motivoCodigo);
      await saveRechazo({
        motivoRechazo: motivoNormalizado,
        motivoRechazoCodigo: motivoCodigo || "sin_codigo",
        cuil,
        cuotas: cuotas ?? null,
        monto: monto ?? null,
        fechaNacimiento: birthdate || null,
        nombre: finalName || null,
        nombreCompleto: finalName || null,
        bcraRequestId: bcraRequestId || null,
        bcra: bcraData || null,
        bcraHistorico: bcraHistoricalData || null,
        origen,
        resultadoEvaluacionCodigo: extraResultadoCodigo ?? resultadoMapeado?.codigo ?? null,
        resultadoEvaluacionDescripcion:
          extraResultadoDescripcion ?? resultadoMapeado?.descripcion ?? null,
        ...restExtra,
      });
	      rejectionPersistedRef.current = true;
	      lastRejectionKeyRef.current = key;
	    } catch (persistErr) {
	      const isDuplicate =
	        persistErr?.code === "duplicate_fields" || String(persistErr?.message || "") === "duplicate_fields";
	      if (isDuplicate) {
	        // QA / reintentos: si ya se guardó un rechazo reciente, no frenamos el flujo ni spameamos consola.
	        console.warn("Paso4 persistRechazo duplicado (omitido)", {
	          cuil,
	          motivoCodigo: motivoCodigo || "sin_codigo",
	          fields: persistErr?.fields ?? null,
	        });
	        rejectionPersistedRef.current = true;
	        lastRejectionKeyRef.current = key;
	        return;
	      }
	      console.error("Paso4 persistRechazo error", persistErr);
	    }
	  };


  const resetRejectionPrompt = () => {
    setRejectionPrompt(null);
    confirmLockRef.current = false;
  };

  const openRejectionPrompt = (evaluation) => {
    setRejectionPrompt(evaluation);
    rejectionPersistedRef.current = false;
  };

  const persistCurrentRejection = async (extra = {}, origen = "paso4_confirmacion") => {
    if (!rejectionPrompt || rejectionPersistedRef.current) {
      return;
    }
    await persistRejection(
      rejectionPrompt.message,
      rejectionPrompt.reason,
      origen,
      { evaluacion: rejectionPrompt, ...extra }
    );
    rejectionPersistedRef.current = true;
  };

  const handleRejectionClose = async () => {
    await persistCurrentRejection();
    resetRejectionPrompt();
  };

  const handleConfirm = async () => {
    if (confirmLockRef.current) {
      return;
    }
    confirmLockRef.current = true;
    setIsConfirming(true);

    const bcraUnverified =
      !bcraDeudaActualVerificada ||
      !bcraDeudaHistoricaVerificada ||
      (!bcraData && !bcraHistoricalData);

    const missingHistoricalData = bcraData && !bcraHistoricalData;
    if (missingHistoricalData) {
      navigate("/paso5", {
        state: {
          cuil,
          cuotas,
          monto,
          birthdate,
          nombre: finalName,
          bcraData,
          bcraHistorico: bcraHistoricalData,
          bcraRequestId: bcraRequestId || null,
          bcraDeudaActualVerificada: Boolean(bcraDeudaActualVerificada),
          bcraDeudaHistoricaVerificada: false,
          bcraNoVerificado: true,
        },
      });
      confirmLockRef.current = false;
      setIsConfirming(false);
      return;
    }

    if (bcraUnverified) {
      navigate("/paso5", {
        state: {
          cuil,
          cuotas,
          monto,
          birthdate,
          nombre: finalName,
          bcraData,
          bcraHistorico: bcraHistoricalData,
          bcraRequestId: bcraRequestId || null,
          bcraDeudaActualVerificada: Boolean(bcraDeudaActualVerificada),
          bcraDeudaHistoricaVerificada: Boolean(bcraDeudaHistoricaVerificada),
          bcraNoVerificado: true,
        },
      });
      confirmLockRef.current = false;
      setIsConfirming(false);
      return;
    }

    const evaluation = evaluateBcraEligibility(bcraData, bcraHistoricalData, rejectionMessages);

    // Los escenarios de rechazo conservan su resultado determinístico.
    if (isTestCuil && normalizedCuil !== BCRA_TEST_CUILS.APROBADO) {
      const testEvaluation = {
        ok: false,
        message: rejectionMessages.tooManyActive,
        reason: "bcra_demasiados_activos",
      };
      openRejectionPrompt(testEvaluation);
      await persistRejection(
        testEvaluation.message,
        testEvaluation.reason,
        "paso4_confirmacion",
        { evaluacion: testEvaluation }
      );
      confirmLockRef.current = false;
      setIsConfirming(false);
      return;
    }

    if (!evaluation.ok) {
      openRejectionPrompt(evaluation);
      await persistRejection(evaluation.message, evaluation.reason, "paso4_confirmacion", {
        evaluacion: evaluation,
      });
      confirmLockRef.current = false;
      setIsConfirming(false);
      return;
    }

    navigate("/paso5", {
      state: {
        cuil,
        cuotas,
        monto,
        birthdate,
        nombre: finalName,
        bcraData,
        bcraHistorico: bcraHistoricalData,
        bcraRequestId: bcraRequestId || null,
        bcraDeudaActualVerificada: true,
        bcraDeudaHistoricaVerificada: true,
        bcraNoVerificado: false,
      },
    });
  };

  const handleReject = async () => {
    await persistRejection(
      "La identidad informada por el BCRA no fue confirmada por la persona solicitante.",
      "identidad_no_confirmada",
      "paso4_usuario_rechazo",
      {
        identidadNoConfirmada: true,
        nombreValidadoBcra: finalName || null,
      }
    );

    navigate("/rechazo-nombre", {
      state: { cuil, cuotas, monto, birthdate, nombre: finalName },
    });
  };
  const disableConfirm = !finalName || isLoading || isConfirming;
    return (
      <div>
      <div className="banner__container">
        <Banner />
      </div>
      <div className="verification__container">
        <div className="verification__container__panel">
          <div className="verification__container__panel_left">
            <div className="verification__container__image_img-container">
              <LottieAnim width={600} height={600} />
            </div>
          </div>
          <div className="spacer__cuil">
        </div>

          <div className="verification__container__panel_right">
            <div className="verification__details">
              <div className="verification__details-row">
                <span className="verification__details-label">
                  Fecha de Nacimiento (DD/MM/AAAA):
                </span>
                <span className="verification__details-value">
                  {formattedDate || "--"}
                </span>
                <FaCheckSquare className="verification__details-icon" />
              </div>
              <div className="verification__details-row">
                <span className="verification__details-label">CUIL o CUIT:</span>
                <span className="verification__details-value">
                  {formattedCuil || "--"}
                </span>
                <FaCheckSquare className="verification__details-icon" />
              </div>
            </div>

            <div className="verification__question-block">
              {isLoading && (
                <p className="verification__status-text">Consultando datos en BCRA...</p>
              )}
              {!isLoading && error && (
                <div className="error-message_container">
                  <div className="error-message_header">Aviso</div>
                  <div className="error-message_body">
                    <p>{error}</p>
                    <button
                      type="button"
                      className="verification__btn verification__btn--small"
                      onClick={handleRetry}
                      >
                      Reintentar
                    </button>
                    {allowManualName && (
                      <>
                        <p className="verification__manual-caption">Ingrese su nombre si desea continuar:</p>
                        <input
                          type="text"
                          className="verification__input verification__manual-input"
                          value={manualName}
                          onChange={(event) => setManualName(event.target.value)}
                          placeholder="Nombre y apellido"
                        />
                      </>
                    )}
                  </div>
                </div>
              )}
              {!isLoading && finalName && (
                <h2 className="verification__question">
                  ¿Usted es la persona titular con este nombre: <span className="verification__highlight">{finalName.toUpperCase()}</span>?
                </h2>
              )}
            </div>

            <div className="verification__actions">
              <button
                className="verification__btn"
                onClick={handleConfirm}
                disabled={disableConfirm}
                >
                Sí, confirmo que soy esa persona
              </button>
              <button className="verification__btn" onClick={handleReject}>
                No, los datos no me corresponden
              </button>
              {!isLoading && !personName && !error && (
                <p className="verification__status-text">Esperando datos de BCRA...</p>
              )}
            </div>
          </div>
        </div>
      </div>
      {rejectionPrompt && (
        <div className="rejection-modal">
          <div className="rejection-modal__content">
            <p className="rejection-modal__message">
              {rejectionPrompt.message}
            </p>
            <div className="rejection-modal__actions">
              <button type="button" className="verification__btn verification__btn--small" onClick={handleRejectionClose}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Paso4;

