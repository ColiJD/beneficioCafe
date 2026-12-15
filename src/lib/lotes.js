import { ErrorNegocio, redondear } from "@/lib/inventarioMov";
import prisma from "@/lib/prisma";
import { getEmpresa } from "@/lib/empresa";
import { OPCION_TRAZABILIDAD, opcionActiva } from "@/lib/empresa-cliente";
import { PRODUCTO_SECO } from "@/lib/servicioSecado";

// Campos de la tabla 2.2 (Pergamino Seco): solo se guardan en lotes de Café Seco.
export const CAMPOS_SECO = ["rendimiento", "cerezaSecaPct", "cerezaSecaPeso", "cascaraPct", "cascaraPeso", "granoPeladoPct", "granoPeladoPeso", "tazaLimpias", "tazaDanio", "descripcionDanio"];

// shortcut: prefijo fijo; subirlo a un campo de empresa cuando otro cliente use otra sigla.
export const PREFIJO_LOTE = "CH";

/** Siguiente código de lote de la cosecha: CH-2026-001 (año = primer año del nombre de la cosecha). Llamar con la fila de la cosecha bloqueada. */
export async function siguienteCodigo(tx, cosecha) {
  const anio = String(cosecha.nombre).trim().split(/\s+/)[0];
  const base = `${PREFIJO_LOTE}-${anio}-`;
  const [{ n }] = await tx.$queryRaw`SELECT COALESCE(MAX(CAST(SUBSTRING(codigo, ${base.length + 1}) AS UNSIGNED)), 0) n FROM lote WHERE codigo LIKE ${base + "%"}`;
  return base + String(Number(n) + 1).padStart(3, "0");
}

// Ingresos al inventario (Entrada) posteriores al corte del saldo anterior, con lo que falta por clasificar.
// Una compra directa trae su proveedor; el resto se completa en la ficha.
// Se excluye el café que vuelve de un secado hecho con lote (ya tiene su propio lote) y las devoluciones por anular una entrega o liquidación:
// con lote, la anulación ya lo reintegra al lote; sin lote, la salida original nunca restó de pendientes y la devolución la compensa.
export const SQL_PENDIENTES = `
  SELECT m.movimientoID, m.fecha, m.referenciaTipo, m.cantidadQQ, m.cantidadSacos, m.pesoBrutoLb, ic.productoID, p.productName AS producto,
         c.clienteID, c.compradorID,
         TRIM(CONCAT(COALESCE(cl.clienteNombre, ''), ' ', COALESCE(cl.clienteApellido, ''))) AS cliente,
         co.compradorNombre AS comprador,
         COALESCE((SELECT SUM(l.cantidadQQ) FROM lote l WHERE l.referenciaTipo = 'MOVIMIENTO' AND l.referenciaID = m.movimientoID AND l.origen <> 'SALDO_ANTERIOR' AND l.estado <> 'Anulado'), 0) AS clasificadoQQ
  FROM movimientoinventario m
  JOIN inventariocliente ic ON ic.inventarioClienteID = m.inventarioClienteID
  JOIN producto p ON p.productID = ic.productoID
  LEFT JOIN compra c ON m.referenciaTipo LIKE 'Compra directa%' AND c.compraId = m.referenciaID
  LEFT JOIN cliente cl ON cl.clienteID = c.clienteID
  LEFT JOIN compradores co ON co.compradorId = c.compradorID
  LEFT JOIN secado sd ON m.referenciaTipo LIKE '%Secado #%' AND sd.secadoId = m.referenciaID
  WHERE m.tipoMovimiento = 'Entrada'
    AND sd.loteID IS NULL
    AND m.referenciaTipo NOT IN ('Anulación Entrega Contrato', 'Anulación Liquidación Salida')
    AND m.referenciaTipo NOT LIKE 'Anulación de Secado #%' AND m.referenciaTipo NOT LIKE 'Cancelación de Secado #%'
    AND m.movimientoID > (SELECT COALESCE(MAX(referenciaID), 0) FROM lote WHERE origen = 'SALDO_ANTERIOR')`;

