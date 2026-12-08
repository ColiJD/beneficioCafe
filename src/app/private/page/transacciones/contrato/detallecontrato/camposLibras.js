import { calcularCafeDesdeProducto } from "@/lib/calculoCafe";

// Lo digitado manda aunque esté vacío (si se borra, no vuelve al valor guardado)
const valor = (editValues, detalle, k) => (editValues && k in editValues ? editValues[k] : detalle[k]);

// Campos de edición con libras obligatorias: el oro no se digita, sale de la fórmula del producto.
// `producto` = { productName, tara, descuento, factorOro }
export function camposLibras(producto, descuentoPrimero = false) {
  const usaSacos = Number(producto?.tara) > 0;
  const datos = { data: { tara: Number(producto?.tara) || 0, descuento: Number(producto?.descuento) || 0, factorOro: Number(producto?.factorOro) || 1 } };
  const esLata = producto?.productName === "Cafe Lata";
  return [
    {
      label: esLata ? "Cantidad de Latas" : "Peso Bruto (lb)",
      key: "pesoBrutoLb",
      editable: true,
      type: "number",
      min: 0,
      step: 0.01,
      rules: [{ required: true, message: "Ingrese el peso bruto" }, { type: "number", min: 0.01, message: "Debe ser mayor a 0" }],
    },
    ...(usaSacos
      ? [{
          label: "Total de sacos",
          key: "totalSacos",
          editable: true,
          type: "number",
          min: 1,
          step: 1,
          rules: [{ required: true, message: "Ingrese los sacos" }, { type: "number", min: 1, message: "Debe ser mayor a 0" }],
        }]
      : []),
    {
      label: "Cantidad QQ oro (calculada)",
      key: "cantidadQQ",
      editable: false,
      render: (detalle, editValues) =>
        Number(
          calcularCafeDesdeProducto(valor(editValues, detalle, "pesoBrutoLb"), usaSacos ? valor(editValues, detalle, "totalSacos") : 0, datos, 0, descuentoPrimero).oro,
        ).toFixed(2),
    },
  ];
}

// Oro calculado con lo digitado en el formulario (para los totales que dependen de él)
export function oroEditado(producto, detalle, editValues, descuentoPrimero = false) {
  const usaSacos = Number(producto?.tara) > 0;
  return Number(
    calcularCafeDesdeProducto(
      valor(editValues, detalle, "pesoBrutoLb"),
      usaSacos ? valor(editValues, detalle, "totalSacos") : 0,
      { data: { tara: Number(producto?.tara) || 0, descuento: Number(producto?.descuento) || 0, factorOro: Number(producto?.factorOro) || 1 } },
      0,
      descuentoPrimero,
    ).oro,
  );
}
