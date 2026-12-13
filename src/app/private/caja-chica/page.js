"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  message,
  Button,
  Space,
  Popconfirm,
  Table,
  DatePicker,
  Spin,
  Modal,
  InputNumber,
  Radio,
  Drawer,
  Segmented,
} from "antd";
import { PlusOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { fechaDia } from "@/lib/fechaDia";
import Formulario from "@/components/Formulario";
import PreviewModal from "@/components/Modal";
import {
  limpiarFormulario,
  validarFloatPositivo,
} from "@/config/validacionesForm";
import { formatNumber } from "@/components/Formulario";

import ProtectedPage from "@/components/ProtectedPage";
import { BotonEditar, BotonEliminar } from "@/components/BotonesAccion";
import ProtectedButton from "@/components/ProtectedButton";
import EstadisticasCards from "@/components/ReportesElement/DatosEstadisticos";

const ETIQUETA = {
  COMPRA: "Compra directa",
  LIQDEPOSITO: "Liquidación de depósito",
  ENTREGA: "Entrega de contrato",
  VENTA: "Venta directa",
  LIQSALIDA: "Liquidación de salida",
  ENTREGASALIDA: "Entrega de contrato de salida",
};
export default function CajaChicaPage() {
  const router = useRouter();
  const [movimientos, setMovimientos] = useState([]);
  const [selectedMovimiento, setSelectedMovimiento] = useState(null);
  const [descripcion, setDescripcion] = useState("");
  const [monto, setMonto] = useState("");
  // Initialize as object for react-select compatibility in Formulario
  const [tipo, setTipo] = useState({ label: "Salida", value: "Salida" });
  const [errors, setErrors] = useState({});
  const [previewVisible, setPreviewVisible] = useState(false);
  const [drawerAbierto, setDrawerAbierto] = useState(false); // el formulario de movimientos vive en un drawer
  const [submitting, setSubmitting] = useState(false);
  const [filtroFecha, setFiltroFecha] = useState(dayjs());
  const [filtroEstado, setFiltroEstado] = useState("completados"); // todos | completados | anulados
  const [loading, setLoading] = useState(false);

  const [messageApi, contextHolder] = message.useMessage();
  const [modalApi, modalCtx] = Modal.useModal();
  const messageApiRef = useRef(messageApi);

  const cargarMovimientos = async (fecha) => {
    try {
      setLoading(true);
      // If fecha is undefined, use current filtroFecha state.
      // If explicit null is passed (cleared), use null.
      const dateToUse = fecha === undefined ? filtroFecha : fecha;

      const day = dateToUse ? dayjs(dateToUse).format("YYYY-MM-DD") : "";
      const url = day ? `/api/caja-chica?date=${day}` : `/api/caja-chica`;

      const res = await fetch(url);

      if (!res.ok) return;
      const data = await res.json();

      setMovimientos(data);
    } catch (e) {
      console.error(e);
      messageApiRef.current.error("Error cargando movimientos");
    } finally {
      setLoading(false);
    }
  };

  // Compras con pago pendiente: se pagan desde aquí y el pago sale de la caja de hoy
  const [pendientes, setPendientes] = useState([]);
  const [pagando, setPagando] = useState(null); // { tipo, id, cliente, pendiente, cobrar }
  const [montoPago, setMontoPago] = useState(0);
  const [enCaja, setEnCaja] = useState(true); // false: se pagó/cobró por transferencia u otro medio, sin mover la caja chica

  const cargarPendientes = async () => {
    try {
      const res = await fetch("/api/caja-chica/pendientes");
      if (res.ok) setPendientes(await res.json());
      else messageApiRef.current.error("No se pudieron cargar los pagos pendientes");
    } catch {
      messageApiRef.current.error("No se pudieron cargar los pagos pendientes");
    }
  };

  const pagarPendiente = async (forzar = false) => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/caja-chica/pendientes/${pagando.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo: pagando.tipo, monto: montoPago, confirmarSinSaldo: forzar, enCaja }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (err.saldoInsuficiente) {
          return modalApi.confirm({
            zIndex: 2000,
            title: "Saldo insuficiente en la caja chica",
            content: `La caja chica tiene L. ${formatNumber(err.saldo)} y este pago es de L. ${formatNumber(err.monto)}. ¿Desea continuar de todos modos? La caja quedará en negativo.`,
            okText: "Continuar",
            cancelText: "Cancelar",
            onOk: () => pagarPendiente(true),
          });
        }
        return messageApiRef.current.error(err.error || "Error al registrar el pago");
      }
      messageApiRef.current.success(enCaja ? "Pago registrado en la caja chica" : "Pago registrado fuera de la caja chica");
      setPagando(null);
      await Promise.all([cargarMovimientos(), cargarPendientes()]);
      window.dispatchEvent(new Event("caja-chica-updated"));
    } catch {
      messageApiRef.current.error("Error de red o servidor");
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    cargarMovimientos();
    cargarPendientes();
  }, []);

  // Derived state for filtered movements
  // If we fetched specific date from server, we show what we got.
  // If we fetched ALL history (date=null), we might still want to filter locally?
  // actually, if we fetch all, we show all. If we filter specific date, we fetch specific date.
  // The client side filter is redundant if the server is doing it, but harmless.
  // HOWEVER, if fetching 'all', we don't want to filter by 'filtroFecha' if 'filtroFecha' is null.
  // If 'filtroFecha' is set, we fetched that date, so filtering by it matches.
  const movimientosFiltrados = movimientos.filter((m) =>
    filtroEstado === "anulados" ? m.estado === "Anulado" : filtroEstado === "completados" ? m.estado !== "Anulado" : true,
  );

  // Calculate totals directly from filtered data
  const totales = movimientos.reduce(
    (acc, mov) => {
      if (mov.estado === "Anulado") return acc; // los anulados se muestran pero no suman
      const m = parseFloat(mov.monto);
      const movDate = dayjs(mov.fecha).format("YYYY-MM-DD");

      // Track the latest date in the current list
      if (!acc.latestDay || movDate > acc.latestDay) {
        acc.latestDay = movDate;
        acc.latestSI = 0;
        acc.latestE = 0;
        acc.latestS = 0;
      }

      if (movDate === acc.latestDay) {
        if (mov.tipo === "Saldo Inicial") acc.latestSI += m;
        if (mov.tipo === "Entrada") acc.latestE += m;
        if (mov.tipo === "Salida") acc.latestS += m;
      }

      // We still sum all Entradas and Salidas in the view for the cards
      if (mov.tipo === "Entrada") acc.entradas += m;
      if (mov.tipo === "Salida") acc.salidas += m;
      if (mov.tipo === "Saldo Inicial") acc.countSI++;

      return acc;
    },
    {
      entradas: 0,
      salidas: 0,
      countSI: 0,
      latestDay: null,
      latestSI: 0,
      latestE: 0,
      latestS: 0,
    },
  );

  // The 'Saldo Inicial' shown in the card will be the SI of the day being viewed
  // or the latest day in the list if viewing all.
  totales.saldoInicialView = totales.latestSI;

  // The 'Balance Actual' will be the balance of the latest day in the view
  // (which represents the liquid cash state).
  totales.balance = totales.latestSI + totales.latestE - totales.latestS;

  useEffect(() => {
    if (!descripcion.trim()) {
      // Reset logic needs to handle object state for tipo
      setDescripcion("");
      setMonto("");
      setTipo({ label: "Salida", value: "Salida" });
      setErrors({});
      setSelectedMovimiento(null);
    }
  }, [descripcion]);

  const fields = [
    {
      label: "Descripción",
      value: descripcion,
      setter: setDescripcion,
      type: "text",
      required: true,
      error: errors["Descripción"],
      validator: (v) => (v?.trim() ? null : "Ingrese una descripción válida"),
    },
    {
      label: "Monto",
      value: monto,
      setter: setMonto,
      type: "Float",
      required: true,
      error: errors["Monto"],
      validator: validarFloatPositivo,
    },
    {
      label: "Tipo de Movimiento",
      value: tipo,
      setter: setTipo,
      type: "select",
      required: true,
      options: [
        { label: "Entrada", value: "Entrada" },
        { label: "Salida", value: "Salida" },
        { label: "Saldo Inicial", value: "Saldo Inicial" },
      ],
      error: errors["Tipo de Movimiento"],
      validator: (v) => (v ? null : "Seleccione un tipo"),
    },
  ];

  // Función de validación local
  const validarDatos = () => {
    const newErrors = {};
    let isValid = true;

    fields.forEach((field) => {
      if (field.required && field.validator) {
        const error = field.validator(field.value);
        if (error) {
          newErrors[field.label] = error;
          isValid = false;
        }
      }
    });

    setErrors(newErrors);

    if (!isValid) {
      messageApi.error("Por favor corrija los errores en el formulario");
    }

    return isValid;
  };

  const handleRegistrarClick = (e) => {
    if (e) e.preventDefault();
    if (validarDatos()) {
      setPreviewVisible(true);
    }
  };

  // Si el movimiento pertenece a una operación (compra, liquidación, entrega...), el aviso trae el botón que lleva directo a ella
  const mostrarError = (err, porDefecto) => {
    messageApiRef.current.error({
      content: (
        <span>
          {err.error || porDefecto}
          {err.destino && (
            <Button type="primary" size="small" style={{ marginLeft: 12 }} onClick={() => router.push(`${err.destino.ruta}?id=${err.destino.id}`)}>
              Ir a la {err.destino.nombre} #{err.destino.id}
            </Button>
          )}
        </span>
      ),
      duration: err.destino ? 12 : 8,
    });
  };

  const handleConfirmar = async () => {
    // el formulario pudo vaciarse con la vista previa abierta: no se envía vacío
    if (!validarDatos()) {
      setPreviewVisible(false);
      return;
    }
    setSubmitting(true);
    const payload = {
      descripcion: descripcion.trim(),
      monto: parseFloat(monto),
      tipo: tipo.value, // Extract value from object
    };
    const url = selectedMovimiento
      ? `/api/caja-chica/${selectedMovimiento.id}`
      : "/api/caja-chica";
    const method = selectedMovimiento ? "PUT" : "POST";

    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        messageApiRef.current.success(
          selectedMovimiento ? "Movimiento actualizado" : "Movimiento agregado",
        );

        setPreviewVisible(false);
        limpiarFormulario({
          descripcion: "",
          monto: "",
          tipo: { label: "Salida", value: "Salida" },
          errors: {},
          selectedMovimiento: null,
        });
        // Manual reset
        setDescripcion("");
        setMonto("");
        setTipo({ label: "Salida", value: "Salida" });
        setErrors({});
        setSelectedMovimiento(null);
        setDrawerAbierto(false);
        await cargarMovimientos();
        // Notificar al widget
        window.dispatchEvent(new Event("caja-chica-updated"));
      } else {
        mostrarError(await res.json().catch(() => ({})), "Error al guardar");
      }
    } catch {
      messageApiRef.current.error("Error de red o servidor");
    } finally {
      setSubmitting(false);
    }
  };

  const tipoOptions = [
    { label: "Entrada", value: "Entrada" },
    { label: "Salida", value: "Salida" },
    { label: "Saldo Inicial", value: "Saldo Inicial" },
  ];

  const handleEdit = (mov) => {
    setSelectedMovimiento(mov);
    setDescripcion(mov.descripcion);
    setMonto(mov.monto.toString());
    const opcion = tipoOptions.find(
      (o) => o.value.toLowerCase() === mov.tipo.trim().toLowerCase(),
    );
    setTipo(opcion || { label: "Salida", value: "Salida" });
    setDrawerAbierto(true);
  };

  const cerrarDrawer = () => {
    setDrawerAbierto(false);
    setPreviewVisible(false); // si la vista previa seguía abierta, quedaría mostrando un formulario vacío
    setDescripcion(""); // limpia el formulario y sale del modo edición
  };

  const handleDelete = async (id) => {
    try {
      const res = await fetch(`/api/caja-chica/${id}`, { method: "DELETE" });
      if (res.ok) {
        messageApiRef.current.success("Movimiento anulado");
        await cargarMovimientos();
        window.dispatchEvent(new Event("caja-chica-updated"));
      } else {
        // el servidor explica por qué no se puede y qué hacer
        mostrarError(await res.json().catch(() => ({})), "No se pudo anular el movimiento");
      }
    } catch {
      messageApiRef.current.error("Error de red o servidor");
    }
  };

  const columnas = [
    {
      title: "Fecha",
      dataIndex: "fecha",
      render: (f) => dayjs(f).format("DD/MM/YYYY"),
    },
    {
      title: "Descripción",
      dataIndex: "descripcion",
      render: (d, r) => (r.estado === "Anulado" ? <span style={{ textDecoration: "line-through", opacity: 0.6 }}>{d}</span> : d),
    },
    {
      title: "Estado",
      dataIndex: "estado",
      render: (e) => (e === "Anulado" ? <span className="px-2 py-1 rounded-full text-xs font-medium bg-gray-200 text-gray-700">Anulado</span> : "Activo"),
    },
    {
      title: "Tipo",
      dataIndex: "tipo",
      render: (t) => (
        <span
          className={`px-2 py-1 rounded-full text-xs font-medium ${
            t === "Entrada"
              ? "bg-green-100 text-green-800"
              : t === "Salida"
                ? "bg-red-100 text-red-800"
                : t.endsWith("externo") ? "bg-gray-100 text-gray-700" : "bg-blue-100 text-blue-800"
          }`}
        >
          {t}
        </span>
      ),
    },
    {
      title: "Monto",
      dataIndex: "monto",
      align: "right",
      render: (m) => `L. ${formatNumber(m)}`,
    },
    { title: "Registró", dataIndex: ["users", "userName"], render: (u) => u || "—" },
    {
      title: "Acciones",
      key: "acciones",
      render: (_, record) => record.estado === "Anulado" ? null : (
        <Space size="small">
          {!record.tipo.endsWith("externo") && <BotonEditar onClick={() => handleEdit(record)} />}
          <ProtectedButton accion="eliminar"><Popconfirm
            title="¿Anular movimiento?"
            description="Queda en la tabla como Anulado y deja de contar en el saldo."
            okText="Sí"
            cancelText="No"
            onConfirm={() => handleDelete(record.id)}
          >
            <BotonEliminar />
          </Popconfirm></ProtectedButton>
        </Space>
      ),
    },
  ];

  const stats = [
    {
      titulo: "Saldo Inicial",
      valor: formatNumber(totales.saldoInicialView),
      color: "#4A2E16",
    },
    {
      titulo: "Entradas",
      valor: formatNumber(totales.entradas),
      color: "#1F6B4A",
    },
    {
      titulo: "Salidas",
      valor: formatNumber(totales.salidas),
      color: "#8A4B1F",
    },
    {
      titulo: "Balance Actual",
      valor: formatNumber(totales.balance),
      color: totales.balance >= 0 ? "#1F6B4A" : "#B42318", // negativo: rojo de error
    },
  ];

  return (
    <ProtectedPage allowedRoles={["ADMIN", "GERENCIA", "COLABORADORES"]}>
      {contextHolder}
      {modalCtx}

      {/* Formulario en drawer */}
      <Drawer
        open={drawerAbierto}
        onClose={cerrarDrawer}
        width={520}
        title={selectedMovimiento ? "Editar movimiento" : "Nuevo movimiento"}
        destroyOnHidden
      >
        <Formulario
          title={
            selectedMovimiento ? "Editar Movimiento" : "Registrar Movimiento"
          }
          fields={fields}
          onSubmit={handleRegistrarClick}
          submitting={submitting}
          button={{ accion: selectedMovimiento ? "editar" : "crear",
            text: selectedMovimiento ? "Actualizar" : "Guardar",
            onClick: handleRegistrarClick,
            type: "primary",
          }}
        />
      </Drawer>

      {/* Modal */}
      <PreviewModal
        open={previewVisible}
        title="Confirmar Movimiento"
        onCancel={() => setPreviewVisible(false)}
        onConfirm={handleConfirmar}
        confirmLoading={submitting}
        fields={fields.map((f) => ({
          label: f.label,
          value: f.type === "select" ? f.value?.label : f.value,
        }))}
      />

      {/* Estadísticas */}
      <div className="mb-6">
        <EstadisticasCards data={stats} />
      </div>

      {/* Filtro por fecha */}
      <div className="mb-4 flex items-center gap-2">
        <ProtectedButton accion="crear">
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setDrawerAbierto(true)}>
            Nuevo movimiento
          </Button>
        </ProtectedButton>
        <DatePicker
          value={filtroFecha}
          onChange={(date) => {
            setFiltroFecha(date);
            cargarMovimientos(date);
          }}
          allowClear
          placeholder="Sin filtro (Ver todo)"
          className="rounded border-gray-300"
        />
        <Button
          onClick={() => {
            const today = dayjs();
            setFiltroFecha(today);
            cargarMovimientos(today);
          }}
        >
          Hoy
        </Button>
        <ProtectedButton accion="crear"><Popconfirm
          title="¿Cerrar caja del día seleccionado?"
          description="Esto generará el Saldo Inicial para el día siguiente basado en el balance actual."
          onConfirm={async () => {
            const dateToUse = filtroFecha || dayjs();
            const tomorrow = dateToUse.add(1, "day").format("YYYY-MM-DD");
            try {
              setLoading(true);
              // Trigger the lazy evaluation for tomorrow, which sums up today's balance
              const res = await fetch(`/api/caja-chica?date=${tomorrow}`);
              if (res.ok) {
                messageApiRef.current.success(
                  "Caja cerrada. Saldo inicial generado para mañana.",
                );
                // Optionally switch view to tomorrow or stay?
                // User likely wants to stay, just confirm it's done.
              } else {
                messageApiRef.current.error("Error al cerrar caja");
              }
            } catch (e) {
              console.error(e);
              messageApiRef.current.error("Error de conexión");
            } finally {
              setLoading(false);
            }
          }}
          okText="Sí, Cerrar"
          cancelText="Cancelar"
        >
          <Button type="default" danger>
            Cerrar Caja
          </Button>
        </Popconfirm></ProtectedButton>
      </div>

      {/* Pagos pendientes: compras directas, liquidaciones de depósito y entregas de contrato */}
      {pendientes.length > 0 && (
        <div className="mb-6">
          <h3 className="mb-2 font-semibold">Pagos y cobros pendientes ({pendientes.length})</h3>
          <Table
            dataSource={pendientes}
            rowKey={(r) => `${r.tipo}-${r.id}`}
            bordered
            size="small"
            pagination={false}
            scroll={{ x: "max-content" }}
            columns={[
              { title: "Operación", render: (_, r) => `${ETIQUETA[r.tipo]} #${r.id}` },
              // las compras guardan el día a medianoche UTC; liquidaciones y entregas, la hora real
              { title: "Fecha", dataIndex: "fecha", render: (f, r) => (r.tipo === "COMPRA" ? fechaDia(f) : new Date(f).toLocaleDateString("es-HN", { timeZone: "America/Tegucigalpa" })) },
              { title: "Cliente / Comprador", dataIndex: "cliente" },
              { title: "Total", dataIndex: "total", align: "right", render: (m) => `L. ${formatNumber(m)}` },
              { title: "Pendiente", dataIndex: "pendiente", align: "right", render: (m) => `L. ${formatNumber(m)}` },
              {
                title: "Acciones",
                key: "pagar",
                render: (_, r) => (
                  <ProtectedButton accion="crear">
                    <Button type="primary" size="small" onClick={() => { setPagando(r); setMontoPago(r.pendiente); setEnCaja(true); }}>
                      {r.cobrar ? "Cobrar" : "Pagar"}
                    </Button>
                  </ProtectedButton>
                ),
              },
            ]}
          />
        </div>
      )}
      <Modal
        open={!!pagando}
        title={`${pagando?.cobrar ? "Cobrar" : "Pagar"} ${pagando ? ETIQUETA[pagando.tipo].toLowerCase() : ""} #${pagando?.id ?? ""} - ${pagando?.cliente ?? ""}`}
        okText={pagando?.cobrar ? "Registrar cobro" : "Registrar pago"}
        cancelText="Cancelar"
        confirmLoading={submitting}
        onOk={() => pagarPendiente()}
        onCancel={() => setPagando(null)}
      >
        <p>Pendiente: L. {formatNumber(pagando?.pendiente ?? 0)}. {pagando?.cobrar ? "Puede cobrar todo o una parte." : "Puede pagar todo o una parte."}</p>
        <InputNumber
          value={montoPago}
          onChange={(v) => setMontoPago(v ?? 0)}
          min={0.01}
          max={pagando?.pendiente}
          precision={2}
          addonBefore="L."
          style={{ width: "100%" }}
        />
        <Radio.Group value={enCaja} onChange={(e) => setEnCaja(e.target.value)} style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 4 }}>
          <Radio value={true}>{pagando?.cobrar ? "Entra a la caja chica de hoy" : "Sale de la caja chica de hoy"}</Radio>
          <Radio value={false}>Fuera de la caja chica (transferencia u otro medio)</Radio>
        </Radio.Group>
      </Modal>

      {/* Tabla */}
      <Spin spinning={loading} tip="Cargando movimientos...">
        <Segmented
          style={{ marginBottom: 8 }}
          value={filtroEstado}
          onChange={setFiltroEstado}
          options={[
            { label: "Todos", value: "todos" },
            { label: "Completados", value: "completados" },
            { label: "Anulados", value: "anulados" },
          ]}
        />
        <Table
          dataSource={movimientosFiltrados}
          columns={columnas}
          rowKey="id"
          bordered
          size="small"
          scroll={{ x: "max-content" }}
        />
      </Spin>
    </ProtectedPage>
  );
}
