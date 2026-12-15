"use client";
import ProtectedPage from "@/components/ProtectedPage";
import EncabezadoPagina from "@/components/EncabezadoPagina";
import CatalogosPanel from "@/components/CatalogosPanel";

export default function CatalogosPage() {
  return (
    <ProtectedPage>
      <EncabezadoPagina titulo="Catálogos de trazabilidad" />
      <CatalogosPanel />
    </ProtectedPage>
  );
}
