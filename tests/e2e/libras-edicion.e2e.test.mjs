// LIBRAS Y DATOS DIGITADOS al crear y al EDITAR: compra, venta, depósito y entregas de contrato.
// HTTP contra el servidor de desarrollo (base B&D). Se borran las filas de prueba y se restaura el inventario.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../setup/db.mjs";
import { oroDesdeLibras } from "@/lib/calculoCafe";
import { usuarioConPermisos, borrarUsuariosDePrueba, borrarCompras } from "./helpers.mjs";

let op, cli, comp, prod, prodFila, saldosAntes, saldosLbAntes;
const compras = [], depositos = [], contratos = [], contratosSalida = [], detalles = [], detallesSalida = [];
const NOTA = "QA libras";
const num = (v) => (v == null ? null : Number(v));

before(async () => {
  op = await usuarioConPermisos("LIBRAS", [], { conAdmin: true });
  cli = await prisma.cliente.findFirst({ select: { clienteID: true } });
  comp = await prisma.compradores.findFirst({ select: { compradorId: true } });
  const invs = await prisma.inventariocliente.findMany({ orderBy: { cantidadQQ: "desc" } });
  prod = invs[0].productoID;
  prodFila = await prisma.producto.findUnique({ where: { productID: prod } });
  saldosAntes = Object.fromEntries(invs.map((i) => [i.productoID, Number(i.cantidadQQ)]));
  saldosLbAntes = Object.fromEntries(invs.map((i) => [i.productoID, Number(i.pesoBrutoLb)]));
});

after(async () => {
  await borrarCompras(compras);
  const refsDep = depositos.map((id) => `Deposito #${id}`).concat(depositos.map((id) => `Depósito #${id}`));
  if (depositos.length) {
    await prisma.movimientoinventario.deleteMany({ where: { referenciaTipo: { in: refsDep } } });
    await prisma.deposito.deleteMany({ where: { depositoID: { in: depositos } } });
  }
  if (detalles.length) {
    await prisma.movimientoinventario.deleteMany({ where: { referenciaTipo: { in: detalles.map((id) => `EntregaContrato #${id}`) } } });
    await prisma.detallecontrato.deleteMany({ where: { detalleID: { in: detalles } } });
  }
  if (contratos.length) {
    await prisma.cierrecontrato.deleteMany({ where: { contratoID: { in: contratos } } });
    await prisma.contrato.deleteMany({ where: { contratoID: { in: contratos } } });
  }
  if (contratosSalida.length) {
    await prisma.movimientoinventario.deleteMany({ where: { referenciaTipo: { in: ["Entrega Contrato Salida", "Edición Entrega Contrato (Inc)", "Edición Entrega Contrato (Dec)", "Anulación Entrega Contrato"] }, referenciaID: { in: contratosSalida } } });
    await prisma.detalleContratoSalida.deleteMany({ where: { contratoID: { in: contratosSalida } } });
    await prisma.contratoSalida.deleteMany({ where: { contratoID: { in: contratosSalida } } });
  }
  for (const [productoID, cantidadQQ] of Object.entries(saldosAntes))
    await prisma.inventariocliente.update({ where: { productoID: Number(productoID) }, data: { cantidadQQ, pesoBrutoLb: saldosLbAntes[productoID] } });
  await borrarUsuariosDePrueba();
  await prisma.$disconnect();
});

const compra = (extra = {}) => ({
  clienteID: cli.clienteID, compraTipoDocumento: "Factura", compraTipoCafe: prod,
  compraPrecioQQ: 100, compraCantidadQQ: 2, compraTotal: 200, compraTotalSacos: 1, compraRetencio: 0,
  compraEn: "Compra Directa", compraDescripcion: NOTA, ...extra,
});
const leerCompra = (id) => prisma.compra.findUnique({ where: { compraId: id } });

test("COMPRA nueva guarda libras, % de daño, descuento primero y rebaja uva", async () => {
  const r = await op.pedir("/api/compras", {
    method: "POST",
    body: compra({ compraPesoBrutoLb: 300.5, compraPorcDano: 2.5, compraDescuentoPrimero: true, compraRebajaUva: 4.25 }),
  });
  assert.equal(r.status, 201, r.texto.slice(0, 200));
  compras.push(r.json.compraId);
  const c = await leerCompra(r.json.compraId);
  assert.equal(num(c.compraPesoBrutoLb), 300.5);
  assert.equal(c.compraPesoEstimado, false);
  assert.equal(num(c.compraPorcDano), 2.5);
  assert.equal(c.compraDescuentoPrimero, true);
  assert.equal(num(c.compraRebajaUva), 4.25);
});

