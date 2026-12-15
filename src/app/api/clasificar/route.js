import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { ErrorNegocio, TX_ESPERA, redondear, respuestaError } from "@/lib/inventarioMov";
import { siguienteCodigo, validarFicha, guardarSeco, CAMPOS_SECO, SQL_PENDIENTES as PENDIENTES } from "@/lib/lotes";

export async function GET(req) {
  const s = await checkRole(req);
  if (s instanceof Response) return s;
  try {
    const filas = await prisma.$queryRawUnsafe(`${PENDIENTES} ORDER BY m.movimientoID DESC`);
    const pendientes = filas
      .map((f) => ({ ...f, cantidadQQ: Number(f.cantidadQQ), cantidadSacos: Number(f.cantidadSacos), pesoBrutoLb: f.pesoBrutoLb == null ? null : Number(f.pesoBrutoLb), clasificadoQQ: Number(f.clasificadoQQ) }))
      .map((f) => ({ ...f, pendienteQQ: redondear(f.cantidadQQ - f.clasificadoQQ) }))
      .filter((f) => f.pendienteQQ > 0);
    const saldos = await prisma.$queryRaw`
      SELECT l.loteID AS loteOrigenID, l.fecha, l.codigo, l.productoID, p.productName AS producto, l.cantidadQQ, l.saldoQQ
      FROM lote l JOIN producto p ON p.productID = l.productoID
      WHERE l.origen = 'SALDO_ANTERIOR' AND l.saldoQQ > 0 ORDER BY l.loteID`;
    pendientes.push(...saldos.map((l) => ({
      loteOrigenID: l.loteOrigenID, fecha: l.fecha, referenciaTipo: `Saldo anterior ${l.codigo}`, productoID: l.productoID, producto: l.producto,
      cliente: "", comprador: null, clienteID: null, compradorID: null, cantidadQQ: Number(l.cantidadQQ), pendienteQQ: Number(l.saldoQQ),
    })));
    const lotes = await prisma.$queryRaw`
      SELECT l.loteID, l.codigo, l.fecha, l.origen, l.estado, l.variedadID, l.calidadID, l.fincaID, l.clienteID, l.observaciones, l.cantidadQQ, l.saldoQQ, l.humedad, l.pesoRecibido, l.unidadPeso, l.responsable, l.imperfectoPct, l.imperfectoPeso, l.exportablePct, l.exportablePeso, l.rendimiento, l.cerezaSecaPct, l.cerezaSecaPeso, l.cascaraPct, l.cascaraPeso, l.granoPeladoPct, l.granoPeladoPeso, l.tazaLimpias, l.tazaDanio, l.descripcionDanio, p.productName AS producto,
             (SELECT a.totalDefectos FROM analisis_defecto a WHERE a.loteID = l.loteID AND a.estado = 'Activo' ORDER BY a.analisisID DESC LIMIT 1) AS defectosTotal,
             (SELECT a.muestraG FROM analisis_defecto a WHERE a.loteID = l.loteID AND a.estado = 'Activo' ORDER BY a.analisisID DESC LIMIT 1) AS defectosMuestraG,
             v.nombre AS variedad, q.nombre AS calidad, f.nombre AS finca,
             TRIM(CONCAT(COALESCE(cl.clienteNombre, ''), ' ', COALESCE(cl.clienteApellido, ''))) AS cliente, co.compradorNombre AS comprador
      FROM lote l JOIN producto p ON p.productID = l.productoID
      LEFT JOIN cliente cl ON cl.clienteID = l.clienteID LEFT JOIN compradores co ON co.compradorId = l.compradorID
      LEFT JOIN variedad v ON v.variedadID = l.variedadID LEFT JOIN calidad q ON q.calidadID = l.calidadID LEFT JOIN finca f ON f.fincaID = l.fincaID
      ORDER BY l.loteID DESC LIMIT 200`;
    return Response.json({ pendientes, lotes: lotes.map((l) => ({ ...l, cantidadQQ: Number(l.cantidadQQ), saldoQQ: Number(l.saldoQQ), humedad: l.humedad == null ? null : Number(l.humedad), defectosTotal: l.defectosTotal == null ? null : Number(l.defectosTotal), defectosMuestraG: l.defectosMuestraG == null ? null : Number(l.defectosMuestraG), pesoRecibido: l.pesoRecibido == null ? null : Number(l.pesoRecibido), ...Object.fromEntries(["imperfectoPct", "imperfectoPeso", "exportablePct", "exportablePeso", ...CAMPOS_SECO.filter((k) => k !== "descripcionDanio")].map((k) => [k, l[k] == null ? null : Number(l[k])])) })) });
  } catch (e) {
    return respuestaError(e, "Error al obtener los ingresos por clasificar");
  }
}

