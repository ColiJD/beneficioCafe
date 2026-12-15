import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import dayjs from "dayjs";
import QRCode from "qrcode";
import { blancoYNegro } from "./impresionBN";
import { logoSync } from "@/lib/empresa-cliente";
import { generarReportePDF } from "./FormatoDoc";
import { fasesLote, esSeco } from "@/lib/fasesLote";
import { DEFECTOS } from "@/lib/defectos";

// PDF de Clasificar café: "Por clasificar", "Lotes" y la ficha de un lote. Cada uno se exporta por separado.
const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const proveedor = (p) => p.cliente || p.comprador || "";
const pctPeso = (pct, peso, u) => [pct != null && `${pct} %`, peso != null && `${peso} ${u ?? ""}`.trim()].filter(Boolean).join(" · ") || "—";
const dec = (v, suf = "") => (v == null ? "—" : `${Number(v).toFixed(2)}${suf}`);
const NOMBRE_DEF = Object.fromEntries([...DEFECTOS.P, ...DEFECTOS.S]);
const ORIGEN = { VENTA: "Venta directa", ENTREGA: "Entrega de contrato", LIQSALIDA: "Liquidación de salida", TRANSFERENCIA: "Transferencia" };

export const pdfPorClasificar = (filas) =>
  generarReportePDF(
    filas.map((p) => ({ ingreso: p.referenciaTipo, fecha: dia(p.fecha), producto: p.producto, proveedor: proveedor(p), ingresoQQ: Number(p.cantidadQQ), pendienteQQ: Number(p.pendienteQQ) })),
    {},
    [
      { header: "Ingreso", key: "ingreso" },
      { header: "Fecha", key: "fecha" },
      { header: "Producto", key: "producto" },
      { header: "Proveedor", key: "proveedor" },
      { header: "Ingresó (QQ)", key: "ingresoQQ", format: "numero", isCantidad: true },
      { header: "Por clasificar (QQ)", key: "pendienteQQ", format: "numero", isCantidad: true },
    ],
    { title: "Ingresos por clasificar", orientation: "portrait" },
  );

export const pdfLotes = (filas, { anulados = false } = {}) =>
  generarReportePDF(
    filas.map((l) => {
      const f = fasesLote(l);
      return {
        lote: l.codigo + (l.estado === "Anulado" ? " (anulado)" : ""),
        fecha: dia(l.fecha),
        producto: l.producto,
        proveedor: proveedor(l),
        cafe: [l.variedad, l.calidad].filter(Boolean).join(" · "),
        finca: l.finca ?? "",
        avance: f ? `${f.filter((x) => x.estado === "completa").length} de 3` : "",
        cantidadQQ: Number(l.cantidadQQ),
        saldoQQ: Number(l.saldoQQ),
      };
    }),
    { nombreFiltro: anulados ? "Incluye lotes anulados" : "" },
    [
      { header: "Lote", key: "lote" },
      { header: "Fecha", key: "fecha" },
      { header: "Producto", key: "producto" },
      { header: "Proveedor", key: "proveedor" },
      { header: "Café", key: "cafe" },
      { header: "Finca", key: "finca" },
      { header: "Fases completas", key: "avance" },
      { header: "QQ", key: "cantidadQQ", format: "numero", isCantidad: true },
      { header: "Saldo QQ", key: "saldoQQ", format: "numero", isCantidad: true },
    ],
    { title: "Lotes de café", orientation: "portrait" },
  );