// Café que salió a secar sin lote después del corte (secados vigentes): salió del inventario sin pasar por lotes y se resta de lo pendiente.
// Si el secado se anula, su devolución no cuenta como pendiente (arriba) y la salida deja de restarse (por el estado).
export const SQL_SECADO_SIN_LOTE = `
  SELECT ic.productoID, SUM(m.cantidadQQ) AS qq
  FROM movimientoinventario m
  JOIN inventariocliente ic ON ic.inventarioClienteID = m.inventarioClienteID
  JOIN secado sd ON m.referenciaTipo LIKE 'Inicio de Secado #%' AND sd.secadoId = m.referenciaID
  WHERE m.tipoMovimiento = 'Salida' AND sd.loteID IS NULL AND sd.estado NOT IN ('Anulado', 'Cancelado')
    AND m.movimientoID > (SELECT COALESCE(MAX(referenciaID), 0) FROM lote WHERE origen = 'SALDO_ANTERIOR')
  GROUP BY ic.productoID`;

/** Valida la ficha de clasificación; devuelve los datos limpios o lanza ErrorNegocio. */
export function validarFicha(b) {
  const id = (v, nombre) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw new ErrorNegocio(`Seleccione ${nombre}`);
    return n;
  };
  // Se clasifica un ingreso nuevo (movimientoID) o una parte del saldo anterior (loteOrigenID).
  const movimientoID = b.movimientoID ? id(b.movimientoID, "el ingreso a clasificar") : null;
  const loteOrigenID = b.loteOrigenID ? id(b.loteOrigenID, "el lote de saldo anterior") : null;
  if (!movimientoID && !loteOrigenID) throw new ErrorNegocio("Seleccione el ingreso o el saldo a clasificar");
  const cantidadQQ = redondear(b.cantidadQQ);
  if (!(cantidadQQ > 0)) throw new ErrorNegocio("La cantidad debe ser mayor a cero");
  // Mismo orden que el formulario: así el primer aviso es el primer campo que falta.
  const variedadID = id(b.variedadID, "la variedad");
  const calidadID = id(b.calidadID, "la calidad");
  const fincaID = id(b.fincaID, "la finca");
  const humedad = Number(b.humedad);
  if (b.humedad === "" || b.humedad == null || !(humedad >= 0 && humedad <= 100)) throw new ErrorNegocio("La humedad debe estar entre 0 y 100 %");
  const pesoRecibido = Number(b.pesoRecibido);
  if (b.pesoRecibido === "" || b.pesoRecibido == null || !(pesoRecibido > 0)) throw new ErrorNegocio("Ingrese el peso recibido");
  const unidadPeso = String(b.unidadPeso ?? "").toLowerCase();
  if (!["lb", "qq", "kg"].includes(unidadPeso)) throw new ErrorNegocio("Seleccione la unidad del peso: lb, qq o kg");
  const responsable = String(b.responsable ?? "").trim().slice(0, 100);
  if (!responsable) throw new ErrorNegocio("Escriba el nombre del responsable del análisis");
  // Proveedor (productor): opcional; solo cuenta cuando el ingreso no trae uno (saldo anterior).
  const clienteID = b.clienteID ? id(b.clienteID, "el proveedor") : null;
  // Imperfecto y exportable: manuales y opcionales (vacío = sin dato). Porcentaje de 0 a 100; peso en la unidad del peso recibido.
  const opcional = (v, nombre, max) => {
    if (v === "" || v == null) return null;
    const n = Number(v);
    if (!(n >= 0 && n <= max)) throw new ErrorNegocio(`${nombre} no es válido`);
    return redondear(n);
  };
  const imperfectoPct = opcional(b.imperfectoPct, "El porcentaje de imperfecto", 100);
  const exportablePct = opcional(b.exportablePct, "El porcentaje de exportable", 100);
  if ((imperfectoPct ?? 0) + (exportablePct ?? 0) > 100) throw new ErrorNegocio("Imperfecto y exportable suman más de 100 %");
  // Café seco (tabla 2.2): manuales y opcionales; las tazas son conteos enteros de la muestra.
  const tazas = (v, nombre) => {
    if (v === "" || v == null) return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0) throw new ErrorNegocio(`${nombre} debe ser un número entero, cero o más`);
    return n;
  };
  const seco = {
    rendimiento: opcional(b.rendimiento, "El rendimiento", 99999),
    cerezaSecaPct: opcional(b.cerezaSecaPct, "El porcentaje de cereza seca", 100), cerezaSecaPeso: opcional(b.cerezaSecaPeso, "El peso de cereza seca", 1e12),
    cascaraPct: opcional(b.cascaraPct, "El porcentaje de cáscara", 100), cascaraPeso: opcional(b.cascaraPeso, "El peso de cáscara", 1e12),
    granoPeladoPct: opcional(b.granoPeladoPct, "El porcentaje de grano pelado", 100), granoPeladoPeso: opcional(b.granoPeladoPeso, "El peso de grano pelado", 1e12),
    tazaLimpias: tazas(b.tazaLimpias, "Las tazas limpias"), tazaDanio: tazas(b.tazaDanio, "Las tazas con daño"),
    descripcionDanio: String(b.descripcionDanio ?? "").trim().slice(0, 100) || null,
  };
  return {
    movimientoID, loteOrigenID, cantidadQQ, variedadID, calidadID, fincaID, clienteID,
    humedad: redondear(humedad), pesoRecibido: redondear(pesoRecibido), unidadPeso,
    responsable, imperfectoPct, exportablePct, ...seco,
    imperfectoPeso: opcional(b.imperfectoPeso, "El peso imperfecto", 1e12), exportablePeso: opcional(b.exportablePeso, "El peso exportable", 1e12),
    observaciones: String(b.observaciones ?? "").trim().slice(0, 200) || null,
  };
}

