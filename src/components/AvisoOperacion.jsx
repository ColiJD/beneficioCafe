"use client";
import { useEffect, useState } from "react";
import { Alert, Button } from "antd";
import { idEnUrl } from "@/lib/operacionEnUrl";

/** Aviso sobre la tabla cuando se llegó desde caja chica a una operación concreta (?id=N). */
export default function AvisoOperacion() {
  const [id, setId] = useState(null);
  useEffect(() => setId(idEnUrl()), []);
  if (!id) return null;
  return (
    <Alert
      type="info"
      showIcon
      style={{ marginBottom: 12 }}
      message={`Mostrando solo la operación #${id}, la del movimiento de caja chica.`}
      action={<Button size="small" onClick={() => (window.location.href = window.location.pathname)}>Ver todas</Button>}
    />
  );
}
