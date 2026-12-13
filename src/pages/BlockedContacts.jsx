import React, { useCallback, useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import Banner from "../components/Header-Loged";
import { functions } from "../firebase";
import "../css/BlockedContacts.css";

const BLOCK_REASONS = [
  "Bloqueo manual",
  "Teléfono asociado a otro nombre",
  "CUIL asociado a otro email",
  "Email asociado a otro CUIL",
  "Otro conflicto de identidad",
  "Identificador ya bloqueado",
];
const IDENTIFIER_TYPES = [
  { value: "cuil", label: "CUIL" },
  { value: "nombre", label: "Nombre" },
  { value: "telefono", label: "Teléfono" },
  { value: "email", label: "Correo electrónico" },
];
const EMPTY = { nombre: "", email: "", telefono: "", cuil: "", reason: "Bloqueo manual" };
const normalizeSearch = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const matchesSearch = (row, query) => {
  const term = normalizeSearch(query).trim();
  if (!term) return true;
  const rawQuery = String(query || "").trim();
  const numericTerm = /^[\d\s()+-]+$/.test(rawQuery) ? rawQuery.replace(/\D/g, "") : "";
  const phoneTerms = numericTerm.startsWith("54")
    ? [numericTerm, numericTerm.slice(2), numericTerm.slice(2).replace(/^9/, "")]
    : [numericTerm];
  return [row.nombre, row.email].some((value) => normalizeSearch(value).includes(term)) ||
    (numericTerm.length > 0 && String(row.cuil || "").replace(/\D/g, "").includes(numericTerm)) ||
    (numericTerm.length > 0 && phoneTerms.some((candidate) => candidate && String(row.telefono || "").replace(/\D/g, "").includes(candidate)));
};
const formatEventDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("es-AR");
};
const displayReason = (reason, origin) => ({
  manual: "Bloqueo manual",
  cross_identity_conflict: "Otro conflicto de identidad",
  identifier_already_blocked: "Identificador ya bloqueado",
}[reason] || reason || (origin === "automatic" ? "Coincidencia con bloqueo previo" : "Bloqueo manual"));
const getIdentifierTypeLabels = (row) =>
  IDENTIFIER_TYPES.filter(({ value }) => Boolean(String(row?.[value] || "").trim()))
    .map(({ label }) => label)
    .join(", ") || "—";
const displayOrigin = (origin, source) => {
  const kind = origin === "automatic" ? "Automático" : "Manual";
  return source === "report" ? kind + " desde Reportes" : kind;
};

