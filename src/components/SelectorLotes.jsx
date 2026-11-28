"use client";
import { useEffect, useState } from "react";
import { Button, Card, InputNumber, Select, Space, Typography } from "antd";

// Elige de qué lote(s) sale el café de una venta o entrega. Solo aparece si la empresa usa trazabilidad.
// value = [{ loteID, cantidadQQ }]; con un solo lote la cantidad sigue a la de la salida, con varios se reparte a mano.
export default function SelectorLotes({ url, productoId, cantidadQQ, value, onChange }) {
  const [info, setInfo] = useState({ obligatorio: false, lotes: [] });
  const cantidad = Number(cantidadQQ) || 0;

  useEffect(() => {
    onChange([]);
    if (!productoId) return setInfo({ obligatorio: false, lotes: [] });
    fetch(`${url}?productoId=${productoId}`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setInfo(d));
  }, [productoId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Un solo lote: toma toda la cantidad de la salida
  useEffect(() => {
    if (value.length === 1 && value[0].cantidadQQ !== cantidad) onChange([{ ...value[0], cantidadQQ: cantidad }]);
  }, [cantidad, value.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!info.obligatorio) return null;
  const asignado = Math.round(value.reduce((a, x) => a + (Number(x.cantidadQQ) || 0), 0) * 100) / 100;
  const cambiar = (i, parte) => onChange(value.map((x, j) => (j === i ? { ...x, ...parte } : x)));
  const opciones = info.lotes.map((l) => ({ value: l.loteID, label: `${l.codigo} · ${l.variedad ?? ""} · ${l.calidad ?? ""} · saldo ${l.saldoQQ} QQ` }));
  const saldo = (id) => info.lotes.find((l) => l.loteID === id)?.saldoQQ;

  return (
    <Card size="small" title="Lote de origen del café" style={{ margin: "8px 0 16px" }}>
      {!info.lotes.length && <Typography.Text type="danger">No hay lotes clasificados con saldo de este café. Clasifique primero (Inventario → Clasificar café).</Typography.Text>}
      {value.map((x, i) => (
        <Space key={i} style={{ display: "flex", marginBottom: 8 }} wrap>
          <Select showSearch optionFilterProp="label" placeholder="Lote" style={{ width: 360, maxWidth: "100%" }} value={x.loteID} options={opciones.filter((o) => o.value === x.loteID || !value.some((y) => y.loteID === o.value))}
            onChange={(v) => cambiar(i, { loteID: v })} />
          <InputNumber min={0.01} max={saldo(x.loteID)} step={0.5} addonAfter="QQ" value={x.cantidadQQ} disabled={value.length === 1} onChange={(v) => cambiar(i, { cantidadQQ: v })} />
          <Button type="text" danger onClick={() => onChange(value.filter((_, j) => j !== i))}>Quitar</Button>
        </Space>
      ))}
      {value.length < info.lotes.length && <Button size="small" onClick={() => onChange([...value, { loteID: undefined, cantidadQQ: Math.max(0, Math.round((cantidad - asignado) * 100) / 100) }])}>{value.length ? "Agregar otro lote" : "Elegir lote"}</Button>}
      {value.length > 0 && <div style={{ marginTop: 8 }}><Typography.Text type={Math.abs(asignado - cantidad) > 0.01 ? "danger" : "success"}>Asignado {asignado.toFixed(2)} de {cantidad.toFixed(2)} QQ</Typography.Text></div>}
    </Card>
  );
}
