"use client";
import { Tag, Tooltip, Space, Spin, Timeline } from "antd";
import { CheckOutlined } from "@ant-design/icons";
import { DEFECTOS } from "@/lib/defectos";
import { fasesLote, esSeco } from "@/lib/fasesLote";
import { dia, qq, proveedor, pctPeso } from "@/lib/formatoLote";

export const COLOR_FASE = { completa: "#1F6B4A", parcial: "#D48806", pendiente: "#bfbfbf" };
const textoFase = (x) => (x.estado === "completa" ? "Completa" : `${x.estado === "parcial" ? `Incompleta (${x.llenos} de ${x.total})` : "Pendiente"} · falta: ${x.faltan.join(", ")}`);
const NOMBRE_DEF = Object.fromEntries([...DEFECTOS.P, ...DEFECTOS.S]);

// Círculo de una fase: palomita si está completa, su número si no. Verde completa, naranja incompleta, gris pendiente.
const Circulo = ({ x, n, onClick, tam = 22 }) => (
  <span onClick={onClick} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: tam, height: tam, borderRadius: "50%", fontSize: tam > 22 ? 13 : 12, fontWeight: 600, color: "#fff", background: COLOR_FASE[x.estado], cursor: onClick ? "pointer" : "default" }}>
    {x.estado === "completa" ? <CheckOutlined /> : n}
  </span>
);

// En la tabla: las tres fases de un vistazo; el clic abre la pantalla de esa fase.
export function Avance({ l, abrir }) {
  const f = fasesLote(l);
  if (!f) return <span style={{ opacity: 0.35 }}>—</span>;
  return (
    <Space size={6}>
      {f.map((x, i) => <Tooltip key={x.clave} title={`${x.nombre}: ${textoFase(x)}`}><span><Circulo x={x} n={i + 1} onClick={abrir[i]} /></span></Tooltip>)}
    </Space>
  );
}

