import { aplicarAbono, moduloDeDeuda, tipoDeudaComprador, validarAbono } from "@/lib/abonoDeuda";
import { guardarPendiente, salidaPorReferencia, validarPagoCaja } from "@/lib/cajaCompra";
import { ErrorNegocio } from "@/lib/inventarioMov";
import { getPermisos } from "@/lib/permisos";
import { puedeEnModulo } from "@/lib/modulos";
import { getEmpresa } from "@/lib/empresa";
import { opcionActiva, OPCION_CAJA_COMPRAS } from "@/lib/empresa-cliente";

// Cobro al comprador en venta directa, liquidación de salida y entrega de contrato de salida:
// parte del valor puede abonarse a su deuda (préstamo/anticipo de comprador) y el resto entra a la caja chica (completo, parcial o pendiente).

/** Antes de la transacción: revisa permisos y la opción de empresa. Responde si hay abono (entonces hay que bloquear sus deudas primero). */
export async function revisarCobro(userId, { abono, abonoTipo, pagoCaja }) {
  const ab = validarAbono(abono, tipoDeudaComprador(abonoTipo), Number.MAX_SAFE_INTEGER);
  const quiereCaja = !!pagoCaja && pagoCaja !== "NINGUNO";
  if (ab.abono > 0 || quiereCaja) {
    const acc = await getPermisos(userId);
    if (ab.abono > 0 && !puedeEnModulo(acc, moduloDeDeuda(ab.tipo), "crear")) throw new ErrorNegocio("No tiene permiso para abonar a esta deuda.", 403);
    if (quiereCaja) {
      if (!opcionActiva((await getEmpresa()).funciones, OPCION_CAJA_COMPRAS)) throw new ErrorNegocio("La empresa no tiene activado el cobro por caja chica.", 403);
      if (!puedeEnModulo(acc, "caja-chica", "crear")) throw new ErrorNegocio("No tiene permiso para registrar en la caja chica.", 403);
    }
  }
  return ab.abono > 0;
}

const REF = { VENTA: (id) => ({ compraId: id }), LIQSALIDA: (id) => ({ liqSalidaID: id }), ENTREGASALIDA: (id) => ({ detalleSalidaID: id }) };

/** Dentro de la transacción, con la operación ya creada: aplica el abono, registra la Entrada en caja y guarda lo que falta cobrar. */
export async function registrarCobro(tx, { tipo, id, compradorID, total, body, userId }) {
  const ab = validarAbono(body.abono, tipoDeudaComprador(body.abonoTipo), total);
  if (ab.abono > 0) await aplicarAbono(tx, ab.tipo, compradorID, ab.abono, REF[tipo](id));
  const pago = validarPagoCaja(body.pagoCaja, body.pagoMonto, total, ab.abono);
  await salidaPorReferencia(tx, { tipo, id, compradorID }, pago.pagado, userId);
  await guardarPendiente(tx, tipo, id, pago.pendiente);
  return { abono: ab.abono, pendiente: pago.pendiente };
}