const saldoLb = async () => num((await prisma.inventariocliente.findUnique({ where: { productoID: prod } })).pesoBrutoLb);
const movimientoDe = (id) => prisma.movimientoinventario.findFirst({ where: { referenciaTipo: `Compra directa #${id}` } });

test("INVENTARIO y movimiento llevan QQ oro y libras: crear, editar y anular", async () => {
  const base = await saldoLb();
  const r = await op.pedir("/api/compras", { method: "POST", body: compra({ compraPesoBrutoLb: 300 }) });
  assert.equal(r.status, 201, r.texto.slice(0, 200));
  const id = r.json.compraId;
  compras.push(id);
  assert.equal(Math.round((await saldoLb() - base) * 100) / 100, 300);
  let m = await movimientoDe(id);
  assert.equal(num(m.pesoBrutoLb), 300);
  assert.equal(m.pesoEstimado, false);

  const e = await op.pedir(`/api/compras/${id}`, { method: "PUT", body: compra({ compraPesoBrutoLb: 450 }) });
  assert.equal(e.status, 200, e.texto.slice(0, 200));
  assert.equal(Math.round((await saldoLb() - base) * 100) / 100, 450);
  m = await movimientoDe(id);
  assert.equal(num(m.pesoBrutoLb), 450);

  const d = await op.pedir(`/api/compras/${id}`, { method: "DELETE" });
  assert.equal(d.status, 200, d.texto.slice(0, 200));
  assert.equal(Math.round((await saldoLb() - base) * 100) / 100, 0, "anular devuelve las libras");
});

test("COMPRA editada: libras nuevas se guardan; mismo oro sin libras las conserva; otro oro sin libras las borra", async () => {
  const r = await op.pedir("/api/compras", { method: "POST", body: compra({ compraPesoBrutoLb: 300, compraPorcDano: 1 }) });
  const id = r.json.compraId;
  compras.push(id);

  const e1 = await op.pedir(`/api/compras/${id}`, { method: "PUT", body: compra({ compraPesoBrutoLb: 410, compraPorcDano: 3, compraDescuentoPrimero: true }) });
  assert.equal(e1.status, 200, e1.texto.slice(0, 200));
  let c = await leerCompra(id);
  assert.equal(num(c.compraPesoBrutoLb), 410);
  assert.equal(num(c.compraPorcDano), 3);
  assert.equal(c.compraDescuentoPrimero, true);

  // mismo oro, sin libras: el servidor no las manda y no se tocan
  const e2 = await op.pedir(`/api/compras/${id}`, { method: "PUT", body: compra({ compraDescripcion: `${NOTA} editada` }) });
  assert.equal(e2.status, 200, e2.texto.slice(0, 200));
  c = await leerCompra(id);
  assert.equal(num(c.compraPesoBrutoLb), 410, "no debe tocar las libras si no se mandan");
  assert.equal(num(c.compraPorcDano), 3, "los campos que no se mandan (ventas) no se tocan");
});

test("COMPRA vieja estimada: al editar con libras reales deja de ser estimada", async () => {
  const r = await op.pedir("/api/compras", { method: "POST", body: compra({ compraPesoBrutoLb: 100 }) });
  const id = r.json.compraId;
  compras.push(id);
  await prisma.compra.update({ where: { compraId: id }, data: { compraPesoEstimado: true } });
  // la pantalla reenvía las mismas libras al editar otro dato: sigue estimada
  const mismo = await op.pedir(`/api/compras/${id}`, { method: "PUT", body: compra({ compraPesoBrutoLb: 100.01, compraDescripcion: `${NOTA} otra` }) });
  assert.equal(mismo.status, 200, mismo.texto.slice(0, 200));
  assert.equal((await leerCompra(id)).compraPesoEstimado, true, "las mismas libras no vuelven real un estimado");
  const e = await op.pedir(`/api/compras/${id}`, { method: "PUT", body: compra({ compraPesoBrutoLb: 222 }) });
  assert.equal(e.status, 200, e.texto.slice(0, 200));
  const c = await leerCompra(id);
  assert.equal(num(c.compraPesoBrutoLb), 222);
  assert.equal(c.compraPesoEstimado, false);
});

