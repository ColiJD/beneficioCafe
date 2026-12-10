// Las compras directas guardan su fecha como medianoche UTC (solo el día); el resto de registros guarda la hora real.
// Convertir una medianoche UTC a hora local (Honduras, UTC-6) la mueve al día anterior: aquí se muestra el día guardado.
const dos = (n) => String(n).padStart(2, "0");

/** DD/MM/YYYY de una fecha de la base: si es solo-día (medianoche UTC) usa ese día; si trae hora, el día local. */
export function fechaDia(v) {
  if (!v) return "";
  const d = new Date(v);
  if (isNaN(d)) return "";
  const soloDia = d.getUTCHours() + d.getUTCMinutes() + d.getUTCSeconds() + d.getUTCMilliseconds() === 0; // shortcut: una hora real justo a las 00:00:00 UTC (6 pm en Honduras) se mostraría un día después
  const [dia, mes, anio] = soloDia ? [d.getUTCDate(), d.getUTCMonth() + 1, d.getUTCFullYear()] : [d.getDate(), d.getMonth() + 1, d.getFullYear()];
  return `${dos(dia)}/${dos(mes)}/${anio}`;
}

/** Hoy en Honduras (UTC-6) como medianoche UTC: es lo que se guarda como fecha de una compra, sin depender de la zona del servidor. */
export function hoyHonduras() {
  const h = new Date(Date.now() - 6 * 3600 * 1000);
  return new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth(), h.getUTCDate()));
}
