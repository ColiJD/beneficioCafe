"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Button, Spin, Result, Tag, Divider } from "antd";
import { FilePdfOutlined, QrcodeOutlined } from "@ant-design/icons";
import ProtectedPage from "@/components/ProtectedPage";
import EncabezadoPagina from "@/components/EncabezadoPagina";
import { DetalleLote, HistoriaLote } from "@/components/DetalleLote";
import { qq } from "@/lib/formatoLote";

// Página a la que lleva el QR de un lote: su información completa (fases, defectos e historia).
export default function LotePage() {
  const { id } = useParams();
  const [traza, setTraza] = useState(null);
  const [analisis, setAnalisis] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const [t, d] = await Promise.all([fetch(`/api/clasificar/${id}/trazabilidad`), fetch(`/api/clasificar/${id}/defectos`)]);
        const dt = await t.json().catch(() => ({}));
        if (!t.ok) return setError(dt.error || "No se pudo consultar el lote");
        setTraza(dt);
        setAnalisis(d.ok ? await d.json() : []);
      } catch {
        setError("No se pudo conectar con el servidor");
      }
    })();
  }, [id]);

  const activo = analisis.find((a) => a.estado === "Activo") ?? null;
  const l = traza && { ...traza.lote, defectosTotal: activo ? activo.totalDefectos : null };

  return (
    <ProtectedPage>
      {error ? <Result status="404" title={error} /> : !traza ? <Spin style={{ display: "block", margin: "60px auto" }} /> : (
        <>
          <EncabezadoPagina titulo={`Lote ${l.codigo}`}>
            <div role="toolbar" style={{ display: "flex", flexWrap: "nowrap", whiteSpace: "nowrap", gap: 4, padding: 4, border: "1px solid #e4ddd0", borderRadius: 8, background: "#fff" }}>
              <Button type="text" icon={<FilePdfOutlined />} onClick={async () => (await import("@/Doc/Reportes/clasificar")).pdfFichaLote(traza, analisis)}>Ficha PDF</Button>
              <Button type="text" icon={<QrcodeOutlined />} onClick={async () => (await import("@/Doc/Reportes/clasificar")).pdfEtiquetaQR(l, location.href)}>Imprimir QR</Button>
            </div>
          </EncabezadoPagina>
          <p style={{ marginBottom: 16 }}>
            <b>{l.producto}</b> · {qq(l.cantidadQQ)} QQ · saldo {qq(l.saldoQQ)} QQ {l.estado === "Anulado" && <Tag color="red">Anulado</Tag>}
          </p>
          <DetalleLote l={l} a={activo} puedeCrear={false} />
          <Divider>Historia del lote</Divider>
          <HistoriaLote traza={traza} />
        </>
      )}
    </ProtectedPage>
  );
}