/** Valida la edición de un lote: mismos campos de la ficha, sin ingreso ni cantidad. */
export function validarEdicion(b) {
  // shortcut: reutiliza validarFicha con un ingreso y cantidad de relleno; separar si la ficha crece.
  const { movimientoID, loteOrigenID, cantidadQQ, ...ficha } = validarFicha({ ...b, movimientoID: 1, cantidadQQ: 1 });
  return ficha;
}

/** Guarda los campos de café seco del lote; si el producto no es Café Seco quedan en null. Llamar dentro de la transacción. */
export async function guardarSeco(tx, loteID, productoID, f) {
  const [p] = await tx.$queryRaw`SELECT productName FROM producto WHERE productID = ${Number(productoID)}`;
  const v = (k) => (p?.productName === PRODUCTO_SECO ? f[k] : null);
  await tx.$executeRaw`UPDATE lote SET rendimiento = ${v("rendimiento")}, cerezaSecaPct = ${v("cerezaSecaPct")}, cerezaSecaPeso = ${v("cerezaSecaPeso")},
    cascaraPct = ${v("cascaraPct")}, cascaraPeso = ${v("cascaraPeso")}, granoPeladoPct = ${v("granoPeladoPct")}, granoPeladoPeso = ${v("granoPeladoPeso")},
    tazaLimpias = ${v("tazaLimpias")}, tazaDanio = ${v("tazaDanio")}, descripcionDanio = ${v("descripcionDanio")} WHERE loteID = ${Number(loteID)}`;
}

/** ¿La empresa usa trazabilidad por lote? Con ella encendida, secar exige un lote clasificado. */
export async function trazabilidadActiva() {
  return opcionActiva((await getEmpresa()).funciones, OPCION_TRAZABILIDAD);
}

/** Bloquea el lote y lo devuelve; error si no existe. */
async function lotear(tx, loteID) {
  await tx.$queryRaw`SELECT loteID FROM lote WHERE loteID = ${Number(loteID)} FOR UPDATE`;
  const l = await tx.lote.findUnique({ where: { loteID: Number(loteID) } });
  if (!l) throw new ErrorNegocio("El lote no existe", 404);
  return l;
}