export default function BlockedContacts() {
  const [rows, setRows] = useState([]);
  const [addType, setAddType] = useState("cuil");
  const [addValue, setAddValue] = useState("");
  const [addReason, setAddReason] = useState("Bloqueo manual");
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const loadRows = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = httpsCallable(functions, "listBlockedContacts");
      const response = await list();
      setRows(Array.isArray(response.data) ? response.data : []);
    } catch (err) {
      console.error("Blocked contacts list error", err);
      setError("No se pudo cargar el listado. Verifique que las funciones estén desplegadas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadRows(); }, [loadRows]);

  const change = (event) =>
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));

  const addBlock = async (event) => {
    event.preventDefault();
    if (addValue.trim().length < 2) {
      setError("Ingrese un identificador válido para bloquear.");
      return;
    }
    if (addReason.trim().length < 5) {
      setError("Indique un motivo específico de al menos 5 caracteres.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const contact = { [addType]: addValue.trim(), reason: addReason.trim() };
      const manage = httpsCallable(functions, "manageBlockedContact");
      await manage({ action: "create", contact });
      setAddValue("");
      setAddReason("Bloqueo manual");
      await loadRows();
    } catch (err) {
      console.error("Blocked contact create error", err);
      setError("No se pudo guardar el bloqueo.");
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    if (![form.nombre, form.email, form.telefono, form.cuil].some((value) => value.trim())) {
      setError("Ingrese al menos un identificador para bloquear.");
      return;
    }
    if (form.reason.trim().length < 5) {
      setError("Indique un motivo específico de al menos 5 caracteres.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const manage = httpsCallable(functions, "manageBlockedContact");
      await manage({ action: "update", id: editingId, contact: form });
      setForm(EMPTY);
      setEditingId(null);
      await loadRows();
    } catch (err) {
      console.error("Blocked contact update error", err);
      setError("No se pudieron guardar los cambios.");
    } finally {
      setBusy(false);
    }
  };

  const edit = (row) => {
    setEditingId(row.id);
    setForm({
      nombre: row.nombre || "",
      email: row.email || "",
      telefono: row.telefono || "",
      cuil: row.cuil || "",
      reason: row.reason || "Bloqueo manual",
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setForm(EMPTY);
  };

  const revoke = async (row) => {
    if (!window.confirm("¿Revocar este bloqueo? Se conservará el registro de auditoría y sus fechas.")) return;
    setBusy(true);
    setError("");
    try {
      const manage = httpsCallable(functions, "manageBlockedContact");
      await manage({ action: "revoke", id: row.id });
      if (editingId === row.id) cancelEdit();
      await loadRows();
    } catch (err) {
      console.error("Blocked contact revoke error", err);
      setError("No se pudo revocar el bloqueo.");
    } finally {
      setBusy(false);
    }
  };

  const filteredRows = rows.filter((row) => matchesSearch(row, search));

  return (
    <div className="blocked-page">
      <Banner />
      <main className="blocked-content">
        <h1>Contactos bloqueados</h1>
        <p>Los identificadores permanecen bloqueados hasta que un administrador revoque el bloqueo.</p>

        <details className="blocked-add-dropdown">
          <summary>Agregar bloqueo</summary>
          <form className="blocked-form blocked-form--add" onSubmit={addBlock}>
            <label className="blocked-form-field">
              <span>Tipo de identificador</span>
              <select aria-label="Tipo de identificador a bloquear" value={addType} onChange={(event) => setAddType(event.target.value)}>
                {IDENTIFIER_TYPES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="blocked-form-field">
              <span>{IDENTIFIER_TYPES.find(({ value }) => value === addType)?.label || "Identificador"}</span>
              <input required value={addValue} onChange={(event) => setAddValue(event.target.value)} />
            </label>
            <label className="blocked-form-field">
              <span>Motivo específico</span>
              <input required minLength={5} value={addReason} onChange={(event) => setAddReason(event.target.value)} />
            </label>
            <button type="submit" disabled={busy}>{busy ? "Guardando..." : "Guardar bloqueo"}</button>
          </form>
        </details>

        {editingId && (
          <form className="blocked-form blocked-form--edit" onSubmit={saveEdit}>
            <h2>Editar contacto bloqueado</h2>
            <label className="blocked-form-field"><span>Nombre completo</span><input name="nombre" value={form.nombre} onChange={change} /></label>
            <label className="blocked-form-field"><span>Correo electrónico</span><input name="email" value={form.email} onChange={change} /></label>
            <label className="blocked-form-field"><span>Teléfono</span><input name="telefono" value={form.telefono} onChange={change} /></label>
            <label className="blocked-form-field"><span>CUIL</span><input name="cuil" value={form.cuil} onChange={change} /></label>
            <label className="blocked-form-field"><span>Motivo específico</span><input name="reason" value={form.reason} onChange={change} /></label>
            <button type="submit" disabled={busy}>{busy ? "Guardando..." : "Guardar cambios"}</button>
            <button type="button" onClick={cancelEdit} disabled={busy}>Cancelar</button>
          </form>
        )}

        {error && <p className="blocked-error" role="alert">{error}</p>}
        <label className="blocked-search">
          <span>Buscar por CUIL, nombre, correo electrónico o teléfono</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Escriba para filtrar contactos"
          />
        </label>
        <div className="blocked-table-wrap">
          <table className="blocked-table">
            <thead>
              <tr>
                <th>Nombre</th><th>Correo electrónico</th><th>Teléfono</th><th>CUIL</th>
                <th>Identificadores bloqueados</th><th>Fecha del bloqueo</th><th>Actualizado</th>
                <th>Motivo</th><th>Origen</th><th>Estado</th><th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan="11">Cargando contactos bloqueados…</td></tr>}
              {!loading && filteredRows.map((row) => (
                <tr key={row.id}>
                  <td>{row.nombre || "—"}</td><td>{row.email || "—"}</td><td>{row.telefono || "—"}</td><td>{row.cuil || "—"}</td>
                  <td>{getIdentifierTypeLabels(row)}</td>
                  <td>{formatEventDate(row.eventAt)}</td><td>{formatEventDate(row.updatedAt)}</td>
                  <td>{displayReason(row.reason, row.origin)}</td><td>{displayOrigin(row.origin, row.source)}</td>
                  <td>{row.active === false ? "Revocado" : "Activo"}</td>
                  <td>
                    <button type="button" onClick={() => edit(row)} disabled={busy || row.active === false}>Editar</button>{" "}
                    <button type="button" onClick={() => revoke(row)} disabled={busy || row.active === false}>
                      {row.active === false ? "Revocado" : "Revocar bloqueo"}
                    </button>
                  </td>
                </tr>
              ))}
              {!loading && !filteredRows.length && <tr><td colSpan="11">{rows.length ? "No hay coincidencias." : "No hay contactos bloqueados."}</td></tr>}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}

export { BLOCK_REASONS, IDENTIFIER_TYPES, formatEventDate, getIdentifierTypeLabels, matchesSearch };