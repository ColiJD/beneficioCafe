// Rebaja por el despulpado del Café Uva (y sus variaciones): L. por cada quintal oro.
// La usan la compra directa y la liquidación de depósito (pantalla y servidor).
export const REBAJA_UVA_POR_QQ = 100;

export const esNombreUva = (nombre) => /uva/i.test(nombre || "");

// Rebaja en Lps para una cantidad de QQ oro de ese producto (0 si no es uva)
export const rebajaUva = (nombreProducto, qqOro) =>
  esNombreUva(nombreProducto) ? Math.round(Number(qqOro) * REBAJA_UVA_POR_QQ * 100) / 100 || 0 : 0;