/** Suma (o resta, con cantidad negativa) saldo al lote y ajusta su estado. Lanza si no alcanza. */
export async function moverLote(tx, loteID, cantidadQQ) {
  const l = await lotear(tx, loteID);
  const nuevo = redondear(Number(l.saldoQQ) + cantidadQQ);
  if (nuevo < 0) throw new ErrorNegocio(`El lote ${l.codigo} solo tiene ${Number(l.saldoQQ).toFixed(2)} QQ disponibles`);
  await tx.lote.update({ where: { loteID: l.loteID }, data: { saldoQQ: nuevo, estado: nuevo > 0 ? "Disponible" : "Agotado" } });
  return l;
}

/** Descuenta del lote lo que entra a secar: debe estar clasificado y ser del mismo producto. */
export async function consumirParaSecado(tx, loteID, productoID, cantidadQQ) {
  const l = await lotear(tx, loteID);
  if (l.origen === "SALDO_ANTERIOR" || !l.calidadID) throw new ErrorNegocio(`El lote ${l.codigo} no está clasificado: clasifíquelo antes de secarlo`);
  if (l.productoID !== Number(productoID)) throw new ErrorNegocio(`El lote ${l.codigo} es de otro tipo de café`);
  await moverLote(tx, loteID, -cantidadQQ);
  return l;
}

/** Al finalizar el secado nace el lote del café seco: mismo origen (variedad, calidad, finca), código <lote>-S<n>. */
export async function crearLoteSeco(tx, loteID, productoID, cantidadQQ, humedad, usuarioId) {
  const l = await lotear(tx, loteID);
  const n = (await tx.lote.count({ where: { loteOrigenID: l.loteID, origen: "SECADO" } })) + 1;
  return tx.lote.create({
    data: {
      codigo: `${l.codigo}-S${n}`, productoID: Number(productoID), cosechaID: l.cosechaID, fecha: new Date(),
      cantidadQQ, cantidadSacos: 0, saldoQQ: cantidadQQ, variedadID: l.variedadID, calidadID: l.calidadID, fincaID: l.fincaID,
      clienteID: l.clienteID, compradorID: l.compradorID, humedad, origen: "SECADO", referenciaTipo: "LOTE", referenciaID: l.loteID,
      loteOrigenID: l.loteID, usuarioId: usuarioId || null,
    },
  });
}

/** Anula el lote del café seco; solo si nadie lo ha usado todavía. */
export async function anularLoteSeco(tx, loteSalidaID) {
  const l = await lotear(tx, loteSalidaID);
  if (Number(l.saldoQQ) !== Number(l.cantidadQQ)) throw new ErrorNegocio(`El café seco del lote ${l.codigo} ya se usó: no se puede anular el secado`);
  await tx.lote.update({ where: { loteID: l.loteID }, data: { saldoQQ: 0, estado: "Anulado" } });
}

/** Lotes que pueden salir en una venta o entrega: clasificados, con saldo y del producto pedido. */
export async function lotesDisponibles(productoID) {
  const obligatorio = await trazabilidadActiva();
  if (!obligatorio || !(Number(productoID) > 0)) return { obligatorio, lotes: [] };
  const lotes = await prisma.$queryRaw`
    SELECT l.loteID, l.codigo, l.productoID, l.saldoQQ, v.nombre AS variedad, q.nombre AS calidad, f.nombre AS finca
    FROM lote l
    LEFT JOIN variedad v ON v.variedadID = l.variedadID LEFT JOIN calidad q ON q.calidadID = l.calidadID LEFT JOIN finca f ON f.fincaID = l.fincaID
    WHERE l.productoID = ${Number(productoID)} AND l.saldoQQ > 0 AND l.estado = 'Disponible' AND l.calidadID IS NOT NULL AND l.origen <> 'SALDO_ANTERIOR'
    ORDER BY l.loteID`;
  return { obligatorio, lotes: lotes.map((l) => ({ ...l, saldoQQ: Number(l.saldoQQ) })) };
}

