"use client";
import { useEffect, useState } from "react";
import { Button, Card, Checkbox, Col, Collapse, Input, InputNumber, Row, Space, Switch, message } from "antd";
import ProtectedPage from "@/components/ProtectedPage";
import EncabezadoPagina from "@/components/EncabezadoPagina";
import { GRUPOS } from "@/lib/modulos";
import { OPCIONES, TODAS } from "@/lib/empresa-cliente";
import { CLAVE_AJUSTE_MATRICIAL, CLAVE_AJUSTE_VERTICAL, MATRICIAL, bajarMatricial } from "@/Doc/Documentos/funcionesdeDocumentos";

const esOpcion = (k) => OPCIONES.some(([o]) => o === k);

const CAMPOS = [
  ["nombre", "Nombre del beneficio", 120], ["propietario", "Propietario", 120],
  ["ciudad", "Ciudad", 80], ["pais", "País", 80], ["rtn", "RTN", 20], ["telefono", "Teléfono", 30],
];

// Lee la imagen elegida como data URL; el servidor valida formato y tamaño.
const leer = (archivo) => new Promise((ok, mal) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = mal;
  r.readAsDataURL(archivo);
});

// Hoja de prueba: una caja donde saldrá el texto de los recibos (con el ajuste actual) para medir cuánto hay que mover
async function imprimirPrueba() {
  const { default: JsPDF } = await import("jspdf");
  const doc = new JsPDF({ unit: "pt", format: [684, 396], orientation: "landscape" });
  const x1 = MATRICIAL.izquierda, x2 = MATRICIAL.ancho - 45;
  doc.setFont("courier", "bold").setFontSize(10);
  const y1 = 8 + bajarMatricial(); // arriba de la caja = donde empieza el encabezado del recibo
  doc.rect(x1, y1, x2 - x1, 360 - y1);
  doc.text("PRUEBA: el recibo se imprime dentro de esta caja", x1 + 8, y1 + 20);
  doc.text("Si la caja se corta a la derecha, mueva a la izquierda (mm negativos).", x1 + 8, y1 + 36);
  doc.text("Si sobra margen a la izquierda, mueva a la derecha (mm positivos).", x1 + 8, y1 + 52);
  doc.text("Si el encabezado queda muy arriba, baje el espacio (mm positivos).", x1 + 8, y1 + 68);
  const f = document.createElement("iframe");
  f.style.display = "none";
  f.src = URL.createObjectURL(doc.output("blob"));
  f.onload = () => { f.contentWindow.focus(); f.contentWindow.print(); };
  document.body.appendChild(f);
}