test("VENTA directa guarda libras; cambiar el oro sin libras las borra; con libras nuevas las guarda", async () => {
  const venta = (extra = {}) => ({
    compradorID: comp.compradorId, compraTipoCafe: prod, compraCantidadQQ: 1, compraTotalSacos: 0,
    compraPrecioQQ: 100, compraTotal: 100, compraDescripcion: NOTA, compraMovimiento: "Salida", ...extra,
  });
  const r = await op.pedir("/api/Venta", { method: "POST", body: venta({ compraPesoBrutoLb: 150 }) });
  assert.equal(r.status, 201, r.texto.slice(0, 200));
  const id = r.json.compraId;
  compras.push(id);
  assert.equal(num((await leerCompra(id)).compraPesoBrutoLb), 150);

  const e1 = await op.pedir(`/api/Venta/${id}`, { method: "PUT", body: venta({ compraCantidadQQ: 1.5, compraTotal: 150 }) });
  assert.equal(e1.status, 200, e1.texto.slice(0, 200));
  assert.equal((await leerCompra(id)).compraPesoBrutoLb, null, "otro oro sin libras nuevas: se borran");

  const e2 = await op.pedir(`/api/Venta/${id}`, { method: "PUT", body: venta({ compraCantidadQQ: 1.5, compraTotal: 150, compraPesoBrutoLb: 175 }) });
  assert.equal(e2.status, 200, e2.texto.slice(0, 200));
  assert.equal(num((await leerCompra(id)).compraPesoBrutoLb), 175);
});

test("DEPÓSITO guarda libras y descuento primero; editar exige libras y calcula el oro con la fórmula", async () => {
  const body = (extra = {}) => ({
    clienteID: cli.clienteID, depositoTipoCafe: prod, depositoCantidadQQ: 2, depositoTotalSacos: 1,
    depositoEn: "Bodega", depositoDescripcion: NOTA, depositoRetencion: 1.92, ...extra,
  });
  const r = await op.pedir("/api/deposito", { method: "POST", body: body({ depositoPesoBrutoLb: 260, depositoDescuentoPrimero: true }) });
  assert.equal(r.status, 201, r.texto.slice(0, 200));
  const d = await prisma.deposito.findFirst({ where: { depositoDescripcion: NOTA, clienteID: cli.clienteID }, orderBy: { depositoID: "desc" } });
  depositos.push(d.depositoID);
  assert.equal(num(d.depositoPesoBrutoLb), 260);
  assert.equal(d.depositoDescuentoPrimero, true);
  assert.equal(d.depositoPesoEstimado, false);

  // sin libras no se puede editar: el oro no se digita
  const sinLb = await op.pedir(`/api/deposito/${d.depositoID}`, { method: "PUT", body: { observaciones: NOTA } });
  assert.equal(sinLb.status, 400, sinLb.texto.slice(0, 200));

  const e1 = await op.pedir(`/api/deposito/${d.depositoID}`, { method: "PUT", body: { observaciones: NOTA, pesoBrutoLb: 390, totalSacos: 1 } });
  assert.equal(e1.status, 200, e1.texto.slice(0, 200));
  const x = await prisma.deposito.findUnique({ where: { depositoID: d.depositoID } });
  assert.equal(num(x.depositoPesoBrutoLb), 390);
  assert.equal(x.depositoPesoEstimado, false);
  assert.equal(num(x.depositoCantidadQQ), oroDesdeLibras(prodFila, 390, 1, true).oro, "el oro sale de la fórmula (con el descuento primero guardado)");
  assert.equal(x.depositoDescuentoPrimero, true, "el descuento primero no se toca al editar");
});

