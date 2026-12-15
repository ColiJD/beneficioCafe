import { truncarDosDecimalesSinRedondear } from "@/lib/calculoCafe";

export const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "—");
// Los quintales se truncan a 2 decimales (no se redondean), igual que lo que guarda el servidor.
export const qq = (v) => truncarDosDecimalesSinRedondear(Number(v)).toFixed(2);
export const proveedor = (p) => p.cliente || p.comprador || "—";
// "8 % · 20 lb"; con un solo dato, ese; sin datos, raya.
// Los campos de la tabla 2.2 solo aplican al lote de Café Seco (el servidor lo vuelve a comprobar).
// "8 % · 20 lb"; con un solo dato, ese; sin datos, raya.
export const pctPeso = (pct, peso, u) => [pct != null && `${pct} %`, peso != null && `${peso} ${u ?? ""}`.trim()].filter(Boolean).join(" · ") || "—";
