"use client";
import { useEffect, useState } from "react";
import { Table, Button, Modal, Input, InputNumber, Select, AutoComplete, Tag, Tabs, Popconfirm, Space, Switch, Timeline, Steps, Radio, message } from "antd";
import ProtectedPage from "@/components/ProtectedPage";
import EncabezadoPagina from "@/components/EncabezadoPagina";
import usePermisos from "@/components/usePermisos";
import { fetchCache } from "@/lib/consultas";
import { puedeEnModulo } from "@/lib/modulos";
import { DEFECTOS, MUESTRAS_G } from "@/lib/defectos";
import { truncarDosDecimalesSinRedondear } from "@/lib/calculoCafe";

const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "—");
// Los quintales se truncan a 2 decimales (no se redondean), igual que lo que guarda el servidor.
const qq = (v) => truncarDosDecimalesSinRedondear(Number(v)).toFixed(2);
const proveedor = (p) => p.cliente || p.comprador || "—";
// "8 % · 20 lb"; con un solo dato, ese; sin datos, raya.
// Los campos de la tabla 2.2 solo aplican al lote de Café Seco (el servidor lo vuelve a comprobar).
const esSeco = (producto) => /^caf[eé] seco$/i.test(String(producto ?? "").trim());
const DANIOS = ["Fermento", "Fenol", "Moho", "Taza áspera"];
const pctPeso =(pct, peso, u) => [pct != null && `${pct} %`, peso != null && `${peso} ${u ?? ""}`.trim()].filter(Boolean).join(" · ") || "—";