// Ficha de un lote: sus tres fases, los análisis de defectos y su historia (traza = respuesta de /trazabilidad).
export const pdfFichaLote = ({ lote: l, madres = [], origen, secados = [], consumos = [], derivados = [] }, analisis = []) => {
  const doc = blancoYNegro(new jsPDF({ orientation: "portrait", unit: "mm", format: "letter" }));
  const W = doc.internal.pageSize.width, H = doc.internal.pageSize.height, m = 15;
  const u = l.unidadPeso ?? "";

  doc.setFillColor(41, 128, 185);
  doc.rect(0, 0, W, 28, "F");
  try { doc.addImage(logoSync(), "PNG", m, 5, 18, 18); } catch {}
  doc.setTextColor(255, 255, 255).setFont("helvetica", "bold").setFontSize(18);
  doc.text(`Lote ${l.codigo}`, W / 2, 13, { align: "center" });
  doc.setFont("helvetica", "normal").setFontSize(9);
  doc.text(`${l.producto} · ${dia(l.fecha)} · ${l.estado} · Generado el ${dayjs().format("DD/MM/YYYY HH:mm")}`, W / 2, 21, { align: "center" });

  const activos = analisis.filter((a) => a.estado === "Activo");
  // El avance del análisis depende de si hay análisis activo; /trazabilidad no trae ese dato.
  const fases = fasesLote({ ...l, defectosTotal: activos[0]?.totalDefectos ?? null });
  const estado = (i) => (!fases ? "" : ` · ${fases[i].estado === "completa" ? "Completa" : fases[i].estado === "parcial" ? `Incompleta (${fases[i].llenos} de ${fases[i].total})` : "Pendiente"}`);
  let y = 36;
  const tabla = (titulo, filas, cols = 2) => {
    const body = [];
    for (let i = 0; i < filas.length; i += cols) body.push(filas.slice(i, i + cols).flatMap(([k, v]) => [k, v ?? "—"]));
    autoTable(doc, {
      startY: y, theme: "grid", margin: { left: m, right: m },
      head: [[{ content: titulo, colSpan: cols * 2, styles: { halign: "left" } }]], body,
      headStyles: { fillColor: [41, 128, 185], textColor: 255, fontSize: 10 },
      bodyStyles: { fontSize: 9, textColor: [44, 62, 80] },
      columnStyles: Object.fromEntries(Array.from({ length: cols }, (_, i) => [i * 2, { fontStyle: "bold", cellWidth: 32 }])),
    });
    y = doc.lastAutoTable.finalY + 6;
  };

  tabla("Datos generales", [["Cantidad", `${dec(l.cantidadQQ)} QQ`], ["Saldo", `${dec(l.saldoQQ)} QQ`], ["Proveedor", proveedor(l) || "—"], ["Estado", l.estado]]);
  tabla(`1. Recepción${estado(0)}`, [["Peso recibido", l.pesoRecibido == null ? "—" : `${dec(l.pesoRecibido)} ${u}`], ["Humedad", dec(l.humedad, " %")], ["Finca", l.finca], ["Proveedor", proveedor(l) || "—"]]);
  const clasif = [["Variedad", l.variedad], ["Calidad", l.calidad], ["Responsable", l.responsable],
    ["Imperfecto", pctPeso(l.imperfectoPct, l.imperfectoPeso, u)], ["Exportable", pctPeso(l.exportablePct, l.exportablePeso, u)]];
  if (esSeco(l.producto)) clasif.push(["Rendimiento", l.rendimiento], ["Cereza seca", pctPeso(l.cerezaSecaPct, l.cerezaSecaPeso, u)], ["Cáscara", pctPeso(l.cascaraPct, l.cascaraPeso, u)],
    ["Grano pelado", pctPeso(l.granoPeladoPct, l.granoPeladoPeso, u)], ["Taza", l.tazaLimpias == null && l.tazaDanio == null ? "—" : `${l.tazaLimpias ?? "—"} limpias / ${l.tazaDanio ?? "—"} con daño`], ["Daño", l.descripcionDanio]);
  if (clasif.length % 2) clasif.push(["", ""]);
  tabla(`2. Clasificación${estado(1)}`, clasif);
  if (l.observaciones) tabla("Observaciones", [["", l.observaciones]], 1);

  if (!activos.length) tabla(`3. Análisis de defectos${estado(2)}`, [["", "Todavía no tiene análisis."]], 1);
  else {
    autoTable(doc, {
      startY: y, theme: "grid", margin: { left: m, right: m },
      head: [[{ content: `3. Análisis de defectos${estado(2)}`, colSpan: 6, styles: { halign: "left" } }], ["Fecha", "Muestra", "Responsable", "Primarios", "Secundarios", "Total"]],
      body: activos.map((a) => [dia(a.fecha), `${a.muestraG} g`, a.responsable, a.totalPrimarios, a.totalSecundarios, a.totalDefectos]),
      headStyles: { fillColor: [41, 128, 185], textColor: 255, fontSize: 9 }, bodyStyles: { fontSize: 9 },
      columnStyles: { 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right", fontStyle: "bold" } },
    });
    y = doc.lastAutoTable.finalY + 2;
    const ult = activos[0];
    const det = Object.entries(ult.defectos ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    if (det.length) {
      autoTable(doc, {
        startY: y, theme: "striped", margin: { left: m, right: m },
        head: [[{ content: `Desglose del análisis más reciente (${dia(ult.fecha)}, muestra de ${ult.muestraG} g)`, colSpan: 3, styles: { halign: "left" } }], ["Defecto", "Grupo", "Cantidad"]],
        body: det.map(([k, n]) => [NOMBRE_DEF[k] ?? k, DEFECTOS.P.some(([c]) => c === k) ? "Primario" : "Secundario", n]),
        headStyles: { fillColor: [127, 140, 141], textColor: 255, fontSize: 9 }, bodyStyles: { fontSize: 9 }, columnStyles: { 2: { halign: "right" } },
      });
      y = doc.lastAutoTable.finalY;
    }
    y += 6;
  }

  const hist = [
    ...madres.map((x) => [`Viene del lote ${x.codigo} (${x.origen === "SALDO_ANTERIOR" ? "saldo anterior" : x.producto})`, `${dec(x.cantidadQQ)} QQ`]),
    ...(origen ? [[`${origen.tipo}: ${origen.texto} (${dia(origen.fecha)})`, `${dec(origen.cantidadQQ)} QQ`]] : []),
    [`Lote creado el ${dia(l.fecha)}`, `${dec(l.cantidadQQ)} QQ`],
    ...secados.map((x) => [`Secado #${x.secadoId} ${x.rol === "produjo" ? "produjo este lote" : "consumió este lote"} (${dia(x.fechaInicio)}, ${x.estado})`, `${dec(x.cantidadEntradaQQ)} QQ${x.cantidadSalidaQQ != null ? ` → ${dec(x.cantidadSalidaQQ)} QQ` : ""}`]),
    ...consumos.map((c) => [`${ORIGEN[c.referenciaTipo] ?? c.referenciaTipo} #${c.referenciaID} (${dia(c.creadoEn)})${c.detalle ? ` · ${c.detalle}` : ""}${c.revertido ? " · revertido" : ""}`, `${dec(c.cantidadQQ)} QQ`]),
    ...derivados.map((d) => [`Dio origen al lote ${d.codigo} (${d.origen === "SECADO" ? "secado" : "clasificación"})${d.estado === "Anulado" ? " · anulado" : ""}`, `${dec(d.cantidadQQ)} QQ`]),
  ];
  autoTable(doc, {
    startY: y, theme: "striped", margin: { left: m, right: m },
    head: [[{ content: "Historia del lote", colSpan: 2, styles: { halign: "left" } }]], body: hist,
    headStyles: { fillColor: [41, 128, 185], textColor: 255, fontSize: 10 }, bodyStyles: { fontSize: 9 }, columnStyles: { 1: { halign: "right", cellWidth: 45 } },
  });

  const n = doc.internal.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p).setFontSize(8).setTextColor(100).setFont("helvetica", "normal");
    doc.text(`Página ${p} de ${n}`, W - m, H - 8, { align: "right" });
  }
  doc.save(`lote_${l.codigo}-${dayjs().format("YYYY-MM-DD-HHmm")}.pdf`);
  return doc;
};

