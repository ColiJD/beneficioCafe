"use client";
import { useEffect, useState } from "react";
import { Table, Button, Modal, Input, Select, Tabs, Switch, message } from "antd";
import ProtectedPage from "@/components/ProtectedPage";
import EncabezadoPagina from "@/components/EncabezadoPagina";
import usePermisos from "@/components/usePermisos";
import { puedeEnModulo } from "@/lib/modulos";
import { departamentos, municipiosPorDepartamento } from "../cliente/data";

const TIPOS = {
  variedad: { titulo: "Variedades", id: "variedadID" },
  calidad: { titulo: "Calidades", id: "calidadID" },
  finca: { titulo: "Fincas", id: "fincaID" },
};
const nombreCliente = (c) => `${c.clienteNombre ?? ""} ${c.clienteApellido ?? ""}`.trim();

export default function CatalogosPage() {
  const acc = usePermisos();
  const [tipo, setTipo] = useState("variedad");
  const [filas, setFilas] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [form, setForm] = useState(null); // null = cerrado; { [id]?, nombre, ... }
  const [msg, ctx] = message.useMessage();
  const cat = TIPOS[tipo];

  const cargar = async () => {
    const r = await fetch(`/api/catalogos/${tipo}`);
    if (r.ok) setFilas(await r.json());
  };
  useEffect(() => { cargar(); }, [tipo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (tipo !== "finca" || clientes.length) return;
    fetch("/api/clientes").then((r) => (r.ok ? r.json() : [])).then((d) => setClientes(Array.isArray(d) ? d : []));
  }, [tipo]); // eslint-disable-line react-hooks/exhaustive-deps

  const puedeCrear = puedeEnModulo(acc, "catalogos", "crear");
  const puedeEditar = puedeEnModulo(acc, "catalogos", "editar");

  const guardar = async () => {
    const editando = form[cat.id];
    const res = await fetch(`/api/catalogos/${tipo}${editando ? `/${editando}` : ""}`, {
      method: editando ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form),
    });
    if (!res.ok) return msg.error((await res.json()).error || "Error");
    msg.success("Guardado");
    setForm(null);
    cargar();
  };
  const activar = async (f, activo) => {
    const res = await fetch(`/api/catalogos/${tipo}/${f[cat.id]}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ activo }) });
    if (!res.ok) return msg.error((await res.json()).error || "Error");
    cargar();
  };

  const columnas = [
    { title: "ID", dataIndex: cat.id, width: 80 },
    { title: "Nombre", dataIndex: "nombre" },
    ...(tipo === "finca" ? [
      { title: "Productor", render: (_, f) => nombreCliente(clientes.find((c) => c.clienteID === f.clienteID) ?? {}) || "—" },
      { title: "Municipio", dataIndex: "municipio" },
      { title: "Departamento", dataIndex: "departamento" },
    ] : []),
    { title: "Activo", dataIndex: "activo", render: (a, f) => <Switch checked={a} disabled={!puedeEditar} onChange={(v) => activar(f, v)} /> },
    { title: "", render: (_, f) => puedeEditar && <Button size="small" onClick={() => setForm({ ...f })}>Editar</Button> },
  ];

  return (
    <ProtectedPage>
      {ctx}
      <EncabezadoPagina titulo="Catálogos de trazabilidad">
        {puedeCrear && <Button type="primary" onClick={() => setForm({ nombre: "" })}>Agregar</Button>}
      </EncabezadoPagina>
      <Tabs activeKey={tipo} onChange={setTipo} items={Object.entries(TIPOS).map(([k, v]) => ({ key: k, label: v.titulo }))} />
      <Table rowKey={cat.id} dataSource={filas} columns={columnas} pagination={{ pageSize: 20 }} size="small" />
      <Modal open={!!form} title={`${form?.[cat.id] ? "Editar" : "Agregar"} · ${cat.titulo}`} okText="Guardar" cancelText="Cancelar" onOk={guardar} onCancel={() => setForm(null)}>
        <p>Nombre</p>
        <Input value={form?.nombre} maxLength={tipo === "finca" ? 120 : 80} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
        {tipo === "finca" && (
          <>
            <p style={{ marginTop: 12 }}>Productor (opcional)</p>
            <Select allowClear showSearch optionFilterProp="label" style={{ width: "100%" }} value={form?.clienteID ?? undefined}
              options={clientes.map((c) => ({ value: c.clienteID, label: nombreCliente(c) }))} onChange={(v) => setForm({ ...form, clienteID: v ?? null })} />
            <p style={{ marginTop: 12 }}>Departamento</p>
            <Select allowClear showSearch style={{ width: "100%" }} value={form?.departamento ?? undefined} options={departamentos.map((d) => ({ value: d, label: d }))}
              onChange={(v) => setForm({ ...form, departamento: v ?? null, municipio: null })} />
            <p style={{ marginTop: 12 }}>Municipio</p>
            <Select allowClear showSearch disabled={!form?.departamento} style={{ width: "100%" }} value={form?.municipio ?? undefined}
              options={(municipiosPorDepartamento[form?.departamento] || []).map((m) => ({ value: m, label: m }))} onChange={(v) => setForm({ ...form, municipio: v ?? null })} />
          </>
        )}
      </Modal>
    </ProtectedPage>
  );
}
