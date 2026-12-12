// Caja chica envía a cada registro con ?id=N para mostrar solo esa operación (compra, liquidación, entrega...).
export const idEnUrl = () => {
  if (typeof window === "undefined") return null;
  return Number(new URLSearchParams(window.location.search).get("id")) || null;
};

/** Filtro para .filter(): deja solo la fila cuyo `campo` es el id de la URL; sin id en la URL deja todas. */
export const deLaOperacion = (campo) => {
  const id = idEnUrl();
  return (fila) => !id || Number(fila[campo]) === id;
};

/** Igual para las compras agrupadas por cliente/comprador del registro de compras y ventas. */
export const soloCompra = (grupos) => {
  const id = idEnUrl();
  if (!id) return grupos;
  return grupos
    .map((g) => {
      const detalles = g.detalles.filter((d) => Number(d.compraId) === id);
      const suma = (campo) => detalles.reduce((t, d) => t + (Number(d[campo]) || 0), 0);
      return { ...g, detalles, cantidadTotal: suma("compraCantidadQQ"), totalLps: suma("totalLps") };
    })
    .filter((g) => g.detalles.length);
};