/** Descuenta de los lotes lo que sale en una venta/entrega y lo deja registrado. `lotes` = [{loteID, cantidadQQ}] y debe sumar la cantidad. */
export async function descontarLotes(tx, lotes, productoID, cantidadQQ, tipo, referenciaID) {
  const porLote = new Map();
  for (const x of Array.isArray(lotes) ? lotes : []) {
    const q = redondear(x?.cantidadQQ);
    if (!Number.isInteger(Number(x?.loteID)) || !(q > 0)) throw new ErrorNegocio("Revise los lotes: cada uno necesita lote y cantidad mayor a cero");
    porLote.set(Number(x.loteID), redondear((porLote.get(Number(x.loteID)) ?? 0) + q));
  }
  if (!porLote.size) throw new ErrorNegocio("Seleccione el lote de donde sale el café");
  const suma = redondear([...porLote.values()].reduce((a, b) => a + b, 0));
  if (Math.abs(suma - redondear(cantidadQQ)) > 0.01) throw new ErrorNegocio(`Los lotes suman ${suma.toFixed(2)} QQ y la salida es de ${redondear(cantidadQQ).toFixed(2)} QQ`);
  // En orden de id: dos salidas simultáneas bloquean los lotes en el mismo orden y no se traban entre sí.
  for (const [loteID, q] of [...porLote].sort((a, b) => a[0] - b[0])) {
    const l = await lotear(tx, loteID);
    if (l.origen === "SALDO_ANTERIOR" || !l.calidadID) throw new ErrorNegocio(`El lote ${l.codigo} no está clasificado: clasifíquelo antes de usarlo`);
    if (l.estado === "Anulado") throw new ErrorNegocio(`El lote ${l.codigo} está anulado`);
    if (l.productoID !== Number(productoID)) throw new ErrorNegocio(`El lote ${l.codigo} es de otro tipo de café`);
    await moverLote(tx, loteID, -q);
    await tx.$executeRaw`INSERT INTO lotemovimiento (loteID, referenciaTipo, referenciaID, cantidadQQ) VALUES (${loteID}, ${tipo}, ${Number(referenciaID)}, ${q})`;
  }
}

/** Devuelve a sus lotes lo que consumió una venta/entrega que se anula. Sin registros (operación anterior a los lotes) no hace nada. */
export async function devolverLotes(tx, tipo, referenciaID) {
  const filas = await tx.$queryRaw`SELECT loteMovID, loteID, cantidadQQ FROM lotemovimiento WHERE referenciaTipo = ${tipo} AND referenciaID = ${Number(referenciaID)} AND revertido = 0 ORDER BY loteID FOR UPDATE`;
  for (const f of filas) {
    await moverLote(tx, f.loteID, Number(f.cantidadQQ));
    await tx.$executeRaw`UPDATE lotemovimiento SET revertido = 1 WHERE loteMovID = ${f.loteMovID}`;
  }
}

/** Un ingreso ya clasificado no se anula ni cambia de cantidad: primero se anula su lote en Clasificar café (así lotes e inventario no se descuadran). */
export async function exigirSinClasificar(tx, movimientoID) {
  if (!movimientoID) return;
  const [l] = await tx.$queryRaw`SELECT codigo FROM lote WHERE referenciaTipo = 'MOVIMIENTO' AND referenciaID = ${Number(movimientoID)} AND origen <> 'SALDO_ANTERIOR' AND estado <> 'Anulado' LIMIT 1`;
  if (l) throw new ErrorNegocio(`Este ingreso ya está clasificado en el lote ${l.codigo}: anule el lote en Clasificar café antes de modificarlo o anularlo`);
  // Un ingreso anterior al corte vive dentro del saldo anterior: cambiarlo descuadra ese lote.
  const [{ corte }] = await tx.$queryRaw`SELECT MAX(referenciaID) corte FROM lote WHERE origen = 'SALDO_ANTERIOR'`;
  if (corte && Number(movimientoID) <= Number(corte)) throw new ErrorNegocio("Este ingreso forma parte del saldo anterior (ya contado en su lote): no se puede modificar ni anular desde aquí");
}

/** ¿La venta/entrega salió de lotes? Entonces no se cambia su cantidad ni su café: se anula y se registra otra. */
export async function tieneLotes(tx, tipo, referenciaID) {
  const [{ n }] = await tx.$queryRaw`SELECT COUNT(*) n FROM lotemovimiento WHERE referenciaTipo = ${tipo} AND referenciaID = ${Number(referenciaID)} AND revertido = 0`;
  return Number(n) > 0;
}
