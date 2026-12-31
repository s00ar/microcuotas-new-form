// src/pages/Options.jsx
import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  getSimulationParams,
  updateSimulationParams
} from '../firebase'
import Banner from "../components/Header-Loged";
import { useContactSettings } from "../components/ContactSettingsProvider";
import { WHATSAPP_PHONE, normalizeWhatsAppPhone } from "../config/whatsapp";

export default function Options() {
  const navigate = useNavigate()
  const { setWhatsappPhone } = useContactSettings()
  const [form, setForm] = useState({
    minCuotas: 3,
    maxCuotas: 12,
    minMonto: 50000,
    maxMonto: 500000,
    whatsappPhone: WHATSAPP_PHONE,
    interesesPorCuota: {}
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  // ← Este useEffect carga y desestructura todos los campos al montar
  useEffect(() => {
    async function load() {
      try {
        const {
          minCuotas,
          maxCuotas,
          minMonto,
          maxMonto,
          interesesPorCuota = {},
          whatsappPhone = WHATSAPP_PHONE
        } = await getSimulationParams()
        setForm({
          minCuotas: Number.isInteger(minCuotas) && minCuotas >= 3 && minCuotas <= 12 ? minCuotas : 3,
          maxCuotas: Number.isInteger(maxCuotas) && maxCuotas >= 3 && maxCuotas <= 12 && maxCuotas >= minCuotas ? maxCuotas : 12,
          minMonto, maxMonto, interesesPorCuota, whatsappPhone })
      } catch (err) {
        console.error('Error al leer params:', err)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  const handleChange = e => {
    const { name, value } = e.target
    setForm(f => ({ ...f, [name]: Number(value) }))
  }

  const handlePhoneChange = e => {
    setForm(f => ({ ...f, whatsappPhone: e.target.value }))
  }

  const handleInteresChange = (cuota, value) => {
    setForm(f => ({
      ...f,
      interesesPorCuota: {
        ...f.interesesPorCuota,
        [cuota]: Number(value)
      }
    }))
  }

  const handleSubmit = async e => {
    e.preventDefault()
    if (!Number.isInteger(form.minCuotas) || !Number.isInteger(form.maxCuotas) ||
        form.minCuotas < 3 || form.maxCuotas > 12 || form.minCuotas > form.maxCuotas) {
      alert("Ingrese un rango de cuotas enteras entre 3 y 12.");
      return;
    }
    if (!/^[+]?[0-9() -]+$/.test(String(form.whatsappPhone).trim()) ||
        !/^\d{10,15}$/.test(String(form.whatsappPhone).replace(/\D/g, ""))) {
      alert("Ingrese un número de WhatsApp de 10 a 15 dígitos, incluido el código de país.");
      return;
    }
    setSaving(true)
    try {
      const params = { ...form, whatsappPhone: normalizeWhatsAppPhone(form.whatsappPhone) }
      await updateSimulationParams(params)
      setForm(params)
      setWhatsappPhone(params.whatsappPhone)
      alert('Parámetros guardados correctamente')
    } catch (err) {
      console.error('Error al guardar params:', err)
      const errorCode = err?.code || 'error-desconocido'
      const message = errorCode === 'permission-denied'
        ? 'No tiene permisos para guardar. Verifique que su usuario tenga el rol admin y que las reglas de Firestore estén desplegadas en el proyecto correcto.'
        : `Error al guardar parámetros (${errorCode}). Revise la consola para obtener más detalles.`
      alert(message)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p>Cargando configuración…</p>

  // Construyo el rango de cuotas dinámicamente
  const cuotaRange = Array.from(
    { length: Math.min(12, form.maxCuotas) - Math.max(3, form.minCuotas) + 1 },
    (_, i) => Math.max(3, form.minCuotas) + i
  )

  return (
    
    <div>
        <div className="banner__container">
            <Banner />
        </div>
    <div style={{ padding: 20, fontFamily: 'Arial, sans-serif' }}>
      <div className="admin__title__card">
        <h2 className="admin__title">Opciones del Sistema</h2>
      </div>
      <form onSubmit={handleSubmit}>
        <fieldset style={{ marginBottom: 20, padding: 10 }}>
          <legend>Contacto</legend>
          <label style={{ display: 'block', marginBottom: 8 }}>
            Teléfono de WhatsApp y del footer:
            <input
              type="tel"
              name="whatsappPhone"
              value={form.whatsappPhone}
              onChange={handlePhoneChange}
              placeholder="5491123214014"
              pattern="[+]?(?:[ \(\)\-]*[0-9]){10,15}[ \(\)\-]*"
              title="Ingrese de 10 a 15 dígitos con el código de país"
              required
              style={{ marginLeft: 8 }}
            />
          </label>
          <small>Ingrese el número con código de país y área. Ejemplo: 5491123214014.</small>
        </fieldset>
        <fieldset style={{ marginBottom: 20, padding: 10 }}>
          <legend>Rangos de Cuotas y Montos</legend>

          <label style={{ display: 'block', marginBottom: 8 }}>
            Mínimo Cuotas:
            <input
              type="number"
              name="minCuotas"
              value={form.minCuotas}
              onChange={handleChange}
              min="3"
              max="12"
              style={{ marginLeft: 8 }}
            />
          </label>

          <label style={{ display: 'block', marginBottom: 8 }}>
            Máximo Cuotas:
            <input
              type="number"
              name="maxCuotas"
              value={form.maxCuotas}
              onChange={handleChange}
              min={form.minCuotas}
              max="12"
              style={{ marginLeft: 8 }}
            />
          </label>

          <label style={{ display: 'block', marginBottom: 8 }}>
            Monto Mínimo:
            <input
              type="number"
              name="minMonto"
              value={form.minMonto}
              onChange={handleChange}
              step="1000"
              style={{ marginLeft: 8 }}
            />
          </label>

          <label style={{ display: 'block', marginBottom: 8 }}>
            Monto Máximo:
            <input
              type="number"
              name="maxMonto"
              value={form.maxMonto}
              onChange={handleChange}
              step="1000"
              min={form.minMonto}
              style={{ marginLeft: 8 }}
            />
          </label>
        </fieldset>

        <fieldset style={{ marginBottom: 20, padding: 10 }}>
          <legend>Intereses por Cuota (%)</legend>
          <table
            border="1"
            cellPadding="6"
            style={{ borderCollapse: 'collapse', width: '100%' }}
          >
            <thead>
              <tr>
                <th>Cuotas</th>
                <th>Interés %</th>
              </tr>
            </thead>
            <tbody>
              {cuotaRange.map(cuota => (
                <tr key={cuota}>
                  <td style={{ textAlign: 'center' }}>{cuota}</td>
                  <td style={{ textAlign: 'center' }}>
                    <input
                      type="number"
                      value={form.interesesPorCuota[cuota] ?? ''}
                      onChange={e =>
                        handleInteresChange(cuota, e.target.value)
                      }
                      step="0.1"
                      style={{ width: 60 }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </fieldset>

        <button
          type="submit"
          disabled={saving}
          style={{ marginRight: 10, padding: '8px 16px' }}
        >
          {saving ? 'Guardando…' : 'Guardar Cambios'}
        </button>

        {/* Botón para volver al menú principal */}
        <button
          type="button"
          onClick={() => navigate('/login')}
          style={{ padding: '8px 16px' }}
        >
          Volver al menú principal
        </button>
      </form>
    </div>
  </div>
  )
}
