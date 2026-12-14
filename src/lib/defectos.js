import { ErrorNegocio } from "@/lib/inventarioMov";

// Desglose de defectos (sección 2.4, SCAA / SCA). La lista es fija; las claves se guardan en analisis_defecto_detalle.
export const MUESTRAS_G = [100, 150, 300];
export const DEFECTOS = {
  P: [
    ["grano_negro", "Grano negro"], ["grano_agrio", "Grano agrio"], ["cereza_seca", "Cereza seca"],
    ["dano_hongo", "Daño por hongo"], ["materia_extrana", "Materia extraña"], ["brocado_severo", "Grano brocado severo"],
  ],
  S: [
    ["negro_parcial", "Negro parcial"], ["agrio_parcial", "Agrio parcial"], ["pergamino", "Pergamino"], ["flotador", "Flotador"],
    ["inmaduro", "Inmaduro"], ["averiado", "Averiado / Partido / Mordido / Cortado"], ["brocado_leve", "Grano brocado leve"],
  ],
};
const GRUPO_DE = Object.fromEntries(Object.entries(DEFECTOS).flatMap(([g, l]) => l.map(([k]) => [k, g])));

/** Valida el cuerpo y calcula los totales (el servidor es quien suma; lo que mande la pantalla no cuenta). */
export function validarAnalisis(b) {
  const muestraG = Number(b.muestraG);
  if (!MUESTRAS_G.includes(muestraG)) throw new ErrorNegocio("Seleccione el peso de la muestra: 100, 150 o 300 g");
  const responsable = String(b.responsable ?? "").trim();
  if (!responsable) throw new ErrorNegocio("Escriba el responsable del análisis");
  const observaciones = String(b.observaciones ?? "").trim().slice(0, 200) || null;
  const valores = {};
  const tot = { P: 0, S: 0 };
  for (const clave of Object.keys(GRUPO_DE)) {
    const v = b.defectos?.[clave] ?? 0;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 100000) throw new ErrorNegocio(`Cantidad no válida en "${[...DEFECTOS.P, ...DEFECTOS.S].find(([k]) => k === clave)[1]}": use un entero de 0 en adelante`);
    valores[clave] = n;
    tot[GRUPO_DE[clave]] += n;
  }
  return { muestraG, responsable, observaciones, valores, totalPrimarios: tot.P, totalSecundarios: tot.S, totalDefectos: tot.P + tot.S };
}

export const grupoDe = (clave) => GRUPO_DE[clave];
