export function truncarDosDecimalesSinRedondear(numero) {
  const epsilon = 1e-10;
  return Math.floor((numero + epsilon) * 100) / 100;
}

export function calcularCafeDesdeProducto(
  pesoBruto,
  sacosTotales,
  productoSeleccionado,
  precioQQ,
  descuentoPrimero = false // true: el descuento se aplica a todo el peso y después se restan los sacos
) {
  if (!productoSeleccionado || !productoSeleccionado.data) {
    return { oro: "0.00", total: "0.00", retencion: "0.00" };
  }

  const { tara = 0, descuento = 0, factorOro = 1 } = productoSeleccionado.data;

  pesoBruto = Math.max(parseFloat(pesoBruto) || 0, 0);
  sacosTotales = Math.max(parseFloat(sacosTotales) || 0, 0);
  precioQQ = Math.max(parseFloat(precioQQ) || 0, 0);

  const sacos = sacosTotales * tara;
  let pesoNeto;
  if (descuentoPrimero) {
    pesoNeto = Math.max(pesoBruto * (1 - descuento) - sacos, 0);
  } else {
    pesoNeto = Math.max(pesoBruto - sacos, 0);
    if (descuento) pesoNeto = Math.max(pesoNeto * (1 - descuento), 0);
  }

  // Sin redondear: se corta a 2 decimales (lo que se muestra y lo único que se envía a la base).
  const oro = truncarDosDecimalesSinRedondear(pesoNeto / factorOro);
  const total = truncarDosDecimalesSinRedondear(precioQQ * oro);
  const retencion = truncarDosDecimalesSinRedondear(oro * 0.96);

  return { oro, total, retencion };
}

export function calcularPesoBrutoDesdeOro(
  oro,
  sacosTotales,
  productoSeleccionado,
  descuentoPrimero = false
) {
  if (!productoSeleccionado || !productoSeleccionado.data) {
    return { pesoBruto: "0.00" };
  }

  const { tara = 0, descuento = 0, factorOro = 1 } = productoSeleccionado.data;

  oro = Math.max(parseFloat(oro) || 0, 0);
  sacosTotales = Math.max(parseFloat(sacosTotales) || 0, 0);

  // Paso 1: Calcular peso neto necesario para obtener el oro deseado
  let pesoNetoNecesario = oro * factorOro;

  let pesoBrutoNecesario;
  if (descuentoPrimero) {
    // neto = bruto×(1−d) − sacos  →  bruto = (neto + sacos) / (1−d)
    pesoBrutoNecesario = (pesoNetoNecesario + sacosTotales * tara) / (1 - descuento);
  } else {
    // Paso 2: Revertir el descuento si existe
    if (descuento) pesoNetoNecesario = pesoNetoNecesario / (1 - descuento);
    // Paso 3: Calcular peso bruto (agregando tara por saco)
    pesoBrutoNecesario = pesoNetoNecesario + sacosTotales * tara;
  }

  // Sin redondear: todos los decimales tal cual.
  return { pesoBruto: pesoBrutoNecesario };
}

/**
 * Calcula el peso final de una cantidad de café basada en el cambio de humedad.
 * 
 * @param {number|string} pesoInicial - El peso inicial en QQ.
 * @param {number|string} humedadInicial - Porcentaje de humedad inicial (ej: 45).
 * @param {number|string} humedadFinal - Porcentaje de humedad objetivo/final (ej: 12).
 * @returns {string} - El peso final sugerido tras el secado como string con 2 decimales.
 */
export function calcularPesoSecado(pesoInicial, humedadInicial, humedadFinal) {
  const peso = parseFloat(pesoInicial);
  const hInicial = parseFloat(humedadInicial);
  const hFinal = parseFloat(humedadFinal);

  if (isNaN(peso) || isNaN(hInicial) || isNaN(hFinal) || hFinal >= 100) {
    return "0.00";
  }

  // Fórmula termodinámica: PesoFinal = PesoInicial * ((100 - HI) / (100 - HF))
  const pesoFinal = peso * ((100 - hInicial) / (100 - hFinal));

  return truncarDosDecimalesSinRedondear(pesoFinal).toFixed(2);
}

/**
 * Oro a partir del peso bruto y los sacos con los datos del producto (la misma fórmula de compras y entregas).
 * Devuelve null si faltan datos obligatorios: peso bruto, y sacos cuando el producto tiene tara.
 */
export function oroDesdeLibras(producto, pesoBrutoLb, totalSacos, descuentoPrimero = false) {
  const lb = Number(pesoBrutoLb);
  const usaSacos = Number(producto?.tara) > 0;
  const sacos = usaSacos ? Number(totalSacos) : 0;
  if (!producto || !(lb > 0) || (usaSacos && !(sacos > 0))) return null;
  const oro = Number(
    calcularCafeDesdeProducto(
      lb,
      sacos,
      { data: { tara: Number(producto.tara) || 0, descuento: Number(producto.descuento) || 0, factorOro: Number(producto.factorOro) || 1 } },
      0,
      descuentoPrimero,
    ).oro,
  );
  return oro > 0 ? { oro, sacos, usaSacos } : null;
}