test("ENTREGA de contrato de compra guarda libras; editar exige libras y calcula el oro", async () => {
  const modelo = await prisma.contrato.findFirst();
  assert.ok(modelo, "se necesita un contrato de ejemplo en desarrollo");
  const c = await prisma.contrato.create({
    data: {
      contratoclienteID: cli.clienteID, contratoFecha: new Date(), contratoMovimiento: modelo.contratoMovimiento,
      contratoTipoCafe: prod, contratoPrecio: 100, contratoCantidadQQ: 10, contratoTotalLps: 1000,
      contratoEn: modelo.contratoEn, contratoDescripcion: NOTA, estado: "Pendiente",
    },
  });
  contratos.push(c.contratoID);
  const r = await op.pedir("/api/contratos/entregar", {
    method: "POST",
    body: { contratoID: c.contratoID, clienteID: cli.clienteID, tipoCafe: prod, cantidadQQ: 1, precioQQ: 100, totalSacos: 1, pesoBrutoLb: 130, descripcion: NOTA },
  });
  assert.equal(r.status, 201, r.texto.slice(0, 200));
  const id = r.json.detalleEntregaID;
  detalles.push(id);
  assert.equal(num((await prisma.detallecontrato.findUnique({ where: { detalleID: id } })).pesoBrutoLb), 130);

  assert.equal(num((await prisma.detallecontrato.findUnique({ where: { detalleID: id } })).totalSacos), 1, "la entrega guarda sus sacos");

  const sinLb = await op.pedir(`/api/contratos/detallecontrato/${id}`, { method: "PUT", body: { contratoID: c.contratoID, observaciones: NOTA } });
  assert.equal(sinLb.status, 400, sinLb.texto.slice(0, 200));

  const e1 = await op.pedir(`/api/contratos/detallecontrato/${id}`, { method: "PUT", body: { contratoID: c.contratoID, observaciones: NOTA, pesoBrutoLb: 65, totalSacos: 1 } });
  assert.equal(e1.status, 200, e1.texto.slice(0, 200));
  const x = await prisma.detallecontrato.findUnique({ where: { detalleID: id } });
  assert.equal(num(x.pesoBrutoLb), 65);
  assert.equal(x.pesoEstimado, false);
  assert.equal(num(x.cantidadQQ), oroDesdeLibras(prodFila, 65, 1).oro, "el oro sale de la fórmula");
});

test("ENTREGA de contrato de salida guarda libras; editar exige libras y calcula el oro", async () => {
  const c = await prisma.contratoSalida.create({
    data: {
      compradorID: comp.compradorId, contratoFecha: new Date(), contratoMovimiento: "Salida", // el único contrato de salida de desarrollo está anulado: se crea uno vigente
      contratoTipoCafe: prod, contratoPrecio: 100, contratoCantidadQQ: 10, contratoTotalLps: 1000,
      contratoDescripcion: NOTA, estado: "Pendiente",
    },
  });
  contratosSalida.push(c.contratoID);
  const r = await op.pedir("/api/contratoSalida/entregar", {
    method: "POST",
    body: { contratoID: c.contratoID, clienteID: cli.clienteID, tipoCafe: prod, cantidadQQ: 1, precioQQ: 100, totalSacos: 1, pesoBrutoLb: 140, descripcion: NOTA },
  });
  assert.equal(r.status, 201, r.texto.slice(0, 200));
  const id = r.json.detalleEntregaID;
  detallesSalida.push(id);
  assert.equal(num((await prisma.detalleContratoSalida.findUnique({ where: { detalleID: id } })).pesoBrutoLb), 140);

  assert.equal(num((await prisma.detalleContratoSalida.findUnique({ where: { detalleID: id } })).totalSacos), 1, "la entrega guarda sus sacos");

  const sinLb = await op.pedir(`/api/contratoSalida/detallecontrato/${id}`, { method: "PUT", body: { contratoID: c.contratoID, observaciones: NOTA } });
  assert.equal(sinLb.status, 400, sinLb.texto.slice(0, 200));

  const e1 = await op.pedir(`/api/contratoSalida/detallecontrato/${id}`, { method: "PUT", body: { contratoID: c.contratoID, observaciones: NOTA, pesoBrutoLb: 70, totalSacos: 1 } });
  assert.equal(e1.status, 200, e1.texto.slice(0, 200));
  const x = await prisma.detalleContratoSalida.findUnique({ where: { detalleID: id } });
  assert.equal(num(x.pesoBrutoLb), 70);
  assert.equal(num(x.cantidadQQ), oroDesdeLibras(prodFila, 70, 1).oro, "el oro sale de la fórmula");
});