export async function POST(req) {
  const s = await checkRole(req);
  if (s instanceof Response) return s;
  try {
    const body = await req.json().catch(() => ({}));
    // Sin responsable escrito, lo es quien clasifica (el usuario de la sesión).
    const f = validarFicha({ ...body, responsable: String(body.responsable ?? "").trim() || s.user.name || s.user.email });
    const lote = await prisma.$transaction(async (tx) => {
      const [cosecha] = await tx.$queryRaw`SELECT cosechaID, nombre FROM cosecha WHERE estado = 'Abierta' ORDER BY cosechaID DESC LIMIT 1 FOR UPDATE`;
      if (!cosecha) throw new ErrorNegocio("No hay una cosecha abierta");
      let origen; // { productoID, fecha, clienteID, compradorID, sacos, ref }
      if (f.loteOrigenID) {
        await tx.$queryRaw`SELECT loteID FROM lote WHERE loteID = ${f.loteOrigenID} FOR UPDATE`;
        const sa = await tx.lote.findUnique({ where: { loteID: f.loteOrigenID } });
        if (!sa || sa.origen !== "SALDO_ANTERIOR") throw new ErrorNegocio("Ese saldo no existe o no se puede clasificar", 404);
        const saldo = Number(sa.saldoQQ);
        if (f.cantidadQQ > saldo) throw new ErrorNegocio(`Solo quedan ${saldo.toFixed(2)} QQ por clasificar en este saldo`);
        const sacos = Number(sa.cantidadQQ) > 0 ? redondear((Number(sa.cantidadSacos) * f.cantidadQQ) / Number(sa.cantidadQQ)) : 0;
        const restante = redondear(saldo - f.cantidadQQ);
        await tx.lote.update({ where: { loteID: sa.loteID }, data: { saldoQQ: restante, estado: restante > 0 ? sa.estado : "Agotado" } });
        origen = { productoID: sa.productoID, fecha: new Date(), clienteID: f.clienteID, compradorID: null, sacos, tipo: "LOTE", ref: sa.loteID, loteOrigenID: sa.loteID };
      } else {
        await tx.$queryRaw`SELECT movimientoID FROM movimientoinventario WHERE movimientoID = ${f.movimientoID} FOR UPDATE`;
        const [m] = await tx.$queryRawUnsafe(`${PENDIENTES} AND m.movimientoID = ${f.movimientoID}`);
        if (!m) throw new ErrorNegocio("Ese ingreso no existe o no se puede clasificar", 404);
        const pendiente = redondear(Number(m.cantidadQQ) - Number(m.clasificadoQQ));
        if (f.cantidadQQ > pendiente) throw new ErrorNegocio(`Solo quedan ${pendiente.toFixed(2)} QQ por clasificar en este ingreso`);
        const sacos = Number(m.cantidadQQ) > 0 ? redondear((Number(m.cantidadSacos) * f.cantidadQQ) / Number(m.cantidadQQ)) : 0;
        origen = { productoID: m.productoID, fecha: m.fecha, clienteID: m.clienteID ?? f.clienteID, compradorID: m.compradorID, sacos, tipo: "MOVIMIENTO", ref: f.movimientoID, loteOrigenID: null };
      }
      const codigo = await siguienteCodigo(tx, cosecha);
      const nuevo = await tx.lote.create({
        data: {
          codigo, productoID: origen.productoID, cosechaID: cosecha.cosechaID, fecha: origen.fecha,
          cantidadQQ: f.cantidadQQ, cantidadSacos: origen.sacos, saldoQQ: f.cantidadQQ,
          variedadID: f.variedadID, calidadID: f.calidadID, fincaID: f.fincaID, clienteID: origen.clienteID, compradorID: origen.compradorID,
          humedad: f.humedad, origen: "CLASIFICACION", referenciaTipo: origen.tipo, referenciaID: origen.ref, loteOrigenID: origen.loteOrigenID,
          observaciones: f.observaciones, usuarioId: Number(s.user.id) || null,
        },
      });
      await tx.$executeRaw`UPDATE lote SET pesoRecibido = ${f.pesoRecibido}, unidadPeso = ${f.unidadPeso}, responsable = ${f.responsable}, imperfectoPct = ${f.imperfectoPct}, imperfectoPeso = ${f.imperfectoPeso}, exportablePct = ${f.exportablePct}, exportablePeso = ${f.exportablePeso} WHERE loteID = ${nuevo.loteID}`;
      await guardarSeco(tx, nuevo.loteID, origen.productoID, f);
      return nuevo;
    }, TX_ESPERA);
    return Response.json(lote, { status: 201 });
  } catch (e) {
    return respuestaError(e, "Error al clasificar el café");
  }
}