export default function ClasificarPage() {
  const acc = usePermisos();
  const [datos, setDatos] = useState({ pendientes: [], lotes: [] });
  const [cat, setCat] = useState({ variedad: [], calidad: [], finca: [] });
  const [clientes, setClientes] = useState([]); // para elegir el proveedor cuando el ingreso no trae uno (saldo anterior)
  const [form, setForm] = useState(null); // ingreso elegido + campos de la ficha
  const [guardando, setGuardando] = useState(false);
  const [paso, setPaso] = useState(0); // 0: datos de recepción (todos los cafés), 1: variedad, calidad y observaciones
  const [verAnulados, setVerAnulados] = useState(false); // los lotes anulados no estorban en la lista: se ven solo si se pide
  const [traza, setTraza] = useState(null); // historia del lote que se está consultando
  const [cuadre, setCuadre] = useState([]); // inventario contra lotes, por producto
  const [def, setDef] = useState(null); // análisis de defectos del lote elegido: { lote, historial, form }
  const [msg, ctx] = message.useMessage();

  // Si una consulta falla se avisa (antes la lista quedaba vacía sin explicación).
  const cargar = async () => {
    const pedir = async (url, poner, que) => {
      try {
        const r = await fetch(url);
        if (r.ok) return poner(await r.json());
        msg.error(`${que}: ${(await r.json().catch(() => ({}))).error || `error ${r.status}`}`);
      } catch {
        msg.error(`${que}: no se pudo conectar con el servidor`);
      }
    };
    await pedir("/api/clasificar", setDatos, "No se pudieron cargar los ingresos y lotes");
    await pedir("/api/clasificar/cuadre", setCuadre, "No se pudo cargar el cuadre");
  };
  const cargarCatalogos = async () => {
    const [variedad, calidad, finca] = await Promise.all(["variedad", "calidad", "finca"].map((t) => fetch(`/api/catalogos/${t}`).then((r) => (r.ok ? r.json() : []))));
    setCat({ variedad, calidad, finca });
  };
  useEffect(() => {
    cargar(); cargarCatalogos();
    fetchCache("/api/clientes").then((r) => r.ok && r.json()).then((c) => Array.isArray(c) && setClientes(c));
  }, []);

  const opciones = (t, id) => cat[t].filter((x) => x.activo).map((x) => ({ value: x[id], label: x.nombre }));
  // Si el ingreso trae proveedor, primero se ofrecen sus fincas (las demás siguen disponibles).
  const fincas = cat.finca.filter((x) => x.activo).sort((a, b) => Number(b.clienteID === form?.clienteID && !!form?.clienteID) - Number(a.clienteID === form?.clienteID && !!form?.clienteID))
    .map((x) => ({ value: x.fincaID, label: x.nombre }));

  // El peso recibido se propone con el peso bruto del ingreso (en lb), en proporción a lo que se clasifica.
  const pesoProporcional = (p, qq) => (p.pesoBrutoLb && p.ingresoQQ > 0 && qq > 0 ? Math.round((p.pesoBrutoLb * qq / p.ingresoQQ) * 100) / 100 : null);
  // Sacos del ingreso en proporción a lo que se clasifica; solo lectura (el servidor calcula los mismos).
  const sacosDe = (f) => (f.cantidadSacos != null && f.ingresoQQ > 0 && f.cantidadQQ > 0 ? Math.round((f.cantidadSacos * f.cantidadQQ / f.ingresoQQ) * 100) / 100 : f.cantidadSacos ?? null);
  // Paso 1: lo mínimo que hay que llenar antes de pasar al siguiente; el servidor valida todo otra vez al guardar.
  const siguiente = () => {
    const falta = !form.loteID && !(form.cantidadQQ > 0) ? "la cantidad a clasificar" : !form.fincaID ? "la procedencia (finca)" : !(form.pesoRecibido > 0) ? "el peso recibido" : form.humedad == null ? "la humedad" : null;
    if (falta) return msg.error(`Falta ${falta}`);
    setPaso(1);
  };
  const abrir = (p) => (setPaso(0), setForm({ ...p, ingresoQQ: p.cantidadQQ, cantidadQQ: p.pendienteQQ, unidadPeso: "lb", pesoRecibido: pesoProporcional({ ...p, ingresoQQ: p.cantidadQQ }, p.pendienteQQ), variedadID: undefined, calidadID: undefined, fincaID: undefined, humedad: null, observaciones: "" }));
  const guardar = async () => {
    setGuardando(true);
    try {
      const res = await fetch(form.loteID ? `/api/clasificar/${form.loteID}` : "/api/clasificar", { method: form.loteID ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      if (!res.ok) return msg.error((await res.json()).error || "Error");
      const l = await res.json();
      msg.success(form.loteID ? `Lote ${l.codigo} modificado${l.derivados ? ` (y ${l.derivados} lote(s) de café seco)` : ""}` : `Lote ${l.codigo} creado`);
      setForm(null);
      cargar();
    } finally {
      setGuardando(false);
    }
  };

  const editar = (l) => (setPaso(0), setForm({ ...l, observaciones: l.observaciones ?? "" }));
  const anular = async (l) => {
    const res = await fetch(`/api/clasificar/${l.loteID}`, { method: "DELETE" });
    if (!res.ok) return msg.error((await res.json()).error || "Error");
    msg.success(`Lote ${l.codigo} anulado`);
    cargar();
  };

  const verTraza = async (l) => {
    const r = await fetch(`/api/clasificar/${l.loteID}/trazabilidad`);
    const d = await r.json();
    if (!r.ok) return msg.error(d.error || "No se pudo consultar el lote");
    setTraza(d);
  };

  const abrirDefectos = async (l) => {
    const r = await fetch(`/api/clasificar/${l.loteID}/defectos`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return msg.error(d.error || "No se pudo consultar los análisis");
    setDef({ lote: l, historial: d, form: { muestraG: null, responsable: "", observaciones: "", defectos: {} } });
  };
  const sumaDef = (g) => DEFECTOS[g].reduce((t, [k]) => t + (Number(def?.form.defectos[k]) || 0), 0);
  const guardarDefectos = async () => {
    if (!def.form.muestraG) return msg.error("Seleccione el peso de la muestra");
    setGuardando(true);
    try {
      const res = await fetch(`/api/clasificar/${def.lote.loteID}/defectos`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(def.form) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return msg.error(d.error || "Error");
      msg.success(`Análisis guardado: ${d.totalDefectos} defectos`);
      setDef(null);
      cargar();
    } finally {
      setGuardando(false);
    }
  };
  const anularAnalisis = async (a) => {
    const res = await fetch(`/api/clasificar/${def.lote.loteID}/defectos/${a.analisisID}`, { method: "DELETE" });
    if (!res.ok) return msg.error((await res.json().catch(() => ({}))).error || "Error");
    msg.success("Análisis anulado");
    setDef(null);
    cargar();
  };
  const puedeCrear = puedeEnModulo(acc, "clasificar", "crear");
  const puedeEditar = puedeEnModulo(acc, "clasificar", "editar");
  const puedeAnular = puedeEnModulo(acc, "clasificar", "eliminar");
  const pendientes = [
    { title: "Ingreso", dataIndex: "referenciaTipo" },
    { title: "Fecha", dataIndex: "fecha", render: dia },
    { title: "Producto", dataIndex: "producto" },
    { title: "Proveedor", render: (_, p) => proveedor(p) },
    { title: "Ingresó (QQ)", dataIndex: "cantidadQQ", align: "right", render: qq },
    { title: "Por clasificar (QQ)", dataIndex: "pendienteQQ", align: "right", render: qq },
    { title: "", render: (_, p) => puedeCrear && <Button type="primary" size="small" onClick={() => abrir(p)}>Clasificar</Button> },
  ];
  const lotes = [
    { title: "Lote", dataIndex: "codigo", render: (c, l) => <>{c} {l.origen === "SALDO_ANTERIOR" && <Tag>Saldo anterior</Tag>}{l.estado === "Anulado" && <Tag color="red">Anulado</Tag>}</> },
    { title: "Fecha", dataIndex: "fecha", render: dia },
    { title: "Producto", dataIndex: "producto" },
    { title: "Proveedor", render: (_, l) => proveedor(l) },
    { title: "Variedad", dataIndex: "variedad", render: (v) => v ?? "—" },
    { title: "Calidad", dataIndex: "calidad", render: (v) => v ?? "—" },
    { title: "Finca", dataIndex: "finca", render: (v) => v ?? "—" },
    { title: "Humedad %", dataIndex: "humedad", align: "right", render: (v) => (v == null ? "—" : v.toFixed(2)) },
    { title: "Peso recibido", dataIndex: "pesoRecibido", align: "right", render: (v, l) => (v == null ? "—" : `${v.toFixed(2)} ${l.unidadPeso}`) },
    { title: "Responsable", dataIndex: "responsable", render: (v) => v ?? "—" },
    { title: "Imperfecto", render: (_, l) => pctPeso(l.imperfectoPct, l.imperfectoPeso, l.unidadPeso) },
    { title: "Exportable", render: (_, l) => pctPeso(l.exportablePct, l.exportablePeso, l.unidadPeso) },
    { title: "Defectos", dataIndex: "defectosTotal", align: "right", render: (v, l) => (v == null ? "—" : `${v} (${l.defectosMuestraG} g)`) },
    { title: "QQ", dataIndex: "cantidadQQ", align: "right", render: qq },
    { title: "Saldo QQ", dataIndex: "saldoQQ", align: "right", render: qq },
    {
      title: "", render: (_, l) => (
        <Space size="small">
          <Button size="small" onClick={() => verTraza(l)}>Trazabilidad</Button>
          {l.origen !== "SALDO_ANTERIOR" && l.estado !== "Anulado" && <Button size="small" onClick={() => abrirDefectos(l)}>Defectos</Button>}
          {l.origen === "CLASIFICACION" && l.estado !== "Anulado" && puedeEditar && <Button size="small" onClick={() => editar(l)}>Modificar</Button>}
          {l.origen === "CLASIFICACION" && l.estado !== "Anulado" && puedeAnular && (
            <Popconfirm title={`¿Anular el lote ${l.codigo}?`} description="El café vuelve a Por clasificar. Solo se puede si el lote no se ha usado." okText="Anular" cancelText="No" onConfirm={() => anular(l)}>
              <Button size="small" danger>Anular</Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  return (
    <ProtectedPage>
      {ctx}
      <EncabezadoPagina titulo="Clasificar café" />
      <Tabs items={[
        { key: "p", label: `Por clasificar (${datos.pendientes.length})`, children: <Table rowKey={(p) => p.movimientoID ?? `L${p.loteOrigenID}`} size="small" dataSource={datos.pendientes} columns={pendientes} pagination={{ pageSize: 20 }} locale={{ emptyText: "No hay ingresos por clasificar" }} /> },
        { key: "l", label: "Lotes", children: (
          <>
            <div style={{ marginBottom: 8 }}><Switch size="small" checked={verAnulados} onChange={setVerAnulados} /> Mostrar lotes anulados</div>
            <Table rowKey="loteID" size="small" dataSource={verAnulados ? datos.lotes : datos.lotes.filter((l) => l.estado !== "Anulado")} columns={lotes} pagination={{ pageSize: 20 }} />
          </>
        ) },
        { key: "c", label: `Cuadre${cuadre.some((f) => f.diferencia) ? " ⚠" : ""}`, children: (
          <>
            <p>El inventario de cada café debe ser igual a lo que está en lotes clasificados, más el saldo anterior y lo que falta por clasificar. Una diferencia es un movimiento que no pasó por los lotes.</p>
            <Table rowKey="productoID" size="small" dataSource={cuadre} pagination={false}
              columns={[
                { title: "Producto", dataIndex: "producto" },
                { title: "Inventario (QQ)", dataIndex: "inventarioQQ", align: "right", render: qq },
                { title: "En lotes", dataIndex: "enLotes", align: "right", render: qq },
                { title: "Saldo anterior", dataIndex: "saldoAnterior", align: "right", render: qq },
                { title: "Por clasificar", dataIndex: "porClasificar", align: "right", render: qq },
                { title: "Diferencia", dataIndex: "diferencia", align: "right", render: (d) => <Tag color={d ? "red" : "green"}>{qq(d)}</Tag> },
              ]} />
          </>
        ) },
      ]} />
      <Modal open={!!def} title={def ? `Defectos · ${def.lote.codigo} · ${def.lote.producto}` : ""} width={760} onCancel={() => setDef(null)}
        footer={[<Button key="c" onClick={() => setDef(null)}>Cerrar</Button>, puedeCrear && <Button key="g" type="primary" loading={guardando} disabled={!def?.form.muestraG} onClick={guardarDefectos}>Guardar análisis</Button>]}>
        {def && (
          <>
            <p><b>Paso 1 — Peso de muestra del análisis:</b></p>
            <Radio.Group value={def.form.muestraG} onChange={(e) => setDef({ ...def, form: { ...def.form, muestraG: e.target.value } })}>
              {MUESTRAS_G.map((g) => <Radio key={g} value={g}>{g} gramos</Radio>)}
            </Radio.Group>
            <div style={{ display: "flex", gap: 24, marginTop: 12, opacity: def.form.muestraG ? 1 : 0.5 }}>
              {[["P", "Defectos primarios"], ["S", "Defectos secundarios"]].map(([g, titulo]) => (
                <div key={g} style={{ flex: 1 }}>
                  <p><b>{titulo}</b></p>
                  {DEFECTOS[g].map(([k, nombre]) => (
                    <div key={k} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, gap: 8 }}>
                      <span>{nombre}</span>
                      <InputNumber min={0} precision={0} size="small" style={{ width: 90 }} disabled={!def.form.muestraG} placeholder="Dato" value={def.form.defectos[k]} onChange={(v) => setDef({ ...def, form: { ...def.form, defectos: { ...def.form.defectos, [k]: v } } })} />
                    </div>
                  ))}
                  <p><b>Subtotal {g === "P" ? "primarios" : "secundarios"}: {sumaDef(g)}</b></p>
                </div>
              ))}
            </div>
            <p><b>Total general de defectos: {sumaDef("P") + sumaDef("S")}</b></p>
            <p style={{ marginTop: 8 }}>Responsable del análisis</p>
            <Input maxLength={100} placeholder="Si lo deja vacío, será su usuario" value={def.form.responsable} onChange={(e) => setDef({ ...def, form: { ...def.form, responsable: e.target.value } })} />
            <p style={{ marginTop: 8 }}>Observaciones (opcional)</p>
            <Input.TextArea rows={2} maxLength={200} value={def.form.observaciones} onChange={(e) => setDef({ ...def, form: { ...def.form, observaciones: e.target.value } })} />
            {def.historial.length > 0 && (
              <>
                <p style={{ marginTop: 16 }}><b>Análisis anteriores</b></p>
                <Table rowKey="analisisID" size="small" pagination={false} dataSource={def.historial}
                  columns={[
                    { title: "Fecha", dataIndex: "fecha", render: dia },
                    { title: "Muestra", dataIndex: "muestraG", render: (v) => `${v} g` },
                    { title: "Primarios", dataIndex: "totalPrimarios", align: "right" },
                    { title: "Secundarios", dataIndex: "totalSecundarios", align: "right" },
                    { title: "Total", dataIndex: "totalDefectos", align: "right" },
                    { title: "Responsable", dataIndex: "responsable" },
                    { title: "", render: (_, a) => (a.estado === "Anulado" ? <Tag color="red">Anulado</Tag> : puedeAnular && (
                      <Popconfirm title="¿Anular este análisis?" okText="Anular" cancelText="No" onConfirm={() => anularAnalisis(a)}><Button size="small" danger>Anular</Button></Popconfirm>
                    )) },
                  ]} />
              </>
            )}
          </>
        )}
      </Modal>
      <Modal open={!!traza} title={traza ? `Trazabilidad · ${traza.lote.codigo}` : ""} footer={null} width={720} onCancel={() => setTraza(null)}>
        {traza && (
          <>
            <p>
              <b>{traza.lote.producto}</b> · {qq(traza.lote.cantidadQQ)} QQ · saldo {qq(traza.lote.saldoQQ)} QQ · {traza.lote.estado}<br />
              Peso recibido: {traza.lote.pesoRecibido == null ? "—" : `${traza.lote.pesoRecibido.toFixed(2)} ${traza.lote.unidadPeso}`}<br />
              Variedad: {traza.lote.variedad ?? "—"} · Calidad: {traza.lote.calidad ?? "—"} · Finca: {traza.lote.finca ?? "—"} · Humedad: {traza.lote.humedad == null ? "—" : `${traza.lote.humedad.toFixed(2)} %`}<br />
              Imperfecto: {pctPeso(traza.lote.imperfectoPct, traza.lote.imperfectoPeso, traza.lote.unidadPeso)} · Exportable: {pctPeso(traza.lote.exportablePct, traza.lote.exportablePeso, traza.lote.unidadPeso)}<br />
              {esSeco(traza.lote.producto) && (
                <>
                  Rendimiento: {traza.lote.rendimiento ?? "—"} · Cereza seca: {pctPeso(traza.lote.cerezaSecaPct, traza.lote.cerezaSecaPeso, traza.lote.unidadPeso)} · Cáscara: {pctPeso(traza.lote.cascaraPct, traza.lote.cascaraPeso, traza.lote.unidadPeso)} · Grano pelado: {pctPeso(traza.lote.granoPeladoPct, traza.lote.granoPeladoPeso, traza.lote.unidadPeso)}<br />
                  Taza: {traza.lote.tazaLimpias ?? "—"} limpias / {traza.lote.tazaDanio ?? "—"} con daño · Daño: {traza.lote.descripcionDanio ?? "—"}<br />
                </>
              )}
              Responsable: {traza.lote.responsable ?? "—"} · Proveedor: {proveedor(traza.lote)}
            </p>
            <Timeline items={[
              ...traza.madres.map((m) => ({ children: <>Viene del lote <b>{m.codigo}</b> ({m.origen === "SALDO_ANTERIOR" ? "saldo anterior" : m.producto}) · {qq(m.cantidadQQ)} QQ</> })),
              ...(traza.origen ? [{ color: "green", children: <>{traza.origen.tipo}: <b>{traza.origen.texto}</b> · {dia(traza.origen.fecha)} · {qq(traza.origen.cantidadQQ)} QQ</> }] : []),
              { color: "green", children: <>Lote creado el {dia(traza.lote.fecha)} · {qq(traza.lote.cantidadQQ)} QQ</> },
              ...traza.secados.map((x) => ({ children: <>Secado #{x.secadoId} {x.rol === "produjo" ? "produjo este lote" : "consumió este lote"} · {dia(x.fechaInicio)} · {x.estado} · entró {qq(x.cantidadEntradaQQ)} QQ{x.cantidadSalidaQQ != null && <> · salió {qq(x.cantidadSalidaQQ)} QQ</>}</> })),
              ...traza.consumos.map((c) => ({ color: c.revertido ? "gray" : "red", children: <>{({ VENTA: "Venta directa", ENTREGA: "Entrega de contrato", LIQSALIDA: "Liquidación de salida", TRANSFERENCIA: "Transferencia" })[c.referenciaTipo] ?? c.referenciaTipo} #{c.referenciaID} · {dia(c.creadoEn)} · {qq(c.cantidadQQ)} QQ{c.detalle && <> · {c.detalle}</>}{c.revertido && <Tag style={{ marginLeft: 6 }}>revertido</Tag>}</> })),
              ...traza.derivados.map((d) => ({ children: <>Dio origen al lote <b>{d.codigo}</b> ({d.origen === "SECADO" ? "secado" : "clasificación"}) · {qq(d.cantidadQQ)} QQ · saldo {qq(d.saldoQQ)} QQ{d.estado === "Anulado" && <Tag color="red" style={{ marginLeft: 6 }}>anulado</Tag>}</> })),
            ]} />
          </>
        )}
      </Modal>
      <Modal open={!!form} title={form ? (form.loteID ? `Modificar lote ${form.codigo} · ${form.producto}` : `Clasificar · ${form.producto} · ${form.referenciaTipo}`) : ""} onCancel={() => setForm(null)}
        footer={[
          <Button key="c" onClick={() => setForm(null)}>Cancelar</Button>,
          paso === 1 && <Button key="a" onClick={() => setPaso(0)}>Anterior</Button>,
          paso === 0
            ? <Button key="s" type="primary" onClick={siguiente}>Siguiente</Button>
            : <Button key="g" type="primary" loading={guardando} onClick={guardar}>{form?.loteID ? "Guardar cambios" : "Crear lote"}</Button>,
        ]}>
        {form && (
          <>
            <Steps size="small" current={paso} style={{ marginBottom: 16 }} items={[{ title: "Recepción" }, { title: "Clasificación" }]} />
            {paso === 0 && (<>
            <p>Fecha: <b>{dia(form.fecha)}</b> · Sacos: <b>{sacosDe(form) ?? "—"}</b>{!form.loteID && proveedor(form) !== "—" && <> · Cliente: <b>{proveedor(form)}</b></>}</p>
            {(form.loteID || proveedor(form) === "—") && (
              <>
                <p>Cliente / proveedor (opcional)</p>
                <Select allowClear showSearch optionFilterProp="label" placeholder="Productor o proveedor del café" style={{ width: "100%" }} value={form.clienteID}
                  options={clientes.map((c) => ({ value: c.clienteID, label: `${c.clienteNombre ?? ""} ${c.clienteApellido ?? ""}`.trim() }))}
                  onChange={(v) => setForm({ ...form, clienteID: v ?? null })} />
              </>
            )}
            {form.loteID ? <p>Cantidad: <b>{qq(form.cantidadQQ)} QQ</b> (para cambiarla, anule el lote y clasifique de nuevo)</p> : (
              <>
                <p>Cantidad a clasificar en este lote (QQ), máximo {qq(form.pendienteQQ)}</p>
                <InputNumber min={0.01} max={form.pendienteQQ} step={0.5} style={{ width: "100%" }} value={form.cantidadQQ} onChange={(v) => setForm({ ...form, cantidadQQ: v, ...(form.unidadPeso === "lb" && pesoProporcional(form, v) != null ? { pesoRecibido: pesoProporcional(form, v) } : {}) })} />
              </>
            )}
            <p style={{ marginTop: 12 }}>Peso recibido (lo que marcó la báscula, bruto)</p>
            <Space.Compact style={{ width: "100%" }}>
              <InputNumber min={0.01} step={1} style={{ width: "100%" }} value={form.pesoRecibido} onChange={(v) => setForm({ ...form, pesoRecibido: v })} />
              <Select style={{ width: 90 }} value={form.unidadPeso} options={[{ value: "lb", label: "lb" }, { value: "qq", label: "qq" }, { value: "kg", label: "kg" }]} onChange={(v) => setForm({ ...form, unidadPeso: v })} />
            </Space.Compact>
            <p style={{ marginTop: 12 }}>Procedencia (finca)</p>
            <Select showSearch optionFilterProp="label" style={{ width: "100%" }} value={form.fincaID} options={fincas} onChange={(v) => setForm({ ...form, fincaID: v })} />
            <p style={{ marginTop: 12 }}>Humedad (%)</p>
            <InputNumber min={0} max={100} step={0.1} style={{ width: "100%" }} value={form.humedad} onChange={(v) => setForm({ ...form, humedad: v })} />
            </>)}
            {paso === 1 && (<>
            <p>Variedad</p>
            <Select showSearch optionFilterProp="label" style={{ width: "100%" }} value={form.variedadID} options={opciones("variedad", "variedadID")} onChange={(v) => setForm({ ...form, variedadID: v })} />
            <p style={{ marginTop: 12 }}>Calidad</p>
            <Select showSearch optionFilterProp="label" style={{ width: "100%" }} value={form.calidadID} options={opciones("calidad", "calidadID")} onChange={(v) => setForm({ ...form, calidadID: v })} />
            {[["imperfecto", "Imperfecto (merma o defecto)"], ["exportable", "Exportable (proyección de rendimiento)"]].map(([k, titulo]) => (
              <div key={k}>
                <p style={{ marginTop: 12 }}>{titulo} · opcional</p>
                <Space.Compact style={{ width: "100%" }}>
                  <InputNumber min={0} max={100} step={0.1} style={{ width: "50%" }} placeholder="Porcentaje" suffix="%" value={form[`${k}Pct`]} onChange={(v) => setForm({ ...form, [`${k}Pct`]: v })} />
                  <InputNumber min={0} step={1} style={{ width: "50%" }} placeholder="Peso" suffix={form.unidadPeso} value={form[`${k}Peso`]} onChange={(v) => setForm({ ...form, [`${k}Peso`]: v })} />
                </Space.Compact>
              </div>
            ))}
            {esSeco(form.producto) && (
              <>
                <p style={{ marginTop: 12 }}>Rendimiento (factor o % de conversión a oro) · opcional</p>
                <InputNumber min={0} step={0.01} style={{ width: "100%" }} value={form.rendimiento} onChange={(v) => setForm({ ...form, rendimiento: v })} />
                {[["cerezaSeca", "Cereza seca (sin despulpar)"], ["cascara", "Cáscara (pergamino o cascarilla libre)"], ["granoPelado", "Grano pelado (dañado en el despulpado)"]].map(([k, titulo]) => (
                  <div key={k}>
                    <p style={{ marginTop: 12 }}>{titulo} · opcional</p>
                    <Space.Compact style={{ width: "100%" }}>
                      <InputNumber min={0} max={100} step={0.1} style={{ width: "50%" }} placeholder="Porcentaje" suffix="%" value={form[`${k}Pct`]} onChange={(v) => setForm({ ...form, [`${k}Pct`]: v })} />
                      <InputNumber min={0} step={1} style={{ width: "50%" }} placeholder="Peso" suffix={form.unidadPeso} value={form[`${k}Peso`]} onChange={(v) => setForm({ ...form, [`${k}Peso`]: v })} />
                    </Space.Compact>
                  </div>
                ))}
                <p style={{ marginTop: 12 }}>Calidad de taza (tazas de la muestra) · opcional</p>
                <Space.Compact style={{ width: "100%" }}>
                  <InputNumber min={0} precision={0} style={{ width: "50%" }} placeholder="Limpias" value={form.tazaLimpias} onChange={(v) => setForm({ ...form, tazaLimpias: v })} />
                  <InputNumber min={0} precision={0} style={{ width: "50%" }} placeholder="Con daño" value={form.tazaDanio} onChange={(v) => setForm({ ...form, tazaDanio: v })} />
                </Space.Compact>
                <p style={{ marginTop: 12 }}>Descripción del daño · opcional</p>
                <AutoComplete style={{ width: "100%" }} maxLength={100} placeholder="Elija o escriba" value={form.descripcionDanio ?? ""} options={DANIOS.map((d) => ({ value: d }))} onChange={(v) => setForm({ ...form, descripcionDanio: v })} />
              </>
            )}
            <p style={{ marginTop: 12 }}>Responsable del análisis (quien lo realiza y valida)</p>
            <Input maxLength={100} placeholder="Si lo deja vacío, será su usuario" value={form.responsable ?? ""} onChange={(e) => setForm({ ...form, responsable: e.target.value })} />
            <p style={{ marginTop: 12 }}>Observaciones (opcional)</p>
            <Input.TextArea rows={2} maxLength={200} value={form.observaciones} onChange={(e) => setForm({ ...form, observaciones: e.target.value })} />
            </>)}
          </>
        )}
      </Modal>
    </ProtectedPage>
  );
}