function Imagen({ titulo, actual, nuevo, onElegir }) {
  return (
    <Card size="small" title={titulo}>
      <div style={{ height: 120, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 8, background: "#FAFAF9" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={nuevo || actual} alt={titulo} style={{ maxHeight: 110, maxWidth: "100%" }} />
      </div>
      <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,.ico" onChange={(e) => e.target.files[0] && onElegir(e.target.files[0])} />
      {nuevo && <div style={{ color: "#d46b08", marginTop: 4 }}>Imagen nueva: se guarda al pulsar Guardar.</div>}
    </Card>
  );
}

export default function EmpresaPage() {
  const [e, setE] = useState(null);
  const [logo, setLogo] = useState(null);
  const [icono, setIcono] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [msg, ctx] = message.useMessage();

  const cargar = async () => {
    const r = await fetch("/api/empresa", { cache: "no-store" });
    if (r.ok) setE(await r.json());
  };
  useEffect(() => { cargar(); }, []);
  if (!e) return <ProtectedPage allowedRoles={["ADMIN"]}>{ctx}</ProtectedPage>;

  const lista = e.funciones ?? [];
  const todas = e.funciones == null || lista.includes(TODAS);
  const activas = todas ? [] : lista;
  const opcionesActivas = lista.filter(esOpcion);
  const cambiaFunciones = (l) => setE({ ...e, funciones: l });

  const guardar = async () => {
    setGuardando(true);
    const res = await fetch("/api/empresa", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...e, logo, icono }),
    });
    setGuardando(false);
    if (!res.ok) return msg.error((await res.json()).error || "Error");
    msg.success("Guardado. Recargue la página para ver el nombre y el logo nuevos en todo el sistema.");
    setLogo(null);
    setIcono(null);
    cargar();
  };

  return (
    <ProtectedPage allowedRoles={["ADMIN"]}>
      {ctx}
      <div style={{ maxWidth: 900 }}>
        <EncabezadoPagina titulo="Empresa">
          <Button type="primary" loading={guardando} onClick={guardar}>Guardar</Button>
        </EncabezadoPagina>
        <Card title="Datos de la empresa" style={{ marginBottom: 16 }}>
          <Row gutter={[16, 12]}>
            {CAMPOS.map(([k, etiqueta, max]) => (
              <Col xs={24} md={12} key={k}>
                <div style={{ marginBottom: 4 }}>{etiqueta}</div>
                <Input value={e[k] ?? ""} maxLength={max} onChange={(ev) => setE({ ...e, [k]: ev.target.value })} />
              </Col>
            ))}
          </Row>
          <p style={{ color: "#888", marginTop: 12, marginBottom: 0 }}>
            Estos datos salen en los documentos, reportes, correos, el login y el menú.
          </p>
        </Card>

        <Row gutter={16} style={{ marginBottom: 16 }}>
          <Col xs={24} md={12}>
            <Imagen titulo="Logo (login, documentos y reportes)" actual={e.logo} nuevo={logo} onElegir={async (f) => setLogo(await leer(f))} />
          </Col>
          <Col xs={24} md={12}>
            <Imagen titulo="Icono de la pestaña" actual={e.icono} nuevo={icono} onElegir={async (f) => setIcono(await leer(f))} />
          </Col>
        </Row>

        <Card title="Funciones de este cliente" style={{ marginBottom: 16 }}>
          <Space>
            <Switch checked={todas} onChange={(v) => cambiaFunciones(v ? (opcionesActivas.length ? [TODAS, ...opcionesActivas] : null) : [...GRUPOS.flatMap((g) => g.items.map(([k]) => k)), ...opcionesActivas])} />
            <span>{todas ? "Todas las funciones habilitadas" : "Solo las funciones marcadas"}</span>
          </Space>
          {!todas && (
            <Collapse style={{ marginTop: 12 }} items={GRUPOS.map((g) => ({
              key: g.grupo,
              label: `${g.grupo} (${g.items.filter(([k]) => activas.includes(k)).length}/${g.items.length})`,
              children: (
                <Checkbox.Group value={activas} onChange={(vals) => cambiaFunciones([...activas.filter((a) => !g.items.some(([k]) => k === a)), ...vals])}
                  options={g.items.map(([k, nombre]) => ({ value: k, label: nombre }))} style={{ display: "grid", gap: 4 }} />
              ),
            }))} />
          )}
        </Card>

        <Card title="Opciones (apagadas por defecto)" style={{ marginBottom: 16 }}>
          {OPCIONES.map(([k, nombre]) => (
            <div key={k}><Checkbox checked={lista.includes(k)}
              onChange={(ev) => {
                const nueva = ev.target.checked ? [...(e.funciones == null ? [TODAS] : lista), k] : lista.filter((a) => a !== k);
                cambiaFunciones(nueva.length === 1 && nueva[0] === TODAS ? null : nueva);
              }}>{nombre}</Checkbox></div>
          ))}
        </Card>

        <Card title="Calibrar impresora matricial (solo este equipo)" style={{ marginBottom: 16 }}>
          <Space wrap>
            Mover el recibo (mm, positivo = derecha):
            <InputNumber step={1} defaultValue={(() => { try { return Number(localStorage.getItem(CLAVE_AJUSTE_MATRICIAL)) || 0; } catch { return 0; } })()}
              onChange={(v) => { try { localStorage.setItem(CLAVE_AJUSTE_MATRICIAL, String(v || 0)); } catch {} }} />
            Bajar el encabezado (mm extra, positivo = más abajo):
            <InputNumber step={1} defaultValue={(() => { try { return Number(localStorage.getItem(CLAVE_AJUSTE_VERTICAL)) || 0; } catch { return 0; } })()}
              onChange={(v) => { try { localStorage.setItem(CLAVE_AJUSTE_VERTICAL, String(v || 0)); } catch {} }} />
            <Button onClick={imprimirPrueba}>Imprimir hoja de prueba</Button>
          </Space>
        </Card>

      </div>
    </ProtectedPage>
  );
}
