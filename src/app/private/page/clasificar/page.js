"use client";
import { useEffect, useState } from "react";
import { Table, Button, Modal, Input, InputNumber, Select, Tag, Tabs, message } from "antd";
import ProtectedPage from "@/components/ProtectedPage";
import EncabezadoPagina from "@/components/EncabezadoPagina";
import usePermisos from "@/components/usePermisos";
import { fetchCache } from "@/lib/consultas";
import { puedeEnModulo } from "@/lib/modulos";

const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "—");
const qq = (v) => Number(v).toFixed(2);
const proveedor = (p) => p.cliente || p.comprador || "—";

export default function ClasificarPage() {
  const acc = usePermisos();
  const [datos, setDatos] = useState({ pendientes: [], lotes: [] });
  const [cat, setCat] = useState({ variedad: [], calidad: [], finca: [] });
  const [clientes, setClientes] = useState([]); // para elegir el proveedor cuando el ingreso no trae uno (saldo anterior)
  const [form, setForm] = useState(null); // ingreso elegido + campos de la ficha
  const [guardando, setGuardando] = useState(false);
  const [msg, ctx] = message.useMessage();

  const cargar = async () => {
    const r = await fetch("/api/clasificar");
    if (r.ok) setDatos(await r.json());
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

  const abrir = (p) => setForm({ ...p, cantidadQQ: p.pendienteQQ, variedadID: undefined, calidadID: undefined, fincaID: undefined, humedad: null, observaciones: "" });
  const guardar = async () => {
    setGuardando(true);
    try {
      const res = await fetch("/api/clasificar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      if (!res.ok) return msg.error((await res.json()).error || "Error");
      const l = await res.json();
      msg.success(`Lote ${l.codigo} creado`);
      setForm(null);
      cargar();
    } finally {
      setGuardando(false);
    }
  };

  const puedeCrear = puedeEnModulo(acc, "clasificar", "crear");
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
    { title: "Lote", dataIndex: "codigo", render: (c, l) => <>{c} {l.origen === "SALDO_ANTERIOR" && <Tag>Saldo anterior</Tag>}</> },
    { title: "Fecha", dataIndex: "fecha", render: dia },
    { title: "Producto", dataIndex: "producto" },
    { title: "Proveedor", render: (_, l) => proveedor(l) },
    { title: "Variedad", dataIndex: "variedad", render: (v) => v ?? "—" },
    { title: "Calidad", dataIndex: "calidad", render: (v) => v ?? "—" },
    { title: "Finca", dataIndex: "finca", render: (v) => v ?? "—" },
    { title: "Humedad %", dataIndex: "humedad", align: "right", render: (v) => (v == null ? "—" : v.toFixed(2)) },
    { title: "QQ", dataIndex: "cantidadQQ", align: "right", render: qq },
    { title: "Saldo QQ", dataIndex: "saldoQQ", align: "right", render: qq },
  ];

  return (
    <ProtectedPage>
      {ctx}
      <EncabezadoPagina titulo="Clasificar café" />
      <Tabs items={[
        { key: "p", label: `Por clasificar (${datos.pendientes.length})`, children: <Table rowKey={(p) => p.movimientoID ?? `L${p.loteOrigenID}`} size="small" dataSource={datos.pendientes} columns={pendientes} pagination={{ pageSize: 20 }} locale={{ emptyText: "No hay ingresos por clasificar" }} /> },
        { key: "l", label: "Lotes", children: <Table rowKey="loteID" size="small" dataSource={datos.lotes} columns={lotes} pagination={{ pageSize: 20 }} /> },
      ]} />
      <Modal open={!!form} title={form ? `Clasificar · ${form.producto} · ${form.referenciaTipo}` : ""} okText="Crear lote" cancelText="Cancelar" confirmLoading={guardando} onOk={guardar} onCancel={() => setForm(null)}>
        {form && (
          <>
            <p>Fecha: <b>{dia(form.fecha)}</b>{proveedor(form) !== "—" && <> · Proveedor: <b>{proveedor(form)}</b></>}</p>
            {proveedor(form) === "—" && (
              <>
                <p>Proveedor (opcional)</p>
                <Select allowClear showSearch optionFilterProp="label" placeholder="Productor o proveedor del café" style={{ width: "100%" }} value={form.clienteID}
                  options={clientes.map((c) => ({ value: c.clienteID, label: `${c.clienteNombre ?? ""} ${c.clienteApellido ?? ""}`.trim() }))}
                  onChange={(v) => setForm({ ...form, clienteID: v ?? null })} />
              </>
            )}
            <p>Cantidad a clasificar en este lote (QQ), máximo {qq(form.pendienteQQ)}</p>
            <InputNumber min={0.01} max={form.pendienteQQ} step={0.5} style={{ width: "100%" }} value={form.cantidadQQ} onChange={(v) => setForm({ ...form, cantidadQQ: v })} />
            <p style={{ marginTop: 12 }}>Variedad</p>
            <Select showSearch optionFilterProp="label" style={{ width: "100%" }} value={form.variedadID} options={opciones("variedad", "variedadID")} onChange={(v) => setForm({ ...form, variedadID: v })} />
            <p style={{ marginTop: 12 }}>Calidad</p>
            <Select showSearch optionFilterProp="label" style={{ width: "100%" }} value={form.calidadID} options={opciones("calidad", "calidadID")} onChange={(v) => setForm({ ...form, calidadID: v })} />
            <p style={{ marginTop: 12 }}>Finca y procedencia</p>
            <Select showSearch optionFilterProp="label" style={{ width: "100%" }} value={form.fincaID} options={fincas} onChange={(v) => setForm({ ...form, fincaID: v })} />
            <p style={{ marginTop: 12 }}>Humedad (%)</p>
            <InputNumber min={0} max={100} step={0.1} style={{ width: "100%" }} value={form.humedad} onChange={(v) => setForm({ ...form, humedad: v })} />
            <p style={{ marginTop: 12 }}>Observaciones (opcional)</p>
            <Input.TextArea rows={2} maxLength={200} value={form.observaciones} onChange={(e) => setForm({ ...form, observaciones: e.target.value })} />
          </>
        )}
      </Modal>
    </ProtectedPage>
  );
}
