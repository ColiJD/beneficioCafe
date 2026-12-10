import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { ErrorNegocio, respuestaError } from "@/lib/inventarioMov";
import { CAMPOS_SECO } from "@/lib/lotes";

const LOTE = (id) => prisma.$queryRaw`
  SELECT l.loteID, l.codigo, l.fecha, l.origen, l.estado, l.cantidadQQ, l.saldoQQ, l.humedad, l.pesoRecibido, l.unidadPeso, l.responsable, l.imperfectoPct, l.imperfectoPeso, l.exportablePct, l.exportablePeso, l.rendimiento, l.cerezaSecaPct, l.cerezaSecaPeso, l.cascaraPct, l.cascaraPeso, l.granoPeladoPct, l.granoPeladoPeso, l.tazaLimpias, l.tazaDanio, l.descripcionDanio, l.referenciaTipo, l.referenciaID, l.loteOrigenID,
         p.productName AS producto, v.nombre AS variedad, q.nombre AS calidad, f.nombre AS finca,
         TRIM(CONCAT(COALESCE(cl.clienteNombre, ''), ' ', COALESCE(cl.clienteApellido, ''))) AS cliente, co.compradorNombre AS comprador
  FROM lote l JOIN producto p ON p.productID = l.productoID
  LEFT JOIN variedad v ON v.variedadID = l.variedadID LEFT JOIN calidad q ON q.calidadID = l.calidadID LEFT JOIN finca f ON f.fincaID = l.fincaID
  LEFT JOIN cliente cl ON cl.clienteID = l.clienteID LEFT JOIN compradores co ON co.compradorId = l.compradorID
  WHERE l.loteID = ${id}`;

const num = (v) => (v == null ? v : Number(v));
const fila = (l) => ({ ...l, cantidadQQ: num(l.cantidadQQ), saldoQQ: num(l.saldoQQ), humedad: num(l.humedad), pesoRecibido: num(l.pesoRecibido), imperfectoPct: num(l.imperfectoPct), imperfectoPeso: num(l.imperfectoPeso), exportablePct: num(l.exportablePct), exportablePeso: num(l.exportablePeso), ...Object.fromEntries(CAMPOS_SECO.filter((k) => k !== "descripcionDanio").map((k) => [k, num(l[k])])) });

// Historia de un lote: de dónde viene (ingreso, saldo anterior o lote madre), qué se hizo con él (secados, ventas, entregas,
// liquidaciones, transferencias) y qué lotes nacieron de él.
export async function GET(req, { params }) {
  const s = await checkRole(req);
  if (s instanceof Response) return s;
  try {
    const id = Number((await params).id);
    const [lote] = Number.isInteger(id) ? await LOTE(id) : [];
    if (!lote) throw new ErrorNegocio("El lote no existe", 404);

    // Ingreso de origen
    let origen = null;
    if (lote.referenciaTipo === "MOVIMIENTO") {
      const [m] = await prisma.$queryRaw`SELECT movimientoID, fecha, referenciaTipo, cantidadQQ FROM movimientoinventario WHERE movimientoID = ${lote.referenciaID}`;
      origen = m ? { tipo: "Ingreso", texto: m.referenciaTipo, fecha: m.fecha, cantidadQQ: num(m.cantidadQQ) } : null;
    } else if (lote.origen === "SALDO_ANTERIOR") {
      origen = { tipo: "Saldo anterior", texto: "Existencia previa a la trazabilidad", fecha: lote.fecha, cantidadQQ: num(lote.cantidadQQ) };
    }

    // Cadena de lotes madre (clasificado desde saldo anterior, o seco que viene de un lote húmedo)
    const madres = [];
    for (let actual = lote.loteOrigenID, n = 0; actual && n < 6; n++) {
      const [m] = await LOTE(actual);
      if (!m) break;
      madres.push(fila(m));
      actual = m.loteOrigenID;
    }

    const derivados = (await prisma.$queryRaw`SELECT loteID, codigo, origen, estado, cantidadQQ, saldoQQ, fecha FROM lote WHERE loteOrigenID = ${id} ORDER BY loteID`).map(fila);

    // Qué consumió el lote: ventas, entregas, liquidaciones y transferencias
    const consumos = (await prisma.$queryRaw`
      SELECT lm.loteMovID, lm.referenciaTipo, lm.referenciaID, lm.cantidadQQ, lm.revertido, lm.creadoEn,
        CASE lm.referenciaTipo
          WHEN 'VENTA' THEN (SELECT co.compradorNombre FROM compra c JOIN compradores co ON co.compradorId = c.compradorID WHERE c.compraId = lm.referenciaID)
          WHEN 'ENTREGA' THEN (SELECT co.compradorNombre FROM detalleContratoSalida d JOIN contratoSalida cs ON cs.contratoID = d.contratoID JOIN compradores co ON co.compradorId = cs.compradorID WHERE d.detalleID = lm.referenciaID)
          WHEN 'LIQSALIDA' THEN (SELECT co.compradorNombre FROM liqsalida ls JOIN compradores co ON co.compradorId = ls.compradorID WHERE ls.liqSalidaID = lm.referenciaID)
          WHEN 'TRANSFERENCIA' THEN (SELECT m.referenciaTipo FROM movimientoinventario m WHERE m.movimientoID = lm.referenciaID)
        END AS detalle
      FROM lotemovimiento lm WHERE lm.loteID = ${id} ORDER BY lm.loteMovID`).map((c) => ({ ...c, cantidadQQ: num(c.cantidadQQ), revertido: !!c.revertido }));

    // Secados: el que consumió este lote y el que lo produjo
    const secados = (await prisma.$queryRaw`
      SELECT secadoId, fechaInicio, fechaFin, estado, cantidadEntradaQQ, cantidadSalidaQQ, loteID, loteSalidaID FROM secado
      WHERE loteID = ${id} OR loteSalidaID = ${id} ORDER BY secadoId`).map((x) => ({
      ...x, cantidadEntradaQQ: num(x.cantidadEntradaQQ), cantidadSalidaQQ: num(x.cantidadSalidaQQ), rol: x.loteSalidaID === id ? "produjo" : "consumió",
    }));

    return Response.json({ lote: fila(lote), origen, madres, derivados, consumos, secados });
  } catch (e) {
    return respuestaError(e, "Error al consultar la trazabilidad del lote");
  }
}