// Etiqueta de 10 x 6 cm para pegar en el saco o el lote: QR a la izquierda; a la derecha, el código y lo básico.
// El QR lleva la dirección de la página del lote (con su información completa); quien lo escanea necesita iniciar sesión.
export const pdfEtiquetaQR = async (l, url) => {
  const doc = blancoYNegro(new jsPDF({ orientation: "landscape", unit: "mm", format: [100, 60] }));
  const qr = await QRCode.toDataURL(url, { margin: 0, width: 600, errorCorrectionLevel: "M" });
  doc.setDrawColor(0).setLineWidth(0.4).rect(1.5, 1.5, 97, 57);
  doc.addImage(qr, "PNG", 5, 7, 40, 40);
  doc.setTextColor(0).setFont("helvetica", "normal").setFontSize(6.5);
  doc.text("Escanee para ver la información", 25, 53, { align: "center" });
  const x = 50;
  doc.setFont("helvetica", "bold").setFontSize(17).text(l.codigo, x, 14);
  doc.setFont("helvetica", "normal").setFontSize(10);
  const lineas = [l.producto, dia(l.fecha), [l.variedad, l.calidad].filter(Boolean).join(" · "), l.finca, proveedor(l)].filter(Boolean);
  let y = 22;
  for (const t of lineas) for (const ln of doc.splitTextToSize(String(t), 46)) { doc.text(ln, x, y); y += 5.2; }
  doc.setFont("helvetica", "bold").setFontSize(10).text(`${dec(l.cantidadQQ)} QQ`, x, 53);
  doc.save(`etiqueta_${l.codigo}.pdf`);
  return doc;
};
