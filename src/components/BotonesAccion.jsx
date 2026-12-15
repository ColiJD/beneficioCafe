"use client";
import { Button, ConfigProvider } from "antd";
import { EditFilled, DeleteFilled, EyeOutlined, ExperimentOutlined, FilePdfOutlined, QrcodeOutlined } from "@ant-design/icons";

// Acciones de fila con icono (mismo estándar en todas las tablas). Llevan title y aria-label para el cursor y los lectores de pantalla.
// Sin animación: se desactiva la onda al hacer clic y la transición al pasar el mouse (solo en estos botones).
const sinAnimacion = { transition: "none" };
const Accion = ({ style, ...p }) => (
  <ConfigProvider wave={{ disabled: true }}>
    <Button size="small" style={{ ...sinAnimacion, ...style }} {...p} />
  </ConfigProvider>
);

export const BotonEditar = ({ titulo = "Editar", ...p }) => (
  <Accion icon={<EditFilled />} title={titulo} aria-label={titulo} {...p} />
);

export const BotonEliminar = ({ titulo = "Eliminar", ...p }) => (
  <Accion danger icon={<DeleteFilled />} title={titulo} aria-label={titulo} {...p} />
);

export const BotonVer = ({ titulo = "Ver", ...p }) => (
  <Accion icon={<EyeOutlined />} title={titulo} aria-label={titulo} {...p} />
);

export const BotonAnalisis = ({ titulo = "Análisis", ...p }) => (
  <Accion icon={<ExperimentOutlined />} title={titulo} aria-label={titulo} {...p} />
);

export const BotonPdf = ({ titulo = "PDF", ...p }) => (
  <Accion icon={<FilePdfOutlined />} title={titulo} aria-label={titulo} {...p} />
);

export const BotonQr = ({ titulo = "QR", ...p }) => (
  <Accion icon={<QrcodeOutlined />} title={titulo} aria-label={titulo} {...p} />
);
