// Búsqueda de texto sin distinguir mayúsculas ni acentos ("elia" encuentra "Elías").
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const coincide = (texto, filtro) => norm(texto).includes(norm(filtro));
