"use client";
import { useEffect, useState } from "react";
import { Modal } from "antd";
import useEmpresa from "@/components/useEmpresa";
import { OPCION_CAJA_COMPRAS } from "@/lib/empresa-cliente";

const lps = (n) => Number(n).toLocaleString("es-HN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Lo que se le paga a un cliente en una liquidación de depósito o entrega de contrato:
 * abono a su deuda (préstamo/anticipo) y pago por la caja chica (todo, parcial, pendiente o ninguno).
 * El pago por caja solo se ofrece si la empresa activó la opción `opt:caja-compras`; el abono siempre que el cliente deba algo.
 * Con `compradorID` es al revés: se COBRA a un comprador (ventas, salidas); el dinero entra a la caja y el abono es a la deuda del comprador.
 * `total` = lo que vale la operación; `recarga` vuelve a leer la deuda (cambia cuando se abona desde otro lado).
 */
export default function usePagoCliente({ clienteID, compradorID, total, recarga }) {
  const cobro = !!compradorID;
  const lblPago = cobro ? "Cobro en caja chica" : "Pago en caja chica";
  const lblMonto = cobro ? "Monto cobrado hoy (Lps)" : "Monto pagado hoy (Lps)";
  const { tieneOpcion } = useEmpresa();
  const usaCaja = tieneOpcion(OPCION_CAJA_COMPRAS);
  const [modalApi, modalCtx] = Modal.useModal(); // el aviso de saldo se dibuja encima de la vista previa
  const [deuda, setDeuda] = useState({ prestamo: 0, anticipo: 0 });
  const [abono, setAbono] = useState("");
  const [abonoTipo, setAbonoTipo] = useState(null);
  const [pagoCaja, setPagoCaja] = useState(null);
  const [pagoMonto, setPagoMonto] = useState("");
  const [errors, setErrors] = useState({});

  const modo = pagoCaja?.value;
  const abonoNum = parseFloat(abono) || 0;
  const montoNum = parseFloat(pagoMonto) || 0;
  const neto = Math.max(Number(total) - abonoNum, 0);

  const limpiar = () => {
    setAbono("");
    setAbonoTipo(null);
    setPagoCaja(null);
    setPagoMonto("");
    setErrors({});
  };

  useEffect(() => {
    setDeuda({ prestamo: 0, anticipo: 0 });
    setAbono("");
    setAbonoTipo(null);
    if (!clienteID && !compradorID) return;
    fetch(`/api/compras/deuda?${cobro ? `compradorID=${compradorID}` : `clienteID=${clienteID}`}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setDeuda(d))
      .catch(() => {});
  }, [clienteID, compradorID, cobro, recarga]);

  const opciones = [
    deuda.prestamo > 0 && { value: "PRESTAMO", label: `Préstamo (pendiente L. ${deuda.prestamo.toFixed(2)})` },
    deuda.anticipo > 0 && { value: "ANTICIPO", label: `Anticipo (pendiente L. ${deuda.anticipo.toFixed(2)})` },
  ].filter(Boolean);

  /** Revisa abono y pago; deja los errores en los campos y responde si todo está bien. */
  const validar = () => {
    const e = {};
    if (opciones.length > 0 && abonoNum > 0) {
      const pendiente = abonoTipo?.value === "PRESTAMO" ? deuda.prestamo : abonoTipo?.value === "ANTICIPO" ? deuda.anticipo : 0;
      if (!abonoTipo) e["Abonar a"] = "Elija a qué deuda se abona";
      else if (abonoNum > pendiente) e["Abonar a deuda (Lps)"] = `El abono excede el capital pendiente (L. ${pendiente.toFixed(2)})`;
      if (abonoNum > total) e["Abonar a deuda (Lps)"] = "El abono no puede ser mayor que el total a pagar";
    }
    if (usaCaja) {
      if (!modo) e[lblPago] = cobro ? "Elija cómo se registra el cobro" : "Elija cómo se registra el pago";
      else if (modo === "PARCIAL" && !(montoNum > 0 && montoNum < neto)) e[lblMonto] = `Debe ser mayor que 0 y menor que L. ${neto.toFixed(2)}`;
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  /** Campos para el Formulario. */
  const campos = [
    ...(opciones.length > 0
      ? [
          { label: "Abonar a", value: abonoTipo, setter: setAbonoTipo, type: "select", options: opciones, error: errors["Abonar a"] },
          {
            label: "Abonar a deuda (Lps)",
            value: abono,
            setter: setAbono,
            type: "Float",
            error: errors["Abonar a deuda (Lps)"],
            tooltip: "Opcional. Parte del pago se aplica a la deuda del cliente: solo baja lo que se le paga y su deuda.",
          },
        ]
      : []),
    ...(usaCaja
      ? [
          {
            label: lblPago,
            value: pagoCaja,
            setter: setPagoCaja,
            type: "select",
            required: true,
            options: cobro
              ? [
                  { value: "TODO", label: "Registrar cobro completo" },
                  { value: "PARCIAL", label: "Cobro parcial (el resto queda por cobrar)" },
                  { value: "PENDIENTE", label: "Cobro pendiente (no entra dinero hoy)" },
                  { value: "NINGUNO", label: "No registrar en caja chica" },
                ]
              : [
                  { value: "TODO", label: "Registrar pago completo" },
                  { value: "PARCIAL", label: "Pago parcial (el resto queda pendiente)" },
                  { value: "PENDIENTE", label: "Pago pendiente (no sale dinero hoy)" },
                  { value: "NINGUNO", label: "No registrar en caja chica" },
                ],
            error: errors[lblPago],
            tooltip: cobro
              ? "Lo que paga el comprador (total menos el abono a su deuda) entra a la caja chica. Lo pendiente se cobra después desde Caja chica."
              : "Lo que se le paga al cliente (total menos el abono a su deuda) sale de la caja chica. Lo pendiente se paga después desde Caja chica.",
          },
          ...(modo === "PARCIAL"
            ? [{ label: lblMonto, value: pagoMonto, setter: setPagoMonto, type: "Float", error: errors[lblMonto] }]
            : []),
        ]
      : []),
  ];

  /** Líneas de solo lectura para la vista previa. */
  const resumen = [
    ...(abonoNum > 0
      ? [
          { label: "Abono a deuda", value: abonoNum, setter: () => {}, type: "Float", readOnly: true, enResumen: true, soloResumen: true, resta: true },
          { label: cobro ? "Total a cobrar al comprador (Lps)" : "Total a pagar al cliente (Lps)", value: neto, setter: () => {}, type: "Float", readOnly: true, enResumen: true, soloResumen: true },
        ]
      : []),
    ...(usaCaja && modo && modo !== "NINGUNO"
      ? [
          {
            label: cobro
              ? modo === "PENDIENTE" ? "Queda por cobrar (Lps)" : modo === "PARCIAL" ? "Por cobrar después del cobro (Lps)" : "Entra a caja chica (Lps)"
              : modo === "PENDIENTE" ? "Queda pendiente de pago (Lps)" : modo === "PARCIAL" ? "Pendiente después del pago (Lps)" : "Sale de caja chica (Lps)",
            value: modo === "PARCIAL" ? Math.max(neto - montoNum, 0) : neto,
            setter: () => {}, type: "Float", readOnly: true, enResumen: true, soloResumen: true,
          },
        ]
      : []),
  ];

  const preguntarSaldo = (saldo, monto) =>
    new Promise((resolve) =>
      modalApi.confirm({
        zIndex: 2000,
        title: "Saldo insuficiente en la caja chica",
        content: `La caja chica tiene L. ${lps(saldo)} y este pago es de L. ${lps(monto)}. ¿Desea continuar de todos modos? La caja quedará en negativo.`,
        okText: "Continuar",
        cancelText: "Cancelar",
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      }),
    );

  /**
   * Guarda la operación. `guardar(extra)` hace el POST con `extra` (abono y pago) y responde { ok, data }.
   * Si la caja no alcanza avisa y deja decidir al usuario. Responde { ok, data } o null si el usuario canceló.
   */
  const extra = {
    ...(abonoNum > 0 && { abono: abonoNum, abonoTipo: abonoTipo?.value }),
    ...(usaCaja && { pagoCaja: modo, pagoMonto: modo === "PARCIAL" ? montoNum : undefined }),
  };
  const ejecutar = async (guardar) => {
    const aPagar = !usaCaja || cobro ? 0 : // al cobrar entra dinero: no hay saldo que avisar
       modo === "TODO" ? neto : modo === "PARCIAL" ? montoNum : 0;
    let forzar = false;
    if (aPagar > 0) {
      try {
        const r = await fetch("/api/caja-chica/saldo");
        const { saldo } = r.ok ? await r.json() : {};
        if (saldo !== undefined && aPagar > saldo) {
          if (!(await preguntarSaldo(saldo, aPagar))) return null;
          forzar = true;
        }
      } catch {} // si no se pudo consultar, el servidor vuelve a validar al guardar
    }
    let res = await guardar({ ...extra, confirmarSinSaldo: forzar });
    if (!res.ok && res.data?.saldoInsuficiente) {
      if (!(await preguntarSaldo(res.data.saldo, res.data.monto))) return null;
      res = await guardar({ ...extra, confirmarSinSaldo: true });
    }
    if (res.ok) window.dispatchEvent(new Event("caja-chica-updated")); // el saldo de la caja cambia al instante
    return res;
  };

  // `extra` = abono y pago para mandarlos tal cual en el cuerpo, cuando el guardado no pasa por `ejecutar`
  return { usaCaja, campos, resumen, validar, ejecutar, limpiar, modalCtx, abonoNum, neto, modo, extra };
}
