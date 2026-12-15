import { Drawer, Button, InputNumber, Form, Input, Select } from "antd";
import { useState, useMemo, useEffect } from "react";
import { calcularCafeDesdeProducto, calcularPesoBrutoDesdeOro } from "@/lib/calculoCafe";
import SelectorLotes from "@/components/SelectorLotes";
import usePagoCliente from "@/components/usePagoCliente";

export default function LiquidacionDrawer({
  visible,
  onClose,
  comprador,
  detalles = [],
  onLiquidar,
  messageApi,
  zIndex,
}) {
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const [productoSeleccionado, setProductoSeleccionado] = useState(null);
  const [lotes, setLotes] = useState([]); // lotes de origen (solo con trazabilidad)
  const [catalogo, setCatalogo] = useState([]); // productos con tara, descuento y factor para la fórmula
  const pesoBrutoLb = Form.useWatch("pesoBrutoLb", form);
  const totalSacos = Form.useWatch("totalSacos", form);

  useEffect(() => {
    if (!visible) return;
    fetch("/api/productos")
      .then((r) => (r.ok ? r.json() : []))
      .then((lista) => setCatalogo(Array.isArray(lista) ? lista : []))
      .catch(() => setCatalogo([]));
  }, [visible]);

  const datosProducto = useMemo(() => {
    const p = catalogo.find((x) => x.productID === productoSeleccionado);
    return p ? { data: { tara: Number(p.tara) || 0, descuento: Number(p.descuento) || 0, factorOro: Number(p.factorOro) || 1 } } : null;
  }, [catalogo, productoSeleccionado]);
  const usaSacos = (datosProducto?.data?.tara ?? 0) > 0;

  const esLata = catalogo.find((x) => x.productID === productoSeleccionado)?.productName === "Cafe Lata";

  // El oro a liquidar sale de la fórmula del producto (peso bruto, sacos, descuento y factor), igual que en compras y entregas
  const oroCalculado = useMemo(
    () => (datosProducto ? Number(calcularCafeDesdeProducto(pesoBrutoLb, usaSacos ? totalSacos : 0, datosProducto, 0).oro) : 0),
    [datosProducto, pesoBrutoLb, totalSacos, usaSacos],
  );

  const roundToTwo = (num) => Math.round((num + Number.EPSILON) * 100) / 100;

  // Valor de lo que se liquida (cada salida a su precio, FIFO) para el abono a la deuda del comprador y el cobro por caja chica
  const [valorLiq, setValorLiq] = useState(0);
  useEffect(() => {
    if (!visible || !comprador?.value || !productoSeleccionado || !(oroCalculado > 0)) {
      setValorLiq(0);
      return;
    }
    let vigente = true;
    fetch(`/api/salidas/liquidarSalida/total?compradorID=${comprador.value}&productoID=${productoSeleccionado}&cantidad=${oroCalculado}`)
      .then((r) => (r.ok ? r.json() : { total: 0 }))
      .then((d) => vigente && setValorLiq(Number(d.total) || 0))
      .catch(() => {});
    return () => {
      vigente = false;
    };
  }, [visible, comprador?.value, productoSeleccionado, oroCalculado]);
  const pago = usePagoCliente({ compradorID: visible ? comprador?.value : undefined, total: valorLiq });

  // Obtener productos únicos de los detalles pendientes
  const productosDisponibles = useMemo(() => {
    const map = new Map();
    detalles.forEach((d) => {
      if (!map.has(d.productoID)) {
        map.set(d.productoID, d.productName);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({
      value: id,
      label: name,
    }));
  }, [detalles]);

  // Cantidad pendiente para el producto seleccionado
  const cantidadPendienteProducto = useMemo(() => {
    if (!productoSeleccionado) return 0;
    return detalles
      .filter((d) => d.productoID === productoSeleccionado)
      .reduce((sum, d) => sum + Number(d.cantidadPendiente || 0), 0);
  }, [detalles, productoSeleccionado]);

  // Libras que faltan para completar lo pendiente (con los sacos digitados), como en la entrega de contrato
  const librasParaCompletar = useMemo(
    () => (datosProducto ? Number(calcularPesoBrutoDesdeOro(cantidadPendienteProducto, usaSacos ? totalSacos : 0, datosProducto).pesoBruto) : 0),
    [datosProducto, cantidadPendienteProducto, totalSacos, usaSacos],
  );

  const handleConfirm = async () => {
    try {
      const values = await form.validateFields();

      if (!(oroCalculado > 0)) {
        messageApi.error("Con ese peso bruto y esos sacos el oro calculado es 0");
        return;
      }
      if (oroCalculado > roundToTwo(cantidadPendienteProducto)) {
        messageApi.error(
          `La cantidad excede lo pendiente para este producto (${cantidadPendienteProducto.toFixed(2)} QQ)`,
        );
        return;
      }

      if (!pago.validar()) return;

      setSubmitting(true);

      await onLiquidar({
        ...pago.extra,
        productoID: values.productoID,
        cantidadLiquidar: oroCalculado,
        pesoBrutoLb: values.pesoBrutoLb,
        totalSacos: usaSacos ? values.totalSacos : 0,
        descripcion: values.descripcion,
        lotes: lotes.filter((l) => l.loteID),
      });

      form.resetFields();
      pago.limpiar();
      setProductoSeleccionado(null);
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      title={`Liquidar Salida - ${comprador?.label || ""}`}
      width={450}
      onClose={onClose}
      open={visible}
      zIndex={zIndex}
      forceRender
      footer={
        <div style={{ textAlign: "right" }}>
          <Button onClick={onClose} style={{ marginRight: 8 }}>
            Cancelar
          </Button>
          <Button onClick={handleConfirm} type="primary" loading={submitting}>
            Liquidar
          </Button>
        </div>
      }
    >
      <Form form={form} layout="vertical">
        <Form.Item
          label="Producto a Liquidar"
          name="productoID"
          rules={[{ required: true, message: "Seleccione un producto" }]}
        >
          <Select
            options={productosDisponibles}
            placeholder="Seleccione el producto"
            onChange={(val) => setProductoSeleccionado(val)}
          />
        </Form.Item>

        <p>
          <strong>Pendiente para este producto:</strong>{" "}
          {Number(cantidadPendienteProducto).toFixed(2)} QQ
        </p>

        <Form.Item
          label="Peso bruto (lb)"
          name="pesoBrutoLb"
          rules={[
            { required: true, message: "Ingrese el peso bruto" },
            { type: "number", min: 0.01, message: "Debe ser mayor a 0" },
          ]}
        >
          <InputNumber min={0} step={0.01} style={{ width: "100%" }} />
        </Form.Item>

        {usaSacos && (
          <Form.Item
            label="Total de sacos"
            name="totalSacos"
            rules={[
              { required: true, message: "Ingrese los sacos" },
              { type: "number", min: 1, message: "Debe ser mayor a 0" },
            ]}
          >
            <InputNumber min={0} step={1} style={{ width: "100%" }} />
          </Form.Item>
        )}

        <p>
          <strong>{esLata ? "Latas necesarias para completar lo pendiente:" : "Peso bruto (lb) necesario para completar lo pendiente:"}</strong>{" "}
          {librasParaCompletar.toLocaleString("es-HN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </p>

        <p>
          <strong>Oro a liquidar (calculado):</strong> {oroCalculado.toFixed(2)} QQ
        </p>

        <SelectorLotes url="/api/Venta/lotes" productoId={productoSeleccionado} cantidadQQ={oroCalculado} value={lotes} onChange={setLotes} />
        {valorLiq > 0 && (
          <p>
            <strong>Valor de la liquidación:</strong> L. {valorLiq.toLocaleString("es-HN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        )}

        {pago.campos.map((c) => (
          <Form.Item key={c.label} label={c.label} validateStatus={c.error ? "error" : undefined} help={c.error} tooltip={c.tooltip}>
            {c.type === "select" ? (
              <Select labelInValue allowClear options={c.options} value={c.value ?? undefined} onChange={(v) => c.setter(v ?? null)} placeholder="Seleccione" />
            ) : (
              <InputNumber min={0} step={0.01} style={{ width: "100%" }} value={c.value === "" ? null : Number(c.value)} onChange={(v) => c.setter(v ?? "")} />
            )}
          </Form.Item>
        ))}
        {pago.resumen.map((c) => (
          <p key={c.label}>
            <strong>{c.label}:</strong> L. {Number(c.value).toLocaleString("es-HN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        ))}

        <Form.Item label="Descripción" name="descripcion">
          <Input.TextArea rows={3} />
        </Form.Item>
      </Form>
      {pago.modalCtx}
    </Drawer>
  );
}