const Dato = ({ k, v }) => (
  <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "3px 0", borderBottom: "1px dashed #f0ebe3" }}>
    <span style={{ opacity: 0.6 }}>{k}</span>
    <span style={{ textAlign: "right", opacity: v == null || v === "—" ? 0.35 : 1 }}>{v ?? "—"}</span>
  </div>
);
function Seccion({ n, titulo, x, children }) {
  return (
    <div style={{ flex: "1 1 250px", minWidth: 240, background: "#fff", border: "1px solid #ece7de", borderRadius: 10, padding: "12px 16px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <Circulo x={x} n={n} />
        <b>{titulo}</b>
        <span style={{ marginLeft: "auto", fontSize: 12, color: COLOR_FASE[x.estado] }}>{x.estado === "completa" ? "Completa" : x.estado === "parcial" ? `Incompleta · ${x.llenos}/${x.total}` : "Pendiente"}</span>
      </div>
      {children}
    </div>
  );
}

// Fila expandida: una tarjeta por fase con sus datos; lo que está en blanco se ve atenuado.
export function DetalleLote({ l, a, abrirDef, puedeCrear }) {
  const f = fasesLote(l);
  // Saldo anterior y lotes anulados no pasan por las tres fases.
  if (!f) return <p style={{ opacity: 0.6 }}>{l.estado === "Anulado" ? "Lote anulado." : "Saldo anterior: no pasa por las fases de recepción, clasificación y análisis."}</p>;
  const u = l.unidadPeso ?? "";
  const num = (v, suf = "") => (v == null ? null : `${v.toFixed(2)}${suf}`);
  const seco = esSeco(l.producto);
  return (
    <div style={{ padding: "4px 0" }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Seccion n={1} titulo="Recepción" x={f[0]}>
          <Dato k="Peso recibido" v={l.pesoRecibido == null ? null : `${num(l.pesoRecibido)} ${u}`} />
          <Dato k="Humedad" v={num(l.humedad, " %")} />
          <Dato k="Finca" v={l.finca} />
          <Dato k="Proveedor" v={proveedor(l) === "—" ? null : proveedor(l)} />
        </Seccion>
        <Seccion n={2} titulo="Clasificación" x={f[1]}>
          <Dato k="Variedad" v={l.variedad} />
          <Dato k="Calidad" v={l.calidad} />
          <Dato k="Responsable" v={l.responsable} />
          <Dato k="Imperfecto" v={l.imperfectoPct == null && l.imperfectoPeso == null ? null : pctPeso(l.imperfectoPct, l.imperfectoPeso, u)} />
          <Dato k="Exportable" v={l.exportablePct == null && l.exportablePeso == null ? null : pctPeso(l.exportablePct, l.exportablePeso, u)} />
          {seco && (<>
            <Dato k="Rendimiento" v={l.rendimiento} />
            <Dato k="Cereza seca" v={l.cerezaSecaPct == null && l.cerezaSecaPeso == null ? null : pctPeso(l.cerezaSecaPct, l.cerezaSecaPeso, u)} />
            <Dato k="Cáscara" v={l.cascaraPct == null && l.cascaraPeso == null ? null : pctPeso(l.cascaraPct, l.cascaraPeso, u)} />
            <Dato k="Grano pelado" v={l.granoPeladoPct == null && l.granoPeladoPeso == null ? null : pctPeso(l.granoPeladoPct, l.granoPeladoPeso, u)} />
            <Dato k="Taza" v={l.tazaLimpias == null && l.tazaDanio == null ? null : `${l.tazaLimpias ?? "—"} limpias / ${l.tazaDanio ?? "—"} con daño`} />
            <Dato k="Daño" v={l.descripcionDanio} />
          </>)}
        </Seccion>
        <Seccion n={3} titulo="Análisis de defectos" x={f[2]}>
          {a === undefined ? <Spin size="small" /> : a ? (
            <>
              <Dato k="Fecha" v={dia(a.fecha)} />
              <Dato k="Muestra" v={`${a.muestraG} g`} />
              <Dato k="Primarios / Secundarios" v={`${a.totalPrimarios} / ${a.totalSecundarios}`} />
              <Dato k="Total de defectos" v={a.totalDefectos} />
              <div style={{ marginTop: 8, display: "flex", gap: 4, flexWrap: "wrap" }}>
                {Object.entries(a.defectos).filter(([, n]) => n > 0).sort((x, y) => y[1] - x[1]).map(([k, n]) => <Tag key={k} style={{ marginInlineEnd: 0 }}>{NOMBRE_DEF[k] ?? k}: {n}</Tag>)}
              </div>
            </>
          ) : <span style={{ opacity: 0.6 }}>Todavía no tiene análisis.</span>}
          {abrirDef && <div style={{ marginTop: 8 }}><a onClick={abrirDef}>{a ? "Ver historial o registrar otro" : puedeCrear ? "Registrar análisis" : "Ver"}</a></div>}
        </Seccion>
      </div>
      {l.observaciones && <p style={{ marginTop: 8, opacity: 0.7 }}>Observaciones: {l.observaciones}</p>}
    </div>
  );
}


// Historia del lote: de dónde viene, qué se hizo con él y qué lotes nacieron de él.
export function HistoriaLote({ traza }) {
  return (
    <Timeline items={[
              ...traza.madres.map((m) => ({ children: <>Viene del lote <b>{m.codigo}</b> ({m.origen === "SALDO_ANTERIOR" ? "saldo anterior" : m.producto}) · {qq(m.cantidadQQ)} QQ</> })),
              ...(traza.origen ? [{ color: "green", children: <>{traza.origen.tipo}: <b>{traza.origen.texto}</b> · {dia(traza.origen.fecha)} · {qq(traza.origen.cantidadQQ)} QQ</> }] : []),
              { color: "green", children: <>Lote creado el {dia(traza.lote.fecha)} · {qq(traza.lote.cantidadQQ)} QQ</> },
              ...traza.secados.map((x) => ({ children: <>Secado #{x.secadoId} {x.rol === "produjo" ? "produjo este lote" : "consumió este lote"} · {dia(x.fechaInicio)} · {x.estado} · entró {qq(x.cantidadEntradaQQ)} QQ{x.cantidadSalidaQQ != null && <> · salió {qq(x.cantidadSalidaQQ)} QQ</>}</> })),
              ...traza.consumos.map((c) => ({ color: c.revertido ? "gray" : "red", children: <>{({ VENTA: "Venta directa", ENTREGA: "Entrega de contrato", LIQSALIDA: "Liquidación de salida", TRANSFERENCIA: "Transferencia" })[c.referenciaTipo] ?? c.referenciaTipo} #{c.referenciaID} · {dia(c.creadoEn)} · {qq(c.cantidadQQ)} QQ{c.detalle && <> · {c.detalle}</>}{c.revertido && <Tag style={{ marginLeft: 6 }}>revertido</Tag>}</> })),
              ...traza.derivados.map((d) => ({ children: <>Dio origen al lote <b>{d.codigo}</b> ({d.origen === "SECADO" ? "secado" : "clasificación"}) · {qq(d.cantidadQQ)} QQ · saldo {qq(d.saldoQQ)} QQ{d.estado === "Anulado" && <Tag color="red" style={{ marginLeft: 6 }}>anulado</Tag>}</> })),
            ]} />
  );
}
