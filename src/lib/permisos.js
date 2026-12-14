import prisma from "@/lib/prisma";
import { getEmpresa } from "@/lib/empresa";
import { funcionHabilitada } from "@/lib/empresa-cliente";

import { MODULOS, ACCIONES, col, DEPENDENCIAS, aplica } from "@/lib/modulos";
export { MODULOS };

/**
 * Permisos efectivos = los de los roles del usuario (principal + extras), ajustados por módulo con sus permisos directos:
 * si el usuario tiene una fila directa de un módulo, esa fila REEMPLAZA lo que dan los roles en ese módulo
 * (sirve para darle más o para quitarle; una fila sin ninguna acción lo deja sin acceso). El rol ADMIN siempre incluye Administración (admin = true); sus demás módulos
 * se configuran como los de cualquier rol (por defecto ninguno).
 * Devuelve { admin, roles, permisos: { modulo: { ver, editar, origen: [] } } }
 */
// Cada petición a la API pide los permisos: se guardan 15 s en memoria para no saturar las conexiones a la base.
// shortcut: la memoria es por instancia; en otra instancia un cambio de permisos tarda hasta 15 s, o se espera ese tiempo.
const TTL_MS = 15000;
const cache = new Map();
/** Vacía la memoria de permisos: llamar tras cambiar roles, permisos o usuarios (surte efecto de inmediato en esta instancia). */
export const limpiarCachePermisos = () => cache.clear();

export async function getPermisos(userId, opciones = {}) {
  const k = `${Number(userId)}|${opciones.sinDirectos ? 1 : 0}`;
  const hit = cache.get(k);
  if (hit && hit.vence > Date.now()) return structuredClone(hit.valor);
  const valor = await leerPermisos(userId, opciones);
  if (!valor) return valor; // usuario que no existe: no se guarda, así uno recién creado entra de inmediato
  if (cache.size > 500) cache.clear();
  cache.set(k, { valor, vence: Date.now() + TTL_MS });
  return structuredClone(valor);
}

async function leerPermisos(userId, { sinDirectos = false } = {}) {
  const id = Number(userId);
  // Una sola consulta (se ejecuta en cada petición a la API): permisos de cada rol del usuario
  // (principal + extras; un rol sin permisos viene con modulo NULL) y sus permisos directos.
  const filas = await prisma.$queryRaw`
    SELECT 'rol' AS tipo, r.roleName AS nombre, rp.modulo, rp.puedeVer, rp.puedeCrear, rp.puedeEditar, rp.puedeEliminar
    FROM roles r
    LEFT JOIN role_permissions rp ON rp.roleId = r.roleId
    WHERE r.roleId IN (SELECT roleId FROM users WHERE userId = ${id}
                       UNION SELECT roleId FROM user_roles WHERE userId = ${id})
    UNION ALL
    SELECT 'directo', 'directo', up.modulo, up.puedeVer, up.puedeCrear, up.puedeEditar, up.puedeEliminar
    FROM user_permissions up
    WHERE up.userId = ${id}`;
  // Todo usuario tiene rol principal: sin filas de rol, el usuario no existe.
  const deRol = filas.filter((f) => f.tipo === "rol");
  if (!deRol.length) return null;

  const roles = [...new Set(deRol.map((f) => f.nombre))].map((roleName) => ({ roleName }));
  const admin = roles.some((r) => r.roleName === "ADMIN");

  const permisos = {};
  const add = (modulo, fila, origen) => {
    const p = (permisos[modulo] ??= { origen: [], ...Object.fromEntries(ACCIONES.map((x) => [x, false])) });
    let alguno = false;
    for (const x of ACCIONES) if (fila[col(x)]) (p[x] = true), (alguno = true);
    if (alguno) (p.ver = true), p.origen.push(origen); // cualquier acción implica ver
  };
  const directas = sinDirectos ? [] : filas.filter((f) => f.tipo === "directo" && f.modulo);
  const ajustados = new Set(directas.map((f) => f.modulo));
  for (const f of filas) if (f.modulo && f.tipo === "rol" && !ajustados.has(f.modulo)) add(f.modulo, f, f.nombre);
  for (const f of directas) add(f.modulo, f, f.nombre);
  // Datos de apoyo: lo que consultan los módulos con acceso. Solo lectura de API; sin pantalla ni menú.
  for (const m of Object.keys(permisos))
    if (permisos[m].ver)
      for (const d of DEPENDENCIAS[m] || []) {
        const x = (permisos[d] ??= { origen: [], ...Object.fromEntries(ACCIONES.map((a) => [a, false])) });
        (x.datosDe ??= []).push(m);
      }
  // Funciones que este cliente no tiene (empresa.funciones): se quitan, así no aparecen en el menú ni responde su API.
  const { funciones } = await getEmpresa();
  for (const m of Object.keys(permisos)) if (!funcionHabilitada(funciones, m)) delete permisos[m];
  return { admin, roles: roles.map((r) => r.roleName), permisos };
}

/** Devuelve la sesión si es ADMIN, o una Response 401/403. Para endpoints de administración. */
export async function requireAdmin() {
  const { getServerSession } = await import("next-auth");
  const { authOptions } = await import("@/lib/auth");
  const session = await getServerSession(authOptions);
  if (!session)
    return Response.json({ error: "No autenticado" }, { status: 401 });
  const acc = await getPermisos(session.user.id);
  if (!acc?.admin)
    return Response.json({ error: "No autorizado" }, { status: 403 });
  return session;
}

/** Permisos directos de un usuario: igual que limpiarPermisos pero conserva las filas sin ninguna acción (= quitarle ese módulo). */
export function limpiarDirectos(permisos = []) {
  return permisos
    .filter((p) => MODULOS.includes(p.modulo))
    .map((p) => {
      const acc = Object.fromEntries(ACCIONES.map((a) => [col(a), aplica(p.modulo, a) && !!p[col(a)]]));
      return { modulo: p.modulo, ...acc, [col("ver")]: ACCIONES.some((a) => acc[col(a)]) };
    });
}

/** Normaliza lo que manda la UI: módulos válidos, solo filas con alguna acción, y toda acción implica ver. */
export function limpiarPermisos(permisos = []) {
  return permisos
    .filter((p) => MODULOS.includes(p.modulo) && ACCIONES.some((a) => aplica(p.modulo, a) && p[col(a)]))
    .map((p) => ({
      modulo: p.modulo,
      ...Object.fromEntries(ACCIONES.map((a) => [col(a), a === "ver" || (aplica(p.modulo, a) && !!p[col(a)])])),
    }));
}
